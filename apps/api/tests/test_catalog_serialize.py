"""Catalog list serialization — size fallbacks, no row deletion."""

from types import SimpleNamespace
from uuid import uuid4

from app.catalog_serialize import (
    _ingest_progress,
    _ingest_status,
    _last_ingest_error,
    _storage_bytes,
    catalog_hides_failed_empty,
    catalog_source_is_ready,
)
from app.services.ingest_progress_live import (
    INGEST_TIMED_OUT_CODE,
    INGEST_TIMED_OUT_PHASE,
    clear_live_ingest_progress,
    mark_live_ingest_timed_out,
    set_live_ingest_progress,
    touch_live_ingest_progress,
)


def test_storage_bytes_prefers_document_storage():
    item = SimpleNamespace(artifact_path=None)
    doc = {
        "storageBytes": 10,
        "artifactBytes": 99,
        "ingestPrep": {"pendingUploadBytes": 2048},
    }
    assert _storage_bytes(item, doc) == 10


def test_storage_bytes_falls_back_to_pending_upload():
    item = SimpleNamespace(artifact_path=None)
    doc = {"ingestPrep": {"pendingUploadBytes": 2048}}
    assert _storage_bytes(item, doc) == 2048


def test_storage_bytes_falls_back_to_artifact_bytes():
    item = SimpleNamespace(artifact_path=None)
    doc = {"artifactBytes": 4096}
    assert _storage_bytes(item, doc) == 4096


def test_live_ingest_percent_does_not_tick_backwards():
    source_id = uuid4()
    clear_live_ingest_progress(source_id)
    set_live_ingest_progress(
        source_id,
        {"phase": "converting", "message": "Copying", "percent": 66},
    )
    set_live_ingest_progress(
        source_id,
        {"phase": "converting", "message": "Opening", "percent": 40},
    )
    out = _ingest_progress({}, source_id)
    assert out is not None
    assert out["percent"] == 66
    clear_live_ingest_progress(source_id)


def test_live_ingest_progress_overlays_stale_document():
    source_id = uuid4()
    clear_live_ingest_progress(source_id)
    doc = {
        "ingestProgress": {
            "phase": "loading",
            "message": "Writing 200 of 671 features to PostGIS",
            "percent": 68,
            "fetched": 200,
            "total": 671,
            "updatedAt": "2020-01-01T00:00:00+00:00",
        }
    }
    set_live_ingest_progress(
        source_id,
        {
            "phase": "loading",
            "message": "Writing 201–201 of 671 features to PostGIS…",
            "percent": 68,
            "fetched": 200,
            "total": 671,
            "updatedAt": "2020-01-01T00:00:00+00:00",
        },
    )
    touched = touch_live_ingest_progress(source_id)
    assert touched is not None
    assert touched["updatedAt"] != "2020-01-01T00:00:00+00:00"
    out = _ingest_progress(doc, source_id)
    assert out is not None
    assert out["updatedAt"] == touched["updatedAt"]
    assert out["percent"] == 68
    clear_live_ingest_progress(source_id)
    fallback = _ingest_progress(doc, source_id)
    assert fallback is not None
    assert fallback["updatedAt"] == "2020-01-01T00:00:00+00:00"


def test_ingest_progress_overlays_cancelling_phase():
    source_id = uuid4()
    clear_live_ingest_progress(source_id)
    set_live_ingest_progress(
        source_id,
        {
            "phase": "cancelling",
            "message": "Stopping ingest and clearing this layer…",
            "percent": 40,
        },
    )
    out = _ingest_progress({}, source_id)
    assert out is not None
    assert out["phase"] == "cancelling"
    clear_live_ingest_progress(source_id)


def test_ingest_status_overlays_queued_prep():
    item = SimpleNamespace(id=None, ingest_status="empty")
    assert (
        _ingest_status(item, {"ingestPrep": {"queueStatus": "queued"}}) == "queued"
    )
    assert (
        _ingest_status(item, {"ingestPrep": {"queueStatus": "running"}})
        == "ingesting"
    )
    assert _ingest_status(SimpleNamespace(id=None, ingest_status="error"), {
        "ingestPrep": {"queueStatus": "queued"}
    }) == "error"
    assert _ingest_status(item, {}) == "empty"


def test_failed_empty_ingest_is_hidden_from_catalog():
    source_id = uuid4()
    clear_live_ingest_progress(source_id)
    dead = SimpleNamespace(
        id=source_id,
        ingest_status="error",
        feature_count=0,
        document={},
    )
    ready = SimpleNamespace(
        id=uuid4(),
        ingest_status="error",
        feature_count=12,
        document={},
    )
    queued = SimpleNamespace(
        id=uuid4(),
        ingest_status="queued",
        feature_count=0,
        document={},
    )
    assert catalog_hides_failed_empty(dead) is True
    assert catalog_hides_failed_empty(ready) is False
    assert catalog_hides_failed_empty(queued) is False
    mark_live_ingest_timed_out(source_id)
    hung = SimpleNamespace(
        id=source_id,
        ingest_status="ingesting",
        feature_count=0,
        document={},
    )
    assert catalog_hides_failed_empty(hung) is True
    raster = SimpleNamespace(
        id=uuid4(),
        ingest_status="error",
        feature_count=0,
        document={"coverageKind": "raster"},
    )
    assert catalog_hides_failed_empty(raster) is True
    clear_live_ingest_progress(source_id)


def test_catalog_source_is_ready_raster_without_features():
    ready = SimpleNamespace(
        ingest_status="ingested",
        feature_count=0,
        document={
            "coverageKind": "raster",
            "raster": {"artifactKey": "catalog-rasters/x/coverage.tif"},
        },
    )
    missing_key = SimpleNamespace(
        ingest_status="ingested",
        feature_count=0,
        document={"coverageKind": "raster"},
    )
    vector_empty = SimpleNamespace(
        ingest_status="ingested",
        feature_count=0,
        document={},
    )
    vector_ok = SimpleNamespace(
        ingest_status="ingested",
        feature_count=12,
        document={},
    )
    assert catalog_source_is_ready(ready) is True
    assert catalog_source_is_ready(missing_key) is False
    assert catalog_source_is_ready(vector_empty) is False
    assert catalog_source_is_ready(vector_ok) is True


def test_ingest_status_overlays_live_timed_out():
    source_id = uuid4()
    clear_live_ingest_progress(source_id)
    mark_live_ingest_timed_out(source_id)
    item = SimpleNamespace(id=source_id, ingest_status="ingesting")
    assert _ingest_status(item, {}) == "error"
    err = _last_ingest_error({}, source_id)
    assert err is not None
    assert err["code"] == INGEST_TIMED_OUT_CODE
    live = _ingest_progress({}, source_id)
    assert live is not None
    assert live["phase"] == INGEST_TIMED_OUT_PHASE
    clear_live_ingest_progress(source_id)
