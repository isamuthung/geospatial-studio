"""Render MapLibre raster PNG tiles from a project window GeoTIFF."""

from __future__ import annotations

import asyncio
import io
import json
import math
import struct
import threading
import zlib
from collections import OrderedDict
from pathlib import Path
from uuid import UUID

from app.services.artifact_storage import get_artifact_storage
from app.services.raster_clip import raster_color_share_key, raster_window_key
from app.services.raster_color import class_colormap, colormap_from_src
from app.services.raster_detect import RasterIngestNotReady

TILE_SIZE = 256
_TILE_CACHE_MAX = 512
# Last field is 1 for Wide View and 0 for Close-Up.
_tile_png_cache: OrderedDict[tuple[str, str, int, int, int, int, int], bytes] = OrderedDict()
_tile_cache_lock = threading.Lock()
# One zoom deeper than the view, so the next step is already painted.
_PREFETCH_CAP = 8
_PREFETCH_LEFT = 0
_PREFETCH_SLOTS = asyncio.Semaphore(2)
_view_zoom: dict[tuple[str, str], int] = {}
_MERCATOR = 20037508.342789244


def _transparent_png(width: int = 1, height: int = 1) -> bytes:
    """One transparent RGBA PNG. Built here so a bytes literal cannot break the checksum."""

    raw = b"\x00" + (b"\x00\x00\x00\x00" * width)
    raw = raw * height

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
        + chunk(b"IDAT", zlib.compress(raw, 9))
        + chunk(b"IEND", b"")
    )


_EMPTY_PNG = _transparent_png()


def tile_bounds_3857(z: int, x: int, y: int) -> tuple[float, float, float, float]:
    n = 2 ** int(z)
    size = (_MERCATOR * 2) / n
    minx = -_MERCATOR + int(x) * size
    maxx = minx + size
    maxy = _MERCATOR - int(y) * size
    miny = maxy - size
    return minx, miny, maxx, maxy


def _cell_size_meters(src) -> float | None:
    """Ground size of one source cell. None when the file has no usable grid."""
    try:
        cell = max(abs(float(src.res[0])), abs(float(src.res[1])))
    except (TypeError, ValueError, IndexError):
        return None
    if not math.isfinite(cell) or cell <= 0:
        return None
    crs = src.crs
    if crs is None:
        return None
    if crs.is_geographic:
        south, north = float(src.bounds.bottom), float(src.bounds.top)
        lat = (south + north) / 2.0
        return cell * 111_320.0 * max(0.2, math.cos(math.radians(lat)))
    unit = str(getattr(crs, "linear_units", "") or "metre").lower()
    if "foot" in unit or "feet" in unit:
        return cell * 0.3048006096012192
    return cell


def _mercator_lat(y: float) -> float:
    return math.degrees(math.atan(math.sinh(y / _MERCATOR * math.pi)))


def zoom_for_cell_meters(cell_m: float, lat: float = 34.0) -> int:
    """First web-mercator zoom where one pixel is no larger than one cell."""
    target = max(cell_m, 0.01) * 1.05
    cos_lat = max(0.2, math.cos(math.radians(lat)))
    zoom = math.log2((156543.03392 * cos_lat) / target)
    return max(0, min(22, math.ceil(zoom)))


_DISPLAY_ZOOM: dict[str, int] = {}


def raster_display_zoom(project_id, layer_id) -> int | None:
    """Zoom where this layer's stored window can be drawn at cell size."""
    key = f"{project_id}:{layer_id}"
    cached = _DISPLAY_ZOOM.get(key)
    if cached is not None:
        return cached
    try:
        import rasterio

        from app.services.artifact_storage import get_artifact_storage
        from app.services.raster_clip import raster_window_key
    except Exception:
        return None
    path = get_artifact_storage().local_path(raster_window_key(project_id, layer_id))
    if path is None or not path.is_file():
        return None
    try:
        with rasterio.open(path) as src:
            cell = _cell_size_meters(src)
            if cell is None:
                return None
            if src.crs is not None and src.crs.is_geographic:
                lat = (float(src.bounds.bottom) + float(src.bounds.top)) / 2.0
            else:
                lat = 34.0
            zoom = zoom_for_cell_meters(cell, lat)
    except Exception:
        return None
    _DISPLAY_ZOOM[key] = zoom
    return zoom


