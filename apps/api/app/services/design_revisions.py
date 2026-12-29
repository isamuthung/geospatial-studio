"""Periodic Design-tab checkpoints for Group projects."""

from __future__ import annotations

import hashlib
import json
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import GroupMember, GroupProject, Project, ProjectDesignRevision, User

DESIGN_FORMATS = {"docs", "frame", "presentation", "storymap", "editor", "sheets"}
MAX_REVISIONS_PER_TAB = 40
MIN_INTERVAL_S = 30

# Live map tiles / geojson / frozen board copies — not authoring content.
_MAP_DATA_KEYS = frozenset(
    {
        "embedSnapshot",
        "publishedBoard",
        "geojsonByLayer",
        "previewAssetRows",
        "studyAreaGeoJSON",
        "geoByLayerId",
        "assetRowsByBlockId",
    }
)
# Per-user chrome on a Design document (not layout / text).
_DESIGN_CHROME_KEYS = frozenset(
    {
        "storymapCitationsOpen",
        "storymapHighlightCitations",
        "citationsPaneSection",
        "citationsViewFolderId",
    }
)
_VIEW_CHROME_KEYS = frozenset({"zoom", "showGrid", "snap"})
# In-progress Sheets hunts — answered cells live in manualValues.
_SHEETS_EPHEMERAL_KEYS = frozenset({"findRunId", "findRunStatus"})


def document_hash(document: dict) -> str:
    blob = json.dumps(document, sort_keys=True, default=str, separators=(",", ":"))
    return hashlib.sha256(blob.encode()).hexdigest()


def history_payload(document: object) -> dict:
    """Layout, text, and sheet data — not live map features."""
    if not isinstance(document, dict):
        return {}
    fmt = str(document.get("format") or "")
    drop = set(_MAP_DATA_KEYS)
    top_drop: set[str] = set()
    if fmt == "sheets":
        drop |= _SHEETS_EPHEMERAL_KEYS
    else:
        top_drop = set(_DESIGN_CHROME_KEYS)
    payload = _history_walk(document, drop=drop, top_drop=top_drop, top=True)
    if not isinstance(payload, dict):
        return {}
    view = payload.get("view")
    if isinstance(view, dict):
        payload["view"] = {
            key: child
            for key, child in view.items()
            if key not in _VIEW_CHROME_KEYS
        }
    return payload


def _history_walk(
    value: object,
    *,
    drop: set[str],
    top_drop: set[str],
    top: bool,
) -> object:
    if isinstance(value, dict):
        embed_ref = "blockId" in value and "kind" in value
        out: dict = {}
        for key, child in value.items():
            if key in drop:
                continue
            if top and key in top_drop:
                continue
            if embed_ref and key == "snapshot":
                continue
            out[key] = _history_walk(
                child, drop=drop, top_drop=top_drop, top=False
            )
        return out
    if isinstance(value, list):
        return [
            _history_walk(child, drop=drop, top_drop=top_drop, top=False)
            for child in value
        ]
    return value


def iter_design_tabs(snapshot: object) -> list[tuple[str, str, dict]]:
    if not isinstance(snapshot, dict):
        return []
    out: list[tuple[str, str, dict]] = []
    seen: set[str] = set()
    for bucket in (snapshot.get("tabs"), snapshot.get("libraryTabs")):
        if not isinstance(bucket, list):
            continue
        for tab in bucket:
            if not isinstance(tab, dict):
                continue
            tab_id = str(tab.get("id") or "").strip()
            if not tab_id or tab_id in seen:
                continue
            design = tab.get("design")
            if isinstance(design, dict):
                fmt = str(design.get("format") or "").strip()
                if fmt in DESIGN_FORMATS and fmt != "sheets":
                    seen.add(tab_id)
                    out.append((tab_id, fmt, design))
                    continue
            session = tab.get("cleanAi")
            if isinstance(session, dict):
                seen.add(tab_id)
                out.append(
                    (tab_id, "sheets", {"format": "sheets", "cleanAi": session})
                )
    return out


def apply_design_to_snapshot(
    snapshot: dict, tab_id: str, document: dict
) -> dict:
    return _apply_tab_field(snapshot, tab_id, "design", document)


def apply_revision_to_snapshot(
    snapshot: dict, tab_id: str, document: dict
) -> dict:
    if str(document.get("format") or "") == "sheets":
        session = document.get("cleanAi")
        if not isinstance(session, dict):
            return snapshot
        return _apply_tab_field(snapshot, tab_id, "cleanAi", session)
    return apply_design_to_snapshot(snapshot, tab_id, document)


