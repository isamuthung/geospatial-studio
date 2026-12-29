"""Catalog source document helpers — camelCase JSONB + promoted columns."""

from __future__ import annotations

from typing import Any
from urllib.parse import urlsplit, urlunsplit

SOURCE_TYPES = frozenset({"spatial", "webpage", "document", "legislation"})
# Non-spatial artifact kinds (stored under document.artifact.contentKind).
ARTIFACT_CONTENT_KINDS = frozenset(
    {
        "bill",
        "statute",
        "regulation",
        "ordinance",
        "policy",
        "guidance",
        "report",
        "webpage",
        "other",
    }
)
DIMENSIONS = frozenset({"energy", "land", "environment", "development", "economics"})
COLLECTION_METHODS = frozenset({"API", "Geoservice / GeoPackage"})
EXTENTS = frozenset({"State", "Regional", "County", "Local", "National"})
INGEST_STATUSES = frozenset({"empty", "queued", "ingesting", "ingested", "error"})
PUBLISH_STATUSES = frozenset({"draft", "published"})
EMBEDDING_STATUSES = frozenset({"none", "pending", "ready", "error"})
INDEX_STATUSES = frozenset({"none", "pending", "ready", "stale", "error"})
PROVENANCE_REVIEW_STATUSES = frozenset(
    {"unreviewed", "reviewed", "needs_review", "rejected"}
)
SOURCE_QUALITY = frozenset({"unknown", "authoritative", "secondary", "draft", "derived"})
POLICY_PROCESS_IDS = frozenset(
    {
        "transmission_planning",
        "interconnection",
        "permitting",
        "land_use",
        "environmental_review",
        "rate_design",
        "resource_planning",
        "other",
    }
)
POLICY_PROCESS_ROLES = frozenset(
    {"primary", "supporting", "background", "related", "unspecified"}
)
AGENCY_FOCUS_IDS = frozenset(
    {
        "cec",
        "cpuc",
        "carb",
        "doc",
        "caiso",
        "dwr",
        "cal_fire",
        "slc",
        "eia",
        "blm",
        "ferc",
        "epa",
    }
)


def is_spatial_source_type(source_type: str | None) -> bool:
    return (source_type or "spatial").strip().lower() == "spatial"


def access_kind(doc: dict[str, Any] | None, api_service_url: str | None = None) -> str:
    """API vs file — not a DB enum. Driven by apiServiceUrl presence."""
    url = (api_service_url or "").strip()
    if not url and isinstance(doc, dict):
        url = str(doc.get("apiServiceUrl") or "").strip()
    return "api" if url else "file"


def normalize_collection_method(
    value: Any, *, has_api_url: bool = False
) -> str | None:
    """Coerce freeform / legacy values to the two allowed options."""
    # Access mode wins: FeatureServer URL ⇒ API; otherwise file geoservice.
    if has_api_url:
        return "API"
    raw = str(value or "").strip()
    if not raw:
        return None
    if raw in COLLECTION_METHODS:
        return raw if raw != "API" else "Geoservice / GeoPackage"
    lower = raw.lower()
    if (
        lower == "api"
        or "feature server" in lower
        or "featureserver" in lower
        or "rest service" in lower
    ):
        # No API URL on the source — treat as file ingest path.
        return "Geoservice / GeoPackage"
    return "Geoservice / GeoPackage"


def normalize_extent(value: Any) -> str | None:
    raw = str(value or "").strip()
    if not raw:
        return None
    if raw in EXTENTS:
        return raw
    lower = raw.lower()
    if lower in {"usa", "us", "united states", "nationwide", "country"}:
        return "National"
    if lower in {"statewide", "ca", "california"}:
        return "State"
    return None


def normalize_arcgis_service_url(raw_url: str) -> str:
    """Canonicalize a FeatureServer/MapServer layer or its generated /query URL."""

    parsed = urlsplit(raw_url.strip().rstrip("\\"))
    path = parsed.path.rstrip("/")
    if path.lower().endswith("/query"):
        path = path[: -len("/query")]
    return urlunsplit((parsed.scheme, parsed.netloc, path, "", ""))


