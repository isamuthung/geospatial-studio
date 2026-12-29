"""Workspace snapshot helpers (v2 board JSON + migrate from onboarding v1)."""

from __future__ import annotations

import copy
from typing import Any
from uuid import UUID, uuid4

from fastapi import HTTPException
from sqlalchemy import delete as sa_delete, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Project, ProjectLayer, ProjectLayerFeature, ProjectWorkspaceState, User
from app.services.catalog_stage import (
    project_collab_group_id,
    resolve_stageable_catalog_source,
)


async def release_project_layer_catalog_slot(
    db: AsyncSession, layer_ids: list[UUID]
) -> None:
    """Free the one-catalog-layer-per-project slot before features are removed.

    Copied polygons can take a while to delete. Add Layer only needs this
    update committed so a new row can be staged immediately.
    """
    for lid in layer_ids:
        await db.execute(
            text(
                """
                UPDATE project_layers
                SET catalog_layer_id = :slot,
                    status = 'deleting',
                    feature_count = 0,
                    error_message = NULL
                WHERE id = CAST(:id AS uuid)
                  AND catalog_layer_id NOT LIKE 'deleted:%'
                """
            ),
            {"id": str(lid), "slot": f"deleted:{lid}"},
        )


async def delete_project_layer_rows(db: AsyncSession, layer_ids: list[UUID]) -> None:
    """Remove layers and clipped features in two statements.

    Deleting each feature by primary key loads hundreds of thousands of rows
    into the session and holds the database until every other request times out.
    """
    if not layer_ids:
        return
    await db.execute(text("SET LOCAL statement_timeout = '120s'"))
    await db.execute(
        sa_delete(ProjectLayerFeature).where(
            ProjectLayerFeature.project_layer_id.in_(layer_ids)
        ),
        execution_options={"synchronize_session": False},
    )
    await db.execute(
        sa_delete(ProjectLayer).where(ProjectLayer.id.in_(layer_ids)),
        execution_options={"synchronize_session": False},
    )


def _block_id() -> str:
    return f"lb-{uuid4().hex[:10]}"


_MAP_W = 360


def _layout_origin() -> tuple[int, int]:
    """Map block center-x, higher on the board; layers pack in a 2-col grid beneath."""
    board_w, board_h = 2400, 1600
    map_w = _MAP_W
    map_x = (board_w - map_w) // 2
    map_y = int(board_h * 0.28)
    return map_x, map_y


_LAYER_W = 340
_LAYER_H = 52
_LAYER_GAP = 8
_LAYER_ROW_H = _LAYER_H + _LAYER_GAP
_LAYER_COLS = 2
_GAP_BELOW_MAP = 10
_MAP_HEADER_H = 36
_MAP_STACK_ROW_H = 36
_MAP_FOOTER_H = 34
_BOARD_W = 2400


def _map_visual_h(map_block: dict[str, Any] | None) -> int:
    stack = (map_block or {}).get("stack") if isinstance(map_block, dict) else None
    n = len(stack) if isinstance(stack, list) else 0
    return _MAP_HEADER_H + max(n, 1) * _MAP_STACK_ROW_H + _MAP_FOOTER_H


def _layer_grid_origin(map_x: int, map_y: int, map_w: int, map_h: int) -> tuple[int, int]:
    grid_w = _LAYER_COLS * _LAYER_W + (_LAYER_COLS - 1) * _LAYER_GAP
    x0 = map_x + (map_w - grid_w) // 2
    x0 = max(24, min(x0, _BOARD_W - grid_w - 24))
    y0 = map_y + map_h + _GAP_BELOW_MAP
    return x0, y0


def _layer_slot(map_x: int, map_y: int, map_w: int, map_h: int, index: int) -> tuple[int, int]:
    x0, y0 = _layer_grid_origin(map_x, map_y, map_w, map_h)
    col = index % _LAYER_COLS
    row = index // _LAYER_COLS
    return x0 + col * (_LAYER_W + _LAYER_GAP), y0 + row * _LAYER_ROW_H


def _rects_overlap(
    a: dict[str, float],
    b: dict[str, float],
    pad: float = 8,
) -> bool:
    return not (
        a["x"] + a["w"] + pad <= b["x"]
        or b["x"] + b["w"] + pad <= a["x"]
        or a["y"] + a["h"] + pad <= b["y"]
        or b["y"] + b["h"] + pad <= a["y"]
    )