def _tile_coarser_than_cells(src, z: int, miny: float, maxy: float) -> bool:
    """True when one screen pixel would cover more than one original cell."""
    cell = _cell_size_meters(src)
    if cell is None:
        return False
    lat = _mercator_lat((miny + maxy) / 2.0)
    meters = 156543.03392 * math.cos(math.radians(lat)) / (2 ** int(z))
    return meters > cell * 1.05


def _integer_band(band) -> bool:
    return getattr(band.dtype, "kind", "") in "iu"


def _looks_classified(band, unique) -> bool:
    if unique.size == 0:
        return False
    if _integer_band(band):
        return unique.size <= 4096
    kind = getattr(band.dtype, "kind", "")
    if kind == "f" and unique.size <= 64:
        import numpy as np

        return bool(np.all(np.mod(unique, 1) == 0))
    return False


def _scale_band(band, nodata) -> "object":
    import numpy as np

    h, w = band.shape
    out = np.zeros((h, w), dtype="uint8")
    finite = np.isfinite(band.astype("float64"))
    if nodata is not None:
        finite &= band != nodata
    if not np.any(finite):
        return out
    lo = float(np.nanpercentile(band[finite], 2))
    hi = float(np.nanpercentile(band[finite], 98))
    if not math.isfinite(lo) or not math.isfinite(hi) or hi <= lo:
        lo, hi = float(np.nanmin(band[finite])), float(np.nanmax(band[finite]))
    if not math.isfinite(hi) or hi <= lo:
        hi = lo + 1.0
    scaled = np.clip((band.astype("float64") - lo) / (hi - lo), 0, 1)
    out[finite] = (scaled[finite] * 255).astype("uint8")
    return out


def _effective_nodata(
    band,
    nodata,
    colormap: dict[int, tuple] | None = None,
):
    if nodata is not None:
        return nodata
    if _integer_band(band):
        if colormap and 0 in colormap:
            return None
        return 0
    return None


def _apply_yelor_ramp(gray: "object") -> "object":
    """Map 0–255 single-band values to a yellow → orange → red ramp."""
    import numpy as np

    shape = gray.shape
    t = np.clip(gray.astype("float32").ravel() / 255.0, 0.0, 1.0)
    positions = np.array([0.0, 0.25, 0.5, 0.75, 1.0], dtype="float32")
    reds = np.array([255, 254, 253, 227, 177], dtype="float32")
    greens = np.array([255, 204, 141, 26, 0], dtype="float32")
    blues = np.array([178, 92, 60, 28, 38], dtype="float32")
    r = np.interp(t, positions, reds).reshape(shape).astype("uint8")
    g = np.interp(t, positions, greens).reshape(shape).astype("uint8")
    b = np.interp(t, positions, blues).reshape(shape).astype("uint8")
    return r, g, b


def _apply_terrain_ramp(gray: "object") -> "object":
    """Map 0–255 single-band values to green → tan → brown → white."""
    import numpy as np

    shape = gray.shape
    t = np.clip(gray.astype("float32").ravel() / 255.0, 0.0, 1.0)
    positions = np.array([0.0, 0.35, 0.62, 0.82, 1.0], dtype="float32")
    reds = np.array([44, 125, 214, 166, 245], dtype="float32")
    greens = np.array([110, 155, 184, 120, 245], dtype="float32")
    blues = np.array([73, 78, 106, 64, 240], dtype="float32")
    r = np.interp(t, positions, reds).reshape(shape).astype("uint8")
    g = np.interp(t, positions, greens).reshape(shape).astype("uint8")
    b = np.interp(t, positions, blues).reshape(shape).astype("uint8")
    return r, g, b


def _fuel_family_colormap() -> dict[int, tuple[int, int, int, int]]:
    """LANDFIRE FBFM40 codes grouped into the six fuel families."""
    grass = (214, 196, 74, 255)
    grass_shrub = (196, 163, 90, 255)
    shrub = (122, 154, 58, 255)
    timber_understory = (61, 107, 79, 255)
    timber_litter = (139, 90, 43, 255)
    non_burnable = (154, 160, 166, 255)
    slash = (176, 92, 48, 255)
    table: dict[int, tuple[int, int, int, int]] = {}
    for code in (91, 92, 93, 98, 99):
        table[code] = non_burnable
    for code in range(101, 110):
        table[code] = grass
    for code in range(121, 130):
        table[code] = grass_shrub
    for code in range(141, 150):
        table[code] = shrub
    for code in range(161, 170):
        table[code] = timber_understory
    for code in range(181, 190):
        table[code] = timber_litter
    for code in range(201, 205):
        table[code] = slash
    return table


