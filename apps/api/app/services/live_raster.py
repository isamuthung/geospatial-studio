"""Live ArcGIS ImageServer rasters.

Tiles stay on the remote service. We decode class codes, paint the service's
default colors, and count those codes inside a polygon. The statewide grid
is never copied.
"""

from __future__ import annotations

import json
import math
import struct
import zlib
from uuid import UUID

import httpx
import numpy as np
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm.attributes import flag_modified

from app.models import CatalogSource, ProjectLayer
from app.services.artifact_storage import get_artifact_storage
from app.services.raster_tiles import TILE_SIZE, _EMPTY_PNG, tile_bounds_3857

_MERCATOR_R = 6378137.0
_MAX_SUMMARY_TILES = 80
_LEGEND_CACHE: dict[str, tuple[np.ndarray, dict[int, str]]] = {}


def raster_live_key(project_id: UUID | str, layer_id: UUID | str) -> str:
    return f"project-rasters/{project_id}/{layer_id}/live.json"


def _channel(value: object) -> int:
    try:
        number = float(value or 0)
    except (TypeError, ValueError):
        return 0
    if number <= 1:
        number *= 255
    return max(0, min(255, int(round(number))))


def compact_legend(table: dict) -> list[list]:
    rows: list[list] = []
    for feature in table.get("features") or []:
        if not isinstance(feature, dict):
            continue
        attrs = feature.get("attributes")
        if not isinstance(attrs, dict) or attrs.get("Value") is None:
            continue
        try:
            value = int(attrs["Value"])
        except (TypeError, ValueError):
            continue
        name = str(
            attrs.get("WHRNAME")
            or attrs.get("CLASSNAME")
            or attrs.get("LIFEFORM")
            or value
        ).strip()[:80]
        rows.append(
            [
                value,
                _channel(attrs.get("Red")),
                _channel(attrs.get("Green")),
                _channel(attrs.get("Blue")),
                name or str(value),
            ]
        )
    return rows


def legend_lookup(rows: list) -> tuple[np.ndarray, dict[int, str]]:
    max_value = 0
    for row in rows:
        if isinstance(row, list) and row:
            max_value = max(max_value, int(row[0]))
    lut = np.zeros((max_value + 1, 4), dtype=np.uint8)
    names: dict[int, str] = {}
    for row in rows:
        if not isinstance(row, list) or len(row) < 5:
            continue
        value = int(row[0])
        if value < 0 or value > max_value:
            continue
        lut[value] = (int(row[1]), int(row[2]), int(row[3]), 255)
        names[value] = str(row[4])
    return lut, names


def encode_rgba_png(rgba: np.ndarray) -> bytes:
    height, width, _ = rgba.shape
    raw = b"".join(b"\x00" + rgba[y].tobytes() for y in range(height))

    def chunk(tag: bytes, data: bytes) -> bytes:
        return (
            struct.pack(">I", len(data))
            + tag
            + data
            + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
        )

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"IDAT", zlib.compress(raw, 6))
        + chunk(b"IEND", b"")
    )


def pick_lod(lods: list[dict], desired_res: float) -> dict:
    ordered = sorted(lods, key=lambda item: float(item["resolution"]), reverse=True)
    chosen = ordered[0]
    floor = desired_res * 0.75
    for lod in ordered:
        if float(lod["resolution"]) >= floor:
            chosen = lod
        else:
            break
    return chosen


def _even_samples(start: int, end: int, count: int) -> list[int]:
    if end < start:
        return []
    span = end - start
    if span + 1 <= count:
        return list(range(start, end + 1))
    return [start + int(round(i * span / (count - 1))) for i in range(count)]


