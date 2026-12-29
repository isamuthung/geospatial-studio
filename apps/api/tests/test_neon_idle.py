"""An idle API must not keep a serverless Postgres connection open."""

import asyncio

import pytest
from sqlalchemy.pool import NullPool

from app.db import make_async_engine
from app.services import live_refresh
from app.services.catalog_ingest_prep import (
    _pipeline_jobs,
    _stall_watchdog_tick,
    ingest_watchdog_should_query,
)
from app.services.live_refresh import next_refresh_at


class _Result:
    def scalars(self):
        return self

    def all(self):
        return []


class _Session:
    def __init__(self, opens: dict[str, int]) -> None:
        self._opens = opens

    async def __aenter__(self):
        self._opens["n"] += 1
        return self

    async def __aexit__(self, *_args):
        return False

    async def execute(self, *_args, **_kwargs):
        return _Result()

    async def commit(self):
        return None

    async def get(self, *_args, **_kwargs):
        return None

    async def rollback(self):
        return None


def _engine_url() -> str:
    return "postgresql+asyncpg://spatial:spatial@127.0.0.1:1/none"


def test_pool_keeps_map_capacity_and_pings_before_checkout():
    engine = make_async_engine(
        _engine_url(),
        connect_args={},
        pool_size=20,
        max_overflow=20,
        pool_timeout=20,
        idle_seconds=120,
    )
    pool = engine.sync_engine.pool
    try:
        assert pool.size() == 20
        assert pool._pre_ping is True
    finally:
        engine.sync_engine.dispose()


def test_zero_idle_releases_every_connection():
    engine = make_async_engine(
        _engine_url(),
        connect_args={},
        pool_size=20,
        max_overflow=20,
        pool_timeout=20,
        idle_seconds=0,
    )
    try:
        assert isinstance(engine.sync_engine.pool, NullPool)
    finally:
        engine.sync_engine.dispose()


def test_next_refresh_waits_for_the_source_interval():
    from datetime import datetime, timedelta, timezone

    now = datetime(2026, 11, 24, tzinfo=timezone.utc)
    doc = {
        "liveData": {
            "refreshIntervalMinutes": 30,
            "lastRefreshedAt": now.isoformat(),
        }
    }
    assert next_refresh_at(doc, now) == now + timedelta(minutes=30)
    assert next_refresh_at({"name": "static"}, now) is None


@pytest.mark.asyncio
async def test_watchdog_queries_only_while_this_process_is_ingesting(monkeypatch):
    opens = {"n": 0}
    monkeypatch.setattr("app.db.SessionLocal", lambda: _Session(opens))
    _pipeline_jobs.clear()
    assert ingest_watchdog_should_query() is False
    _pipeline_jobs.add("source-in-progress")
    try:
        assert ingest_watchdog_should_query() is True
        await _stall_watchdog_tick()
        assert opens["n"] >= 1
    finally:
        _pipeline_jobs.clear()


@pytest.mark.asyncio
async def test_idle_app_does_not_query_the_database(monkeypatch):
    """Boot may scan once. A simulated quiet stretch after that must not."""
    opens = {"n": 0}
    sleeps = {"n": 0}
    monkeypatch.setattr("app.db.SessionLocal", lambda: _Session(opens))
    monkeypatch.setattr("app.plugins.runner.SessionLocal", lambda: _Session(opens))
    _pipeline_jobs.clear()
    live_refresh.initial_plan_done.clear()
    live_refresh._live_catalog_changed.clear()

    async def fast_pause() -> None:
        sleeps["n"] += 1
        await asyncio.sleep(0)

    monkeypatch.setattr(
        "app.services.catalog_ingest_prep._watchdog_pause", fast_pause
    )

    from app.main import app, health, lifespan

    async with lifespan(app):
        await asyncio.wait_for(live_refresh.initial_plan_done.wait(), timeout=2)
        for _ in range(30):
            await asyncio.sleep(0)
        baseline = opens["n"]
        start = sleeps["n"]
        for _ in range(500):
            if sleeps["n"] >= start + 15:
                break
            await asyncio.sleep(0)
        assert sleeps["n"] >= start + 15
        # 15 pauses × 30s is longer than the old five-minute scan.
        assert opens["n"] == baseline
        health()
        assert opens["n"] == baseline
        current = asyncio.current_task()
        pending = [task for task in asyncio.all_tasks() if task is not current]
        for task in pending:
            task.cancel()
        await asyncio.gather(*pending, return_exceptions=True)
