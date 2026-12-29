from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.catalog_document import normalize_document, preserve_staged_upload
from app.catalog_ingest import (
    IngestCancelled,
    clear_features,
    delete_catalog_source,
    clear_ingest_cancel,
    clear_ingest_progress,
    clear_partial_ingest_data,
    dismiss_ingest_error,
    ensure_artifact_root,
    estimate_arcgis_size,
    fetch_arcgis_geojson,
    ingest_live_image_service,
    spatial_upload_path_to_geojson,
    geometry_type_summary,
    is_ingest_cancelled,
    load_features_into_postgis,
    preview_features,
    preview_rows_flat,
    reset_ingest_to_empty,
    set_ingest_error,
    write_ingest_progress,
)
from app.catalog_serialize import apply_document_to_source, source_to_out
from app.config import get_settings
from app.deps import require_product_admin
from app.db import get_db
from app.models import CatalogSource, User, Visibility
from app.services.unique_names import assert_catalog_title_available
from app.services.catalog_duplicates import (
    duplicate_warning_detail,
    find_similar_sources,
)
from app.services.catalog_payload import (
    DuplicatePayloadError,
    apply_payload_hash,
    hash_api_url,
)
from app.services.catalog_ingest_prep import (
    begin_ingest_cancel,
    enqueue_sources,
    get_ingest_prep,
    is_any_pipeline_running,
    is_pipeline_job_running,
    maybe_start_next_queued,
    is_queue_running,
    run_fields_ai_only,
    run_queue,
    set_ingest_prep,
    split_unnamed_container_layers,
    start_ingest_pipeline_background,
    stop_ingest_queue,
    copy_upload_to_path,
    store_pending_upload_stream,
)
from app.services.catalog_title_sync import sync_catalog_display_title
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
from app.schemas import (
    CatalogApiSizeEstimateOut,
    CatalogApiSizeEstimateRequest,
    CatalogBulkIngestRequest,
    CatalogBulkIngestResult,
    CatalogFieldDef,
    CatalogFolderAssign,
    CatalogFolderCreate,
    CatalogFolderOut,
    CatalogFolderUpdate,
    CatalogGeojsonIngest,
    CatalogInspectOut,
    CatalogPreviewOut,
    CatalogSourceOut,
)

router = APIRouter(prefix="/admin", tags=["admin"])



# --- Public Catalog (Product Admin) ---


async def _get_source(db: AsyncSession, source_id: UUID) -> CatalogSource:
    result = await db.execute(select(CatalogSource).where(CatalogSource.id == source_id))
    item = result.scalar_one_or_none()
    if item is None:
        raise HTTPException(status_code=404, detail="Catalog source not found")
    return item


async def _warn_duplicate_public_source(
    db: AsyncSession,
    *,
    doc: dict,
    exclude_id: UUID | None,
    allow_duplicate: bool,
) -> None:
    """Soft duplicate guard — 409 warning unless the client opts in."""
    if allow_duplicate:
        return
    matches = await find_similar_sources(
        db,
        api_service_url=doc.get("apiServiceUrl"),
        web_page=doc.get("webPage"),
        source_doc=doc.get("sourceDoc"),
        exclude_id=exclude_id,
        visibility=Visibility.public,
    )
    if matches:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=duplicate_warning_detail(matches),
        )


@router.get("/catalog", response_model=list[CatalogSourceOut])
async def admin_list_catalog(
    status_filter: str | None = Query(default=None, alias="status"),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_product_admin),
) -> list[CatalogSourceOut]:
    stmt = select(CatalogSource).where(CatalogSource.visibility == Visibility.public)
    if status_filter:
        stmt = stmt.where(CatalogSource.status == status_filter.strip().lower())
    stmt = stmt.order_by(CatalogSource.updated_at.desc())
    result = await db.execute(stmt)
    return [source_to_out(i) for i in result.scalars().all()]


@router.get("/catalog/folders", response_model=list[CatalogFolderOut])
async def admin_list_catalog_folders(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_product_admin),
) -> list[CatalogFolderOut]:
    return await list_folders(db, scope="public")


@router.post(
    "/catalog/folders",
    response_model=CatalogFolderOut,
    status_code=status.HTTP_201_CREATED,
)
async def admin_create_catalog_folder(
    body: CatalogFolderCreate,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(require_product_admin),
) -> CatalogFolderOut:
    return await create_folder(
        db,
        name=body.name,
        scope="public",
        owner_id=None,
        group_id=None,
        created_by=user.id,
        parent_id=body.parentId,
    )


