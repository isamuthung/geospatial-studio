"""Ingest prep helpers (queue document + field suggestion apply)."""

import pytest

import zipfile
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4

from app.catalog_ingest import (
    POSTGIS_COPY_BATCH_ROWS,
    _largest_shapefile_member,
    feature_geometry_wkb,
    iter_wkb_batches,
    postgis_insert_batch_size,
)
from app.services.catalog_ingest_prep import (
    INGEST_STOPPING_MESSAGE,
    _ingest_progress_is_stale,
    _is_queue_wait_row,
    apply_field_suggestions_to_doc,
    apply_metadata_suggestions_to_doc,
    get_ingest_prep,
    pipeline_can_resume,
    run_fields_ai_only,
    run_metadata_ai_only,
)


def test_apply_metadata_suggestions():
    doc = {"layerId": "LAY-1", "displayTitle": "Old", "apiServiceUrl": ""}
    next_doc = apply_metadata_suggestions_to_doc(
        doc,
        [
            {
                "field": "displayTitle",
                "value": "CalEnviroScreen 5.0",
                "confidence": 0.9,
                "evidence": [],
            },
            {
                "field": "groups",
                "value": ["environment", "california"],
                "confidence": 0.8,
                "evidence": [],
            },
        ],
    )
    assert next_doc["displayTitle"] == "CalEnviroScreen 5.0"
    assert next_doc["groups"] == ["environment", "california"]
    assert next_doc.get("dateDownloaded")


def test_apply_field_suggestions_fields_dot_path():
    doc = {
        "fields": [{"name": "CIscore", "alias": "", "type": "number", "description": ""}],
        "discoveredFields": ["CIscore", "tract"],
    }
    next_doc = apply_field_suggestions_to_doc(
        doc,
        [
            {
                "field": "fields.CIscore",
                "value": {"alias": "CES Score", "description": "Composite score"},
            }
        ],
    )
    by_name = {f["name"]: f for f in next_doc["fields"]}
    assert by_name["CIscore"]["alias"] == "CES Score"
    assert "tract" in by_name


def test_get_ingest_prep_empty():
    assert get_ingest_prep(None) == {}
    assert get_ingest_prep({}) == {}
    assert get_ingest_prep({"ingestPrep": {"queueStatus": "queued"}})[
        "queueStatus"
    ] == "queued"


def test_stage_ai_helpers_exported():
    assert callable(run_metadata_ai_only)
    assert callable(run_fields_ai_only)


def test_pipeline_can_resume_with_api_url():
    source = SimpleNamespace(
        api_service_url="https://example.com/FeatureServer/0",
        document={},
    )
    assert pipeline_can_resume(source) is True


def test_pipeline_can_resume_missing_staged_file():
    source = SimpleNamespace(
        api_service_url="",
        document={
            "ingestPrep": {
                "pendingUploadPath": "catalog_pending/abc/missing.zip",
            }
        },
    )
    assert pipeline_can_resume(source) is False


def test_postgis_insert_batch_size_pages_large_layers():
    assert postgis_insert_batch_size(1) == 1
    assert postgis_insert_batch_size(671) == 671
    assert postgis_insert_batch_size(5_000) == POSTGIS_COPY_BATCH_ROWS
    assert postgis_insert_batch_size(50_000) == POSTGIS_COPY_BATCH_ROWS
    assert postgis_insert_batch_size(1_000_000) == POSTGIS_COPY_BATCH_ROWS


def test_largest_shapefile_member_picks_the_biggest_shp(tmp_path: Path):
    archive = tmp_path / "roads.zip"
    with zipfile.ZipFile(archive, "w") as zf:
        zf.writestr("small/a.shp", b"x")
        zf.writestr("county/tl_roads.shp", b"yyyy")
        zf.writestr("__MACOSX/._tl_roads.shp", b"zzzzzzzz")
    assert _largest_shapefile_member(archive) == "county/tl_roads.shp"
    assert _largest_shapefile_member(tmp_path / "missing.zip") is None


def test_wkb_batches_split_on_row_count_and_payload():
    rows = [(b"x" * 10, {"n": i}) for i in range(5)]
    batches = iter_wkb_batches(rows, max_rows=2, max_payload=10_000)
    assert [len(batch) for batch in batches] == [2, 2, 1]
    fat = [(b"a" * 100, {}), (b"b" * 100, {}), (b"c" * 40, {})]
    split = iter_wkb_batches(fat, max_rows=100, max_payload=120)
    assert [len(batch) for batch in split] == [1, 1, 1]
    assert iter_wkb_batches([], max_rows=10, max_payload=100) == []


def test_feature_geometry_wkb_is_compact_binary():
    wkb = feature_geometry_wkb(
        {"type": "Point", "coordinates": [-122.4, 37.8]}
    )
    assert isinstance(wkb, bytes)
    assert wkb[:1] in {b"\x00", b"\x01"}
    assert len(wkb) < 64


def test_live_progress_stale_when_heartbeat_old():
    from datetime import datetime, timedelta, timezone

    from app.services.ingest_progress_live import is_live_progress_stale

    now = datetime(2026, 1, 1, tzinfo=timezone.utc)
    progress = {"updatedAt": (now - timedelta(seconds=601)).isoformat()}
    assert is_live_progress_stale(progress, now=now) is True


