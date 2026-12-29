"""Request-scoped usage bind so adapters do not thread user/project everywhere."""

from __future__ import annotations

from contextlib import asynccontextmanager
from contextvars import ContextVar, Token
from dataclasses import dataclass
from typing import Any
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import User

_usage_bind: ContextVar["UsageBind | None"] = ContextVar("usage_bind", default=None)


@dataclass
class UsageBind:
    db: AsyncSession
    user: User
    project_id: UUID | None = None
    group_id: UUID | None = None
    surface: str = ""


def current_bind() -> UsageBind | None:
    return _usage_bind.get()


def set_bind(bind: UsageBind | None) -> Token:
    return _usage_bind.set(bind)


def reset_bind(token: Token) -> None:
    _usage_bind.reset(token)


async def _collab_group_id(db: AsyncSession, project_id: UUID) -> UUID | None:
    try:
        from app.models import GroupProject
    except ImportError:
        return None
    row = (
        await db.execute(
            select(GroupProject.group_id).where(GroupProject.project_id == project_id).limit(1)
        )
    ).first()
    return row[0] if row else None


@asynccontextmanager
async def usage_bind(
    db: AsyncSession,
    user: User,
    *,
    project: Any | None = None,
    project_id: UUID | None = None,
    surface: str = "",
):
    """Bind adapters for this request. Caller owns commit/rollback."""
    pid = project_id or getattr(project, "id", None)
    gid = await _collab_group_id(db, pid) if pid else None
    token = set_bind(
        UsageBind(db=db, user=user, project_id=pid, group_id=gid, surface=surface)
    )
    try:
        yield
    finally:
        reset_bind(token)


@asynccontextmanager
async def usage_scope(
    db: AsyncSession,
    user: User,
    *,
    project: Any | None = None,
    project_id: UUID | None = None,
    surface: str = "",
):
    async with usage_bind(
        db, user, project=project, project_id=project_id, surface=surface
    ):
        try:
            yield
            await db.commit()
        except Exception:
            await db.rollback()
            raise
