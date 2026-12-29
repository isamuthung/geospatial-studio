"""Design-tab checkpoint hash + snapshot apply."""

from types import SimpleNamespace
from uuid import uuid4

from app.services.design_revisions import (
    apply_design_to_snapshot,
    apply_revision_to_snapshot,
    can_restore_design,
    document_hash,
    history_payload,
    iter_design_tabs,
)


def test_solo_owner_can_restore():
    owner = uuid4()
    project = SimpleNamespace(owner_id=owner)
    user = SimpleNamespace(id=owner)
    assert can_restore_design(
        project=project, user=user, group_role=None, collaborative=False
    )


def test_group_member_cannot_restore():
    project = SimpleNamespace(owner_id=uuid4())
    user = SimpleNamespace(id=uuid4())
    assert not can_restore_design(
        project=project, user=user, group_role="member", collaborative=True
    )
    assert can_restore_design(
        project=project, user=user, group_role="admin", collaborative=True
    )


def test_document_hash_stable():
    a = {"format": "docs", "blocks": [{"id": "1", "type": "text"}]}
    b = {"blocks": [{"type": "text", "id": "1"}], "format": "docs"}
    assert document_hash(a) == document_hash(b)


def test_iter_design_tabs_skips_map():
    rows = iter_design_tabs(
        {
            "tabs": [
                {"id": "map-1", "type": "map"},
                {
                    "id": "docs-1",
                    "type": "design",
                    "design": {"format": "docs", "blocks": []},
                },
            ]
        }
    )
    assert rows == [("docs-1", "docs", {"format": "docs", "blocks": []})]


def test_apply_design_to_snapshot_replaces_one_tab():
    snap = {
        "tabs": [
            {"id": "docs-1", "design": {"format": "docs", "v": 1}},
            {"id": "frame-1", "design": {"format": "frame", "v": 1}},
        ]
    }
    next_snap = apply_design_to_snapshot(
        snap, "docs-1", {"format": "docs", "v": 2}
    )
    assert next_snap["tabs"][0]["design"]["v"] == 2
    assert next_snap["tabs"][1]["design"]["v"] == 1


def test_iter_design_tabs_includes_sheets():
    rows = iter_design_tabs(
        {
            "tabs": [
                {"id": "map-1", "type": "map"},
                {
                    "id": "sheet-1",
                    "type": "clean-ai",
                    "cleanAi": {"title": "Untitled Sheets", "sheets": []},
                },
            ]
        }
    )
    assert rows == [
        (
            "sheet-1",
            "sheets",
            {
                "format": "sheets",
                "cleanAi": {"title": "Untitled Sheets", "sheets": []},
            },
        )
    ]


def test_apply_revision_restores_sheets_session():
    snap = {
        "tabs": [
            {
                "id": "sheet-1",
                "type": "clean-ai",
                "cleanAi": {"title": "Now", "v": 1},
            }
        ]
    }
    next_snap = apply_revision_to_snapshot(
        snap,
        "sheet-1",
        {"format": "sheets", "cleanAi": {"title": "Then", "v": 2}},
    )
    assert next_snap["tabs"][0]["cleanAi"]["v"] == 2
    assert "design" not in next_snap["tabs"][0]


def test_history_payload_ignores_map_data():
    a = {
        "format": "frame",
        "view": {"zoom": 0.8},
        "blocks": [
            {
                "id": "m1",
                "type": "map-embed",
                "mapBlockId": "map-a",
                "camera": {"center": [0, 0], "zoom": 8},
                "embedSnapshot": {"asset": {"layers": ["huge"]}},
            }
        ],
    }
    b = {
        "format": "frame",
        "view": {"zoom": 1.2},
        "blocks": [
            {
                "id": "m1",
                "type": "map-embed",
                "mapBlockId": "map-a",
                "camera": {"center": [0, 0], "zoom": 8},
                "embedSnapshot": {"asset": {"layers": ["different"]}},
            }
        ],
    }
    assert document_hash(history_payload(a)) == document_hash(history_payload(b))
    assert "embedSnapshot" not in history_payload(a)["blocks"][0]


def test_history_payload_keeps_text_and_map_placement():
    a = {
        "format": "docs",
        "blocks": [
            {"id": "t1", "type": "text", "content": "Hello", "color": "#111"},
        ],
    }
    b = {
        "format": "docs",
        "blocks": [
            {"id": "t1", "type": "text", "content": "Hello", "color": "#222"},
        ],
    }
    assert document_hash(history_payload(a)) != document_hash(history_payload(b))


def test_history_payload_storymap_drops_published_board():
    raw = {
        "format": "storymap",
        "storymap": {
            "title": "Tour",
            "blocks": [
                {
                    "id": "b1",
                    "kind": "map",
                    "title": "Map",
                    "body": "",
                    "embedRef": {
                        "kind": "map",
                        "blockId": "map-a",
                        "snapshot": {"geojson": {"type": "FeatureCollection"}},
                    },
                }
            ],
            "publishedBoard": {"geojsonByLayer": {"x": {}}},
        },
    }
    slim = history_payload(raw)
    assert "publishedBoard" not in slim["storymap"]
    assert "snapshot" not in slim["storymap"]["blocks"][0]["embedRef"]
    assert slim["storymap"]["blocks"][0]["embedRef"]["blockId"] == "map-a"


def test_history_payload_sheets_keeps_structure_and_cells():
    raw = {
        "format": "sheets",
        "cleanAi": {
            "title": "Untitled Sheets",
            "findRunId": "run-1",
            "findRunStatus": "running",
            "manualValues": {"r1": {"c1": "A"}},
            "sheets": [
                {
                    "id": "s1",
                    "name": "Sheet_1",
                    "findRunStatus": "running",
                    "manualValues": {"r1": {"c1": "A"}},
                }
            ],
        },
    }
    slim = history_payload(raw)
    assert slim["cleanAi"]["sheets"][0]["name"] == "Sheet_1"
    assert slim["cleanAi"]["manualValues"]["r1"]["c1"] == "A"
    assert "findRunId" not in slim["cleanAi"]
    assert "findRunStatus" not in slim["cleanAi"]