def _string_list(raw: Any) -> list[str]:
    if isinstance(raw, list):
        return [str(t).strip() for t in raw if str(t).strip()]
    if isinstance(raw, str) and raw.strip():
        return [p.strip() for p in raw.split(",") if p.strip()]
    return []


def _normalize_artifact(raw: dict[str, Any] | None, *, source_type: str) -> dict[str, Any] | None:
    """Semantic / non-spatial metadata — reserved for legislation, docs, AI retrieval."""
    if not isinstance(raw, dict):
        raw = {}
    # Spatial sources may omit artifact; keep empty none unless keys present.
    content_kind = str(raw.get("contentKind") or "").strip().lower() or None
    if content_kind and content_kind not in ARTIFACT_CONTENT_KINDS:
        content_kind = "other"
    topics = _string_list(raw.get("topics"))
    has_content = bool(
        content_kind
        or topics
        or any(
            str(raw.get(k) or "").strip()
            for k in (
                "jurisdiction",
                "agency",
                "citation",
                "effectiveDate",
                "publishedDate",
                "summary",
                "language",
            )
        )
        or (str(raw.get("embeddingStatus") or "").strip().lower() not in {"", "none"})
    )
    if is_spatial_source_type(source_type) and not has_content:
        return None

    emb = str(raw.get("embeddingStatus") or "none").strip().lower()
    if emb not in EMBEDDING_STATUSES:
        emb = "none"

    return {
        "contentKind": content_kind,
        "jurisdiction": str(raw.get("jurisdiction") or "").strip() or None,
        "agency": str(raw.get("agency") or "").strip() or None,
        "citation": str(raw.get("citation") or "").strip() or None,
        "effectiveDate": str(raw.get("effectiveDate") or "").strip() or None,
        "publishedDate": str(raw.get("publishedDate") or "").strip() or None,
        "topics": topics,
        "language": str(raw.get("language") or "").strip() or None,
        "summary": str(raw.get("summary") or "").strip() or None,
        "embeddingStatus": emb,
    }


def _normalize_provenance(raw: dict[str, Any] | None) -> dict[str, Any] | None:
    """Authoritative origin / citation lineage for a source."""
    if not isinstance(raw, dict):
        return None
    review = str(raw.get("reviewStatus") or "unreviewed").strip().lower()
    if review not in PROVENANCE_REVIEW_STATUSES:
        review = "unreviewed"
    out = {
        "canonicalUrl": str(raw.get("canonicalUrl") or "").strip() or None,
        "sourceDocumentUrl": str(raw.get("sourceDocumentUrl") or "").strip() or None,
        "publisher": str(raw.get("publisher") or "").strip() or None,
        "agency": str(raw.get("agency") or "").strip() or None,
        "citationAuthority": str(raw.get("citationAuthority") or "").strip() or None,
        "retrievedAt": str(raw.get("retrievedAt") or "").strip() or None,
        "contentHash": str(raw.get("contentHash") or "").strip() or None,
        "reviewStatus": review,
        "notes": str(raw.get("notes") or "").strip() or None,
    }
    if not any(v for k, v in out.items() if k != "reviewStatus"):
        return None if review == "unreviewed" else out
    return out


def _normalize_source_intelligence(raw: dict[str, Any] | None) -> dict[str, Any] | None:
    """Search/index-facing classification over spatial + semantic sources."""
    if not isinstance(raw, dict):
        return None
    quality = str(raw.get("sourceQuality") or "unknown").strip().lower()
    if quality not in SOURCE_QUALITY:
        quality = "unknown"
    index_status = str(raw.get("indexStatus") or "none").strip().lower()
    if index_status not in INDEX_STATUSES:
        index_status = "none"
    try:
        index_version = int(raw.get("indexVersion") or 0)
    except (TypeError, ValueError):
        index_version = 0
    if index_version < 0:
        index_version = 0
    agency_focus = str(raw.get("agencyFocus") or "").strip().lower()
    if agency_focus and agency_focus not in AGENCY_FOCUS_IDS:
        agency_focus = ""
    out = {
        "keywords": _string_list(raw.get("keywords")),
        "entities": _string_list(raw.get("entities")),
        "geographyHints": _string_list(raw.get("geographyHints")),
        "policySectors": _string_list(raw.get("policySectors")),
        "spatialSignificance": str(raw.get("spatialSignificance") or "").strip() or None,
        "agencyFocus": agency_focus or None,
        "sourceQuality": quality,
        "indexStatus": index_status,
        "indexVersion": index_version,
        "indexedAt": str(raw.get("indexedAt") or "").strip() or None,
    }
    if (
        not out["keywords"]
        and not out["entities"]
        and not out["geographyHints"]
        and not out["policySectors"]
        and not out["spatialSignificance"]
        and not out["agencyFocus"]
        and quality == "unknown"
        and index_status == "none"
        and index_version == 0
        and not out["indexedAt"]
    ):
        return None
    return out


