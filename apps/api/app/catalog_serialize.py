"""Serialize CatalogSource ORM → API response."""

from __future__ import annotations

from pathlib import Path
from uuid import UUID

from app.catalog_document import access_kind
from app.models import CatalogSource
from app.services.ingest_progress_live import (
    INGEST_TIMED_OUT_CODE,
    INGEST_TIMED_OUT_MESSAGE,
    INGEST_TIMED_OUT_PHASE,
    get_live_ingest_progress,
)
from app.schemas import CatalogSourceOut
from app.services.live_refresh import (
    LIVE_THRESHOLD_MINUTES,
    is_live_document,
    last_refreshed_at,
    live_data_version,
    live_interval_minutes,
)

_API_DIR = Path(__file__).resolve().parent
_PENDING_ROOT = _API_DIR / "data" / "catalog_pending"


def _field_count(doc: dict) -> int:
    """Curated fields first; else discoveredFields from ingest (display only)."""
    raw = doc.get("fields") if isinstance(doc.get("fields"), list) else []
    curated = sum(
        1
        for f in raw
        if isinstance(f, dict) and str(f.get("name") or "").strip()
    )
    if curated:
        return curated
    discovered = doc.get("discoveredFields")
    if isinstance(discovered, list):
        return len([x for x in discovered if x])
    return 0


def _last_ingest_error(doc: dict, source_id: UUID | str | None = None) -> dict | None:
    live = get_live_ingest_progress(source_id)
    if isinstance(live, dict) and live.get("phase") == INGEST_TIMED_OUT_PHASE:
        return {
            "message": str(live.get("message") or INGEST_TIMED_OUT_MESSAGE),
            "code": INGEST_TIMED_OUT_CODE,
        }
    raw = doc.get("lastIngestError")
    if not isinstance(raw, dict):
        return None
    message = str(raw.get("message") or "").strip()
    if not message:
        return None
    out: dict = {"message": message}
    if raw.get("code"):
        out["code"] = str(raw["code"])
    if raw.get("at"):
        out["at"] = str(raw["at"])
    return out


def _shape_ingest_progress(raw: object) -> dict | None:
    if not isinstance(raw, dict):
        return None
    message = str(raw.get("message") or "").strip()
    phase = str(raw.get("phase") or "").strip()
    has_percent = isinstance(raw.get("percent"), (int, float))
    if not message and not phase and not has_percent:
        return None
    out: dict = {}
    if phase:
        out["phase"] = phase
    if message:
        out["message"] = message
    for key in ("fetched", "total", "percent"):
        value = raw.get(key)
        if isinstance(value, (int, float)):
            out[key] = int(value)
    if raw.get("updatedAt"):
        out["updatedAt"] = str(raw["updatedAt"])
    return out or None


def _ingest_progress(
    doc: dict, source_id: UUID | str | None = None
) -> dict | None:
    persisted = _shape_ingest_progress(doc.get("ingestProgress"))
    live = _shape_ingest_progress(get_live_ingest_progress(source_id))
    if live and persisted:
        live_pct = live.get("percent")
        persisted_pct = persisted.get("percent")
        if isinstance(live_pct, int) and isinstance(persisted_pct, int):
            live["percent"] = max(live_pct, persisted_pct)
        elif persisted_pct is not None and live_pct is None:
            live["percent"] = persisted_pct
        return live
    return live or persisted


def _positive_bytes(raw: object) -> int | None:
    if isinstance(raw, bool):
        return None
    if isinstance(raw, (int, float)) and int(raw) > 0:
        return int(raw)
    return None


def _file_bytes(path: Path) -> int | None:
    try:
        if path.is_file():
            return int(path.stat().st_size)
    except OSError:
        return None
    return None


def _artifact_file_bytes(artifact_path: str | None) -> int | None:
    if not artifact_path:
        return None
    path = Path(artifact_path)
    if not path.is_absolute():
        path = _API_DIR / path
    return _file_bytes(path)


