"""Admin ingest prep: saved Stage 1/2 AI text, pending uploads, sequential queue."""

from __future__ import annotations

import asyncio
import shutil
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm.attributes import flag_modified

from app.catalog_document import (
    is_spatial_source_type,
    normalize_collection_method,
    normalize_document,
    normalize_extent,
)
from app.catalog_ingest import (
    IngestCancelled,
    clear_ingest_cancel,
    clear_ingest_progress,
    clear_partial_ingest_data,
    ensure_ingest_not_cancelled,
    fetch_arcgis_geojson,
    load_features_into_postgis,
    load_spatial_path_into_postgis,
    reset_ingest_to_empty,
    set_ingest_error,
    write_ingest_progress,
    delete_catalog_source,
)
from app.catalog_serialize import (
    apply_document_to_source,
    catalog_coverage_kind,
    catalog_source_is_ready,
    stamp_coverage_kind,
)
from app.models import CatalogAiRun, CatalogAiSuggestion, CatalogSource, User
from app.services.catalog_ai import (
    bounded_snapshot,
    content_hash,
    extract_field_metadata,
    extract_metadata,
    html_to_text,
    humanize_field_name,
)
from app.services.catalog_payload import apply_payload_hash, hash_file_bytes, layer_payload_digest
from app.services.safe_http import safe_get

_APP_DIR = Path(__file__).resolve().parent.parent
PENDING_ROOT = _APP_DIR / "data" / "catalog_pending"

_queue_stop = False
_queue_running = False


def request_queue_stop() -> None:
    global _queue_stop
    _queue_stop = True


def clear_queue_stop() -> None:
    global _queue_stop
    _queue_stop = False


def is_queue_running() -> bool:
    return _queue_running


_pipeline_jobs: set[str] = set()


def is_pipeline_job_running(source_id: uuid.UUID | str) -> bool:
    return str(source_id) in _pipeline_jobs


def is_any_pipeline_running() -> bool:
    return bool(_pipeline_jobs)


def _ingest_progress_is_stale(item: CatalogSource) -> bool:
    """True when live overlay or stored progress is older than the stall window.

    Missing live overlay used to skip the stall check, so a blocked PostGIS
    write could freeze the queue forever.
    """
    from app.services.ingest_progress_live import (
        get_live_ingest_progress,
        is_live_progress_stale,
    )

    live = get_live_ingest_progress(item.id)
    doc = (item.document or {}).get("ingestProgress")
    stored = doc if isinstance(doc, dict) else None
    progress = live or stored
    if progress:
        return is_live_progress_stale(progress)
    # Queued rows can sit for hours before they start. Do not treat the
    # catalog row's updated_at as ingest work — that false-timed-out WUI
    # after an API reload.
    return False


async def discard_failed_empty_source(db: AsyncSession, source: CatalogSource) -> bool:
    """Drop a failed ingest with no features so it does not remain as an empty card.

    A raster that never stored a grid is the same kind of leftover as a vector
    that wrote no features. A finished raster stays, because it is ingested.
    """
    if int(source.feature_count or 0) > 0:
        return False
    if (source.ingest_status or "") == "ingested":
        return False
    if is_pipeline_job_running(source.id):
        return False
    if (source.api_service_url or "").strip() and (source.ingest_status or "") != "error":
        return False
    from app.models import ProjectLayer

    referenced = await db.scalar(
        select(ProjectLayer.id).where(ProjectLayer.catalog_source_id == source.id).limit(1)
    )
    # A project layer points at this row. Deleting it nulls that link and the
    # map block no longer matches a catalog source.
    if referenced is not None:
        return False
    await delete_catalog_source(db, source)
    return True


def mark_ingest_timed_out(item: CatalogSource) -> None:
    """Flip a frozen ingest to Error so the queue and UI are not stuck spinning."""
    from app.services.ingest_progress_live import (
        INGEST_TIMED_OUT_CODE,
        INGEST_TIMED_OUT_MESSAGE,
    )

    set_ingest_error(
        item,
        INGEST_TIMED_OUT_MESSAGE,
        code=INGEST_TIMED_OUT_CODE,
    )
    set_ingest_prep(
        item,
        {
            "queueStatus": "error",
            "lastError": {
                "stage": "ingest",
                "message": INGEST_TIMED_OUT_MESSAGE,
            },
        },
    )


def ingest_watchdog_should_query() -> bool:
    """True only while this process is ingesting. An empty queue stays quiet."""
    return bool(_pipeline_jobs)


async def _watchdog_pause() -> None:
    await asyncio.sleep(30)


async def ingest_stall_watchdog() -> None:
    """Cancel a stalled ingest so a queued source in this process can start.

    Sleeps without opening a session when nothing is ingesting here. Rows left
    behind by a dead process are picked up once at boot.
    """
    import logging

    log = logging.getLogger("uvicorn.error")
    while True:
        try:
            await _watchdog_pause()
            if not ingest_watchdog_should_query():
                continue
            await _stall_watchdog_tick()
        except asyncio.CancelledError:
            raise
        except Exception:
            log.exception("Ingest stall watchdog failed")


async def _stall_watchdog_tick() -> None:
    from app.catalog_ingest import request_ingest_cancel
    from app.db import SessionLocal

    owners: list[uuid.UUID] = []
    async with SessionLocal() as db:
        ingesting = list(
            (
                await db.execute(
                    select(CatalogSource).where(
                        CatalogSource.ingest_status == "ingesting"
                    )
                )
            ).scalars().all()
        )
        for item in ingesting:
            if not _ingest_progress_is_stale(item):
                continue
            if is_pipeline_job_running(item.id):
                from app.services.ingest_progress_live import mark_live_ingest_timed_out

                request_ingest_cancel(item.id)
                mark_live_ingest_timed_out(item.id)
                if item.created_by:
                    owners.append(item.created_by)
                continue
            mark_ingest_timed_out(item)
            await discard_failed_empty_source(db, item)
            await db.commit()
            if item.created_by:
                owners.append(item.created_by)
        if not ingesting:
            queued = await list_queued_sources(db)
            for nxt in queued:
                if nxt.created_by:
                    owners.append(nxt.created_by)
                    break
    for owner in dict.fromkeys(owners):
        await maybe_start_next_queued(owner)


async def start_ingest_pipeline_background(
    source_id: uuid.UUID,
    user_id: uuid.UUID,
    *,
    from_queue: bool = False,
) -> bool:
    """Run the ingest pipeline off the HTTP request so proxies cannot time out.

    Returns False if a job for this source is already running.
    """
    import logging

    from app.db import SessionLocal
    from app.models import User

    key = str(source_id)
    if key in _pipeline_jobs:
        return False
    _pipeline_jobs.add(key)
    log = logging.getLogger("uvicorn.error")

    async def _runner() -> None:
        try:
            async with SessionLocal() as db:
                source = await db.get(CatalogSource, source_id)
                user = await db.get(User, user_id)
                if source is None or user is None:
                    return
                try:
                    await run_ingest_pipeline(
                        db, source, user, from_queue=from_queue
                    )
                except IngestCancelled:
                    log.info("Ingest pipeline cancelled for %s", key)
                except asyncio.CancelledError:
                    log.warning(
                        "Ingest pipeline cancelled by process reload for %s", key
                    )
                    source = await db.get(CatalogSource, source_id)
                    if source is not None and source.ingest_status == "ingesting":
                        set_ingest_error(
                            source,
                            "Ingest stopped because the API process restarted. Open the source and ingest again.",
                            code="PROCESS_RESTART",
                        )
                        await db.commit()
                    raise
                except Exception as exc:
                    log.exception("Ingest pipeline failed for %s: %s", key, exc)
        finally:
            _pipeline_jobs.discard(key)
            # Stop-all skips the next waiter once. A failed/cancelled job still
            # hands off unless that stop flag is set.
            if _queue_stop:
                clear_queue_stop()
            elif not _pipeline_jobs:
                asyncio.create_task(maybe_start_next_queued(user_id))

    asyncio.create_task(_runner())
    return True


