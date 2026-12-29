from datetime import datetime, timezone
from uuid import UUID, uuid4

import httpx
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from pydantic import BaseModel, Field
from fastapi.responses import JSONResponse
from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user
from app.catalog_document import access_kind, normalize_document, preserve_staged_upload
from app.catalog_ingest import (
    IngestCancelled,
    delete_catalog_source,
    clear_ingest_cancel,
    ensure_artifact_root,
    ensure_geometry_kinds,
    list_container_spatial_layers,
    fetch_arcgis_geojson,
    geometry_type_summary,
    ingest_live_image_service,
    is_ingest_cancelled,
    load_features_into_postgis,
    preview_rows_flat,
    reset_ingest_to_empty,
    set_ingest_error,
    validate_arcgis_service_url,
    write_ingest_progress,
)
from app.catalog_serialize import (
    _ingest_progress,
    _ingest_status,
    apply_document_to_source,
    catalog_hides_failed_empty,
    source_to_out,
)
from app.db import get_db
from app.services.unique_names import assert_catalog_title_available
from app.config import get_settings
from app.models import (
    CatalogAiRun,
    CatalogAiSuggestion,
    CatalogFolder,
    CatalogPublishRequest,
    CatalogSource,
    User,
    Visibility,
)
from app.schemas import (
    CatalogAiFieldRequest,
    CatalogAiMetadataRequest,
    CatalogAiResultOut,
    CatalogAiReviewRequest,
    CatalogAiSuggestionOut,
    CatalogFieldDef,
    CatalogFolderAssign,
    CatalogFolderCreate,
    CatalogFolderOut,
    CatalogFolderUpdate,
    CatalogGeojsonIngest,
    CatalogInspectOut,
    CatalogPublicInspectOut,
    CatalogSourceOut,
    CountyOptionOut,
)
from app.services.catalog_folders import (
    archive_folder,
    assign_sources,
    create_folder,
    dissolve_folder,
    get_folder,
    list_folders,
    rename_folder,
    unassign_sources,
)
from app.services.catalog_ai import (
    bounded_snapshot,
    content_hash,
    extract_field_metadata,
    extract_metadata,
    html_to_text,
)
from app.services.ingest_progress_live import probe_ingest_progress
from app.services.catalog_ingest_prep import (
    begin_ingest_cancel,
    discard_failed_empty_source,
    enqueue_sources,
    is_any_pipeline_running,
    is_pipeline_job_running,
    maybe_start_next_queued,
    run_fields_ai_only,
    run_metadata_ai_only,
    set_ingest_prep,
    start_ingest_pipeline_background,
    stop_ingest_queue,
    store_pending_upload_stream,
)
from app.services.catalog_duplicates import (
    duplicate_warning_detail,
    find_similar_sources,
)
from app.services.catalog_payload import (
    DuplicatePayloadError,
    apply_payload_hash,
    hash_api_url,
)
from app.services.usage.context import usage_scope
from app.services.live_refresh import (
    is_live_document,
    last_refreshed_at,
    live_data_version,
    live_interval_minutes,
)
from app.services.redis_cache import redis_cache
from app.services.safe_http import redact_url, safe_get
from app.services.study_area import (
    get_boundary_source_for_user,
    list_boundary_region_names,
    list_county_names,
)


async def _get_own_private(
    db: AsyncSession, source_id: UUID, user: User
) -> CatalogSource:
    item = await db.scalar(
        select(CatalogSource).where(
            CatalogSource.id == source_id,
            CatalogSource.visibility == Visibility.private,
            CatalogSource.created_by == user.id,
        )
    )
    if item is None:
        raise HTTPException(status_code=404, detail="Private source not found")
    return item


async def _warn_duplicate_private_source(
    db: AsyncSession,
    *,
    doc: dict,
    user_id: UUID,
    exclude_id: UUID | None,
    allow_duplicate: bool,
) -> None:
    if allow_duplicate:
        return
    matches = await find_similar_sources(
        db,
        api_service_url=doc.get("apiServiceUrl"),
        web_page=doc.get("webPage"),
        source_doc=doc.get("sourceDoc"),
        exclude_id=exclude_id,
        owner_id=user_id,
    )
    if matches:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=duplicate_warning_detail(matches),
        )


router = APIRouter(prefix="/catalog", tags=["catalog"])


class SpatialLinkIn(BaseModel):
    url: str


@router.post("/links/inspect")
async def inspect_catalog_link(
    body: SpatialLinkIn,
    _: User = Depends(get_current_user),
) -> dict[str, object]:
    """Classify a pasted geospatial link. Does not download features or tiles."""

    from app.services.spatial_link import inspect_spatial_link

    found = await inspect_spatial_link(body.url)
    return found.as_dict()


@router.get("/folders/public", response_model=list[CatalogFolderOut])
async def list_public_catalog_folders(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_user),
) -> list[CatalogFolderOut]:
    return await list_folders(db, scope="public")


