"""Case-insensitive names that free up as soon as the row is deleted or archived."""

from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import CatalogSource, Project, ProjectGroup, Visibility

CATALOG_NAME_TAKEN = "That Name Is Already Used"
PROJECT_NAME_TAKEN = "That Project Name Is Already Used"
FOLDER_NAME_TAKEN = "That Folder Name Is Already Used"


def same_label(left: str, right: str) -> bool:
    return left.strip().lower() == right.strip().lower()


async def assert_catalog_title_available(
    db: AsyncSession,
    *,
    title: str,
    visibility: Visibility,
    owner_id: UUID | None = None,
    group_id: UUID | None = None,
    exclude_id: UUID | None = None,
) -> None:
    """Public titles are unique in the public catalog. Private titles are unique per user.

    Group titles are unique inside that group. A failed ingest with no features does not
    hold the name. Deleting the row frees it on the next create.
    """
    label = title.strip().lower()
    if not label:
        raise HTTPException(status_code=400, detail="A Name Is Required")
    stmt = select(CatalogSource.id).where(
        func.lower(func.btrim(CatalogSource.display_title)) == label,
        or_(
            CatalogSource.ingest_status != "error",
            CatalogSource.feature_count > 0,
        ),
    )
    if exclude_id is not None:
        stmt = stmt.where(CatalogSource.id != exclude_id)
    if visibility == Visibility.public:
        stmt = stmt.where(CatalogSource.visibility == Visibility.public)
    elif visibility == Visibility.private:
        stmt = stmt.where(
            CatalogSource.visibility == Visibility.private,
            CatalogSource.created_by == owner_id,
        )
    elif visibility == Visibility.group:
        stmt = stmt.where(
            CatalogSource.visibility == Visibility.group,
            CatalogSource.group_id == group_id,
        )
    else:
        return
    if await db.scalar(stmt) is not None:
        raise HTTPException(status_code=409, detail=CATALOG_NAME_TAKEN)


async def assert_project_name_available(
    db: AsyncSession,
    *,
    owner_id: UUID,
    name: str,
    exclude_id: UUID | None = None,
) -> None:
    label = name.strip().lower()
    if not label:
        raise HTTPException(status_code=400, detail="A Name Is Required")
    stmt = select(Project.id).where(
        Project.owner_id == owner_id,
        Project.archived_at.is_(None),
        func.lower(func.btrim(Project.name)) == label,
    )
    if exclude_id is not None:
        stmt = stmt.where(Project.id != exclude_id)
    if await db.scalar(stmt) is not None:
        raise HTTPException(status_code=409, detail=PROJECT_NAME_TAKEN)


async def assert_project_folder_name_available(
    db: AsyncSession,
    *,
    owner_id: UUID,
    name: str,
    exclude_id: UUID | None = None,
) -> None:
    label = name.strip().lower()
    if not label:
        raise HTTPException(status_code=400, detail="A Name Is Required")
    stmt = select(ProjectGroup.id).where(
        ProjectGroup.owner_id == owner_id,
        ProjectGroup.archived_at.is_(None),
        func.lower(func.btrim(ProjectGroup.name)) == label,
    )
    if exclude_id is not None:
        stmt = stmt.where(ProjectGroup.id != exclude_id)
    if await db.scalar(stmt) is not None:
        raise HTTPException(status_code=409, detail=FOLDER_NAME_TAKEN)