@router.patch("/catalog/folders/{folder_id}", response_model=CatalogFolderOut)
async def admin_patch_catalog_folder(
    folder_id: UUID,
    body: CatalogFolderUpdate,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_product_admin),
) -> CatalogFolderOut:
    folder = await get_folder(db, folder_id, scope="public")
    if body.dissolve:
        await dissolve_folder(db, folder)
        return CatalogFolderOut(
            id=folder.id,
            name=folder.name,
            parentId=folder.parent_id,
            scope="public",
            ownerId=None,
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


@router.delete("/catalog/folders/{folder_id}", status_code=status.HTTP_204_NO_CONTENT)
async def admin_delete_catalog_folder(
    folder_id: UUID,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_product_admin),
) -> None:
    folder = await get_folder(db, folder_id, scope="public")
    await dissolve_folder(db, folder)


@router.post("/catalog/folders/{folder_id}/assign")
async def admin_assign_catalog_folder(
    folder_id: UUID,
    body: CatalogFolderAssign,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_product_admin),
) -> dict:
    folder = await get_folder(db, folder_id, scope="public")
    moved = await assign_sources(db, folder, body.sourceIds)
    return {"moved": moved}


@router.post("/catalog/folders/unassign")
async def admin_unassign_catalog_folder(
    body: CatalogFolderAssign,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_product_admin),
) -> dict:
    moved = await unassign_sources(db, body.sourceIds, scope="public")
    return {"moved": moved}


@router.post("/catalog/ingest/bulk", response_model=CatalogBulkIngestResult)
async def admin_bulk_ingest(
    body: CatalogBulkIngestRequest,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_product_admin),
) -> CatalogBulkIngestResult:
    """Load from API for selected ids, study-boundary only, or all API sources. Not run on boot."""
    ensure_artifact_root()
    stmt = select(CatalogSource).where(CatalogSource.visibility == Visibility.public)
    if body.studyBoundaryOnly:
        stmt = stmt.where(CatalogSource.study_boundary.is_(True))
    elif body.allApi:
        stmt = stmt.where(
            CatalogSource.status == "published",
            CatalogSource.api_service_url.is_not(None),
        )
    elif body.sourceIds:
        stmt = stmt.where(CatalogSource.id.in_(body.sourceIds))
    else:
        raise HTTPException(
            status_code=400,
            detail="Provide sourceIds, studyBoundaryOnly=true, or allApi=true",
        )
    result = await db.execute(stmt)
    items = list(result.scalars().all())
    # Prefer study-boundary + larger feature counts (no hardcoded layer ids).
    items.sort(
        key=lambda i: (
            0 if bool(i.study_boundary) else 1,
            -int(i.feature_count or 0),
            (i.display_title or i.layer_id or ""),
        )
    )
    outs: list[CatalogSourceOut] = []
    errors: list[dict] = []
    for item in items:
        url = (item.api_service_url or "").strip()
        if not url:
            errors.append(
                {
                    "layerId": item.layer_id,
                    "code": "UPSTREAM_FETCH_FAILED",
                    "detail": "No apiServiceUrl",
                }
            )
            continue
        item.ingest_status = "ingesting"
        await db.commit()
        try:
            geojson = await fetch_arcgis_geojson(url)
            await load_features_into_postgis(db, item, geojson)
            await db.commit()
            await db.refresh(item)
            outs.append(source_to_out(item))
        except Exception as e:
            set_ingest_error(
                item,
                f"Ingest failed: {e}",
                code="UPSTREAM_FETCH_FAILED",
            )
            await db.commit()
            errors.append(
                {
                    "layerId": item.layer_id,
                    "code": "UPSTREAM_FETCH_FAILED",
                    "detail": str(e),
                }
            )
    return CatalogBulkIngestResult(results=outs, errors=errors)


@router.post("/catalog/live-refresh")
async def admin_live_refresh_due(
    limit: int = Query(default=20, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_product_admin),
) -> dict:
    """Refresh due live API sources (Tier II) and flag project clips for rematerialize.

    Intended for a cron / worker. Interval shorter than one day ⇒ live.
    """
    from app.services.live_refresh import refresh_due_batch

    return await refresh_due_batch(db, limit=limit)


