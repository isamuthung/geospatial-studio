"""Unit tests for account preference merge (color palettes SSOT)."""

from app.schemas import (
    ColorPalettesStore,
    PointIconsStore,
    PolygonFillsStore,
    UserPreferences,
)
from app.services.user_preferences import merge_user_preferences


def test_merge_replaces_color_palettes_keeps_other_keys():
    existing = {
        "colorPalettes": {"palettes": [{"id": "old"}], "preferredIds": {}},
        "home": {"compactLists": True},
    }
    patch = UserPreferences(
        colorPalettes=ColorPalettesStore(
            palettes=[
                {
                    "id": "custom-1",
                    "name": "Ocean",
                    "kind": "categorical",
                    "colors": ["#001", "#002"],
                    "custom": True,
                }
            ],
            preferredIds={"categorical": "custom-1"},
        )
    )
    out = merge_user_preferences(existing, patch)
    assert out["home"] == {"compactLists": True}
    assert out["colorPalettes"]["palettes"][0]["id"] == "custom-1"
    assert out["colorPalettes"]["preferredIds"]["categorical"] == "custom-1"


def test_merge_keeps_starred_ids():
    patch = UserPreferences(
        colorPalettes=ColorPalettesStore(
            palettes=[],
            preferredIds={},
            starredIds=["ramp-viridis", "ramp-spectral"],
        )
    )
    out = merge_user_preferences(None, patch)
    assert out["colorPalettes"]["starredIds"] == ["ramp-viridis", "ramp-spectral"]


def test_merge_keeps_point_icon_stars():
    patch = UserPreferences(
        pointIcons=PointIconsStore(starredIds=["pt-hospital", "pt-airport"])
    )
    out = merge_user_preferences(
        {"colorPalettes": {"palettes": [], "preferredIds": {}}},
        patch,
    )
    assert out["pointIcons"]["starredIds"] == ["pt-hospital", "pt-airport"]
    assert out["colorPalettes"]["palettes"] == []


def test_merge_polygon_fill_colors():
    patch = UserPreferences(
        polygonFills=PolygonFillsStore(
            starredIds=["poly-park"],
            colors={"poly-park": "#16a34a"},
        )
    )
    out = merge_user_preferences(None, patch)
    assert out["polygonFills"]["starredIds"] == ["poly-park"]
    assert out["polygonFills"]["colors"]["poly-park"] == "#16a34a"


def test_merge_keeps_custom_point_icons():
    patch = UserPreferences(
        pointIcons=PointIconsStore(
            starredIds=["pt-custom-1"],
            icons=[
                {
                    "id": "pt-custom-1",
                    "name": "Badge",
                    "dataUrl": "data:image/png;base64,aaa",
                    "custom": True,
                }
            ],
        )
    )
    out = merge_user_preferences(None, patch)
    assert out["pointIcons"]["icons"][0]["id"] == "pt-custom-1"


def test_merge_keeps_custom_polygon_fills():
    patch = UserPreferences(
        polygonFills=PolygonFillsStore(
            fills=[{"id": "poly-custom-1", "name": "Mine", "fill": "#4f46e5"}]
        )
    )
    out = merge_user_preferences(None, patch)
    assert out["polygonFills"]["fills"][0]["id"] == "poly-custom-1"


def test_merge_empty_existing():
    patch = UserPreferences(
        colorPalettes=ColorPalettesStore(palettes=[], preferredIds={})
    )
    out = merge_user_preferences(None, patch)
    assert out["colorPalettes"]["palettes"] == []


def test_merge_workspace_views_per_project():
    existing = {
        "workspaceViews": {
            "proj-a": {"activeTabId": "tab-map"},
            "proj-b": {"activeTabId": "tab-docs"},
        }
    }
    patch = UserPreferences.model_validate(
        {"workspaceViews": {"proj-a": {"activeTabId": "tab-sheets"}}}
    )
    out = merge_user_preferences(existing, patch)
    assert out["workspaceViews"]["proj-a"]["activeTabId"] == "tab-sheets"
    assert out["workspaceViews"]["proj-b"]["activeTabId"] == "tab-docs"


def test_merge_workspace_views_keeps_palettes():
    existing = {
        "colorPalettes": {"palettes": [], "preferredIds": {}},
        "workspaceViews": {"proj-a": {"activeTabId": "old"}},
    }
    patch = UserPreferences.model_validate(
        {"workspaceViews": {"proj-a": {"activeTabId": "new"}}}
    )
    out = merge_user_preferences(existing, patch)
    assert out["colorPalettes"]["palettes"] == []
    assert out["workspaceViews"]["proj-a"]["activeTabId"] == "new"
