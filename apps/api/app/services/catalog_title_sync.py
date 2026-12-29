"""Keep project layers / workspace block titles aligned with catalog display titles."""

from __future__ import annotations

from copy import deepcopy
from typing import Any
from uuid import UUID

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import CatalogSource, ProjectLayer, ProjectWorkspaceState


def _rewrite_layer_titles(node: Any, layer_ids: set[str], title: str) -> bool:
    """Walk workspace snapshot JSON; update layer block / stack titles. Returns if changed."""
    changed = False
    if isinstance(node, dict):
        pl_id = node.get("projectLayerId") or node.get("project_layer_id")
        if isinstance(pl_id, str) and pl_id in layer_ids and "title" in node:
            if node.get("title") != title:
                node["title"] = title
                changed = True
        # Layer blocks use id === project layer id in some shapes
        block_id = node.get("id")
        if (
            isinstance(block_id, str)
            and block_id in layer_ids
            and node.get("kind") in {None, "layer", "Layer"}
            and "title" in node
            and ("sourceLayerId" in node or "layerId" in node or "projectLayerId" in node)
        ):
            if node.get("title") != title:
                node["title"] = title
                changed = True
        for v in node.values():
            if _rewrite_layer_titles(v, layer_ids, title):
                changed = True
    elif isinstance(node, list):
        for item in node:
            if _rewrite_layer_titles(item, layer_ids, title):
                changed = True
    return changed


async def sync_catalog_display_title(
    db: AsyncSession,
    source: CatalogSource,
) -> int:
    """Propagate catalog display_title to ProjectLayer rows and workspace snapshots.

    Returns number of project layers updated.
    """
    title = (source.display_title or "").strip()
    if not title:
        return 0

    rows = (
        await db.scalars(
            select(ProjectLayer).where(
                or_(
                    ProjectLayer.catalog_source_id == source.id,
                    ProjectLayer.catalog_layer_id == source.layer_id,
                )
            )
        )
    ).all()

    layer_ids: set[str] = set()
    project_ids: set[UUID] = set()
    for layer in rows:
        if layer.display_title != title:
            layer.display_title = title
        layer_ids.add(str(layer.id))
        project_ids.add(layer.project_id)

    if not project_ids:
        return 0

    workspaces = (
        await db.scalars(
            select(ProjectWorkspaceState).where(
                ProjectWorkspaceState.project_id.in_(project_ids)
            )
        )
    ).all()

    for ws in workspaces:
        snap = deepcopy(ws.snapshot or {})
        if _rewrite_layer_titles(snap, layer_ids, title):
            ws.snapshot = snap

    await db.flush()
    return len(rows)