def _place_under_map(
    map_block: dict[str, Any] | None,
    existing: list[dict[str, Any]],
) -> tuple[int, int]:
    """First free slot in the 2-column grid under the map."""
    ox, oy = _layout_origin()
    if map_block and isinstance(map_block, dict):
        map_x = int(map_block.get("x") if map_block.get("x") is not None else ox)
        map_y = int(map_block.get("y") if map_block.get("y") is not None else oy)
        map_w = int(map_block.get("w") or _MAP_W)
        map_h = _map_visual_h(map_block)
    else:
        map_x, map_y, map_w, map_h = ox, oy, _MAP_W, _map_visual_h(None)

    x0, y0 = _layer_grid_origin(map_x, map_y, map_w, map_h)
    obstacles: list[dict[str, float]] = [
        {"x": float(map_x), "y": float(map_y), "w": float(map_w), "h": float(map_h)}
    ]
    for b in existing:
        if not isinstance(b, dict):
            continue
        obstacles.append(
            {
                "x": float(b.get("x") or 0),
                "y": float(b.get("y") or 0),
                "w": float(b.get("w") or _LAYER_W),
                "h": float(b.get("h") or _LAYER_H),
            }
        )

    for row in range(40):
        for col in range(_LAYER_COLS):
            candidate = {
                "x": float(x0 + col * (_LAYER_W + _LAYER_GAP)),
                "y": float(y0 + row * _LAYER_ROW_H),
                "w": float(_LAYER_W),
                "h": float(_LAYER_H),
            }
            if not any(_rects_overlap(candidate, o) for o in obstacles):
                return int(candidate["x"]), int(candidate["y"])
    return _layer_slot(map_x, map_y, map_w, map_h, len(existing))


