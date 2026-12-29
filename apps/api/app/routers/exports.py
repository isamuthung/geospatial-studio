"""Server-backed Exports asset library and publication lifecycle."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Response, UploadFile
from sqlalchemy import and_, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload
from sqlalchemy.orm.attributes import flag_modified

from app.auth import get_current_user
from app.db import get_db
from app.models import (
    ExportAsset,
    ExportFile,
    ExportPublication,
    ExportPublicationVersion,
    Project,
    User,
)
from app.services.export_index import sync_export_assets
from app.services.project_access import (
    group_project_ids_for_member,
    shared_project_ids,
    user_can_access_project,
)
from app.services.artifact_storage import get_artifact_storage
from app.services.export_publications import (
    get_owned_publication,
    publication_path,
    publish_document,
    replace_collection_items,
    rotate_capability_key,
    set_offline,
)

router = APIRouter(prefix="/exports", tags=["exports"])


def _asset_out(row: ExportAsset, project_name: str) -> dict[str, Any]:
    return {
        "id": str(row.id),
        "projectId": str(row.project_id),
        "projectName": project_name,
        "tabId": row.tab_id,
        "tabTitle": (row.metadata_json or {}).get("tabTitle"),
        "blockId": row.source_block_id,
        "kind": row.asset_type,
        "title": row.title,
        "description": row.description,
        "state": (row.metadata_json or {}).get("workspaceState", "open"),
        "active": row.active,
        "createdAt": row.created_at,
        "updatedAt": row.source_modified_at,
        "metadata": row.metadata_json or {},
    }


def _find_workspace_block(
    snapshot: dict[str, Any],
    *,
    tab_id: str,
    block_id: str,
    asset_type: str,
) -> dict[str, Any] | None:
    """Locate a map/chart/table block inside a workspace snapshot."""
    for key in ("tabs", "libraryTabs"):
        tabs = snapshot.get(key)
        if not isinstance(tabs, list):
            continue
        for tab in tabs:
            if not isinstance(tab, dict) or str(tab.get("id") or "") != tab_id:
                continue
            if asset_type == "map":
                for block in tab.get("mapBlocks") or []:
                    if isinstance(block, dict) and str(block.get("id") or "") == block_id:
                        return block
            else:
                for block in tab.get("otherBlocks") or []:
                    if not isinstance(block, dict):
                        continue
                    if str(block.get("id") or "") != block_id:
                        continue
                    if str(block.get("type") or "") == asset_type:
                        return block
    return None


def _publication_out(
    row: ExportPublication,
    version: ExportPublicationVersion | None = None,
    *,
    version_number: int | None = None,
    include_document: bool = True,
) -> dict[str, Any]:
    metadata = row.metadata_json or {}
    resolved_version = (
        version.version_number if version is not None else version_number
    )
    return {
        "id": str(row.id),
        "kind": row.kind,
        "slug": row.slug,
        "title": row.title,
        "description": row.description,
        "author": row.author,
        "status": row.status,
        "visibility": row.visibility,
        "requireSiSignIn": row.require_si_sign_in,
        "showInSearch": row.show_in_search,
        "sourceAssetId": str(row.source_asset_id) if row.source_asset_id else None,
        "projectId": metadata.get("projectId") or metadata.get("legacyProjectId"),
        "projectName": metadata.get("projectName") or metadata.get("legacyProjectName"),
        "publishedAt": row.published_at,
        "offlineAt": row.offline_at,
        "createdAt": row.created_at,
        "updatedAt": row.updated_at,
        "path": publication_path(row),
        "version": resolved_version,
        "document": version.document if version is not None and include_document else None,
        "metadata": metadata,
    }


async def _publication_out_after_commit(
    db: AsyncSession,
    row: ExportPublication,
    version: ExportPublicationVersion | None = None,
) -> dict[str, Any]:
    """Commit expires server onupdate cols; refresh before reading them.

    Same MissingGreenlet trap as maps publish — see published_maps.publish_map.
    """
    await db.refresh(row)
    if version is not None:
        await db.refresh(version)
    return _publication_out(row, version)


async def _ensure_index(db: AsyncSession, user: User) -> None:
    has_assets = await db.scalar(
        select(ExportAsset.id).where(ExportAsset.owner_id == user.id).limit(1)
    )
    if has_assets:
        return
    projects = (
        await db.scalars(
            select(Project)
            .where(Project.owner_id == user.id)
            .options(selectinload(Project.workspace_state))
        )
    ).all()
    for project in projects:
        state = project.workspace_state
        snapshot = state.snapshot if state and isinstance(state.snapshot, dict) else {}
        await sync_export_assets(db, project, snapshot)


@router.get("/library/{asset_id}/content")
async def export_asset_content(
    asset_id: UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    """Resolve an export asset to its live workspace block snapshot.

    Used by Docs / Storymap Search From Exports. Owner or Group member of the
    source project may read the block — not personal libraries of other users.
    """
    row = await db.get(ExportAsset, asset_id)
    if row is None:
        raise HTTPException(status_code=404, detail="Asset not found")
    if row.asset_type not in {"map", "chart", "table"}:
        raise HTTPException(status_code=400, detail="Asset type is not embeddable")

    project = (
        await db.scalars(
            select(Project)
            .where(Project.id == row.project_id)
            .options(selectinload(Project.workspace_state))
        )
    ).first()
    if project is None or not await user_can_access_project(db, project, user):
        raise HTTPException(status_code=404, detail="Project not found")

    state = project.workspace_state
    snapshot = state.snapshot if state and isinstance(state.snapshot, dict) else {}
    block = _find_workspace_block(
        snapshot,
        tab_id=row.tab_id,
        block_id=row.source_block_id,
        asset_type=row.asset_type,
    )
    if block is None:
        raise HTTPException(
            status_code=404,
            detail="Asset block is no longer in the project workspace",
        )

    return {
        **_asset_out(row, project.name),
        "snapshot": {"asset": block},
    }


@router.get("/library")
async def exports_library(
    project_id: UUID | None = Query(default=None, alias="projectId"),
    group_id: UUID | None = Query(default=None, alias="groupId"),
    asset_type: str | None = Query(default=None, alias="type"),
    status: str | None = None,
    visibility: str | None = None,
    q: str | None = None,
    include_inactive: bool = Query(default=False, alias="includeInactive"),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    """Account Exports catalog.

    List responses are metadata-only: publication ``document`` payloads are omitted
    so the Home list stays fast. Fetch ``GET /exports/publications/{id}`` when a
    manage/publish action needs the full snapshot.

    ``groupId`` scopes the catalog to projects in that Group. Without it, the
    list is the user's own work that is not in a collaboration Group.
    """
    await _ensure_index(db, user)
    group_ids: list[UUID] | None = None
    personal_group_ids: list[UUID] = []
    if group_id is not None:
        group_ids = await group_project_ids_for_member(db, user.id, group_id)
    else:
        personal_group_ids = await shared_project_ids(db, user.id)

    want_assets = True
    want_publications = True
    want_files = True
    design_kinds = {"frame", "docs", "presentation"}
    if asset_type in {"published_map", "hosted_layer"}:
        want_assets = False
        want_files = False
    elif asset_type == "collection":
        # Collections list + map assets for New Collection draft picks.
        want_files = False
    elif asset_type == "file":
        want_assets = False
        want_publications = False
    elif asset_type == "design":
        want_publications = False
        want_files = False
    elif asset_type in design_kinds | {
        "map",
        "chart",
        "table",
        "figure",
        "visual_asset",
    }:
        want_publications = False
        want_files = False

    assets: list[dict[str, Any]] = []
    if want_assets and not (group_ids is not None and not group_ids):
        if group_ids is not None:
            asset_scope = [ExportAsset.project_id.in_(group_ids)]
        else:
            owned = ExportAsset.owner_id == user.id
            if personal_group_ids:
                owned = and_(
                    owned, ExportAsset.project_id.notin_(personal_group_ids)
                )
            asset_scope = [owned]
        asset_stmt = (
            select(ExportAsset, Project.name)
            .join(Project, Project.id == ExportAsset.project_id)
            .where(or_(*asset_scope))
        )
        if not include_inactive:
            asset_stmt = asset_stmt.where(ExportAsset.active.is_(True))
        if project_id:
            asset_stmt = asset_stmt.where(ExportAsset.project_id == project_id)
        if asset_type == "design":
            asset_stmt = asset_stmt.where(ExportAsset.asset_type.in_(sorted(design_kinds)))
        elif asset_type == "collection":
            asset_stmt = asset_stmt.where(ExportAsset.asset_type == "map")
        elif asset_type and asset_type not in {
            "published_map",
            "hosted_layer",
            "file",
        }:
            asset_stmt = asset_stmt.where(ExportAsset.asset_type == asset_type)
        if q:
            asset_stmt = asset_stmt.where(ExportAsset.title.ilike(f"%{q.strip()}%"))
        asset_rows = (
            await db.execute(asset_stmt.order_by(ExportAsset.source_modified_at.desc()))
        ).all()
        assets = [_asset_out(asset, project_name) for asset, project_name in asset_rows]

    pub_out: list[dict[str, Any]] = []
    if want_publications and not (group_ids is not None and not group_ids):
        if group_ids is not None:
            pub_scope = [
                ExportPublication.metadata_json["projectId"].astext.in_(
                    [str(i) for i in group_ids]
                )
            ]
        else:
            owned_pub = ExportPublication.owner_id == user.id
            if personal_group_ids:
                project_key = ExportPublication.metadata_json["projectId"].astext
                owned_pub = and_(
                    owned_pub,
                    or_(
                        project_key.is_(None),
                        project_key.notin_([str(i) for i in personal_group_ids]),
                    ),
                )
            pub_scope = [owned_pub]
        pub_stmt = select(ExportPublication).where(or_(*pub_scope))
        if status:
            pub_stmt = pub_stmt.where(ExportPublication.status == status)
        if visibility:
            pub_stmt = pub_stmt.where(ExportPublication.visibility == visibility)
        if asset_type in {"published_map", "map"}:
            pub_stmt = pub_stmt.where(ExportPublication.kind == "map")
        elif asset_type in {"collection", "hosted_layer"}:
            pub_stmt = pub_stmt.where(ExportPublication.kind == asset_type)
        if project_id:
            pub_stmt = pub_stmt.where(
                or_(
                    ExportPublication.metadata_json["projectId"].astext == str(project_id),
                    ExportPublication.metadata_json["legacyProjectId"].astext
                    == str(project_id),
                )
            )
        if q:
            pub_stmt = pub_stmt.where(ExportPublication.title.ilike(f"%{q.strip()}%"))
        publications = (
            await db.scalars(pub_stmt.order_by(ExportPublication.updated_at.desc()))
        ).all()
        version_ids = [p.current_version_id for p in publications if p.current_version_id]
        version_numbers: dict[Any, int] = {}
        if version_ids:
            version_rows = (
                await db.execute(
                    select(
                        ExportPublicationVersion.id,
                        ExportPublicationVersion.version_number,
                    ).where(ExportPublicationVersion.id.in_(version_ids))
                )
            ).all()
            version_numbers = {row_id: number for row_id, number in version_rows}
        pub_out = [
            _publication_out(
                p,
                version_number=version_numbers.get(p.current_version_id)
                if p.current_version_id
                else None,
                include_document=False,
            )
            for p in publications
        ]

    files_out: list[dict[str, Any]] = []
    if want_files and not (group_ids is not None and not group_ids):
        if group_ids is not None:
            file_scope = [ExportFile.project_id.in_(group_ids)]
        else:
            owned_file = ExportFile.owner_id == user.id
            if personal_group_ids:
                owned_file = and_(
                    owned_file,
                    or_(
                        ExportFile.project_id.is_(None),
                        ExportFile.project_id.notin_(personal_group_ids),
                    ),
                )
            file_scope = [owned_file]
        file_stmt = select(ExportFile).where(or_(*file_scope))
        if project_id:
            file_stmt = file_stmt.where(ExportFile.project_id == project_id)
        if q:
            file_stmt = file_stmt.where(ExportFile.filename.ilike(f"%{q.strip()}%"))
        files = (await db.scalars(file_stmt.order_by(ExportFile.created_at.desc()))).all()
        files_out = [
            {
                "id": str(file.id),
                "projectId": str(file.project_id) if file.project_id else None,
                "sourceAssetId": str(file.source_asset_id) if file.source_asset_id else None,
                "filename": file.filename,
                "contentType": file.content_type,
                "byteSize": file.byte_size,
                "checksum": file.checksum,
                "storageBackend": file.storage_backend,
                "createdAt": file.created_at,
                "metadata": file.metadata_json or {},
            }
            for file in files
        ]

    if group_ids is not None:
        project_stmt = (
            select(Project.id, Project.name)
            .where(Project.id.in_(group_ids), Project.archived_at.is_(None))
            .order_by(Project.name)
        )
    else:
        project_stmt = select(Project.id, Project.name).where(
            Project.owner_id == user.id, Project.archived_at.is_(None)
        )
        if personal_group_ids:
            project_stmt = project_stmt.where(Project.id.notin_(personal_group_ids))
        project_stmt = project_stmt.order_by(Project.name)
    projects = (await db.execute(project_stmt)).all()

    maps = [p for p in pub_out if p["kind"] == "map"]
    collections = [p for p in pub_out if p["kind"] == "collection"]
    hosted = [p for p in pub_out if p["kind"] == "hosted_layer"]
    return {
        "projects": [{"id": str(project_id), "name": name} for project_id, name in projects],
        "assets": assets,
        "publications": pub_out,
        "publishedMaps": maps,
        "collections": collections,
        "hostedLayers": hosted,
        "files": files_out,
    }


@router.get("/publications/{publication_id}")
async def publication_detail(
    publication_id: UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    row = await get_owned_publication(db, publication_id, user)
    version = await db.get(ExportPublicationVersion, row.current_version_id) if row.current_version_id else None
    return _publication_out(row, version)


@router.post("/publications/{kind}/{slug}/publish")
async def publish(
    kind: str,
    slug: str,
    body: dict[str, Any],
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    document = body.get("document")
    if not isinstance(document, dict):
        raise HTTPException(status_code=400, detail="document is required")
    source_asset_id = body.get("sourceAssetId")
    source_uuid = UUID(str(source_asset_id)) if source_asset_id else None
    metadata = body.get("metadata") if isinstance(body.get("metadata"), dict) else {}
    for key in ("projectId", "projectName"):
        if body.get(key) is not None:
            metadata[key] = str(body[key])
    row, version = await publish_document(
        db,
        user=user,
        kind=kind,
        slug=slug,
        document=document,
        source_asset_id=source_uuid,
        metadata=metadata,
    )
    if kind == "collection":
        resolved: list[
            tuple[ExportPublication, ExportPublicationVersion, str | None]
        ] = []
        for item in body.get("items") or []:
            if not isinstance(item, dict) or not item.get("publicationId"):
                continue
            map_row = await get_owned_publication(
                db, UUID(str(item["publicationId"])), user
            )
            if map_row.kind != "map" or not map_row.current_version_id:
                raise HTTPException(status_code=400, detail="Collection items must be published maps")
            map_version = await db.get(
                ExportPublicationVersion, map_row.current_version_id
            )
            if map_version:
                resolved.append((map_row, map_version, item.get("title")))
        await replace_collection_items(db, row, resolved)
    await db.commit()
    return await _publication_out_after_commit(db, row, version)


@router.post("/collections/{slug}/publish")
async def publish_collection(
    slug: str,
    body: dict[str, Any],
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    document = body.get("document")
    if not isinstance(document, dict):
        raise HTTPException(status_code=400, detail="document is required")
    resolved: list[tuple[ExportPublication, ExportPublicationVersion, str | None]] = []
    for item in body.get("items") or []:
        if not isinstance(item, dict):
            continue
        map_pub: ExportPublication | None = None
        map_version: ExportPublicationVersion | None = None
        if item.get("publicationId"):
            map_pub = await get_owned_publication(db, UUID(str(item["publicationId"])), user)
            if map_pub.kind != "map":
                raise HTTPException(status_code=400, detail="Collection items must be maps")
            map_version = (
                await db.get(ExportPublicationVersion, map_pub.current_version_id)
                if map_pub.current_version_id
                else None
            )
        elif isinstance(item.get("document"), dict):
            map_slug = str(item.get("slug") or "")
            map_pub, map_version = await publish_document(
                db,
                user=user,
                kind="map",
                slug=map_slug,
                document=item["document"],
                source_asset_id=(
                    UUID(str(item["sourceAssetId"])) if item.get("sourceAssetId") else None
                ),
                metadata=(
                    item.get("metadata") if isinstance(item.get("metadata"), dict) else {}
                ),
            )
        if map_pub and map_version:
            resolved.append((map_pub, map_version, item.get("title")))
    row, version = await publish_document(
        db,
        user=user,
        kind="collection",
        slug=slug,
        document=document,
        metadata=body.get("metadata") if isinstance(body.get("metadata"), dict) else {},
    )
    await replace_collection_items(db, row, resolved)
    await db.commit()
    out = await _publication_out_after_commit(db, row, version)
    out["itemCount"] = len(resolved)
    return out


@router.patch("/publications/{publication_id}")
async def update_publication(
    publication_id: UUID,
    body: dict[str, Any],
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    row = await get_owned_publication(db, publication_id, user)
    if "title" in body:
        row.title = str(body["title"] or row.title)[:300]
    if "description" in body:
        row.description = str(body["description"])[:4000] if body["description"] else None
    if "visibility" in body:
        value = str(body["visibility"])
        if value not in {"private", "unlisted", "public"}:
            raise HTTPException(status_code=400, detail="Invalid visibility")
        row.visibility = value
    if "requireSiSignIn" in body:
        row.require_si_sign_in = bool(body["requireSiSignIn"]) and row.visibility == "unlisted"
    if "showInSearch" in body:
        row.show_in_search = bool(body["showInSearch"]) and row.visibility == "public"
    if "author" in body:
        row.author = str(body["author"])[:200] if body["author"] else None
    version = (
        await db.get(ExportPublicationVersion, row.current_version_id)
        if row.current_version_id
        else None
    )
    if "document" in body and isinstance(body["document"], dict) and version is not None:
        incoming = body["document"]
        doc = dict(version.document or {})
        for key in ("title", "description", "viewer", "keepLive", "branding", "author"):
            if key in incoming:
                doc[key] = incoming[key]
        if isinstance(incoming.get("items"), list):
            # Allow title overrides + reorder; keep map slug/version identity.
            prev_by_slug = {
                str(it.get("mapSlug")): it
                for it in (doc.get("items") or [])
                if isinstance(it, dict) and it.get("mapSlug")
            }
            next_items: list[Any] = []
            for it in incoming["items"]:
                if not isinstance(it, dict) or not it.get("mapSlug"):
                    continue
                slug = str(it["mapSlug"])
                base = dict(prev_by_slug.get(slug) or {})
                base["mapSlug"] = slug
                if "mapVersion" in it:
                    base["mapVersion"] = it["mapVersion"]
                if "title" in it:
                    base["title"] = str(it["title"] or "")[:300]
                if "sourceMapBlockId" in it:
                    base["sourceMapBlockId"] = it["sourceMapBlockId"]
                if not base.get("title") and prev_by_slug.get(slug):
                    base["title"] = str(prev_by_slug[slug].get("title") or slug)
                next_items.append(base)
            if next_items:
                doc["items"] = next_items
        if isinstance(incoming.get("overlays"), list):
            patch_by_id = {
                str(ov.get("id")): ov
                for ov in incoming["overlays"]
                if isinstance(ov, dict) and ov.get("id")
            }
            next_overlays: list[Any] = []
            for ov in doc.get("overlays") or []:
                if not isinstance(ov, dict):
                    continue
                patch = patch_by_id.get(str(ov.get("id")))
                if not patch:
                    next_overlays.append(ov)
                    continue
                merged = dict(ov)
                if "title" in patch:
                    merged["title"] = patch["title"]
                if "description" in patch:
                    merged["description"] = patch["description"]
                if "visible" in patch:
                    merged["visible"] = patch["visible"]
                if "inspect" in patch and isinstance(patch["inspect"], dict):
                    prev = (
                        dict(merged["inspect"])
                        if isinstance(merged.get("inspect"), dict)
                        else {}
                    )
                    merged["inspect"] = {**prev, **patch["inspect"]}
                next_overlays.append(merged)
            doc["overlays"] = next_overlays
        if "title" in incoming and incoming["title"]:
            row.title = str(incoming["title"])[:300]
        if "description" in incoming:
            row.description = (
                str(incoming["description"])[:4000] if incoming["description"] else None
            )
        version.document = doc
        flag_modified(version, "document")
    row.updated_at = datetime.now(timezone.utc)
    await db.commit()
    if version is not None:
        await db.refresh(version)
    await db.refresh(row)
    return _publication_out(row, version)


@router.post("/publications/{publication_id}/offline")
async def take_offline(
    publication_id: UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    row = await get_owned_publication(db, publication_id, user)
    await set_offline(db, row, True)
    await db.commit()
    return await _publication_out_after_commit(db, row)


@router.post("/publications/{publication_id}/restore")
async def restore_publication(
    publication_id: UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    row = await get_owned_publication(db, publication_id, user)
    await set_offline(db, row, False)
    await db.commit()
    return await _publication_out_after_commit(db, row)


@router.post("/publications/{publication_id}/rotate-link")
async def rotate_link(
    publication_id: UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    row = await get_owned_publication(db, publication_id, user)
    key = await rotate_capability_key(db, row)
    await db.commit()
    return {"capabilityKey": key, "path": publication_path(row)}


@router.delete("/publications/{publication_id}", status_code=204)
async def delete_publication(
    publication_id: UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> None:
    row = await get_owned_publication(db, publication_id, user)
    await db.delete(row)
    await db.commit()


@router.post("/files")
async def register_export_file(
    artifact: UploadFile = File(...),
    project_id: UUID | None = Form(default=None, alias="projectId"),
    source_asset_id: UUID | None = Form(default=None, alias="sourceAssetId"),
    workflow_id: str | None = Form(default=None, alias="workflowId"),
    workflow_name: str | None = Form(default=None, alias="workflowName"),
    kind: str | None = Form(default=None),
    run_id: str | None = Form(default=None, alias="runId"),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    if project_id:
        project = await db.get(Project, project_id)
        if project is None or not await user_can_access_project(db, project, user):
            raise HTTPException(status_code=404, detail="Project not found")
    if source_asset_id:
        owned_asset = await db.scalar(
            select(ExportAsset.id).where(
                ExportAsset.id == source_asset_id,
                ExportAsset.owner_id == user.id,
            )
        )
        if not owned_asset:
            raise HTTPException(status_code=404, detail="Source asset not found")
    data = await artifact.read()
    if len(data) > 250 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Export file exceeds 250 MB")
    import hashlib

    file_id = uuid4()
    safe_name = "".join(
        char if char.isalnum() or char in "._-" else "_"
        for char in (artifact.filename or "export.bin")
    )[:240]
    object_key = f"{user.id}/{file_id}/{safe_name}"
    storage = get_artifact_storage()
    content_type = artifact.content_type or "application/octet-stream"
    await storage.put(object_key, data, content_type)
    row = ExportFile(
        id=file_id,
        owner_id=user.id,
        project_id=project_id,
        source_asset_id=source_asset_id,
        filename=safe_name,
        content_type=content_type,
        storage_backend=storage.backend,
        object_key=object_key,
        checksum=hashlib.sha256(data).hexdigest(),
        byte_size=len(data),
        metadata_json=_file_metadata(workflow_id, workflow_name, kind, run_id),
    )
    db.add(row)
    await db.commit()
    return {
        "id": str(row.id),
        "filename": row.filename,
        "byteSize": row.byte_size,
        "checksum": row.checksum,
        "downloadPath": f"/exports/files/{row.id}/download",
    }


def _file_metadata(
    workflow_id: str | None,
    workflow_name: str | None,
    kind: str | None,
    run_id: str | None,
) -> dict[str, Any]:
    meta: dict[str, Any] = {}
    if isinstance(workflow_id, str) and workflow_id.strip():
        meta["workflowId"] = workflow_id.strip()[:40]
    if isinstance(workflow_name, str) and workflow_name.strip():
        meta["workflowName"] = workflow_name.strip()[:200]
    if isinstance(kind, str) and kind.strip():
        meta["kind"] = kind.strip()[:40]
    if isinstance(run_id, str) and run_id.strip():
        meta["runId"] = run_id.strip()[:80]
    return meta


async def _accessible_file(
    db: AsyncSession, file_id: UUID, user: User
) -> ExportFile:
    row = await db.get(ExportFile, file_id)
    if row is None:
        raise HTTPException(status_code=404, detail="Export file not found")
    if row.owner_id == user.id:
        return row
    if row.project_id:
        shared = await shared_project_ids(db, user.id)
        if row.project_id in shared:
            return row
    raise HTTPException(status_code=403, detail="Not allowed")


async def _owned_file(
    db: AsyncSession, file_id: UUID, user: User
) -> ExportFile:
    row = await db.get(ExportFile, file_id)
    if row is None:
        raise HTTPException(status_code=404, detail="Export file not found")
    if row.owner_id != user.id:
        raise HTTPException(status_code=403, detail="Not allowed")
    return row


@router.get("/files/{file_id}/download")
async def download_export_file(
    file_id: UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> Response:
    row = await _accessible_file(db, file_id, user)
    data = await get_artifact_storage().get(row.object_key)
    return Response(
        data,
        media_type=row.content_type,
        headers={
            "Content-Disposition": f'attachment; filename="{row.filename}"',
            "ETag": f'"{row.checksum}"',
        },
    )


@router.delete("/files/{file_id}", status_code=204)
async def remove_export_file(
    file_id: UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> None:
    row = await _owned_file(db, file_id, user)
    await get_artifact_storage().delete(row.object_key)
    await db.delete(row)
    await db.commit()
