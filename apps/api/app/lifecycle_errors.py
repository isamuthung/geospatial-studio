"""Structured lifecycle / clip / ingest error payloads."""

from __future__ import annotations

from typing import Any

from fastapi import HTTPException


TIER_II_NOT_INGESTED = "TIER_II_NOT_INGESTED"
STUDY_AREA_REQUIRED = "STUDY_AREA_REQUIRED"
EMPTY_CLIP = "EMPTY_CLIP"
UPSTREAM_FETCH_FAILED = "UPSTREAM_FETCH_FAILED"
LAYER_NO_CATALOG_SOURCE = "LAYER_NO_CATALOG_SOURCE"
CATALOG_SOURCE_NOT_FOUND = "CATALOG_SOURCE_NOT_FOUND"
CLIP_SQL_FAILED = "CLIP_SQL_FAILED"
# Not a failure. The map draws catalog features as vector tiles instead of
# copying every row into project_layer_features.
VIEWPORT_TILES = "VIEWPORT_TILES"
LIVE_SOURCE_UPDATED = "LIVE_SOURCE_UPDATED"
RASTER_MAP_NOT_READY = "RASTER_MAP_NOT_READY"


def structured_http(
    status_code: int,
    *,
    code: str,
    message: str,
    **extra: Any,
) -> HTTPException:
    detail: dict[str, Any] = {"code": code, "message": message, **extra}
    return HTTPException(status_code=status_code, detail=detail)


def encode_layer_error(code: str, message: str) -> str:
    """Persist code+message on ProjectLayer.error_message for client status chips."""
    return f"{code}|{message}"


def parse_layer_error(raw: str | None) -> tuple[str | None, str | None]:
    if not raw:
        return None, None
    if "|" in raw:
        code, msg = raw.split("|", 1)
        return code.strip() or None, msg.strip() or None
    return None, raw