def layer_block_from_project_layer(
    layer: ProjectLayer,
    *,
    index: int = 0,
    map_block: dict[str, Any] | None = None,
    existing: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Build a floating layer card. Prefer under ``map_block`` when provided."""
    if map_block is not None or existing is not None:
        x, y = _place_under_map(map_block, list(existing or []))
    else:
        map_x, map_y = _layout_origin()
        map_h = _map_visual_h(None)
        x, y = _layer_slot(map_x, map_y, _MAP_W, map_h, index)
    return {
        "id": _block_id(),
        "type": "layer",
        "projectLayerId": str(layer.id),
        "sourceId": str(layer.catalog_source_id) if layer.catalog_source_id else None,
        "layerId": layer.catalog_layer_id,
        "dimension": layer.dimension,
        "title": layer.display_title,
        "status": layer.status,
        "x": x,
        "y": y,
        "w": _LAYER_W,
        "h": _LAYER_H,
        "showOnMap": False,
    }


def build_workspace_snapshot_v2(layers: list[ProjectLayer]) -> dict[str, Any]:
    blocks = [layer_block_from_project_layer(layer, index=i) for i, layer in enumerate(layers)]
    map_x, map_y = _layout_origin()
    # Open on the cards. They start in the middle of the board, out of view of its corner.
    left = min([map_x, *(block["x"] for block in blocks)])
    return {
        "version": 2,
        "activeTabId": "map-1",
        "board": {"panX": 24 - left, "panY": 24 - map_y, "zoom": 1},
        "mapCamera": None,
        "tabs": [
            {
                "id": "map-1",
                "type": "map",
                "title": "Map",
                "closable": False,
                "layerBlocks": blocks,
                "mapBlocks": [
                    {
                        "id": "mb-map-1",
                        "type": "map",
                        "title": "Map 1",
                        "x": map_x,
                        "y": map_y,
                        "w": _MAP_W,
                        "h": _map_visual_h(None),
                    }
                ],
                "otherBlocks": [],
            }
        ],
        "seededFromOnboarding": True,
    }


def migrate_snapshot_to_v2(snapshot: dict[str, Any] | None) -> dict[str, Any]:
    """Normalize stored JSON to version 2 (idempotent, non-destructive for v2).

    v2 snapshots with a ``tabs`` array are repaired in place (missing
    ``activeTabId``, default keys). We must NOT fall through to the v1 rebuild
    just because ``activeTabId`` is missing — that path drops design docs and
    map stacks.
    """
    if not snapshot or not isinstance(snapshot, dict):
        return build_workspace_snapshot_v2([])

    version = int(snapshot.get("version") or 1)
    if version >= 2 and isinstance(snapshot.get("tabs"), list):
        # Ensure required keys exist
        out = dict(snapshot)
        out["version"] = 2
        out.setdefault("board", {"panX": 0, "panY": 0, "zoom": 1})
        out.setdefault("mapCamera", None)
        tabs = []
        for tab in out["tabs"]:
            if not isinstance(tab, dict):
                continue
            t = dict(tab)
            t.setdefault("title", "Map" if t.get("type") == "map" else "Tab")
            t.setdefault("closable", t.get("type") != "map")
            t.setdefault("layerBlocks", [])
            t.setdefault("mapBlocks", [])
            t.setdefault("otherBlocks", [])
            # Ensure layer blocks have ids/positions
            fixed_layers = []
            for i, raw in enumerate(t["layerBlocks"] or []):
                if not isinstance(raw, dict):
                    continue
                b = dict(raw)
                b.setdefault("id", _block_id())
                b.setdefault("type", "layer")
                b.setdefault("x", 520 + (i % 2) * 220)
                b.setdefault("y", 48 + (i // 2) * 100)
                b.setdefault("w", 200)
                b.setdefault("h", 72)
                b.setdefault("showOnMap", False)
                fixed_layers.append(b)
            t["layerBlocks"] = fixed_layers
            tabs.append(t)
        out["tabs"] = tabs
        active = out.get("activeTabId") or out.get("activeTab")
        if not (isinstance(active, str) and any(t.get("id") == active for t in tabs)):
            out["activeTabId"] = tabs[0]["id"] if tabs else "map-1"
        else:
            out["activeTabId"] = active
        return out

    # v1 → v2
    old_tabs = snapshot.get("tabs") or []
    tabs: list[dict[str, Any]] = []
    for ti, old in enumerate(old_tabs):
        old = old if isinstance(old, dict) else {}
        blocks = []
        for i, raw in enumerate(old.get("layerBlocks") or []):
            raw = raw if isinstance(raw, dict) else {}
            map_x, map_y = _layout_origin()
            map_w, map_h = _MAP_W, _map_visual_h(None)
            layer_w, layer_gap, layer_row_h, cols = (
                _LAYER_W,
                _LAYER_GAP,
                _LAYER_ROW_H,
                _LAYER_COLS,
            )
            gap = _GAP_BELOW_MAP
            grid_w = cols * layer_w + (cols - 1) * layer_gap
            layer_x0 = map_x + (map_w - grid_w) // 2
            layer_y0 = map_y + map_h + gap
            col = i % cols
            row = i // cols
            blocks.append(
                {
                    "id": _block_id(),
                    "type": "layer",
                    "projectLayerId": raw.get("projectLayerId"),
                    "sourceId": raw.get("sourceId"),
                    "layerId": raw.get("layerId") or "",
                    "dimension": raw.get("dimension"),
                    "title": raw.get("title") or raw.get("layerId") or "Layer",
                    "status": raw.get("status") or "staged",
                    "x": raw.get("x", layer_x0 + col * (layer_w + layer_gap)),
                    "y": raw.get("y", layer_y0 + row * layer_row_h),
                    "w": raw.get("w", layer_w),
                    "h": raw.get("h", _LAYER_H),
                    "showOnMap": False,
                }
            )
        tab_id = str(old.get("id") or f"map-{ti + 1}")
        map_x, map_y = _layout_origin()
        # Preserve map stacks / otherBlocks when present on v1-ish payloads.
        old_maps = old.get("mapBlocks") if isinstance(old.get("mapBlocks"), list) else None
        map_blocks = (
            [m for m in old_maps if isinstance(m, dict)]
            if old_maps
            else [
                {
                    "id": f"mb-{tab_id}",
                    "type": "map",
                    "title": "Map 1",
                    "x": map_x,
                    "y": map_y,
                    "w": _MAP_W,
                    "h": 220,
                }
            ]
        )
        other_blocks = (
            [b for b in (old.get("otherBlocks") or []) if isinstance(b, dict)]
            if isinstance(old.get("otherBlocks"), list)
            else []
        )
        tab_out: dict[str, Any] = {
            "id": tab_id,
            "type": old.get("type") or "map",
            "title": "Map" if (old.get("type") or "map") == "map" else str(old.get("title") or "Tab"),
            "closable": False if ti == 0 else bool(old.get("closable", True)),
            "layerBlocks": blocks,
            "mapBlocks": map_blocks,
            "otherBlocks": other_blocks,
        }
        if old.get("design") is not None:
            tab_out["design"] = old.get("design")
        tabs.append(tab_out)
    if not tabs:
        return build_workspace_snapshot_v2([])

    active = snapshot.get("activeTabId") or snapshot.get("activeTab") or tabs[0]["id"]
    if active == "map":
        active = tabs[0]["id"]
    out_v1: dict[str, Any] = {
        "version": 2,
        "activeTabId": active if any(t["id"] == active for t in tabs) else tabs[0]["id"],
        "board": snapshot.get("board")
        if isinstance(snapshot.get("board"), dict)
        else {"panX": 0, "panY": 0, "zoom": 1},
        "mapCamera": snapshot.get("mapCamera"),
        "tabs": tabs,
        "seededFromOnboarding": bool(snapshot.get("seededFromOnboarding")),
    }
    # Carry forward non-tab workspace keys (workflows, panes, etc.).
    for key, value in snapshot.items():
        if key in out_v1 or key in ("tabs", "version", "activeTab", "activeTabId"):
            continue
        out_v1[key] = value
    return out_v1


def snapshot_complexity(snapshot: dict[str, Any] | None) -> dict[str, int]:
    """Counts used to detect destructive empty overwrites."""
    if not snapshot or not isinstance(snapshot, dict):
        return {
            "tabs": 0,
            "design": 0,
            "stack": 0,
            "other": 0,
            "layerBlocks": 0,
        }
    tabs = [t for t in (snapshot.get("tabs") or []) if isinstance(t, dict)]
    design_n = 0
    stack_n = 0
    other_n = 0
    layer_block_n = 0
    for t in tabs:
        if t.get("type") == "design" or t.get("design"):
            design_n += 1
        layer_block_n += len(
            [b for b in (t.get("layerBlocks") or []) if isinstance(b, dict)]
        )
        other_n += len(
            [b for b in (t.get("otherBlocks") or []) if isinstance(b, dict)]
        )
        for m in t.get("mapBlocks") or []:
            if not isinstance(m, dict):
                continue
            stack = m.get("stack") or []
            if isinstance(stack, list):
                stack_n += len(stack)
    return {
        "tabs": len(tabs),
        "design": design_n,
        "stack": stack_n,
        "other": other_n,
        "layerBlocks": layer_block_n,
    }


def board_kept_work(snapshot: dict[str, Any] | None) -> dict[str, int]:
    """Map stacks, other tabs, styles, and analysis a reload must keep."""
    counts = {"stack": 0, "tabs": 0, "styles": 0, "analysis": 0, "folders": 0}
    if not snapshot or not isinstance(snapshot, dict):
        return counts
    for tab in snapshot.get("tabs") or []:
        if not isinstance(tab, dict):
            continue
        if (tab.get("type") or "map") != "map" or tab.get("design"):
            counts["tabs"] += 1
        for block in tab.get("mapBlocks") or []:
            if not isinstance(block, dict):
                continue
            stack = block.get("stack") or []
            if isinstance(stack, list):
                counts["stack"] += len(stack)
            panel = block.get("analysisPanel")
            if isinstance(panel, dict) and panel:
                counts["analysis"] += 1
    counts["tabs"] += len(
        [tab for tab in (snapshot.get("libraryTabs") or []) if isinstance(tab, dict)]
    )
    ui = snapshot.get("mapUi")
    if isinstance(ui, dict) and isinstance(ui.get("layerStyles"), dict):
        counts["styles"] = len(ui["layerStyles"])
    folders = snapshot.get("libraryFolders") or []
    if isinstance(folders, list):
        counts["folders"] = len(folders)
    return counts


def _lost_worked_board(
    existing: dict[str, Any] | None, incoming: dict[str, Any]
) -> bool:
    """A reload that puts layers back as cards and drops the saved work.

    Taking one layer off the map stays allowed. Clearing the stack is refused
    when that same save also drops sheets, styles, analysis, or folders.
    """
    old = board_kept_work(existing)
    new = board_kept_work(incoming)
    if old["stack"] <= 0 or new["stack"] > 0:
        return False
    return any(
        old[key] > 0 and new[key] == 0
        for key in ("tabs", "styles", "analysis", "folders")
    )


def is_destructive_workspace_collapse(
    existing: dict[str, Any] | None,
    incoming: dict[str, Any],
    *,
    project_layer_count: int = 0,
) -> bool:
    """True when incoming would wipe a richer board (design / stacks / blocks).

    Used to reject blank autosaves after a failed hydrate, and a save that
    puts a clipped map back to unclipped cards while dropping tabs or styles.
    Intentional full resets are rare — require an explicit client force flag
    later if needed.

    Important: a brand-new onboarded project with one floating layer card must
    be allowed to re-save itself. ``layerBlocks <= 1`` used to mark that board
    as "sparse", so the first autosave 409'd even when nothing was lost.
    """
    if _lost_worked_board(existing, incoming):
        return True

    old = snapshot_complexity(existing)
    new = snapshot_complexity(incoming)
    old_score = (
        old["design"] * 10
        + old["stack"] * 5
        + old["other"] * 3
        + old["layerBlocks"]
    )
    new_score = (
        new["design"] * 10
        + new["stack"] * 5
        + new["other"] * 3
        + new["layerBlocks"]
    )
    # Equal or richer incoming is never a wipe (includes identical re-saves).
    if new_score >= old_score:
        return False

    old_rich = (
        old_score > 0
        or (project_layer_count > 0 and old["layerBlocks"] > 0)
    )
    new_empty = (
        new["design"] == 0
        and new["stack"] == 0
        and new["other"] == 0
        and new["layerBlocks"] == 0
    )
    return bool(old_rich and new_empty)


async def get_or_create_workspace_state(
    db: AsyncSession, project: Project, *, lock: bool = False
) -> ProjectWorkspaceState:
    stmt = (
        select(ProjectWorkspaceState)
        .where(ProjectWorkspaceState.project_id == project.id)
        .execution_options(populate_existing=True)
    )
    if lock:
        stmt = stmt.with_for_update()
    result = await db.execute(stmt)
    state = result.scalar_one_or_none()
    if state is None:
        await db.refresh(project, attribute_names=["layers"])
        layers = list(getattr(project, "layers", None) or [])
        state = ProjectWorkspaceState(
            id=uuid4(),
            project_id=project.id,
            snapshot=build_workspace_snapshot_v2(layers),
        )
        db.add(state)
        await db.flush()
        return state
    migrated = migrate_snapshot_to_v2(
        state.snapshot if isinstance(state.snapshot, dict) else None
    )
    # Assign only when migrate changed JSON. A no-op assign still dirties
    # JSONB and GET /workspace would bump updated_at → false 409s on save.
    if migrated != (state.snapshot if isinstance(state.snapshot, dict) else None):
        state.snapshot = migrated
    return state


def removed_project_layer_ids(snapshot: dict[str, Any] | None) -> list[str]:
    """Layer ids the user deleted, in first-seen order."""
    if not isinstance(snapshot, dict):
        return []
    raw = snapshot.get("removedProjectLayerIds") or []
    if not isinstance(raw, list):
        return []
    out: list[str] = []
    for item in raw:
        if isinstance(item, str) and item and item not in out:
            out.append(item)
    return out


def _strip_removed_layers_from_tab(tab: Any, gone: set[str]) -> Any:
    if not isinstance(tab, dict) or not gone:
        return tab
    next_tab = tab
    blocks = tab.get("layerBlocks")
    if isinstance(blocks, list):
        kept = [
            block
            for block in blocks
            if not (
                isinstance(block, dict)
                and (
                    block.get("projectLayerId") in gone
                    or block.get("derivedLayerId") in gone
                )
            )
        ]
        if len(kept) != len(blocks):
            next_tab = {**next_tab, "layerBlocks": kept}
    maps = tab.get("mapBlocks")
    if isinstance(maps, list):
        next_maps: list[Any] = []
        maps_changed = False
        for block in maps:
            if not isinstance(block, dict):
                next_maps.append(block)
                continue
            stack = block.get("stack")
            overlay = block.get("overlayLayerIds")
            panel = block.get("analysisPanel")
            next_stack = stack
            next_overlay = overlay
            next_panel = panel
            if isinstance(stack, list):
                filtered = [
                    entry
                    for entry in stack
                    if not (
                        isinstance(entry, dict) and entry.get("projectLayerId") in gone
                    )
                ]
                if len(filtered) != len(stack):
                    next_stack = filtered
            if isinstance(overlay, list):
                filtered_overlay = [item for item in overlay if item not in gone]
                if len(filtered_overlay) != len(overlay):
                    next_overlay = filtered_overlay
            if isinstance(panel, dict) and panel.get("resultLayerId") in gone:
                next_panel = {**panel, "resultLayerId": ""}
            if (
                next_stack is not stack
                or next_overlay is not overlay
                or next_panel is not panel
            ):
                maps_changed = True
                block = {
                    **block,
                    "stack": next_stack if isinstance(next_stack, list) else [],
                    "overlayLayerIds": next_overlay
                    if isinstance(next_overlay, list)
                    else [],
                    "analysisPanel": next_panel,
                }
            next_maps.append(block)
        if maps_changed:
            next_tab = {**next_tab, "mapBlocks": next_maps}
    others = tab.get("otherBlocks")
    if isinstance(others, list):
        kept_others = [
            block
            for block in others
            if not (
                isinstance(block, dict)
                and isinstance(block.get("projectLayerId"), str)
                and block.get("projectLayerId") in gone
            )
        ]
        if len(kept_others) != len(others):
            next_tab = {**next_tab, "otherBlocks": kept_others}
    return next_tab


def preserve_removed_project_layers(
    existing: dict[str, Any] | None,
    incoming: dict[str, Any],
) -> dict[str, Any]:
    """Keep every layer id either snapshot has deleted, and drop those cards.

    A reload starts from the snapshot it loaded and saves that. If the delete
    already landed, that older body would put the layer back. Union the
    deleted ids and strip them from the board that is about to be stored.
    """
    removed = removed_project_layer_ids(existing)
    for item in removed_project_layer_ids(incoming):
        if item not in removed:
            removed.append(item)
    if not removed:
        return incoming
    gone = set(removed)
    next_snap = dict(incoming)
    next_snap["removedProjectLayerIds"] = removed
    for key in ("tabs", "libraryTabs"):
        tabs = incoming.get(key)
        if not isinstance(tabs, list):
            continue
        next_snap[key] = [_strip_removed_layers_from_tab(tab, gone) for tab in tabs]
    tables = incoming.get("attributeTables")
    if isinstance(tables, list):
        next_snap["attributeTables"] = [
            table
            for table in tables
            if not (
                isinstance(table, dict) and table.get("projectLayerId") in gone
            )
        ]
    return next_snap


def removals_grew(
    existing: dict[str, Any] | None, incoming: dict[str, Any] | None
) -> bool:
    old = set(removed_project_layer_ids(existing))
    return any(item not in old for item in removed_project_layer_ids(incoming))


def board_with_extra_removals(
    existing: dict[str, Any], incoming: dict[str, Any]
) -> dict[str, Any] | None:
    """Apply layer deletions from a stale save onto the board that is stored.

    The rest of the stale body is an older workspace. Only the new deletions
    are taken, so a reload cannot resurrect a layer or overwrite newer work.
    """
    if not removals_grew(existing, incoming):
        return None
    # Copy before stripping so the stored snapshot object is not aliased.
    base = copy.deepcopy(existing)
    base["removedProjectLayerIds"] = removed_project_layer_ids(incoming)
    return preserve_removed_project_layers(existing, base)


def strip_json_nulls(value: Any) -> Any:
    """Postgres jsonb rejects a null byte. A copied field can carry one."""
    if isinstance(value, str):
        return value.replace("\x00", "")
    if isinstance(value, list):
        return [strip_json_nulls(item) for item in value]
    if isinstance(value, dict):
        return {
            strip_json_nulls(key) if isinstance(key, str) else key: strip_json_nulls(item)
            for key, item in value.items()
        }
    return value


async def put_workspace_snapshot(
    db: AsyncSession, project: Project, snapshot: dict[str, Any]
) -> dict[str, Any]:
    if not isinstance(snapshot, dict):
        raise HTTPException(status_code=400, detail="snapshot must be an object")
    normalized = strip_json_nulls(migrate_snapshot_to_v2(snapshot))
    state = await get_or_create_workspace_state(db, project, lock=True)
    existing = state.snapshot if isinstance(state.snapshot, dict) else None
    # A save that raced a delete still lists the layer. Keep the deletion.
    normalized = preserve_removed_project_layers(
        existing if isinstance(existing, dict) else None,
        normalized,
    )
    layer_count = len(list(getattr(project, "layers", None) or []))
    if is_destructive_workspace_collapse(
        existing, normalized, project_layer_count=layer_count
    ) and not removals_grew(existing if isinstance(existing, dict) else None, normalized):
        raise HTTPException(
            status_code=409,
            detail=(
                "Refusing to overwrite a richer workspace with an empty board. "
                "Reload the project; if this persists, restore from backup."
            ),
        )
    state.snapshot = normalized
    # Keep Home → Exports current in the same transaction as the workspace save.
    from app.services.export_index import sync_export_assets

    await sync_export_assets(db, project, normalized)
    await db.flush()
    return normalized


def layer_protected_from_add_sweep(layer: Any, *, busy_source_ids: set[str]) -> bool:
    """Keep every project layer that is missing from the saved board.

    Add Layer used to delete rows the snapshot did not name. That removed
    catalog layers the user had added, and the inputs of a plug-in run or
    preset, because those layers often have no map card. A layer leaves the
    project only when the user deletes it.
    """
    del layer, busy_source_ids
    return True


def layers_board_cleanup_would_drop(
    layers: list[Any],
    referenced_ids: set[str],
    *,
    busy_source_ids: set[str] | None = None,
) -> list[Any]:
    """Rows Add Layer used to delete because they were not on the board."""
    busy = busy_source_ids or set()
    referenced = {str(item) for item in referenced_ids}
    filter_sources = {
        str(getattr(item, "layer_key", "") or "").split(":", 1)[1]
        for item in layers
        if str(getattr(item, "layer_key", "") or "").startswith("filter:")
    }
    return [
        layer
        for layer in layers
        if str(getattr(layer, "id", "") or "") not in referenced
        and str(getattr(layer, "id", "") or "") not in filter_sources
        and int(getattr(layer, "feature_count", 0) or 0) < 20000
        and not layer_protected_from_add_sweep(layer, busy_source_ids=busy)
    ]


def referenced_project_layer_ids(snap: dict[str, Any] | None) -> set[str]:
    """Project layer ids still on a board card, map stack, or Dataset AI rule."""
    if not isinstance(snap, dict):
        return set()
    removed = {
        item for item in (snap.get("boardRemovedIds") or []) if isinstance(item, str)
    }
    ids: set[str] = set()

    def take(value: Any) -> None:
        if isinstance(value, str) and value:
            ids.add(value)

    for tab in snap.get("tabs") or []:
        if not isinstance(tab, dict):
            continue
        for block in tab.get("layerBlocks") or []:
            if not isinstance(block, dict) or block.get("id") in removed:
                continue
            take(block.get("projectLayerId"))
            take(block.get("derivedLayerId"))
        for other in tab.get("otherBlocks") or []:
            if not isinstance(other, dict) or other.get("id") in removed:
                continue
            take(other.get("projectLayerId"))
        for map_block in tab.get("mapBlocks") or []:
            if not isinstance(map_block, dict) or map_block.get("id") in removed:
                continue
            for entry in map_block.get("stack") or []:
                if isinstance(entry, dict):
                    take(entry.get("projectLayerId"))
            for layer_id in map_block.get("overlayLayerIds") or []:
                take(layer_id)
            panel = map_block.get("analysisPanel")
            if isinstance(panel, dict):
                take(panel.get("resultLayerId"))
        session = tab.get("cleanAi")
        if isinstance(session, dict):
            take(session.get("outputLayerId"))
            for sheet in session.get("sheets") or []:
                if isinstance(sheet, dict):
                    take(sheet.get("outputLayerId"))
            for source in session.get("sources") or []:
                if isinstance(source, dict):
                    take(source.get("projectLayerId"))
            for field in session.get("outputFields") or []:
                if not isinstance(field, dict):
                    continue
                rule = field.get("valueRule")
                if not isinstance(rule, dict):
                    continue
                if rule.get("kind") == "spatial_within":
                    take(rule.get("polygonLayerId"))
                if rule.get("kind") == "lookup":
                    take(rule.get("lookupLayerId"))
    return ids


def record_clipped_layers_on_map(
    snap: dict[str, Any],
    layers: list[dict[str, Any]],
    map_block_id: str | None,
) -> dict[str, Any]:
    """Keep each successful clip on the named map, once.

    The snapshot must already be the latest row. This does not choose a map
    when ``map_block_id`` is missing — attaching to the first map wrote the
    layer onto the wrong block.
    """
    attached = {
        str(layer.get("id")): layer
        for layer in layers
        if layer.get("id") and layer.get("status") != "error"
    }
    tabs_out: list[Any] = []
    for tab in snap.get("tabs") or []:
        if not isinstance(tab, dict):
            tabs_out.append(tab)
            continue
        t = dict(tab)
        blocks: list[Any] = []
        for block in t.get("layerBlocks") or []:
            if not isinstance(block, dict):
                continue
            bb = dict(block)
            plid = str(bb.get("projectLayerId") or "")
            layer = attached.get(plid)
            if plid in attached and bb.get("kind") != "filter":
                continue
            if layer and layer.get("status"):
                bb["status"] = layer["status"]
            if layer and layer.get("title"):
                bb["title"] = layer["title"]
            blocks.append(bb)
        t["layerBlocks"] = blocks
        maps: list[Any] = []
        for raw_map in t.get("mapBlocks") or []:
            if not isinstance(raw_map, dict):
                continue
            mm = dict(raw_map)
            seen: set[str] = set()
            stack: list[dict[str, Any]] = []
            for entry in mm.get("stack") or []:
                if not isinstance(entry, dict):
                    continue
                pid = str(entry.get("projectLayerId") or "")
                if not pid or pid in seen:
                    continue
                seen.add(pid)
                stack.append(entry)
            if map_block_id and str(mm.get("id") or "") == map_block_id:
                for pid, layer in attached.items():
                    if pid in seen:
                        continue
                    seen.add(pid)
                    stack.append(
                        {
                            "projectLayerId": pid,
                            "visible": True,
                            "title": layer.get("title") or "Layer",
                        }
                    )
            mm["stack"] = stack
            mm["overlayLayerIds"] = [
                str(entry.get("projectLayerId"))
                for entry in stack
                if entry.get("projectLayerId")
            ]
            maps.append(mm)
        t["mapBlocks"] = maps
        tabs_out.append(t)
    return {**snap, "tabs": tabs_out}


def _snapshot_has_map_board(snap: dict[str, Any]) -> bool:
    for tab in snap.get("tabs") or []:
        if not isinstance(tab, dict) or tab.get("type") != "map":
            continue
        if tab.get("mapBlocks") or tab.get("layerBlocks"):
            return True
    return False


async def add_project_layer(
    db: AsyncSession,
    project: Project,
    *,
    source_id: UUID,
    layers_cap: int | None = None,
    user: User,
) -> tuple[ProjectLayer, dict[str, Any]]:
    cap = layers_cap
    existing = list(getattr(project, "layers", None) or [])
    if not existing:
        await db.refresh(project, attribute_names=["layers"])
        existing = list(project.layers or [])

    state = await get_or_create_workspace_state(db, project)
    snap = migrate_snapshot_to_v2(
        state.snapshot if isinstance(state.snapshot, dict) else None
    )
    collab_group_id = await project_collab_group_id(db, project.id)
    source = await resolve_stageable_catalog_source(
        db, source_id, user, collab_group_id=collab_group_id
    )
    # A blank snapshot must not wipe rows. Layers that are not on the board
    # stay: the user added them, or a plug-in run or preset still names them.
    # A derived filter's source stays even with no card.
    busy_sources: set[str] = set()
    source_ids = [
        layer.catalog_source_id
        for layer in existing
        if layer.catalog_source_id is not None
    ]
    if source_ids:
        from app.models import CatalogSource

        rows = (
            await db.execute(
                select(CatalogSource.id, CatalogSource.ingest_status).where(
                    CatalogSource.id.in_(source_ids)
                )
            )
        ).all()
        busy_sources = {
            str(row[0])
            for row in rows
            if (row[1] or "") in {"ingesting", "queued"}
        }
    referenced: set[str] = set()
    if _snapshot_has_map_board(snap):
        referenced = referenced_project_layer_ids(snap)
        stale = layers_board_cleanup_would_drop(
            existing, referenced, busy_source_ids=busy_sources
        )
        if stale:
            from app.services.raster_clip import delete_raster_window

            for layer in stale:
                await delete_raster_window(project.id, layer.id)
            await release_project_layer_catalog_slot(db, [layer.id for layer in stale])
            await db.commit()
            try:
                await delete_project_layer_rows(db, [layer.id for layer in stale])
                await db.commit()
            except Exception:
                await db.rollback()
            stale_ids = {str(layer.id) for layer in stale}
            existing = [layer for layer in existing if str(layer.id) not in stale_ids]

    # One catalog source per project. A row still on the board is that layer.
    # A row the board dropped, or a clip that failed, is removed and staged again.
    same = next(
        (
            layer
            for layer in existing
            if layer.catalog_layer_id
            and layer.catalog_layer_id == source.layer_id
            and not str(getattr(layer, "layer_key", "") or "").startswith("filter:")
            and getattr(layer, "dimension", None) != "derived"
        ),
        None,
    )
    if same is not None:
        # A derived filter keeps its own copy. It does not keep this catalog
        # row when that source is no longer on the board.
        on_board = str(same.id) in referenced
        source_busy = str(source.id) in busy_sources or (same.status or "") == "staged"
        broken = same.status in {"error", "deleting"} or str(
            same.catalog_layer_id or ""
        ).startswith("deleted:")
        if source_busy:
            return same, snap
        if _snapshot_has_map_board(snap) and (broken or not on_board):
            from app.services.raster_clip import delete_raster_window

            await delete_raster_window(project.id, same.id)
            await release_project_layer_catalog_slot(db, [same.id])
            await db.commit()
            try:
                await delete_project_layer_rows(db, [same.id])
                await db.commit()
            except Exception:
                await db.rollback()
            existing = [layer for layer in existing if layer.id != same.id]
        else:
            return same, snap

    if cap is not None and len(existing) >= cap:
        raise HTTPException(
            status_code=400,
            detail=f"A project can use up to {cap} catalog sources. Remove one to add another.",
        )

    layer = ProjectLayer(
        id=uuid4(),
        project_id=project.id,
        catalog_source_id=source.id,
        catalog_layer_id=source.layer_id,
        layer_key=source.layer_key,
        dimension=source.dimension,
        display_title=source.display_title,
        status="staged",
        sort_order=len(existing),
    )
    db.add(layer)
    await db.flush()
    # The browser places the card and the map stack. Do not write the snapshot
    # here — that overwrites a board the user just edited.
    return layer, snap