def _soften_wide(out: np.ndarray) -> None:
    """Average neighboring colors so a coarse sample reads as a gradient."""
    from app.services.raster_tiles import TILE_SIZE, _resize_rgba

    chw = np.transpose(out, (2, 0, 1))
    small = _resize_rgba(chw, max(32, TILE_SIZE // 4))
    soft = _resize_rgba(small, TILE_SIZE)
    out[:] = np.transpose(soft, (1, 2, 0))


def _mercator_to_lnglat(x: float, y: float) -> tuple[float, float]:
    lng = x * 180.0 / (_MERCATOR_R * math.pi)
    lat = math.degrees(2 * math.atan(math.exp(y / _MERCATOR_R)) - math.pi / 2)
    return lng, lat


def extent_overlaps_wgs84(
    extent3857: list[float],
    west: float,
    south: float,
    east: float,
    north: float,
) -> bool:
    lng0, lat0 = _mercator_to_lnglat(extent3857[0], extent3857[1])
    lng1, lat1 = _mercator_to_lnglat(extent3857[2], extent3857[3])
    left, right = sorted((lng0, lng1))
    bottom, top = sorted((lat0, lat1))
    return not (east <= left or right <= west or north <= bottom or top <= south)


def _decode_lerc(blob: bytes) -> np.ndarray | None:
    try:
        import lerc
    except ImportError:
        return None
    decoded = lerc.decode(blob)
    grid = decoded[1] if isinstance(decoded, tuple) and len(decoded) > 1 else decoded
    array = np.asarray(grid)
    if array.ndim != 2:
        return None
    return array


def paint_classes(values: np.ndarray, lut: np.ndarray) -> np.ndarray:
    flat = np.clip(values.astype(np.int64), 0, lut.shape[0] - 1)
    painted = lut[flat]
    painted[values <= 0] = (0, 0, 0, 0)
    return painted


async def _read_json(url: str, max_bytes: int) -> dict:
    from app.services.safe_http import safe_get

    response = await safe_get(
        url,
        max_bytes=max_bytes,
        timeout_seconds=60.0,
        accept="application/json",
    )
    if response.status_code >= 400:
        raise ValueError(f"Image service returned HTTP {response.status_code}")
    payload = response.json()
    if not isinstance(payload, dict):
        raise ValueError("Image service did not return JSON")
    if isinstance(payload.get("error"), dict):
        detail = str(payload["error"].get("message") or "rejected the link")
        raise ValueError(detail)
    return payload


def image_export_template(service_url: str) -> str:
    """MapLibre raster URL. The service reprojects each tile into Web Mercator."""
    base = service_url.strip().rstrip("/")
    return (
        f"{base}/exportImage?bbox={{bbox-epsg-3857}}"
        "&bboxSR=3857&imageSR=3857&size=256,256&format=png32"
        "&transparent=true&f=image"
    )


def _service_wkid(meta: dict) -> int | None:
    extent = meta.get("extent") if isinstance(meta.get("extent"), dict) else {}
    sr = extent.get("spatialReference") if isinstance(extent.get("spatialReference"), dict) else {}
    if not sr:
        raw = meta.get("spatialReference")
        sr = raw if isinstance(raw, dict) else {}
    wkid = sr.get("latestWkid") or sr.get("wkid")
    try:
        return int(wkid)
    except (TypeError, ValueError):
        return None


def imagery_bounds(meta: dict) -> tuple[list[float] | None, list[float] | None]:
    """Web Mercator extent and WGS84 bounds from an ImageServer description."""
    extent = meta.get("extent") if isinstance(meta.get("extent"), dict) else {}
    try:
        xmin = float(extent["xmin"])
        ymin = float(extent["ymin"])
        xmax = float(extent["xmax"])
        ymax = float(extent["ymax"])
    except (KeyError, TypeError, ValueError):
        return None, None
    wkid = _service_wkid(meta)
    if wkid in {3857, 102100, 102113, 900913}:
        west, south = _mercator_to_lnglat(xmin, ymin)
        east, north = _mercator_to_lnglat(xmax, ymax)
        return [xmin, ymin, xmax, ymax], [west, south, east, north]
    if wkid in {4326, 4269, 84} or (
        wkid is None and max(abs(xmin), abs(xmax)) <= 180 and max(abs(ymin), abs(ymax)) <= 90
    ):
        return _extent_from_lnglat(xmin, ymin, xmax, ymax)
    if wkid:
        try:
            from pyproj import Transformer

            transformer = Transformer.from_crs(
                f"EPSG:{int(wkid)}", "EPSG:4326", always_xy=True
            )
            corners = (
                transformer.transform(xmin, ymin),
                transformer.transform(xmin, ymax),
                transformer.transform(xmax, ymin),
                transformer.transform(xmax, ymax),
            )
            lngs = [float(pt[0]) for pt in corners]
            lats = [float(pt[1]) for pt in corners]
            if not all(-180.0 <= lng <= 180.0 and -90.0 <= lat <= 90.0 for lng, lat in zip(lngs, lats)):
                return None, None
            return _extent_from_lnglat(min(lngs), min(lats), max(lngs), max(lats))
        except Exception:
            return None, None
    return None, None


def _extent_from_lnglat(
    xmin: float, ymin: float, xmax: float, ymax: float
) -> tuple[list[float], list[float]]:
    def merc(lng: float, lat: float) -> tuple[float, float]:
        clamped = max(min(lat, 85.05112878), -85.05112878)
        x = lng * _MERCATOR_R * math.pi / 180.0
        y = _MERCATOR_R * math.log(math.tan(math.pi / 4 + math.radians(clamped) / 2))
        return x, y

    x0, y0 = merc(xmin, ymin)
    x1, y1 = merc(xmax, ymax)
    return [min(x0, x1), min(y0, y1), max(x0, x1), max(y0, y1)], [
        min(xmin, xmax),
        min(ymin, ymax),
        max(xmin, xmax),
        max(ymin, ymax),
    ]


def _store_live_imagery(source: CatalogSource, service_url: str, meta: dict) -> None:
    """Photographic ImageServer. Tiles stay on the service."""
    extent3857, bounds = imagery_bounds(meta)
    doc = dict(source.document or {})
    doc["coverageKind"] = "image"
    doc.pop("raster", None)
    image: dict = {
        "mode": "live",
        "serviceUrl": service_url,
        "wkid": _service_wkid(meta),
    }
    if extent3857:
        image["extent3857"] = extent3857
    if bounds:
        image["bounds"] = bounds
        source.bbox = bounds
    doc["image"] = image
    source.document = doc
    flag_modified(source, "document")
    source.ingest_status = "ingested"
    source.feature_count = 0


async def load_live_image_service(
    db: AsyncSession,
    source: CatalogSource,
    service_url: str,
) -> None:
    """Store a class grid, or a photographic image service. Do not copy pixels."""
    meta = await _read_json(f"{service_url}?f=json", 2_000_000)
    thematic = "Thematic" in str(meta.get("serviceDataType") or "")
    table: dict = {}
    legend: list[list] = []
    try:
        loaded = await _read_json(
            f"{service_url}/rasterAttributeTable?f=json",
            40_000_000,
        )
        if isinstance(loaded, dict):
            table = loaded
            legend = compact_legend(table)
    except ValueError:
        legend = []
    if not thematic and not legend:
        _store_live_imagery(source, service_url, meta)
        await db.flush()
        return
    if not legend:
        raise ValueError("This ImageServer has no class table to name the cells")
    tile = meta.get("tileInfo") if isinstance(meta.get("tileInfo"), dict) else {}
    origin = tile.get("origin") if isinstance(tile.get("origin"), dict) else {}
    lods = [
        {"level": int(lod["level"]), "resolution": float(lod["resolution"])}
        for lod in (tile.get("lods") or [])
        if isinstance(lod, dict) and "level" in lod and "resolution" in lod
    ]
    extent = meta.get("extent") if isinstance(meta.get("extent"), dict) else {}
    if not lods or "x" not in origin or "xmin" not in extent:
        raise ValueError("This ImageServer does not publish a tile cache")
    legend = compact_legend(table)
    if not legend:
        raise ValueError("This ImageServer has no class table to name the cells")
    from app.services.raster_classification import legend_from_arcgis_table

    class_legend = legend_from_arcgis_table(table)
    key = f"catalog-rasters/{source.id}/legend.json"
    await get_artifact_storage().put(
        key,
        json.dumps(legend, separators=(",", ":")).encode(),
        "application/json",
    )
    doc = dict(source.document or {})
    doc["coverageKind"] = "raster"
    doc["raster"] = {
        "mode": "live",
        "serviceUrl": service_url,
        "origin": [float(origin["x"]), float(origin["y"])],
        "lods": lods,
        "extent3857": [
            float(extent["xmin"]),
            float(extent["ymin"]),
            float(extent["xmax"]),
            float(extent["ymax"]),
        ],
        "legendKey": key,
        "classCount": len(legend),
    }
    if class_legend.get("columns"):
        doc["raster"]["legend"] = {
            "columns": class_legend["columns"],
            "entries": class_legend["entries"],
            "source": class_legend.get("source") or "attribute_table",
            "charts": class_legend.get("charts") or [],
        }
    source.document = doc
    flag_modified(source, "document")
    source.ingest_status = "ingested"
    source.feature_count = 0
    await db.flush()


async def _load_json_artifact(key: str) -> dict | list | None:
    try:
        raw = await get_artifact_storage().get(key)
    except Exception:
        return None
    if not raw:
        return None
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        return None


async def cached_legend(key: str) -> tuple[np.ndarray, dict[int, str]] | None:
    hit = _LEGEND_CACHE.get(key)
    if hit is not None:
        return hit
    payload = await _load_json_artifact(key)
    if not isinstance(payload, list):
        return None
    built = legend_lookup(payload)
    _LEGEND_CACHE[key] = built
    return built


async def render_image_tile(
    spec: dict, z: int, x: int, y: int, mask=None
) -> bytes:
    """One Web Mercator PNG from ImageServer exportImage."""
    service = str(spec.get("serviceUrl") or "").rstrip("/")
    if not service:
        return _EMPTY_PNG
    minx, miny, maxx, maxy = tile_bounds_3857(z, x, y)
    extent = spec.get("extent3857")
    if (
        isinstance(extent, list)
        and len(extent) == 4
        and (
            maxx <= float(extent[0])
            or float(extent[2]) <= minx
            or maxy <= float(extent[1])
            or float(extent[3]) <= miny
        )
    ):
        return _EMPTY_PNG
    if tile_misses_mask(mask, minx, miny, maxx, maxy):
        return _EMPTY_PNG
    url = (
        f"{service}/exportImage?bbox={minx},{miny},{maxx},{maxy}"
        "&bboxSR=3857&imageSR=3857&size=256,256&format=png32"
        "&transparent=true&f=image"
    )
    from app.services.safe_http import safe_get

    try:
        response = await safe_get(url, max_bytes=2_000_000, timeout_seconds=25.0, accept="image/png")
    except Exception:
        return _EMPTY_PNG
    body = response.content or b""
    if response.status_code >= 400 or not body.startswith(b"\x89PNG"):
        return _EMPTY_PNG
    return body


async def render_live_tile(
    spec: dict, z: int, x: int, y: int, mask=None, wide: bool = False
) -> bytes:
    if str(spec.get("mode") or "") == "image":
        return await render_image_tile(spec, z, x, y, mask)
    extent = spec.get("extent3857")
    origin = spec.get("origin")
    lods = spec.get("lods")
    service = str(spec.get("serviceUrl") or "").rstrip("/")
    legend_key = str(spec.get("legendKey") or "")
    if (
        not service
        or not isinstance(extent, list)
        or len(extent) != 4
        or not isinstance(origin, list)
        or len(origin) != 2
        or not isinstance(lods, list)
        or not lods
    ):
        return _EMPTY_PNG
    minx, miny, maxx, maxy = tile_bounds_3857(z, x, y)
    if maxx <= extent[0] or extent[2] <= minx or maxy <= extent[1] or extent[3] <= miny:
        return _EMPTY_PNG
    if tile_misses_mask(mask, minx, miny, maxx, maxy):
        return _EMPTY_PNG
    legend = await cached_legend(legend_key)
    if legend is None:
        return _EMPTY_PNG
    lut, _names = legend
    desired = (maxx - minx) / TILE_SIZE
    lod = pick_lod(lods, desired)
    if wide:
        # Prefer a coarser level that still covers this view in a few tiles.
        ordered = sorted(lods, key=lambda item: float(item["resolution"]))
        for candidate in ordered:
            source_span = float(candidate["resolution"]) * TILE_SIZE
            across = max(1, math.ceil((maxx - minx) / max(source_span, 1e-6)))
            lod = candidate
            if across <= 2:
                break
    resolution = float(lod["resolution"])
    level = int(lod["level"])
    span = resolution * TILE_SIZE
    origin_x, origin_y = float(origin[0]), float(origin[1])
    col0 = math.floor((minx - origin_x) / span)
    col1 = math.floor(((maxx - 1e-6) - origin_x) / span)
    row0 = math.floor((origin_y - maxy) / span)
    row1 = math.floor((origin_y - (miny + 1e-6)) / span)
    if not wide and (col1 - col0 > 6 or row1 - row0 > 6):
        return _EMPTY_PNG
    cols = _even_samples(col0, col1, 2 if wide else col1 - col0 + 1)
    rows = _even_samples(row0, row1, 2 if wide else row1 - row0 + 1)
    out = np.zeros((TILE_SIZE, TILE_SIZE, 4), dtype=np.uint8)
    async with httpx.AsyncClient(timeout=20.0) as client:
        for row_i, row in enumerate(rows):
            for col_i, col in enumerate(cols):
                if row < 0 or col < 0:
                    continue
                url = f"{service}/tile/{level}/{row}/{col}"
                try:
                    response = await client.get(url)
                except httpx.HTTPError:
                    continue
                if response.status_code != 200 or not response.content:
                    continue
                grid = _decode_lerc(response.content)
                if grid is None:
                    continue
                next_col = cols[col_i + 1] if col_i + 1 < len(cols) else col1 + 1
                next_row = rows[row_i + 1] if row_i + 1 < len(rows) else row1 + 1
                stretch = max(1, next_col - col, next_row - row) if wide else 1
                tile_minx = origin_x + col * span
                tile_maxy = origin_y - row * span
                _blend_tile(
                    out,
                    grid,
                    lut,
                    minx,
                    miny,
                    maxx,
                    maxy,
                    tile_minx,
                    tile_maxy,
                    resolution * stretch,
                )
    if wide:
        _soften_wide(out)
    mask_rgba_outside_geom(out, mask, minx, miny, maxx, maxy)
    if not np.any(out[:, :, 3]):
        return _EMPTY_PNG
    return encode_rgba_png(out)


def _blend_tile(
    out: np.ndarray,
    grid: np.ndarray,
    lut: np.ndarray,
    minx: float,
    miny: float,
    maxx: float,
    maxy: float,
    tile_minx: float,
    tile_maxy: float,
    resolution: float,
) -> None:
    pixel_x = (maxx - minx) / TILE_SIZE
    pixel_y = (maxy - miny) / TILE_SIZE
    tile_h, tile_w = grid.shape
    tile_maxx = tile_minx + tile_w * resolution
    tile_miny = tile_maxy - tile_h * resolution
    c0 = max(0, int(math.floor((tile_minx - minx) / pixel_x)))
    c1 = min(TILE_SIZE, int(math.ceil((tile_maxx - minx) / pixel_x)))
    r0 = max(0, int(math.floor((maxy - tile_maxy) / pixel_y)))
    r1 = min(TILE_SIZE, int(math.ceil((maxy - tile_miny) / pixel_y)))
    if c0 >= c1 or r0 >= r1:
        return
    cols = np.arange(c0, c1)
    rows = np.arange(r0, r1)
    xs = minx + (cols + 0.5) * pixel_x
    ys = maxy - (rows + 0.5) * pixel_y
    src_c = np.clip(np.floor((xs - tile_minx) / resolution).astype(int), 0, tile_w - 1)
    src_r = np.clip(np.floor((tile_maxy - ys) / resolution).astype(int), 0, tile_h - 1)
    sample = grid[np.ix_(src_r, src_c)]
    painted = paint_classes(sample, lut)
    dest = out[r0:r1, c0:c1]
    write = painted[:, :, 3] > 0
    dest[write] = painted[write]


async def summarize_live_raster(
    db: AsyncSession,
    *,
    spec: dict,
    geom_geojson: dict,
) -> dict:
    legend_key = str(spec.get("legendKey") or "")
    legend = await cached_legend(legend_key)
    if legend is None:
        raise ValueError("This live raster has no class table")
    _lut, names = legend
    from shapely.geometry import shape

    geom = shape(geom_geojson)
    if geom.is_empty:
        raise ValueError("The region has no area")
    minx, miny, maxx, maxy = geom.bounds
    extent = spec.get("extent3857") or []
    if len(extent) == 4:
        minx, miny = max(minx, float(extent[0])), max(miny, float(extent[1]))
        maxx, maxy = min(maxx, float(extent[2])), min(maxy, float(extent[3]))
    if maxx <= minx or maxy <= miny:
        return {"rows": [], "cells": 0, "resolution": None}
    lods = spec.get("lods") or []
    if not lods:
        raise ValueError("This live raster has no tile levels")
    origin = spec.get("origin") or [0, 0]
    service = str(spec.get("serviceUrl") or "").rstrip("/")
    width = max(maxx - minx, 1.0)
    height = max(maxy - miny, 1.0)
    ordered = sorted(lods, key=lambda item: float(item["resolution"]))
    chosen = ordered[-1]
    for lod in ordered:
        span = float(lod["resolution"]) * TILE_SIZE
        tiles = math.ceil(width / span) * math.ceil(height / span)
        chosen = lod
        if tiles <= _MAX_SUMMARY_TILES:
            break
    resolution = float(chosen["resolution"])
    level = int(chosen["level"])
    span = resolution * TILE_SIZE
    origin_x, origin_y = float(origin[0]), float(origin[1])
    col0 = math.floor((minx - origin_x) / span)
    col1 = math.floor(((maxx - 1e-6) - origin_x) / span)
    row0 = math.floor((origin_y - maxy) / span)
    row1 = math.floor((origin_y - (miny + 1e-6)) / span)
    counts: dict[int, int] = {}
    async with httpx.AsyncClient(timeout=20.0) as client:
        for row in range(max(0, row0), row1 + 1):
            for col in range(max(0, col0), col1 + 1):
                url = f"{service}/tile/{level}/{row}/{col}"
                try:
                    response = await client.get(url)
                except httpx.HTTPError:
                    continue
                if response.status_code != 200 or not response.content:
                    continue
                grid = _decode_lerc(response.content)
                if grid is None:
                    continue
                tile_h, tile_w = grid.shape
                tile_minx = origin_x + col * span
                tile_maxy = origin_y - row * span
                xs = tile_minx + (np.arange(tile_w) + 0.5) * resolution
                ys = tile_maxy - (np.arange(tile_h) + 0.5) * resolution
                xx, yy = np.meshgrid(xs, ys)
                inside = shapely_contains(geom, xx, yy)
                if not np.any(inside):
                    continue
                vals = grid[inside].astype(np.int64)
                vals = vals[vals > 0]
                if vals.size == 0:
                    continue
                uniq, freq = np.unique(vals, return_counts=True)
                for value, count in zip(uniq.tolist(), freq.tolist()):
                    counts[int(value)] = counts.get(int(value), 0) + int(count)
    total = sum(counts.values())
    grouped: dict[tuple[str, str], int] = {}
    for value, count in counts.items():
        name = names.get(value, str(value))
        color = _color_hex(legend[0], value)
        key = (name, color)
        grouped[key] = grouped.get(key, 0) + count
    ranked = sorted(grouped.items(), key=lambda item: item[1], reverse=True)
    shown = ranked[:40]
    rows = [
        {
            "name": name,
            "color": color,
            "cells": count,
            "areaKm2": round(count * resolution * resolution / 1_000_000, 3),
            "share": round(count / total, 4) if total else 0,
        }
        for (name, color), count in shown
    ]
    return {
        "rows": rows,
        "cells": total,
        "resolution": resolution,
        "omitted": max(0, len(ranked) - len(shown)),
    }


def shapely_contains(geom, xx: np.ndarray, yy: np.ndarray) -> np.ndarray:
    from shapely import contains_xy

    return contains_xy(geom, xx, yy)


def tile_misses_mask(
    geom,
    minx: float,
    miny: float,
    maxx: float,
    maxy: float,
) -> bool:
    """True when this tile cannot contain any study-area pixel."""
    if geom is None or geom.is_empty:
        return False
    gx0, gy0, gx1, gy1 = geom.bounds
    return maxx <= gx0 or gx1 <= minx or maxy <= gy0 or gy1 <= miny


def mask_rgba_outside_geom(
    out: np.ndarray,
    geom,
    minx: float,
    miny: float,
    maxx: float,
    maxy: float,
) -> None:
    """Drop pixels whose center is outside the study-area polygon."""
    if geom is None or geom.is_empty or out.size == 0:
        return
    if tile_misses_mask(geom, minx, miny, maxx, maxy):
        out[:, :, 3] = 0
        return
    from shapely.geometry import box

    if geom.covers(box(minx, miny, maxx, maxy)):
        return
    height, width = out.shape[:2]
    xs = minx + (np.arange(width) + 0.5) * ((maxx - minx) / width)
    ys = maxy - (np.arange(height) + 0.5) * ((maxy - miny) / height)
    xx, yy = np.meshgrid(xs, ys)
    inside = shapely_contains(geom, xx, yy)
    out[:, :, 3] = np.where(inside, out[:, :, 3], 0)


_STUDY_MASK: dict[str, tuple[str, object]] = {}


async def cached_study_mask(db, project_id: UUID):
    """Study-area polygon in Web Mercator, reused across tiles."""
    stamp = (
        await db.execute(
            text(
                """
                SELECT updated_at::text
                FROM projects
                WHERE id = CAST(:pid AS uuid)
                """
            ),
            {"pid": str(project_id)},
        )
    ).scalar_one_or_none()
    key = str(project_id)
    hit = _STUDY_MASK.get(key)
    if hit is not None and hit[0] == str(stamp):
        return hit[1]
    raw = (
        await db.execute(
            text(
                """
                SELECT ST_AsGeoJSON(
                  ST_Transform(
                    ST_SimplifyPreserveTopology(study_area, 0.0005),
                    3857
                  )
                )
                FROM projects
                WHERE id = CAST(:pid AS uuid) AND study_area IS NOT NULL
                """
            ),
            {"pid": str(project_id)},
        )
    ).scalar_one_or_none()
    geom = None
    if raw:
        from shapely.geometry import shape

        geom = shape(json.loads(raw))
        if not geom.is_valid:
            geom = geom.buffer(0)
    _STUDY_MASK[key] = (str(stamp), geom)
    return geom


def _color_hex(lut: np.ndarray, value: int) -> str:
    if value < 0 or value >= lut.shape[0]:
        return "#cccccc"
    red, green, blue, alpha = (int(channel) for channel in lut[value])
    if alpha == 0:
        return "#cccccc"
    return f"#{red:02x}{green:02x}{blue:02x}"


async def zone_geojson_4326(
    db: AsyncSession,
    *,
    project_id: UUID,
    zone_layer_id: str | None,
) -> dict:
    """Study area or layer union in WGS 84, for zonal stats in the raster CRS."""
    if not zone_layer_id or zone_layer_id == "__study_area__":
        row = (
            await db.execute(
                text(
                    """
                    SELECT ST_AsGeoJSON(study_area) AS g
                    FROM projects
                    WHERE id = CAST(:pid AS uuid) AND study_area IS NOT NULL
                    """
                ),
                {"pid": str(project_id)},
            )
        ).scalar_one_or_none()
    else:
        row = (
            await db.execute(
                text(
                    """
                    SELECT ST_AsGeoJSON(
                      ST_SetSRID(ST_UnaryUnion(ST_Collect(ST_MakeValid(geom))), 4326)
                    ) AS g
                    FROM project_layer_features
                    WHERE project_layer_id = CAST(:lid AS uuid)
                      AND geom IS NOT NULL
                    """
                ),
                {"lid": zone_layer_id},
            )
        ).scalar_one_or_none()
    if not row:
        raise ValueError("That region has no geometry")
    parsed = json.loads(row)
    if not isinstance(parsed, dict):
        raise ValueError("That region has no geometry")
    return parsed


async def zone_geojson_3857(
    db: AsyncSession,
    *,
    project_id: UUID,
    zone_layer_id: str | None,
) -> dict:
    if not zone_layer_id or zone_layer_id == "__study_area__":
        row = (
            await db.execute(
                text(
                    """
                    SELECT ST_AsGeoJSON(ST_Transform(study_area, 3857)) AS g
                    FROM projects
                    WHERE id = CAST(:pid AS uuid) AND study_area IS NOT NULL
                    """
                ),
                {"pid": str(project_id)},
            )
        ).scalar_one_or_none()
    else:
        row = (
            await db.execute(
                text(
                    """
                    SELECT ST_AsGeoJSON(
                      ST_Transform(
                        ST_SetSRID(ST_UnaryUnion(ST_Collect(ST_MakeValid(geom))), 4326),
                        3857
                      )
                    ) AS g
                    FROM project_layer_features
                    WHERE project_layer_id = CAST(:lid AS uuid)
                      AND geom IS NOT NULL
                    """
                ),
                {"lid": zone_layer_id},
            )
        ).scalar_one_or_none()
    if not row:
        raise ValueError("That region has no geometry")
    parsed = json.loads(row)
    if not isinstance(parsed, dict):
        raise ValueError("That region has no geometry")
    return parsed


async def live_spec_for_layer(
    db: AsyncSession, layer: ProjectLayer
) -> dict | None:
    key = raster_live_key(layer.project_id, layer.id)
    payload = await _load_json_artifact(key)
    return payload if isinstance(payload, dict) else None
