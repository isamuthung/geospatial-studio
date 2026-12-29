"""Ingest catalog sources into PostGIS + local GeoJSON artifacts."""

from __future__ import annotations

import json
import logging
import math
import shutil
import tempfile
import uuid
import asyncio
import inspect
from asyncio import to_thread
from datetime import date, datetime, time, timezone
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

from shapely.geometry import shape as shapely_shape
from sqlalchemy import bindparam, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.catalog_document import (
    build_arcgis_query_url,
    normalize_arcgis_service_url,
    resolve_arcgis_object_id_field,
)
from app.config import get_settings
from app.models import CatalogSource
from app.services.ingest_progress_live import (
    clear_live_ingest_progress,
    get_live_ingest_progress,
    set_live_ingest_progress,
    touch_live_ingest_progress,
)
from app.services.raster_detect import (
    RASTER_INGEST_NOT_READY,
    RasterIngestNotReady,
    refuse_raster_upload,
    zip_raster_dominates_shapefile,
)
from app.services.safe_http import safe_get, validate_public_http_url

logger = logging.getLogger(__name__)
INGEST_HEARTBEAT_SECONDS = 2.0
_ingest_heartbeat_tasks: dict[str, asyncio.Task[Any]] = {}

_API_DIR = Path(__file__).resolve().parent.parent
ARTIFACT_ROOT = _API_DIR / "data" / "catalog_artifacts"

# In-process cancel tokens for long ArcGIS fetches (one API worker).
_cancelled_ingest_ids: set[str] = set()


class IngestCancelled(Exception):
    """Raised when an admin cancels an in-flight catalog ingest."""


def request_ingest_cancel(source_id: uuid.UUID | str) -> None:
    _cancelled_ingest_ids.add(str(source_id))


def clear_ingest_cancel(source_id: uuid.UUID | str) -> None:
    _cancelled_ingest_ids.discard(str(source_id))


def is_ingest_cancelled(source_id: uuid.UUID | str | None) -> bool:
    if source_id is None:
        return False
    return str(source_id) in _cancelled_ingest_ids


def ensure_ingest_not_cancelled(source_id: uuid.UUID | str | None) -> None:
    if is_ingest_cancelled(source_id):
        raise IngestCancelled("Ingest cancelled")


# One COPY page. A county road file is ~100k lines; a parcel layer can pass 1M.
# The page is also capped by payload so one detailed polygon still flushes alone.
POSTGIS_COPY_BATCH_ROWS = 8_000
POSTGIS_INSERT_MAX_PAYLOAD_BYTES = 32 * 1024 * 1024
POSTGIS_INSERT_STATEMENT_TIMEOUT = "8min"
POSTGIS_INSERT_CLIENT_TIMEOUT_SECONDS = 480.0


def postgis_insert_batch_size(total: int) -> int:
    """Rows per PostGIS commit. Small layers are one commit; large layers page."""
    if total <= 1_000:
        return max(1, total)
    return POSTGIS_COPY_BATCH_ROWS


def iter_wkb_batches(
    rows: list[tuple[bytes, dict[str, Any]]],
    *,
    max_rows: int,
    max_payload: int,
) -> list[list[tuple[bytes, dict[str, Any]]]]:
    """Split WKB rows so a commit stays within the row count and the byte cap."""
    batches: list[list[tuple[bytes, dict[str, Any]]]] = []
    batch: list[tuple[bytes, dict[str, Any]]] = []
    payload = 0
    for row in rows:
        size = len(row[0])
        if batch and (len(batch) >= max_rows or payload + size > max_payload):
            batches.append(batch)
            batch = []
            payload = 0
        batch.append(row)
        payload += size
    if batch:
        batches.append(batch)
    return batches


def feature_geometry_wkb(geom: dict[str, Any]) -> bytes:
    """Compact WKB instead of GeoJSON text so one polygon cannot stall ClientRead."""
    geom_obj = shapely_shape(geom)
    if geom_obj.is_empty:
        raise ValueError("Feature geometry is empty")
    return bytes(geom_obj.wkb)


def _stop_ingest_heartbeat(source_id: uuid.UUID | str) -> None:
    key = str(source_id)
    task = _ingest_heartbeat_tasks.pop(key, None)
    if task is not None and not task.done():
        task.cancel()


def _ensure_ingest_heartbeat(source_id: uuid.UUID) -> None:
    key = str(source_id)
    existing = _ingest_heartbeat_tasks.get(key)
    if existing is not None and not existing.done():
        return
    try:
        loop = asyncio.get_running_loop()
    except RuntimeError:
        return
    _ingest_heartbeat_tasks[key] = loop.create_task(
        _ingest_heartbeat_loop(source_id)
    )


async def _ingest_heartbeat_loop(source_id: uuid.UUID) -> None:
    key = str(source_id)
    try:
        while True:
            await asyncio.sleep(INGEST_HEARTBEAT_SECONDS)
            if is_ingest_cancelled(source_id):
                return
            if get_live_ingest_progress(source_id) is None:
                return
            touch_live_ingest_progress(source_id)
    except asyncio.CancelledError:
        raise
    except Exception:
        logger.exception("ingest heartbeat failed source=%s", key)
    finally:
        current = _ingest_heartbeat_tasks.get(key)
        if current is asyncio.current_task():
            _ingest_heartbeat_tasks.pop(key, None)


