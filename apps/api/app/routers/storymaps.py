"""Storymap publish + owned-asset catalog."""

from __future__ import annotations

from datetime import datetime, timezone
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.auth import get_current_user
from app.db import get_db
from app.models import Project, ProjectWorkspaceState, StorymapPublication, User
from app.schemas import (
    StorymapDraftOut,
    StorymapLibraryOut,
    StorymapOwnedAssetOut,
    StorymapOwnedAssetsOut,
    StorymapPublicationOut,
    StorymapPublishIn,
)

router = APIRouter(prefix="/storymaps", tags=["storymaps"])


async def get_optional_user(user: User = Depends(get_current_user)) -> User | None:
    return user


def _publication_out(
    row: StorymapPublication, *, viewer: User | None
) -> StorymapPublicationOut:
    return StorymapPublicationOut(
        slug=row.slug,
        title=row.title,
        visibility=row.visibility,
        requireSiSignIn=row.require_si_sign_in,
        showInSearch=row.show_in_search,
        allowDuplication=row.allow_duplication,
        publishedAt=row.published_at,
        updatedAt=row.updated_at,
        projectId=row.project_id,
        projectName=row.project_name,
        ownerId=row.owner_id,
        isOwner=bool(viewer and viewer.id == row.owner_id),
        document=row.document or {},
    )


def _can_view(row: StorymapPublication, viewer: User | None) -> bool:
    if viewer and viewer.id == row.owner_id:
        return True
    if row.visibility == "private":
        return False
    if row.visibility == "public":
        return True
    # unlisted
    if row.require_si_sign_in:
        return viewer is not None
    return True