def _normalize_policy_processes(raw: Any) -> list[dict[str, Any]]:
    """Policy-strand memberships (transmission planning, permitting, etc.)."""
    if not isinstance(raw, list):
        return []
    out: list[dict[str, Any]] = []
    for item in raw:
        if not isinstance(item, dict):
            continue
        process_id = str(item.get("processId") or item.get("id") or "").strip().lower()
        if not process_id:
            continue
        if process_id not in POLICY_PROCESS_IDS:
            process_id = "other"
        role = str(item.get("role") or "unspecified").strip().lower()
        if role not in POLICY_PROCESS_ROLES:
            role = "unspecified"
        try:
            confidence = float(item.get("confidence")) if item.get("confidence") is not None else None
        except (TypeError, ValueError):
            confidence = None
        if confidence is not None:
            confidence = max(0.0, min(1.0, confidence))
        out.append(
            {
                "processId": process_id,
                "label": str(item.get("label") or process_id.replace("_", " ").title()).strip(),
                "role": role,
                "jurisdiction": str(item.get("jurisdiction") or "").strip() or None,
                "timelinePeriod": str(item.get("timelinePeriod") or "").strip() or None,
                "confidence": confidence,
                "notes": str(item.get("notes") or "").strip() or None,
            }
        )
    return out


def _normalize_ai_meta(raw: dict[str, Any] | None) -> dict[str, Any] | None:
    """AI suggestion / indexing status — never canonical content."""
    if not isinstance(raw, dict):
        return None
    suggestion_status = str(raw.get("suggestionStatus") or "none").strip().lower()
    if suggestion_status not in {"none", "pending", "ready", "error"}:
        suggestion_status = "none"
    out = {
        "suggestionStatus": suggestion_status,
        "lastSuggestedAt": str(raw.get("lastSuggestedAt") or "").strip() or None,
        "lastModel": str(raw.get("lastModel") or "").strip() or None,
        "promptVersion": str(raw.get("promptVersion") or "").strip() or None,
        "pendingSuggestionCount": int(raw.get("pendingSuggestionCount") or 0)
        if str(raw.get("pendingSuggestionCount") or "").strip().isdigit()
        or isinstance(raw.get("pendingSuggestionCount"), int)
        else 0,
    }
    if (
        out["suggestionStatus"] == "none"
        and not out["lastSuggestedAt"]
        and not out["lastModel"]
        and not out["promptVersion"]
        and out["pendingSuggestionCount"] == 0
    ):
        return None
    return out


_STAGED_UPLOAD_KEYS = (
    "pendingUploadPath",
    "pendingUploadName",
    "pendingUploadBytes",
)


def preserve_staged_upload(
    stored: dict[str, Any] | None, doc: dict[str, Any]
) -> dict[str, Any]:
    """Keep a staged file when a metadata save sends ingest notes without it.

    The editor's save body replaces ``ingestPrep``. A title or notes save that
    lands after the file is staged must not drop the path, or ingest starts
    with no file.
    """
    old = (stored or {}).get("ingestPrep")
    if not isinstance(old, dict):
        return doc
    path = str(old.get("pendingUploadPath") or "").strip()
    if not path:
        return doc
    prep = doc.get("ingestPrep")
    if not isinstance(prep, dict):
        prep = {}
    if str(prep.get("pendingUploadPath") or "").strip():
        return doc
    merged = dict(prep)
    for key in _STAGED_UPLOAD_KEYS:
        value = old.get(key)
        if value not in (None, ""):
            merged[key] = value
    doc["ingestPrep"] = merged
    return doc


