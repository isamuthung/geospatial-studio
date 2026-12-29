"""Deterministic workspace-to-Exports asset indexing."""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Iterable
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models import ExportAsset, Project
from app.services.feature_ids import canonical_tab_type, tab_session_payload


@dataclass(frozen=True)
class ExtractedAsset:
    tab_id: str
    source_block_id: str
    asset_type: str
    title: str
    description: str | None
    content_hash: str
    metadata: dict[str, Any]

    @property
    def key(self) -> tuple[str, str, str]:
        return (self.tab_id, self.source_block_id, self.asset_type)


_LAYOUT_KEYS = {
    "x",
    "y",
    "w",
    "h",
    "z",
    "selected",
    "dragging",
}


def _canonical(value: Any) -> Any:
    if isinstance(value, dict):
        return {
            str(key): _canonical(item)
            for key, item in sorted(value.items(), key=lambda pair: str(pair[0]))
            if key not in _LAYOUT_KEYS
        }
    if isinstance(value, list):
        return [_canonical(item) for item in value]
    return value


def _hash(value: Any) -> str:
    encoded = json.dumps(
        _canonical(value),
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
        default=str,
    ).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def _tabs(snapshot: dict[str, Any]) -> Iterable[tuple[dict[str, Any], str]]:
    for key, state in (("tabs", "open"), ("libraryTabs", "library")):
        value = snapshot.get(key)
        if not isinstance(value, list):
            continue
        for tab in value:
            if isinstance(tab, dict):
                yield tab, state


def _title(value: Any, fallback: str) -> str:
    clean = str(value or "").strip()
    return clean[:300] if clean else fallback


def extract_export_assets(snapshot: dict[str, Any]) -> list[ExtractedAsset]:
    """Extract current exportable assets without duplicating full workspace data."""
    found: list[ExtractedAsset] = []
    seen: set[tuple[str, str, str]] = set()

    def add(
        *,
        tab: dict[str, Any],
        state: str,
        source: dict[str, Any],
        asset_type: str,
        fallback: str,
        source_id: str | None = None,
        metadata: dict[str, Any] | None = None,
    ) -> None:
        tab_id = str(tab.get("id") or "")
        block_id = str(source_id or source.get("id") or tab_id)
        if not tab_id or not block_id:
            return
        key = (tab_id, block_id, asset_type)
        if key in seen:
            return
        seen.add(key)
        found.append(
            ExtractedAsset(
                tab_id=tab_id,
                source_block_id=block_id,
                asset_type=asset_type,
                title=_title(source.get("title") or tab.get("title"), fallback),
                description=(
                    str(source.get("description")).strip()[:4000]
                    if source.get("description")
                    else None
                ),
                content_hash=_hash(source),
                metadata={
                    "tabTitle": _title(tab.get("title"), "Untitled"),
                    "tabType": str(tab.get("type") or ""),
                    "workspaceState": state,
                    **(metadata or {}),
                },
            )
        )

    removed = {
        str(x)
        for x in (snapshot.get("boardRemovedIds") or [])
        if x is not None and str(x)
    }

    for tab, state in _tabs(snapshot):
        tab_type = str(tab.get("type") or "")
        if tab_type == "map":
            for map_block in tab.get("mapBlocks") or []:
                if not isinstance(map_block, dict):
                    continue
                if str(map_block.get("id") or "") in removed:
                    continue
                stack = map_block.get("stack") if isinstance(map_block.get("stack"), list) else []
                overlays = (
                    map_block.get("overlayLayerIds")
                    if isinstance(map_block.get("overlayLayerIds"), list)
                    else []
                )
                if not stack and not overlays:
                    continue
                add(
                    tab=tab,
                    state=state,
                    source=map_block,
                    asset_type="map",
                    fallback="Map",
                    metadata={
                        "layerCount": len(stack or overlays),
                        "basemap": map_block.get("basemap"),
                    },
                )

        for block in tab.get("otherBlocks") or []:
            if not isinstance(block, dict):
                continue
            block_type = str(block.get("type") or "")
            asset_type = {
                "chart": "chart",
                "table": "table",
                "note": "figure",
                "figure": "figure",
            }.get(block_type)
            if not asset_type:
                continue
            add(
                tab=tab,
                state=state,
                source=block,
                asset_type=asset_type,
                fallback=asset_type.title(),
                metadata={
                    "projectLayerId": block.get("projectLayerId"),
                    "chartType": block.get("chartType"),
                },
            )

        if canonical_tab_type(tab_type) == "clean-ai":
            raw_session = tab_session_payload(tab, "clean-ai")
            session = raw_session if isinstance(raw_session, dict) else {}
            visuals = (
                session.get("visualAssets")
                if isinstance(session.get("visualAssets"), list)
                else []
            )
            for visual in visuals:
                if not isinstance(visual, dict):
                    continue
                add(
                    tab=tab,
                    state=state,
                    source=visual,
                    source_id=str(visual.get("id") or ""),
                    asset_type="visual_asset",
                    fallback="Visual",
                    metadata={
                        "kind": visual.get("kind"),
                        "viz": visual.get("viz"),
                        "field": visual.get("field"),
                        "sheetId": visual.get("sheetId"),
                    },
                )

        if str(tab.get("type") or "") == "design":
            design = tab.get("design") if isinstance(tab.get("design"), dict) else {}
            fmt = str(design.get("format") or "")
            if fmt in {"frame", "docs", "presentation"}:
                add(
                    tab=tab,
                    state=state,
                    source={"id": tab.get("id"), "title": tab.get("title"), "design": design},
                    source_id=str(tab.get("id") or ""),
                    asset_type=fmt,
                    fallback=fmt.title(),
                    metadata={
                        "format": fmt,
                        "blockCount": len(design.get("blocks") or []),
                        "slideCount": (
                            len(design.get("slides") or [])
                            if fmt == "presentation"
                            else None
                        ),
                    },
                )

    return found


