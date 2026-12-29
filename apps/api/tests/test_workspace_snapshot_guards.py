"""Workspace snapshot migrate + destructive-collapse guards."""

from __future__ import annotations

from app.services.workspace import (
    board_with_extra_removals,
    is_destructive_workspace_collapse,
    layer_protected_from_add_sweep,
    migrate_snapshot_to_v2,
    preserve_removed_project_layers,
    referenced_project_layer_ids,
    snapshot_complexity,
    strip_json_nulls,
)


def test_migrate_v2_repairs_missing_active_tab_without_dropping_design():
    snap = {
        "version": 2,
        # activeTabId intentionally missing — old migrate fell through to v1 wipe
        "tabs": [
            {
                "id": "map-1",
                "type": "map",
                "title": "Map",
                "layerBlocks": [{"id": "lb-1", "type": "layer", "title": "A"}],
                "mapBlocks": [
                    {
                        "id": "mb-1",
                        "type": "map",
                        "stack": [{"projectLayerId": "pl-1", "visible": True}],
                    }
                ],
                "otherBlocks": [{"id": "cb-1", "type": "chart"}],
            },
            {
                "id": "design-1",
                "type": "design",
                "title": "Deck",
                "design": {"format": "presentation", "blocks": [{"id": "x"}]},
                "layerBlocks": [],
                "mapBlocks": [],
                "otherBlocks": [],
            },
        ],
        "workflows": [{"id": "wf-1"}],
    }
    out = migrate_snapshot_to_v2(snap)
    assert out["version"] == 2
    assert out["activeTabId"] in {"map-1", "design-1"}
    assert len(out["tabs"]) == 2
    design = next(t for t in out["tabs"] if t["id"] == "design-1")
    assert design.get("design", {}).get("format") == "presentation"
    m = next(t for t in out["tabs"] if t["id"] == "map-1")
    assert m["mapBlocks"][0]["stack"][0]["projectLayerId"] == "pl-1"
    assert m["otherBlocks"][0]["id"] == "cb-1"
    assert out.get("workflows") == [{"id": "wf-1"}]


def test_migrate_v2_stable_snapshot_compares_equal():
    snap = {
        "version": 2,
        "activeTabId": "map-1",
        "board": {"panX": 0, "panY": 0, "zoom": 1},
        "mapCamera": None,
        "tabs": [
            {
                "id": "map-1",
                "type": "map",
                "title": "Map",
                "closable": False,
                "layerBlocks": [],
                "mapBlocks": [{"id": "mb-1", "type": "map", "stack": []}],
                "otherBlocks": [],
            }
        ],
    }
    once = migrate_snapshot_to_v2(snap)
    twice = migrate_snapshot_to_v2(once)
    assert once == twice


def test_migrate_v2_with_active_tab_still_idempotent():
    snap = {
        "version": 2,
        "activeTabId": "map-1",
        "tabs": [
            {
                "id": "map-1",
                "type": "map",
                "layerBlocks": [],
                "mapBlocks": [{"id": "mb-1", "stack": []}],
                "otherBlocks": [],
            }
        ],
    }
    out = migrate_snapshot_to_v2(snap)
    assert out["activeTabId"] == "map-1"
    assert len(out["tabs"]) == 1


def test_destructive_collapse_detects_empty_overwrite():
    existing = {
        "version": 2,
        "tabs": [
            {
                "id": "map-1",
                "type": "map",
                "layerBlocks": [{"id": "lb-1"}],
                "mapBlocks": [
                    {"id": "mb-1", "stack": [{"projectLayerId": "pl-1"}]}
                ],
                "otherBlocks": [{"id": "cb-1", "type": "chart"}],
            },
            {
                "id": "d-1",
                "type": "design",
                "design": {"format": "frame"},
                "layerBlocks": [],
                "mapBlocks": [],
                "otherBlocks": [],
            },
        ],
    }
    incoming = {
        "version": 2,
        "activeTabId": "map-1",
        "tabs": [
            {
                "id": "map-1",
                "type": "map",
                "layerBlocks": [],
                "mapBlocks": [{"id": "mb-1", "stack": []}],
                "otherBlocks": [],
            }
        ],
    }
    assert is_destructive_workspace_collapse(
        existing, incoming, project_layer_count=3
    )


def test_destructive_collapse_allows_sparse_to_sparse():
    sparse = {
        "version": 2,
        "tabs": [
            {
                "id": "map-1",
                "type": "map",
                "layerBlocks": [],
                "mapBlocks": [{"id": "mb-1", "stack": []}],
                "otherBlocks": [],
            }
        ],
    }
    assert not is_destructive_workspace_collapse(
        sparse, sparse, project_layer_count=2
    )


