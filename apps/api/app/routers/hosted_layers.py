"""MapLibre-compatible immutable hosted layer services."""

from __future__ import annotations

import hashlib
import json
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_db
from app.config import get_settings
from app.models import (
    ExportPublication,
    ExportPublicationVersion,
    ExportVersionFeature,
    ExportVersionLayer,
    User,
)
from app.routers.published_maps import get_optional_user
from app.services.export_publications import can_view_publication
from app.services.redis_cache import redis_cache


async def hosted_rate_limit(request: Request) -> None:
    settings = get_settings()
    client = request.client.host if request.client else "unknown"
    try:
        count = await redis_cache.increment_window(f"hosted:rate:{client}", 60)
    except Exception:
        return
    if count > settings.hosted_rate_limit_per_minute:
        raise HTTPException(status_code=429, detail="Hosted service rate limit exceeded")


router = APIRouter(
    prefix="/hosted-layers",
    tags=["hosted-layers"],
    dependencies=[Depends(hosted_rate_limit)],
)


async def _service(
    db: AsyncSession,
    slug: str,
    viewer: User | None,
    capability: str | None,
) -> tuple[ExportPublication, ExportPublicationVersion]:
    publication = await db.scalar(
        select(ExportPublication).where(
            ExportPublication.kind == "hosted_layer",
            ExportPublication.slug == slug,
        )
    )
    if publication is None:
        raise HTTPException(status_code=404, detail="Hosted layer not found")
    if not can_view_publication(publication, viewer, capability_key=capability):
        raise HTTPException(status_code=403, detail="Not allowed")
    version = (
        await db.get(ExportPublicationVersion, publication.current_version_id)
        if publication.current_version_id
        else None
    )
    if version is None:
        raise HTTPException(status_code=404, detail="Hosted layer version not found")
    return publication, version


def _base(request: Request, publication: ExportPublication) -> str:
    configured = get_settings().hosted_service_base_url.strip().rstrip("/")
    prefix = (
        f"{configured}/{publication.slug}"
        if configured
        else str(request.base_url).rstrip("/") + f"/hosted-layers/{publication.slug}"
    )
    if publication.visibility == "unlisted" and publication.capability_key:
        prefix += f"/t/{publication.capability_key}"
    return prefix


def _etag(version: ExportPublicationVersion, suffix: str) -> str:
    digest = hashlib.sha256(f"{version.content_hash}:{suffix}".encode()).hexdigest()
    return f'"{digest}"'


def _cache_headers(version: ExportPublicationVersion) -> dict[str, str]:
    return {
        "ETag": _etag(version, "resource"),
        "Cache-Control": "public, max-age=60, stale-while-revalidate=300",
    }


def _conditional(request: Request, response: Response) -> Response:
    etag = response.headers.get("etag")
    if etag and request.headers.get("if-none-match") == etag:
        return Response(status_code=304, headers={"ETag": etag})
    return response


async def _layers(
    db: AsyncSession, version: ExportPublicationVersion
) -> list[ExportVersionLayer]:
    return (
        await db.scalars(
            select(ExportVersionLayer)
            .where(ExportVersionLayer.version_id == version.id)
            .order_by(ExportVersionLayer.sort_order)
        )
    ).all()


def _paint(layer: ExportVersionLayer) -> tuple[str, dict[str, Any]]:
    style = layer.style or {}
    color = str(
        style.get("color")
        or style.get("fillColor")
        or (layer.metadata_json or {}).get("color")
        or "#3977f6"
    )
    opacity = float(style.get("opacity", 0.75) or 0.75)
    kind = str((layer.metadata_json or {}).get("kind") or "")
    if kind in {"line", "LineString", "MultiLineString"}:
        return "line", {"line-color": color, "line-width": 2, "line-opacity": opacity}
    if kind in {"point", "Point", "MultiPoint"}:
        return "circle", {
            "circle-color": color,
            "circle-radius": 5,
            "circle-opacity": opacity,
        }
    return "fill", {
        "fill-color": color,
        "fill-opacity": opacity,
        "fill-outline-color": str(style.get("strokeColor") or color),
    }


async def _manifest(
    request: Request,
    slug: str,
    capability: str | None,
    db: AsyncSession,
    viewer: User | None,
) -> Response:
    publication, version = await _service(db, slug, viewer, capability)
    base = _base(request, publication)
    layers = await _layers(db, version)
    payload = {
        "id": str(publication.id),
        "title": publication.title,
        "description": publication.description,
        "visibility": publication.visibility,
        "status": publication.status,
        "version": version.version_number,
        "publishedAt": publication.published_at,
        "links": {
            "style": f"{base}/style.json",
            "tiles": f"{base}/tiles/{{z}}/{{x}}/{{y}}.mvt",
            "geojson": f"{base}/data.geojson",
        },
        "layers": [
            {
                "id": layer.source_layer_name,
                "title": layer.title,
                "visible": layer.visible,
            }
            for layer in layers
        ],
    }
    return Response(
        json.dumps(payload, default=str),
        media_type="application/json",
        headers=_cache_headers(version),
    )