def _pending_upload_bytes(doc: dict) -> int | None:
    prep = doc.get("ingestPrep")
    if not isinstance(prep, dict):
        return None
    stored = _positive_bytes(prep.get("pendingUploadBytes"))
    if stored:
        return stored
    rel = str(prep.get("pendingUploadPath") or "").strip().replace("\\", "/")
    if not rel:
        return None
    parts = Path(rel).parts
    if len(parts) < 3 or parts[0] != "catalog_pending":
        return None
    name = parts[-1]
    if not name or name in {".", ".."}:
        return None
    return _file_bytes(_PENDING_ROOT / parts[1] / name)


def _storage_bytes(item: CatalogSource, doc: dict) -> int | None:
    stored = _positive_bytes(doc.get("storageBytes"))
    if stored:
        return stored
    artifact = _positive_bytes(doc.get("artifactBytes"))
    if artifact:
        return artifact
    pending = _pending_upload_bytes(doc)
    if pending:
        return pending
    return _artifact_file_bytes(item.artifact_path)


def _estimated_bytes(doc: dict) -> int | None:
    raw = doc.get("estimatedBytes")
    if isinstance(raw, bool):
        return None
    if isinstance(raw, (int, float)) and int(raw) >= 0:
        return int(raw)
    return None


def _upstream_feature_count(item: CatalogSource, doc: dict) -> int | None:
    raw = doc.get("upstreamFeatureCount")
    if isinstance(raw, bool):
        return None
    if isinstance(raw, (int, float)) and int(raw) >= 0:
        return int(raw)
    if int(item.feature_count or 0) > 0:
        return int(item.feature_count)
    return None


def _geometry_kind(doc: dict) -> str | None:
    raw = doc.get("geometryKind")
    if raw in {"point", "line", "polygon", "mixed"}:
        return str(raw)
    return None


def catalog_coverage_kind(item: CatalogSource | object) -> str:
    """vector (default), raster, or image — document field until a dedicated column lands."""
    doc = getattr(item, "document", None)
    if not isinstance(doc, dict):
        return "vector"
    raw = str(doc.get("coverageKind") or "").strip().lower()
    if raw in {"raster", "image"}:
        return raw
    return "vector"


def stamp_coverage_kind(item: CatalogSource, kind: str) -> None:
    raw = str(kind).strip().lower()
    label = raw if raw in {"raster", "image"} else "vector"
    doc = dict(getattr(item, "document", None) or {})
    doc["coverageKind"] = label
    item.document = doc
    try:
        from sqlalchemy.orm.attributes import flag_modified

        flag_modified(item, "document")
    except Exception:
        return


def catalog_source_is_ready(item: CatalogSource | object) -> bool:
    """Vector Ready needs features; raster Ready needs an ingested coverage artifact."""
    status = (getattr(item, "ingest_status", None) or "").strip()
    if status != "ingested":
        return False
    if int(getattr(item, "feature_count", 0) or 0) > 0:
        return True
    doc = getattr(item, "document", None)
    kind = catalog_coverage_kind(item)
    if kind == "image":
        image = doc.get("image") if isinstance(doc, dict) else None
        return isinstance(image, dict) and bool(str(image.get("serviceUrl") or "").strip())
    if kind != "raster":
        return False
    raster = doc.get("raster") if isinstance(doc, dict) else None
    if not isinstance(raster, dict):
        return False
    if str(raster.get("mode") or "") == "live" and str(raster.get("serviceUrl") or "").strip():
        return bool(str(raster.get("legendKey") or "").strip())
    return bool(str(raster.get("artifactKey") or "").strip())


def catalog_hides_failed_empty(item: CatalogSource) -> bool:
    """Failed ingest should not appear as a catalog card. Watch those in Queue."""
    if catalog_source_is_ready(item):
        return False
    if int(getattr(item, "feature_count", 0) or 0) > 0:
        return False
    live = get_live_ingest_progress(item.id)
    if isinstance(live, dict) and live.get("phase") == INGEST_TIMED_OUT_PHASE:
        return True
    status = (getattr(item, "ingest_status", None) or "").strip()
    return status == "error"