def test_destructive_collapse_allows_single_layer_onboard_resave():
    """New projects often seed exactly one floating layer card — must autosave."""
    board = {
        "version": 2,
        "tabs": [
            {
                "id": "map-1",
                "type": "map",
                "layerBlocks": [{"id": "lb-1", "type": "layer"}],
                "mapBlocks": [{"id": "mb-1"}],
                "otherBlocks": [],
            }
        ],
    }
    assert not is_destructive_workspace_collapse(
        board, board, project_layer_count=1
    )


def test_destructive_collapse_blocks_true_empty_wipe():
    existing = {
        "version": 2,
        "tabs": [
            {
                "id": "map-1",
                "type": "map",
                "layerBlocks": [{"id": "lb-1"}, {"id": "lb-2"}],
                "mapBlocks": [{"id": "mb-1", "stack": []}],
                "otherBlocks": [],
            }
        ],
    }
    empty = {
        "version": 2,
        "tabs": [
            {
                "id": "map-1",
                "type": "map",
                "layerBlocks": [],
                "mapBlocks": [{"id": "mb-1", "stack": []}],
                "otherBlocks": [],
            }
        ],
    }
    assert is_destructive_workspace_collapse(
        existing, empty, project_layer_count=2
    )


def test_unclipped_reset_does_not_replace_a_worked_board():
    existing = {
        "version": 2,
        "tabs": [
            {
                "id": "map-1",
                "type": "map",
                "layerBlocks": [],
                "mapBlocks": [
                    {
                        "id": "mb",
                        "stack": [
                            {"projectLayerId": "a"},
                            {"projectLayerId": "b"},
                        ],
                        "analysisPanel": {"resultLayerId": "r"},
                    }
                ],
                "otherBlocks": [],
            },
            {
                "id": "sheet-1",
                "type": "clean-ai",
                "layerBlocks": [],
                "mapBlocks": [],
                "otherBlocks": [],
            },
        ],
        "mapUi": {"layerStyles": {"a": {"fillColor": "#111"}}},
        "libraryFolders": [{"id": "f1", "name": "Sources"}],
    }
    incoming = {
        "version": 2,
        "tabs": [
            {
                "id": "map-1",
                "type": "map",
                "layerBlocks": [{"id": "lb-a"}, {"id": "lb-b"}],
                "mapBlocks": [{"id": "mb", "stack": []}],
                "otherBlocks": [],
            }
        ],
        "mapUi": {"layerStyles": {}},
        "libraryFolders": [],
    }
    assert is_destructive_workspace_collapse(
        existing, incoming, project_layer_count=2
    )


def test_taking_one_layer_off_the_map_still_saves():
    existing = {
        "version": 2,
        "tabs": [
            {
                "id": "map-1",
                "type": "map",
                "layerBlocks": [],
                "mapBlocks": [
                    {
                        "id": "mb",
                        "stack": [
                            {"projectLayerId": "a"},
                            {"projectLayerId": "b"},
                        ],
                    }
                ],
                "otherBlocks": [],
            },
            {
                "id": "sheet-1",
                "type": "clean-ai",
                "layerBlocks": [],
                "mapBlocks": [],
                "otherBlocks": [],
            },
        ],
        "mapUi": {"layerStyles": {"a": {"fillColor": "#111"}}},
    }
    incoming = {
        "version": 2,
        "tabs": [
            {
                "id": "map-1",
                "type": "map",
                "layerBlocks": [{"id": "lb-b"}],
                "mapBlocks": [
                    {"id": "mb", "stack": [{"projectLayerId": "a"}]}
                ],
                "otherBlocks": [],
            },
            {
                "id": "sheet-1",
                "type": "clean-ai",
                "layerBlocks": [],
                "mapBlocks": [],
                "otherBlocks": [],
            },
        ],
        "mapUi": {"layerStyles": {"a": {"fillColor": "#111"}}},
    }
    assert not is_destructive_workspace_collapse(
        existing, incoming, project_layer_count=2
    )


def test_referenced_project_layer_ids_skip_removed_cards():
    snap = {
        "version": 2,
        "boardRemovedIds": ["lb-gone"],
        "tabs": [
            {
                "id": "map-1",
                "type": "map",
                "layerBlocks": [
                    {"id": "lb-gone", "projectLayerId": "pl-removed"},
                    {"id": "lb-keep", "projectLayerId": "pl-card"},
                ],
                "mapBlocks": [
                    {
                        "id": "mb-1",
                        "stack": [{"projectLayerId": "pl-stack"}],
                    }
                ],
                "otherBlocks": [],
            }
        ],
    }
    assert referenced_project_layer_ids(snap) == {"pl-card", "pl-stack"}


