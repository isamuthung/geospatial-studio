"""Archive a plug-in: drop runs and connections, hide it from the catalog."""

from __future__ import annotations

from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from uuid import UUID

from sqlalchemy import select

from app.models import Plugin, PluginRun, UserPluginConnection
from app.plugins.run_delete import RemovalBlocked, output_layer_ids, remove_plugin_run


class PluginArchived(Exception):
    """The plug-in is archived and cannot be used."""


def assert_active(plugin: Plugin) -> None:
    if plugin.archived_at is not None:
        raise PluginArchived()


async def archive_plugin(
    db: Any,
    plugin: Plugin,
    *,
    storage: Any,
    jobs_root: Path,
    delete_result_layers: bool,
    delete_layers: Any,
    cancel: Any,
    published_map_titles_for: Any,
) -> dict[str, Any]:
    """Delete every run (and optional result layers), drop connections, mark archived."""
    runs = (
        await db.execute(select(PluginRun).where(PluginRun.plugin_id == plugin.id))
    ).scalars().all()
    removed_runs = 0
    for row in runs:
        titles: list[str] = []
        if delete_result_layers:
            titles = await published_map_titles_for(db, row.project_id, output_layer_ids(row))
        try:
            await remove_plugin_run(
                db,
                row,
                storage=storage,
                jobs_root=jobs_root,
                delete_result_layers=delete_result_layers,
                acknowledge_published_maps=True,
                published_map_titles=titles,
                delete_layers=delete_layers,
                cancel=cancel,
            )
            removed_runs += 1
        except RemovalBlocked:
            # Caller asked to archive with layers; published maps still block.
            raise
    links = (
        await db.execute(
            select(UserPluginConnection).where(UserPluginConnection.plugin_id == plugin.id)
        )
    ).scalars().all()
    for link in links:
        await db.delete(link)
    plugin.archived_at = datetime.now(UTC)
    await db.commit()
    await db.refresh(plugin)
    return {
        "id": str(plugin.id),
        "slug": plugin.slug,
        "archivedAt": plugin.archived_at.isoformat(),
        "removedRuns": removed_runs,
        "removedConnections": len(links),
        "deletedResultLayers": delete_result_layers,
    }


async def active_plugin_or_404(db: Any, plugin_id: UUID) -> Plugin:
    plugin = await db.get(Plugin, plugin_id)
    if plugin is None or plugin.archived_at is not None:
        from fastapi import HTTPException

        raise HTTPException(status_code=404, detail="Plug-in not found")
    return plugin
