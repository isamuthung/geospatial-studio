"""Deleting a run removes the row, the job folder, storage, and the hosted page."""

import asyncio
from types import SimpleNamespace
from uuid import uuid4

from app.plugins.form import form_issues
from app.plugins.run_delete import (
    RemovalBlocked,
    hosted_status,
    reference_not_on_project,
    remove_plugin_run,
    run_in_project,
)
from app.plugins.site_bundle import site_object_key
from app.services.artifact_storage import LocalArtifactStorage
from tests.test_plugin_manifest import _manifest
from app.plugins.manifest import parse_manifest


def test_a_layer_off_the_project_is_refused():
    project = uuid4()
    other = uuid4()
    assert reference_not_on_project("catalog_source", project, project) is True
    assert reference_not_on_project("project_layer", other, project) is True
    assert reference_not_on_project("project_layer", project, project) is False
    manifest = parse_manifest(_manifest())
    config = {
        "slots": {
            "parcels": [
                {
                    "sourceKind": "project_layer",
                    "sourceId": "gone",
                    "fieldMap": {},
                    "valueMap": {},
                }
            ]
        },
        "parameters": {},
    }
    issues = form_issues(manifest, config, missing_sources={"project_layer:gone"})
    assert issues == ["Parcels uses a layer that is no longer available."]


def test_runs_are_listed_only_for_their_project():
    project_a = uuid4()
    project_b = uuid4()
    plugin = uuid4()
    other_plugin = uuid4()
    row_a = SimpleNamespace(id="run_a", project_id=project_a, plugin_id=plugin)
    row_b = SimpleNamespace(id="run_b", project_id=project_b, plugin_id=plugin)
    row_other = SimpleNamespace(id="run_c", project_id=project_a, plugin_id=other_plugin)
    visible = [
        row.id
        for row in (row_a, row_b, row_other)
        if run_in_project(row, project_id=project_a, plugin_id=plugin)
    ]
    assert visible == ["run_a"]
    assert run_in_project(row_a, project_id=project_b, plugin_id=plugin) is False
    assert run_in_project(None, project_id=project_a, plugin_id=plugin) is False


def test_delete_removes_the_row_folder_storage_and_hosted_url(tmp_path):
    asyncio.run(_delete_removes_the_row_folder_storage_and_hosted_url(tmp_path))


async def _delete_removes_the_row_folder_storage_and_hosted_url(tmp_path):
    run_id = "run_delete_test"
    project_id = uuid4()
    layer_id = str(uuid4())
    jobs = tmp_path / "jobs"
    run_dir = jobs / run_id
    run_dir.mkdir(parents=True)
    (run_dir / "request.json").write_text("{}", encoding="utf-8")
    storage = LocalArtifactStorage(str(tmp_path / "storage"))
    await storage.put(f"plugin-runs/{run_id}/site.zip", b"zip", "application/zip")
    await storage.put(site_object_key(run_id, "index.html"), b"<html></html>", "text/html")
    await storage.put(site_object_key(run_id, "app.js"), b"var x = 1;", "text/javascript")
    row = SimpleNamespace(
        id=run_id,
        project_id=project_id,
        plugin_id=uuid4(),
        state="succeeded",
        output_layer_ids=[layer_id],
        bundle_artifact_ids=[f"plugin-runs/{run_id}/site.zip"],
        result_site_json={"ready": True, "zipKey": f"plugin-runs/{run_id}/site.zip", "share": {"token": "share"}},
    )
    db = _MemoryDb({run_id: row})
    layers = {layer_id: "Parcel Profile"}

    async def delete_layers(_db, _project_id, ids):
        for item in ids:
            layers.pop(item, None)

    assert await hosted_status(db, storage, run_id) == 200
    await remove_plugin_run(
        db,
        row,
        storage=storage,
        jobs_root=jobs,
        delete_result_layers=True,
        acknowledge_published_maps=False,
        published_map_titles=[],
        delete_layers=delete_layers,
        cancel=_unused_cancel,
    )
    assert run_id not in db.rows
    assert layers == {}
    assert not run_dir.exists()
    for key in (
        f"plugin-runs/{run_id}/site.zip",
        site_object_key(run_id, "index.html"),
        site_object_key(run_id, "app.js"),
    ):
        try:
            await storage.get(key)
        except FileNotFoundError:
            continue
        raise AssertionError(f"{key} is still stored")
    assert await hosted_status(db, storage, run_id) == 404


def test_published_maps_are_named_before_their_layers_are_deleted():
    asyncio.run(_published_maps_are_named_before_their_layers_are_deleted())


async def _published_maps_are_named_before_their_layers_are_deleted():
    row = SimpleNamespace(
        id="run_maps",
        project_id=uuid4(),
        state="running",
        output_layer_ids=["layer-1"],
        bundle_artifact_ids=[],
        result_site_json=None,
    )
    db = _MemoryDb({row.id: row})
    cancelled = []

    async def cancel(_db, current):
        cancelled.append(current.id)
        current.state = "cancelled"

    try:
        await remove_plugin_run(
            db,
            row,
            storage=LocalArtifactStorage("unused"),
            jobs_root=None,
            delete_result_layers=True,
            acknowledge_published_maps=False,
            published_map_titles=["Foothill Map"],
            delete_layers=_unused_cancel,
            cancel=cancel,
        )
    except RemovalBlocked as exc:
        assert exc.titles == ["Foothill Map"]
    else:
        raise AssertionError("published maps were not named")
    assert cancelled == []
    assert row.id in db.rows


class _MemoryDb:
    def __init__(self, rows):
        self.rows = dict(rows)

    async def get(self, _model, key):
        return self.rows.get(key)

    async def delete(self, row):
        self.rows.pop(row.id, None)

    async def commit(self):
        return None


async def _unused_cancel(*_args, **_kwargs):
    raise AssertionError("not used")