def _apply_tab_field(
    snapshot: dict, tab_id: str, field: str, value: dict
) -> dict:
    next_snap = dict(snapshot)
    for key in ("tabs", "libraryTabs"):
        bucket = next_snap.get(key)
        if not isinstance(bucket, list):
            continue
        next_snap[key] = [
            {**tab, field: value}
            if isinstance(tab, dict) and str(tab.get("id") or "") == tab_id
            else tab
            for tab in bucket
        ]
    return next_snap


async def group_role_for_project(
    db: AsyncSession, project_id: UUID, user_id: UUID
) -> str | None:
    gp = await db.scalar(
        select(GroupProject).where(GroupProject.project_id == project_id)
    )
    if gp is None:
        return None
    member = await db.scalar(
        select(GroupMember).where(
            GroupMember.group_id == gp.group_id,
            GroupMember.user_id == user_id,
        )
    )
    return member.role if member else None


def can_restore_design(
    *,
    project: Project,
    user: User,
    group_role: str | None,
    collaborative: bool,
) -> bool:
    if collaborative:
        return group_role == "admin"
    return project.owner_id == user.id


async def maybe_checkpoint_tab(
    db: AsyncSession,
    *,
    project_id: UUID,
    tab_id: str,
    fmt: str,
    document: dict,
    user_id: UUID | None,
    force: bool = False,
) -> ProjectDesignRevision | None:
    payload = history_payload(document)
    digest = document_hash(payload)
    latest = await db.scalar(
        select(ProjectDesignRevision)
        .where(
            ProjectDesignRevision.project_id == project_id,
            ProjectDesignRevision.tab_id == tab_id,
        )
        .order_by(ProjectDesignRevision.created_at.desc())
        .limit(1)
    )
    now = datetime.now(UTC)
    if latest is not None:
        if latest.content_hash == digest:
            return None
        age = now - (latest.created_at.astimezone(UTC) if latest.created_at else now)
        if not force and age < timedelta(seconds=MIN_INTERVAL_S):
            return None
    row = ProjectDesignRevision(
        id=uuid4(),
        project_id=project_id,
        tab_id=tab_id,
        format=fmt,
        document=payload,
        content_hash=digest,
        created_by=user_id,
    )
    db.add(row)
    await db.flush()
    await _prune_tab(db, project_id, tab_id)
    return row


async def checkpoint_snapshot_designs(
    db: AsyncSession,
    *,
    project_id: UUID,
    snapshot: dict,
    user_id: UUID | None,
) -> None:
    for tab_id, fmt, document in iter_design_tabs(snapshot):
        await maybe_checkpoint_tab(
            db,
            project_id=project_id,
            tab_id=tab_id,
            fmt=fmt,
            document=document,
            user_id=user_id,
        )


async def list_revisions(
    db: AsyncSession, project_id: UUID, tab_id: str
) -> list[ProjectDesignRevision]:
    result = await db.execute(
        select(ProjectDesignRevision)
        .where(
            ProjectDesignRevision.project_id == project_id,
            ProjectDesignRevision.tab_id == tab_id,
        )
        .order_by(ProjectDesignRevision.created_at.desc())
        .limit(MAX_REVISIONS_PER_TAB)
    )
    return list(result.scalars().all())


async def _prune_tab(db: AsyncSession, project_id: UUID, tab_id: str) -> None:
    rows = (
        await db.execute(
            select(ProjectDesignRevision.id)
            .where(
                ProjectDesignRevision.project_id == project_id,
                ProjectDesignRevision.tab_id == tab_id,
            )
            .order_by(ProjectDesignRevision.created_at.desc())
        )
    ).all()
    extra = [row[0] for row in rows[MAX_REVISIONS_PER_TAB:]]
    if extra:
        await db.execute(
            delete(ProjectDesignRevision).where(ProjectDesignRevision.id.in_(extra))
        )


async def revision_authors(
    db: AsyncSession, rows: list[ProjectDesignRevision]
) -> dict[UUID, str]:
    ids = [row.created_by for row in rows if row.created_by]
    if not ids:
        return {}
    users = (
        await db.execute(select(User).where(User.id.in_(ids)))
    ).scalars().all()
    out: dict[UUID, str] = {}
    for user in users:
        out[user.id] = (user.display_name or "").strip() or user.email.split("@")[0]
    return out
