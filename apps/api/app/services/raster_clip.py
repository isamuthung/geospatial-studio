"""Window a catalog raster to the project study-area envelope (Tier III analog)."""

from __future__ import annotations

import io
import tempfile
from datetime import UTC, datetime
from pathlib import Path
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.lifecycle_errors import EMPTY_CLIP, encode_layer_error
from app.models import CatalogSource, Project, ProjectLayer
from app.services.artifact_storage import get_artifact_storage
from app.services.raster_color import colormap_from_color_table, colormap_from_src
from app.services.raster_detect import RasterIngestNotReady
from app.services.raster_ingest import (
    raster_artifact_key,
    raster_has_pixel_signal,
    raster_meta_from_document,
)
from app.services.study_area import get_study_area_geojson

RASTER_WINDOW_PREFIX = "project-rasters"


def raster_window_key(project_id: UUID | str, layer_id: UUID | str) -> str:
    return f"{RASTER_WINDOW_PREFIX}/{project_id}/{layer_id}/window.tif"


def raster_color_share_key(project_id: UUID | str, layer_id: UUID | str) -> str:
    return f"{RASTER_WINDOW_PREFIX}/{project_id}/{layer_id}/colors.json"


async def study_area_envelope(
    db: AsyncSession, project_id: UUID
) -> tuple[float, float, float, float] | None:
    row = (
        await db.execute(
            text(
                """
                SELECT
                  ST_XMin(ST_Envelope(study_area)) AS west,
                  ST_YMin(ST_Envelope(study_area)) AS south,
                  ST_XMax(ST_Envelope(study_area)) AS east,
                  ST_YMax(ST_Envelope(study_area)) AS north
                FROM projects
                WHERE id = CAST(:pid AS uuid) AND study_area IS NOT NULL
                """
            ),
            {"pid": str(project_id)},
        )
    ).mappings().first()
    if not row or row["west"] is None:
        return None
    return (
        float(row["west"]),
        float(row["south"]),
        float(row["east"]),
        float(row["north"]),
    )


def _bounds_overlap(
    a: tuple[float, float, float, float],
    b: tuple[float, float, float, float],
) -> bool:
    return not (a[2] <= b[0] or b[2] <= a[0] or a[3] <= b[1] or b[3] <= a[1])


def _geoms_in_src_crs(geojson: dict | None, src) -> list | None:
    if not isinstance(geojson, dict):
        return None
    gtype = str(geojson.get("type") or "")
    if gtype == "FeatureCollection":
        geoms = [
            f.get("geometry")
            for f in (geojson.get("features") or [])
            if isinstance(f, dict) and f.get("geometry")
        ]
    elif gtype == "Feature":
        geoms = [geojson.get("geometry")] if geojson.get("geometry") else []
    elif gtype:
        geoms = [geojson]
    else:
        return None
    geoms = [g for g in geoms if isinstance(g, dict)]
    if not geoms:
        return None
    try:
        from rasterio.warp import transform_geom
    except Exception:
        return geoms
    out = []
    for geom in geoms:
        try:
            if src.crs:
                out.append(transform_geom("EPSG:4326", src.crs, geom))
            else:
                out.append(geom)
        except Exception:
            out.append(geom)
    return out or None


