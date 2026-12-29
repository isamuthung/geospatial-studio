"""Which catalog rows may be staged onto a project (onboard + Add Layer)."""

from __future__ import annotations

from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import CatalogSource, GroupMember, GroupProject, User
from app.services.collab import linked_public_source_id

_UNPUBLISHED = "Unknown or unpublished catalog source"
_UNPUBLISHED_MANY = "Unknown or unpublished catalog sources"


def visibility_value(source: CatalogSource) -> str:
    raw = getattr(source, "visibility", None)
    return raw.value if hasattr(raw, "value") else str(raw or "")


def decide_catalog_stage_target(
    *,
    visibility: str,
    status: str | None,
    created_by: UUID | None,
    user_id: UUID,
    source_group_id: UUID | None,
    collab_group_id: UUID | None,
    linked_public_id: UUID | None,
    study_boundary: bool = False,
    folder_id: UUID | None = None,
) -> str:
    """Return ``self`` or ``linked``. Raise if the row cannot be staged."""
    if study_boundary:
        raise HTTPException(
            status_code=400,
            detail="Study-boundary sources cannot be staged as layers",
        )
    vis = (visibility or "").strip().lower()
    if vis == "public":
        # Filed layers stay selectable from All and from their folder
        # even when the public catalog has not published them yet.
        if status != "published" and folder_id is None:
            raise HTTPException(status_code=400, detail=_UNPUBLISHED)
        return "self"
    if vis == "private":
        if created_by != user_id:
            raise HTTPException(status_code=400, detail=_UNPUBLISHED)
        return "self"
    if vis == "group":
        if collab_group_id is None or source_group_id != collab_group_id:
            raise HTTPException(status_code=400, detail=_UNPUBLISHED)
        return "linked" if linked_public_id is not None else "self"
    raise HTTPException(status_code=400, detail=_UNPUBLISHED)


async def project_collab_group_id(
    db: AsyncSession, project_id: UUID
) -> UUID | None:
    gp = await db.scalar(
        select(GroupProject).where(GroupProject.project_id == project_id)
    )
    return gp.group_id if gp is not None else None


async def require_group_member(
    db: AsyncSession, group_id: UUID, user: User
) -> None:
    member = await db.scalar(
        select(GroupMember).where(
            GroupMember.group_id == group_id,
            GroupMember.user_id == user.id,
        )
    )
    if member is None:
        raise HTTPException(status_code=403, detail="Not a member of this Group")


async def resolve_stageable_catalog_source(
    db: AsyncSession,
    source_id: UUID,
    user: User,
    *,
    collab_group_id: UUID | None = None,
) -> CatalogSource:
    source = await db.get(CatalogSource, source_id)
    if source is None:
        raise HTTPException(status_code=400, detail=_UNPUBLISHED)
    kind = decide_catalog_stage_target(
        visibility=visibility_value(source),
        status=source.status,
        created_by=source.created_by,
        user_id=user.id,
        source_group_id=source.group_id,
        collab_group_id=collab_group_id,
        linked_public_id=linked_public_source_id(source.document),
        study_boundary=bool(source.study_boundary),
        folder_id=getattr(source, "folder_id", None),
    )
    if kind == "linked":
        linked = linked_public_source_id(source.document)
        pub = await db.get(CatalogSource, linked) if linked is not None else None
        if (
            pub is None
            or visibility_value(pub) != "public"
            or pub.status != "published"
        ):
            raise HTTPException(status_code=400, detail=_UNPUBLISHED)
        return pub
    return source