@router.get("/owned-assets", response_model=StorymapOwnedAssetsOut)
async def list_owned_assets(
    kinds: str = Query(default="map,chart,table"),
    project_id: str | None = Query(default=None, alias="projectId"),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> StorymapOwnedAssetsOut:
    """Maps/charts/tables the user can embed in a Storymap.

    - Current project (`projectId`): on-board Contents assets.
    - Maps: only map-tab cards that are still on the board (never Exports remnants
      or other-project `sharedForStorymaps` copies).
    - Charts/tables from other owned projects: only assets marked `sharedForStorymaps`.
    """
    allow = {k.strip().lower() for k in kinds.split(",") if k.strip()}
    stmt = (
        select(Project)
        .where(Project.owner_id == user.id, Project.archived_at.is_(None))
        .options(selectinload(Project.workspace_state))
        .order_by(Project.updated_at.desc())
        .limit(40)
    )
    projects = (await db.scalars(stmt)).all()
    assets: list[StorymapOwnedAssetOut] = []

    for project in projects:
        ws: ProjectWorkspaceState | None = getattr(project, "workspace_state", None)
        snap = (ws.snapshot if ws else None) or {}
        if not isinstance(snap, dict):
            continue
        tabs = list(snap.get("tabs") or [])
        library_tabs = snap.get("libraryTabs") or []
        if isinstance(library_tabs, list):
            tabs = [*tabs, *library_tabs]
        if not tabs:
            continue
        removed = {
            str(x)
            for x in (snap.get("boardRemovedIds") or [])
            if x is not None and str(x)
        }
        is_current = bool(project_id) and str(project.id) == str(project_id)
        for tab in tabs:
            if not isinstance(tab, dict):
                continue
            if "map" in allow and str(tab.get("type") or "") == "map":
                for m in tab.get("mapBlocks") or []:
                    if not isinstance(m, dict) or not m.get("id"):
                        continue
                    if str(m["id"]) in removed:
                        continue
                    # Maps are this project's Contents cards only — no other-project copies.
                    if not is_current:
                        continue
                    assets.append(
                        StorymapOwnedAssetOut(
                            projectId=project.id,
                            projectName=project.name,
                            blockId=str(m["id"]),
                            kind="map",
                            title=str(m.get("title") or "Map"),
                            snapshot={"asset": m},
                        )
                    )
            for b in tab.get("otherBlocks") or []:
                if not isinstance(b, dict) or not b.get("id"):
                    continue
                if str(b["id"]) in removed:
                    continue
                if not is_current and not b.get("sharedForStorymaps"):
                    continue
                btype = str(b.get("type") or "")
                if btype == "chart" and "chart" in allow:
                    assets.append(
                        StorymapOwnedAssetOut(
                            projectId=project.id,
                            projectName=project.name,
                            blockId=str(b["id"]),
                            kind="chart",
                            title=str(b.get("title") or "Chart"),
                            snapshot={"asset": b},
                        )
                    )
                elif btype == "table" and "table" in allow:
                    assets.append(
                        StorymapOwnedAssetOut(
                            projectId=project.id,
                            projectName=project.name,
                            blockId=str(b["id"]),
                            kind="table",
                            title=str(b.get("title") or "Table"),
                            snapshot={"asset": b},
                        )
                    )
    return StorymapOwnedAssetsOut(assets=assets[:200])


@router.get("/library", response_model=StorymapLibraryOut)
async def storymap_library(
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> StorymapLibraryOut:
    """Home → Storymaps: draft Design tabs + published hosted pages."""
    stmt = (
        select(Project)
        .where(Project.owner_id == user.id, Project.archived_at.is_(None))
        .options(selectinload(Project.workspace_state))
        .order_by(Project.updated_at.desc())
        .limit(80)
    )
    projects = (await db.scalars(stmt)).all()
    drafts: list[StorymapDraftOut] = []

    for project in projects:
        ws: ProjectWorkspaceState | None = getattr(project, "workspace_state", None)
        snap = (ws.snapshot if ws else None) or {}
        tabs = snap.get("tabs") if isinstance(snap, dict) else None
        if not isinstance(tabs, list):
            continue
        for tab in tabs:
            if not isinstance(tab, dict):
                continue
            if tab.get("type") != "design":
                continue
            design = tab.get("design")
            if not isinstance(design, dict):
                continue
            if design.get("format") != "storymap":
                continue
            sm = design.get("storymap")
            if not isinstance(sm, dict):
                sm = {}
            published_flag = bool(sm.get("published"))
            # Drafts tab = unpublished in-project Storymaps
            if published_flag:
                continue
            title = str(
                sm.get("title")
                or tab.get("title")
                or f"{project.name} Storymap"
            )
            slug = str(sm.get("slug") or "")
            drafts.append(
                StorymapDraftOut(
                    projectId=project.id,
                    projectName=project.name,
                    tabId=str(tab.get("id") or ""),
                    tabTitle=str(tab.get("title") or "Storymap"),
                    title=title,
                    slug=slug,
                    updatedAt=getattr(project, "updated_at", None),
                    published=False,
                )
            )

    pub_rows = (
        await db.scalars(
            select(StorymapPublication)
            .where(StorymapPublication.owner_id == user.id)
            .order_by(StorymapPublication.published_at.desc())
            .limit(100)
        )
    ).all()
    published = [_publication_out(r, viewer=user) for r in pub_rows]
    # Lighter payload for the list (omit full document blobs)
    published_light = [
        StorymapPublicationOut(
            **{
                **p.model_dump(),
                "document": {},
            }
        )
        for p in published
    ]
    return StorymapLibraryOut(drafts=drafts, published=published_light)


@router.post("/{slug}/publish", response_model=StorymapPublicationOut)
async def publish_storymap(
    slug: str,
    body: StorymapPublishIn,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> StorymapPublicationOut:
    doc = body.document if isinstance(body.document, dict) else {}
    title = str(doc.get("title") or "Storymap")
    share = doc.get("share") if isinstance(doc.get("share"), dict) else {}
    visibility = str(share.get("visibility") or "private")
    if visibility not in ("private", "unlisted", "public"):
        visibility = "private"

    # Snapshot non-live embeds (strip live-only hints; keep keepLive true as-is)
    blocks = doc.get("blocks") or doc.get("sections") or []
    if isinstance(blocks, list):
        frozen_blocks = []
        for blk in blocks:
            if not isinstance(blk, dict):
                continue
            next_blk = dict(blk)
            ref = next_blk.get("embedRef")
            if isinstance(ref, dict) and not ref.get("keepLive"):
                next_blk["embedRef"] = {
                    **ref,
                    "snapshot": {
                        "capturedAt": datetime.now(timezone.utc).isoformat(),
                        "kind": ref.get("kind"),
                        "blockId": ref.get("blockId"),
                        "title": ref.get("title"),
                    },
                }
            frozen_blocks.append(next_blk)
        doc = {**doc, "blocks": frozen_blocks, "published": True}

    clean_slug = "".join(
        c if c.isalnum() or c in "-_" else "-" for c in (slug or "").strip()
    ).strip("-")[:120]
    if not clean_slug:
        clean_slug = f"sm-{uuid4().hex[:10]}"

    existing = await db.scalar(
        select(StorymapPublication).where(StorymapPublication.slug == clean_slug)
    )
    now = datetime.now(timezone.utc)

    if existing:
        if existing.owner_id != user.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Slug already owned by another user",
            )
        existing.title = title
        existing.visibility = visibility
        existing.require_si_sign_in = bool(share.get("requireSiSignIn"))
        existing.show_in_search = bool(share.get("showInSearch")) and visibility == "public"
        existing.allow_duplication = bool(share.get("allowDuplication"))
        existing.document = doc
        existing.project_id = body.projectId
        existing.project_name = body.projectName
        existing.published_at = now
        row = existing
    else:
        row = StorymapPublication(
            id=uuid4(),
            slug=clean_slug,
            title=title,
            owner_id=user.id,
            project_id=body.projectId,
            project_name=body.projectName,
            visibility=visibility,
            require_si_sign_in=bool(share.get("requireSiSignIn")),
            show_in_search=bool(share.get("showInSearch")) and visibility == "public",
            allow_duplication=bool(share.get("allowDuplication")),
            document=doc,
            published_at=now,
        )
        db.add(row)

    await db.commit()
    await db.refresh(row)
    return _publication_out(row, viewer=user)


@router.get("/{slug}", response_model=StorymapPublicationOut)
async def get_storymap(
    slug: str,
    db: AsyncSession = Depends(get_db),
    viewer: User | None = Depends(get_optional_user),
) -> StorymapPublicationOut:
    row = await db.scalar(
        select(StorymapPublication).where(StorymapPublication.slug == slug)
    )
    if row is None:
        raise HTTPException(status_code=404, detail="Storymap not found")
    if not _can_view(row, viewer):
        if row.visibility == "private" or (
            row.visibility == "unlisted" and row.require_si_sign_in and viewer is None
        ):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Sign in required to view this Storymap",
            )
        raise HTTPException(status_code=403, detail="Storymap is private")
    return _publication_out(row, viewer=viewer)


@router.get("/", response_model=list[StorymapPublicationOut])
async def list_my_storymaps(
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> list[StorymapPublicationOut]:
    rows = (
        await db.scalars(
            select(StorymapPublication)
            .where(StorymapPublication.owner_id == user.id)
            .order_by(StorymapPublication.published_at.desc())
            .limit(100)
        )
    ).all()
    return [_publication_out(r, viewer=user) for r in rows]
