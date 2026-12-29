"""Detect raster geospatial uploads so they never enter the vector ingest path."""

from __future__ import annotations

from pathlib import Path

RASTER_INGEST_NOT_READY = (
    "This Raster Could Not Be Opened For Catalog Ingest. "
    "Use GeoTIFF If This Is A File Geodatabase Grid We Cannot Read."
)

RASTER_NOT_READY_CODE = "RASTER_NOT_READY"

_TIFF_LE = b"II*\x00"
_TIFF_BE = b"MM\x00*"
_RASTER_SUFFIXES = (".tif", ".tiff", ".geotiff", ".img")
_RASTER_ZIP_SUFFIXES = (".tif", ".tiff", ".img", ".ovr")


class RasterIngestNotReady(ValueError):
    """Raised when a raster package is offered to the vector convert worker."""

    def __init__(self, message: str = RASTER_INGEST_NOT_READY) -> None:
        super().__init__(message)


def filename_looks_like_raster(name: str) -> bool:
    n = (name or "").lower().strip()
    return n.endswith(_RASTER_SUFFIXES)


def bytes_look_like_geotiff(data: bytes) -> bool:
    if len(data) < 4:
        return False
    return data[:4] in {_TIFF_LE, _TIFF_BE}


# A fuel-model or similar grid ships with a one-polygon outline. The grid is
# the dataset when it is clearly larger than that shapefile.
_GRID_SUFFIXES = (".tif", ".tiff", ".img")
_FOOTPRINT_MIN_GRID_BYTES = 8_000_000
_FOOTPRINT_SIZE_RATIO = 8


def zip_raster_dominates_shapefile(path: Path) -> bool:
    """True when a GeoTIFF in the zip dwarfs every shapefile.

    LANDFIRE-style packages keep the fuel grid in a GeoTIFF and a single
    extent polygon in Spatial_Metadata. That outline is not the layer.
    A FileGDB stays on the geodatabase path. A shapefile that is close in
    size to the grid stays a vector.
    """
    try:
        import zipfile

        with zipfile.ZipFile(path) as zf:
            infos = zf.infolist()
    except Exception:
        return False
    largest_grid = 0
    largest_shp = 0
    has_gdb = False
    for info in infos:
        name = str(info.filename).replace("\\", "/").lower()
        if name.endswith("/") or getattr(info, "is_dir", lambda: False)():
            if ".gdb/" in name or name.rstrip("/").endswith(".gdb"):
                has_gdb = True
            continue
        if ".gdb/" in name or name.rstrip("/").endswith(".gdb"):
            has_gdb = True
        size = int(info.file_size or 0)
        if name.endswith(_GRID_SUFFIXES):
            largest_grid = max(largest_grid, size)
        elif name.endswith(".shp"):
            largest_shp = max(largest_shp, size)
    if has_gdb or largest_grid <= 0 or largest_shp <= 0:
        return False
    if largest_grid < _FOOTPRINT_MIN_GRID_BYTES:
        return False
    return largest_grid >= largest_shp * _FOOTPRINT_SIZE_RATIO


def zip_names_look_like_raster_only(names: list[str]) -> bool:
    """True when a ZIP looks like a raster package and has no shapefile."""
    lowered = [str(n).replace("\\", "/").lower() for n in names]
    if any(n.endswith(".shp") for n in lowered):
        return False
    if any("fras_" in n for n in lowered):
        return True
    raster_file = any(n.endswith(_RASTER_ZIP_SUFFIXES) for n in lowered)
    has_gdb = any(".gdb/" in n or n.rstrip("/").endswith(".gdb") for n in lowered)
    return raster_file and not has_gdb


def zip_bytes_look_like_raster_gdb(data: bytes) -> bool:
    """Cheap scan for CAL FIRE FRAS raster tables inside a FileGDB zip."""
    if not data:
        return False
    head = data[:1_048_576]
    tail = data[-min(len(data), 262_144) :]
    blob = head + tail
    return b"fras_" in blob.lower()


def refuse_raster_upload(
    *,
    filename: str = "",
    data: bytes | None = None,
    zip_names: list[str] | None = None,
) -> None:
    """Raise RasterIngestNotReady when this payload is a grid, not features."""
    if filename_looks_like_raster(filename):
        raise RasterIngestNotReady()
    if data and bytes_look_like_geotiff(data) and data[:2] != b"PK":
        raise RasterIngestNotReady()
    if zip_names is None:
        return
    if zip_names_look_like_raster_only(zip_names):
        raise RasterIngestNotReady()
    has_shp = any(str(n).lower().endswith(".shp") for n in zip_names)
    if has_shp:
        return
    if data and zip_bytes_look_like_raster_gdb(data):
        raise RasterIngestNotReady()


def is_raster_ingest_error(exc: BaseException) -> bool:
    if isinstance(exc, RasterIngestNotReady):
        return True
    msg = str(exc or "").strip()
    return (
        msg == RASTER_INGEST_NOT_READY
        or "Could Not Be Opened For Catalog Ingest" in msg
        or "Raster Catalog Ingest Is Not Live" in msg
        or "Needs rasterio" in msg
        or "Raster Ingest Needs" in msg
    )


def zip_archive_looks_like_raster_gdb(path: Path) -> bool:
    """True when a FileGDB zip holds FRAS / raster catalogs (names live inside tables)."""
    try:
        import zipfile

        with zipfile.ZipFile(path) as zf:
            names = zf.namelist()
            try:
                refuse_raster_upload(filename=path.name, zip_names=names)
            except RasterIngestNotReady:
                return True
            if any(str(n).lower().endswith(".shp") for n in names):
                return False
            for info in zf.infolist()[:160]:
                entry = str(info.filename).replace("\\", "/").lower()
                if ".gdb/" not in entry and not entry.rstrip("/").endswith(".gdb"):
                    continue
                if info.file_size > 4_000_000:
                    continue
                try:
                    chunk = zf.read(info.filename)[:131_072]
                except Exception:
                    continue
                if b"fras_" in chunk.lower():
                    return True
    except Exception:
        return False
    return False


def pending_looks_like_raster(path: Path, filename: str = "") -> bool:
    """True when a staged file should use the raster worker, not vector convert."""
    target = path if isinstance(path, Path) else Path(path)
    name = (filename or target.name or "").lower()
    if filename_looks_like_raster(name):
        return True
    try:
        with target.open("rb") as handle:
            head = handle.read(16)
    except OSError:
        return False
    if bytes_look_like_geotiff(head):
        return True
    if head[:2] != b"PK" and not name.endswith((".zip", ".gdb.zip")):
        return False
    try:
        import zipfile

        with zipfile.ZipFile(target) as zf:
            names = zf.namelist()
        refuse_raster_upload(filename=name, zip_names=names)
    except RasterIngestNotReady:
        return True
    except Exception:
        return False
    if zip_raster_dominates_shapefile(target):
        return True
    return zip_archive_looks_like_raster_gdb(target)
