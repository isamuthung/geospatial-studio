import time
from collections.abc import AsyncGenerator

from sqlalchemy import event
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase
from sqlalchemy.pool import NullPool

from app.config import get_settings


class Base(DeclarativeBase):
    pass


def make_async_engine(
    url: str,
    *,
    connect_args: dict,
    pool_size: int,
    max_overflow: int,
    pool_timeout: int,
    idle_seconds: int,
) -> AsyncEngine:
    """QueuePool sized for a busy map, or NullPool when connections must not linger.

    pool_pre_ping stays on for the queue so the first checkout after Neon
    suspends succeeds instead of handing out a dead connection. NullPool
    opens a new connection per checkout, which wakes a suspended compute.
    """
    if idle_seconds == 0:
        return create_async_engine(
            url,
            echo=False,
            connect_args=connect_args,
            poolclass=NullPool,
        )
    return create_async_engine(
        url,
        echo=False,
        connect_args=connect_args,
        pool_size=pool_size,
        max_overflow=max_overflow,
        pool_timeout=pool_timeout,
        pool_pre_ping=True,
        pool_recycle=1800,
    )


class _PoolActivity:
    def __init__(self, engine: AsyncEngine) -> None:
        self.engine = engine
        self.checked_out = 0
        self.last_used = time.monotonic()

    def checkout(self) -> None:
        self.checked_out += 1
        self.last_used = time.monotonic()

    def checkin(self) -> None:
        self.checked_out = max(0, self.checked_out - 1)
        self.last_used = time.monotonic()


_pool_activity: list[_PoolActivity] = []


def _watch_pool(engine: AsyncEngine) -> None:
    activity = _PoolActivity(engine)
    _pool_activity.append(activity)

    @event.listens_for(engine.sync_engine, "checkout")
    def _checkout(*_args: object) -> None:
        activity.checkout()

    @event.listens_for(engine.sync_engine, "checkin")
    def _checkin(*_args: object) -> None:
        activity.checkin()


settings = get_settings()
engine = make_async_engine(
    settings.async_database_url,
    connect_args=settings.database_connect_args,
    pool_size=settings.db_pool_size,
    max_overflow=settings.db_max_overflow,
    pool_timeout=settings.db_pool_timeout,
    idle_seconds=settings.db_pool_idle_seconds,
)
_watch_pool(engine)
SessionLocal = async_sessionmaker(engine, expire_on_commit=False, class_=AsyncSession)

# Map-tile rendering has its own connection pool. A burst of tile requests
# draws from this pool only, so auth, project loads, saves, sheets, and
# analysis on the main pool never queue behind tiles. Switching maps and
# layers stays responsive while the map paints.
tile_engine = make_async_engine(
    settings.async_database_url,
    connect_args=settings.database_connect_args,
    pool_size=settings.tile_pool_size,
    max_overflow=0,
    pool_timeout=settings.tile_pool_timeout,
    idle_seconds=settings.db_pool_idle_seconds,
)
_watch_pool(tile_engine)
TileSessionLocal = async_sessionmaker(
    tile_engine, expire_on_commit=False, class_=AsyncSession
)


async def close_idle_database_pools() -> None:
    """Close checked-in connections after DB_POOL_IDLE_SECONDS with no checkout.

    The sleep does not touch Postgres. Neon can suspend once the sockets are gone.
    """
    import asyncio

    idle = get_settings().db_pool_idle_seconds
    if idle <= 0:
        return
    pause = min(30, idle)
    while True:
        await asyncio.sleep(pause)
        now = time.monotonic()
        for activity in _pool_activity:
            if activity.checked_out > 0:
                continue
            if now - activity.last_used < idle:
                continue
            await activity.engine.dispose()
            activity.last_used = time.monotonic()


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    async with SessionLocal() as session:
        yield session
