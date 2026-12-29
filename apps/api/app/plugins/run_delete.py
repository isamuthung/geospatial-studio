"""Remove a plug-in run, its job folder, stored files, and optional result layers."""

from __future__ import annotations

import shutil
import time
from pathlib import Path
from typing import Any
from uuid import UUID

from app.plugins.paths import run_directory, validate_run_id
from app.plugins.site_bundle import site_object_key

_ACTIVE = {"queued", "running"}


class RemovalBlocked(Exception):
    """Result layers sit on a published map and the caller has not confirmed that."""

    def __init__(self, titles: list[str]) -> None:
        self.titles = titles
        super().__init__(", ".join(titles))


def reference_not_on_project(kind: str, layer_project_id: UUID | None, project_id: UUID) -> bool:
    """Check Inputs and Run accept only a layer that belongs to this project."""
    if kind != "project_layer":
        return True
    return layer_project_id != project_id


def run_in_project(row: Any, *, project_id: UUID, plugin_id: UUID) -> bool:
    if row is None:
        return False
    return row.project_id == project_id and row.plugin_id == plugin_id


def output_layer_ids(row: Any) -> list[str]:
    raw = row.output_layer_ids if isinstance(row.output_layer_ids, list) else []
    return [str(item) for item in raw if isinstance(item, str) and item.strip()]


def document_uses_layer(document: Any, layer_ids: set[str]) -> bool:
    if isinstance(document, dict):
        raw = document.get("projectLayerId")
        if isinstance(raw, str) and raw.lower() in layer_ids:
            return True
        return any(document_uses_layer(value, layer_ids) for value in document.values())
    if isinstance(document, list):
        return any(document_uses_layer(item, layer_ids) for item in document)
    return False


def removal_preview(row: Any, published_maps: list[str]) -> dict[str, Any]:
    meta = row.result_site_json if isinstance(row.result_site_json, dict) else {}
    share = meta.get("share") if isinstance(meta.get("share"), dict) else None
    bundles = row.bundle_artifact_ids if isinstance(row.bundle_artifact_ids, list) else []
    return {
        "inProgress": row.state in _ACTIVE,
        "resultLayerCount": len(output_layer_ids(row)),
        "publishedMaps": published_maps,
        "jobFolder": f"PLUGIN_JOBS_ROOT/{row.id}",
        "hasBundle": bool(bundles) or isinstance(meta.get("zipKey"), str),
        "hasSite": meta.get("ready") is True,
        "hasShare": isinstance(share, dict) and bool(share.get("token")),
    }


def bundle_keys(row: Any) -> list[str]:
    keys: list[str] = []
    raw = row.bundle_artifact_ids if isinstance(row.bundle_artifact_ids, list) else []
    for item in raw:
        if isinstance(item, str) and item and item not in keys:
            keys.append(item)
    meta = row.result_site_json if isinstance(row.result_site_json, dict) else {}
    zip_key = meta.get("zipKey")
    if isinstance(zip_key, str) and zip_key and zip_key not in keys:
        keys.append(zip_key)
    return keys


def _remove_tree(folder: Path) -> None:
    last: PermissionError | None = None
    for _ in range(5):
        try:
            shutil.rmtree(folder)
            return
        except PermissionError as exc:
            last = exc
            time.sleep(0.3)
    if last is not None:
        raise last


async def erase_run_files(storage: Any, jobs_root: Path, row: Any) -> None:
    """Delete the job folder and every stored object for this run. The id cannot escape the root."""
    validate_run_id(row.id)
    folder = run_directory(jobs_root, row.id)
    if folder.exists():
        _remove_tree(folder)
    for key in bundle_keys(row):
        await storage.delete(key)
    await storage.delete_prefix(f"plugin-sites/{row.id}")
    await storage.delete_prefix(f"plugin-runs/{row.id}")


async def hosted_status(db: Any, storage: Any, run_id: str) -> int:
    """404 when the run row or its hosted index is gone."""
    row = await db.get(None, run_id)
    if row is None or not isinstance(getattr(row, "result_site_json", None), dict):
        return 404
    try:
        await storage.get(site_object_key(run_id, "index.html"))
    except Exception:
        return 404
    return 200


async def remove_plugin_run(
    db: Any,
    row: Any,
    *,
    storage: Any,
    jobs_root: Path,
    delete_result_layers: bool,
    acknowledge_published_maps: bool,
    published_map_titles: list[str],
    delete_layers: Any,
    cancel: Any,
) -> None:
    if delete_result_layers and published_map_titles and not acknowledge_published_maps:
        raise RemovalBlocked(published_map_titles)
    if row.state in _ACTIVE:
        await cancel(db, row)
    if delete_result_layers:
        ids = output_layer_ids(row)
        if ids:
            await delete_layers(db, row.project_id, ids)
    await erase_run_files(storage, jobs_root, row)
    await db.delete(row)
    await db.commit()