def json_safe(value: Any) -> Any:
    """Coerce GeoPandas / ArcGIS property values into JSON-serializable forms.

    Date columns often arrive as pandas ``Timestamp`` (a ``datetime`` subclass)
    or ``NaT``; those must become ISO strings / null before jsonb insert.
    """
    if value is None:
        return None
    if isinstance(value, bool):
        return value
    if isinstance(value, str):
        return value
    if isinstance(value, int) and not isinstance(value, bool):
        return int(value)
    if isinstance(value, float):
        if math.isnan(value) or math.isinf(value):
            return None
        return float(value)
    # pandas.NaT — check before datetime (Timestamp subclasses datetime).
    type_name = type(value).__name__
    if type_name in {"NaTType", "NaT"} or str(value) == "NaT":
        return None
    if isinstance(value, (datetime, date, time)):
        try:
            return value.isoformat()
        except (ValueError, OSError, OverflowError):
            return None
    if isinstance(value, dict):
        return {str(k): json_safe(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [json_safe(v) for v in value]
    if isinstance(value, (bytes, bytearray)):
        try:
            return bytes(value).decode("utf-8", errors="replace")
        except Exception:
            return None
    item = getattr(value, "item", None)
    if callable(item):
        try:
            return json_safe(item())
        except Exception:
            pass
    return str(value)


def sanitize_feature_properties(props: Any) -> dict[str, Any]:
    if not isinstance(props, dict):
        return {}
    return {str(k): json_safe(v) for k, v in props.items()}


def sanitize_feature_collection(geojson: dict[str, Any]) -> dict[str, Any]:
    """Return a shallow-copied FeatureCollection with JSON-safe properties."""
    out = dict(geojson)
    feats = out.get("features")
    if not isinstance(feats, list):
        return out
    cleaned: list[Any] = []
    for feat in feats:
        if not isinstance(feat, dict):
            cleaned.append(feat)
            continue
        next_feat = dict(feat)
        next_feat["properties"] = sanitize_feature_properties(feat.get("properties"))
        cleaned.append(next_feat)
    out["features"] = cleaned
    return out


def set_ingest_error(
    source: CatalogSource,
    message: str,
    *,
    code: str | None = None,
) -> None:
    """Mark source as ingest-error and persist a readable message on document."""
    doc = dict(source.document or {})
    doc.pop("ingestProgress", None)
    _stop_ingest_heartbeat(source.id)
    clear_live_ingest_progress(source.id)
    doc["lastIngestError"] = {
        "message": (message or "Ingest failed").strip()[:2000],
        "code": code,
        "at": datetime.now(timezone.utc).isoformat(),
    }
    source.document = doc
    source.ingest_status = "error"
    # Failed rasters stay in the table; free the hash so the same file can retry.
    source.payload_hash = None


def clear_ingest_error(source: CatalogSource) -> None:
    """Remove stored ingest error; leave ingest_status to the caller."""
    doc = dict(source.document or {})
    if "lastIngestError" not in doc:
        return
    doc.pop("lastIngestError", None)
    source.document = doc


def dismiss_ingest_error(source: CatalogSource) -> None:
    """Clear error banner/status so the row is actionable again."""
    from sqlalchemy.orm.attributes import flag_modified

    clear_ingest_error(source)
    doc = dict(source.document or {})
    prep = doc.get("ingestPrep")
    if isinstance(prep, dict):
        next_prep = dict(prep)
        next_prep.pop("lastError", None)
        if next_prep.get("queueStatus") == "error":
            next_prep["queueStatus"] = "draft"
        if next_prep.get("stage") == "ingest":
            next_prep["stage"] = "idle"
        doc["ingestPrep"] = next_prep
        source.document = doc
        flag_modified(source, "document")
    if source.ingest_status == "error":
        source.ingest_status = (
            "ingested" if int(source.feature_count or 0) > 0 else "empty"
        )


def artifact_dir_for(layer_id: str) -> Path:
    d = ARTIFACT_ROOT / layer_id
    d.mkdir(parents=True, exist_ok=True)
    return d


def save_artifact(layer_id: str, geojson: dict[str, Any]) -> str:
    path = artifact_dir_for(layer_id) / "snapshot.geojson"
    safe = sanitize_feature_collection(geojson) if isinstance(geojson, dict) else geojson
    path.write_text(json.dumps(safe), encoding="utf-8")
    try:
        rel = str(path.relative_to(_API_DIR))
    except ValueError:
        rel = str(path)
    return rel


def artifact_file_bytes(artifact_path: str | None) -> int | None:
    if not artifact_path:
        return None
    path = Path(artifact_path)
    if not path.is_absolute():
        path = _API_DIR / path
    try:
        if path.is_file():
            return int(path.stat().st_size)
    except OSError:
        return None
    return None


async def measure_feature_storage_bytes(
    db: AsyncSession, source_id: uuid.UUID
) -> int:
    """Approximate PostGIS payload size for one catalog source."""
    result = await db.execute(
        text(
            """
            SELECT COALESCE(
              SUM(
                pg_column_size(properties)
                + COALESCE(ST_MemSize(geom), 0)
              ),
              0
            ) AS bytes
            FROM catalog_source_features
            WHERE source_id = :sid
            """
        ),
        {"sid": str(source_id)},
    )
    row = result.one_or_none()
    return int(row[0] or 0) if row else 0


async def estimate_arcgis_size(api_service_url: str) -> dict[str, Any]:
    """Feature count + byte estimate from a small GeoJSON sample."""
    await validate_arcgis_service_url(api_service_url)
    metadata = await fetch_arcgis_layer_metadata(api_service_url)
    order_by = resolve_arcgis_object_id_field(metadata)
    total = await fetch_arcgis_feature_count(api_service_url)
    sample_n = 5
    url = build_arcgis_query_url(
        api_service_url,
        offset=0,
        page_size=sample_n,
        order_by_field=order_by,
    )
    response = await safe_get(
        url,
        max_bytes=5_000_000,
        timeout_seconds=60.0,
        accept="application/geo+json, application/json",
    )
    if response.status_code >= 400:
        raise RuntimeError(
            f"ArcGIS sample query failed ({response.status_code})"
        )
    data = response.json()
    if not isinstance(data, dict) or data.get("error"):
        raise RuntimeError(f"ArcGIS error: {(data or {}).get('error')}")
    feats = data.get("features") or []
    if not isinstance(feats, list):
        feats = []
    sample_bytes = len(response.content)
    sample_count = len(feats)
    estimated: int | None = None
    if sample_count > 0 and total and total > 0:
        estimated = int(round(sample_bytes * (total / sample_count)))
    elif sample_count > 0:
        estimated = sample_bytes
    return {
        "featureCount": total,
        "estimatedBytes": estimated,
        "sampleBytes": sample_bytes,
        "sampleFeatureCount": sample_count,
        "estimated": True,
    }


def _page_to_wkb_rows(frame: Any) -> list[tuple[bytes, dict[str, Any]]]:
    """Reproject one read page to WGS84 WKB. Never the whole layer at once."""
    if frame is None or getattr(frame, "empty", True):
        return []
    if getattr(frame, "crs", None) is None:
        raise ValueError("Layer is missing its coordinate reference system")
    epsg = None
    try:
        epsg = frame.crs.to_epsg()
    except Exception:
        epsg = None
    if epsg != 4326:
        frame = frame.to_crs(epsg=4326)
    from app.services.analysis_crs import reject_frame_outside_wgs84

    reject_frame_outside_wgs84(frame)
    try:
        import shapely

        frame = frame.set_geometry(shapely.force_2d(frame.geometry), crs=frame.crs)
    except Exception:
        pass
    geom_name = frame.geometry.name
    props = frame.drop(columns=geom_name)
    rows: list[tuple[bytes, dict[str, Any]]] = []
    for geom, rec in zip(frame.geometry, props.to_dict("records"), strict=False):
        if geom is None or getattr(geom, "is_empty", True):
            continue
        rows.append((bytes(geom.wkb), sanitize_feature_properties(rec)))
    return rows


def _largest_shapefile_member(path: Path) -> str | None:
    """The biggest .shp inside a zip, using the archive's stored sizes."""
    import zipfile

    try:
        with zipfile.ZipFile(path) as zf:
            members = [
                info
                for info in zf.infolist()
                if info.filename.lower().endswith(".shp")
                and not info.filename.endswith("/")
                and not info.filename.replace("\\", "/").startswith("__MACOSX/")
            ]
    except (OSError, zipfile.BadZipFile):
        return None
    if not members:
        return None
    members.sort(key=lambda info: info.file_size, reverse=True)
    return members[0].filename.replace("\\", "/")


def _gdb_folder_in_zip(names: list[str]) -> str | None:
    """Top-level File Geodatabase folder inside a zip, if any."""
    for name in names:
        normalized = name.replace("\\", "/")
        lower = normalized.lower()
        marker = lower.find(".gdb/")
        if marker >= 0:
            return normalized[: marker + 4]
        if lower.rstrip("/").endswith(".gdb"):
            return normalized.rstrip("/")
    return None


def _frame_to_wgs84_geojson(frame: Any, *, label: str) -> dict[str, Any]:
    if frame is None or getattr(frame, "empty", True):
        raise ValueError(f"{label} contains no features")
    if getattr(frame, "crs", None) is None:
        raise ValueError(f"{label} is missing its coordinate reference system")
    frame = frame.to_crs(epsg=4326)
    from app.services.analysis_crs import reject_frame_outside_wgs84

    reject_frame_outside_wgs84(frame)
    try:
        import shapely

        geom = getattr(frame, "geometry", None)
        if geom is not None:
            frame = frame.set_geometry(shapely.force_2d(geom), crs=frame.crs)
    except Exception:
        pass
    # Prefer the Geo interface over to_json→loads (avoids a giant intermediate string).
    try:
        geo = frame.__geo_interface__
        if isinstance(geo, dict) and geo.get("type") == "FeatureCollection":
            # GeoPandas leaves pandas Timestamp / numpy scalars in properties.
            return sanitize_feature_collection(geo)
    except Exception:
        pass
    return sanitize_feature_collection(json.loads(frame.to_json(drop_id=True)))


CONVERT_CHUNK = 2_500


def _emit_convert_progress(
    on_progress: Any | None,
    *,
    message: str,
    fetched: int | None = None,
    total: int | None = None,
    percent: int | None = None,
) -> None:
    if on_progress is None:
        return
    payload: dict[str, Any] = {"phase": "converting", "message": message}
    if fetched is not None:
        payload["fetched"] = fetched
    if total is not None:
        payload["total"] = total
    if percent is not None:
        payload["percent"] = percent
    on_progress(**payload)


def _reject_oversized_layer(total: int | None) -> None:
    """Stop before a multi-million-feature reproject when the layer is over the cap."""
    if not total or total <= 0:
        return
    limit = int(get_settings().geojson_feature_cap)
    if total > limit:
        raise ValueError(
            f"This layer has {total:,} features. The limit is {limit:,}."
        )


def _layer_feature_count(path: Path | str, layer: str | None = None) -> int | None:
    try:
        import pyogrio

        info = (
            pyogrio.read_info(str(path), layer=layer)
            if layer
            else pyogrio.read_info(str(path))
        )
    except Exception:
        return None
    raw = info.get("features") if isinstance(info, dict) else None
    if isinstance(raw, int) and raw >= 0:
        return raw
    return None


def _concat_frames(gpd: Any, frames: list[Any]) -> Any:
    import pandas as pd

    merged = pd.concat(frames, ignore_index=True)
    geom_name = getattr(frames[0], "geometry", None)
    geom_col = getattr(geom_name, "name", "geometry") if geom_name is not None else "geometry"
    return gpd.GeoDataFrame(merged, geometry=geom_col, crs=frames[0].crs)


def _read_vector_chunked(
    gpd: Any,
    path: Path | str,
    *,
    label: str,
    layer: str | None = None,
    driver: str | None = None,
    on_progress: Any | None = None,
    source_id: uuid.UUID | str | None = None,
) -> dict[str, Any]:
    """Read a vector layer in batches so ingest progress can count features."""
    kwargs: dict[str, Any] = {}
    if layer:
        kwargs["layer"] = layer
    if driver:
        kwargs["driver"] = driver
    total = _layer_feature_count(path, layer)
    _reject_oversized_layer(total)
    _emit_convert_progress(
        on_progress,
        message=(
            f"Reading {label}"
            + (f" ({total:,} features)" if total else "")
        ),
        fetched=0,
        total=total,
        percent=24,
    )
    if source_id and is_ingest_cancelled(source_id):
        raise IngestCancelled("Ingest cancelled")

    def _read_slice(start: int, end: int) -> Any:
        return gpd.read_file(path, rows=slice(start, end), **kwargs)

    if total and total > CONVERT_CHUNK:
        try:
            frames: list[Any] = []
            offset = 0
            while offset < total:
                if source_id and is_ingest_cancelled(source_id):
                    raise IngestCancelled("Ingest cancelled")
                end = min(offset + CONVERT_CHUNK, total)
                chunk = _read_slice(offset, end)
                n = 0 if chunk is None or getattr(chunk, "empty", True) else len(chunk)
                if n == 0:
                    break
                # Some drivers ignore `rows=` and return the full layer.
                if n >= total or (offset == 0 and n > CONVERT_CHUNK):
                    frames = [chunk]
                    offset = n
                    break
                frames.append(chunk)
                offset += n
                pct = 24 + int(26 * min(offset, total) / total)
                _emit_convert_progress(
                    on_progress,
                    message=(
                        f"Converted {min(offset, total):,} of {total:,} features "
                        f"from {label}"
                    ),
                    fetched=min(offset, total),
                    total=total,
                    percent=min(50, pct),
                )
            if not frames:
                raise ValueError(f"{label} contains no features")
            frame = frames[0] if len(frames) == 1 else _concat_frames(gpd, frames)
        except IngestCancelled:
            raise
        except Exception:
            frame = gpd.read_file(path, **kwargs)
    else:
        frame = gpd.read_file(path, **kwargs)
        count = 0 if frame is None else len(frame)
        _emit_convert_progress(
            on_progress,
            message=f"Read {count:,} features from {label}",
            fetched=count,
            total=total or count or None,
            percent=48,
        )

    count = 0 if frame is None else len(frame)
    _emit_convert_progress(
        on_progress,
        message=f"Reprojecting {count:,} features to WGS84",
        fetched=count,
        total=total or count or None,
        percent=52,
    )
    return _frame_to_wgs84_geojson(frame, label=label)


FILE_GDB_NO_VECTOR_MESSAGE = RASTER_INGEST_NOT_READY
_RASTER_GDB_GEOM = {"none", "null", "unknown", "nan", "raster"}


def _is_file_gdb_raster_table(name: str, gtype: str = "") -> bool:
    """FRAS / raster catalogs are grids — never send them through vector convert."""
    n = (name or "").strip().lower()
    g = (gtype or "").strip().lower()
    if not n:
        return False
    if n.startswith("fras_") or "fras_" in n:
        return True
    if g in _RASTER_GDB_GEOM:
        return True
    return False


def list_container_spatial_layers(path: Path, filename: str = "") -> list[dict[str, Any]]:
    """Spatial layers inside a File Geodatabase zip or a GeoPackage.

    One shapefile or GeoJSON returns nothing here — those uploads stay one layer.
    """
    name = (filename or path.name).lower()
    if name.endswith(".gpkg"):
        return _spatial_layers_at(path)
    if not name.endswith(".zip"):
        return []
    import tempfile
    import zipfile

    try:
        with zipfile.ZipFile(path) as zf:
            names = zf.namelist()
            if not zip_contains_file_gdb(names):
                return []
            with tempfile.TemporaryDirectory() as directory:
                extract_dir = Path(directory)
                zf.extractall(extract_dir, members=file_gdb_zip_members(names))
                gdbs = [
                    item
                    for item in extract_dir.rglob("*")
                    if item.is_dir() and item.suffix.lower() == ".gdb"
                ]
                if not gdbs:
                    return []
                return _spatial_layers_at(gdbs[0])
    except zipfile.BadZipFile:
        return []


def _spatial_layers_at(path: Path | str) -> list[dict[str, Any]]:
    try:
        import pyogrio
    except ImportError:
        return []
    try:
        listed = pyogrio.list_layers(path)
    except Exception:
        return []
    found: list[dict[str, Any]] = []
    for row in listed:
        layer_name = str(row[0] or "").strip()
        geometry = str(row[1] or "").strip()
        if not layer_name or _is_file_gdb_raster_table(layer_name, geometry):
            continue
        if geometry.lower() in _RASTER_GDB_GEOM:
            continue
        count = _layer_feature_count(path, layer_name)
        if not isinstance(count, int) or count <= 0:
            continue
        found.append(
            {"name": layer_name, "geometry": geometry, "features": count}
        )
    return found


def _pick_file_gdb_layer_name(
    layers: Any, gdb_path: Path | str | None = None
) -> str | None:
    """Choose a spatial layer from gpd.list_layers output (skip tables when possible)."""
    if layers is None:
        return None
    names: list[str] = []
    geom_types: list[str] = []
    columns = getattr(layers, "columns", None)
    if columns is not None:
        cols = list(columns)
        name_col = "name" if "name" in cols else (cols[0] if cols else None)
        if name_col is not None:
            names = [str(v) for v in layers[name_col].tolist() if str(v).strip()]
        geom_col = None
        for candidate in ("geometry_type", "geometry type", "geometryType"):
            if candidate in cols:
                geom_col = candidate
                break
        if geom_col is not None:
            geom_types = [str(v or "") for v in layers[geom_col].tolist()]
    elif isinstance(layers, (list, tuple)):
        names = [str(v) for v in layers if str(v).strip()]
    if not names:
        return None
    spatial: list[str] = []
    if geom_types and len(geom_types) == len(names):
        for name, gtype in zip(names, geom_types, strict=False):
            if _is_file_gdb_raster_table(name, gtype):
                continue
            g = gtype.lower()
            if g and g not in _RASTER_GDB_GEOM:
                spatial.append(name)
    candidates = spatial or [
        name
        for name in names
        if not name.lower().endswith(("__attach", "_attach"))
        and "relationship" not in name.lower()
        and not _is_file_gdb_raster_table(name)
    ]
    if gdb_path is not None and candidates:
        scored: list[tuple[int, str]] = []
        for name in candidates:
            if _is_file_gdb_raster_table(name):
                continue
            count = _layer_feature_count(gdb_path, name)
            n = count if isinstance(count, int) else 0
            if n > 0:
                scored.append((n, name))
        if scored:
            scored.sort(reverse=True)
            return scored[0][1]
        return spatial[0] if spatial else None
    return candidates[0] if candidates else None


def _read_file_geodatabase(
    gpd: Any,
    gdb_path: Path,
    *,
    on_progress: Any | None = None,
    source_id: uuid.UUID | str | None = None,
    layer: str | None = None,
) -> dict[str, Any]:
    """Read an ESRI File Geodatabase folder via OpenFileGDB → WGS84 GeoJSON."""
    import os

    # Multi-part polygons: skip GDAL organizePolygons (can take minutes).
    os.environ.setdefault("OGR_ORGANIZE_POLYGONS", "SKIP")
    _emit_convert_progress(
        on_progress,
        message=f"Listing layers in {gdb_path.name}",
        percent=23,
    )
    try:
        layers = gpd.list_layers(gdb_path)
    except Exception as exc:
        raise RasterIngestNotReady() from exc
    layer_name = (layer or "").strip() or _pick_file_gdb_layer_name(layers, gdb_path)
    if not layer_name or _is_file_gdb_raster_table(layer_name):
        raise RasterIngestNotReady()
    label = (
        f"File geodatabase ({gdb_path.name}"
        + (f" / {layer_name}" if layer_name else "")
        + ")"
    )
    try:
        return _read_vector_chunked(
            gpd,
            gdb_path,
            label=label,
            layer=layer_name,
            driver="OpenFileGDB",
            on_progress=on_progress,
            source_id=source_id,
        )
    except IngestCancelled:
        raise
    except RasterIngestNotReady:
        raise
    except Exception as exc:
        if layer_name and _is_file_gdb_raster_table(layer_name):
            raise RasterIngestNotReady() from exc
        raise ValueError(
            "Could not read File Geodatabase with OpenFileGDB. "
            "Zip the .gdb folder (e.g. MyData.gdb.zip) or download the Shapefile package instead. "
            f"Detail: {exc}"
        ) from exc


def _zip_entry_is_file_gdb(name: str) -> bool:
    """True when a ZIP path is inside (or is) a File Geodatabase folder."""
    n = name.replace("\\", "/").lower()
    return ".gdb/" in n or n.rstrip("/").endswith(".gdb")


def _zip_entry_is_lock(name: str) -> bool:
    n = name.replace("\\", "/").lower()
    return n.endswith(".lock")


def zip_contains_file_gdb(names: list[str]) -> bool:
    return any(_zip_entry_is_file_gdb(n) for n in names)


def file_gdb_zip_members(names: list[str]) -> list[str]:
    """GDB files only — skip companion shapefiles and leftover ArcGIS lock files."""
    return [
        n
        for n in names
        if _zip_entry_is_file_gdb(n) and not _zip_entry_is_lock(n)
    ]


def _read_spatial_upload_sync(
    data: bytes,
    filename: str = "",
    *,
    lat_field: str | None = None,
    lon_field: str | None = None,
    on_progress: Any | None = None,
    source_id: uuid.UUID | str | None = None,
    gdb_layer: str | None = None,
) -> dict[str, Any]:
    """Convert GeoPackage, Shapefile ZIP, GeoJSON, or CSV points to WGS84 GeoJSON."""
    try:
        import geopandas as gpd
    except ImportError as exc:
        raise RuntimeError("Spatial file support is not installed (geopandas)") from exc

    if not data:
        raise ValueError("Upload file is empty")

    name = (filename or "").lower().strip()
    refuse_raster_upload(filename=name or filename, data=data)
    # Bare .gdb is a folder on disk — browsers cannot upload it as one file.
    if name.endswith(".gdb") and not name.endswith(".gdb.zip") and data[:2] != b"PK":
        raise ValueError(
            "A File Geodatabase (.gdb) is a folder, not a single file. "
            "Zip the folder first (MyLayer.gdb.zip) and upload that ZIP."
        )

    is_zip = (
        name.endswith(".zip")
        or name.endswith(".gdb.zip")
        or data[:2] == b"PK"
    )
    is_gpkg = name.endswith(".gpkg") or (
        not is_zip and len(data) >= 16 and b"SQLite format" in data[:64]
    )
    is_csv = name.endswith(".csv")
    is_geojson = (
        name.endswith(".geojson")
        or name.endswith(".json")
        or (
            not is_zip
            and not is_gpkg
            and not is_csv
            and data[:1] in (b"{", b"[")
        )
    )
    prefer_gdb = ".gdb.zip" in name or name.endswith(".gdb.zip")
    size_mb = len(data) / (1024 * 1024)
    _emit_convert_progress(
        on_progress,
        message=f"Opening {size_mb:.1f} MB spatial file",
        fetched=0,
        percent=22,
    )

    if is_csv and not is_zip and not is_gpkg:
        from app.services.catalog_csv_points import (
            csv_bytes_to_point_geojson,
            peek_csv_points,
            resolve_csv_lat_lon,
        )

        peek = peek_csv_points(data)
        lat, lon = resolve_csv_lat_lon(
            list(peek.get("columns") or []),
            lat_field=lat_field,
            lon_field=lon_field,
        )
        _emit_convert_progress(
            on_progress,
            message=f"Converting CSV points ({lat} / {lon}) to GeoJSON",
            percent=30,
        )
        out = csv_bytes_to_point_geojson(data, lat_field=lat, lon_field=lon)
        n = len(out.get("features") or [])
        _emit_convert_progress(
            on_progress,
            message=f"Converted {n:,} CSV points",
            fetched=n,
            total=n,
            percent=50,
        )
        return out

    with tempfile.TemporaryDirectory() as directory:
        root = Path(directory)

        if is_geojson and not is_zip and not is_gpkg:
            geojson_path = root / "upload.geojson"
            geojson_path.write_bytes(data)
            return _read_vector_chunked(
                gpd,
                geojson_path,
                label="GeoJSON",
                on_progress=on_progress,
                source_id=source_id,
            )

        if is_gpkg and not is_zip:
            path = root / "upload.gpkg"
            path.write_bytes(data)
            return _read_vector_chunked(
                gpd,
                path,
                label="GeoPackage layer",
                layer=gdb_layer,
                on_progress=on_progress,
                source_id=source_id,
            )

        if is_zip:
            zip_path = root / "upload.zip"
            zip_path.write_bytes(data)
            extract_dir = root / "extracted"
            extract_dir.mkdir()
            import zipfile

            _emit_convert_progress(
                on_progress,
                message=f"Unpacking {size_mb:.1f} MB archive",
                percent=22,
            )
            try:
                with zipfile.ZipFile(zip_path) as zf:
                    names = zf.namelist()
                    refuse_raster_upload(
                        filename=name or filename, data=data, zip_names=names
                    )
                    if zip_raster_dominates_shapefile(zip_path):
                        raise RasterIngestNotReady()
                    # Mixed ESRI downloads often ship a .gdb plus a companion
                    # shapefile. Prefer the GDB and do not unpack the shapefile.
                    if zip_contains_file_gdb(names):
                        members = file_gdb_zip_members(names)
                        zf.extractall(extract_dir, members=members)
                    else:
                        zf.extractall(extract_dir)
            except RasterIngestNotReady:
                raise
            except zipfile.BadZipFile as exc:
                raise ValueError("Upload is not a valid ZIP archive") from exc

            shps = sorted(extract_dir.rglob("*.shp"))
            gdbs = sorted(
                p
                for p in extract_dir.rglob("*")
                if p.is_dir() and p.suffix.lower() == ".gdb"
            )

            if gdbs:
                return _read_file_geodatabase(
                    gpd,
                    gdbs[0],
                    on_progress=on_progress,
                    source_id=source_id,
                    layer=gdb_layer,
                )

            if shps:
                shp = max(shps, key=lambda p: p.stat().st_size)
                return _read_vector_chunked(
                    gpd,
                    shp,
                    label=f"Shapefile ({shp.name})",
                    on_progress=on_progress,
                    source_id=source_id,
                )

            # Some shapefile zips are readable directly by Fiona/pyogrio
            try:
                return _read_vector_chunked(
                    gpd,
                    zip_path,
                    label="ZIP spatial archive",
                    on_progress=on_progress,
                    source_id=source_id,
                )
            except Exception:
                pass

            # GDAL can sometimes open zipped FileGDB via /vsizip/…/*.gdb.zip
            if prefer_gdb or name.endswith(".zip"):
                try:
                    vsizip = f"/vsizip/{zip_path}"
                    return _read_vector_chunked(
                        gpd,
                        vsizip,
                        label="File geodatabase (zipped)",
                        driver="OpenFileGDB",
                        on_progress=on_progress,
                        source_id=source_id,
                    )
                except Exception:
                    pass

            raise ValueError(
                "ZIP must contain a Shapefile (.shp + sidecars) or a File Geodatabase "
                "folder (Something.gdb). Upload Something.gdb.zip — not the bare .gdb folder."
            )

        raise ValueError(
            "Unsupported spatial upload. Use GeoPackage (.gpkg), "
            "Shapefile ZIP (.zip), File Geodatabase ZIP (.gdb.zip), "
            "GeoJSON, GeoTIFF, or CSV (lat/lon points)."
        )


def _read_spatial_upload_from_path(
    path: Path,
    filename: str = "",
    *,
    lat_field: str | None = None,
    lon_field: str | None = None,
    on_progress: Any | None = None,
    source_id: uuid.UUID | str | None = None,
    gdb_layer: str | None = None,
) -> dict[str, Any]:
    """Convert a file already on disk — do not slurp a large upload into a bytes blob first."""
    name = (filename or path.name).lower()
    head = b""
    try:
        with path.open("rb") as handle:
            head = handle.read(16)
    except OSError:
        head = b""
    refuse_raster_upload(filename=name or filename, data=head)
    if name.endswith(".csv"):
        return _read_spatial_upload_sync(
            path.read_bytes(),
            filename or path.name,
            lat_field=lat_field,
            lon_field=lon_field,
            on_progress=on_progress,
            source_id=source_id,
        )
    try:
        import geopandas as gpd
    except ImportError as exc:
        raise RuntimeError("Spatial file support is not installed (geopandas)") from exc
    if name.endswith(".geojson") or name.endswith(".json"):
        return _read_vector_chunked(
            gpd,
            path,
            label=f"GeoJSON ({path.name})",
            on_progress=on_progress,
            source_id=source_id,
        )
    if name.endswith(".gpkg"):
        return _read_vector_chunked(
            gpd,
            path,
            label="GeoPackage layer",
            layer=gdb_layer,
            on_progress=on_progress,
            source_id=source_id,
        )
    if not (name.endswith(".zip") or name.endswith(".gdb.zip")):
        raise ValueError(
            "Unsupported spatial upload. Use GeoPackage (.gpkg), "
            "Shapefile ZIP (.zip), File Geodatabase ZIP (.gdb.zip), "
            "GeoJSON, GeoTIFF, or CSV (lat/lon points)."
        )
    import zipfile

    size_mb = path.stat().st_size / (1024 * 1024)
    _emit_convert_progress(
        on_progress,
        message=f"Unpacking {size_mb:.1f} MB archive",
        percent=22,
    )
    with tempfile.TemporaryDirectory() as directory:
        extract_dir = Path(directory) / "extracted"
        extract_dir.mkdir()
        try:
            with zipfile.ZipFile(path) as zf:
                names = zf.namelist()
                refuse_raster_upload(filename=name or filename, zip_names=names)
                if zip_raster_dominates_shapefile(path):
                    raise RasterIngestNotReady()
                if zip_contains_file_gdb(names):
                    zf.extractall(extract_dir, members=file_gdb_zip_members(names))
                else:
                    zf.extractall(extract_dir)
        except RasterIngestNotReady:
            raise
        except zipfile.BadZipFile as exc:
            raise ValueError("Upload is not a valid ZIP archive") from exc
        shps = sorted(extract_dir.rglob("*.shp"))
        gdbs = sorted(
            p
            for p in extract_dir.rglob("*")
            if p.is_dir() and p.suffix.lower() == ".gdb"
        )
        if gdbs:
            return _read_file_geodatabase(
                gpd,
                gdbs[0],
                on_progress=on_progress,
                source_id=source_id,
                layer=gdb_layer,
            )
        if shps:
            shp = max(shps, key=lambda p: p.stat().st_size)
            return _read_vector_chunked(
                gpd,
                shp,
                label=f"Shapefile ({shp.name})",
                on_progress=on_progress,
                source_id=source_id,
            )
        try:
            return _read_vector_chunked(
                gpd,
                path,
                label="ZIP spatial archive",
                on_progress=on_progress,
                source_id=source_id,
            )
        except Exception as exc:
            raise ValueError(
                "ZIP must contain a Shapefile (.shp + sidecars) or a File Geodatabase "
                "folder (Something.gdb). Upload Something.gdb.zip — not the bare .gdb folder."
            ) from exc


async def spatial_upload_path_to_geojson(
    path: Path,
    *,
    filename: str = "",
    lat_field: str | None = None,
    lon_field: str | None = None,
    on_progress: Any | None = None,
    source_id: uuid.UUID | str | None = None,
    gdb_layer: str | None = None,
) -> dict[str, Any]:
    loop = asyncio.get_running_loop()

    def _emit(**kwargs: Any) -> None:
        if on_progress is None:
            return
        try:
            result = on_progress(**kwargs)
            if inspect.isawaitable(result):
                asyncio.run_coroutine_threadsafe(result, loop).result(timeout=20)
        except Exception:
            return

    return await to_thread(
        _read_spatial_upload_from_path,
        path,
        filename,
        lat_field=lat_field,
        lon_field=lon_field,
        on_progress=_emit if on_progress else None,
        source_id=source_id,
        gdb_layer=gdb_layer,
    )


async def spatial_upload_bytes_to_geojson(
    data: bytes,
    *,
    filename: str = "",
    lat_field: str | None = None,
    lon_field: str | None = None,
    on_progress: Any | None = None,
    source_id: uuid.UUID | str | None = None,
    gdb_layer: str | None = None,
) -> dict[str, Any]:
    """Read GeoPackage / Shapefile ZIP / FileGDB ZIP / CSV and normalize to WGS84 GeoJSON."""
    loop = asyncio.get_running_loop()

    def _emit(**kwargs: Any) -> None:
        if on_progress is None:
            return
        try:
            result = on_progress(**kwargs)
            if inspect.isawaitable(result):
                asyncio.run_coroutine_threadsafe(result, loop).result(timeout=20)
        except Exception:
            return

    return await to_thread(
        _read_spatial_upload_sync,
        data,
        filename,
        lat_field=lat_field,
        lon_field=lon_field,
        on_progress=_emit if on_progress else None,
        source_id=source_id,
        gdb_layer=gdb_layer,
    )


class _PagedVector:
    """A large vector layer read with pyogrio row windows, not one GeoDataFrame."""

    def __init__(self, path: str, layer: str | None, total: int, label: str) -> None:
        self.path = path
        self.layer = layer
        self.total = total
        self.label = label


def _paged_vector_target(
    path: Path, filename: str, layer: str | None = None
) -> _PagedVector | None:
    """Large FileGDB, GeoPackage, or Shapefile, read in pages instead of one GeoJSON."""
    import os

    name = (filename or path.name).lower()
    os.environ.setdefault("OGR_ORGANIZE_POLYGONS", "SKIP")
    read_path = str(path)
    chosen = (layer or "").strip() or None
    label = path.name
    if name.endswith(".zip") or name.endswith(".gdb.zip"):
        import zipfile

        try:
            with zipfile.ZipFile(path) as zf:
                folder = _gdb_folder_in_zip(zf.namelist())
        except zipfile.BadZipFile:
            return None
        if folder:
            read_path = f"/vsizip/{path.as_posix()}/{folder}"
            if not chosen:
                try:
                    import geopandas as gpd

                    chosen = _pick_file_gdb_layer_name(
                        gpd.list_layers(read_path), read_path
                    )
                except Exception:
                    return None
            if not chosen:
                return None
            label = f"File geodatabase ({folder} / {chosen})"
        else:
            member = _largest_shapefile_member(path)
            if not member:
                return None
            read_path = f"/vsizip/{path.as_posix()}/{member}"
            chosen = None
            label = f"Shapefile ({Path(member).name})"
    elif name.endswith(".gpkg"):
        label = "GeoPackage layer"
    elif name.endswith(".shp"):
        label = f"Shapefile ({path.name})"
    else:
        return None
    total = _layer_feature_count(read_path, chosen)
    if not total or total <= CONVERT_CHUNK:
        return None
    return _PagedVector(read_path, chosen, total, label)


def _read_page_wkb(
    path: str, layer: str | None, start: int, end: int
) -> tuple[list[tuple[bytes, dict[str, Any]]], list[str], str | None, int]:
    """Return rows, field names, geometry type, and the next read offset.

    The next offset is ``end`` for a normal window. If the driver ignores the
    window and returns the whole layer, it is the end of that frame so the
    caller does not read the same features again.
    """
    import geopandas as gpd

    kwargs: dict[str, Any] = {}
    if layer:
        kwargs["layer"] = layer
    frame = gpd.read_file(path, rows=slice(start, end), **kwargs)
    if frame is None or getattr(frame, "empty", True):
        return [], [], None, end
    geom_name = frame.geometry.name
    keys = [str(col) for col in frame.columns if col != geom_name]
    geom_type = None
    try:
        geom_type = str(frame.geometry.iloc[0].geom_type)
    except Exception:
        geom_type = None
    page = end - start
    if len(frame) > page:
        rows: list[tuple[bytes, dict[str, Any]]] = []
        for offset in range(0, len(frame), page):
            rows.extend(_page_to_wkb_rows(frame.iloc[offset : offset + page]))
        return rows, keys, geom_type, start + len(frame)
    return _page_to_wkb_rows(frame), keys, geom_type, end


async def _asyncpg_connection(db: AsyncSession) -> Any:
    """The live asyncpg connection for COPY. It shares the session transaction."""
    sa_conn = await db.connection()
    raw = await sa_conn.get_raw_connection()
    driver = getattr(raw, "driver_connection", None)
    if driver is None:
        raise RuntimeError("PostGIS COPY needs the asyncpg connection")
    return driver


async def _copy_feature_batch(
    db: AsyncSession,
    source_id: uuid.UUID,
    batch: list[dict[str, Any]],
) -> None:
    """COPY one page of WKB into a temp table, then into the catalog feature table."""
    if not batch:
        return
    ensure_ingest_not_cancelled(source_id)
    records = [
        (
            uuid.UUID(str(row["id"])),
            uuid.UUID(str(row["sid"])),
            row["props"],
            row["geom"],
        )
        for row in batch
    ]
    try:
        async with asyncio.timeout(POSTGIS_INSERT_CLIENT_TIMEOUT_SECONDS):
            await db.execute(
                text(
                    f"SET LOCAL statement_timeout = '{POSTGIS_INSERT_STATEMENT_TIMEOUT}'"
                )
            )
            await db.execute(
                text(
                    """
                    CREATE TEMP TABLE IF NOT EXISTS ingest_wkb_stage (
                      id uuid,
                      source_id uuid,
                      properties text,
                      geom bytea
                    ) ON COMMIT DROP
                    """
                )
            )
            await db.execute(text("TRUNCATE ingest_wkb_stage"))
            driver = await _asyncpg_connection(db)
            await driver.copy_records_to_table(
                "ingest_wkb_stage",
                records=records,
                columns=["id", "source_id", "properties", "geom"],
            )
            await db.execute(
                text(
                    """
                    INSERT INTO catalog_source_features (id, source_id, properties, geom)
                    SELECT
                      id,
                      source_id,
                      CAST(properties AS jsonb),
                      -- Agencies publish polygons that cross themselves. One of
                      -- those makes every later union or overlay fail.
                      CASE WHEN ST_Dimension(g) = 2 AND NOT ST_IsValid(g)
                        THEN ST_CollectionExtract(ST_MakeValid(g), 3)
                        ELSE g END
                    FROM (
                      SELECT id, source_id, properties,
                             ST_SetSRID(ST_GeomFromWKB(geom), 4326) AS g
                      FROM ingest_wkb_stage
                    ) staged
                    """
                )
            )
            await db.commit()
    except Exception as exc:
        await db.rollback()
        msg = str(exc).lower()
        timed_out = isinstance(exc, TimeoutError) or (
            "timeout" in msg or "canceling statement" in msg or "querycanceled" in msg
        )
        if timed_out:
            raise ValueError(
                "PostGIS Write Timed Out On A Feature Batch. "
                "Retry the ingest. A single batch is already capped by size."
            ) from exc
        raise


async def _insert_wkb_rows(
    db: AsyncSession,
    source_id: uuid.UUID,
    rows: list[tuple[bytes, dict[str, Any]]],
) -> None:
    """COPY one read page. A fat polygon still flushes on the payload cap."""
    if not rows:
        return
    for group in iter_wkb_batches(
        rows,
        max_rows=POSTGIS_COPY_BATCH_ROWS,
        max_payload=POSTGIS_INSERT_MAX_PAYLOAD_BYTES,
    ):
        await _copy_feature_batch(
            db,
            source_id,
            [
                {
                    "id": str(uuid.uuid4()),
                    "sid": str(source_id),
                    "props": json.dumps(props),
                    "geom": wkb,
                }
                for wkb, props in group
            ],
        )


async def _write_paged_vector(
    db: AsyncSession,
    source: CatalogSource,
    target: _PagedVector,
    *,
    on_progress: Any | None = None,
) -> tuple[int, list[float] | None]:
    """Reproject and insert a large layer page by page so 52% cannot sit still."""
    _reject_oversized_layer(target.total)
    await clear_features(db, source.id)
    delete_artifact_file(source.artifact_path)
    source.artifact_path = None
    await db.commit()

    inserted = 0
    field_keys: list[str] = []
    geom_type: str | None = None
    offset = 0
    while offset < target.total:
        ensure_ingest_not_cancelled(source.id)
        end = min(offset + CONVERT_CHUNK, target.total)
        if on_progress:
            span = max(1, target.total)
            percent = 24 + int(74 * offset / span)
            await on_progress(
                phase="converting",
                message=(
                    f"Reprojecting {offset + 1:,}–{end:,} of {target.total:,} "
                    f"features to WGS84"
                ),
                fetched=offset,
                total=target.total,
                percent=min(97, percent),
            )
        rows, keys, page_geom, next_offset = await to_thread(
            _read_page_wkb, target.path, target.layer, offset, end
        )
        if keys and not field_keys:
            field_keys = keys
        if geom_type is None and page_geom:
            geom_type = page_geom
        if rows:
            await _insert_wkb_rows(db, source.id, rows)
            inserted += len(rows)
        offset = max(next_offset, end)

    if inserted <= 0:
        raise ValueError(
            "Ingest wrote no features to PostGIS. Geometries may be invalid or missing."
        )

    if on_progress:
        await on_progress(
            phase="finalizing",
            message=f"PostGIS write done ({inserted:,} features) — measuring the layer…",
            fetched=inserted,
            total=target.total,
            percent=98,
        )

    bbox_row = await db.execute(
        text(
            """
            SELECT
              ST_XMin(ext), ST_YMin(ext), ST_XMax(ext), ST_YMax(ext)
            FROM (
              SELECT ST_Extent(geom) AS ext
              FROM catalog_source_features
              WHERE source_id = :sid
            ) t
            """
        ),
        {"sid": str(source.id)},
    )
    row = bbox_row.one_or_none()
    bbox: list[float] | None = None
    if row and row[0] is not None:
        bbox = [float(row[0]), float(row[1]), float(row[2]), float(row[3])]

    source.feature_count = inserted
    source.bbox = bbox
    source.ingest_status = "ingested"
    try:
        postgis_bytes = await measure_feature_storage_bytes(db, source.id)
    except Exception:
        postgis_bytes = 0
    now_iso = datetime.now(timezone.utc).isoformat()
    doc = dict(source.document or {})
    doc.pop("lastIngestError", None)
    if on_progress is None:
        doc.pop("ingestProgress", None)
    doc["storageBytes"] = int(postgis_bytes)
    doc["artifactBytes"] = 0
    doc["postgisBytes"] = int(postgis_bytes)
    doc["upstreamFeatureCount"] = inserted
    ingestion = dict(doc.get("ingestion") or {})
    ingestion["lastRun"] = now_iso
    doc["ingestion"] = ingestion
    if field_keys:
        doc["discoveredFields"] = sorted(set(field_keys))
    kind = geometry_kind_from_geojson_type(geom_type)
    if kind:
        doc["geometryKind"] = kind
    source.document = doc
    await db.commit()
    return inserted, bbox


def read_vector_source_epsg(
    path: Path | str, layer: str | None = None, filename: str = ""
) -> int | None:
    """EPSG of the file before it is stored as WGS 84. CSV points are decimal degrees."""
    name = (filename or getattr(path, "name", "") or str(path)).lower()
    if name.endswith(".csv"):
        return 4326
    try:
        import pyogrio
        from pyproj import CRS

        info = (
            pyogrio.read_info(str(path), layer=layer)
            if layer
            else pyogrio.read_info(str(path))
        )
        crs = info.get("crs") if isinstance(info, dict) else None
        if not crs:
            return None
        code = CRS.from_user_input(crs).to_epsg()
        return int(code) if code else None
    except Exception:
        return None


async def _stamp_source_epsg(
    db: AsyncSession, source: CatalogSource, source_epsg: int | None
) -> None:
    if not source_epsg:
        return
    doc = dict(source.document or {})
    doc["sourceEpsg"] = int(source_epsg)
    source.document = doc
    try:
        from sqlalchemy.orm.attributes import flag_modified

        flag_modified(source, "document")
    except Exception:
        pass
    await db.commit()


async def load_spatial_path_into_postgis(
    db: AsyncSession,
    source: CatalogSource,
    path: Path,
    *,
    filename: str | None = None,
    on_progress: Any | None = None,
    lat_field: str | None = None,
    lon_field: str | None = None,
    gdb_layer: str | None = None,
) -> tuple[int, list[float] | None]:
    """Convert a staged file from disk (no extra full-file RAM copy) into PostGIS."""
    target = await to_thread(
        _paged_vector_target, path, filename or path.name, gdb_layer
    )
    source_epsg = await to_thread(
        read_vector_source_epsg, path, gdb_layer, filename or path.name
    )
    if source_epsg is None and target is not None:
        source_epsg = await to_thread(
            read_vector_source_epsg,
            target.path,
            target.layer,
            "",
        )
    if target is not None:
        inserted, bbox = await _write_paged_vector(
            db, source, target, on_progress=on_progress
        )
        await _stamp_source_epsg(db, source, source_epsg)
        return inserted, bbox
    geojson = await spatial_upload_path_to_geojson(
        path,
        filename=filename or path.name,
        lat_field=lat_field,
        lon_field=lon_field,
        on_progress=on_progress,
        source_id=source.id,
        gdb_layer=gdb_layer,
    )
    inserted, bbox = await load_features_into_postgis(
        db, source, geojson, on_progress=on_progress
    )
    await _stamp_source_epsg(db, source, source_epsg)
    return inserted, bbox


async def geopackage_bytes_to_geojson(
    data: bytes,
    *,
    filename: str = "upload.gpkg",
    lat_field: str | None = None,
    lon_field: str | None = None,
    on_progress: Any | None = None,
    source_id: uuid.UUID | str | None = None,
) -> dict[str, Any]:
    """Backward-compatible alias — also accepts Shapefile / FileGDB ZIPs / CSV."""
    return await spatial_upload_bytes_to_geojson(
        data,
        filename=filename,
        lat_field=lat_field,
        lon_field=lon_field,
        on_progress=on_progress,
        source_id=source_id,
    )


def _feature_collection(geojson: dict[str, Any]) -> list[dict[str, Any]]:
    gtype = geojson.get("type")
    if gtype == "FeatureCollection":
        feats = geojson.get("features") or []
        if not isinstance(feats, list):
            raise ValueError("FeatureCollection.features must be an array")
        return [f for f in feats if isinstance(f, dict) and f.get("geometry")]
    if gtype == "Feature":
        if not geojson.get("geometry"):
            raise ValueError("Feature missing geometry")
        return [geojson]
    raise ValueError("GeoJSON must be a FeatureCollection or Feature")


def _require_features_with_geometry(geojson: dict[str, Any]) -> list[dict[str, Any]]:
    features = _feature_collection(geojson)
    if not features:
        raise ValueError(
            "Ingest found no features with geometry. The file is not a valid "
            "spatial layer, or the chosen geodatabase layer is empty."
        )
    return features


async def write_ingest_progress(
    source_id: uuid.UUID,
    *,
    phase: str,
    message: str,
    fetched: int | None = None,
    total: int | None = None,
    percent: int | None = None,
) -> None:
    """Persist mid-ingest progress in a separate session so clients can poll."""
    from sqlalchemy.orm.attributes import flag_modified

    from app.db import SessionLocal

    if is_ingest_cancelled(source_id):
        return

    progress: dict[str, Any] = {
        "phase": phase,
        "message": message,
        "updatedAt": datetime.now(timezone.utc).isoformat(),
    }
    if fetched is not None:
        progress["fetched"] = int(fetched)
    if total is not None:
        progress["total"] = int(total)
    if percent is not None:
        progress["percent"] = max(0, min(100, int(percent)))
    elif fetched is not None and total and total > 0:
        progress["percent"] = max(0, min(100, int(round(100 * fetched / total))))

    # Memory first — polls overlay this while a PostGIS batch holds the row lock.
    progress = set_live_ingest_progress(source_id, progress)
    _ensure_ingest_heartbeat(source_id)

    async with SessionLocal() as session:
        try:
            await session.execute(text("SET LOCAL lock_timeout = '400ms'"))
            item = await session.get(CatalogSource, source_id)
            if item is None:
                return
            if is_ingest_cancelled(source_id):
                return
            # Only touch rows still marked ingesting — never resurrect Empty/error.
            if item.ingest_status != "ingesting":
                return
            doc = dict(item.document or {})
            doc["ingestProgress"] = progress
            item.document = doc
            flag_modified(item, "document")
            await session.commit()
        except Exception:
            await session.rollback()
            logger.debug(
                "ingest progress db write skipped source=%s", source_id, exc_info=True
            )


async def clear_ingest_progress(source_id: uuid.UUID) -> None:
    from sqlalchemy.orm.attributes import flag_modified

    from app.db import SessionLocal

    _stop_ingest_heartbeat(source_id)
    clear_live_ingest_progress(source_id)

    async with SessionLocal() as session:
        item = await session.get(CatalogSource, source_id)
        if item is None:
            return
        doc = dict(item.document or {})
        if "ingestProgress" not in doc:
            return
        doc.pop("ingestProgress", None)
        item.document = doc
        flag_modified(item, "document")
        await session.commit()


async def fetch_arcgis_feature_count(api_service_url: str) -> int | None:
    """Best-effort total feature count for progress UI."""
    base = normalize_arcgis_service_url(api_service_url)
    response = await safe_get(
        f"{base}/query?where=1%3D1&returnCountOnly=true&f=json",
        max_bytes=100_000,
        timeout_seconds=30.0,
        accept="application/json",
    )
    if response.status_code >= 400:
        return None
    try:
        data = response.json()
    except ValueError:
        return None
    if not isinstance(data, dict) or data.get("error"):
        return None
    count = data.get("count")
    if isinstance(count, bool) or not isinstance(count, (int, float)):
        return None
    return max(0, int(count))


async def fetch_arcgis_layer_metadata(api_service_url: str) -> dict[str, Any]:
    """Load FeatureServer layer JSON (fields, objectIdField, etc.)."""
    base = normalize_arcgis_service_url(api_service_url)
    response = await safe_get(
        f"{base}?f=json",
        max_bytes=1_000_000,
        timeout_seconds=20.0,
        accept="application/json",
    )
    if response.status_code >= 400:
        raise RuntimeError(
            f"ArcGIS layer metadata failed ({response.status_code}): {response.text[:400]}"
        )
    try:
        metadata = response.json()
    except ValueError as exc:
        raise RuntimeError("ArcGIS layer metadata was not valid JSON") from exc
    if not isinstance(metadata, dict):
        raise RuntimeError("ArcGIS layer metadata was not a JSON object")
    if metadata.get("error"):
        raise RuntimeError(f"ArcGIS error: {metadata['error']}")
    return metadata


async def fetch_arcgis_geojson(
    api_service_url: str,
    *,
    on_progress: Any | None = None,
    source_id: uuid.UUID | str | None = None,
) -> dict[str, Any]:
    """Page through FeatureServer query until exhausted.

    Honors ArcGIS `exceededTransferLimit` and short pages. Uses resultOffset paging.
    Uses the layer's real object-id field for orderByFields (OBJECTID, FID, …).
    """
    ensure_ingest_not_cancelled(source_id)
    await validate_arcgis_service_url(api_service_url)
    ensure_ingest_not_cancelled(source_id)
    metadata = await fetch_arcgis_layer_metadata(api_service_url)
    order_by_field = resolve_arcgis_object_id_field(metadata)
    total = await fetch_arcgis_feature_count(api_service_url)
    _reject_oversized_layer(total)
    if on_progress:
        await on_progress(
            phase="fetching",
            message=(
                "Fetching features from ArcGIS"
                + (f" (0 of {total:,})…" if total else "…")
            ),
            fetched=0,
            total=total,
            percent=2,
        )
    all_features: list[dict[str, Any]] = []
    offset = 0
    page_size = 2000
    settings = get_settings()
    await validate_public_http_url(api_service_url)
    total_bytes = 0
    while True:
        ensure_ingest_not_cancelled(source_id)
        url = build_arcgis_query_url(
            api_service_url,
            offset=offset,
            page_size=page_size,
            order_by_field=order_by_field,
        )
        remaining = settings.catalog_remote_max_bytes - total_bytes
        if remaining <= 0:
            raise RuntimeError("ArcGIS response exceeds the configured size limit")
        res = await safe_get(
            url,
            max_bytes=remaining,
            timeout_seconds=180.0,
            accept="application/geo+json, application/json",
        )
        ensure_ingest_not_cancelled(source_id)
        total_bytes += len(res.content)
        if res.status_code >= 400:
            raise RuntimeError(
                f"ArcGIS query failed ({res.status_code}): {res.text[:400]}"
            )
        data = res.json()
        if not isinstance(data, dict):
            raise RuntimeError("ArcGIS response was not a JSON object")
        if data.get("error"):
            # Some hosts reject unknown orderBy fields even after metadata lookup —
            # retry once without orderByFields.
            err = data["error"]
            err_text = str(err).lower()
            if order_by_field and "invalid field" in err_text:
                order_by_field = None
                continue
            raise RuntimeError(f"ArcGIS error: {err}")
        feats = data.get("features") or []
        if not isinstance(feats, list):
            raise RuntimeError("ArcGIS GeoJSON missing features array")
        all_features.extend(f for f in feats if isinstance(f, dict))
        if on_progress:
            fetched = len(all_features)
            # Fetch is only the first half of overall ingest (PostGIS write follows).
            fetch_pct = (
                int(round(50 * fetched / total)) if total and total > 0 else None
            )
            await on_progress(
                phase="fetching",
                message=(
                    f"Fetched {fetched:,}"
                    + (f" of {total:,}" if total else "")
                    + " features from ArcGIS…"
                ),
                fetched=fetched,
                total=total,
                percent=min(50, fetch_pct) if fetch_pct is not None else 25,
            )
        exceeded = bool(data.get("exceededTransferLimit"))
        if exceeded or len(feats) >= page_size:
            offset += len(feats) if feats else page_size
            if offset > 500_000:
                raise RuntimeError("ArcGIS pagination safety stop (>500k features)")
            if not feats:
                break
            continue
        break
    ensure_ingest_not_cancelled(source_id)
    return {"type": "FeatureCollection", "features": all_features}


async def store_live_image_catalog(
    db: AsyncSession,
    source: CatalogSource,
    service_url: str,
) -> None:
    """Save an ImageServer as Image or Raster and mark the catalog row ingested."""

    from sqlalchemy.orm.attributes import flag_modified

    from app.services.live_raster import load_live_image_service

    clear_ingest_error(source)
    await load_live_image_service(db, source, service_url)
    source.api_service_url = service_url
    doc = dict(source.document or {})
    doc["apiServiceUrl"] = service_url
    doc.pop("lastIngestError", None)
    doc.pop("ingestProgress", None)
    source.document = doc
    flag_modified(source, "document")


async def ingest_live_image_service(
    db: AsyncSession,
    source: CatalogSource,
    api_url: str,
) -> bool:
    """Store a live raster when the link is an ImageServer. Feature layers return False."""

    from app.services.spatial_link import resolve_linked_service

    found = await resolve_linked_service(api_url)
    if found.kind != "image_service" or not found.normalized_url:
        return False
    await store_live_image_catalog(db, source, found.normalized_url)
    return True


async def validate_arcgis_service_url(api_service_url: str) -> None:
    """Verify a user URL resolves to an ArcGIS feature layer before ingest.

    Accepts numbered FeatureServer **or** MapServer layer URLs
    (``…/FeatureServer/0``, ``…/MapServer/0``). ArcGIS Online “Map image layer”
    items often wrap a MapServer that still exposes Query + vector geometry.
    ImageServer, vector tiles, and other live services are recognized and refused
    here so they are not downloaded as features.
    """

    from app.services.spatial_link import classify_spatial_link

    found = classify_spatial_link(api_service_url)
    if found.kind in {
        "image_service",
        "vector_tiles",
        "scene_service",
        "wms",
        "wmts",
        "xyz",
        "geojson",
        "geotiff",
        "csv",
        "agol_item",
    }:
        raise ValueError(found.message)

    base = normalize_arcgis_service_url(api_service_url)
    path = urlsplit(base).path.rstrip("/").lower()
    segs = [s for s in path.split("/") if s]
    service_kind = segs[-2] if len(segs) >= 2 else None
    layer_id = segs[-1] if segs else None
    if service_kind not in {"featureserver", "mapserver"}:
        # Bare …/MapServer or …/FeatureServer (no layer index).
        if layer_id in {"featureserver", "mapserver"}:
            raise ValueError(
                "API Service URL must end with a FeatureServer or MapServer layer number "
                "(paste …/MapServer/0, not the bare …/MapServer service root)"
            )
        raise ValueError(
            "API Service URL must point to an ArcGIS FeatureServer or MapServer "
            "layer (for example, .../FeatureServer/0 or .../MapServer/0)"
        )
    if not layer_id or not layer_id.isdigit():
        raise ValueError(
            "API Service URL must end with a FeatureServer or MapServer layer number "
            "(paste …/MapServer/0, not the bare …/MapServer service root)"
        )

    response = await safe_get(
        f"{base}?f=json",
        max_bytes=1_000_000,
        timeout_seconds=20.0,
        accept="application/json",
    )
    if response.status_code >= 400:
        raise ValueError(
            f"API Service URL returned HTTP {response.status_code}"
        )
    try:
        metadata = response.json()
    except ValueError as exc:
        raise ValueError("API Service URL did not return valid ArcGIS metadata") from exc
    if not isinstance(metadata, dict) or metadata.get("error"):
        message = ""
        if isinstance(metadata, dict) and isinstance(metadata.get("error"), dict):
            message = str(metadata["error"].get("message") or "").strip()
        suffix = f": {message}" if message else ""
        raise ValueError(f"ArcGIS layer URL was rejected{suffix}")
    if not metadata.get("type") or not isinstance(metadata.get("fields"), list):
        raise ValueError("URL is reachable but is not an ArcGIS feature layer")
    geom = str(metadata.get("geometryType") or "").strip()
    if not geom.startswith("esriGeometry"):
        raise ValueError(
            "URL is reachable but has no vector geometry (raster / image-only layers "
            "cannot be ingested — look for a FeatureServer or a MapServer layer with points/lines/polygons)"
        )

async def clear_features(db: AsyncSession, source_id: uuid.UUID) -> None:
    await db.execute(
        text("DELETE FROM catalog_source_features WHERE source_id = :sid"),
        {"sid": str(source_id)},
    )


def _resolve_artifact_path(artifact_path: str | None) -> Path | None:
    if not artifact_path:
        return None
    path = Path(artifact_path)
    if not path.is_absolute():
        path = _API_DIR / path
    return path


def delete_artifact_file(artifact_path: str | None) -> None:
    path = _resolve_artifact_path(artifact_path)
    if path is None:
        return
    try:
        path.unlink(missing_ok=True)
    except OSError:
        pass


async def clear_partial_ingest_data(db: AsyncSession, source: CatalogSource) -> None:
    """Remove features, artifacts, and ingest-only fields so incomplete loads cannot linger.

    Keeps catalog metadata (title, description, AI prep texts, access URLs) so the
    unpublished draft can be retried or deleted by the admin.
    """
    from sqlalchemy.orm.attributes import flag_modified

    _stop_ingest_heartbeat(source.id)
    clear_live_ingest_progress(source.id)
    await clear_features(db, source.id)
    delete_artifact_file(source.artifact_path)
    try:
        from app.services.raster_ingest import delete_raster_artifact

        await delete_raster_artifact(source)
    except Exception:
        pass
    source.artifact_path = None
    source.feature_count = 0
    source.bbox = None

    doc = dict(source.document or {})
    for key in (
        "ingestProgress",
        "storageBytes",
        "artifactBytes",
        "postgisBytes",
        "discoveredFields",
        "upstreamFeatureCount",
        "geometryKind",
        "estimatedBytes",
        "raster",
    ):
        doc.pop(key, None)
    # Drop curated field rows from a half-finished Stage 2 — re-ingest rediscovers.
    doc["fields"] = []
    source.document = doc
    flag_modified(source, "document")


async def reset_ingest_to_empty(db: AsyncSession, source: CatalogSource) -> None:
    """Cancel / clean slate: wipe spatial load; keep unpublished catalog metadata.

    Does **not** clear the in-process cancel flag — that stays until a new ingest
    starts, so a still-running request cannot resurrect progress/status.
    """
    from sqlalchemy.orm.attributes import flag_modified

    from app.services.ingest_progress_live import clear_live_ingest_progress

    await clear_partial_ingest_data(db, source)
    clear_pending_upload_dir(source.id)
    clear_live_ingest_progress(source.id)
    doc = dict(source.document or {})
    doc.pop("lastIngestError", None)
    doc.pop("ingestProgress", None)
    prep = doc.get("ingestPrep")
    if isinstance(prep, dict):
        next_prep = dict(prep)
        if next_prep.get("queueStatus") in {"running", "error", "queued"}:
            next_prep["queueStatus"] = "draft"
        next_prep["stage"] = "idle"
        for key in (
            "pendingUploadPath",
            "pendingUploadName",
            "pendingUploadBytes",
        ):
            next_prep.pop(key, None)
        next_prep["lastError"] = {
            "stage": "ingest",
            "message": (
                "Cancelled — features and partial ingest cleared. "
                "Catalog metadata kept. Re-upload and ingest again for a clean load."
            ),
        }
        doc["ingestPrep"] = next_prep
    source.document = doc
    flag_modified(source, "document")
    source.ingest_status = "empty"
    # Keep cancel token set until the interrupted job exits / a new ingest starts.


def _pending_upload_dir(source_id: uuid.UUID | str) -> Path:
    return _API_DIR / "data" / "catalog_pending" / str(source_id)


def clear_pending_upload_dir(source_id: uuid.UUID | str) -> None:
    directory = _pending_upload_dir(source_id)
    if directory.is_dir():
        shutil.rmtree(directory, ignore_errors=True)


async def delete_catalog_source(db: AsyncSession, source: CatalogSource) -> None:
    """Stop ingest, wipe staged files / features / artifacts, then delete the row."""
    request_ingest_cancel(source.id)
    clear_pending_upload_dir(source.id)
    await clear_features(db, source.id)
    delete_artifact_file(source.artifact_path)
    try:
        from app.services.raster_ingest import delete_raster_artifact

        await delete_raster_artifact(source)
    except Exception:
        pass
    await db.execute(
        text("DELETE FROM source_metadata_suggestions WHERE source_id = :sid"),
        {"sid": str(source.id)},
    )
    await db.execute(
        text("UPDATE catalog_ai_runs SET source_id = NULL WHERE source_id = :sid"),
        {"sid": str(source.id)},
    )
    await db.delete(source)


async def load_features_into_postgis(
    db: AsyncSession,
    source: CatalogSource,
    geojson: dict[str, Any],
    *,
    on_progress: Any | None = None,
    progress_start_percent: int = 55,
    progress_end_percent: int = 98,
) -> tuple[int, list[float] | None]:
    features = _require_features_with_geometry(geojson)
    from app.services.analysis_crs import reject_projected_geojson_coordinates

    reject_projected_geojson_coordinates(features)
    _reject_oversized_layer(len(features))
    # Feature count is the gate for staged files and GeoJSON.
    # catalog_remote_max_bytes applies to ArcGIS downloads, not expanded geometry.
    total = len(features)
    if on_progress:
        await on_progress(
            phase="loading",
            message=(
                f"Writing 0 of {total:,} features to PostGIS "
                "(this phase is often the slowest — normal to linger here)…"
            ),
            fetched=0,
            total=total,
            percent=progress_start_percent,
        )
    await clear_features(db, source.id)
    await db.commit()

    inserted = 0
    batch: list[dict[str, Any]] = []
    batch_size = postgis_insert_batch_size(total)
    payload_bytes = 0

    async def flush_batch() -> None:
        nonlocal payload_bytes
        if not batch:
            return
        await _copy_feature_batch(db, source.id, list(batch))
        batch.clear()
        payload_bytes = 0

    def _load_percent(done: int) -> int:
        span = max(1, progress_end_percent - progress_start_percent)
        pct = progress_start_percent + int(round(span * done / max(1, total)))
        return min(progress_end_percent, pct)

    async def emit_load_progress(done: int, *, message: str | None = None) -> None:
        if not on_progress:
            return
        ensure_ingest_not_cancelled(source.id)
        await on_progress(
            phase="loading",
            message=message
            or (
                f"Writing {done:,} of {total:,} features to PostGIS "
                "(this phase is often the slowest)…"
            ),
            fetched=done,
            total=total,
            percent=_load_percent(done),
        )

    async def flush_batch_with_progress() -> None:
        if not batch:
            return
        n = len(batch)
        start = inserted + 1
        end = inserted + n
        await emit_load_progress(
            inserted,
            message=(
                f"Writing {start:,}–{end:,} of {total:,} features to PostGIS…"
            ),
        )
        await flush_batch()

    for feat in features:
        geom = feat.get("geometry")
        props = sanitize_feature_properties(feat.get("properties"))
        if not isinstance(geom, dict):
            continue
        geom_wkb = feature_geometry_wkb(geom)
        if (
            batch
            and (
                len(batch) >= batch_size
                or payload_bytes + len(geom_wkb) >= POSTGIS_INSERT_MAX_PAYLOAD_BYTES
            )
        ):
            n = len(batch)
            await flush_batch_with_progress()
            inserted += n
            await emit_load_progress(inserted)
        batch.append(
            {
                "id": str(uuid.uuid4()),
                "sid": str(source.id),
                "props": json.dumps(props),
                "geom": geom_wkb,
            }
        )
        payload_bytes += len(geom_wkb)
        if len(batch) >= batch_size:
            n = len(batch)
            await flush_batch_with_progress()
            inserted += n
            await emit_load_progress(inserted)
    remainder = len(batch)
    await flush_batch_with_progress()
    inserted += remainder
    if on_progress and inserted:
        await emit_load_progress(inserted)

    if on_progress:
        ensure_ingest_not_cancelled(source.id)
        await on_progress(
            phase="finalizing",
            message=(
                f"PostGIS write done ({inserted:,} features) — "
                "saving snapshot, measuring size, discovering fields…"
            ),
            fetched=inserted,
            total=total,
            percent=min(99, progress_end_percent + 1),
        )

    ensure_ingest_not_cancelled(source.id)

    bbox_row = await db.execute(
        text(
            """
            SELECT
              ST_XMin(ext), ST_YMin(ext), ST_XMax(ext), ST_YMax(ext)
            FROM (
              SELECT ST_Extent(geom) AS ext
              FROM catalog_source_features
              WHERE source_id = :sid
            ) t
            """
        ),
        {"sid": str(source.id)},
    )
    row = bbox_row.one_or_none()
    bbox: list[float] | None = None
    if row and row[0] is not None:
        bbox = [float(row[0]), float(row[1]), float(row[2]), float(row[3])]

    # PostGIS is SSOT. A snapshot.geojson of a large layer doubles RAM and disk.
    snapshot_feature_cap = 8_000
    if total <= snapshot_feature_cap:
        artifact = save_artifact(
            source.layer_id, {"type": "FeatureCollection", "features": features}
        )
        source.artifact_path = artifact
    else:
        delete_artifact_file(source.artifact_path)
        source.artifact_path = None
    ensure_ingest_not_cancelled(source.id)
    if inserted <= 0:
        raise ValueError(
            "Ingest wrote no features to PostGIS. Geometries may be invalid or missing."
        )
    source.feature_count = inserted
    source.bbox = bbox
    source.ingest_status = "ingested"

    artifact_bytes = artifact_file_bytes(source.artifact_path) or 0
    try:
        postgis_bytes = await measure_feature_storage_bytes(db, source.id)
    except Exception:
        postgis_bytes = 0
    storage_bytes = int(artifact_bytes + postgis_bytes)

    # FIELD SAFETY: never mutate document.fields on ingest — only timestamps
    # + discoveredFields (property key names for display counts; not curated aliases).
    now_iso = datetime.now(timezone.utc).isoformat()
    doc = dict(source.document or {})
    doc.pop("lastIngestError", None)
    # Keep ingestProgress when a caller is driving on_progress (queue / prep);
    # they clear it when the full pipeline finishes. Legacy one-shot ingest
    # still drops the banner here.
    if on_progress is None:
        doc.pop("ingestProgress", None)
    doc["storageBytes"] = storage_bytes
    doc["artifactBytes"] = artifact_bytes
    doc["postgisBytes"] = postgis_bytes
    if inserted:
        doc["upstreamFeatureCount"] = inserted
    ingestion = dict(doc.get("ingestion") or {})
    ingestion["lastRun"] = now_iso
    doc["ingestion"] = ingestion
    live = dict(doc.get("liveData") or {})
    from app.services.live_refresh import is_live_document

    if is_live_document(doc) or live.get("enabled"):
        live["enabled"] = True
        live["lastRefreshedAt"] = now_iso
        doc["liveData"] = live
    keys: set[str] = set()
    for feat in features[:80]:
        if not isinstance(feat, dict):
            continue
        props = feat.get("properties")
        if isinstance(props, dict):
            keys.update(str(k) for k in props.keys() if k)
    if keys:
        # Separate from curated fields[] — display-only until an admin fills aliases.
        doc["discoveredFields"] = sorted(keys)
    kind = geometry_kind_from_features(features)
    if kind:
        doc["geometryKind"] = kind
    source.document = doc

    return inserted, bbox


async def preview_features(
    db: AsyncSession, source_id: uuid.UUID, *, limit: int = 5
) -> list[dict[str, Any]]:
    result = await db.execute(
        text(
            """
            SELECT
              id::text,
              properties,
              ST_AsGeoJSON(geom)::json AS geometry,
              ST_GeometryType(geom) AS geom_type
            FROM catalog_source_features
            WHERE source_id = :sid
            ORDER BY created_at
            LIMIT :lim
            """
        ),
        {"sid": str(source_id), "lim": limit},
    )
    out: list[dict[str, Any]] = []
    for row in result.mappings():
        out.append(
            {
                "id": row["id"],
                "type": "Feature",
                "properties": row["properties"] or {},
                "geometry": row["geometry"],
                "geometryType": row["geom_type"],
            }
        )
    return out


def geometry_kind_from_geojson_type(geom_type: str | None) -> str | None:
    """Map GeoJSON / PostGIS type name → point | line | polygon."""
    if not geom_type:
        return None
    t = geom_type.strip().lower()
    # Strip ST_ prefix from PostGIS
    if t.startswith("st_"):
        t = t[3:]
    if "point" in t:
        return "point"
    if "line" in t:
        return "line"
    if "polygon" in t:
        return "polygon"
    return None


def geometry_kind_from_features(features: list[dict[str, Any]]) -> str | None:
    """Dominant geometry for a FeatureCollection sample."""
    kinds: set[str] = set()
    for feat in features[:500]:
        if not isinstance(feat, dict):
            continue
        geom = feat.get("geometry")
        if not isinstance(geom, dict):
            continue
        kind = geometry_kind_from_geojson_type(str(geom.get("type") or ""))
        if kind:
            kinds.add(kind)
    if not kinds:
        return None
    if len(kinds) == 1:
        return next(iter(kinds))
    return "mixed"


def geometry_kind_from_summary(summary: dict[str, int]) -> str | None:
    kinds: set[str] = set()
    for geom_type, n in summary.items():
        if not n:
            continue
        kind = geometry_kind_from_geojson_type(geom_type)
        if kind:
            kinds.add(kind)
    if not kinds:
        return None
    if len(kinds) == 1:
        return next(iter(kinds))
    return "mixed"


async def geometry_type_summary(
    db: AsyncSession, source_id: uuid.UUID
) -> dict[str, int]:
    result = await db.execute(
        text(
            """
            SELECT ST_GeometryType(geom) AS geom_type, COUNT(*)::int AS n
            FROM catalog_source_features
            WHERE source_id = :sid
            GROUP BY ST_GeometryType(geom)
            ORDER BY n DESC
            """
        ),
        {"sid": str(source_id)},
    )
    return {str(row.geom_type): int(row.n) for row in result}


async def ensure_geometry_kinds(
    db: AsyncSession, items: list[CatalogSource]
) -> None:
    """Cache geometryKind on documents missing it (one grouped query, no N+1)."""
    need = [
        i
        for i in items
        if int(i.feature_count or 0) > 0
        and (not isinstance(i.document, dict) or not i.document.get("geometryKind"))
    ]
    if not need:
        return
    ids = [i.id for i in need]
    result = await db.execute(
        text(
            """
            SELECT source_id AS sid, ST_GeometryType(geom) AS geom_type, COUNT(*)::int AS n
            FROM catalog_source_features
            WHERE source_id IN :ids
            GROUP BY source_id, ST_GeometryType(geom)
            """
        ).bindparams(bindparam("ids", expanding=True)),
        {"ids": ids},
    )
    by_source: dict[str, dict[str, int]] = {}
    for row in result.mappings():
        sid = str(row["sid"])
        by_source.setdefault(sid, {})[str(row["geom_type"])] = int(row["n"])
    dirty = False
    for item in need:
        summary = by_source.get(str(item.id)) or {}
        kind = geometry_kind_from_summary(summary)
        if not kind:
            continue
        doc = dict(item.document or {})
        doc["geometryKind"] = kind
        item.document = doc
        dirty = True
    if dirty:
        await db.commit()


async def preview_rows_flat(
    db: AsyncSession, source_id: uuid.UUID, *, limit: int = 200
) -> tuple[list[str], list[dict[str, Any]], bool]:
    """Spreadsheet-style rows: property keys as columns (+ geometryType)."""
    feats = await preview_features(db, source_id, limit=limit + 1)
    truncated = len(feats) > limit
    feats = feats[:limit]
    keys: list[str] = []
    seen: set[str] = set()
    for f in feats:
        props = f.get("properties") or {}
        if isinstance(props, dict):
            for k in props:
                if k not in seen:
                    seen.add(k)
                    keys.append(str(k))
    rows: list[dict[str, Any]] = []
    for f in feats:
        props = f.get("properties") if isinstance(f.get("properties"), dict) else {}
        row = {k: props.get(k) for k in keys}
        row["__geometryType"] = f.get("geometryType")
        rows.append(row)
    columns = keys + ["__geometryType"]
    return columns, rows, truncated


def ensure_artifact_root() -> None:
    ARTIFACT_ROOT.mkdir(parents=True, exist_ok=True)
    get_settings()