def test_add_sweep_keeps_staged_failed_and_ingesting_layers():
    from types import SimpleNamespace

    staged = SimpleNamespace(status="staged", catalog_source_id="src-1")
    failed = SimpleNamespace(status="error", catalog_source_id="src-2")
    ingesting = SimpleNamespace(status="clipped", catalog_source_id="src-3")
    leftover = SimpleNamespace(status="clipped", catalog_source_id="src-4")
    service = SimpleNamespace(
        status="clipped",
        catalog_source_id="src-5",
        layer_key="service:microsoft-buildings:src-5",
        dimension="service",
    )
    busy = {"src-3"}
    assert layer_protected_from_add_sweep(staged, busy_source_ids=busy)
    assert layer_protected_from_add_sweep(failed, busy_source_ids=busy)
    assert layer_protected_from_add_sweep(ingesting, busy_source_ids=busy)
    assert layer_protected_from_add_sweep(service, busy_source_ids=busy)
    assert layer_protected_from_add_sweep(leftover, busy_source_ids=busy)


def test_snapshot_complexity_counts():
    c = snapshot_complexity(
        {
            "tabs": [
                {
                    "type": "map",
                    "layerBlocks": [{}, {}],
                    "mapBlocks": [{"stack": [{}, {}]}],
                    "otherBlocks": [{}],
                },
                {"type": "design", "design": {}, "layerBlocks": [], "mapBlocks": [], "otherBlocks": []},
            ]
        }
    )
    assert c["design"] == 1
    assert c["stack"] == 2
    assert c["other"] == 1
    assert c["layerBlocks"] == 2


def test_snapshot_save_drops_null_bytes():
    cleaned = strip_json_nulls({"title": "A\x00B", "rows": ["\x00ok"]})
    assert cleaned == {"title": "AB", "rows": ["ok"]}


def _board(layer_ids: list[str], removed: list[str] | None = None) -> dict:
    return {
        "version": 2,
        "activeTabId": "map-1",
        "tabs": [
            {
                "id": "map-1",
                "type": "map",
                "layerBlocks": [
                    {"id": f"lb-{item}", "projectLayerId": item} for item in layer_ids
                ],
                "mapBlocks": [
                    {
                        "id": "mb-1",
                        "stack": [
                            {"projectLayerId": item, "visible": True} for item in layer_ids
                        ],
                        "overlayLayerIds": list(layer_ids),
                    }
                ],
                "otherBlocks": [],
            }
        ],
        "removedProjectLayerIds": list(removed or []),
        "attributeTables": [{"id": "at-1", "projectLayerId": layer_ids[0]}]
        if layer_ids
        else [],
    }


def test_later_save_cannot_put_a_deleted_layer_back():
    stored = _board(["keep"], removed=["gone"])
    stale = _board(["keep", "gone"], removed=[])
    stale["attributeTables"] = [
        {"id": "at-keep", "projectLayerId": "keep"},
        {"id": "at-gone", "projectLayerId": "gone"},
    ]
    saved = preserve_removed_project_layers(stored, stale)
    assert saved["removedProjectLayerIds"] == ["gone"]
    tab = saved["tabs"][0]
    assert [block["projectLayerId"] for block in tab["layerBlocks"]] == ["keep"]
    assert [entry["projectLayerId"] for entry in tab["mapBlocks"][0]["stack"]] == ["keep"]
    assert tab["mapBlocks"][0]["overlayLayerIds"] == ["keep"]
    assert saved["attributeTables"] == [{"id": "at-keep", "projectLayerId": "keep"}]


def test_stale_save_applies_its_deletion_onto_the_newer_board():
    stored = _board(["keep", "gone"], removed=[])
    stored["tabs"][0]["title"] = "Newer"
    stale = _board(["keep"], removed=["gone"])
    stale["tabs"][0]["title"] = "Older"
    merged = board_with_extra_removals(stored, stale)
    assert merged is not None
    assert merged["tabs"][0]["title"] == "Newer"
    assert merged["removedProjectLayerIds"] == ["gone"]
    assert [entry["projectLayerId"] for entry in merged["tabs"][0]["mapBlocks"][0]["stack"]] == [
        "keep"
    ]
    assert board_with_extra_removals(stored, _board(["keep", "gone"])) is None