def normalize_document(raw: dict[str, Any]) -> dict[str, Any]:
    """Normalize canonical fields while preserving forward-compatible extensions."""
    if not isinstance(raw, dict):
        raise ValueError("document must be an object")

    layer_id = str(raw.get("layerId") or "").strip()
    if not layer_id:
        raise ValueError("layerId is required")

    source_type = str(raw.get("sourceType") or "spatial").strip().lower()
    if source_type not in SOURCE_TYPES:
        raise ValueError(f"sourceType must be one of: {', '.join(sorted(SOURCE_TYPES))}")

    dimension = raw.get("dimension")
    dimension_s = str(dimension).strip().lower() if dimension else None
    if dimension_s and dimension_s not in DIMENSIONS:
        raise ValueError(f"dimension must be one of: {', '.join(sorted(DIMENSIONS))}")

    groups = raw.get("groups") or []
    if not isinstance(groups, list):
        raise ValueError("groups must be an array of strings")
    groups_norm = [str(g).strip() for g in groups if str(g).strip()]

    # FIELD SAFETY: preserve alias/type exactly as sent. Do NOT coerce empty
    # alias → name (that is a UI "Generate missing aliases" action only).
    fields = raw.get("fields") or []
    if not isinstance(fields, list):
        raise ValueError("fields must be an array")
    fields_norm: list[dict[str, str]] = []
    for f in fields:
        if not isinstance(f, dict):
            continue
        name = str(f.get("name") or "").strip()
        if not name:
            continue
        alias_raw = f.get("alias")
        alias = "" if alias_raw is None else str(alias_raw).strip()
        desc_raw = f.get("description")
        description = "" if desc_raw is None else str(desc_raw).strip()
        fields_norm.append(
            {
                "name": name,
                "alias": alias,
                "type": str(f.get("type") or "string").strip() or "string",
                "description": description,
            }
        )

    ingestion = raw.get("ingestion") if isinstance(raw.get("ingestion"), dict) else {}
    ingestion_norm = {
        "frequency": str(ingestion.get("frequency") or "").strip() or None,
        "script": str(ingestion.get("script") or "").strip() or None,
        "lastRun": ingestion.get("lastRun"),
        "notes": str(ingestion.get("notes") or "").strip() or None,
    }

    live_raw = raw.get("liveData") if isinstance(raw.get("liveData"), dict) else {}
    interval = live_raw.get("refreshIntervalMinutes")
    try:
        interval_n = int(interval) if interval is not None and interval != "" else None
    except (TypeError, ValueError):
        interval_n = None
    if interval_n is not None and interval_n < 5:
        interval_n = 5
    live_norm = {
        "enabled": bool(live_raw.get("enabled", False)),
        "refreshFrequency": str(live_raw.get("refreshFrequency") or "").strip() or None,
        "refreshIntervalMinutes": interval_n,
        "lastRefreshedAt": live_raw.get("lastRefreshedAt"),
    }

    review_raw = raw.get("reviewEveryDays")
    review_days: int | None
    try:
        review_days = int(review_raw) if review_raw is not None and review_raw != "" else None
    except (TypeError, ValueError):
        review_days = None
    if review_days is not None and review_days <= 0:
        review_days = None

    display = str(raw.get("displayTitle") or raw.get("originalTitle") or layer_id).strip()
    api_url_raw = str(raw.get("apiServiceUrl") or "").strip()
    api_url = normalize_arcgis_service_url(api_url_raw) if api_url_raw else None
    # Non-spatial: never force FeatureServer ingest URL; webPage/sourceDoc carry the link.
    if not is_spatial_source_type(source_type):
        api_url = None

    study_boundary = bool(raw.get("studyBoundary", False))
    if not is_spatial_source_type(source_type):
        study_boundary = False

    artifact = _normalize_artifact(
        raw.get("artifact") if isinstance(raw.get("artifact"), dict) else {},
        source_type=source_type,
    )
    provenance = _normalize_provenance(
        raw.get("provenance") if isinstance(raw.get("provenance"), dict) else None
    )
    source_intelligence = _normalize_source_intelligence(
        raw.get("sourceIntelligence")
        if isinstance(raw.get("sourceIntelligence"), dict)
        else None
    )
    policy_processes = _normalize_policy_processes(raw.get("policyProcesses"))
    ai_meta = _normalize_ai_meta(
        raw.get("ai") if isinstance(raw.get("ai"), dict) else None
    )

    canonical_keys = {
        "layerId", "displayTitle", "originalTitle", "description", "layerKey",
        "sourceType", "dimension", "groups", "studyBoundary", "validated",
        "parentFolder", "childFolder", "extent", "dataProduct",
        "collectionMethod", "portalFiletype", "tierIFormat", "dataLastUpdated",
        "dateDownloaded", "publisher", "license", "datasetVersion", "sourceDoc", "webPage", "apiServiceUrl",
        "baseWebsite", "fields", "displayField", "documentation", "ingestion",
        "liveData", "reviewEveryDays", "artifact", "provenance",
        "sourceIntelligence", "policyProcesses", "ai", "derivedFrom",
        "geometryKind", "coverageKind", "raster", "image", "discoveredFields", "status", "seedFeatures",
    }
    transient_keys = {
        "geojson",
        "autoIngest",
        "requestPublic",
        "message",
        "allowDuplicate",
    }
    doc: dict[str, Any] = {
        key: value
        for key, value in raw.items()
        if key not in transient_keys and key not in canonical_keys
    }
    doc.update({
        "layerId": layer_id,
        "displayTitle": display,
        "originalTitle": str(raw.get("originalTitle") or "").strip() or None,
        "description": str(raw.get("description") or "").strip() or None,
        "layerKey": str(raw.get("layerKey") or "").strip() or None,
        "sourceType": source_type,
        "dimension": dimension_s,
        "groups": groups_norm,
        "studyBoundary": study_boundary,
        "validated": bool(raw.get("validated", False)),
        "parentFolder": str(raw.get("parentFolder") or "").strip() or None,
        "childFolder": str(raw.get("childFolder") or "").strip() or None,
        "extent": normalize_extent(raw.get("extent")),
        "dataProduct": str(raw.get("dataProduct") or "").strip() or None,
        "collectionMethod": normalize_collection_method(
            raw.get("collectionMethod"),
            has_api_url=bool(api_url),
        ),
        "portalFiletype": str(raw.get("portalFiletype") or "").strip() or None,
        "tierIFormat": str(raw.get("tierIFormat") or "").strip() or None,
        "dataLastUpdated": str(raw.get("dataLastUpdated") or "").strip() or None,
        "dateDownloaded": str(raw.get("dateDownloaded") or "").strip() or None,
        "publisher": str(raw.get("publisher") or "").strip() or None,
        "license": str(raw.get("license") or "").strip() or None,
        "datasetVersion": str(raw.get("datasetVersion") or "").strip() or None,
        "sourceDoc": str(raw.get("sourceDoc") or "").strip() or None,
        "webPage": str(raw.get("webPage") or "").strip() or None,
        "apiServiceUrl": api_url,
        "baseWebsite": str(raw.get("baseWebsite") or "").strip() or None,
        "fields": fields_norm,
        "displayField": None,
        "documentation": str(raw.get("documentation") or ""),
        "ingestion": ingestion_norm,
        "liveData": live_norm,
        "reviewEveryDays": review_days,
        "seedFeatures": str(raw.get("seedFeatures") or "").strip() or None,
    })
    if artifact is not None:
        doc["artifact"] = artifact
    if provenance is not None:
        doc["provenance"] = provenance
    if source_intelligence is not None:
        doc["sourceIntelligence"] = source_intelligence
    if policy_processes:
        doc["policyProcesses"] = policy_processes
    if ai_meta is not None:
        doc["ai"] = ai_meta
    # Lineage / derived-from links (private uploads, derived layers).
    derived = raw.get("derivedFrom")
    if isinstance(derived, dict) and derived:
        cleaned: dict[str, Any] = {}
        for key, value in derived.items():
            if value is None:
                continue
            if isinstance(value, (str, int, float, bool)):
                cleaned[str(key)] = value
            elif isinstance(value, list):
                cleaned[str(key)] = [
                    str(x).strip() for x in value if str(x).strip()
                ]
            elif isinstance(value, dict):
                cleaned[str(key)] = value
        if cleaned:
            doc["derivedFrom"] = cleaned
    elif isinstance(derived, str) and derived.strip():
        doc["derivedFrom"] = {"note": derived.strip()}
    # Preserve geometryKind when re-saving metadata after spatial ingest.
    if raw.get("geometryKind") in {"point", "line", "polygon", "mixed"}:
        doc["geometryKind"] = raw["geometryKind"]
    coverage = str(raw.get("coverageKind") or "").strip().lower()
    if coverage in {"raster", "image"}:
        doc["coverageKind"] = coverage
    raster = raw.get("raster")
    if isinstance(raster, dict) and raster:
        cleaned: dict[str, Any] = {}
        for key, value in raster.items():
            if value is None:
                continue
            cleaned[str(key)] = value
        if cleaned:
            doc["raster"] = cleaned
    image = raw.get("image")
    if isinstance(image, dict) and image:
        doc["image"] = {str(key): value for key, value in image.items() if value is not None}
    # Preserve ingest-discovered property keys across metadata saves (not curated schema).
    discovered = raw.get("discoveredFields")
    if isinstance(discovered, list):
        doc["discoveredFields"] = [
            str(x).strip() for x in discovered if str(x).strip()
        ]
    # Representative attribute for map selection / inspect title
    display_field = str(raw.get("displayField") or "").strip() or None
    if display_field:
        names = {f["name"] for f in fields_norm}
        # Allow case-insensitive match to a declared field name
        matched = next((n for n in names if n == display_field), None)
        if matched is None:
            matched = next(
                (n for n in names if n.lower() == display_field.lower()),
                None,
            )
        doc["displayField"] = matched or display_field
    # Preserve publish status if caller included it on the document
    if "status" in raw and raw["status"] is not None:
        st = str(raw["status"]).strip().lower()
        if st in PUBLISH_STATUSES:
            doc["status"] = st
    return doc