@router.post("/catalog/{source_id}/live-refresh", response_model=CatalogSourceOut)
async def admin_live_refresh_one(
    source_id: UUID,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_product_admin),
) -> CatalogSourceOut:
    """Force a live re-pull for one API catalog source."""
    from app.services.live_refresh import refresh_live_source

    item = await _get_source(db, source_id)
    try:
        updated = await refresh_live_source(db, item)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Live refresh failed: {e}") from e
    return source_to_out(updated)


@router.get("/catalog/{source_id}", response_model=CatalogSourceOut)
async def admin_get_catalog(
    source_id: UUID,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_product_admin),
) -> CatalogSourceOut:
    return source_to_out(await _get_source(db, source_id))


@router.post("/catalog", response_model=CatalogSourceOut, status_code=status.HTTP_201_CREATED)
async def admin_upsert_catalog(
    body: dict,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(require_product_admin),
) -> CatalogSourceOut:
    """Upsert by layerId — accepts the full camelCase document."""
    allow_duplicate = bool(body.get("allowDuplicate"))
    try:
        doc = normalize_document(body)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e

    existing = await db.scalar(
        select(CatalogSource).where(CatalogSource.layer_id == doc["layerId"])
    )
    if existing:
        doc = preserve_staged_upload(
            existing.document,
            normalize_document({**dict(existing.document or {}), **body}),
        )
        await _warn_duplicate_public_source(
            db,
            doc=doc,
            exclude_id=existing.id,
            allow_duplicate=allow_duplicate,
        )
        await assert_catalog_title_available(
            db,
            title=str(doc.get("displayTitle") or ""),
            visibility=Visibility.public,
            exclude_id=existing.id,
        )
        apply_document_to_source(existing, doc)
        item = existing
        await sync_catalog_display_title(db, item)
    else:
        await _warn_duplicate_public_source(
            db,
            doc=doc,
            exclude_id=None,
            allow_duplicate=allow_duplicate,
        )
        await assert_catalog_title_available(
            db,
            title=str(doc.get("displayTitle") or ""),
            visibility=Visibility.public,
        )
        item = CatalogSource(
            id=uuid4(),
            visibility=Visibility.public,
            status="published",
            ingest_status="empty",
            feature_count=0,
            created_by=user.id,
        )
        apply_document_to_source(item, doc)
        if not item.status:
            item.status = "draft"
        db.add(item)

    if item.api_service_url:
        try:
            await apply_payload_hash(
                db, item, hash_api_url(item.api_service_url), kind="api"
            )
        except DuplicatePayloadError as exc:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT, detail=str(exc)
            ) from exc

    await db.commit()
    await db.refresh(item)
    return source_to_out(item)


@router.put("/catalog/{source_id}", response_model=CatalogSourceOut)
async def admin_put_catalog(
    source_id: UUID,
    body: dict,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_product_admin),
) -> CatalogSourceOut:
    item = await _get_source(db, source_id)
    allow_duplicate = bool(body.get("allowDuplicate"))
    try:
        doc = preserve_staged_upload(
            item.document,
            normalize_document({**dict(item.document or {}), **body}),
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e

    clash = await db.scalar(
        select(CatalogSource.id).where(
            CatalogSource.layer_id == doc["layerId"], CatalogSource.id != source_id
        )
    )
    if clash:
        raise HTTPException(status_code=409, detail="layerId already exists")

    await _warn_duplicate_public_source(
        db,
        doc=doc,
        exclude_id=source_id,
        allow_duplicate=allow_duplicate,
    )
    await assert_catalog_title_available(
        db,
        title=str(doc.get("displayTitle") or ""),
        visibility=Visibility.public,
        exclude_id=source_id,
    )
    apply_document_to_source(item, doc)
    if item.api_service_url:
        try:
            await apply_payload_hash(
                db, item, hash_api_url(item.api_service_url), kind="api"
            )
        except DuplicatePayloadError as exc:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT, detail=str(exc)
            ) from exc
    await sync_catalog_display_title(db, item)
    await db.commit()
    await db.refresh(item)
    return source_to_out(item)