async def _style(
    request: Request,
    slug: str,
    capability: str | None,
    db: AsyncSession,
    viewer: User | None,
) -> Response:
    publication, version = await _service(db, slug, viewer, capability)
    base = _base(request, publication)
    layers = await _layers(db, version)
    source_id = "spatial-intelligence"
    style_layers: list[dict[str, Any]] = []
    for layer in layers:
        layer_type, paint = _paint(layer)
        style_layers.append(
            {
                "id": layer.source_layer_name,
                "type": layer_type,
                "source": source_id,
                "source-layer": layer.source_layer_name,
                "layout": {"visibility": "visible" if layer.visible else "none"},
                "paint": paint,
            }
        )
    payload = {
        "version": 8,
        "name": publication.title,
        "sources": {
            source_id: {
                "type": "vector",
                "tiles": [f"{base}/tiles/{{z}}/{{x}}/{{y}}.mvt"],
                "minzoom": 0,
                "maxzoom": 14,
            }
        },
        "layers": style_layers,
        "metadata": {
            "spatialIntelligence:publicationId": str(publication.id),
            "spatialIntelligence:version": version.version_number,
        },
    }
    return Response(
        json.dumps(payload),
        media_type="application/json",
        headers=_cache_headers(version),
    )


def _coordinates(geometry: dict[str, Any]) -> list[tuple[float, float]]:
    output: list[tuple[float, float]] = []

    def visit(value: Any) -> None:
        if (
            isinstance(value, list)
            and len(value) >= 2
            and isinstance(value[0], (int, float))
            and isinstance(value[1], (int, float))
        ):
            output.append((float(value[0]), float(value[1])))
        elif isinstance(value, list):
            for child in value:
                visit(child)

    visit(geometry.get("coordinates"))
    return output


def _intersects_bbox(geometry: dict[str, Any], bbox: tuple[float, float, float, float]) -> bool:
    points = _coordinates(geometry)
    if not points:
        return True
    min_x, min_y, max_x, max_y = bbox
    gx = [point[0] for point in points]
    gy = [point[1] for point in points]
    return not (
        max(gx) < min_x or min(gx) > max_x or max(gy) < min_y or min(gy) > max_y
    )


async def _geojson(
    slug: str,
    capability: str | None,
    bbox: str | None,
    limit: int,
    offset: int,
    fields: str | None,
    db: AsyncSession,
    viewer: User | None,
) -> Response:
    _, version = await _service(db, slug, viewer, capability)
    layer_rows = await _layers(db, version)
    layer_by_id = {layer.id: layer for layer in layer_rows}
    rows = (
        await db.scalars(
            select(ExportVersionFeature).where(
                ExportVersionFeature.version_layer_id.in_(list(layer_by_id))
            )
        )
    ).all()
    parsed_bbox: tuple[float, float, float, float] | None = None
    if bbox:
        try:
            values = tuple(float(value) for value in bbox.split(","))
            if len(values) != 4:
                raise ValueError
            parsed_bbox = values  # type: ignore[assignment]
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="bbox must be minx,miny,maxx,maxy") from exc
    selected_fields = {field.strip() for field in (fields or "").split(",") if field.strip()}
    features: list[dict[str, Any]] = []
    for row in rows:
        if parsed_bbox and not _intersects_bbox(row.geometry, parsed_bbox):
            continue
        properties = row.properties or {}
        if selected_fields:
            properties = {key: value for key, value in properties.items() if key in selected_fields}
        properties["_sourceLayer"] = layer_by_id[row.version_layer_id].source_layer_name
        features.append(
            {
                "type": "Feature",
                "id": row.feature_key,
                "geometry": row.geometry,
                "properties": properties,
            }
        )
    page = features[offset : offset + limit]
    payload = {"type": "FeatureCollection", "features": page}
    headers = _cache_headers(version)
    headers["ETag"] = _etag(version, f"geojson:{bbox}:{fields}:{limit}:{offset}")
    headers["X-Total-Count"] = str(len(features))
    return Response(json.dumps(payload), media_type="application/geo+json", headers=headers)