def build_arcgis_query_url(
    api_service_url: str,
    *,
    offset: int = 0,
    page_size: int = 2000,
    order_by_field: str | None = "OBJECTID",
) -> str:
    """FeatureServer /query with pagination params.

    orderByFields uses the layer's object-id field (often OBJECTID, sometimes FID)
    so resultOffset paging stays stable. Pass order_by_field=None to omit it.
    """
    from urllib.parse import quote

    base = normalize_arcgis_service_url(api_service_url)
    order = ""
    if order_by_field and str(order_by_field).strip():
        order = f"&orderByFields={quote(str(order_by_field).strip())}"
    return (
        f"{base}/query"
        f"?where=1%3D1"
        f"&outFields=*"
        f"&outSR=4326"
        f"&f=geojson"
        f"&returnGeometry=true"
        f"{order}"
        f"&resultOffset={offset}"
        f"&resultRecordCount={page_size}"
    )


def resolve_arcgis_object_id_field(metadata: dict[str, Any]) -> str | None:
    """Pick the stable id field from FeatureServer layer metadata."""
    oid = metadata.get("objectIdField")
    if isinstance(oid, str) and oid.strip():
        return oid.strip()
    unique = metadata.get("uniqueIdField")
    if isinstance(unique, dict):
        name = unique.get("name")
        if isinstance(name, str) and name.strip():
            return name.strip()
    for field in metadata.get("fields") or []:
        if not isinstance(field, dict):
            continue
        if field.get("type") == "esriFieldTypeOID":
            name = field.get("name")
            if isinstance(name, str) and name.strip():
                return name.strip()
    return None
