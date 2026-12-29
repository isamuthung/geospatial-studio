import asyncio
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.trustedhost import TrustedHostMiddleware

from app.config import get_settings
from app.routers import admin as admin_router
from app.routers import auth as auth_router
from app.routers import catalog as catalog_router
from app.routers import docs_ai as docs_ai_router
from app.routers import search_ai as search_ai_router
from app.routers import research_ai as research_ai_router
from app.routers import clean_ai as clean_ai_router
from app.routers import projects as projects_router
from app.routers import services as services_router
from app.routers import plugins as plugins_router
from app.routers import plugin_project as plugin_project_router
from app.routers import plugin_results as plugin_results_router
from app.routers import storymaps as storymaps_router
from app.routers import published_maps as published_maps_router
from app.routers import exports as exports_router
from app.routers import hosted_layers as hosted_layers_router
from app.routers import templates as templates_router
from app.routers import workflows as workflows_router
from app.services.artifact_storage import describe_artifact_storage

settings = get_settings()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    from app.services.catalog_ingest_prep import (
        ingest_stall_watchdog,
        resume_interrupted_pipelines,
    )

    from app.plugins.runner import cleanup_plugin_runs, resume_plugin_runs

    from app.db import close_idle_database_pools
    from app.services.live_refresh import live_refresh_loop

    asyncio.create_task(resume_interrupted_pipelines())
    asyncio.create_task(ingest_stall_watchdog())
    asyncio.create_task(resume_plugin_runs())
    asyncio.create_task(cleanup_plugin_runs())
    asyncio.create_task(live_refresh_loop())
    asyncio.create_task(close_idle_database_pools())
    yield


app = FastAPI(
    title="Geospatial Intelligence API",
    description="Projects, catalog, maps, and exports for one local user.",
    version="0.3.0",
    lifespan=lifespan,
)

# Only the web server calls this API, so there are no cross-origin rules to allow.
app.add_middleware(
    TrustedHostMiddleware,
    allowed_hosts=[h.strip() for h in settings.api_allowed_hosts.split(",") if h.strip()],
)

app.include_router(auth_router.router)
app.include_router(projects_router.router)
app.include_router(services_router.router)
app.include_router(plugins_router.router)
app.include_router(plugin_project_router.router)
app.include_router(plugin_results_router.router)
app.include_router(admin_router.router)
app.include_router(catalog_router.router)
app.include_router(docs_ai_router.router)
app.include_router(search_ai_router.router)
app.include_router(research_ai_router.router)
app.include_router(clean_ai_router.router)
app.include_router(storymaps_router.router)
app.include_router(published_maps_router.router)
app.include_router(exports_router.router)
app.include_router(hosted_layers_router.router)
app.include_router(templates_router.router)
app.include_router(workflows_router.router)


@app.get("/health")
def health() -> dict[str, str]:
    from app.services.docs_ai_bundle import BUNDLE_EXTRACT_VERSION
    from app.services.search_ai import GEOCODE_VERSION

    return {
        "status": "ok",
        "docsAi": "v12-heading-plain",
        "bundleExtract": str(BUNDLE_EXTRACT_VERSION),
        "searchAiGeocode": GEOCODE_VERSION,
    }


@app.get("/health/storage")
def health_storage() -> dict[str, object]:
    """Export/artifact storage readiness (local disk or S3/R2). No secrets returned."""
    return {"status": "ok", "storage": describe_artifact_storage()}

