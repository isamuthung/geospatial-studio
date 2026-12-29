"""Live catalog data — refresh cadence and eligibility helpers.

Rule of thumb (product): a refresh interval shorter than one calendar day
is treated as *live data*. Live sources show a LIVE badge and are candidates
for scheduled Tier II re-ingest so maps, tables, and future Frame exports
always read the newest snapshot.
"""

from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timedelta, timezone
from typing import Any
from uuid import UUID

from sqlalchemy import event, inspect

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.lifecycle_errors import LIVE_SOURCE_UPDATED, encode_layer_error
from app.models import CatalogSource, ProjectLayer

# < 1 day ⇒ live (minutes)
LIVE_THRESHOLD_MINUTES = 24 * 60  # 1_440


def live_interval_minutes(doc: dict[str, Any] | None) -> int | None:
    if not isinstance(doc, dict):
        return None
    live = doc.get("liveData") if isinstance(doc.get("liveData"), dict) else {}
    raw = live.get("refreshIntervalMinutes")
    try:
        n = int(raw) if raw is not None and raw != "" else None
    except (TypeError, ValueError):
        return None
    if n is None or n <= 0:
        return None
    return max(5, n)


def is_live_document(doc: dict[str, Any] | None) -> bool:
    """Live when an interval is set and is shorter than one day."""
    minutes = live_interval_minutes(doc)
    if minutes is None:
        return False
    return minutes < LIVE_THRESHOLD_MINUTES


def last_refreshed_at(doc: dict[str, Any] | None) -> str | None:
    if not isinstance(doc, dict):
        return None
    live = doc.get("liveData") if isinstance(doc.get("liveData"), dict) else {}
    val = live.get("lastRefreshedAt")
    return str(val) if val else None


def live_data_version(doc: dict[str, Any] | None) -> int:
    if not isinstance(doc, dict):
        return 0
    live = doc.get("liveData") if isinstance(doc.get("liveData"), dict) else {}
    try:
        return int(live.get("dataVersion") or 0)
    except (TypeError, ValueError):
        return 0


