"""Convert raster uploads to a tiled GeoTIFF and store via artifact_storage."""

from __future__ import annotations

import asyncio
import inspect
import shutil
import tempfile
import threading
import zipfile
from pathlib import Path
from typing import Any, Callable
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.catalog_serialize import stamp_coverage_kind
from app.models import CatalogSource
from app.services.artifact_storage import get_artifact_storage
from app.services.raster_color import color_table_rows, colormap_from_src
from app.services.raster_detect import RasterIngestNotReady, filename_looks_like_raster

ProgressFn = Callable[..., Any]

RASTER_ARTIFACT_PREFIX = "catalog-rasters"


def raster_artifact_key(source_id: UUID | str) -> str:
    return f"{RASTER_ARTIFACT_PREFIX}/{source_id}/coverage.tif"


def raster_meta_from_document(doc: dict | None) -> dict[str, Any]:
    raw = (doc or {}).get("raster")
    return dict(raw) if isinstance(raw, dict) else {}


def standalone_geotiff_members(path: Path) -> list[tuple[str, int]]:
    """GeoTIFFs in a zip that has no FileGDB. Empty unless there are two or more.

    Nested zips are not opened. A FileGDB package stays one raster dataset.
    """
    try:
        with zipfile.ZipFile(path) as zf:
            names = [info.filename.replace("\\", "/") for info in zf.infolist()]
            lowered = [name.lower() for name in names]
            if any(".gdb/" in name or name.rstrip("/").endswith(".gdb") for name in lowered):
                return []
            members = [
                (info.filename.replace("\\", "/"), int(info.file_size))
                for info in zf.infolist()
                if info.file_size > 0
                and info.filename.replace("\\", "/").lower().endswith((".tif", ".tiff"))
                and ".zip/" not in info.filename.replace("\\", "/").lower()
            ]
    except (OSError, zipfile.BadZipFile):
        return []
    if len(members) < 2:
        return []
    members.sort(key=lambda pair: (-pair[1], pair[0].lower()))
    return members


def extract_geotiff_member(archive: Path, member: str, dest_dir: Path) -> Path:
    """Write one GeoTIFF and its sidecar files. Does not unpack the rest of the zip."""
    member_norm = member.replace("\\", "/")
    dest_dir.mkdir(parents=True, exist_ok=True)
    written: Path | None = None
    with zipfile.ZipFile(archive) as zf:
        for info in zf.infolist():
            name = info.filename.replace("\\", "/")
            if info.is_dir() or (name != member_norm and not name.startswith(member_norm)):
                continue
            target = dest_dir / Path(name).name
            with zf.open(info) as src, target.open("wb") as out:
                shutil.copyfileobj(src, out)
            if name == member_norm:
                written = target
    if written is None or not written.is_file():
        raise RasterIngestNotReady()
    return written


def _pulse_until_done(beat: Callable[[int], None] | None, work):
    """Keep the stall clock moving while a blocking GDAL or unzip call runs."""
    if beat is None:
        return work()
    stop = threading.Event()

    def loop() -> None:
        tick = 1
        while not stop.wait(12):
            tick += 1
            try:
                beat(tick)
            except Exception:
                return

    thread = threading.Thread(target=loop, daemon=True)
    thread.start()
    try:
        return work()
    finally:
        stop.set()
        thread.join(timeout=1)


def raster_artifact_present(item: CatalogSource | object) -> bool:
    doc = getattr(item, "document", None)
    meta = raster_meta_from_document(doc if isinstance(doc, dict) else None)
    return bool(str(meta.get("artifactKey") or "").strip())


def raster_has_pixel_signal(src: Any, nodata: Any = None) -> bool:
    """True when a downsample of the grid has any non-zero, non-nodata cells."""
    import numpy as np
    from rasterio.enums import Resampling

    height = min(128, max(1, int(src.height)))
    width = min(128, max(1, int(src.width)))
    arr = src.read(1, out_shape=(height, width), resampling=Resampling.nearest)
    nod = src.nodata if nodata is None else nodata
    finite = np.isfinite(arr.astype("float64"))
    if nod is not None:
        finite &= arr != nod
    if not np.any(finite):
        return False
    return bool(np.any(arr[finite] != 0))