def _ingest_status(item: CatalogSource, doc: dict) -> str:
    """Queued waiting rows keep ingest_status=empty until they start — surface queued."""
    live = get_live_ingest_progress(item.id)
    if isinstance(live, dict) and live.get("phase") == INGEST_TIMED_OUT_PHASE:
        return "error"
    status = (getattr(item, "ingest_status", None) or "empty").strip() or "empty"
    if status != "empty":
        return status
    prep = doc.get("ingestPrep")
    if not isinstance(prep, dict):
        return status
    queued = str(prep.get("queueStatus") or "").strip().lower()
    if queued == "queued":
        return "queued"
    if queued == "running":
        return "ingesting"
    return status


def source_to_out(item: CatalogSource) -> CatalogSourceOut:
    vis = item.visibility.value if hasattr(item.visibility, "value") else str(item.visibility)
    doc = dict(item.document or {})
    return CatalogSourceOut(
        id=item.id,
        layerId=item.layer_id,
        displayTitle=item.display_title,
        originalTitle=item.original_title,
        description=item.description,
        layerKey=item.layer_key,
        sourceType=item.source_type,
        dimension=item.dimension,
        groups=list(item.groups or []),
        studyBoundary=bool(item.study_boundary),
        validated=bool(item.validated),
        status=item.status,
        visibility=vis,
        document=doc,
        apiServiceUrl=item.api_service_url,
        accessKind=access_kind(item.document, item.api_service_url),
        ingestStatus=_ingest_status(item, doc),
        featureCount=int(item.feature_count or 0),
        fieldCount=_field_count(doc),
        geometryKind=_geometry_kind(doc),
        lastIngestError=_last_ingest_error(doc, item.id),
        ingestProgress=_ingest_progress(doc, item.id),
        storageBytes=_storage_bytes(item, doc),
        estimatedBytes=_estimated_bytes(doc),
        upstreamFeatureCount=_upstream_feature_count(item, doc),
        isLive=is_live_document(doc),
        refreshIntervalMinutes=live_interval_minutes(doc),
        lastRefreshedAt=last_refreshed_at(doc),
        liveDataVersion=live_data_version(doc),
        bbox=list(item.bbox) if item.bbox else None,
        artifactPath=item.artifact_path,
        createdBy=item.created_by,
        groupId=getattr(item, "group_id", None),
        folderId=getattr(item, "folder_id", None),
        payloadHash=getattr(item, "payload_hash", None),
        createdAt=item.created_at,
        updatedAt=item.updated_at,
    )


def apply_document_to_source(item: CatalogSource, doc: dict) -> None:
    item.layer_id = doc["layerId"]
    item.display_title = doc["displayTitle"]
    item.original_title = doc.get("originalTitle")
    item.description = doc.get("description")
    item.layer_key = doc.get("layerKey")
    item.source_type = doc["sourceType"]
    item.dimension = doc.get("dimension")
    item.groups = list(doc.get("groups") or [])
    item.study_boundary = bool(doc.get("studyBoundary", False))
    item.validated = bool(doc.get("validated", False))
    item.api_service_url = doc.get("apiServiceUrl")
    # Interval shorter than one day ⇒ live enabled for workers / badges.
    live = dict(doc.get("liveData") or {})
    interval = live_interval_minutes({"liveData": live} if live else doc)
    if interval is None:
        interval = live_interval_minutes(doc)
    if interval is not None:
        live["refreshIntervalMinutes"] = interval
        live["enabled"] = interval < LIVE_THRESHOLD_MINUTES
        if live.get("dataVersion") is None:
            live["dataVersion"] = int(live.get("dataVersion") or 0)
        doc["liveData"] = live
    item.document = doc
    # One user, one library: a source is usable once its data is loaded.
    item.status = "published"