@router.delete("/catalog/{source_id}", status_code=status.HTTP_204_NO_CONTENT)
async def admin_delete_catalog(
    source_id: UUID,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_product_admin),
) -> None:
    """Delete a catalog source and its PostGIS features.

    Features are cleared first so large CASCADE deletes do not hang the
    request; related AI / publish rows use SET NULL or CASCADE at the DB.
    """
    item = await _get_source(db, source_id)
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


@router.post("/catalog/estimate-api", response_model=CatalogApiSizeEstimateOut)
async def admin_estimate_api_size(
    body: CatalogApiSizeEstimateRequest,
    _: User = Depends(require_product_admin),
) -> CatalogApiSizeEstimateOut:
    """Probe an ArcGIS layer for feature count and estimated GeoJSON payload size."""
    try:
        estimate = await estimate_arcgis_size(body.apiServiceUrl)
    except (ValueError, RuntimeError, OSError, TimeoutError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return CatalogApiSizeEstimateOut(**estimate)


@router.post("/catalog/{source_id}/ingest/cancel")
async def admin_cancel_ingest(
    source_id: UUID,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_product_admin),
) -> JSONResponse:
    """Cancel one ingest. Returns immediately if PostGIS still holds the row."""
    item = await _get_source(db, source_id)
    payload = await begin_ingest_cancel(db, item)
    await db.commit()
    return JSONResponse(payload, status_code=202)


@router.post("/catalog/queue/stop")
async def admin_queue_stop(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_product_admin),
) -> dict:
    """Stop the queue and reset every ingesting / queued source."""
    payload = await stop_ingest_queue(db)
    payload["running"] = is_queue_running()
    return payload


@router.post("/catalog/{source_id}/ingest/api", response_model=CatalogSourceOut)
async def admin_ingest_from_api(
    source_id: UUID,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_product_admin),
) -> CatalogSourceOut:
    ensure_artifact_root()
    item = await _get_source(db, source_id)
    url = (item.api_service_url or "").strip()
    if not url:
        raise HTTPException(
            status_code=400,
            detail="apiServiceUrl is empty — use GeoJSON ingest for file sources",
        )
    clear_ingest_cancel(source_id)
    item.ingest_status = "ingesting"
    await db.commit()
    try:
        await write_ingest_progress(
            item.id,
            phase="starting",
            message="Starting ArcGIS ingest…",
        )
        if await ingest_live_image_service(db, item, url):
            await write_ingest_progress(
                item.id,
                phase="finalizing",
                message="Live raster is ready",
                percent=100,
            )
            await clear_ingest_progress(item.id)
            clear_ingest_cancel(source_id)
            await db.commit()
            await db.refresh(item)
            return source_to_out(item)

        async def _progress(**kwargs: object) -> None:
            await write_ingest_progress(item.id, **kwargs)  # type: ignore[arg-type]

        geojson = await fetch_arcgis_geojson(
            url, on_progress=_progress, source_id=source_id
        )
        await write_ingest_progress(
            item.id,
            phase="loading",
            message=(
                f"Fetched {len(geojson.get('features') or []):,} features — "
                "now writing to PostGIS (often the slowest phase)…"
            ),
            fetched=0,
            total=len(geojson.get("features") or []),
            percent=55,
        )
        await load_features_into_postgis(
            db, item, geojson, on_progress=_progress
        )
        from app.services.live_refresh import after_live_tier_ii_refresh

        if is_ingest_cancelled(source_id):
            raise IngestCancelled("Ingest cancelled")
        await after_live_tier_ii_refresh(db, item)
        if is_ingest_cancelled(source_id):
            raise IngestCancelled("Ingest cancelled")
        await clear_ingest_progress(item.id)
        clear_ingest_cancel(source_id)
        await db.commit()
    except IngestCancelled:
        await db.rollback()
        item = await _get_source(db, source_id)
        await reset_ingest_to_empty(db, item)
        await db.commit()
        await db.refresh(item)
        return source_to_out(item)
    except Exception as e:
        await db.rollback()
        item = await _get_source(db, source_id)
        await clear_partial_ingest_data(db, item)
        msg = f"Ingest failed: {e}"
        set_ingest_error(item, msg, code="UPSTREAM_FETCH_FAILED")
        await clear_ingest_progress(item.id)
        clear_ingest_cancel(source_id)
        await db.commit()
        raise HTTPException(
            status_code=502,
            detail={
                "code": "UPSTREAM_FETCH_FAILED",
                "message": msg,
                "catalogLayerId": item.layer_id,
            },
        ) from e
    await db.refresh(item)
    return source_to_out(item)