_FUEL_FAMILY_CMAP = _fuel_family_colormap()
_RAMP_BITS = {"": 0, "terrain": 1, "fuel-family": 2}


def _ramp_bit(ramp: str) -> int:
    return _RAMP_BITS.get(ramp or "", 0)


def _rgba_from_band(band, colormap, nodata, ramp: str = "") -> "object":
    import numpy as np

    h, w = band.shape
    rgba = np.zeros((4, h, w), dtype="uint8")
    nod = _effective_nodata(band, nodata, colormap)
    finite = np.isfinite(band.astype("float64"))
    if nod is not None:
        finite &= band != nod
    if colormap:
        for value, color in colormap.items():
            if not isinstance(color, (tuple, list)) or len(color) < 3:
                continue
            mask = finite & (band == value)
            if not np.any(mask):
                continue
            rgba[0][mask] = int(color[0])
            rgba[1][mask] = int(color[1])
            rgba[2][mask] = int(color[2])
            alpha = int(color[3]) if len(color) > 3 else 255
            rgba[3][mask] = alpha
        return rgba
    if not np.any(finite):
        return rgba
    unique = np.unique(band[finite])
    if _looks_classified(band, unique):
        cmap = class_colormap(unique)
        if cmap:
            return _rgba_from_band(band, cmap, nod)
    gray = _scale_band(band, nod)
    red, green, blue = (
        _apply_terrain_ramp(gray) if ramp == "terrain" else _apply_yelor_ramp(gray)
    )
    rgba[0] = red
    rgba[1] = green
    rgba[2] = blue
    rgba[3] = np.where(finite, 220, 0).astype("uint8")
    return rgba


def _rgba_from_rgb(src, nodata) -> "object":
    import numpy as np

    rgba = np.zeros((4, TILE_SIZE, TILE_SIZE), dtype="uint8")
    for index in range(1, min(4, src.count + 1)):
        tmp = src.read(index)
        if tmp.dtype == np.uint8:
            rgba[index - 1] = tmp
        else:
            rgba[index - 1] = _scale_band(tmp, nodata)
    occupied = (rgba[0] > 0) | (rgba[1] > 0) | (rgba[2] > 0)
    if nodata is not None:
        occupied &= rgba[0] != nodata
    rgba[3] = np.where(occupied, 255, 0).astype("uint8")
    return rgba


def _resize_rgba(rgba, size: int):
    """Bilinear resize. Colors are premultiplied so empty cells do not darken the blend."""
    import numpy as np

    _channels, height, width = rgba.shape
    if height == size and width == size:
        return rgba
    ys = np.linspace(0, max(height - 1, 0), size)
    xs = np.linspace(0, max(width - 1, 0), size)
    y0 = np.floor(ys).astype(np.int32)
    x0 = np.floor(xs).astype(np.int32)
    y1 = np.clip(y0 + 1, 0, height - 1)
    x1 = np.clip(x0 + 1, 0, width - 1)
    wy = (ys - y0).astype(np.float32)[:, None]
    wx = (xs - x0).astype(np.float32)[None, :]
    alpha = rgba[3].astype(np.float32) / 255.0
    out = np.zeros((4, size, size), dtype=np.float32)
    for index in range(3):
        plane = rgba[index].astype(np.float32) * alpha
        top = plane[y0][:, x0] * (1 - wx) + plane[y0][:, x1] * wx
        bottom = plane[y1][:, x0] * (1 - wx) + plane[y1][:, x1] * wx
        out[index] = top * (1 - wy) + bottom * wy
    top_a = alpha[y0][:, x0] * (1 - wx) + alpha[y0][:, x1] * wx
    bottom_a = alpha[y1][:, x0] * (1 - wx) + alpha[y1][:, x1] * wx
    out_a = top_a * (1 - wy) + bottom_a * wy
    safe = out_a > 1e-4
    for index in range(3):
        out[index][safe] /= out_a[safe]
    out[3] = out_a * 255.0
    return np.clip(out, 0, 255).astype("uint8")