def window_raster_bytes(
    src_bytes: bytes,
    envelope_wgs84: tuple[float, float, float, float],
    color_table: list | None = None,
    mask_geojson: dict | None = None,
) -> bytes | None:
    """Crop a GeoTIFF to the study-area polygon (bbox fallback). None when empty."""
    try:
        import rasterio
        from rasterio.mask import mask as rio_mask
        from rasterio.windows import Window, from_bounds
        from rasterio.warp import transform_bounds
    except ImportError as exc:
        raise RasterIngestNotReady(
            "Raster Map Window Needs rasterio On This API."
        ) from exc

    west, south, east, north = envelope_wgs84
    with rasterio.open(io.BytesIO(src_bytes)) as src:
        if src.count < 1 or src.width < 1 or src.height < 1:
            return None
        colormap = colormap_from_src(src) or colormap_from_color_table(color_table)
        nodata = src.nodata
        if (
            nodata is None
            and src.count == 1
            and str(src.dtypes[0]).startswith(("uint", "int"))
        ):
            nodata = 0
        geoms = _geoms_in_src_crs(mask_geojson, src)
        masked = None
        transform = None
        if geoms:
            try:
                masked, transform = rio_mask(
                    src,
                    geoms,
                    crop=True,
                    nodata=nodata if nodata is not None else 0,
                    all_touched=True,
                    filled=True,
                )
            except Exception:
                masked = None
        if masked is None:
            try:
                if src.crs:
                    left, bottom, right, top = transform_bounds(
                        "EPSG:4326", src.crs, west, south, east, north, densify_pts=21
                    )
                else:
                    left, bottom, right, top = west, south, east, north
            except Exception:
                left, bottom, right, top = west, south, east, north
            window = from_bounds(left, bottom, right, top, transform=src.transform)
            window = window.intersection(Window(0, 0, src.width, src.height))
            window = window.round_offsets().round_lengths()
            if window.width < 1 or window.height < 1:
                return None
            masked = src.read(window=window)
            transform = src.window_transform(window)
        if masked is None or masked.size == 0:
            return None
        height, width = int(masked.shape[-2]), int(masked.shape[-1])
        if width < 1 or height < 1:
            return None
        profile = src.profile.copy()
        tiled = width >= 16 and height >= 16
        block_x = max(16, min(512, width - (width % 16)))
        block_y = max(16, min(512, height - (height % 16)))
        profile.update(
            driver="GTiff",
            height=height,
            width=width,
            transform=transform,
            tiled=tiled,
            compress="deflate",
            nodata=nodata,
        )
        if tiled:
            profile.update(blockxsize=block_x, blockysize=block_y)
        else:
            profile.pop("blockxsize", None)
            profile.pop("blockysize", None)
            profile.pop("tiled", None)
        if colormap and src.count == 1 and str(src.dtypes[0]).startswith("uint"):
            profile.update(photometric="palette")
        with tempfile.TemporaryDirectory() as tmp:
            dest = Path(tmp) / "window.tif"
            with rasterio.open(dest, "w", **profile) as dst:
                dst.write(masked)
                if colormap:
                    try:
                        dst.write_colormap(1, colormap)
                    except Exception:
                        pass
            with rasterio.open(dest) as check:
                if not raster_has_pixel_signal(check, nodata):
                    return None
            data = dest.read_bytes()
            return data or None


