"""Local and S3-compatible binary artifact storage."""

from __future__ import annotations

import hashlib
import hmac
import shutil
from abc import ABC, abstractmethod
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote, urlparse

import httpx

from app.config import Settings, get_settings


class ArtifactStorage(ABC):
    backend: str

    @abstractmethod
    async def put(self, key: str, data: bytes, content_type: str) -> None: ...

    @abstractmethod
    async def get(self, key: str) -> bytes: ...

    @abstractmethod
    async def delete(self, key: str) -> None: ...

    async def delete_prefix(self, prefix: str) -> None:
        """Remove one object. Local storage removes the directory tree instead."""
        await self.delete(prefix)

    def local_path(self, key: str) -> Path | None:
        """Filesystem path when the object is already on disk. None for S3."""
        return None


def _safe_key(key: str) -> str:
    clean = key.replace("\\", "/").lstrip("/")
    if not clean or ".." in clean.split("/"):
        raise ValueError("Invalid object key")
    return clean


class LocalArtifactStorage(ArtifactStorage):
    backend = "local"

    def __init__(self, root: str) -> None:
        self.root = Path(root).resolve()

    def _path(self, key: str) -> Path:
        path = (self.root / _safe_key(key)).resolve()
        if self.root not in path.parents:
            raise ValueError("Invalid object key")
        return path

    async def put(self, key: str, data: bytes, content_type: str) -> None:
        path = self._path(key)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)

    async def get(self, key: str) -> bytes:
        return self._path(key).read_bytes()

    async def delete(self, key: str) -> None:
        path = self._path(key)
        if path.is_file():
            path.unlink()

    async def delete_prefix(self, prefix: str) -> None:
        path = self._path(prefix.strip("/"))
        if path.is_dir():
            shutil.rmtree(path)
        elif path.is_file():
            path.unlink()

    def local_path(self, key: str) -> Path | None:
        path = self._path(key)
        return path if path.is_file() else None


class S3ArtifactStorage(ArtifactStorage):
    """Minimal AWS SigV4 client that also works with MinIO/R2-compatible APIs."""

    backend = "s3"

    def __init__(self, settings: Settings) -> None:
        if not (
            settings.s3_endpoint_url
            and settings.s3_bucket
            and settings.s3_access_key_id
            and settings.s3_secret_access_key
        ):
            raise RuntimeError("S3 export storage is not fully configured")
        self.endpoint = settings.s3_endpoint_url.rstrip("/")
        self.bucket = settings.s3_bucket
        self.region = settings.s3_region
        self.access_key = settings.s3_access_key_id
        self.secret_key = settings.s3_secret_access_key

    def _sign(
        self,
        method: str,
        key: str,
        payload: bytes,
        content_type: str | None,
    ) -> tuple[str, dict[str, str]]:
        now = datetime.now(timezone.utc)
        amz_date = now.strftime("%Y%m%dT%H%M%SZ")
        date = now.strftime("%Y%m%d")
        parsed = urlparse(self.endpoint)
        object_path = f"/{quote(self.bucket)}/{quote(_safe_key(key), safe='/')}"
        payload_hash = hashlib.sha256(payload).hexdigest()
        headers = {
            "host": parsed.netloc,
            "x-amz-content-sha256": payload_hash,
            "x-amz-date": amz_date,
        }
        if content_type:
            headers["content-type"] = content_type
        signed_names = ";".join(sorted(headers))
        canonical_headers = "".join(f"{name}:{headers[name].strip()}\n" for name in sorted(headers))
        canonical_request = "\n".join(
            [method, object_path, "", canonical_headers, signed_names, payload_hash]
        )
        scope = f"{date}/{self.region}/s3/aws4_request"
        string_to_sign = "\n".join(
            [
                "AWS4-HMAC-SHA256",
                amz_date,
                scope,
                hashlib.sha256(canonical_request.encode()).hexdigest(),
            ]
        )

        def sign(key_bytes: bytes, message: str) -> bytes:
            return hmac.new(key_bytes, message.encode(), hashlib.sha256).digest()

        date_key = sign(("AWS4" + self.secret_key).encode(), date)
        region_key = sign(date_key, self.region)
        service_key = sign(region_key, "s3")
        signing_key = sign(service_key, "aws4_request")
        signature = hmac.new(signing_key, string_to_sign.encode(), hashlib.sha256).hexdigest()
        request_headers = {
            "x-amz-content-sha256": payload_hash,
            "x-amz-date": amz_date,
            "Authorization": (
                "AWS4-HMAC-SHA256 "
                f"Credential={self.access_key}/{scope}, "
                f"SignedHeaders={signed_names}, Signature={signature}"
            ),
        }
        if content_type:
            request_headers["Content-Type"] = content_type
        return self.endpoint + object_path, request_headers

    async def _request(
        self,
        method: str,
        key: str,
        payload: bytes = b"",
        content_type: str | None = None,
    ) -> bytes:
        url, headers = self._sign(method, key, payload, content_type)
        async with httpx.AsyncClient(timeout=60) as client:
            response = await client.request(method, url, content=payload, headers=headers)
        response.raise_for_status()
        return response.content

    async def put(self, key: str, data: bytes, content_type: str) -> None:
        await self._request("PUT", key, data, content_type)

    async def get(self, key: str) -> bytes:
        return await self._request("GET", key)

    async def delete(self, key: str) -> None:
        await self._request("DELETE", key)


def get_artifact_storage(settings: Settings | None = None) -> ArtifactStorage:
    config = settings or get_settings()
    if config.export_storage_backend.lower() == "s3":
        return S3ArtifactStorage(config)
    return LocalArtifactStorage(config.export_storage_path)


def describe_artifact_storage(settings: Settings | None = None) -> dict[str, object]:
    """Operator-facing readiness (no secrets). Used by GET /health/storage."""
    config = settings or get_settings()
    backend = (config.export_storage_backend or "local").strip().lower() or "local"
    if backend == "s3":
        missing = [
            name
            for name, value in (
                ("S3_ENDPOINT_URL", config.s3_endpoint_url),
                ("S3_BUCKET", config.s3_bucket),
                ("S3_ACCESS_KEY_ID", config.s3_access_key_id),
                ("S3_SECRET_ACCESS_KEY", config.s3_secret_access_key),
            )
            if not (value or "").strip()
        ]
        return {
            "backend": "s3",
            "ready": not missing,
            "missing": missing,
            "endpointConfigured": bool((config.s3_endpoint_url or "").strip()),
            "bucketConfigured": bool((config.s3_bucket or "").strip()),
            "region": config.s3_region or "auto",
        }
    root = Path(config.export_storage_path).resolve()
    return {
        "backend": "local",
        "ready": True,
        "missing": [],
        "path": str(root),
        "pathExists": root.exists(),
    }