def _write_png(rgba) -> bytes:
    from rasterio.io import MemoryFile

    with MemoryFile() as mem:
        with mem.open(
            driver="PNG",
            width=TILE_SIZE,
            height=TILE_SIZE,
            count=4,
            dtype="uint8",
        ) as dst:
            dst.write(rgba)
        return bytes(mem.read())


def _render_open_src(
    src, z: int, x: int, y: int, mode: str = "close", ramp: str = ""
) -> bytes:
    from rasterio.transform import from_bounds
    from rasterio.vrt import WarpedVRT
    from rasterio.warp import Resampling

    if src.count < 1 or src.crs is None:
        return _EMPTY_PNG
    wide = mode == "wide"
    minx, miny, maxx, maxy = tile_bounds_3857(z, x, y)
    colormap = colormap_from_src(src)
    if ramp == "fuel-family":
        colormap = _FUEL_FAMILY_CMAP
    classified = colormap is not None or (
        src.count == 1 and str(src.dtypes[0]).startswith(("uint", "int"))
    )
    # Close-Up leaves a pixel blank until it is no larger than one cell.
    # Wide View still paints, from a short sample of the colors in that pixel.
    sample = 128 if wide and classified else TILE_SIZE
    dst_transform = from_bounds(minx, miny, maxx, maxy, sample, sample)
    if not wide and _tile_coarser_than_cells(src, z, miny, maxy):
        return _EMPTY_PNG
    nodata = src.nodata
    if (
        nodata is None
        and src.count == 1
        and str(src.dtypes[0]).startswith(("uint", "int"))
        and not (colormap and 0 in colormap)
    ):
        nodata = 0
    resampling = (
        Resampling.average if wide and not classified else Resampling.nearest
    )
    with WarpedVRT(
        src,
        crs="EPSG:3857",
        transform=dst_transform,
        width=sample,
        height=sample,
        resampling=resampling,
        src_nodata=nodata,
        nodata=nodata,
        src_crs=src.crs,
    ) as vrt:
        if src.count >= 3 and colormap is None:
            rgba = _rgba_from_rgb(vrt, nodata)
        else:
            destination = vrt.read(1)
            rgba = _rgba_from_band(destination, colormap, nodata, ramp)
    if sample != TILE_SIZE:
        rgba = _resize_rgba(rgba, TILE_SIZE)
    return _write_png(rgba)


def render_window_tile_png(
    src_bytes: bytes,
    z: int,
    x: int,
    y: int,
    mode: str = "close",
    ramp: str = "",
) -> bytes:
    try:
        import rasterio
    except ImportError as exc:
        raise RasterIngestNotReady(
            "Raster Tiles Need rasterio On This API."
        ) from exc
    with rasterio.open(io.BytesIO(src_bytes)) as src:
        return _render_open_src(src, z, x, y, mode, ramp)


def render_window_tile_from_path(
    path: Path,
    z: int,
    x: int,
    y: int,
    mode: str = "close",
    ramp: str = "",
) -> bytes:
    try:
        import rasterio
    except ImportError as exc:
        raise RasterIngestNotReady(
            "Raster Tiles Need rasterio On This API."
        ) from exc
    with rasterio.open(path) as src:
        return _render_open_src(src, z, x, y, mode, ramp)


def _tile_cache_get(
    key: tuple[str, str, int, int, int, int, int, int],
) -> bytes | None:
    with _tile_cache_lock:
        hit = _tile_png_cache.get(key)
        if hit is None:
            return None
        _tile_png_cache.move_to_end(key)
        return hit


def _tile_cache_put(
    key: tuple[str, str, int, int, int, int, int, int], png: bytes
) -> None:
    with _tile_cache_lock:
        _tile_png_cache[key] = png
        _tile_png_cache.move_to_end(key)
        while len(_tile_png_cache) > _TILE_CACHE_MAX:
            _tile_png_cache.popitem(last=False)


def _drop_tiles_outside_zoom(project_id: str, layer_id: str, zoom: int) -> None:
    """Forget tiles coarser than the view. The closer zoom keeps the memory."""
    with _tile_cache_lock:
        stale = [
            key
            for key in _tile_png_cache
            if key[0] == project_id and key[1] == layer_id and key[2] < zoom - 1
        ]
        for key in stale:
            _tile_png_cache.pop(key, None)


