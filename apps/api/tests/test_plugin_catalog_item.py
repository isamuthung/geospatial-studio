"""Catalog rows expose the plug-in id and whether the viewer may remove them."""

from datetime import UTC, datetime
from types import SimpleNamespace
from uuid import uuid4

from app.routers.plugins import catalog_item, viewer_may_remove


def _plugin(**overrides):
    fields = {
        "id": uuid4(),
        "slug": "example",
        "name": "Example",
        "description": "",
        "default_base_url": "http://localhost:8101",
        "added_by": None,
        "archived_at": None,
    }
    fields.update(overrides)
    return SimpleNamespace(**fields)


def test_catalog_item_marks_url_added_plugin_removable_for_adder():
    adder = uuid4()
    other = uuid4()
    plugin = _plugin(slug="example-profile", added_by=adder)
    item = catalog_item(plugin, None, viewer_id=adder, past_runs=2, past_projects=1)
    assert item["slug"] == "example-profile"
    assert item["removable"] is True
    assert item["archived"] is False
    assert item["pastRunCount"] == 2
    assert item["pastProjectCount"] == 1
    assert item["manifestFetchedAt"] is None
    assert catalog_item(plugin, None, viewer_id=other)["removable"] is False
    assert catalog_item(plugin, None, viewer_id=None)["removable"] is False
    assert catalog_item(plugin, None, viewer_id=other, viewer_is_admin=True)["removable"] is True


def test_seeded_plugin_is_removable_only_for_an_admin():
    plugin = _plugin(added_by=None)
    viewer = uuid4()
    assert catalog_item(plugin, None, viewer_id=viewer)["removable"] is False
    assert viewer_may_remove(plugin, viewer_id=viewer, viewer_is_admin=True) is True


def test_archived_plugin_is_flagged_and_not_removable():
    adder = uuid4()
    plugin = _plugin(added_by=adder, archived_at=datetime.now(UTC))
    item = catalog_item(plugin, None, viewer_id=adder, viewer_is_admin=True)
    assert item["archived"] is True
    assert item["removable"] is False
