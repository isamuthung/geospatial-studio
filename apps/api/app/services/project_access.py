"""Owner or shared-via-Group access for projects and group catalog."""

from __future__ import annotations

from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models import (
    CatalogSource,
    GroupMember,
    GroupProject,
    GroupProjectMember,
    Project,
    User,
    Visibility,
)


async def user_group_ids(db: AsyncSession, user_id: UUID) -> list[UUID]:
    result = await db.execute(
        select(GroupMember.group_id).where(GroupMember.user_id == user_id)
    )
    return [row[0] for row in result.all()]


async def user_can_access_project(
    db: AsyncSession, project: Project, user: User
) -> bool:
    if project.owner_id == user.id:
        return True
    result = await db.execute(
        select(GroupProject.id)
        .join(GroupMember, GroupMember.group_id == GroupProject.group_id)
        .where(
            GroupProject.project_id == project.id,
            GroupMember.user_id == user.id,
        )
        .limit(1)
    )
    return result.scalar_one_or_none() is not None


async def user_can_edit_project(
    db: AsyncSession, project: Project, user: User
) -> bool:
    """Owner, Group Admin, or per-project editor. Missing role row = editor (legacy)."""
    if project.owner_id == user.id:
        return True
    result = await db.execute(
        select(GroupProject, GroupMember)
        .join(GroupMember, GroupMember.group_id == GroupProject.group_id)
        .where(
            GroupProject.project_id == project.id,
            GroupMember.user_id == user.id,
        )
    )
    rows = result.all()
    if not rows:
        return False
    gp_ids = [gp.id for gp, _member in rows]
    if any(member.role == "admin" for _gp, member in rows):
        return True
    roles = (
        await db.execute(
            select(GroupProjectMember.role).where(
                GroupProjectMember.group_project_id.in_(gp_ids),
                GroupProjectMember.user_id == user.id,
            )
        )
    ).scalars().all()
    if not roles:
        return True
    return any(role == "editor" for role in roles)


async def accessible_project(
    db: AsyncSession,
    project_id: UUID,
    user: User,
    *,
    with_layers: bool = False,
    owner_only: bool = False,
    require_edit: bool = False,
) -> Project:
    stmt = select(Project).where(Project.id == project_id)
    if with_layers:
        stmt = stmt.options(
            selectinload(Project.layers),
            selectinload(Project.workspace_state),
        )
    result = await db.execute(stmt)
    project = result.scalar_one_or_none()
    if project is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Project not found"
        )
    if owner_only:
        if project.owner_id != user.id:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND, detail="Project not found"
            )
        return project
    if not await user_can_access_project(db, project, user):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Project not found"
        )
    if require_edit and not await user_can_edit_project(db, project, user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Viewer access only — ask a Group Admin to grant editor",
        )
    return project


async def project_is_collaborative(db: AsyncSession, project_id: UUID) -> bool:
    """True when the project is shared to a Groups collaboration room."""
    result = await db.execute(
        select(GroupProject.id)
        .where(GroupProject.project_id == project_id)
        .limit(1)
    )
    return result.scalar_one_or_none() is not None


async def user_is_group_admin_for_project(
    db: AsyncSession, project_id: UUID, user_id: UUID
) -> bool:
    result = await db.execute(
        select(GroupMember.role)
        .join(GroupProject, GroupProject.group_id == GroupMember.group_id)
        .where(
            GroupProject.project_id == project_id,
            GroupMember.user_id == user_id,
            GroupMember.role == "admin",
        )
        .limit(1)
    )
    return result.scalar_one_or_none() is not None


async def shared_project_ids(db: AsyncSession, user_id: UUID) -> list[UUID]:
    result = await db.execute(
        select(GroupProject.project_id)
        .join(GroupMember, GroupMember.group_id == GroupProject.group_id)
        .where(GroupMember.user_id == user_id)
    )
    return list({row[0] for row in result.all()})


async def group_project_ids_for_member(
    db: AsyncSession, user_id: UUID, group_id: UUID
) -> list[UUID]:
    """Projects shared to one Group, if the user is a member. Else 403."""
    member = (
        await db.execute(
            select(GroupMember.id)
            .where(
                GroupMember.group_id == group_id,
                GroupMember.user_id == user_id,
            )
            .limit(1)
        )
    ).scalar_one_or_none()
    if member is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Not a member of this Group",
        )
    result = await db.execute(
        select(GroupProject.project_id).where(GroupProject.group_id == group_id)
    )
    return [row[0] for row in result.all()]


async def catalog_visible_to_user(db: AsyncSession, user: User):
    group_ids = await user_group_ids(db, user.id)
    conds = [
        (CatalogSource.visibility == Visibility.private)
        & (CatalogSource.created_by == user.id)
    ]
    if group_ids:
        conds.append(
            (CatalogSource.visibility == Visibility.group)
            & (CatalogSource.group_id.in_(group_ids))
        )
    return or_(*conds)