@router.post("/catalog/{source_id}/ingest/geojson", response_model=CatalogSourceOut)
async def admin_ingest_from_geojson(
    source_id: UUID,
    body: CatalogGeojsonIngest,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_product_admin),
) -> CatalogSourceOut:
    ensure_artifact_root()
    item = await _get_source(db, source_id)
    clear_ingest_cancel(source_id)
    item.ingest_status = "ingesting"
    await db.commit()
    try:
        await load_features_into_postgis(db, item, body.geojson)
        if is_ingest_cancelled(source_id):
            raise IngestCancelled("Ingest cancelled")
        clear_ingest_cancel(source_id)
        await db.commit()
    except IngestCancelled:
        await db.rollback()
        item = await _get_source(db, source_id)
        await reset_ingest_to_empty(db, item)
        await db.commit()
        await db.refresh(item)
        return source_to_out(item)
    except Exception as e:
        await db.rollback()
        item = await _get_source(db, source_id)
        await clear_partial_ingest_data(db, item)
        msg = f"Ingest failed: {e}"
        set_ingest_error(item, msg, code="GEOJSON_INGEST_FAILED")
        clear_ingest_cancel(source_id)
        await db.commit()
        raise HTTPException(status_code=400, detail=msg) from e
    await db.refresh(item)
    return source_to_out(item)


@router.post("/catalog/{source_id}/ingest/geopackage", response_model=CatalogSourceOut)
async def admin_ingest_from_geopackage(
    source_id: UUID,
    file: UploadFile = File(...),
    lat_field: str | None = Form(default=None),
    lon_field: str | None = Form(default=None),
    gdb_layer: str | None = Form(default=None),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_product_admin),
) -> CatalogSourceOut:
    item = await _get_source(db, source_id)
    cap = int(get_settings().catalog_admin_upload_max_bytes)
    fname = file.filename or "upload.gpkg"
    import tempfile
    from pathlib import Path

    suffix = Path(fname).suffix or ".bin"
    tmp = tempfile.NamedTemporaryFile(delete=False, suffix=suffix)
    tmp_path = Path(tmp.name)
    tmp.close()
    try:
        try:
            await copy_upload_to_path(file, tmp_path, max_bytes=cap)
        except ValueError as exc:
            code = 413 if "exceeds" in str(exc).lower() else 400
            raise HTTPException(status_code=code, detail=str(exc)) from exc
        clear_ingest_cancel(source_id)
        item.ingest_status = "ingesting"
        await db.commit()
        try:
            is_csv = fname.lower().endswith(".csv")
            await write_ingest_progress(
                item.id,
                phase="converting",
                message=(
                    "Converting CSV points → GeoJSON (WGS84)…"
                    if is_csv
                    else "Converting Shapefile/GeoPackage ZIP → GeoJSON (WGS84)…"
                ),
                percent=5,
            )

            async def _progress(**kwargs: object) -> None:
                await write_ingest_progress(item.id, **kwargs)  # type: ignore[arg-type]

            named = (gdb_layer or "").strip() or None
            if named:
                set_ingest_prep(item, {"gdbLayer": named})
                await db.commit()
            chosen = named or await split_unnamed_container_layers(db, item, tmp_path)
            prep = get_ingest_prep(item.document)
            split_count = int(prep.get("splitLayerCount") or 0)
            if split_count > 1 and chosen:
                await write_ingest_progress(
                    item.id,
                    phase="converting",
                    message=f"This file was split into {split_count} layers. Converting {chosen}…",
                    percent=8,
                )
            geojson = await spatial_upload_path_to_geojson(
                tmp_path,
                filename=fname,
                lat_field=lat_field,
                lon_field=lon_field,
                on_progress=_progress,
                source_id=item.id,
                gdb_layer=chosen,
            )
            feature_n = len(geojson.get("features") or [])
            await write_ingest_progress(
                item.id,
                phase="loading",
                message=(
                    f"Converted — writing {feature_n:,} features to PostGIS "
                    "(often the slowest phase)…"
                ),
                fetched=0,
                total=feature_n,
                percent=55,
            )

            await load_features_into_postgis(
                db, item, geojson, on_progress=_progress
            )
            if is_ingest_cancelled(source_id):
                raise IngestCancelled("Ingest cancelled")
            await clear_ingest_progress(item.id)
            clear_ingest_cancel(source_id)
            await db.commit()
        except IngestCancelled:
            await db.rollback()
            item = await _get_source(db, source_id)
            await reset_ingest_to_empty(db, item)
            await db.commit()
            await db.refresh(item)
            return source_to_out(item)
        except Exception as exc:
            await db.rollback()
            item = await _get_source(db, source_id)
            await clear_partial_ingest_data(db, item)
            msg = (
                f"Spatial file ingest failed during conversion or PostGIS load: {exc}"
            )
            set_ingest_error(item, msg, code="GEOPACKAGE_INGEST_FAILED")
            await clear_ingest_progress(item.id)
            clear_ingest_cancel(source_id)
            await db.commit()
            raise HTTPException(status_code=400, detail=msg) from exc
        await db.refresh(item)
        return source_to_out(item)
    finally:
        tmp_path.unlink(missing_ok=True)