def _kick_deeper_tiles(
    project_id: UUID,
    layer_id: UUID,
    z: int,
    x: int,
    y: int,
    stamp: int,
    path: Path | None,
    raw: bytes | None,
) -> None:
    """Start the four closer tiles under this one, without blocking the reply."""
    global _PREFETCH_LEFT
    if path is None and not raw:
        return
    if z >= 16:
        return
    pid, lid = str(project_id), str(layer_id)
    _view_zoom[(pid, lid)] = z
    nz = z + 1

    async def one(cx: int, cy: int) -> None:
        global _PREFETCH_LEFT
        try:
            if _view_zoom.get((pid, lid)) != z:
                return
            key = (pid, lid, nz, cx, cy, stamp, 0)
            if _tile_cache_get(key) is not None:
                return
            async with _PREFETCH_SLOTS:
                if _view_zoom.get((pid, lid)) != z:
                    return
                if _tile_cache_get(key) is not None:
                    return
                if path is not None:
                    png = await asyncio.to_thread(
                        render_window_tile_from_path, path, nz, cx, cy
                    )
                else:
                    png = await asyncio.to_thread(
                        render_window_tile_png, raw or b"", nz, cx, cy
                    )
            if _view_zoom.get((pid, lid)) != z:
                return
            _tile_cache_put(key, png)
        except Exception:
            return
        finally:
            _PREFETCH_LEFT -= 1

    for dx in (0, 1):
        for dy in (0, 1):
            if _PREFETCH_LEFT >= _PREFETCH_CAP:
                return
            _PREFETCH_LEFT += 1
            asyncio.create_task(one(x * 2 + dx, y * 2 + dy))


def _mode_bit(mode: str) -> int:
    """1 when the tile should average colors instead of waiting for cell size."""
    return 1 if mode == "wide" else 0


async def project_layer_tile_png(
    project_id: UUID,
    layer_id: UUID,
    z: int,
    x: int,
    y: int,
    db=None,
    mode: str = "close",
    ramp: str = "",
) -> bytes:
    if z < 0 or z > 22 or x < 0 or y < 0:
        return _EMPTY_PNG
    n = 2 ** z
    if x >= n or y >= n:
        return _EMPTY_PNG
    storage = get_artifact_storage()
    from app.services.live_raster import (
        cached_study_mask,
        raster_live_key,
        render_live_tile,
    )

    live_raw = None
    try:
        live_raw = await storage.get(raster_live_key(project_id, layer_id))
    except Exception:
        live_raw = None
    if live_raw:
        try:
            spec = json.loads(live_raw)
        except json.JSONDecodeError:
            spec = None
        if isinstance(spec, dict):
            cache_key = (
                str(project_id),
                str(layer_id),
                z,
                x,
                y,
                2,
                _mode_bit(mode),
            )
            hit = _tile_cache_get(cache_key)
            if hit is not None:
                return hit
            mask = None
            if db is not None:
                try:
                    mask = await cached_study_mask(db, project_id)
                except Exception:
                    mask = None
            png = await render_live_tile(
                spec, z, x, y, mask, wide=mode == "wide"
            )
            _tile_cache_put(cache_key, png)
            _drop_tiles_outside_zoom(str(project_id), str(layer_id), z)
            return png
    key = raster_window_key(project_id, layer_id)
    path = storage.local_path(key)
    stamp = 0
    if path is not None:
        try:
            stamp = path.stat().st_mtime_ns
        except OSError:
            path = None
    cache_key = (
        str(project_id),
        str(layer_id),
        z,
        x,
        y,
        stamp,
        _mode_bit(mode),
        _ramp_bit(ramp),
    )
    hit = _tile_cache_get(cache_key)
    if hit is not None:
        _drop_tiles_outside_zoom(str(project_id), str(layer_id), z)
        if mode != "wide":
            _kick_deeper_tiles(project_id, layer_id, z, x, y, stamp, path, None)
        return hit
    raw: bytes | None = None
    try:
        if path is not None:
            png = await asyncio.to_thread(
                render_window_tile_from_path, path, z, x, y, mode, ramp
            )
        else:
            raw = await storage.get(key)
            if not raw:
                return _EMPTY_PNG
            png = await asyncio.to_thread(
                render_window_tile_png, raw, z, x, y, mode, ramp
            )
    except RasterIngestNotReady:
        raise
    except Exception:
        return _EMPTY_PNG
    _tile_cache_put(cache_key, png)
    _drop_tiles_outside_zoom(str(project_id), str(layer_id), z)
    if mode != "wide":
        _kick_deeper_tiles(project_id, layer_id, z, x, y, stamp, path, raw)
    return png


