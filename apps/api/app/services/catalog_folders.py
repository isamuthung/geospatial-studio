"""Nested catalog folders for public, private, and group geospatial layers."""

from __future__ import annotations

from datetime import UTC, datetime
from uuid import UUID, uuid4

from fastapi import HTTPException, status
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import CatalogFolder, CatalogSource
from app.services.unique_names import FOLDER_NAME_TAKEN, same_label
from app.schemas import CatalogFolderOut

MAX_FOLDER_DEPTH = 1
FOLDER_SCOPES = frozenset({"public", "private", "group"})
ASSIGN_BATCH = 200


def visibility_value(src: CatalogSource) -> str:
    raw = src.visibility
    return raw.value if hasattr(raw, "value") else str(raw)


def _same_id(left: UUID | None, right: UUID | None) -> bool:
    if left is None or right is None:
        return False
    return str(left) == str(right)


def folder_scope_owner_valid(
    *,
    scope: str,
    owner_id: UUID | None,
    group_id: UUID | None,
) -> bool:
    if scope == "public":
        return owner_id is None and group_id is None
    if scope == "private":
        return owner_id is not None and group_id is None
    if scope == "group":
        return group_id is not None and owner_id is None
    return False


def parent_matches_scope(
    parent: CatalogFolder,
    *,
    scope: str,
    owner_id: UUID | None,
    group_id: UUID | None,
) -> bool:
    return (
        parent.scope == scope
        and parent.owner_id == owner_id
        and parent.group_id == group_id
    )


def depth_from_parent_map(
    folder_id: UUID | None,
    parent_of: dict[UUID, UUID | None],
) -> int:
    """Root folders are depth 1. Missing / cyclic chains stop at MAX_FOLDER_DEPTH + 1."""
    if folder_id is None:
        return 0
    depth = 1
    seen: set[UUID] = set()
    current: UUID | None = folder_id
    while current is not None:
        if current in seen:
            return MAX_FOLDER_DEPTH + 1
        seen.add(current)
        parent = parent_of.get(current)
        if parent is None:
            break
        depth += 1
        if depth > MAX_FOLDER_DEPTH:
            return depth
        current = parent
    return depth


def descendant_ids(
    root_id: UUID,
    children_of: dict[UUID | None, list[UUID]],
) -> set[UUID]:
    """`root_id` plus every nested child."""
    out: set[UUID] = {root_id}
    stack = [root_id]
    while stack:
        current = stack.pop()
        for child in children_of.get(current, []):
            if child not in out:
                out.add(child)
                stack.append(child)
    return out


def source_fits_folder(src: CatalogSource, folder: CatalogFolder) -> bool:
    vis = visibility_value(src)
    if folder.scope == "public":
        return vis == "public"
    if folder.scope == "private":
        return vis == "private" and _same_id(src.created_by, folder.owner_id)
    if folder.scope == "group":
        return vis == "group" and _same_id(src.group_id, folder.group_id)
    return False


def folder_to_out(folder: CatalogFolder, *, layer_count: int = 0) -> CatalogFolderOut:
    parent_of = {folder.id: folder.parent_id}
    return CatalogFolderOut(
        id=folder.id,
        name=folder.name,
        parentId=folder.parent_id,
        scope=folder.scope,  # type: ignore[arg-type]
        ownerId=folder.owner_id,
        groupId=folder.group_id,
        archivedAt=folder.archived_at,
        layerCount=layer_count,
        depth=depth_from_parent_map(folder.id, parent_of),
        createdAt=folder.created_at,
        updatedAt=folder.updated_at,
    )


async def _load_scope_folders(
    db: AsyncSession,
    *,
    scope: str,
    owner_id: UUID | None,
    group_id: UUID | None,
    include_archived: bool = False,
) -> list[CatalogFolder]:
    stmt = select(CatalogFolder).where(CatalogFolder.scope == scope)
    if scope == "private":
        stmt = stmt.where(CatalogFolder.owner_id == owner_id)
    elif scope == "group":
        stmt = stmt.where(CatalogFolder.group_id == group_id)
    else:
        stmt = stmt.where(
            CatalogFolder.owner_id.is_(None),
            CatalogFolder.group_id.is_(None),
        )
    if not include_archived:
        stmt = stmt.where(CatalogFolder.archived_at.is_(None))
    stmt = stmt.order_by(CatalogFolder.name.asc())
    return list((await db.execute(stmt)).scalars().all())


def _parent_map(folders: list[CatalogFolder]) -> dict[UUID, UUID | None]:
    return {row.id: row.parent_id for row in folders}


def _children_map(folders: list[CatalogFolder]) -> dict[UUID | None, list[UUID]]:
    children: dict[UUID | None, list[UUID]] = {}
    for row in folders:
        children.setdefault(row.parent_id, []).append(row.id)
    return children