def _is_file_gdb_open(src: Any, path: Path) -> bool:
    name = str(getattr(src, "name", "") or path).replace("\\", "/").lower()
    return (
        path.suffix.lower() == ".gdb"
        or name.endswith(".gdb")
        or "openfilegdb:" in name
    )


def open_raster_dataset(path: Path):
    """Open a GeoTIFF, IMG, or FileGDB raster, preferring a subdataset with pixels."""
    import rasterio

    src = rasterio.open(path)
    try:
        names = list(src.subdatasets or [])
    except Exception:
        names = []
    if not names:
        return src
    src.close()
    best = None
    best_key = (-1, -1)
    for name in names:
        try:
            ds = rasterio.open(name)
        except Exception:
            continue
        try:
            signal = 1 if raster_has_pixel_signal(ds) else 0
            area = int(ds.width) * int(ds.height)
        except Exception:
            ds.close()
            continue
        key = (signal, area)
        if key > best_key:
            if best is not None:
                best.close()
            best = ds
            best_key = key
        else:
            ds.close()
    if best is None:
        raise RasterIngestNotReady()
    return best


def build_cog_from_path(
    src_path: Path,
    dst_path: Path,
    *,
    on_progress: ProgressFn | None = None,
) -> dict[str, Any]:
    """Read a GDAL-openable raster and write a tiled GeoTIFF with overviews."""
    try:
        import rasterio
        from rasterio.enums import Resampling
        from rasterio.warp import transform_bounds
    except Exception as exc:
        raise RasterIngestNotReady(
            "Raster Ingest Needs rasterio On This API."
        ) from exc

    def _emit(percent: int, message: str) -> None:
        if on_progress is None:
            return
        on_progress(phase="converting", message=message, percent=percent)

    _emit(28, f"Opening raster {src_path.name}")
    src = _pulse_until_done(
        lambda tick: _emit(
            28, f"Opening raster {src_path.name} · still working ({tick})"
        ),
        lambda: open_raster_dataset(src_path),
    )
    try:
        if src.count < 1 or src.width < 1 or src.height < 1:
            raise RasterIngestNotReady()
        if src.crs is None:
            raise RasterIngestNotReady(
                "Define the CRS on the GeoTIFF before upload."
            )
        _emit(40, f"Reading {src.width:,} × {src.height:,} grid")
        profile = src.profile.copy()
        tile = 512
        profile.update(
            driver="GTiff",
            tiled=True,
            blockxsize=min(tile, src.width) or 16,
            blockysize=min(tile, src.height) or 16,
            compress="deflate",
            BIGTIFF="IF_SAFER",
        )
        colormap = colormap_from_src(src)
        from app.services.raster_classification import extract_classification

        classification = extract_classification(str(getattr(src, "name", "") or src_path))
        if not colormap and classification.get("colors"):
            colormap = classification["colors"]
        file_legend = classification.get("legend") if isinstance(classification, dict) else None
        if colormap and src.count == 1 and str(src.dtypes[0]).startswith("uint"):
            profile.update(photometric="palette")
        dst_path.parent.mkdir(parents=True, exist_ok=True)
        if _is_file_gdb_open(src, src_path):
            from rasterio.shutil import copy as rio_copy

            _emit(48, "Copying File Geodatabase raster")

            def _copy_gdb() -> None:
                rio_copy(
                    src,
                    dst_path,
                    driver="GTiff",
                    tiled=True,
                    blockxsize=min(tile, src.width) or 16,
                    blockysize=min(tile, src.height) or 16,
                    compress="deflate",
                    BIGTIFF="IF_SAFER",
                )

            _pulse_until_done(
                lambda tick: _emit(
                    48, f"Copying File Geodatabase raster · still working ({tick})"
                ),
                _copy_gdb,
            )
            with rasterio.open(dst_path, "r+") as dst:
                if colormap:
                    try:
                        dst.write_colormap(1, colormap)
                    except Exception:
                        pass
                _emit(70, "Building overviews")
                factors = [
                    f
                    for f in (2, 4, 8, 16, 32)
                    if min(src.width, src.height) / f >= 32
                ]
                if factors:
                    dst.build_overviews(factors, Resampling.nearest)
                    dst.update_tags(ns="rio_overview", resampling="nearest")
        else:
            total_cells = max(1, int(src.width) * int(src.height) * int(src.count))
            written = 0
            last_pct = 40
            with rasterio.open(dst_path, "w", **profile) as dst:
                for index in range(1, src.count + 1):
                    windows = list(src.block_windows(index))
                    if not windows:
                        dst.write(src.read(index), index)
                        written += src.width * src.height
                    else:
                        for _ji, window in windows:
                            dst.write(
                                src.read(index, window=window),
                                index,
                                window=window,
                            )
                            written += int(window.width) * int(window.height)
                            pct = 40 + int(29 * written / total_cells)
                            if pct >= last_pct + 2 or written >= total_cells:
                                last_pct = pct
                                _emit(
                                    min(69, pct),
                                    f"Copying grid {written:,} / {total_cells:,} cells",
                                )
                    try:
                        dst.set_band_description(
                            index, src.descriptions[index - 1] or ""
                        )
                    except Exception:
                        pass
                if colormap:
                    try:
                        dst.write_colormap(1, colormap)
                    except Exception:
                        pass
                _emit(70, "Building overviews")
                factors = [
                    f
                    for f in (2, 4, 8, 16, 32)
                    if min(src.width, src.height) / f >= 32
                ]
                if factors:
                    dst.build_overviews(factors, Resampling.nearest)
                    dst.update_tags(ns="rio_overview", resampling="nearest")
        with rasterio.open(dst_path) as check:
            if not raster_has_pixel_signal(check, src.nodata):
                if _is_file_gdb_open(src, src_path):
                    raise RasterIngestNotReady(
                        "This Raster Has No Cell Values We Can Read. "
                        "GDAL Opened The File Geodatabase Grid, But Every Cell Came Back Empty. "
                        "Export The Grid To GeoTIFF And Try Again."
                    )
                raise RasterIngestNotReady(
                    "This Raster Has No Cell Values We Can Read. "
                    "Export The Grid To GeoTIFF And Try Again."
                )
        bounds_wgs84: list[float] | None = None
        try:
            if src.crs:
                west, south, east, north = transform_bounds(
                    src.crs, "EPSG:4326", *src.bounds, densify_pts=21
                )
                bounds_wgs84 = [float(west), float(south), float(east), float(north)]
        except Exception:
            bounds_wgs84 = None
        cell_x, cell_y = src.res if src.res else (None, None)
        color_rows = color_table_rows(colormap)
        from app.services.raster_zonal import infer_raster_kind, native_epsg

        kind = infer_raster_kind(src)
        pixel = (
            [float(cell_x), float(cell_y)]
            if cell_x is not None and cell_y is not None
            else None
        )
        return {
            "width": int(src.width),
            "height": int(src.height),
            "bandCount": int(src.count),
            "crs": str(src.crs) if src.crs else None,
            "nativeEpsg": native_epsg(src),
            "pixelSize": pixel,
            "rasterKind": kind,
            "bounds": bounds_wgs84,
            "cellSize": [float(cell_x), float(cell_y)]
            if cell_x is not None and cell_y is not None
            else None,
            "nodata": src.nodata,
            "colorTable": color_rows or None,
            "dtype": str(src.dtypes[0]) if src.dtypes else None,
            "legend": file_legend
            if isinstance(file_legend, dict) and file_legend.get("columns")
            else None,
        }
    finally:
        src.close()