async def _tile(
    slug: str,
    capability: str | None,
    z: int,
    x: int,
    y: int,
    db: AsyncSession,
    viewer: User | None,
) -> Response:
    max_zoom = get_settings().hosted_tile_max_zoom
    if z < 0 or z > max_zoom:
        raise HTTPException(
            status_code=400, detail=f"zoom must be between 0 and {max_zoom}"
        )
    _, version = await _service(db, slug, viewer, capability)
    cache_key = f"hosted:tile:{version.id}:{z}:{x}:{y}"
    try:
        cached = await redis_cache.get(cache_key)
    except Exception:
        cached = None
    if cached is not None:
        return Response(
            cached,
            media_type="application/vnd.mapbox-vector-tile",
            headers={
                "ETag": _etag(version, f"tile:{z}:{x}:{y}"),
                "Cache-Control": "public, max-age=31536000, immutable",
                "X-Cache": "HIT",
            },
        )
    layers = await _layers(db, version)
    chunks: list[bytes] = []
    # Each source layer is encoded separately and concatenated as a valid MVT.
    for layer in layers:
        tile = await db.scalar(
            text(
                """
                WITH bounds AS (SELECT ST_TileEnvelope(:z, :x, :y) AS geom),
                features AS (
                  SELECT f.feature_key AS id, f.properties::text AS properties,
                         ST_AsMVTGeom(
                           ST_Transform(ST_SetSRID(ST_GeomFromGeoJSON(f.geometry::text), 4326), 3857),
                           bounds.geom, 4096, 64, true
                         ) AS geom
                  FROM export_version_features f, bounds
                  WHERE f.version_layer_id = :layer_id
                    AND ST_Intersects(
                      ST_Transform(ST_SetSRID(ST_GeomFromGeoJSON(f.geometry::text), 4326), 3857),
                      bounds.geom
                    )
                  LIMIT 50000
                )
                SELECT ST_AsMVT(features, :layer_name, 4096, 'geom') FROM features
                """
            ),
            {
                "z": z,
                "x": x,
                "y": y,
                "layer_id": layer.id,
                "layer_name": layer.source_layer_name,
            },
        )
        if tile:
            chunks.append(bytes(tile))
    headers = {
        "ETag": _etag(version, f"tile:{z}:{x}:{y}"),
        "Cache-Control": "public, max-age=31536000, immutable",
    }
    payload = b"".join(chunks)
    try:
        await redis_cache.setex(cache_key, 86400, payload)
    except Exception:
        pass
    return Response(payload, media_type="application/vnd.mapbox-vector-tile", headers=headers)


@router.get("/{slug}/manifest")
async def public_manifest(
    request: Request,
    slug: str,
    db: AsyncSession = Depends(get_db),
    viewer: User | None = Depends(get_optional_user),
) -> Response:
    return _conditional(request, await _manifest(request, slug, None, db, viewer))


@router.get("/{slug}/style.json")
async def public_style(
    request: Request,
    slug: str,
    db: AsyncSession = Depends(get_db),
    viewer: User | None = Depends(get_optional_user),
) -> Response:
    return _conditional(request, await _style(request, slug, None, db, viewer))


@router.get("/{slug}/data.geojson")
async def public_geojson(
    request: Request,
    slug: str,
    bbox: str | None = None,
    limit: int = Query(default=10000, ge=1, le=50000),
    offset: int = Query(default=0, ge=0),
    fields: str | None = None,
    db: AsyncSession = Depends(get_db),
    viewer: User | None = Depends(get_optional_user),
) -> Response:
    return _conditional(
        request, await _geojson(slug, None, bbox, limit, offset, fields, db, viewer)
    )


@router.get("/{slug}/tiles/{z}/{x}/{y}.mvt")
async def public_tile(
    request: Request,
    slug: str,
    z: int,
    x: int,
    y: int,
    db: AsyncSession = Depends(get_db),
    viewer: User | None = Depends(get_optional_user),
) -> Response:
    return _conditional(request, await _tile(slug, None, z, x, y, db, viewer))


@router.get("/{slug}/t/{capability}/manifest")
async def token_manifest(
    request: Request,
    slug: str,
    capability: str,
    db: AsyncSession = Depends(get_db),
    viewer: User | None = Depends(get_optional_user),
) -> Response:
    return _conditional(
        request, await _manifest(request, slug, capability, db, viewer)
    )


@router.get("/{slug}/t/{capability}/style.json")
async def token_style(
    request: Request,
    slug: str,
    capability: str,
    db: AsyncSession = Depends(get_db),
    viewer: User | None = Depends(get_optional_user),
) -> Response:
    return _conditional(request, await _style(request, slug, capability, db, viewer))


@router.get("/{slug}/t/{capability}/data.geojson")
async def token_geojson(
    request: Request,
    slug: str,
    capability: str,
    bbox: str | None = None,
    limit: int = Query(default=10000, ge=1, le=50000),
    offset: int = Query(default=0, ge=0),
    fields: str | None = None,
    db: AsyncSession = Depends(get_db),
    viewer: User | None = Depends(get_optional_user),
) -> Response:
    return _conditional(
        request,
        await _geojson(slug, capability, bbox, limit, offset, fields, db, viewer),
    )


@router.get("/{slug}/t/{capability}/tiles/{z}/{x}/{y}.mvt")
async def token_tile(
    request: Request,
    slug: str,
    capability: str,
    z: int,
    x: int,
    y: int,
    db: AsyncSession = Depends(get_db),
    viewer: User | None = Depends(get_optional_user),
) -> Response:
    return _conditional(
        request, await _tile(slug, capability, z, x, y, db, viewer)
    )