def _parse_iso(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        cleaned = value.replace("Z", "+00:00")
        dt = datetime.fromisoformat(cleaned)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt
    except ValueError:
        return None


def next_refresh_at(doc: dict[str, Any] | None, now: datetime) -> datetime | None:
    """When this document should next be refreshed. None when it is not live."""
    if not is_live_document(doc):
        return None
    minutes = live_interval_minutes(doc)
    if minutes is None:
        return None
    last = _parse_iso(last_refreshed_at(doc))
    if last is None:
        return now
    return last + timedelta(minutes=minutes)


def refresh_due(doc: dict[str, Any] | None, *, now: datetime | None = None) -> bool:
    """True when live interval elapsed since lastRefreshedAt (or never refreshed)."""
    if not is_live_document(doc):
        return False
    minutes = live_interval_minutes(doc)
    if minutes is None:
        return False
    now = now or datetime.now(timezone.utc)
    last = _parse_iso(last_refreshed_at(doc))
    if last is None:
        return True
    elapsed = (now - last).total_seconds() / 60.0
    return elapsed >= minutes


def bump_live_metadata(source: CatalogSource, *, now: datetime | None = None) -> int:
    """Bump liveData timestamps/version on a successful Tier II refresh.

    Returns the new dataVersion.
    """
    now = now or datetime.now(timezone.utc)
    doc = dict(source.document or {})
    live = dict(doc.get("liveData") or {})
    live["enabled"] = is_live_document(doc) or bool(live.get("enabled"))
    live["lastRefreshedAt"] = now.isoformat()
    version = int(live.get("dataVersion") or 0) + 1
    live["dataVersion"] = version
    doc["liveData"] = live
    source.document = doc
    return version


async def flag_project_clips_stale(
    db: AsyncSession, source: CatalogSource
) -> int:
    """Mark clipped project layers for rematerialize (clips stay readable)."""
    layers = (
        await db.execute(
            select(ProjectLayer).where(ProjectLayer.catalog_source_id == source.id)
        )
    ).scalars().all()
    flagged = 0
    msg = "Catalog live data updated — rematerialize clip"
    for layer in layers:
        if layer.status == "clipped":
            layer.error_message = encode_layer_error(LIVE_SOURCE_UPDATED, msg)
            flagged += 1
    return flagged


async def after_live_tier_ii_refresh(
    db: AsyncSession, source: CatalogSource
) -> int:
    """When a live source's Tier II snapshot updates, bump version + flag clips."""
    if not is_live_document(source.document):
        return 0
    bump_live_metadata(source)
    return await flag_project_clips_stale(db, source)

async def list_due_live_sources(
    db: AsyncSession,
    *,
    limit: int = 50,
) -> list[CatalogSource]:
    """Published API sources (public or private) whose live cadence is due."""
    result = await db.execute(
        select(CatalogSource)
        .where(
            CatalogSource.status == "published",
            CatalogSource.api_service_url.is_not(None),
        )
        .order_by(CatalogSource.updated_at.asc())
        .limit(500)
    )
    due: list[CatalogSource] = []
    for item in result.scalars().all():
        if not (item.api_service_url or "").strip():
            continue
        if refresh_due(item.document):
            due.append(item)
        if len(due) >= limit:
            break
    return due


async def refresh_live_source(db: AsyncSession, source: CatalogSource) -> CatalogSource:
    """Re-pull API → Tier II, bump dataVersion, mark project clips stale."""
    from app.catalog_ingest import (
        fetch_arcgis_geojson,
        load_features_into_postgis,
        set_ingest_error,
    )

    url = (source.api_service_url or "").strip()
    if not url:
        raise ValueError("apiServiceUrl is empty")

    source.ingest_status = "ingesting"
    await db.flush()
    try:
        geojson = await fetch_arcgis_geojson(url)
        await load_features_into_postgis(db, source, geojson)
    except Exception as e:
        set_ingest_error(source, f"Live refresh failed: {e}", code="LIVE_REFRESH_FAILED")
        await db.commit()
        raise

    await after_live_tier_ii_refresh(db, source)
    await db.commit()
    await db.refresh(source)
    return source


async def refresh_due_batch(db: AsyncSession, *, limit: int = 20) -> dict[str, Any]:
    due = await list_due_live_sources(db, limit=limit)
    refreshed: list[str] = []
    errors: list[dict[str, str]] = []
    for item in due:
        try:
            await refresh_live_source(db, item)
            refreshed.append(str(item.id))
        except Exception as e:
            errors.append({"sourceId": str(item.id), "detail": str(e)})
    return {
        "due": len(due),
        "refreshed": refreshed,
        "errors": errors,
    }


async def source_is_live(db: AsyncSession, source_id: UUID | None) -> bool:
    if source_id is None:
        return False
    item = await db.get(CatalogSource, source_id)
    if item is None:
        return False
    return is_live_document(item.document)


# Set when a catalog row becomes live or stops being live. The loop waits on
# this instead of scanning while nothing is live.
_live_catalog_changed = asyncio.Event()
# Raised after the loop's first schedule read so tests can mark the idle window.
initial_plan_done = asyncio.Event()
# A failed refresh stays due. Wait this long before trying it again.
_FAILED_REFRESH_BACKOFF_S = 60


def notify_live_sources_changed() -> None:
    """Wake the refresh loop. Safe to call when the loop is not running."""
    _live_catalog_changed.set()


def _notify_if_live_schedule_changed(mapper: object, connection: object, target: object) -> None:
    del mapper, connection
    document = getattr(target, "document", None)
    if is_live_document(document if isinstance(document, dict) else None):
        notify_live_sources_changed()
        return
    try:
        history = inspect(target).attrs.document.history
    except Exception:
        return
    previous = history.deleted[0] if history.deleted else None
    if is_live_document(previous if isinstance(previous, dict) else None):
        notify_live_sources_changed()


event.listen(CatalogSource, "after_insert", _notify_if_live_schedule_changed)
event.listen(CatalogSource, "after_update", _notify_if_live_schedule_changed)


async def read_live_schedule(
    db: AsyncSession, *, now: datetime | None = None
) -> tuple[bool, datetime | None]:
    """One read: whether any published API source is live, and the earliest due time."""
    now = now or datetime.now(timezone.utc)
    result = await db.execute(
        select(CatalogSource)
        .where(
            CatalogSource.status == "published",
            CatalogSource.api_service_url.is_not(None),
        )
        .order_by(CatalogSource.updated_at.asc())
        .limit(500)
    )
    has_live = False
    earliest: datetime | None = None
    for item in result.scalars().all():
        if not (item.api_service_url or "").strip():
            continue
        due = next_refresh_at(item.document, now)
        if due is None:
            continue
        has_live = True
        if earliest is None or due < earliest:
            earliest = due
    return has_live, earliest


async def live_refresh_loop() -> None:
    """Refresh live sources at their own cadence.

    With no live source, wait for a catalog edit and do not poll. Otherwise
    sleep until the next known due time, then refresh. The admin endpoint
    still runs a batch on demand.
    """
    log = logging.getLogger("uvicorn.error")
    planned_once = False
    while True:
        try:
            from app.db import SessionLocal

            async with SessionLocal() as db:
                has_live, due_at = await read_live_schedule(db)
            if not planned_once:
                planned_once = True
                initial_plan_done.set()
            if _live_catalog_changed.is_set():
                _live_catalog_changed.clear()
                continue
            if not has_live or due_at is None:
                await _live_catalog_changed.wait()
                _live_catalog_changed.clear()
                continue
            delay = (due_at - datetime.now(timezone.utc)).total_seconds()
            if delay > 0:
                try:
                    await asyncio.wait_for(_live_catalog_changed.wait(), timeout=delay)
                except TimeoutError:
                    pass
                else:
                    _live_catalog_changed.clear()
                    continue
            async with SessionLocal() as db:
                result = await refresh_due_batch(db, limit=20)
                errors = result.get("errors") or []
                for err in errors:
                    log.warning(
                        "Live refresh failed for %s: %s",
                        err.get("sourceId"),
                        err.get("detail"),
                    )
            if not errors:
                continue
            # A source that is still due must not spin. Wait, then plan again.
            try:
                await asyncio.wait_for(
                    _live_catalog_changed.wait(), timeout=_FAILED_REFRESH_BACKOFF_S
                )
            except TimeoutError:
                pass
            _live_catalog_changed.clear()
        except asyncio.CancelledError:
            raise
        except Exception:
            log.exception("Live refresh loop failed")
            if not planned_once:
                planned_once = True
                initial_plan_done.set()
            try:
                await asyncio.wait_for(
                    _live_catalog_changed.wait(), timeout=_FAILED_REFRESH_BACKOFF_S
                )
            except TimeoutError:
                pass
            _live_catalog_changed.clear()