def _hex_color(color: tuple) -> str:
    red, green, blue = int(color[0]), int(color[1]), int(color[2])
    return f"#{red:02x}{green:02x}{blue:02x}"


def _color_share_from_path(path: Path, study_geojson: dict | None) -> dict:
    """Share of each classified color inside the study boundary."""
    import numpy as np
    import rasterio
    from rasterio.enums import Resampling
    from rasterio.features import geometry_mask
    from rasterio.warp import transform_geom

    with rasterio.open(path) as src:
        long_side = max(int(src.width), int(src.height), 1)
        scale = max(1.0, long_side / 1200.0)
        out_h = max(1, int(round(src.height / scale)))
        out_w = max(1, int(round(src.width / scale)))
        band = src.read(1, out_shape=(out_h, out_w), resampling=Resampling.nearest)
        transform = src.transform * src.transform.scale(
            src.width / out_w,
            src.height / out_h,
        )
        nodata = src.nodata
        file_colormap = colormap_from_src(src)
        colormap = file_colormap
        color_source = "table" if file_colormap else "class"
        geoms = []
        if isinstance(study_geojson, dict):
            gtype = str(study_geojson.get("type") or "")
            raw_geoms = []
            if gtype == "FeatureCollection":
                raw_geoms = [
                    feature.get("geometry")
                    for feature in (study_geojson.get("features") or [])
                    if isinstance(feature, dict)
                ]
            elif gtype == "Feature":
                raw_geoms = [study_geojson.get("geometry")]
            elif gtype:
                raw_geoms = [study_geojson]
            for geom in raw_geoms:
                if not isinstance(geom, dict):
                    continue
                try:
                    geoms.append(
                        transform_geom("EPSG:4326", src.crs, geom) if src.crs else geom
                    )
                except Exception:
                    geoms.append(geom)
        inside = np.ones(band.shape, dtype=bool)
        if geoms:
            try:
                outside = geometry_mask(
                    geoms,
                    out_shape=band.shape,
                    transform=transform,
                    invert=False,
                )
                inside = ~outside
            except Exception:
                inside = np.ones(band.shape, dtype=bool)

    values = band
    if np.issubdtype(values.dtype, np.floating):
        valid = inside & np.isfinite(values)
        if nodata is not None:
            valid &= values != nodata
        rounded = np.rint(values).astype("int64")
    else:
        valid = inside
        if nodata is not None:
            valid &= values != nodata
        else:
            # Integer 0 is the empty cell when the file has no nodata flag.
            valid &= values != 0
        rounded = values.astype("int64")
    if colormap is None:
        present = rounded[valid]
        if present.size:
            unique = np.unique(present)
            cmap = class_colormap(unique)
            colormap = cmap or {}
            color_source = "class"
    study_pixels = int(np.count_nonzero(inside))
    colored = rounded[valid]
    if colored.size == 0 or study_pixels <= 0:
        return {
            "colors": [],
            "palette": [],
            "paletteVersion": 2,
            "colorSource": color_source,
            "classCount": 0,
            "studyPixels": study_pixels,
            "coloredPixels": 0,
        }
    uniq, counts = np.unique(colored, return_counts=True)
    total = int(counts.sum())
    rows = []
    for value, count in zip(uniq.tolist(), counts.tolist()):
        color = (colormap or {}).get(int(value))
        rows.append(
            {
                "value": str(int(value)),
                "color": _hex_color(color) if color else "#a1a1aa",
                "count": int(count),
                "percent": round((int(count) / total) * 100, 1),
            }
        )
    rows.sort(key=lambda row: row["percent"], reverse=True)
    return {
        "colors": _pie_slices(rows),
        "palette": rows[:2000],
        "paletteTruncated": len(rows) > 2000,
        "paletteVersion": 2,
        "colorSource": color_source,
        "classCount": len(rows),
        "studyPixels": study_pixels,
        "coloredPixels": total,
    }


def _pie_slices(rows: list[dict], limit: int = 8) -> list[dict]:
    """Keep the largest classes and fold the rest into one slice."""
    if len(rows) <= limit:
        return rows
    head = [dict(row) for row in rows[: limit - 1]]
    tail = rows[limit - 1 :]
    head.append(
        {
            "value": "Other",
            "color": "#d4d4d8",
            "count": int(sum(int(row["count"]) for row in tail)),
            "percent": round(sum(float(row["percent"]) for row in tail), 1),
            "classes": len(tail),
        }
    )
    return head