def test_live_progress_fresh_within_stall_window():
    from datetime import datetime, timedelta, timezone

    from app.services.ingest_progress_live import is_live_progress_stale

    now = datetime(2026, 1, 1, tzinfo=timezone.utc)
    progress = {"updatedAt": (now - timedelta(seconds=30)).isoformat()}
    assert is_live_progress_stale(progress, now=now) is False


def test_live_progress_missing_is_stale():
    from app.services.ingest_progress_live import is_live_progress_stale

    assert is_live_progress_stale(None) is True
    assert is_live_progress_stale({}) is True


def test_queue_wait_row_includes_prep_queued():
    queued = SimpleNamespace(
        ingest_status="empty",
        document={"ingestPrep": {"queueStatus": "queued"}},
    )
    idle = SimpleNamespace(ingest_status="empty", document={})
    ingesting = SimpleNamespace(ingest_status="ingesting", document={})
    assert _is_queue_wait_row(queued) is True
    assert _is_queue_wait_row(ingesting) is True
    assert _is_queue_wait_row(idle) is False
    assert "Stopping Ingest" in INGEST_STOPPING_MESSAGE


def test_ingest_progress_stale_without_live_overlay():
    from datetime import datetime, timedelta, timezone

    old = (datetime.now(timezone.utc) - timedelta(seconds=601)).isoformat()
    item = SimpleNamespace(
        id=uuid4(),
        document={"ingestProgress": {"updatedAt": old, "percent": 69}},
        updated_at=datetime.now(timezone.utc),
    )
    assert _ingest_progress_is_stale(item) is True


def test_ingest_progress_fresh_without_live_overlay():
    from datetime import datetime, timezone

    now = datetime.now(timezone.utc).isoformat()
    item = SimpleNamespace(
        id=uuid4(),
        document={"ingestProgress": {"updatedAt": now, "percent": 10}},
        updated_at=datetime.now(timezone.utc),
    )
    assert _ingest_progress_is_stale(item) is False


def test_ingest_without_progress_is_not_stale_from_old_row():
    from datetime import datetime, timedelta, timezone

    item = SimpleNamespace(
        id=uuid4(),
        document={},
        updated_at=datetime.now(timezone.utc) - timedelta(hours=3),
    )
    assert _ingest_progress_is_stale(item) is False


def test_heartbeat_clock_does_not_hide_stale_work():
    from datetime import datetime, timedelta, timezone

    from app.services.ingest_progress_live import (
        clear_live_ingest_progress,
        is_live_progress_stale,
        set_live_ingest_progress,
        touch_live_ingest_progress,
    )

    source_id = uuid4()
    clear_live_ingest_progress(source_id)
    live = set_live_ingest_progress(
        source_id,
        {"phase": "loading", "percent": 84, "fetched": 37825, "total": 56739},
    )
    old = (datetime.now(timezone.utc) - timedelta(seconds=601)).isoformat()
    live["workAt"] = old
    from app.services.ingest_progress_live import _LIVE

    _LIVE[str(source_id)] = live
    touched = touch_live_ingest_progress(source_id)
    assert touched is not None
    assert touched["updatedAt"] != old
    assert touched["workAt"] == old
    assert is_live_progress_stale(touched) is True
    item = SimpleNamespace(
        id=source_id,
        document={"ingestProgress": {"updatedAt": touched["updatedAt"], "percent": 84}},
        updated_at=datetime.now(timezone.utc),
    )
    assert _ingest_progress_is_stale(item) is True
    clear_live_ingest_progress(source_id)


def test_metadata_save_keeps_staged_upload():
    from app.catalog_document import preserve_staged_upload

    stored = {
        "ingestPrep": {
            "pendingUploadPath": "catalog_pending/abc/grid.zip",
            "pendingUploadName": "grid.zip",
            "pendingUploadBytes": 12,
            "metadataNotes": "old",
        }
    }
    saved = {"ingestPrep": {"metadataNotes": "new", "fieldDictionary": ""}}
    out = preserve_staged_upload(stored, saved)
    assert out["ingestPrep"]["pendingUploadPath"] == "catalog_pending/abc/grid.zip"
    assert out["ingestPrep"]["pendingUploadName"] == "grid.zip"
    assert out["ingestPrep"]["metadataNotes"] == "new"


def test_staged_file_is_found_when_the_document_lost_the_path(tmp_path, monkeypatch):
    from app.services import catalog_ingest_prep as prep

    monkeypatch.setattr(prep, "PENDING_ROOT", tmp_path)
    source_id = uuid4()
    folder = tmp_path / str(source_id)
    folder.mkdir()
    (folder / "outline.shp").write_bytes(b"tiny")
    (folder / "LF2025.tif").write_bytes(b"grid-bytes")
    found = prep.staged_file_in_pending_dir(source_id)
    assert found is not None
    assert found.name == "LF2025.tif"


@pytest.mark.asyncio
async def test_cancel_marks_the_source_it_was_given(monkeypatch):
    """Cancel used a function it never imported, so the button always failed."""
    from types import SimpleNamespace
    from uuid import uuid4

    from app import catalog_ingest
    from app.services import catalog_ingest_prep as prep

    seen = []
    monkeypatch.setattr(catalog_ingest, "request_ingest_cancel", seen.append)
    source = SimpleNamespace(id=uuid4(), ingest_status="ingesting", document={})
    await prep.begin_ingest_cancel(None, source)
    assert seen == [source.id]