def _first_raster_input(extract_dir: Path) -> Path | None:
    gdbs = sorted(
        p
        for p in extract_dir.rglob("*")
        if p.is_dir() and p.suffix.lower() == ".gdb"
    )
    if gdbs:
        return gdbs[0]
    tifs = [
        p
        for p in extract_dir.rglob("*")
        if p.is_file() and filename_looks_like_raster(p.name)
    ]
    if not tifs:
        return None
    return max(tifs, key=lambda item: item.stat().st_size)


def materialize_raster_input(
    path: Path,
    filename: str = "",
    *,
    on_progress: ProgressFn | None = None,
) -> tuple[Path, Any]:
    """Return (openable path, optional TemporaryDirectory to keep alive)."""
    name = (filename or path.name).lower()
    if filename_looks_like_raster(name):
        return path, None
    if not (name.endswith(".zip") or name.endswith(".gdb.zip")):
        if path.is_dir() and path.suffix.lower() == ".gdb":
            return path, None
        return path, None
    tmp = tempfile.TemporaryDirectory()
    extract_dir = Path(tmp.name) / "extracted"
    extract_dir.mkdir()

    def _unpack() -> None:
        with zipfile.ZipFile(path) as zf:
            zf.extractall(extract_dir)

    try:
        if on_progress is not None:
            on_progress(phase="converting", message="Unpacking archive", percent=22)
        _pulse_until_done(
            (
                None
                if on_progress is None
                else lambda tick: on_progress(
                    phase="converting",
                    message=f"Unpacking archive · still working ({tick})",
                    percent=22,
                )
            ),
            _unpack,
        )
    except zipfile.BadZipFile as exc:
        tmp.cleanup()
        raise RasterIngestNotReady() from exc
    found = _first_raster_input(extract_dir)
    if found is None:
        tmp.cleanup()
        raise RasterIngestNotReady()
    return found, tmp