async def _layer_counts(
    db: AsyncSession,
    folders: list[CatalogFolder],
) -> dict[UUID, int]:
    if not folders:
        return {}
    ids = [row.id for row in folders]
    result = await db.execute(
        select(CatalogSource.folder_id).where(CatalogSource.folder_id.in_(ids))
    )
    direct: dict[UUID, int] = {row.id: 0 for row in folders}
    for (folder_id,) in result.all():
        if folder_id in direct:
            direct[folder_id] += 1
    children = _children_map(folders)
    totals: dict[UUID, int] = {}

    def walk(folder_id: UUID) -> int:
        if folder_id in totals:
            return totals[folder_id]
        total = direct.get(folder_id, 0)
        for child in children.get(folder_id, []):
            total += walk(child)
        totals[folder_id] = total
        return total

    for row in folders:
        walk(row.id)
    return totals


def _folder_out_with_tree(
    folder: CatalogFolder,
    *,
    parent_of: dict[UUID, UUID | None],
    layer_count: int,
) -> CatalogFolderOut:
    return CatalogFolderOut(
        id=folder.id,
        name=folder.name,
        parentId=folder.parent_id,
        scope=folder.scope,  # type: ignore[arg-type]
        ownerId=folder.owner_id,
        groupId=folder.group_id,
        archivedAt=folder.archived_at,
        layerCount=layer_count,
        depth=depth_from_parent_map(folder.id, parent_of),
        createdAt=folder.created_at,
        updatedAt=folder.updated_at,
    )


async def list_folders(
    db: AsyncSession,
    *,
    scope: str,
    owner_id: UUID | None = None,
    group_id: UUID | None = None,
    include_archived: bool = False,
) -> list[CatalogFolderOut]:
    folders = await _load_scope_folders(
        db,
        scope=scope,
        owner_id=owner_id,
        group_id=group_id,
        include_archived=include_archived,
    )
    parent_of = _parent_map(folders)
    counts = await _layer_counts(db, folders)
    return [
        _folder_out_with_tree(
            row, parent_of=parent_of, layer_count=counts.get(row.id, 0)
        )
        for row in folders
    ]


async def get_folder(
    db: AsyncSession,
    folder_id: UUID,
    *,
    scope: str,
    owner_id: UUID | None = None,
    group_id: UUID | None = None,
) -> CatalogFolder:
    row = await db.get(CatalogFolder, folder_id)
    if row is None or row.scope != scope:
        raise HTTPException(status_code=404, detail="Folder not found")
    if scope == "private" and row.owner_id != owner_id:
        raise HTTPException(status_code=404, detail="Folder not found")
    if scope == "group" and row.group_id != group_id:
        raise HTTPException(status_code=404, detail="Folder not found")
    if scope == "public" and (row.owner_id is not None or row.group_id is not None):
        raise HTTPException(status_code=404, detail="Folder not found")
    return row


async def create_folder(
    db: AsyncSession,
    *,
    name: str,
    scope: str,
    owner_id: UUID | None,
    group_id: UUID | None,
    created_by: UUID,
    parent_id: UUID | None = None,
) -> CatalogFolderOut:
    label = name.strip()
    if not label:
        raise HTTPException(status_code=400, detail="Folder name is required")
    if scope not in FOLDER_SCOPES:
        raise HTTPException(status_code=400, detail="Invalid folder scope")
    if not folder_scope_owner_valid(scope=scope, owner_id=owner_id, group_id=group_id):
        raise HTTPException(status_code=400, detail="Folder scope does not match owner")

    parent: CatalogFolder | None = None
    child_depth = 1
    existing = await _load_scope_folders(
        db, scope=scope, owner_id=owner_id, group_id=group_id
    )
    if any(same_label(row.name, label) for row in existing):
        raise HTTPException(status_code=409, detail=FOLDER_NAME_TAKEN)
    if parent_id is not None:
        if MAX_FOLDER_DEPTH <= 1:
            raise HTTPException(
                status_code=400,
                detail="Catalog Folders Are One Layer Deep",
            )
        parent = await get_folder(
            db, parent_id, scope=scope, owner_id=owner_id, group_id=group_id
        )
        if parent.archived_at is not None:
            raise HTTPException(status_code=400, detail="Parent Folder Is Archived")
        if not parent_matches_scope(
            parent, scope=scope, owner_id=owner_id, group_id=group_id
        ):
            raise HTTPException(status_code=400, detail="Parent Folder Is In Another Catalog")
        parent_of = _parent_map(existing)
        parent_of[parent.id] = parent.parent_id
        child_depth = depth_from_parent_map(parent.id, parent_of) + 1
        if child_depth > MAX_FOLDER_DEPTH:
            raise HTTPException(
                status_code=400,
                detail="Catalog Folders Are One Layer Deep",
            )

    row = CatalogFolder(
        id=uuid4(),
        name=label,
        parent_id=parent.id if parent else None,
        scope=scope,
        owner_id=owner_id,
        group_id=group_id,
        created_by=created_by,
    )
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return CatalogFolderOut(
        id=row.id,
        name=row.name,
        parentId=row.parent_id,
        scope=row.scope,  # type: ignore[arg-type]
        ownerId=row.owner_id,
        groupId=row.group_id,
        archivedAt=row.archived_at,
        layerCount=0,
        depth=child_depth,
        createdAt=row.created_at,
        updatedAt=row.updated_at,
    )


