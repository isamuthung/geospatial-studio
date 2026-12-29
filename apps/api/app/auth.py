"""The one person who uses this install.

There is no sign-in. Every request acts as the same local user, who owns the
projects and manages the catalog. The API is not published to the network: only
the web server reaches it, and that is where outside requests are turned away.
"""

from __future__ import annotations

import asyncio

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from fastapi import Depends

from app.db import get_db
from app.models import User

LOCAL_USER_EMAIL = "local@example.com"

_creating = asyncio.Lock()


async def _first_user(db: AsyncSession) -> User | None:
    return await db.scalar(select(User).order_by(User.created_at, User.id).limit(1))


async def local_user(db: AsyncSession) -> User:
    """The oldest account, or a new one on an empty database."""
    user = await _first_user(db)
    if user is None:
        async with _creating:
            user = await _first_user(db)
            if user is None:
                user = User(
                    email=LOCAL_USER_EMAIL,
                    password_hash=None,
                    role="owner",
                )
                db.add(user)
                await db.commit()
                await db.refresh(user)
    return user


async def get_current_user(db: AsyncSession = Depends(get_db)) -> User:
    return await local_user(db)