def convert_staged_raster(
    path: Path,
    filename: str = "",
    *,
    on_progress: ProgressFn | None = None,
) -> tuple[bytes, dict[str, Any]]:
    src, tmp = materialize_raster_input(path, filename, on_progress=on_progress)
    try:
        with tempfile.TemporaryDirectory() as out_dir:
            dest = Path(out_dir) / "coverage.tif"
            meta = build_cog_from_path(src, dest, on_progress=on_progress)
            data = dest.read_bytes()
            if not data:
                raise RasterIngestNotReady()
            return data, meta
    finally:
        if tmp is not None:
            tmp.cleanup()


async def load_raster_path_into_catalog(
    db: AsyncSession,
    source: CatalogSource,
    path: Path,
    *,
    filename: str | None = None,
    on_progress: Any | None = None,
) -> None:
    """Convert a staged raster and persist the COG + metadata. No PostGIS features."""
    from app.catalog_ingest import write_ingest_progress

    async def _progress(**kwargs: object) -> None:
        if on_progress is not None:
            await on_progress(**kwargs)
        else:
            await write_ingest_progress(source.id, **kwargs)  # type: ignore[arg-type]

    await _progress(
        phase="converting",
        message="Converting raster to a tiled GeoTIFF…",
        percent=24,
    )

    loop = asyncio.get_running_loop()

    def _emit(**kwargs: object) -> None:
        # The stall check reads this memory clock. Update it on the convert
        # thread so a 12s pulse counts even if the database write is still queued.
        try:
            from app.services.ingest_progress_live import set_live_ingest_progress

            set_live_ingest_progress(source.id, dict(kwargs))
        except Exception:
            pass
        if on_progress is None:
            return
        try:
            result = on_progress(**kwargs)
            if inspect.isawaitable(result):
                # Do not .result() — that deadlocks while this thread is the
                # convert worker the event loop is waiting on.
                asyncio.run_coroutine_threadsafe(result, loop)
        except Exception:
            return

    data, meta = await asyncio.to_thread(
        convert_staged_raster,
        path,
        filename or path.name,
        on_progress=_emit if on_progress else None,
    )
    await _progress(
        phase="storing",
        message="Storing raster coverage…",
        percent=88,
    )
    key = raster_artifact_key(source.id)
    storage = get_artifact_storage()
    await storage.put(key, data, "image/tiff")
    # Progress uses a second DB session. Report 100% before this session
    # flushes ingest_status, or that UPDATE waits on our row lock forever.
    await _progress(
        phase="done",
        message="Raster coverage stored.",
        percent=100,
    )
    stamp_coverage_kind(source, "raster")
    doc = dict(source.document or {})
    bounds = meta.get("bounds")
    raster = {
        "artifactKey": key,
        "width": meta.get("width"),
        "height": meta.get("height"),
        "bandCount": meta.get("bandCount"),
        "crs": meta.get("crs"),
        "nativeEpsg": meta.get("nativeEpsg"),
        "bounds": bounds,
        "cellSize": meta.get("cellSize"),
        "pixelSize": meta.get("pixelSize") or meta.get("cellSize"),
        "nodata": meta.get("nodata"),
        "dtype": meta.get("dtype"),
        "rasterKind": meta.get("rasterKind"),
        "colorTable": meta.get("colorTable"),
        "legend": meta.get("legend"),
        "bytes": len(data),
    }
    doc["raster"] = {k: v for k, v in raster.items() if v is not None}
    doc["storageBytes"] = len(data)
    doc["artifactBytes"] = len(data)
    doc.pop("lastIngestError", None)
    source.document = doc
    try:
        from sqlalchemy.orm.attributes import flag_modified

        flag_modified(source, "document")
    except Exception:
        pass
    source.feature_count = 0
    source.ingest_status = "ingested"
    if isinstance(bounds, list) and len(bounds) == 4:
        source.bbox = [float(v) for v in bounds]
    await db.flush()