async def clip_raster_project_layer(
    db: AsyncSession,
    project: Project,
    layer: ProjectLayer,
    source: CatalogSource,
) -> ProjectLayer:
    """Store a study-area window of the catalog COG. No PostGIS features."""
    envelope = await study_area_envelope(db, project.id)
    key = str(
        raster_meta_from_document(source.document).get("artifactKey")
        or raster_artifact_key(source.id)
    ).strip()
    storage = get_artifact_storage()
    window_key = raster_window_key(project.id, layer.id)

    async def _mark_empty() -> ProjectLayer:
        try:
            await storage.delete(window_key)
        except Exception:
            pass
        layer.feature_count = 0
        layer.clipped_at = datetime.now(UTC)
        layer.status = "clipped"
        layer.error_message = encode_layer_error(
            EMPTY_CLIP,
            "No raster cells intersect the study area",
        )
        await db.flush()
        return layer

    live = raster_meta_from_document(source.document)
    if str(live.get("mode") or "") == "live":
        from app.services.live_raster import extent_overlaps_wgs84, raster_live_key
        import json

        extent = live.get("extent3857")
        if envelope is None:
            return await _mark_empty()
        if (
            isinstance(extent, list)
            and len(extent) == 4
            and not extent_overlaps_wgs84(
                [float(v) for v in extent],
                envelope[0],
                envelope[1],
                envelope[2],
                envelope[3],
            )
        ):
            return await _mark_empty()
        spec = {
            "serviceUrl": live.get("serviceUrl"),
            "origin": live.get("origin"),
            "lods": live.get("lods"),
            "extent3857": extent,
            "legendKey": live.get("legendKey"),
        }
        await storage.put(
            raster_live_key(project.id, layer.id),
            json.dumps(spec).encode(),
            "application/json",
        )
        layer.feature_count = 1
        layer.clipped_at = datetime.now(UTC)
        layer.status = "clipped"
        layer.error_message = None
        await db.flush()
        return layer

    if envelope is None or not key:
        return await _mark_empty()

    src_bounds = raster_meta_from_document(source.document).get("bounds")
    if (
        isinstance(src_bounds, list)
        and len(src_bounds) == 4
        and not _bounds_overlap(
            envelope,
            (
                float(src_bounds[0]),
                float(src_bounds[1]),
                float(src_bounds[2]),
                float(src_bounds[3]),
            ),
        )
    ):
        return await _mark_empty()

    try:
        raw = await storage.get(key)
    except Exception:
        return await _mark_empty()

    cropped = window_raster_bytes(
        raw,
        envelope,
        color_table=raster_meta_from_document(source.document).get("colorTable"),
        mask_geojson=await get_study_area_geojson(db, project.id),
    )
    if not cropped:
        return await _mark_empty()

    await storage.put(window_key, cropped, "image/tiff")
    layer.feature_count = 1
    layer.clipped_at = datetime.now(UTC)
    layer.status = "clipped"
    layer.error_message = None
    await db.flush()
    return layer


async def clip_image_project_layer(
    db: AsyncSession,
    project: Project,
    layer: ProjectLayer,
    source: CatalogSource,
) -> ProjectLayer:
    """Remember a live image service for this project. Pixels stay on the service."""
    from app.services.live_raster import extent_overlaps_wgs84, raster_live_key
    import json

    envelope = await study_area_envelope(db, project.id)
    image = {}
    if isinstance(source.document, dict) and isinstance(source.document.get("image"), dict):
        image = source.document["image"]
    service = str(image.get("serviceUrl") or source.api_service_url or "").strip()
    extent = image.get("extent3857")
    window_key = raster_live_key(project.id, layer.id)

    async def _mark_empty(message: str) -> ProjectLayer:
        try:
            await get_artifact_storage().delete(window_key)
        except Exception:
            pass
        layer.feature_count = 0
        layer.clipped_at = datetime.now(UTC)
        layer.status = "clipped"
        layer.error_message = encode_layer_error(EMPTY_CLIP, message)
        await db.flush()
        return layer

    if not service:
        return await _mark_empty("This image has no service link")
    if envelope is None:
        return await _mark_empty("Project has no study area")
    if (
        isinstance(extent, list)
        and len(extent) == 4
        and not extent_overlaps_wgs84(
            [float(v) for v in extent],
            envelope[0],
            envelope[1],
            envelope[2],
            envelope[3],
        )
    ):
        return await _mark_empty("This image does not cover the study area")
    spec = {"mode": "image", "serviceUrl": service, "extent3857": extent}
    await get_artifact_storage().put(
        window_key,
        json.dumps(spec).encode(),
        "application/json",
    )
    layer.feature_count = 1
    layer.clipped_at = datetime.now(UTC)
    layer.status = "clipped"
    layer.error_message = None
    await db.flush()
    return layer


async def delete_raster_window(project_id: UUID, layer_id: UUID) -> None:
    from app.services.live_raster import raster_live_key

    storage = get_artifact_storage()
    try:
        await storage.delete_prefix(f"{RASTER_WINDOW_PREFIX}/{project_id}/{layer_id}")
    except Exception:
        for key in (
            raster_window_key(project_id, layer_id),
            raster_live_key(project_id, layer_id),
            raster_color_share_key(project_id, layer_id),
        ):
            try:
                await storage.delete(key)
            except Exception:
                continue