async def raster_study_color_share(db, project_id: UUID, layer_id: UUID) -> dict:
    from app.services.study_area import get_study_area_geojson

    storage = get_artifact_storage()
    key = raster_window_key(project_id, layer_id)
    cache_key = raster_color_share_key(project_id, layer_id)
    path = storage.local_path(key)
    cached = storage.local_path(cache_key)
    if (
        path is not None
        and cached is not None
        and cached.is_file()
        and cached.stat().st_mtime >= path.stat().st_mtime
    ):
        try:
            payload = json.loads(cached.read_text(encoding="utf-8"))
            if payload.get("paletteVersion") == 2:
                return payload
        except (OSError, json.JSONDecodeError):
            pass
    cleanup: Path | None = None
    if path is None or not path.exists():
        raw = await storage.get(key)
        if not raw:
            catalog = await _catalog_color_share_for_layer(db, layer_id)
            if catalog is not None:
                catalog["scope"] = "catalog"
                catalog["message"] = (
                    "Colors are from the full catalog grid. "
                    "Add this layer to the map to count them inside the study area."
                )
                return catalog
            return {
                "colors": [],
                "palette": [],
                "paletteVersion": 2,
                "colorSource": "class",
                "classCount": 0,
                "studyPixels": 0,
                "coloredPixels": 0,
                "message": "Raster is not clipped to the study area yet.",
            }
        import tempfile

        tmp = tempfile.NamedTemporaryFile(suffix=".tif", delete=False)
        tmp.write(raw)
        tmp.close()
        path = Path(tmp.name)
        cleanup = path
    study = await get_study_area_geojson(db, project_id)
    try:
        try:
            result = await asyncio.to_thread(_color_share_from_path, path, study)
            result["scope"] = "study"
        except Exception:
            return {
                "colors": [],
                "palette": [],
                "paletteVersion": 2,
                "colorSource": "class",
                "classCount": 0,
                "studyPixels": 0,
                "coloredPixels": 0,
                "message": "Could not read the raster colors.",
            }
        try:
            await storage.put(
                cache_key,
                json.dumps(result).encode("utf-8"),
                "application/json",
            )
        except Exception:
            pass
        return result
    finally:
        if cleanup is not None:
            cleanup.unlink(missing_ok=True)


async def raster_catalog_color_share(source) -> dict:
    """Class colors for the full catalog grid, not a project window."""
    from app.services.raster_ingest import raster_artifact_key, raster_meta_from_document

    storage = get_artifact_storage()
    key = (
        str(raster_meta_from_document(source.document).get("artifactKey") or "").strip()
        or raster_artifact_key(source.id)
    )
    path = storage.local_path(key)
    cleanup: Path | None = None
    if path is None or not path.exists():
        raw = await storage.get(key)
        if not raw:
            return {
                "colors": [],
                "palette": [],
                "paletteVersion": 2,
                "colorSource": "class",
                "classCount": 0,
                "studyPixels": 0,
                "coloredPixels": 0,
                "scope": "catalog",
                "message": "Ingest the raster before reading its colors.",
            }
        import tempfile

        tmp = tempfile.NamedTemporaryFile(suffix=".tif", delete=False)
        tmp.write(raw)
        tmp.close()
        path = Path(tmp.name)
        cleanup = path
    try:
        result = await asyncio.to_thread(_color_share_from_path, path, None)
        result["scope"] = "catalog"
        return result
    except Exception:
        return {
            "colors": [],
            "palette": [],
            "paletteVersion": 2,
            "colorSource": "class",
            "classCount": 0,
            "studyPixels": 0,
            "coloredPixels": 0,
            "scope": "catalog",
            "message": "Could not read the raster colors.",
        }
    finally:
        if cleanup is not None:
            cleanup.unlink(missing_ok=True)


async def _catalog_color_share_for_layer(db, layer_id: UUID) -> dict | None:
    from app.models import CatalogSource, ProjectLayer

    layer = await db.get(ProjectLayer, layer_id)
    if layer is None or layer.catalog_source_id is None:
        return None
    source = await db.get(CatalogSource, layer.catalog_source_id)
    if source is None:
        return None
    return await raster_catalog_color_share(source)