async def maybe_start_next_queued(user_id: uuid.UUID) -> None:
    """Start the next queued source when no ingest pipeline is running."""
    if _queue_running or _queue_stop:
        return
    from app.catalog_ingest import request_ingest_cancel
    from app.db import SessionLocal

    async with SessionLocal() as db:
        ingesting = list(
            (
                await db.execute(
                    select(CatalogSource).where(
                        CatalogSource.ingest_status == "ingesting"
                    )
                )
            ).scalars().all()
        )
        for item in ingesting:
            if is_pipeline_job_running(item.id):
                if _ingest_progress_is_stale(item):
                    from app.services.ingest_progress_live import mark_live_ingest_timed_out

                    request_ingest_cancel(item.id)
                    mark_live_ingest_timed_out(item.id)
                continue
            # Another job can be ingesting without this set for a moment, or
            # via the queue. Only a stale row is a leftover. A fresh one stays.
            if not _ingest_progress_is_stale(item):
                continue
            mark_ingest_timed_out(item)
            await discard_failed_empty_source(db, item)
            await db.commit()

        if _pipeline_jobs:
            return

        queued = await list_queued_sources(db)
        nxt: CatalogSource | None = None
        for item in queued:
            if item.ingest_status == "ingesting" or is_pipeline_job_running(item.id):
                continue
            nxt = item
            break
        if nxt is None or _pipeline_jobs or _queue_running or _queue_stop:
            return
        clear_ingest_cancel(nxt.id)
        nxt.ingest_status = "ingesting"
        set_ingest_prep(
            nxt,
            {
                "queueStatus": "running",
                "stage": "idle",
                "lastError": None,
            },
        )
        await db.commit()
        await start_ingest_pipeline_background(nxt.id, user_id, from_queue=True)


async def resume_interrupted_pipelines() -> None:
    """After API boot, keep ingesting/queued rows going if the work is still here.

    The browser is only a watcher. The job lives in this process. A reload of
    the page does not stop it. A reload of this process does — pick those rows
    back up when a staged file or API URL is still available.
    """
    import logging

    from app.db import SessionLocal

    log = logging.getLogger("uvicorn.error")
    try:
        async with SessionLocal() as db:
            result = await db.execute(
                select(CatalogSource).where(
                    CatalogSource.ingest_status.in_(("ingesting", "queued"))
                )
            )
            items = list(result.scalars().all())
            failed_empty = list(
                (
                    await db.execute(
                        select(CatalogSource).where(
                            CatalogSource.ingest_status == "error",
                            CatalogSource.feature_count == 0,
                        )
                    )
                ).scalars().all()
            )
            removed = 0
            for dead in failed_empty:
                if await discard_failed_empty_source(db, dead):
                    removed += 1
            stuck = list(
                (
                    await db.execute(
                        select(CatalogSource).where(
                            CatalogSource.status == "draft",
                            CatalogSource.ingest_status == "empty",
                            CatalogSource.feature_count == 0,
                        )
                    )
                ).scalars().all()
            )
            for item in stuck:
                if (item.api_service_url or "").strip():
                    continue
                if pipeline_can_resume(item):
                    continue
                if catalog_coverage_kind(item) != "raster":
                    continue
                if catalog_source_is_ready(item):
                    continue
                if await discard_failed_empty_source(db, item):
                    removed += 1
            if removed:
                await db.commit()
                log.info("Removed %s failed empty catalog cards", removed)
            ingesting = [item for item in items if item.ingest_status == "ingesting"]
            started = is_any_pipeline_running()
            extras: list[uuid.UUID] = []
            for item in ingesting:
                if is_pipeline_job_running(item.id):
                    started = True
                    continue
                owner = item.created_by
                if _ingest_progress_is_stale(item):
                    mark_ingest_timed_out(item)
                    await discard_failed_empty_source(db, item)
                    await db.commit()
                    log.warning("Timed out stale ingest %s after API restart", item.id)
                    continue
                if owner and pipeline_can_resume(item):
                    if not started:
                        await start_ingest_pipeline_background(
                            item.id, owner, from_queue=True
                        )
                        started = True
                        log.info("Resumed ingest pipeline for %s", item.id)
                    else:
                        extras.append(item.id)
                else:
                    set_ingest_error(
                        item,
                        "Ingest stopped because the API process restarted. Open the source and ingest again.",
                        code="PROCESS_RESTART",
                    )
                    await discard_failed_empty_source(db, item)
                    await db.commit()
                    log.warning("Could not resume ingest for %s", item.id)
            if extras:
                for sid in extras:
                    row = await db.get(CatalogSource, sid)
                    if row is not None:
                        row.ingest_status = "queued"
                await enqueue_sources(db, extras)
            if not started:
                queued = await list_queued_sources(db)
                repaired = False
                for item in queued:
                    if item.ingest_status == "empty":
                        item.ingest_status = "queued"
                        repaired = True
                if repaired:
                    await db.commit()
                for nxt in queued:
                    if nxt.created_by:
                        await maybe_start_next_queued(nxt.created_by)
                        break
    except Exception:
        log.exception("Could not resume interrupted ingest pipelines")


def get_ingest_prep(doc: dict[str, Any] | None) -> dict[str, Any]:
    raw = (doc or {}).get("ingestPrep")
    if not isinstance(raw, dict):
        return {}
    return dict(raw)


def set_ingest_prep(source: CatalogSource, prep: dict[str, Any]) -> None:
    doc = dict(source.document or {})
    existing = get_ingest_prep(doc)
    merged = {**existing, **prep}
    # Drop empty optional strings / cleared CSV mapping
    for key in (
        "metadataNotes",
        "fieldDictionary",
        "pendingUploadPath",
        "pendingUploadName",
        "csvLatField",
        "csvLonField",
        "csvSuggestedLatField",
        "csvSuggestedLonField",
    ):
        if key in merged and not str(merged.get(key) or "").strip():
            merged.pop(key, None)
    for key in ("csvColumns", "csvRowCount", "pendingUploadBytes"):
        if key in merged and merged.get(key) is None:
            merged.pop(key, None)
    if merged.get("lastError") is None:
        merged.pop("lastError", None)
    doc["ingestPrep"] = merged
    source.document = doc
    flag_modified(source, "document")


def pending_dir_for(source_id: uuid.UUID) -> Path:
    path = PENDING_ROOT / str(source_id)
    path.mkdir(parents=True, exist_ok=True)
    return path


_PENDING_UPLOAD_SUFFIXES = (
    ".zip",
    ".gpkg",
    ".geojson",
    ".json",
    ".csv",
    ".tif",
    ".tiff",
    ".geotiff",
    ".img",
)


def _pending_filename_allowed(name: str) -> bool:
    lower = (name or "").lower()
    return any(lower.endswith(suffix) for suffix in _PENDING_UPLOAD_SUFFIXES)