async def delete_raster_artifact(source: CatalogSource) -> None:
    key = str(raster_meta_from_document(source.document).get("artifactKey") or "").strip()
    if not key:
        key = raster_artifact_key(source.id)
    try:
        await get_artifact_storage().delete(key)
    except Exception:
        return


def raster_inspect_rows(doc: dict | None) -> tuple[list[str], list[dict[str, str]]]:
    meta = raster_meta_from_document(doc)
    columns = ["Property", "Value"]
    width = meta.get("width")
    height = meta.get("height")
    size = (
        f"{int(width):,} × {int(height):,}"
        if isinstance(width, int) and isinstance(height, int)
        else "—"
    )
    bounds = meta.get("bounds")
    bounds_label = "—"
    if isinstance(bounds, list) and len(bounds) == 4:
        bounds_label = ", ".join(f"{float(v):.5f}" for v in bounds)
    cell = meta.get("cellSize")
    cell_label = "—"
    if isinstance(cell, list) and len(cell) == 2:
        cell_label = f"{cell[0]}, {cell[1]}"
    rows = [
        {"Property": "Coverage", "Value": "Raster"},
        {"Property": "Grid Size", "Value": size},
        {"Property": "Bands", "Value": str(meta.get("bandCount") or "—")},
        {"Property": "CRS", "Value": str(meta.get("crs") or "—")},
        {"Property": "Native EPSG", "Value": str(meta.get("nativeEpsg") or "—")},
        {"Property": "Raster Kind", "Value": str(meta.get("rasterKind") or "—")},
        {"Property": "Cell Size", "Value": cell_label},
        {"Property": "Bounds (WGS 84)", "Value": bounds_label},
        {"Property": "NoData", "Value": str(meta.get("nodata") if meta.get("nodata") is not None else "—")},
        {"Property": "Type", "Value": str(meta.get("dtype") or "—")},
        {
            "Property": "Stored Bytes",
            "Value": f"{int(meta.get('bytes') or 0):,}" if meta.get("bytes") else "—",
        },
    ]
    table = meta.get("colorTable")
    if isinstance(table, list) and table:
        rows.append({"Property": "Classes", "Value": str(len(table))})
    return columns, rows
