"""In-process ingest progress overlay.

PostGIS INSERT into catalog_source_features takes a row lock on the parent
catalog_sources row (FK). A progress UPDATE of that same row waits until the
batch commits, so the UI clock looks frozen even though the job is working.

List/inspect responses overlay this in-memory payload so polls stay live on the
worker that is running the pipeline.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any
from uuid import UUID

_LIVE: dict[str, dict[str, Any]] = {}
_WORK_FIELDS = ("phase", "percent", "fetched", "total", "message")


def _key(source_id: UUID | str) -> str:
    return str(source_id)


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _work_fingerprint(progress: dict[str, Any] | None) -> tuple[Any, ...]:
    if not progress:
        return ()
    return tuple(progress.get(field) for field in _WORK_FIELDS)


def set_live_ingest_progress(
    source_id: UUID | str, progress: dict[str, Any]
) -> dict[str, Any]:
    payload = dict(progress)
    now = _now()
    payload.setdefault("updatedAt", now)
    prev = _LIVE.get(_key(source_id))
    prev_pct = prev.get("percent") if prev else None
    new_pct = payload.get("percent")
    if isinstance(prev_pct, (int, float)) and isinstance(new_pct, (int, float)):
        payload["percent"] = max(int(prev_pct), int(new_pct))
    elif isinstance(prev_pct, (int, float)) and new_pct is None:
        payload["percent"] = int(prev_pct)
    if prev is None or _work_fingerprint(prev) != _work_fingerprint(payload):
        payload["workAt"] = now
    else:
        payload["workAt"] = prev.get("workAt") or payload.get("workAt") or now
    _LIVE[_key(source_id)] = payload
    return payload


def touch_live_ingest_progress(source_id: UUID | str) -> dict[str, Any] | None:
    """Refresh the UI clock only. Does not count as ingest work."""
    current = _LIVE.get(_key(source_id))
    if current is None:
        return None
    next_doc = dict(current)
    next_doc["updatedAt"] = _now()
    _LIVE[_key(source_id)] = next_doc
    return next_doc


def get_live_ingest_progress(source_id: UUID | str | None) -> dict[str, Any] | None:
    if source_id is None:
        return None
    current = _LIVE.get(_key(source_id))
    return dict(current) if current else None


def clear_live_ingest_progress(source_id: UUID | str) -> None:
    _LIVE.pop(_key(source_id), None)


INGEST_STALL_SECONDS = 600
INGEST_TIMED_OUT_PHASE = "timed_out"
INGEST_TIMED_OUT_CODE = "INGEST_TIMED_OUT"
INGEST_TIMED_OUT_MESSAGE = (
    "Ingest Timed Out. No Progress For 10 Minutes. "
    "Local Jobs Pause If The Computer Sleeps — Keep It Awake, Then Ingest Again."
)


def mark_live_ingest_timed_out(source_id: UUID | str) -> dict[str, Any]:
    """UI overlay only — do not UPDATE catalog_sources while PostGIS holds the row."""
    current = get_live_ingest_progress(source_id) or {}
    return set_live_ingest_progress(
        source_id,
        {
            **current,
            "phase": INGEST_TIMED_OUT_PHASE,
            "message": INGEST_TIMED_OUT_MESSAGE,
        },
    )


def probe_ingest_progress(
    source_id: UUID | str | None, *, alive: bool
) -> dict[str, Any]:
    """Ask the in-process worker for real work, not the UI heartbeat.

    ``updatedAt`` moves every couple of seconds while a thread is blocked.
    ``workAt`` moves only when percent, phase, or the feature count changes.
    ``responded`` is true when that worker is still running and has a snapshot.
    """
    live = get_live_ingest_progress(source_id)
    now = datetime.now(timezone.utc)
    work_at = live.get("workAt") if live else None
    age = _age_seconds(work_at, now)
    percent = live.get("percent") if live else None
    return {
        "alive": bool(alive),
        "responded": bool(alive and live is not None),
        "percent": int(percent) if isinstance(percent, (int, float)) else None,
        "phase": str(live.get("phase")) if live and live.get("phase") else None,
        "message": str(live.get("message")) if live and live.get("message") else None,
        "workAt": work_at if isinstance(work_at, str) else None,
        "workAgeSeconds": int(age) if age is not None else None,
    }


def _age_seconds(raw: object, now: datetime) -> float | None:
    if not isinstance(raw, str) or not raw.strip():
        return None
    try:
        stamp = datetime.fromisoformat(raw.replace("Z", "+00:00"))
    except ValueError:
        return None
    if stamp.tzinfo is None:
        stamp = stamp.replace(tzinfo=timezone.utc)
    current = now if now.tzinfo else now.replace(tzinfo=timezone.utc)
    return max(0.0, (current - stamp).total_seconds())


def is_live_progress_stale(
    progress: dict[str, Any] | None,
    *,
    now: datetime | None = None,
    stall_seconds: float = INGEST_STALL_SECONDS,
) -> bool:
    """True when real work (percent/phase/fetched) has not moved in `stall_seconds`.

    The 2-second UI heartbeat only refreshes `updatedAt`. Stall checks `workAt`
    so a frozen GDAL read or PostGIS write still times out.
    """
    if not progress:
        return True
    raw = progress.get("workAt") or progress.get("updatedAt")
    if not isinstance(raw, str) or not raw.strip():
        return True
    try:
        stamp = datetime.fromisoformat(raw.replace("Z", "+00:00"))
    except ValueError:
        return True
    if stamp.tzinfo is None:
        stamp = stamp.replace(tzinfo=timezone.utc)
    current = now or datetime.now(timezone.utc)
    if current.tzinfo is None:
        current = current.replace(tzinfo=timezone.utc)
    return (current - stamp).total_seconds() > stall_seconds
