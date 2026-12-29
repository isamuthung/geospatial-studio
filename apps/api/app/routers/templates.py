"""Static Design templates — server SSOT for Save-as-Template library."""

from __future__ import annotations

from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import and_, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user
from app.db import get_db
from app.deps import require_product_admin
from app.models import Template, User, Visibility
from app.schemas import StaticTemplateCreate, StaticTemplateOut, StaticTemplateReviewIn

router = APIRouter(prefix="/templates", tags=["templates"])


def _thumb(row: Template) -> str | None:
    return row.thumbnail_url


def template_to_out(row: Template) -> StaticTemplateOut:
    vis = row.visibility.value if hasattr(row.visibility, "value") else str(row.visibility)
    if vis not in ("private", "public"):
        vis = "private"
    updated = row.updated_at or row.created_at
    return StaticTemplateOut(
        id=str(row.id),
        name=row.name,
        description=row.description or "",
        format=row.format,
        visibility=vis,  # type: ignore[arg-type]
        reviewStatus=row.review_status or "none",
        ownerUserId=str(row.owner_id) if row.owner_id else None,
        layout=row.layout or {},
        category=row.category,
        tags=list(row.tags) if isinstance(row.tags, list) else row.tags,
        notes=row.notes,
        thumbnailDataUrl=_thumb(row),
        createdAt=row.created_at,
        updatedAt=updated,
    )


@router.get("", response_model=list[StaticTemplateOut])
async def list_templates(
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
    visibility: str | None = Query(default=None),
    reviewStatus: str | None = Query(default=None),
    mine: bool = Query(default=False),
) -> list[StaticTemplateOut]:
    """List templates visible to the caller.

    - mine=true → caller's private + public submissions
    - visibility=public&reviewStatus=approved → approved public library
    - visibility=public&reviewStatus=pending → product admin review queue
    - default → mine + approved public (deduped)
    """
    q = select(Template)
    if mine:
        q = q.where(Template.owner_id == user.id)
    elif visibility == "public" and reviewStatus == "pending":
        q = q.where(
            Template.visibility == Visibility.public,
            Template.review_status == "pending",
        )
    elif visibility == "public" and reviewStatus == "approved":
        q = q.where(
            Template.visibility == Visibility.public,
            Template.review_status == "approved",
        )
    elif visibility == "private":
        q = q.where(
            Template.owner_id == user.id,
            Template.visibility == Visibility.private,
        )
    else:
        # Default library view: own rows + approved public
        q = q.where(
            or_(
                Template.owner_id == user.id,
                and_(
                    Template.visibility == Visibility.public,
                    Template.review_status == "approved",
                ),
            )
        )

    q = q.order_by(Template.updated_at.desc().nullslast(), Template.created_at.desc())
    result = await db.execute(q)
    rows = result.scalars().all()
    return [template_to_out(r) for r in rows]


@router.post("", response_model=StaticTemplateOut, status_code=status.HTTP_201_CREATED)
async def create_template(
    body: StaticTemplateCreate,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> StaticTemplateOut:
    make_public = bool(body.makePublic)
    thumb = body.thumbnailDataUrl
    if thumb and len(thumb) > 400_000:
        thumb = None  # drop oversized data URLs; layout is enough
    row = Template(
        name=(body.name or "Untitled Template").strip()[:200],
        description=(body.description or "").strip() or None,
        format=(body.format or None),
        visibility=Visibility.public if make_public else Visibility.private,
        review_status="pending" if make_public else "none",
        layout=body.layout or {},
        category=body.category,
        tags=body.tags,
        notes=body.notes,
        thumbnail_url=thumb,
        owner_id=user.id,
    )
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return template_to_out(row)


@router.post("/{template_id}/review", response_model=StaticTemplateOut)
async def review_template(
    template_id: UUID,
    body: StaticTemplateReviewIn,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_product_admin),
) -> StaticTemplateOut:
    result = await db.execute(select(Template).where(Template.id == template_id))
    row = result.scalar_one_or_none()
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Template not found")
    if row.visibility != Visibility.public:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only public templates enter review",
        )
    row.review_status = body.decision
    if body.category is not None:
        row.category = body.category
    if body.tags is not None:
        row.tags = body.tags
    if body.notes is not None:
        row.notes = body.notes
    row.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(row)
    return template_to_out(row)