def _stamp_pending_if_raster(source: CatalogSource, path: Path, filename: str) -> None:
    from app.services.raster_detect import pending_looks_like_raster

    try:
        if pending_looks_like_raster(path, filename):
            stamp_coverage_kind(source, "raster")
    except Exception:
        return


def spatial_upload_limit_message(cap: int) -> str:
    mb = max(1, int(cap) // (1024 * 1024))
    if mb >= 1024 and mb % 1024 == 0:
        return f"Spatial upload exceeds the {mb // 1024} GB limit"
    return f"Spatial upload exceeds the {mb} MB limit"


def resolve_spatial_upload_cap(max_bytes: int | None = None) -> int:
    """User and ArcGIS cap unless the caller passes the admin upload ceiling."""
    if max_bytes is not None:
        return int(max_bytes)
    from app.config import get_settings

    return int(get_settings().catalog_remote_max_bytes)


async def copy_upload_to_path(
    upload: Any, dest: Path, *, max_bytes: int
) -> tuple[int, str]:
    """Write an upload to disk in 8 MB chunks. Returns (bytes, sha256 hex)."""
    import hashlib

    written = 0
    hasher = hashlib.sha256()
    try:
        with dest.open("wb") as out:
            while True:
                chunk = await upload.read(8 * 1024 * 1024)
                if not chunk:
                    break
                written += len(chunk)
                if written > max_bytes:
                    raise ValueError(spatial_upload_limit_message(max_bytes))
                hasher.update(chunk)
                out.write(chunk)
    except Exception:
        dest.unlink(missing_ok=True)
        raise
    if written <= 0:
        dest.unlink(missing_ok=True)
        raise ValueError("Upload file is empty")
    return written, hasher.hexdigest()


def store_pending_upload(
    source: CatalogSource,
    *,
    filename: str,
    data: bytes,
    max_bytes: int | None = None,
) -> dict[str, Any]:
    if not data:
        raise ValueError("Upload file is empty")
    cap = resolve_spatial_upload_cap(max_bytes)
    if len(data) > cap:
        raise ValueError(spatial_upload_limit_message(cap))
    safe_name = Path(filename or "upload.bin").name
    lower = safe_name.lower()
    if not _pending_filename_allowed(safe_name):
        raise ValueError(
            "Pending upload must be .zip, .gpkg, GeoJSON, GeoTIFF, or CSV"
        )
    directory = pending_dir_for(source.id)
    # Clear prior staged files for this source
    for child in directory.iterdir():
        if child.is_file():
            child.unlink(missing_ok=True)
    dest = directory / safe_name
    dest.write_bytes(data)
    source.payload_hash = hash_file_bytes(data)
    rel = f"catalog_pending/{source.id}/{safe_name}"
    prep_patch: dict[str, Any] = {
        "pendingUploadPath": rel,
        "pendingUploadName": safe_name,
        "pendingUploadBytes": len(data),
    }
    if lower.endswith(".csv"):
        from app.services.catalog_csv_points import peek_csv_points

        peek = peek_csv_points(data)
        columns = list(peek.get("columns") or [])
        existing = get_ingest_prep(source.document)
        lat = str(existing.get("csvLatField") or "").strip()
        lon = str(existing.get("csvLonField") or "").strip()
        if lat not in columns:
            lat = str(peek.get("suggestedLatField") or "")
        if lon not in columns:
            lon = str(peek.get("suggestedLonField") or "")
        prep_patch.update(
            {
                "csvColumns": columns,
                "csvLatField": lat or None,
                "csvLonField": lon or None,
                "csvSuggestedLatField": peek.get("suggestedLatField"),
                "csvSuggestedLonField": peek.get("suggestedLonField"),
                "csvRowCount": peek.get("rowCount"),
            }
        )
    else:
        # Clear CSV mapping when staging a non-CSV spatial file.
        prep_patch.update(
            {
                "csvColumns": None,
                "csvLatField": None,
                "csvLonField": None,
                "csvSuggestedLatField": None,
                "csvSuggestedLonField": None,
                "csvRowCount": None,
            }
        )
    set_ingest_prep(source, prep_patch)
    _stamp_pending_if_raster(source, dest, safe_name)
    return get_ingest_prep(source.document)


async def store_pending_upload_stream(
    source: CatalogSource,
    *,
    filename: str,
    upload: Any,
    db: AsyncSession,
    max_bytes: int | None = None,
    gdb_layer: str | None = None,
) -> dict[str, Any]:
    """Stage an UploadFile to disk in 8 MB chunks so large files do not sit in RAM.

    ``max_bytes`` defaults to the user/ArcGIS cap. Admin Catalog passes its own ceiling.
    """
    cap = resolve_spatial_upload_cap(max_bytes)
    safe_name = Path(filename or "upload.bin").name
    lower = safe_name.lower()
    if not _pending_filename_allowed(safe_name):
        raise ValueError(
            "Pending upload must be .zip, .gpkg, GeoJSON, GeoTIFF, or CSV"
        )
    directory = pending_dir_for(source.id)
    for child in list(directory.iterdir()):
        if child.is_dir():
            shutil.rmtree(child, ignore_errors=True)
        else:
            child.unlink(missing_ok=True)
    dest = directory / safe_name
    written, digest = await copy_upload_to_path(upload, dest, max_bytes=cap)
    layer_name = (gdb_layer or "").strip() or None
    stored_digest = layer_payload_digest(digest, layer_name) if layer_name else digest
    try:
        await apply_payload_hash(db, source, stored_digest, kind="file")
    except Exception:
        dest.unlink(missing_ok=True)
        raise
    if lower.endswith(".csv"):
        return store_pending_upload(
            source,
            filename=safe_name,
            data=dest.read_bytes(),
            max_bytes=cap,
        )
    rel = f"catalog_pending/{source.id}/{safe_name}"
    set_ingest_prep(
        source,
        {
            "pendingUploadPath": rel,
            "pendingUploadName": safe_name,
            "pendingUploadBytes": written,
            "csvColumns": None,
            "csvLatField": None,
            "csvLonField": None,
            "csvSuggestedLatField": None,
            "csvSuggestedLonField": None,
            "csvRowCount": None,
            "gdbLayer": layer_name,
        },
    )
    _stamp_pending_if_raster(source, dest, safe_name)
    return get_ingest_prep(source.document)


def pipeline_can_resume(source: CatalogSource) -> bool:
    """True when this source still has a file on disk or an ArcGIS URL to fetch."""
    if (source.api_service_url or "").strip():
        return True
    return resolve_pending_path(get_ingest_prep(source.document)) is not None


def staged_file_in_pending_dir(source_id: uuid.UUID | str) -> Path | None:
    """Largest staged spatial file for this source, when the document lost the path."""
    directory = PENDING_ROOT / str(source_id)
    if not directory.is_dir():
        return None
    files = [
        child
        for child in directory.iterdir()
        if child.is_file() and _pending_filename_allowed(child.name)
    ]
    if not files:
        return None
    return max(files, key=lambda item: item.stat().st_size)


def resolve_pending_path(prep: dict[str, Any]) -> Path | None:
    rel = str(prep.get("pendingUploadPath") or "").strip()
    if not rel:
        return None
    # Only allow under PENDING_ROOT
    name = Path(rel).name
    # path shape: catalog_pending/{uuid}/file
    parts = Path(rel).parts
    if len(parts) < 3 or parts[0] != "catalog_pending":
        return None
    candidate = PENDING_ROOT / parts[1] / name
    if candidate.is_file():
        return candidate
    return None


def clear_pending_upload(source: CatalogSource) -> None:
    directory = PENDING_ROOT / str(source.id)
    if directory.is_dir():
        shutil.rmtree(directory, ignore_errors=True)
    prep = get_ingest_prep(source.document)
    prep.pop("pendingUploadPath", None)
    prep.pop("pendingUploadName", None)
    prep.pop("pendingUploadBytes", None)
    set_ingest_prep(source, prep)


def _unwrap_ai_text(value: Any) -> str:
    if isinstance(value, list):
        for entry in value:
            text = _unwrap_ai_text(entry)
            if text:
                return text
        return ""
    if value is None:
        return ""
    if not isinstance(value, str):
        text = str(value).strip()
    else:
        text = value.strip()
    if not text or text.lower() in {"null", "none"}:
        return ""
    return text


def apply_metadata_suggestions_to_doc(
    doc: dict[str, Any], suggestions: list[dict[str, Any]]
) -> dict[str, Any]:
    next_doc = dict(doc)
    has_api = bool(str(next_doc.get("apiServiceUrl") or "").strip())
    for suggestion in suggestions:
        field = str(suggestion.get("field") or "")
        value = suggestion.get("value")
        if field == "groups":
            if isinstance(value, list):
                next_doc["groups"] = [
                    g for g in (_unwrap_ai_text(x) for x in value) if g
                ]
            else:
                text = _unwrap_ai_text(value)
                if text:
                    next_doc["groups"] = [text]
            continue
        text = _unwrap_ai_text(value)
        if not text:
            continue
        if field == "collectionMethod":
            next_doc["collectionMethod"] = normalize_collection_method(
                text, has_api_url=has_api
            )
        elif field == "extent":
            next_doc["extent"] = normalize_extent(text) or text
        elif field in {
            "displayTitle",
            "originalTitle",
            "description",
            "sourceType",
            "dimension",
            "publisher",
            "dataLastUpdated",
            "documentation",
        }:
            next_doc[field] = text
    if not str(next_doc.get("dateDownloaded") or "").strip():
        next_doc["dateDownloaded"] = datetime.now(timezone.utc).date().isoformat()
    return next_doc


def apply_field_suggestions_to_doc(
    doc: dict[str, Any], suggestions: list[dict[str, Any]]
) -> dict[str, Any]:
    next_doc = dict(doc)
    fields_raw = next_doc.get("fields") if isinstance(next_doc.get("fields"), list) else []
    by_name: dict[str, dict[str, Any]] = {}
    for row in fields_raw:
        if isinstance(row, dict) and row.get("name"):
            by_name[str(row["name"])] = {
                "name": str(row["name"]),
                "alias": str(row.get("alias") or ""),
                "type": str(row.get("type") or "string"),
                "description": str(row.get("description") or ""),
            }

    discovered = next_doc.get("discoveredFields")
    if isinstance(discovered, list):
        for name in discovered:
            key = str(name).strip()
            if key and key not in by_name:
                by_name[key] = {
                    "name": key,
                    "alias": "",
                    "type": "string",
                    "description": "",
                }

    lower_map = {name.lower(): name for name in by_name}

    for suggestion in suggestions:
        field = str(suggestion.get("field") or "").strip()
        value = suggestion.get("value")
        if field.startswith("fields."):
            field = field[len("fields.") :]
        if field not in by_name and isinstance(value, dict) and value.get("name"):
            field = str(value.get("name")).strip()
        if field not in by_name:
            field = lower_map.get(field.lower(), "")
        if not field or field not in by_name:
            continue
        row = dict(by_name[field])
        if isinstance(value, dict):
            alias = _unwrap_ai_text(value.get("alias"))
            desc = _unwrap_ai_text(value.get("description"))
            if alias:
                row["alias"] = alias
            if desc:
                row["description"] = desc
        else:
            text = _unwrap_ai_text(value)
            if text and not row["alias"]:
                row["alias"] = text
        by_name[field] = row

    # Never leave curated rows with blank aliases after Stage 2.
    for name, row in list(by_name.items()):
        if not str(row.get("alias") or "").strip():
            row = dict(row)
            row["alias"] = humanize_field_name(name)
            by_name[name] = row

    next_doc["fields"] = list(by_name.values())
    return next_doc


async def _save_ai_run(
    db: AsyncSession,
    *,
    user: User,
    source_id: uuid.UUID,
    stage: str,
    snapshot: str,
    result: Any,
) -> None:
    run = CatalogAiRun(
        id=uuid.uuid4(),
        actor_id=user.id,
        source_id=source_id,
        stage=stage,
        status="ready",
        provider="openai",
        model=result.model,
        prompt_version=result.prompt_version,
        content_hash=content_hash(snapshot),
        raw_snapshot=bounded_snapshot(snapshot),
        input_meta={"pipeline": "ingest_prep"},
        response_meta=result.response_meta,
    )
    db.add(run)
    await db.flush()
    for suggestion in result.suggestions:
        db.add(
            CatalogAiSuggestion(
                id=uuid.uuid4(),
                run_id=run.id,
                field_path=str(suggestion.get("field") or "")[:240],
                suggested_value=suggestion.get("value"),
                confidence=max(0.0, min(1.0, float(suggestion.get("confidence") or 0))),
                evidence=suggestion.get("evidence") or [],
                status="accepted",
            )
        )


async def _stage_metadata(
    db: AsyncSession, source: CatalogSource, user: User, notes: str
) -> None:
    await write_ingest_progress(
        source.id,
        phase="metadata",
        message="Stage 1 — extracting catalog metadata with AI…",
        percent=5,
    )
    access_page = str((source.document or {}).get("webPage") or "").strip()
    access_page_text = ""
    if access_page:
        try:
            response = await safe_get(
                access_page,
                max_bytes=1_000_000,
                timeout_seconds=20,
                accept="text/html, text/plain",
            )
            if response.status_code < 400:
                access_page_text = html_to_text(response.text)[:20_000]
        except Exception:
            access_page_text = ""
    api_url = (source.api_service_url or "").strip() or None
    result = await extract_metadata(
        user_text=notes,
        access_page_text=access_page_text,
        api_service_url=api_url,
        access_mode="api" if api_url else "manual",
    )
    snapshot = f"USER TEXT\n{notes}\n\nACCESS PAGE\n{access_page_text}"
    await _save_ai_run(
        db,
        user=user,
        source_id=source.id,
        stage="metadata",
        snapshot=snapshot,
        result=result,
    )
    doc = apply_metadata_suggestions_to_doc(
        dict(source.document or {}), result.suggestions
    )
    doc["ingestPrep"] = get_ingest_prep(source.document)
    apply_document_to_source(source, normalize_document(doc))
    await db.flush()


def _grid_title(base: str, member: str) -> str:
    pretty = Path(member).stem.replace("_", " ").strip() or "Grid"
    title = f"{base.strip()} — {pretty}"
    return title[:300]


async def _prepare_raster_inputs(
    source: CatalogSource,
    pending: Path,
    *,
    on_progress: Any,
) -> tuple[Path, list[tuple[str, int]]]:
    """A zip of several GeoTIFFs becomes one openable grid now and the rest queued."""
    from app.services.raster_ingest import (
        extract_geotiff_member,
        standalone_geotiff_members,
    )

    members = standalone_geotiff_members(pending)
    if len(members) < 2:
        return pending, []
    primary_name, _size = members[0]
    await on_progress(
        phase="converting",
        message=f"Unpacking 1 of {len(members)} grids…",
        percent=18,
    )
    raster_path = extract_geotiff_member(
        pending, primary_name, pending_dir_for(source.id)
    )
    return raster_path, members[1:]


async def _queue_extra_geotiffs(
    db: AsyncSession,
    source: CatalogSource,
    archive: Path,
    members: list[tuple[str, int]],
) -> None:
    """Queue the other GeoTIFFs from a multi-grid zip. Nested zips stay closed."""
    import copy

    from fastapi import HTTPException

    from app.services.raster_ingest import extract_geotiff_member
    from app.services.unique_names import assert_catalog_title_available

    created: list[uuid.UUID] = []
    total = len(members) + 1
    for index, (member, _size) in enumerate(members, start=2):
        ensure_ingest_not_cancelled(source.id)
        await write_ingest_progress(
            source.id,
            phase="converting",
            message=f"Unpacking {index} of {total} grids…",
            percent=18,
        )
        title = _grid_title(source.display_title or "Raster", member)
        try:
            await assert_catalog_title_available(
                db,
                title=title,
                visibility=source.visibility,
                owner_id=source.created_by,
                group_id=source.group_id,
            )
        except HTTPException:
            title = f"{title[:288]} {uuid.uuid4().hex[:4]}"
            await assert_catalog_title_available(
                db,
                title=title,
                visibility=source.visibility,
                owner_id=source.created_by,
                group_id=source.group_id,
            )
        new_id = uuid.uuid4()
        tif = extract_geotiff_member(archive, member, pending_dir_for(new_id))
        doc = copy.deepcopy(dict(source.document or {}))
        doc["displayTitle"] = title
        doc["originalTitle"] = title
        doc["layerId"] = f"LAY-{uuid.uuid4().hex[:10].upper()}"
        doc["coverageKind"] = "raster"
        doc.pop("raster", None)
        doc.pop("ingestProgress", None)
        doc.pop("lastIngestError", None)
        item = CatalogSource(
            id=new_id,
            visibility=source.visibility,
            status="draft",
            ingest_status="queued",
            feature_count=0,
            created_by=source.created_by,
            group_id=source.group_id,
            folder_id=source.folder_id,
            source_type=source.source_type or "spatial",
        )
        apply_document_to_source(item, doc)
        set_ingest_prep(
            item,
            {
                "queueStatus": "queued",
                "stage": "idle",
                "pendingUploadPath": f"catalog_pending/{new_id}/{tif.name}",
                "pendingUploadName": tif.name,
                "pendingUploadBytes": tif.stat().st_size,
                "lastError": None,
            },
        )
        db.add(item)
        created.append(new_id)
    if created:
        await db.commit()
        await enqueue_sources(db, created)


def _filename_title(name: str) -> str:
    stem = Path(name or "").name
    lower = stem.lower()
    for suffix in (".gdb.zip", ".geojson", ".gpkg", ".zip", ".json", ".csv"):
        if lower.endswith(suffix):
            stem = stem[: -len(suffix)]
            break
    return stem.replace("_", " ").replace("-", " ").strip()


def _retitle_split_source(source: CatalogSource, title: str) -> None:
    source.display_title = title[:300]
    doc = dict(source.document or {})
    doc["displayTitle"] = title
    doc["originalTitle"] = title
    source.document = doc
    flag_modified(source, "document")


async def split_unnamed_container_layers(
    db: AsyncSession,
    source: CatalogSource,
    path: Path,
) -> str | None:
    """When a file holds several spatial layers, queue each extra one.

    Returns the layer this source should read. A source that already names
    its layer is left alone.
    """
    import copy
    import shutil

    from fastapi import HTTPException

    from app.catalog_ingest import list_container_spatial_layers
    from app.catalog_serialize import apply_document_to_source
    from app.services.catalog_payload import DuplicatePayloadError
    from app.services.unique_names import assert_catalog_title_available

    prep = get_ingest_prep(source.document)
    named = str(prep.get("gdbLayer") or "").strip()
    if named:
        return named
    layers = await asyncio.to_thread(list_container_spatial_layers, path, path.name)
    if len(layers) <= 1:
        return str(layers[0]["name"]) if layers else None

    file_digest = str(source.payload_hash or "").strip().lower()
    if len(file_digest) != 64:
        file_digest = hash_file_bytes(path.read_bytes())
    chosen = str(layers[0]["name"])
    total = len(layers)
    await apply_payload_hash(
        db, source, layer_payload_digest(file_digest, chosen), kind="file"
    )
    set_ingest_prep(source, {"gdbLayer": chosen, "splitLayerCount": total})
    current_title = (source.display_title or "").strip()
    if not current_title or current_title == _filename_title(path.name):
        _retitle_split_source(source, chosen)
    await write_ingest_progress(
        source.id,
        phase="converting",
        message=f"This file was split into {total} layers. Ingesting {chosen}…",
        percent=16,
    )

    created: list[uuid.UUID] = []
    for index, layer in enumerate(layers[1:], start=2):
        ensure_ingest_not_cancelled(source.id)
        layer_name = str(layer["name"])
        await write_ingest_progress(
            source.id,
            phase="converting",
            message=f"Queuing {index} of {total} layers…",
            percent=16,
        )
        title = layer_name[:300]
        try:
            await assert_catalog_title_available(
                db,
                title=title,
                visibility=source.visibility,
                owner_id=source.created_by,
                group_id=source.group_id,
            )
        except HTTPException:
            title = f"{title[:288]} {uuid.uuid4().hex[:4]}"
            await assert_catalog_title_available(
                db,
                title=title,
                visibility=source.visibility,
                owner_id=source.created_by,
                group_id=source.group_id,
            )
        new_id = uuid.uuid4()
        directory = pending_dir_for(new_id)
        dest = directory / path.name
        await asyncio.to_thread(shutil.copy2, path, dest)
        doc = copy.deepcopy(dict(source.document or {}))
        doc["displayTitle"] = title
        doc["originalTitle"] = title
        doc["layerId"] = f"LAY-{uuid.uuid4().hex[:10].upper()}"
        doc.pop("ingestProgress", None)
        doc.pop("lastIngestError", None)
        item = CatalogSource(
            id=new_id,
            visibility=source.visibility,
            status="draft",
            ingest_status="queued",
            feature_count=0,
            created_by=source.created_by,
            group_id=source.group_id,
            folder_id=source.folder_id,
            source_type=source.source_type or "spatial",
        )
        apply_document_to_source(item, doc)
        digest = layer_payload_digest(file_digest, layer_name)
        try:
            await apply_payload_hash(db, item, digest, kind="file")
        except DuplicatePayloadError:
            shutil.rmtree(directory, ignore_errors=True)
            continue
        set_ingest_prep(
            item,
            {
                "queueStatus": "queued",
                "stage": "idle",
                "pendingUploadPath": f"catalog_pending/{new_id}/{dest.name}",
                "pendingUploadName": dest.name,
                "pendingUploadBytes": dest.stat().st_size,
                "gdbLayer": layer_name,
                "lastError": None,
            },
        )
        db.add(item)
        created.append(new_id)
    if created:
        await db.commit()
        await enqueue_sources(db, created)
        await db.refresh(source)
    return chosen


async def _stage_ingest(db: AsyncSession, source: CatalogSource) -> None:
    ensure_ingest_not_cancelled(source.id)
    source.ingest_status = "ingesting"
    await db.flush()

    async def _progress(**kwargs: object) -> None:
        await write_ingest_progress(source.id, **kwargs)  # type: ignore[arg-type]

    prep = get_ingest_prep(source.document)
    pending = resolve_pending_path(prep)
    if pending is None:
        pending = staged_file_in_pending_dir(source.id)
        if pending is not None:
            set_ingest_prep(
                source,
                {
                    "pendingUploadPath": f"catalog_pending/{source.id}/{pending.name}",
                    "pendingUploadName": pending.name,
                    "pendingUploadBytes": pending.stat().st_size,
                },
            )
    api_url = (source.api_service_url or "").strip()

    if api_url:
        from app.catalog_ingest import store_live_image_catalog
        from app.services.spatial_link import resolve_linked_service

        found = await resolve_linked_service(api_url)
        if found.kind == "vector_layer" and found.normalized_url:
            api_url = found.normalized_url
        if found.kind == "image_service" and found.normalized_url:
            await write_ingest_progress(
                source.id,
                phase="ingest",
                message="Reading the image service…",
                percent=30,
            )
            await store_live_image_catalog(db, source, found.normalized_url)
            await write_ingest_progress(
                source.id,
                phase="finalizing",
                message="Image service is ready",
                percent=100,
            )
            return
        await write_ingest_progress(
            source.id,
            phase="ingest",
            message="Fetching ArcGIS features…",
            percent=20,
        )
        geojson = await fetch_arcgis_geojson(
            api_url, on_progress=_progress, source_id=source.id
        )
        await load_features_into_postgis(
            db, source, geojson, on_progress=_progress
        )
        from app.services.live_refresh import after_live_tier_ii_refresh

        await write_ingest_progress(
            source.id,
            phase="finalizing",
            message="Features loaded — finishing live metadata (if any)…",
            percent=99,
        )
        await after_live_tier_ii_refresh(db, source)
    elif pending is not None:
        from app.services.raster_detect import (
            RasterIngestNotReady,
            pending_looks_like_raster,
        )
        from app.services.raster_ingest import load_raster_path_into_catalog

        if pending_looks_like_raster(pending, pending.name):
            stamp_coverage_kind(source, "raster")
            # Release the catalog row before GDAL copy so list polls are not
            # blocked (8s → "Catalog Is Busy") and progress can persist.
            await db.commit()
            await db.refresh(source)
            raster_path, extra_grids = await _prepare_raster_inputs(
                source, pending, on_progress=_progress
            )
            if extra_grids:
                await _queue_extra_geotiffs(db, source, pending, extra_grids)
            await write_ingest_progress(
                source.id,
                phase="converting",
                message="Converting staged raster → tiled GeoTIFF…",
                percent=22,
            )
            await load_raster_path_into_catalog(
                db,
                source,
                raster_path,
                filename=raster_path.name,
                on_progress=_progress,
            )
        else:
            # Release the catalog row before the long reproject. Holding it
            # open blocks progress writes and makes localhost list polls drop
            # ("Connection dropped") while the file is still converting.
            await db.commit()
            await db.refresh(source)
            gdb_layer = await split_unnamed_container_layers(db, source, pending)
            prep = get_ingest_prep(source.document)
            split_count = int(prep.get("splitLayerCount") or 0)
            convert_message = (
                f"This file was split into {split_count} layers. Converting {gdb_layer}…"
                if split_count > 1 and gdb_layer
                else "Converting staged spatial file → GeoJSON (WGS84)…"
            )
            await write_ingest_progress(
                source.id,
                phase="converting",
                message=convert_message,
                percent=22,
            )
            try:
                await load_spatial_path_into_postgis(
                    db,
                    source,
                    pending,
                    filename=pending.name,
                    on_progress=_progress,
                    lat_field=str(prep.get("csvLatField") or "") or None,
                    lon_field=str(prep.get("csvLonField") or "") or None,
                    gdb_layer=gdb_layer,
                )
            except RasterIngestNotReady:
                stamp_coverage_kind(source, "raster")
                await db.commit()
                await db.refresh(source)
                await write_ingest_progress(
                    source.id,
                    phase="converting",
                    message="No Vector Layer — Trying Raster Ingest…",
                    percent=22,
                )
                await load_raster_path_into_catalog(
                    db,
                    source,
                    pending,
                    filename=pending.name,
                    on_progress=_progress,
                )
        clear_pending_upload(source)
    else:
        raise ValueError(
            "No API Service URL or staged Shapefile, GeoPackage, GeoJSON, GeoTIFF, or CSV to ingest"
        )

    # Do not clear progress here — Stage 2 AI may still run.
    await db.flush()


async def _stage_fields(
    db: AsyncSession, source: CatalogSource, user: User, dictionary: str
) -> None:
    ensure_ingest_not_cancelled(source.id)
    field_n_hint = 0
    discovered = (source.document or {}).get("discoveredFields")
    if isinstance(discovered, list):
        field_n_hint = len(discovered)
    await write_ingest_progress(
        source.id,
        phase="fields",
        message=(
            "Stage 2 — OpenAI field aliases & descriptions"
            + (f" for ~{field_n_hint} columns" if field_n_hint else "")
            + " (often 30–90s after PostGIS)…"
        ),
        percent=92,
    )
    doc = dict(source.document or {})
    fields_raw = doc.get("fields") if isinstance(doc.get("fields"), list) else []
    fields: list[dict[str, Any]] = [
        {
            "name": str(f.get("name") or ""),
            "alias": str(f.get("alias") or ""),
            "type": str(f.get("type") or "string"),
            "description": str(f.get("description") or ""),
        }
        for f in fields_raw
        if isinstance(f, dict) and f.get("name")
    ]
    discovered = doc.get("discoveredFields")
    if isinstance(discovered, list):
        known = {f["name"] for f in fields}
        for name in discovered:
            key = str(name).strip()
            if key and key not in known:
                fields.append(
                    {"name": key, "alias": "", "type": "string", "description": ""}
                )
    if not fields:
        raise ValueError("No fields discovered after ingest for Stage 2 AI")

    from app.catalog_ingest import preview_rows_flat

    _, sample_rows, _ = await preview_rows_flat(db, source.id, limit=20)
    fields_with_samples: list[dict] = []
    for field in fields:
        name = field["name"]
        samples: list[object] = []
        for row in sample_rows:
            value = row.get(name)
            if value is not None and value not in samples:
                samples.append(value)
            if len(samples) == 5:
                break
        fields_with_samples.append({**field, "samples": samples})

    context = dictionary.strip() or (
        f"{source.display_title}\n{source.description or ''}"
    )
    result = await extract_field_metadata(
        source_context=context,
        fields=fields_with_samples,
    )
    ensure_ingest_not_cancelled(source.id)
    await write_ingest_progress(
        source.id,
        phase="fields",
        message="Stage 2 — applying aliases & descriptions to the source…",
        percent=97,
    )
    await _save_ai_run(
        db,
        user=user,
        source_id=source.id,
        stage="fields",
        snapshot=f"{context}\n{fields_with_samples}",
        result=result,
    )
    next_doc = apply_field_suggestions_to_doc(doc, result.suggestions)
    next_doc["ingestPrep"] = get_ingest_prep(source.document)
    apply_document_to_source(source, normalize_document(next_doc))
    await db.flush()


async def run_metadata_ai_only(
    db: AsyncSession,
    source: CatalogSource,
    user: User,
    *,
    notes: str | None = None,
) -> CatalogSource:
    """Run Stage 1 (title, description, publisher, …) without ingesting features."""
    prep = get_ingest_prep(source.document)
    text = (notes if notes is not None else "").strip()
    if not text:
        text = str(prep.get("metadataNotes") or "").strip()
    if notes is not None:
        set_ingest_prep(source, {"metadataNotes": notes.strip() or None})
        await db.flush()
    if not text:
        raise ValueError("Paste AI Metadata notes first")
    set_ingest_prep(
        source,
        {
            "stage": "metadata",
            "lastError": None,
        },
    )
    await db.commit()
    await db.refresh(source)
    try:
        await _stage_metadata(db, source, user, text)
        set_ingest_prep(source, {"lastError": None})
        await db.commit()
        await db.refresh(source)
        return source
    except Exception as exc:
        msg = str(exc)
        set_ingest_prep(
            source,
            {
                "stage": "metadata",
                "lastError": {"stage": "metadata", "message": msg},
            },
        )
        await db.commit()
        await db.refresh(source)
        raise


async def run_fields_ai_only(
    db: AsyncSession,
    source: CatalogSource,
    user: User,
    *,
    dictionary: str | None = None,
) -> CatalogSource:
    """Re-run Stage 2 (aliases & descriptions) on an already-ingested source."""
    if catalog_coverage_kind(source) == "raster":
        raise ValueError("Raster Sources Have No Attribute Columns For Stage 2.")
    if int(source.feature_count or 0) <= 0 or source.ingest_status != "ingested":
        raise ValueError("Ingest features first — Stage 2 needs columns in PostGIS")
    prep = get_ingest_prep(source.document)
    text = (dictionary if dictionary is not None else "").strip()
    if not text:
        text = str(prep.get("fieldDictionary") or "").strip()
    if dictionary is not None:
        set_ingest_prep(source, {"fieldDictionary": dictionary.strip() or None})
        await db.flush()
    set_ingest_prep(
        source,
        {
            "stage": "fields",
            "lastError": None,
        },
    )
    await db.commit()
    await db.refresh(source)
    try:
        await _stage_fields(db, source, user, text)
        set_ingest_prep(
            source,
            {
                "stage": "done",
                "lastError": None,
            },
        )
        await db.commit()
        await db.refresh(source)
        return source
    except Exception as exc:
        msg = str(exc)
        set_ingest_prep(
            source,
            {
                "stage": "fields",
                "lastError": {"stage": "fields", "message": msg},
            },
        )
        await db.commit()
        await db.refresh(source)
        raise


async def run_ingest_pipeline(
    db: AsyncSession,
    source: CatalogSource,
    user: User,
    *,
    from_queue: bool = False,
) -> CatalogSource:
    """Run metadata AI → ingest → fields AI using saved ingestPrep texts."""
    if catalog_source_is_ready(source):
        raise ValueError(
            "This source is already ingested. Add a new source instead of replacing it."
        )
    # Plain id. A mid-ingest progress write can expire this ORM instance, and
    # touching it from the except block then raises MissingGreenlet.
    source_id = source.id
    prep = get_ingest_prep(source.document)
    clear_ingest_cancel(source.id)
    set_ingest_prep(
        source,
        {
            "queueStatus": "running" if from_queue else prep.get("queueStatus") or "draft",
            "stage": "idle",
            "lastError": None,
        },
    )
    # Mark ingesting up front so the admin banner can poll % through all stages.
    source.ingest_status = "ingesting"
    await db.commit()
    await db.refresh(source)
    await write_ingest_progress(
        source.id,
        phase="starting",
        message="Starting pipeline…",
        percent=1,
    )

    try:
        notes = str(prep.get("metadataNotes") or "").strip()
        if notes:
            set_ingest_prep(source, {"stage": "metadata"})
            await db.commit()
            await write_ingest_progress(
                source.id,
                phase="metadata",
                message="Stage 1 — AI metadata from your notes…",
                percent=8,
            )
            await _stage_metadata(db, source, user, notes)
            await db.commit()
            await db.refresh(source)
            await write_ingest_progress(
                source.id,
                phase="metadata",
                message="Metadata applied — starting ingest…",
                percent=18,
            )

        if is_spatial_source_type(source.source_type):
            ensure_ingest_not_cancelled(source.id)
            set_ingest_prep(source, {"stage": "ingest"})
            await db.commit()
            await _stage_ingest(db, source)
            await db.commit()
            await db.refresh(source)

        dictionary = str(
            get_ingest_prep(source.document).get("fieldDictionary") or ""
        ).strip()
        # Stage 2 runs after every successful spatial ingest with features —
        # dictionary is preferred context but not required (title/description fallback).
        if int(source.feature_count or 0) > 0:
            # Keep status "ingesting" so the UI wait loop + progress banner
            # continue through Stage 2 (load_features already flipped to ingested).
            source.ingest_status = "ingesting"
            set_ingest_prep(source, {"stage": "fields"})
            await db.commit()
            await write_ingest_progress(
                source.id,
                phase="fields",
                message=(
                    "PostGIS complete — starting Stage 2 field AI "
                    "(aliases & descriptions)…"
                ),
                percent=91,
            )
            await _stage_fields(db, source, user, dictionary)
            source.ingest_status = "ingested"
            await db.commit()
            await db.refresh(source)

        set_ingest_prep(
            source,
            {
                "stage": "done",
                "queueStatus": "done",
                "lastError": None,
            },
        )
        await write_ingest_progress(
            source.id,
            phase="done",
            message="Pipeline complete.",
            percent=100,
        )
        await clear_ingest_progress(source.id)
        clear_ingest_cancel(source.id)
        await db.commit()
        await db.refresh(source)
        return source
    except IngestCancelled:
        await db.rollback()
        source = await db.get(CatalogSource, source_id)
        if source is None:
            raise
        from app.services.ingest_progress_live import (
            INGEST_TIMED_OUT_CODE,
            INGEST_TIMED_OUT_PHASE,
            get_live_ingest_progress,
        )

        live = get_live_ingest_progress(source.id) or {}
        stored_err = (source.document or {}).get("lastIngestError")
        timed_out = live.get("phase") == INGEST_TIMED_OUT_PHASE or (
            isinstance(stored_err, dict)
            and stored_err.get("code") == INGEST_TIMED_OUT_CODE
        )
        if timed_out:
            await clear_partial_ingest_data(db, source)
            mark_ingest_timed_out(source)
            await clear_ingest_progress(source.id)
            discarded = await discard_failed_empty_source(db, source)
            await db.commit()
            if not discarded:
                await db.refresh(source)
            raise
        await reset_ingest_to_empty(db, source)
        # Leave cancel token set until a new ingest starts — prevents a lagging
        # progress writer from re-spinning the banner.
        await db.commit()
        await db.refresh(source)
        raise
    except Exception as exc:
        from app.services.raster_detect import (
            RASTER_INGEST_NOT_READY,
            RASTER_NOT_READY_CODE,
            is_raster_ingest_error,
        )

        raster = is_raster_ingest_error(exc)
        msg = (str(exc).strip() or RASTER_INGEST_NOT_READY) if raster else str(exc)
        err_code = RASTER_NOT_READY_CODE if raster else "INGEST_PREP_FAILED"
        await db.rollback()
        source = await db.get(CatalogSource, source_id)
        if source is None:
            raise
        stage = str(get_ingest_prep(source.document).get("stage") or "ingest")
        # Incomplete spatial load → wipe features. Stage 2-only failure keeps
        # PostGIS data (the dataset itself finished) and records lastError.
        if stage in {"idle", "metadata", "ingest", "starting"}:
            await clear_partial_ingest_data(db, source)
            set_ingest_prep(
                source,
                {
                    "queueStatus": "error",
                    "lastError": {"stage": stage, "message": msg},
                },
            )
            if raster:
                stamp_coverage_kind(source, "raster")
            set_ingest_error(source, msg, code=err_code)
        else:
            set_ingest_prep(
                source,
                {
                    "queueStatus": "error",
                    "lastError": {"stage": stage, "message": msg},
                },
            )
            if int(source.feature_count or 0) > 0:
                source.ingest_status = "ingested"
            else:
                await clear_partial_ingest_data(db, source)
                if raster:
                    stamp_coverage_kind(source, "raster")
                set_ingest_error(source, msg, code=err_code)
        await clear_ingest_progress(source.id)
        clear_ingest_cancel(source.id)
        discarded = False
        if int(source.feature_count or 0) == 0 and source.ingest_status == "error":
            discarded = await discard_failed_empty_source(db, source)
        await db.commit()
        if not discarded:
            await db.refresh(source)
        raise


INGEST_STOPPING_MESSAGE = (
    "Stopping Ingest And Clearing This Layer. Large Files Can Take A Minute To Unwind."
)


def _is_queue_wait_row(source: CatalogSource) -> bool:
    if source.ingest_status in {"ingesting", "queued"}:
        return True
    prep = get_ingest_prep(source.document)
    return prep.get("queueStatus") in {"queued", "running"}


async def begin_ingest_cancel(
    db: AsyncSession,
    source: CatalogSource,
    *,
    stop_queue: bool = False,
) -> dict[str, Any]:
    """Set the in-memory cancel flag without waiting on a PostGIS row lock.

    An ingesting job may hold `catalog_sources` while writing features. Updating
    or deleting that row in this request freezes the UI. The worker sees the
    flag and runs `reset_ingest_to_empty`. Queued waiters reset immediately.
    """
    from app.catalog_ingest import request_ingest_cancel
    from app.services.ingest_progress_live import set_live_ingest_progress

    request_ingest_cancel(source.id)
    if stop_queue:
        request_queue_stop()
    running = source.ingest_status == "ingesting" or is_pipeline_job_running(
        source.id
    )
    percent = None
    progress = (source.document or {}).get("ingestProgress")
    if isinstance(progress, dict) and isinstance(progress.get("percent"), (int, float)):
        percent = int(progress["percent"])
    set_live_ingest_progress(
        source.id,
        {
            "phase": "cancelling",
            "message": INGEST_STOPPING_MESSAGE,
            "percent": percent,
        },
    )
    if running:
        return {"status": "stopping", "sourceId": str(source.id)}
    await reset_ingest_to_empty(db, source)
    return {"status": "stopped", "sourceId": str(source.id)}


async def stop_ingest_queue(
    db: AsyncSession,
    *,
    owner_id: uuid.UUID | None = None,
) -> dict[str, Any]:
    """Stop the in-process queue and reset every waiting / ingesting row."""
    request_queue_stop()
    stmt = select(CatalogSource)
    if owner_id is not None:
        stmt = stmt.where(CatalogSource.created_by == owner_id)
    items = list((await db.execute(stmt)).scalars().all())
    stopping: list[str] = []
    stopped: list[str] = []
    for item in items:
        if not _is_queue_wait_row(item):
            continue
        payload = await begin_ingest_cancel(db, item, stop_queue=True)
        sid = str(item.id)
        if payload.get("status") == "stopping":
            stopping.append(sid)
        else:
            stopped.append(sid)
    await db.commit()
    return {
        "ok": True,
        "status": "stopping" if stopping else "stopped",
        "stoppingIds": stopping,
        "stoppedIds": stopped,
        "resetCount": len(stopping) + len(stopped),
        "message": (
            "Stopping ingest. Large FileGDBs can take a minute to unwind. "
            "Catalog titles stay; re-upload to ingest again."
        ),
    }


async def enqueue_sources(
    db: AsyncSession, source_ids: list[uuid.UUID]
) -> list[CatalogSource]:
    out: list[CatalogSource] = []
    # Next order = max existing + 1
    result = await db.execute(select(CatalogSource))
    max_order = 0
    for item in result.scalars().all():
        prep = get_ingest_prep(item.document)
        try:
            max_order = max(max_order, int(prep.get("queueOrder") or 0))
        except (TypeError, ValueError):
            pass
    order = max_order
    for sid in source_ids:
        item = await db.get(CatalogSource, sid)
        if item is None:
            continue
        order += 1
        set_ingest_prep(
            item,
            {
                "queueStatus": "queued",
                "queueOrder": order,
                "stage": "idle",
                "lastError": None,
            },
        )
        if item.ingest_status != "ingesting":
            item.ingest_status = "queued"
        out.append(item)
    await db.commit()
    for item in out:
        await db.refresh(item)
    return out


async def list_queued_sources(db: AsyncSession) -> list[CatalogSource]:
    result = await db.execute(select(CatalogSource))
    queued: list[tuple[int, CatalogSource]] = []
    for item in result.scalars().all():
        prep = get_ingest_prep(item.document)
        if prep.get("queueStatus") == "queued" or item.ingest_status == "queued":
            try:
                order = int(prep.get("queueOrder") or 0)
            except (TypeError, ValueError):
                order = 0
            queued.append((order, item))
    queued.sort(key=lambda pair: (pair[0], str(pair[1].id)))
    return [item for _, item in queued]


async def run_queue(
    db: AsyncSession,
    user: User,
    *,
    source_ids: list[uuid.UUID] | None = None,
) -> dict[str, Any]:
    """Process queued sources sequentially. Continues on per-source errors."""
    global _queue_running
    if _queue_running:
        return {"ok": False, "message": "Queue is already running", "results": []}
    _queue_running = True
    clear_queue_stop()
    results: list[dict[str, Any]] = []
    try:
        if source_ids:
            items: list[CatalogSource] = []
            for sid in source_ids:
                item = await db.get(CatalogSource, sid)
                if item:
                    items.append(item)
        else:
            items = await list_queued_sources(db)

        for item in items:
            if _queue_stop:
                results.append(
                    {
                        "sourceId": str(item.id),
                        "layerId": item.layer_id,
                        "ok": False,
                        "error": "Queue stopped",
                    }
                )
                break
            try:
                # Allow Stop to cancel the in-flight ingest for this source.
                clear_ingest_cancel(item.id)
                await run_ingest_pipeline(db, item, user, from_queue=True)
                results.append(
                    {
                        "sourceId": str(item.id),
                        "layerId": item.layer_id,
                        "ok": True,
                        "featureCount": int(item.feature_count or 0),
                    }
                )
            except IngestCancelled:
                results.append(
                    {
                        "sourceId": str(item.id),
                        "layerId": item.layer_id,
                        "ok": False,
                        "error": "Cancelled",
                    }
                )
                break
            except Exception as exc:
                results.append(
                    {
                        "sourceId": str(item.id),
                        "layerId": item.layer_id,
                        "ok": False,
                        "error": str(exc),
                    }
                )
                # continue to next
                continue
        return {"ok": True, "results": results, "stopped": _queue_stop}
    finally:
        _queue_running = False
        clear_queue_stop()