async def _subtree_ids(db: AsyncSession, folder: CatalogFolder) -> set[UUID]:
    siblings = await _load_scope_folders(
        db,
        scope=folder.scope,
        owner_id=folder.owner_id,
        group_id=folder.group_id,
        include_archived=True,
    )
    return descendant_ids(folder.id, _children_map(siblings))


async def dissolve_folder(db: AsyncSession, folder: CatalogFolder) -> None:
    ids = await _subtree_ids(db, folder)
    if ids:
        await db.execute(
            update(CatalogSource)
            .where(CatalogSource.folder_id.in_(ids))
            .values(folder_id=None)
        )
    await db.delete(folder)
    await db.commit()


async def archive_folder(db: AsyncSession, folder: CatalogFolder) -> CatalogFolderOut:
    now = datetime.now(UTC)
    ids = await _subtree_ids(db, folder)
    rows = (
        await db.execute(select(CatalogFolder).where(CatalogFolder.id.in_(ids)))
    ).scalars().all()
    for row in rows:
        row.archived_at = now
    await db.commit()
    await db.refresh(folder)
    return folder_to_out(folder)


async def rename_folder(
    db: AsyncSession, folder: CatalogFolder, name: str
) -> CatalogFolderOut:
    label = name.strip()
    if not label:
        raise HTTPException(status_code=400, detail="Folder name is required")
    existing = await _load_scope_folders(
        db,
        scope=folder.scope,
        owner_id=folder.owner_id,
        group_id=folder.group_id,
    )
    if any(
        row.id != folder.id and same_label(row.name, label) for row in existing
    ):
        raise HTTPException(status_code=409, detail=FOLDER_NAME_TAKEN)
    folder.name = label
    await db.commit()
    await db.refresh(folder)
    return folder_to_out(folder)


async def assign_sources(
    db: AsyncSession,
    folder: CatalogFolder,
    source_ids: list[UUID],
) -> int:
    if not source_ids:
        raise HTTPException(status_code=400, detail="sourceIds Is Required")
    moved = 0
    seen: set[UUID] = set()
    for source_id in source_ids[:ASSIGN_BATCH]:
        if source_id in seen:
            continue
        seen.add(source_id)
        src = await db.get(CatalogSource, source_id)
        if src is None or not source_fits_folder(src, folder):
            continue
        src.folder_id = folder.id
        moved += 1
    if not moved:
        raise HTTPException(
            status_code=400,
            detail="Those Sources Could Not Be Filed In This Folder",
        )
    await db.commit()
    return moved


async def unassign_sources(
    db: AsyncSession,
    source_ids: list[UUID],
    *,
    scope: str,
    owner_id: UUID | None = None,
    group_id: UUID | None = None,
) -> int:
    if not source_ids:
        raise HTTPException(status_code=400, detail="sourceIds Is Required")
    moved = 0
    seen: set[UUID] = set()
    for source_id in source_ids[:ASSIGN_BATCH]:
        if source_id in seen:
            continue
        seen.add(source_id)
        src = await db.get(CatalogSource, source_id)
        if src is None:
            continue
        vis = visibility_value(src)
        if scope == "private":
            if vis != "private" or not _same_id(src.created_by, owner_id):
                continue
        elif scope == "group":
            if vis != "group" or not _same_id(src.group_id, group_id):
                continue
        elif scope == "public":
            if vis != "public":
                continue
        src.folder_id = None
        moved += 1
    await db.commit()
    return moved


def require_folder_write(
    folder: CatalogFolder,
    *,
    user_id: UUID,
    is_group_admin: bool = False,
) -> None:
    if folder.scope == "public":
        return
    if folder.scope == "private":
        if folder.owner_id != user_id:
            raise HTTPException(status_code=404, detail="Folder not found")
        return
    if is_group_admin or folder.created_by == user_id:
        return
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Admin or folder owner only",
    )
