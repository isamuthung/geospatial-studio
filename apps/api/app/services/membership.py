"""What the local user may do: everything this edition includes, without limits."""

from __future__ import annotations

from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import User

# -1 means no limit.
LOCAL_LIMITS: dict[str, Any] = {
    "layersPerProject": 1000,
    "exportFormats": ["pdf", "png", "jpeg", "pptx", "storymap", "csv"],
}


async def effective_membership(_db: AsyncSession, _user: User) -> dict[str, Any]:
    return {"limits": dict(LOCAL_LIMITS)}