@router.get("/folders", response_model=list[CatalogFolderOut])
async def list_private_catalog_folders(
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> list[CatalogFolderOut]:
    from app.services.derived_catalog import purge_orphaned_derived_catalog

    if await purge_orphaned_derived_catalog(db):
        await db.commit()
    return await list_folders(db, scope="private", owner_id=user.id)


@router.post("/folders", response_model=CatalogFolderOut, status_code=status.HTTP_201_CREATED)
async def create_private_catalog_folder(
    body: CatalogFolderCreate,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> CatalogFolderOut:
    return await create_folder(
        db,
        name=body.name,
        scope="private",
        owner_id=user.id,
        group_id=None,
        created_by=user.id,
        parent_id=body.parentId,
    )


@router.patch("/folders/{folder_id}", response_model=CatalogFolderOut)
async def patch_private_catalog_folder(
    folder_id: UUID,
    body: CatalogFolderUpdate,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> CatalogFolderOut:
    folder = await get_folder(db, folder_id, scope="private", owner_id=user.id)
    if body.dissolve:
        await dissolve_folder(db, folder)
        return CatalogFolderOut(
            id=folder.id,
            name=folder.name,
            parentId=folder.parent_id,
            scope="private",
            ownerId=folder.owner_id,
            groupId=None,
            archivedAt=folder.archived_at,
            layerCount=0,
            depth=1,
            createdAt=folder.created_at,
            updatedAt=folder.updated_at,
        )
    if body.archived:
        return await archive_folder(db, folder)
    if body.name is None:
        raise HTTPException(status_code=400, detail="Nothing to update")
    return await rename_folder(db, folder, body.name)


@router.delete("/folders/{folder_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_private_catalog_folder(
    folder_id: UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> None:
    folder = await get_folder(db, folder_id, scope="private", owner_id=user.id)
    await dissolve_folder(db, folder)


@router.post("/folders/{folder_id}/assign")
async def assign_private_catalog_folder(
    folder_id: UUID,
    body: CatalogFolderAssign,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    folder = await get_folder(db, folder_id, scope="private", owner_id=user.id)
    moved = await assign_sources(db, folder, body.sourceIds)
    return {"moved": moved}


@router.post("/folders/unassign")
async def unassign_private_catalog_folder(
    body: CatalogFolderAssign,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    moved = await unassign_sources(
        db, body.sourceIds, scope="private", owner_id=user.id
    )
    return {"moved": moved}


async def _enforce_ai_rate_limit(user: User) -> None:
    settings = get_settings()
    try:
        count = await redis_cache.increment_window(
            f"catalog-ai:{user.id}", 60 * 60
        )
    except (OSError, RuntimeError, TimeoutError):
        # Local development may intentionally run without Redis.
        return
    if count > settings.catalog_ai_rate_limit_per_hour:
        raise HTTPException(status_code=429, detail="Catalog AI hourly limit reached")


def _ai_http_status(exc: RuntimeError) -> int:
    message = str(exc).lower()
    if "not configured" in message:
        return 503
    if "rate limit" in message or "quota exceeded" in message:
        return 429
    if "api key" in message:
        return 401
    return 502


async def _save_ai_result(
    db: AsyncSession,
    *,
    user: User,
    stage: str,
    snapshot: str,
    result,
    source_id: UUID | None = None,
    input_meta: dict | None = None,
) -> CatalogAiResultOut:
    run = CatalogAiRun(
        id=uuid4(),
        actor_id=user.id,
        source_id=source_id,
        stage=stage,
        status="ready",
        provider="openai",
        model=result.model,
        prompt_version=result.prompt_version,
        content_hash=content_hash(snapshot),
        raw_snapshot=bounded_snapshot(snapshot),
        input_meta=input_meta or {},
        response_meta=result.response_meta,
    )
    db.add(run)
    outputs: list[CatalogAiSuggestionOut] = []
    for proposal in result.suggestions:
        suggestion = CatalogAiSuggestion(
            id=uuid4(),
            run_id=run.id,
            field_path=str(proposal["field"])[:240],
            suggested_value=proposal.get("value"),
            confidence=max(0.0, min(1.0, float(proposal.get("confidence") or 0))),
            evidence=proposal.get("evidence") or [],
            status="suggested",
        )
        db.add(suggestion)
        outputs.append(
            CatalogAiSuggestionOut(
                id=suggestion.id,
                field=suggestion.field_path,
                value=suggestion.suggested_value,
                confidence=suggestion.confidence,
                evidence=suggestion.evidence,
            )
        )
    await db.commit()
    return CatalogAiResultOut(
        runId=run.id,
        values=result.values,
        suggestions=outputs,
        model=result.model,
        promptVersion=result.prompt_version,
    )


async def _save_failed_ai_run(
    db: AsyncSession,
    *,
    user: User,
    stage: str,
    snapshot: str,
    error: str,
    source_id: UUID | None = None,
    input_meta: dict | None = None,
) -> None:
    settings = get_settings()
    db.add(
        CatalogAiRun(
            id=uuid4(),
            actor_id=user.id,
            source_id=source_id,
            stage=stage,
            status="failed",
            provider="openai",
            model=settings.catalog_ai_model,
            prompt_version=f"catalog-{stage}-v1",
            content_hash=content_hash(snapshot),
            raw_snapshot=bounded_snapshot(snapshot),
            input_meta=input_meta or {},
            response_meta={},
            error=error[:2_000],
        )
    )
    await db.commit()


@router.post("/ai/extract-metadata", response_model=CatalogAiResultOut)
async def ai_extract_metadata(
    body: CatalogAiMetadataRequest,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> CatalogAiResultOut:
    """Extract reviewable standard catalog metadata; URLs and boundary stay human-owned."""

    await _enforce_ai_rate_limit(user)
    access_page_text = ""
    if body.apiServiceUrl:
        try:
            await validate_arcgis_service_url(body.apiServiceUrl)
        except (ValueError, httpx.HTTPError) as exc:
            raise HTTPException(
                status_code=400,
                detail=f"API Service URL is not valid: {exc}",
            ) from exc
    if body.accessPageUrl:
        try:
            response = await safe_get(
                body.accessPageUrl,
                max_bytes=1_000_000,
                timeout_seconds=20,
                accept="text/html, text/plain",
            )
            if response.status_code >= 400:
                raise ValueError(
                    f"Access page returned HTTP {response.status_code}"
                )
            access_page_text = html_to_text(response.text)[:20_000]
        except (ValueError, httpx.HTTPError) as exc:
            raise HTTPException(
                status_code=400,
                detail=f"Access Page URL could not be loaded: {exc}",
            ) from exc
    snapshot = (
        f"USER TEXT\n{body.text}\n\nACCESS PAGE\n{access_page_text}"
    )
    try:
        async with usage_scope(db, user, surface="catalog.ai"):
            result = await extract_metadata(
                user_text=body.text,
                access_page_text=access_page_text,
                api_service_url=body.apiServiceUrl,
                access_mode=body.accessMode,
            )
            return await _save_ai_result(
                db,
                user=user,
                stage="metadata",
                snapshot=snapshot,
                result=result,
                input_meta={
                    "accessPageUrl": redact_url(body.accessPageUrl),
                    "apiServiceUrl": redact_url(body.apiServiceUrl),
                },
            )
    except HTTPException:
        raise
    except RuntimeError as exc:
        await _save_failed_ai_run(
            db,
            user=user,
            stage="metadata",
            snapshot=snapshot,
            error=str(exc),
            input_meta={
                "accessPageUrl": redact_url(body.accessPageUrl),
                "apiServiceUrl": redact_url(body.apiServiceUrl),
            },
        )
        code = _ai_http_status(exc)
        raise HTTPException(status_code=code, detail=str(exc)) from exc


@router.post("/{source_id}/ai/extract-fields", response_model=CatalogAiResultOut)
async def ai_extract_fields(
    source_id: UUID,
    body: CatalogAiFieldRequest,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> CatalogAiResultOut:
    await _enforce_ai_rate_limit(user)
    source = await db.get(CatalogSource, source_id)
    if source is None:
        raise HTTPException(status_code=404, detail="Catalog source not found")
    if not body.fields:
        raise HTTPException(status_code=400, detail="No fields were provided")
    context = body.context.strip() or (
        f"{source.display_title}\n{source.description or ''}"
    )
    _, sample_rows, _ = await preview_rows_flat(db, source.id, limit=20)
    fields_with_samples: list[dict] = []
    for field in body.fields:
        name = str(field.get("name") or "").strip()
        if not name:
            continue
        samples: list[object] = []
        for row in sample_rows:
            value = row.get(name)
            if value is not None and value not in samples:
                samples.append(value)
            if len(samples) == 5:
                break
        fields_with_samples.append({**field, "samples": samples})
    if not fields_with_samples:
        raise HTTPException(status_code=400, detail="No named fields were provided")
    try:
        async with usage_scope(db, user, surface="catalog.ai"):
            result = await extract_field_metadata(
                source_context=context,
                fields=fields_with_samples,
            )
            return await _save_ai_result(
                db,
                user=user,
                source_id=source.id,
                stage="fields",
                snapshot=f"{context}\n{fields_with_samples}",
                result=result,
            )
    except HTTPException:
        raise
    except RuntimeError as exc:
        await _save_failed_ai_run(
            db,
            user=user,
            source_id=source.id,
            stage="fields",
            snapshot=f"{context}\n{fields_with_samples}",
            error=str(exc),
        )
        code = _ai_http_status(exc)
        raise HTTPException(status_code=code, detail=str(exc)) from exc


@router.post("/ai/runs/{run_id}/review", status_code=status.HTTP_204_NO_CONTENT)
async def review_ai_suggestions(
    run_id: UUID,
    body: CatalogAiReviewRequest,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> None:
    if body.status not in {"accepted", "rejected"}:
        raise HTTPException(status_code=400, detail="status must be accepted or rejected")
    run = await db.get(CatalogAiRun, run_id)
    if run is None or run.actor_id != user.id:
        raise HTTPException(status_code=404, detail="AI run not found")
    result = await db.execute(
        select(CatalogAiSuggestion).where(
            CatalogAiSuggestion.run_id == run_id,
            CatalogAiSuggestion.id.in_(body.suggestionIds),
        )
    )
    reviewed_at = datetime.now(timezone.utc)
    for suggestion in result.scalars():
        suggestion.status = body.status
        suggestion.reviewed_by = user.id
        suggestion.reviewed_at = reviewed_at
    await db.commit()


@router.get("/public", response_model=list[CatalogSourceOut])
@router.get("/sources", response_model=list[CatalogSourceOut])
async def list_published_public(
    study_boundary: bool | None = Query(default=None, alias="studyBoundary"),
    dimension: str | None = Query(default=None),
    validated_only: bool = Query(default=False, alias="validated"),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_user),
) -> list[CatalogSourceOut]:
    """Library sources that are loaded and ready to add to a project."""
    stmt = select(CatalogSource).where(
        CatalogSource.visibility == Visibility.public,
        CatalogSource.source_type == "spatial",
        CatalogSource.status == "published",
        or_(
            CatalogSource.ingest_status == "ingested",
            CatalogSource.feature_count > 0,
        ),
    )
    if study_boundary is not None:
        stmt = stmt.where(CatalogSource.study_boundary.is_(study_boundary))
    if dimension:
        stmt = stmt.where(CatalogSource.dimension == dimension.strip().lower())
    if validated_only:
        stmt = stmt.where(CatalogSource.validated.is_(True))
    stmt = stmt.order_by(
        CatalogSource.dimension.asc().nulls_last(),
        CatalogSource.display_title.asc(),
    )
    result = await db.execute(stmt)
    items = list(result.scalars().all())
    await ensure_geometry_kinds(db, items)
    return [source_to_out(i) for i in items]


@router.get("/private", response_model=list[CatalogSourceOut])
async def list_private_catalog(
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> list[CatalogSourceOut]:
    """Current user's private catalog sources (not platform public)."""
    result = await db.execute(
        select(CatalogSource)
        .where(
            CatalogSource.visibility == Visibility.private,
            CatalogSource.created_by == user.id,
        )
        .order_by(CatalogSource.updated_at.desc())
    )
    items = list(result.scalars().all())
    await ensure_geometry_kinds(db, items)
    kept: list[CatalogSource] = []
    purged = False
    for item in items:
        if catalog_hides_failed_empty(item):
            if (item.ingest_status or "").strip() == "error":
                await discard_failed_empty_source(db, item)
                purged = True
            continue
        kept.append(item)
    from app.services.derived_catalog import purge_orphaned_derived_catalog

    gone = set(await purge_orphaned_derived_catalog(db))
    if gone:
        purged = True
        kept = [item for item in kept if item.id not in gone]
    if purged:
        await db.commit()
    return [source_to_out(i) for i in kept]


@router.post(
    "/private",
    response_model=CatalogSourceOut,
    status_code=status.HTTP_201_CREATED,
)
async def create_private_source(
    body: dict,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> CatalogSourceOut:
    """Upload / register a source into the user's Private Catalog.

    Optional `geojson` FeatureCollection is ingested immediately.
    Optional `requestPublic: true` + `message` opens a Product Admin pending request.
    """
    ensure_artifact_root()
    display = str(body.get("displayTitle") or body.get("title") or "").strip()
    if not display:
        raise HTTPException(status_code=400, detail="displayTitle is required")

    layer_id = str(body.get("layerId") or "").strip()
    if not layer_id:
        layer_id = f"PRIV-{str(user.id)[:8]}-{uuid4().hex[:8]}".upper()

    dim = body.get("dimension")
    dim_s = str(dim).strip().lower() if dim else None
    # Private uploads may omit dimension; "derived" is stored in document only.
    if dim_s == "derived":
        dim_s = None

    doc_raw: dict = {
        "layerId": layer_id,
        "displayTitle": display,
        "description": body.get("description"),
        "sourceType": body.get("sourceType") or "spatial",
        "dimension": dim_s,
        "groups": body.get("groups") or [],
        "fields": body.get("fields") or [],
        "apiServiceUrl": body.get("apiServiceUrl"),
        "status": "published",
        "validated": False,
        # Human-owned input: AI extraction never proposes or changes this flag.
        "studyBoundary": bool(body.get("studyBoundary", False)),
        "derivedFrom": body.get("derivedFrom"),
        "publisher": body.get("publisher"),
        "webPage": body.get("webPage"),
    }
    # Merge full catalog form fields when the shared editor sends them.
    for key in (
        "originalTitle",
        "layerKey",
        "parentFolder",
        "childFolder",
        "extent",
        "dataProduct",
        "collectionMethod",
        "portalFiletype",
        "tierIFormat",
        "dataLastUpdated",
        "dateDownloaded",
        "license",
        "datasetVersion",
        "sourceDoc",
        "baseWebsite",
        "documentation",
        "ingestion",
        "liveData",
        "reviewEveryDays",
        "displayField",
        "artifact",
        "provenance",
        "sourceIntelligence",
        "policyProcesses",
        "ai",
        "derivedFrom",
        "ingestPrep",
    ):
        if key in body and body[key] is not None:
            doc_raw[key] = body[key]
    try:
        doc = normalize_document(doc_raw)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e

    await _warn_duplicate_private_source(
        db,
        doc=doc,
        user_id=user.id,
        exclude_id=None,
        allow_duplicate=bool(body.get("allowDuplicate")),
    )
    await assert_catalog_title_available(
        db,
        title=str(doc.get("displayTitle") or ""),
        visibility=Visibility.private,
        owner_id=user.id,
    )

    item = CatalogSource(
        id=uuid4(),
        visibility=Visibility.private,
        status="published",
        ingest_status="empty",
        feature_count=0,
        created_by=user.id,
    )
    apply_document_to_source(item, doc)
    item.status = "published"
    db.add(item)
    await db.flush()
    if item.api_service_url:
        try:
            await apply_payload_hash(
                db, item, hash_api_url(item.api_service_url), kind="api"
            )
        except DuplicatePayloadError as exc:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT, detail=str(exc)
            ) from exc

    geojson = body.get("geojson")
    auto_ingest = body.get("autoIngest", True)
    if isinstance(geojson, dict) and geojson.get("type"):
        item.ingest_status = "ingesting"
        await db.flush()
        try:
            await load_features_into_postgis(db, item, geojson)
        except Exception as e:
            set_ingest_error(item, f"Ingest failed: {e}", code="GEOJSON_INGEST_FAILED")
            await db.commit()
            raise HTTPException(status_code=400, detail=f"Ingest failed: {e}") from e
    elif auto_ingest and item.api_service_url:
        item.ingest_status = "ingesting"
        await db.flush()
        try:
            if not await ingest_live_image_service(db, item, item.api_service_url):
                fetched = await fetch_arcgis_geojson(item.api_service_url)
                await load_features_into_postgis(db, item, fetched)
        except Exception as e:
            set_ingest_error(item, f"Ingest failed: {e}", code="UPSTREAM_FETCH_FAILED")
            await db.commit()
            raise HTTPException(status_code=400, detail=f"Ingest failed: {e}") from e

    await db.commit()
    await db.refresh(item)

    if body.get("requestPublic"):
        existing = await db.scalar(
            select(CatalogPublishRequest).where(
                CatalogPublishRequest.private_source_id == item.id,
                CatalogPublishRequest.status == "pending",
            )
        )
        if not existing:
            db.add(
                CatalogPublishRequest(
                    id=uuid4(),
                    private_source_id=item.id,
                    requested_by=user.id,
                    status="pending",
                    message=str(body.get("message") or "").strip() or None,
                )
            )
            await db.commit()

    return source_to_out(item)


@router.put("/private/{source_id}", response_model=CatalogSourceOut)
async def update_private_source(
    source_id: UUID,
    body: dict,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> CatalogSourceOut:
    """Update private source metadata / curated fields (owner only)."""
    item = await _get_own_private(db, source_id, user)
    # Merge onto the stored document so newer/extension metadata survives older clients.
    payload = {**dict(item.document or {}), **dict(body)}
    payload.setdefault("layerId", item.layer_id)
    payload.setdefault("status", item.status or "published")
    try:
        doc = preserve_staged_upload(item.document, normalize_document(payload))
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e

    clash = await db.scalar(
        select(CatalogSource.id).where(
            CatalogSource.layer_id == doc["layerId"],
            CatalogSource.id != source_id,
        )
    )
    if clash:
        raise HTTPException(status_code=409, detail="layerId already exists")

    await _warn_duplicate_private_source(
        db,
        doc=doc,
        user_id=user.id,
        exclude_id=source_id,
        allow_duplicate=bool(body.get("allowDuplicate")),
    )
    await assert_catalog_title_available(
        db,
        title=str(doc.get("displayTitle") or ""),
        visibility=Visibility.private,
        owner_id=user.id,
        exclude_id=source_id,
    )

    apply_document_to_source(item, doc)
    item.status = "published"
    await db.commit()
    await db.refresh(item)

    if body.get("requestPublic"):
        existing = await db.scalar(
            select(CatalogPublishRequest).where(
                CatalogPublishRequest.private_source_id == item.id,
                CatalogPublishRequest.status == "pending",
            )
        )
        if not existing:
            db.add(
                CatalogPublishRequest(
                    id=uuid4(),
                    private_source_id=item.id,
                    requested_by=user.id,
                    status="pending",
                    message=str(body.get("message") or "").strip() or None,
                )
            )
            await db.commit()

    return source_to_out(item)


@router.post("/private/delete", status_code=status.HTTP_200_OK)
async def delete_private_sources(
    body: dict,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    """Delete several private sources the caller created. Failures stay per id."""
    raw = body.get("sourceIds") if isinstance(body, dict) else None
    if not isinstance(raw, list) or not raw:
        raise HTTPException(status_code=400, detail="sourceIds is required")
    deleted: list[str] = []
    failed: list[dict] = []
    for raw_id in raw[:50]:
        try:
            source_id = UUID(str(raw_id))
        except (TypeError, ValueError):
            failed.append({"id": str(raw_id), "detail": "Invalid id"})
            continue
        item = await db.scalar(
            select(CatalogSource).where(
                CatalogSource.id == source_id,
                CatalogSource.visibility == Visibility.private,
                CatalogSource.created_by == user.id,
            )
        )
        if item is None:
            failed.append({"id": str(source_id), "detail": "Private source not found"})
            continue
        try:
            await delete_catalog_source(db, item)
            await db.commit()
            deleted.append(str(source_id))
        except IntegrityError:
            await db.rollback()
            failed.append(
                {
                    "id": str(source_id),
                    "detail": "Still referenced by other records",
                }
            )
        except Exception as exc:
            await db.rollback()
            failed.append({"id": str(source_id), "detail": str(exc)[:240]})
    return {"deleted": deleted, "failed": failed}


@router.post("/private/queue/stop")
async def private_queue_stop(
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    """Stop the owner's ingest queue without waiting on a PostGIS row lock."""
    return await stop_ingest_queue(db, owner_id=user.id)


@router.delete("/private/{source_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_private_source(
    source_id: UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> None:
    """Delete the owner's private catalog source and its PostGIS features."""
    item = await _get_own_private(db, source_id, user)
    try:
        await delete_catalog_source(db, item)
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                "Cannot delete this catalog source — it is still referenced "
                "by other records."
            ),
        ) from exc


@router.post("/private/{source_id}/ingest/refresh")
async def private_refresh_ingest(
    source_id: UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    """Return the worker's real progress. Does not bump the UI heartbeat."""
    item = await _get_own_private(db, source_id, user)
    alive = is_pipeline_job_running(item.id)
    payload = probe_ingest_progress(item.id, alive=alive)
    if item.ingest_status == "queued" and not alive:
        payload["responded"] = True
        payload["waiting"] = True
        payload["message"] = payload.get("message") or "Waiting"
    elif item.ingest_status not in ("ingesting", "queued") and not alive:
        payload["responded"] = True
        payload["waiting"] = False
        payload["message"] = payload.get("message") or item.ingest_status
    return payload


@router.post("/private/{source_id}/ingest/cancel")
async def private_cancel_ingest(
    source_id: UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> JSONResponse:
    """Cancel one ingest. Returns immediately if PostGIS still holds the row."""
    item = await _get_own_private(db, source_id, user)
    payload = await begin_ingest_cancel(db, item)
    await db.commit()
    return JSONResponse(payload, status_code=202)


@router.post("/private/{source_id}/ingest/api", response_model=CatalogSourceOut)
async def private_ingest_from_api(
    source_id: UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> CatalogSourceOut:
    item = await _get_own_private(db, source_id, user)
    url = (item.api_service_url or "").strip()
    if not url:
        raise HTTPException(
            status_code=400,
            detail="apiServiceUrl is empty — use GeoJSON ingest for file sources",
        )
    clear_ingest_cancel(source_id)
    item.ingest_status = "ingesting"
    await db.flush()
    try:
        if await ingest_live_image_service(db, item, url):
            clear_ingest_cancel(source_id)
            await db.commit()
            await db.refresh(item)
            return source_to_out(item)
        geojson = await fetch_arcgis_geojson(url)
        if is_ingest_cancelled(source_id):
            raise IngestCancelled("Ingest cancelled")
        await load_features_into_postgis(db, item, geojson)
        if is_ingest_cancelled(source_id):
            raise IngestCancelled("Ingest cancelled")
        from app.services.live_refresh import after_live_tier_ii_refresh

        await after_live_tier_ii_refresh(db, item)
        clear_ingest_cancel(source_id)
        await db.commit()
    except IngestCancelled:
        await db.rollback()
        item = await _get_own_private(db, source_id, user)
        await reset_ingest_to_empty(db, item)
        await db.commit()
        await db.refresh(item)
        return source_to_out(item)
    except Exception as e:
        msg = f"Ingest failed: {e}"
        set_ingest_error(item, msg, code="UPSTREAM_FETCH_FAILED")
        clear_ingest_cancel(source_id)
        await db.commit()
        raise HTTPException(status_code=400, detail=msg) from e
    await db.refresh(item)
    return source_to_out(item)


@router.post("/private/{source_id}/ingest/geojson", response_model=CatalogSourceOut)
async def private_ingest_from_geojson(
    source_id: UUID,
    body: CatalogGeojsonIngest,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> CatalogSourceOut:
    item = await _get_own_private(db, source_id, user)
    clear_ingest_cancel(source_id)
    item.ingest_status = "ingesting"
    await db.flush()
    try:
        await load_features_into_postgis(db, item, body.geojson)
        if is_ingest_cancelled(source_id):
            raise IngestCancelled("Ingest cancelled")
        clear_ingest_cancel(source_id)
        await db.commit()
    except IngestCancelled:
        await db.rollback()
        item = await _get_own_private(db, source_id, user)
        await reset_ingest_to_empty(db, item)
        await db.commit()
        await db.refresh(item)
        return source_to_out(item)
    except Exception as e:
        msg = f"Ingest failed: {e}"
        set_ingest_error(item, msg, code="GEOJSON_INGEST_FAILED")
        clear_ingest_cancel(source_id)
        await db.commit()
        raise HTTPException(status_code=400, detail=msg) from e
    await db.refresh(item)
    return source_to_out(item)


@router.post("/spatial-file/layers")
async def list_spatial_file_layers(
    file: UploadFile = File(...),
    _: User = Depends(get_current_user),
) -> dict[str, object]:
    """List spatial layers in a File Geodatabase zip or GeoPackage.

    One shapefile or GeoJSON comes back with an empty list. Several spatial
    layers come back as one entry each so Add Source can queue them separately.
    """
    import tempfile
    from pathlib import Path

    from fastapi.concurrency import run_in_threadpool

    suffix = Path(file.filename or "upload.bin").suffix or ".bin"
    if (file.filename or "").lower().endswith(".gdb.zip"):
        suffix = ".gdb.zip"
    tmp = tempfile.NamedTemporaryFile(delete=False, suffix=suffix)
    tmp_path = Path(tmp.name)
    tmp.close()
    try:
        with tmp_path.open("wb") as out:
            while True:
                chunk = await file.read(8 * 1024 * 1024)
                if not chunk:
                    break
                out.write(chunk)
        layers = await run_in_threadpool(
            list_container_spatial_layers, tmp_path, file.filename or tmp_path.name
        )
    finally:
        tmp_path.unlink(missing_ok=True)
    return {"layers": layers}


@router.post(
    "/private/{source_id}/ingest/geopackage",
    response_model=CatalogSourceOut,
    status_code=status.HTTP_202_ACCEPTED,
)
async def private_ingest_from_geopackage(
    source_id: UUID,
    file: UploadFile = File(...),
    lat_field: str | None = Form(default=None),
    lon_field: str | None = Form(default=None),
    gdb_layer: str | None = Form(default=None),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> CatalogSourceOut:
    """Stage the file and ingest in the background so the BFF cannot time out.

    Poll GET /catalog/sources/{id}/inspect for ingestStatus / ingestProgress.
    """
    item = await _get_own_private(db, source_id, user)
    fname = file.filename or "upload.gpkg"
    try:
        await store_pending_upload_stream(
            item,
            filename=fname,
            upload=file,
            db=db,
            gdb_layer=gdb_layer,
        )
    except DuplicatePayloadError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=str(exc)
        ) from exc
    except ValueError as exc:
        msg = str(exc)
        code = 413 if "exceeds" in msg.lower() else 400
        raise HTTPException(status_code=code, detail=msg) from exc
    if lat_field or lon_field:
        set_ingest_prep(
            item,
            {
                "csvLatField": (lat_field or "").strip() or None,
                "csvLonField": (lon_field or "").strip() or None,
            },
        )
    if is_pipeline_job_running(item.id):
        await db.commit()
        await db.refresh(item)
        return source_to_out(item)

    # One heavy convert + PostGIS write at a time. Extra uploads wait their turn.
    if is_any_pipeline_running():
        await enqueue_sources(db, [item.id])
        await maybe_start_next_queued(user.id)
        await db.refresh(item)
        return source_to_out(item)

    clear_ingest_cancel(source_id)
    item.ingest_status = "ingesting"
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="That File Is Already In This Catalog",
        ) from exc
    await write_ingest_progress(
        item.id,
        phase="starting",
        message="Queued — converting will start shortly…",
        percent=1,
    )
    await start_ingest_pipeline_background(item.id, user.id, from_queue=False)
    await db.refresh(item)
    return source_to_out(item)


@router.post(
    "/private/{source_id}/ingest/run",
    response_model=CatalogSourceOut,
    status_code=status.HTTP_202_ACCEPTED,
)
async def private_ingest_run(
    source_id: UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> CatalogSourceOut:
    """Queue or start background ingest for a private source (file already staged or API URL)."""
    item = await _get_own_private(db, source_id, user)
    if is_pipeline_job_running(item.id) or item.ingest_status == "ingesting":
        return source_to_out(item)
    if item.api_service_url and not item.payload_hash:
        try:
            await apply_payload_hash(
                db, item, hash_api_url(item.api_service_url), kind="api"
            )
        except DuplicatePayloadError as exc:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT, detail=str(exc)
            ) from exc
    if is_any_pipeline_running():
        await enqueue_sources(db, [item.id])
        await maybe_start_next_queued(user.id)
        await db.refresh(item)
        return source_to_out(item)
    clear_ingest_cancel(source_id)
    item.ingest_status = "ingesting"
    await db.commit()
    await write_ingest_progress(
        item.id,
        phase="starting",
        message="Queued — converting / fetching will start shortly…",
        percent=1,
    )
    await start_ingest_pipeline_background(item.id, user.id, from_queue=False)
    await db.refresh(item)
    return source_to_out(item)


@router.post(
    "/private/{source_id}/ai/run-metadata",
    response_model=CatalogSourceOut,
)
async def private_run_metadata_ai(
    source_id: UUID,
    body: dict | None = None,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> CatalogSourceOut:
    """Run Stage 1 AI (catalog title/description/etc.) from pasted AI Metadata."""
    item = await _get_own_private(db, source_id, user)
    payload = body if isinstance(body, dict) else {}
    notes = payload.get("metadataNotes")
    if notes is not None and not isinstance(notes, str):
        raise HTTPException(status_code=400, detail="metadataNotes must be a string")
    try:
        async with usage_scope(db, user, surface="catalog.ai"):
            item = await run_metadata_ai_only(
                db,
                item,
                user,
                notes=notes if isinstance(notes, str) else None,
            )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    return source_to_out(item)


@router.post(
    "/private/{source_id}/ai/run-fields",
    response_model=CatalogSourceOut,
)
async def private_run_fields_ai(
    source_id: UUID,
    body: dict | None = None,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> CatalogSourceOut:
    """Re-run Stage 2 AI (aliases & descriptions) on an ingested private source."""
    item = await _get_own_private(db, source_id, user)
    payload = body if isinstance(body, dict) else {}
    dictionary = payload.get("fieldDictionary")
    if dictionary is not None and not isinstance(dictionary, str):
        raise HTTPException(status_code=400, detail="fieldDictionary must be a string")
    try:
        async with usage_scope(db, user, surface="catalog.ai"):
            item = await run_fields_ai_only(
                db,
                item,
                user,
                dictionary=dictionary if isinstance(dictionary, str) else None,
            )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    return source_to_out(item)


@router.get("/private/{source_id}/inspect", response_model=CatalogInspectOut)
async def private_inspect_source(
    source_id: UUID,
    limit: int = Query(default=200, ge=1, le=500),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> CatalogInspectOut:
    """Spreadsheet inspect for the owner's private source (same shape as admin)."""
    item = await _get_own_private(db, source_id, user)
    doc = item.document or {}
    raw_fields = doc.get("fields") if isinstance(doc.get("fields"), list) else []
    fields = [
        CatalogFieldDef(
            name=str(f.get("name") or ""),
            alias=str(f.get("alias") or ""),
            type=str(f.get("type") or "string"),
            description=str(f.get("description") or ""),
        )
        for f in raw_fields
        if isinstance(f, dict) and f.get("name")
    ]
    columns: list[str] = []
    rows: list[dict] = []
    truncated = False
    geom_types: dict[str, int] = {}
    from app.catalog_serialize import catalog_coverage_kind, catalog_source_is_ready
    from app.services.raster_ingest import raster_inspect_rows

    if catalog_coverage_kind(item) == "raster" and catalog_source_is_ready(item):
        columns, rows = raster_inspect_rows(item.document)
        geom_types = {"Raster": 1}
    elif item.ingest_status == "ingested" and int(item.feature_count or 0) > 0:
        columns, rows, truncated = await preview_rows_flat(db, item.id, limit=limit)
        geom_types = await geometry_type_summary(db, item.id)
        if not fields and columns:
            fields = [
                CatalogFieldDef(name=c, alias="", type="string")
                for c in columns
                if c != "__geometryType"
            ]
    return CatalogInspectOut(
        source=source_to_out(item),
        fields=fields,
        columns=columns,
        rows=rows,
        rowLimit=limit,
        truncated=truncated,
        geometryTypes=geom_types,
    )



@router.get("/counties", response_model=list[CountyOptionOut])
async def list_counties(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_user),
) -> list[CountyOptionOut]:
    """Region names from the default ready study-boundary catalog source."""
    rows = await list_county_names(db)
    return [CountyOptionOut(**r) for r in rows]


@router.get(
    "/sources/{source_id}/boundary-regions",
    response_model=list[CountyOptionOut],
)
async def list_boundary_regions(
    source_id: UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> list[CountyOptionOut]:
    """Region labels from any ingested study-boundary catalog source."""
    source = await get_boundary_source_for_user(db, source_id, user)
    rows = await list_boundary_region_names(db, source)
    return [CountyOptionOut(**r) for r in rows]


async def _catalog_folder_path(
    db: AsyncSession, folder_id: UUID | None
) -> str | None:
    if folder_id is None:
        return None
    names: list[str] = []
    current_id: UUID | None = folder_id
    seen: set[UUID] = set()
    while current_id and current_id not in seen and len(names) < 8:
        seen.add(current_id)
        folder = await db.get(CatalogFolder, current_id)
        if folder is None:
            break
        names.append(folder.name)
        current_id = folder.parent_id
    if not names:
        return None
    return " / ".join(reversed(names))


@router.get("/sources/{source_id}/inspect", response_model=CatalogPublicInspectOut)
async def public_inspect_source(
    source_id: UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> CatalogPublicInspectOut:
    result = await db.execute(
        select(CatalogSource).where(CatalogSource.id == source_id)
    )
    item = result.scalar_one_or_none()
    if item is None:
        raise HTTPException(status_code=404, detail="Catalog source not found")
    # Public published OR own private
    vis = item.visibility.value if hasattr(item.visibility, "value") else str(item.visibility)
    from app.services.raster_legend import user_in_source_group

    if vis == "public" and item.status == "published":
        pass
    elif vis == "private" and item.created_by == user.id:
        pass
    elif vis == "group" and await user_in_source_group(db, item, user):
        pass
    else:
        raise HTTPException(status_code=404, detail="Catalog source not found")
    doc = item.document or {}
    raw_fields = doc.get("fields") if isinstance(doc.get("fields"), list) else []
    fields = [
        CatalogFieldDef(
            name=str(f.get("name") or ""),
            alias=str(f.get("alias") or f.get("name") or ""),
            type=str(f.get("type") or "string"),
            description=str(f.get("description") or ""),
        )
        for f in raw_fields
        if isinstance(f, dict) and f.get("name")
    ]
    # Display-only fallback: when curated schema is empty but Tier II exists,
    # surface property keys so Inspect shows field count/metadata. Does NOT persist.
    if not fields and item.ingest_status == "ingested" and int(item.feature_count or 0) > 0:
        columns, _rows, _trunc = await preview_rows_flat(db, item.id, limit=5)
        fields = [
            CatalogFieldDef(name=c, alias=c, type="string", description="")
            for c in columns
            if c and c != "__geometryType"
        ]
    from app.catalog_serialize import catalog_coverage_kind, catalog_source_is_ready
    from app.services.raster_ingest import raster_inspect_rows

    kind = catalog_coverage_kind(item)
    raster = doc.get("raster") if isinstance(doc.get("raster"), dict) else {}
    raster_mode = str(raster.get("mode") or "") or None
    raster_rows: list[dict[str, str]] = []
    if kind == "raster" and catalog_source_is_ready(item):
        _cols, raster_rows = raster_inspect_rows(doc)

    if not fields:
        discovered = doc.get("discoveredFields")
        if isinstance(discovered, list):
            fields = [
                CatalogFieldDef(
                    name=str(c), alias=str(c), type="string", description=""
                )
                for c in discovered
                if c
            ]
    return CatalogPublicInspectOut(
        id=item.id,
        layerId=item.layer_id,
        displayTitle=item.display_title,
        originalTitle=item.original_title,
        description=item.description,
        dimension=item.dimension,
        publisher=str(doc.get("publisher") or "") or None,
        webPage=str(doc.get("webPage") or "") or None,
        fields=fields,
        displayField=str(doc.get("displayField") or "").strip() or None,
        studyBoundary=bool(item.study_boundary),
        accessKind=access_kind(item.document, item.api_service_url),
        featureCount=int(item.feature_count or 0),
        apiServiceUrl=item.api_service_url,
        ingestStatus=_ingest_status(item, doc if isinstance(doc, dict) else {}),
        ingestProgress=_ingest_progress(
            doc if isinstance(doc, dict) else {}, item.id
        ),
        isLive=is_live_document(doc),
        refreshIntervalMinutes=live_interval_minutes(doc),
        lastRefreshedAt=last_refreshed_at(doc),
        liveDataVersion=live_data_version(doc),
        dateDownloaded=str(doc.get("dateDownloaded") or "").strip() or None,
        dataLastUpdated=str(doc.get("dataLastUpdated") or "").strip() or None,
        license=str(doc.get("license") or "").strip() or None,
        datasetVersion=str(doc.get("datasetVersion") or "").strip() or None,
        coverageKind=kind,
        rasterMode=raster_mode if kind == "raster" else None,
        rasterRows=raster_rows,
        visibility=vis,
        folderName=await _catalog_folder_path(db, item.folder_id),
    )


@router.get("/sources/{source_id}/raster-colors")
async def source_raster_colors(
    source_id: UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    """Class colors for a catalog raster, plus the shared legend."""
    item = await _raster_source_for_user(db, source_id, user)
    from app.services.raster_legend import legend_for_codes, legend_view
    from app.services.raster_tiles import raster_catalog_color_share

    result = await raster_catalog_color_share(item)
    result.update(await legend_view(db, item, user))
    raster_doc = item.document.get("raster") if isinstance(item.document, dict) else None
    if isinstance(raster_doc, dict) and raster_doc.get("rasterKind"):
        result["rasterKind"] = raster_doc.get("rasterKind")
    codes = {
        str(row.get("value"))
        for row in (result.get("palette") or [])
        if isinstance(row, dict) and row.get("value") is not None
    }
    if isinstance(result.get("legend"), dict):
        result["legend"] = legend_for_codes(result["legend"], codes)
    return result


class RasterKindIn(BaseModel):
    rasterKind: str = Field(min_length=1, max_length=32)


@router.patch("/sources/{source_id}/raster-kind")
async def set_raster_kind(
    source_id: UUID,
    body: RasterKindIn,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    """Set whether a raster is categorical or continuous. Does not rewrite the grid."""
    kind = body.rasterKind.strip().lower()
    if kind not in {"categorical", "continuous"}:
        raise HTTPException(
            status_code=400,
            detail="Raster kind must be categorical or continuous.",
        )
    item = await _raster_source_for_user(db, source_id, user)
    doc = dict(item.document or {})
    raster = dict(doc.get("raster") or {})
    raster["rasterKind"] = kind
    doc["raster"] = raster
    item.document = doc
    from sqlalchemy.orm.attributes import flag_modified

    flag_modified(item, "document")
    await db.commit()
    return {"rasterKind": kind}


async def _raster_source_for_user(
    db: AsyncSession, source_id: UUID, user: User
) -> CatalogSource:
    item = await db.get(CatalogSource, source_id)
    if item is None:
        raise HTTPException(status_code=404, detail="Catalog source not found")
    from app.services.raster_legend import user_can_read_raster_source

    if not await user_can_read_raster_source(db, item, user):
        raise HTTPException(status_code=404, detail="Catalog source not found")
    return item

