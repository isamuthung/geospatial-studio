import asyncio
from pathlib import Path
from uuid import uuid4

import pytest

from app.models import ExportPublication, User
from app.services.artifact_storage import LocalArtifactStorage
from app.services.export_index import extract_export_assets
from app.services.export_publications import (
    can_view_publication,
    clean_slug,
    content_hash,
    share_from_document,
)


def test_asset_extraction_rules_and_stable_layout_hash():
    snapshot = {
        "tabs": [
            {
                "id": "map-tab",
                "type": "map",
                "title": "Analysis",
                "mapBlocks": [
                    {"id": "empty", "title": "Empty", "stack": []},
                    {
                        "id": "map-a",
                        "title": "Opportunity",
                        "x": 100,
                        "stack": [{"projectLayerId": "layer-1", "visible": True}],
                    },
                ],
                "otherBlocks": [
                    {"id": "chart-a", "type": "chart", "title": "Trend"},
                    {"id": "table-a", "type": "table", "title": "Values"},
                    {"id": "note-a", "type": "note", "title": "Figure"},
                ],
            },
            {
                "id": "design-a",
                "type": "design",
                "title": "Board",
                "design": {"format": "frame", "blocks": [{"id": "text"}]},
            },
            {
                "id": "story-a",
                "type": "design",
                "title": "Narrative",
                "design": {"format": "storymap", "blocks": []},
            },
            {
                "id": "tab-sheets-1",
                "type": "clean-ai",
                "title": "Untitled Sheets",
                "cleanAi": {
                    "visualAssets": [
                        {
                            "id": "va-1",
                            "title": "Count by county",
                            "kind": "chart",
                            "field": "county",
                        }
                    ]
                },
            },
        ]
    }
    assets = extract_export_assets(snapshot)
    assert {asset.asset_type for asset in assets} == {
        "map",
        "chart",
        "table",
        "figure",
        "frame",
        "visual_asset",
    }
    assert all(asset.source_block_id != "empty" for asset in assets)
    map_hash = next(asset.content_hash for asset in assets if asset.asset_type == "map")
    snapshot["tabs"][0]["mapBlocks"][1]["x"] = 900
    moved_hash = next(
        asset.content_hash
        for asset in extract_export_assets(snapshot)
        if asset.asset_type == "map"
    )
    assert moved_hash == map_hash


def test_asset_extraction_skips_off_board_and_non_map_tabs():
    snapshot = {
        "boardRemovedIds": ["map-gone"],
        "tabs": [
            {
                "id": "map-tab",
                "type": "map",
                "title": "Analysis",
                "mapBlocks": [
                    {
                        "id": "map-live",
                        "title": "Live",
                        "stack": [{"projectLayerId": "layer-1", "visible": True}],
                    },
                    {
                        "id": "map-gone",
                        "title": "Removed",
                        "stack": [{"projectLayerId": "layer-2", "visible": True}],
                    },
                ],
            },
            {
                "id": "design-a",
                "type": "design",
                "title": "Board",
                "mapBlocks": [
                    {
                        "id": "orphan-map",
                        "title": "Orphan",
                        "stack": [{"projectLayerId": "layer-3", "visible": True}],
                    }
                ],
                "design": {"format": "frame", "blocks": []},
            },
        ],
    }
    assets = extract_export_assets(snapshot)
    map_ids = {
        asset.source_block_id for asset in assets if asset.asset_type == "map"
    }
    assert map_ids == {"map-live"}


def test_publication_helpers_and_acl():
    owner_id = uuid4()
    publication = ExportPublication(
        id=uuid4(),
        owner_id=owner_id,
        kind="hosted_layer",
        slug="service",
        title="Service",
        status="published",
        visibility="unlisted",
        capability_key="secret",
        metadata_json={},
    )
    owner = User(id=owner_id, email="owner@example.com")
    assert can_view_publication(publication, owner)
    assert not can_view_publication(publication, None)
    assert can_view_publication(publication, None, capability_key="secret")
    publication.status = "offline"
    assert not can_view_publication(publication, None, capability_key="secret")
    assert can_view_publication(publication, owner)

    assert share_from_document(
        {"share": {"visibility": "public", "showInSearch": True}}
    ) == ("public", False, True)
    assert clean_slug(" unsafe map! ", "map") == "unsafe-map"
    assert content_hash({"b": 2, "a": 1}) == content_hash({"a": 1, "b": 2})


def test_local_artifact_storage_roundtrip(tmp_path: Path):
    async def run() -> None:
        storage = LocalArtifactStorage(str(tmp_path))
        await storage.put("user/export/file.txt", b"hello", "text/plain")
        assert await storage.get("user/export/file.txt") == b"hello"
        assert storage.local_path("user/export/file.txt") is not None
        await storage.delete("user/export/file.txt")
        assert storage.local_path("user/export/file.txt") is None
        with pytest.raises(FileNotFoundError):
            await storage.get("user/export/file.txt")
        with pytest.raises(ValueError):
            await storage.put("../escape", b"x", "text/plain")

    asyncio.run(run())
