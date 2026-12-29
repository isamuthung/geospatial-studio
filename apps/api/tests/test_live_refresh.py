"""Live catalog refresh eligibility."""

from datetime import datetime, timedelta, timezone

from app.services.live_refresh import is_live_document, refresh_due


def test_live_30_minutes_is_due_when_never_refreshed():
    doc = {
        "liveData": {
            "enabled": True,
            "refreshIntervalMinutes": 30,
        }
    }
    assert is_live_document(doc)
    assert refresh_due(doc)


def test_live_30_minutes_not_due_after_recent_refresh():
    doc = {
        "liveData": {
            "enabled": True,
            "refreshIntervalMinutes": 30,
            "lastRefreshedAt": datetime.now(timezone.utc).isoformat(),
        }
    }
    assert is_live_document(doc)
    assert not refresh_due(doc)


def test_live_30_minutes_due_when_interval_elapsed():
    past = datetime.now(timezone.utc) - timedelta(minutes=31)
    doc = {
        "liveData": {
            "enabled": True,
            "refreshIntervalMinutes": 30,
            "lastRefreshedAt": past.isoformat(),
        }
    }
    assert refresh_due(doc)