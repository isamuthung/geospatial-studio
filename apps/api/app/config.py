from functools import lru_cache
from pathlib import Path

from pydantic import AliasChoices, Field
from pydantic_settings import BaseSettings, SettingsConfigDict

# Resolve monorepo root .env whether API is started from apps/api or repo root.
_API_DIR = Path(__file__).resolve().parent.parent
_ROOT_DIR = _API_DIR.parent.parent
_ENV_FILES = (
    str(_API_DIR / ".env"),
    str(_ROOT_DIR / ".env"),
)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=_ENV_FILES,
        env_file_encoding="utf-8",
        extra="ignore",
    )

    database_url: str = (
        "postgresql+asyncpg://spatial:spatial@localhost:5432/geospatial_intelligence"
    )
    redis_url: str = "redis://localhost:6379/0"

    # Request pool: auth, project loads, snapshot saves, analysis. Kept large so
    # switching maps and layers never waits behind map-tile rendering.
    db_pool_size: int = 20
    db_max_overflow: int = 20
    db_pool_timeout: int = 20
    # Map-tile rendering runs on its own pool so a burst of tiles cannot starve
    # the request pool. Sized a little above the tile build concurrency.
    tile_pool_size: int = 8
    tile_pool_timeout: int = 15
    # How long a checked-in connection may sit before it is closed.
    # Neon suspends only after every client connection is gone. The default
    # closes idle connections so an unused API lets the compute sleep.
    # 0 closes each connection as soon as the session returns (NullPool).
    # A negative value keeps the warm pool (fine for local Docker).
    db_pool_idle_seconds: int = 120
    # How many map-tile database builds run at once across every layer.
    tile_render_slots: int = 4

    web_url: str = "http://localhost:3000"
    api_url: str = "http://localhost:8000"
    # Names the API answers to. Anything else is refused, so a web page elsewhere
    # cannot reach it by pointing its own address at this computer.
    api_allowed_hosts: str = "api,localhost,127.0.0.1,testserver"

    export_storage_backend: str = "local"
    export_storage_path: str = str(_ROOT_DIR / ".data" / "exports")
    s3_endpoint_url: str = ""
    s3_region: str = "us-east-1"
    s3_bucket: str = ""
    s3_access_key_id: str = ""
    s3_secret_access_key: str = ""
    # Shared folder with the plug-in process. Request paths are relative to this root.
    plugin_jobs_root: str = str(_ROOT_DIR / ".data" / "plugin-jobs")
    # Fernet key. Generate: python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
    plugin_secrets_key: str = ""
    plugin_run_retention_days: int = 7
    # Local dev talks to plug-ins on localhost. Production must leave this false.
    plugin_allow_private_urls: bool = False
    # Production: only a product admin or owner may add, connect, or archive.
    # Local .env sets this false so the developer account can register plug-ins.
    plugin_add_requires_admin: bool = True
    # Hosted deploys leave this false until plug-ins can run off the API machine.
    # The web UI reads GET /plugins/availability. Local .env sets this true.
    plugins_enabled: bool = False
    hosted_service_base_url: str = ""
    # National layers (e.g. HIFLD transmission) are often 70k–150k features.
    # Render keeps this cap. Local Docker uses geojson_feature_cap (3,000,000).
    hosted_geojson_max_features: int = 1_000_000
    hosted_tile_max_zoom: int = 14
    hosted_rate_limit_per_minute: int = 120
    # Private, group, and workspace file uploads, plus ArcGIS downloads.
    catalog_remote_max_bytes: int = 1_073_741_824
    # Admin Catalog file uploads only. Does not raise the ArcGIS fetch cap.
    catalog_admin_upload_max_bytes: int = 3_221_225_472

    # Catalog AI is opt-in: without a key, the endpoint returns a clear 503.
    openai_api_key: str = ""
    catalog_ai_model: str = "gpt-4o-mini"
    catalog_ai_rate_limit_per_hour: int = 30
    catalog_ai_snapshot_max_chars: int = 50_000

    # Search AI geocode / research (optional keys).
    google_places_api_key: str = Field(
        default="",
        validation_alias=AliasChoices(
            "GOOGLE_PLACES_API_KEY",
            "google_places_api_key",
        ),
    )
    tavily_api_key: str = Field(
        default="",
        validation_alias=AliasChoices("TAVILY_API_KEY", "tavily_api_key"),
    )
    exa_api_key: str = Field(
        default="",
        validation_alias=AliasChoices("EXA_API_KEY", "exa_api_key"),
    )

    # Comma-separated provider ids (openai, tavily, exa, places, …) to kill without DB.
    usage_disabled_providers: str = Field(
        default="",
        validation_alias=AliasChoices(
            "USAGE_DISABLED_PROVIDERS", "usage_disabled_providers"
        ),
    )
    # Comma-separated meter ids (llm.chat, search.web, …). Same kill as providers.
    usage_disabled_meters: str = Field(
        default="",
        validation_alias=AliasChoices(
            "USAGE_DISABLED_METERS", "usage_disabled_meters"
        ),
    )
    @property
    def public_web_url(self) -> str:
        """Browser-facing web origin. 0.0.0.0 is a bind address, not an address a browser can open."""
        raw = (self.web_url or "").strip().rstrip("/")
        try:
            from urllib.parse import urlparse

            host = (urlparse(raw).hostname or "").lower()
            if host == "0.0.0.0":
                return "http://localhost:3000"
            if raw:
                return raw
        except Exception:
            pass
        return "http://localhost:3000"

    @property
    def geojson_feature_cap(self) -> int:
        """Largest vector layer that can be loaded. A county parcel file fits."""
        return max(int(self.hosted_geojson_max_features), 3_000_000)

    @property
    def async_database_url(self) -> str:
        """SQLAlchemy async URL. Strips libpq query params asyncpg rejects (e.g. Neon sslmode)."""
        url = self.database_url
        if url.startswith("postgresql://"):
            url = url.replace("postgresql://", "postgresql+asyncpg://", 1)
        elif url.startswith("postgres://"):
            url = url.replace("postgres://", "postgresql+asyncpg://", 1)
        # Neon / Render / etc. append ?sslmode=require&channel_binding=… — asyncpg
        # treats those as connect() kwargs and raises TypeError. SSL is set via
        # database_connect_args instead.
        if "?" in url:
            url = url.split("?", 1)[0]
        return url

    @property
    def database_connect_args(self) -> dict:
        """TLS for hosted Postgres; leave off for local docker PostGIS."""
        raw = self.database_url.lower()
        if "localhost" in raw or "127.0.0.1" in raw or "sslmode=disable" in raw:
            return {}
        return {"ssl": True}


@lru_cache
def get_settings() -> Settings:
    return Settings()