async def sync_export_assets(
    db: AsyncSession,
    project: Project,
    snapshot: dict[str, Any],
) -> list[ExportAsset]:
    """Idempotently synchronize one project's current export asset index."""
    now = datetime.now(timezone.utc)
    extracted = extract_export_assets(snapshot)
    rows = (
        await db.scalars(
            select(ExportAsset).where(ExportAsset.project_id == project.id)
        )
    ).all()
    by_key = {
        (row.tab_id, row.source_block_id, row.asset_type): row for row in rows
    }
    active: list[ExportAsset] = []
    seen: set[tuple[str, str, str]] = set()

    for item in extracted:
        seen.add(item.key)
        row = by_key.get(item.key)
        if row is None:
            row = ExportAsset(
                id=uuid4(),
                owner_id=project.owner_id,
                project_id=project.id,
                tab_id=item.tab_id,
                source_block_id=item.source_block_id,
                asset_type=item.asset_type,
                title=item.title,
                description=item.description,
                content_hash=item.content_hash,
                metadata_json=item.metadata,
                active=True,
                source_modified_at=now,
                last_seen_at=now,
            )
            db.add(row)
        else:
            if row.content_hash != item.content_hash:
                row.content_hash = item.content_hash
                row.source_modified_at = now
            row.title = item.title
            row.description = item.description
            row.metadata_json = item.metadata
            row.active = True
            row.last_seen_at = now
        active.append(row)

    for key, row in by_key.items():
        if key not in seen:
            row.active = False
            row.last_seen_at = now

    await db.flush()
    return active


async def backfill_export_assets(db: AsyncSession) -> int:
    """Synchronize every existing workspace; safe to run repeatedly."""
    projects = (
        await db.scalars(
            select(Project).options(selectinload(Project.workspace_state))
        )
    ).all()
    count = 0
    for project in projects:
        state = project.workspace_state
        snapshot = state.snapshot if state and isinstance(state.snapshot, dict) else {}
        count += len(await sync_export_assets(db, project, snapshot))
    return count