@router.get("/catalog/{source_id}/preview", response_model=CatalogPreviewOut)
async def admin_preview_catalog(
    source_id: UUID,
    limit: int = Query(default=5, ge=1, le=50),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_product_admin),
) -> CatalogPreviewOut:
    item = await _get_source(db, source_id)
    feats = await preview_features(db, item.id, limit=limit)
    return CatalogPreviewOut(
        features=feats,
        featureCount=int(item.feature_count or 0),
        ingestStatus=item.ingest_status,
        bbox=list(item.bbox) if item.bbox else None,
    )


@router.get("/catalog/{source_id}/inspect", response_model=CatalogInspectOut)
async def admin_inspect_catalog(
    source_id: UUID,
    limit: int = Query(default=200, ge=1, le=500),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_product_admin),
) -> CatalogInspectOut:
    item = await _get_source(db, source_id)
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
                CatalogFieldDef(name=c, alias=c, type="string")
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


@router.delete("/catalog/{source_id}/features", response_model=CatalogSourceOut)
async def admin_clear_features(
    source_id: UUID,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_product_admin),
) -> CatalogSourceOut:
    item = await _get_source(db, source_id)
    await clear_features(db, item.id)
    item.feature_count = 0
    item.bbox = None
    item.ingest_status = "empty"
    doc = dict(item.document or {})
    for key in ("storageBytes", "artifactBytes", "postgisBytes"):
        doc.pop(key, None)
    item.document = doc
    dismiss_ingest_error(item)
    await db.commit()
    await db.refresh(item)
    return source_to_out(item)


@router.post("/catalog/{source_id}/dismiss-error", response_model=CatalogSourceOut)
async def admin_dismiss_ingest_error(
    source_id: UUID,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_product_admin),
) -> CatalogSourceOut:
    """Clear stored ingest error and reset status so the row is actionable again."""
    item = await _get_source(db, source_id)
    dismiss_ingest_error(item)
    await db.commit()
    await db.refresh(item)
    return source_to_out(item)


@router.post(
    "/catalog/{source_id}/ingest-prep/upload",
    response_model=CatalogSourceOut,
)
async def admin_ingest_prep_upload(
    source_id: UUID,
    file: UploadFile = File(...),
    gdb_layer: str | None = Form(default=None),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_product_admin),
) -> CatalogSourceOut:
    """Stage a Shapefile ZIP / GeoPackage / GeoJSON / CSV for later queue or Ingest now."""
    item = await _get_source(db, source_id)
    try:
        await store_pending_upload_stream(
            item,
            filename=file.filename or "upload.bin",
            upload=file,
            db=db,
            max_bytes=int(get_settings().catalog_admin_upload_max_bytes),
            gdb_layer=gdb_layer,
        )
    except DuplicatePayloadError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=str(exc)
        ) from exc
    except ValueError as exc:
        code = 413 if "exceeds" in str(exc).lower() else 400
        raise HTTPException(status_code=code, detail=str(exc)) from exc
    await db.commit()
    await db.refresh(item)
    return source_to_out(item)


@router.post(
    "/catalog/{source_id}/ingest-prep/run",
    response_model=CatalogSourceOut,
    status_code=202,
)
async def admin_ingest_prep_run(
    source_id: UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(require_product_admin),
) -> CatalogSourceOut:
    """Start Stage 1 AI → ingest → Stage 2 AI in the background; poll the source for %.

    Returns 202 immediately so the Next.js BFF / browser do not time out on large
    GeoPackage / Shapefile / API loads. Progress lives on document.ingestProgress.
    """
    item = await _get_source(db, source_id)
    if is_pipeline_job_running(source_id) or item.ingest_status == "ingesting":
        return source_to_out(item)
    if is_any_pipeline_running():
        await enqueue_sources(db, [source_id])
        await maybe_start_next_queued(user.id)
        await db.refresh(item)
        return source_to_out(item)

    clear_ingest_cancel(source_id)
    item.ingest_status = "ingesting"
    await db.commit()
    await db.refresh(item)
    await write_ingest_progress(
        item.id,
        phase="starting",
        message="Queued — converting / fetching will start shortly…",
        percent=1,
    )
    await db.refresh(item)

    started = await start_ingest_pipeline_background(
        item.id, user.id, from_queue=False
    )
    if not started:
        await db.refresh(item)
        return source_to_out(item)
    await db.refresh(item)
    return source_to_out(item)


@router.post("/catalog/queue/enqueue")
async def admin_queue_enqueue(
    body: dict,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(require_product_admin),
) -> dict:
    """Mark sources as queued for sequential Run queue."""
    raw_ids = body.get("sourceIds") or []
    if not isinstance(raw_ids, list) or not raw_ids:
        raise HTTPException(status_code=400, detail="sourceIds required")
    ids: list[UUID] = []
    for value in raw_ids:
        try:
            ids.append(UUID(str(value)))
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="Invalid source id") from exc
    items = await enqueue_sources(db, ids)
    await maybe_start_next_queued(user.id)
    return {
        "ok": True,
        "count": len(items),
        "sources": [source_to_out(item) for item in items],
    }


@router.post("/catalog/queue/kick")
async def admin_queue_kick(
    user: User = Depends(require_product_admin),
) -> dict:
    """Start the next queued source when nothing is ingesting.

    Covers the case where a job finished before the next row was marked queued.
    """
    if is_any_pipeline_running() or is_queue_running():
        return {"ok": True, "started": False}
    await maybe_start_next_queued(user.id)
    return {"ok": True, "started": True}


@router.post("/catalog/queue/run")
async def admin_queue_run(
    body: dict | None = None,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(require_product_admin),
) -> dict:
    """Run queued sources sequentially (metadata → ingest → fields). Continues on error."""
    body = body or {}
    raw_ids = body.get("sourceIds")
    ids: list[UUID] | None = None
    if isinstance(raw_ids, list) and raw_ids:
        ids = []
        for value in raw_ids:
            try:
                ids.append(UUID(str(value)))
            except ValueError as exc:
                raise HTTPException(status_code=400, detail="Invalid source id") from exc
    if is_queue_running():
        raise HTTPException(status_code=409, detail="Queue is already running")
    return await run_queue(db, user, source_ids=ids)


@router.post(
    "/catalog/{source_id}/ai/run-fields",
    response_model=CatalogSourceOut,
)
async def admin_run_fields_ai(
    source_id: UUID,
    body: dict | None = None,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(require_product_admin),
) -> CatalogSourceOut:
    """Re-run Stage 2 AI (aliases & descriptions) on an ingested source."""
    item = await _get_source(db, source_id)
    payload = body if isinstance(body, dict) else {}
    dictionary = payload.get("fieldDictionary")
    if dictionary is not None and not isinstance(dictionary, str):
        raise HTTPException(status_code=400, detail="fieldDictionary must be a string")
    try:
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


@router.patch("/catalog/{source_id}/ingest-prep", response_model=CatalogSourceOut)
async def admin_patch_ingest_prep(
    source_id: UUID,
    body: dict,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_product_admin),
) -> CatalogSourceOut:
    """Update saved Stage 1/2 texts and queue flags without full document replace."""
    item = await _get_source(db, source_id)
    patch: dict = {}
    for key in (
        "metadataNotes",
        "fieldDictionary",
        "queueStatus",
        "queueOrder",
        "stage",
        "csvLatField",
        "csvLonField",
        "csvColumns",
    ):
        if key in body:
            patch[key] = body[key]
    if patch:
        set_ingest_prep(item, patch)
        await db.commit()
        await db.refresh(item)
    return source_to_out(item)
