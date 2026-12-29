from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from fastapi.responses import Response
from httpx import HTTPStatusError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm.attributes import flag_modified

from app.auth import get_current_user
from app.db import get_db
from app.models import User
from app.schemas import UserOut, UserUpdate
from app.services.artifact_storage import get_artifact_storage
from app.services.membership import effective_membership
from app.services.user_preferences import merge_user_preferences

router = APIRouter(prefix="/auth", tags=["auth"])

PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
MAX_AVATAR_BYTES = 1_000_000


async def _user_out(db: AsyncSession, user: User) -> UserOut:
    out = UserOut.model_validate(user)
    out.membership = await effective_membership(db, user)
    return out


def _avatar_key(user_id: UUID) -> str:
    return f"avatars/{user_id}.png"


@router.get("/me", response_model=UserOut)
async def me(
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> UserOut:
    out = UserOut.model_validate(user)
    out.membership = await effective_membership(db, user)
    return out


@router.patch("/me", response_model=UserOut)
async def update_me(
    body: UserUpdate,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> UserOut:
    result = await db.execute(select(User).where(User.id == user.id))
    db_user = result.scalar_one()
    if body.display_name is not None:
        cleaned = body.display_name.strip()
        db_user.display_name = cleaned or None
    if body.preferences is not None:
        db_user.preferences = merge_user_preferences(
            getattr(db_user, "preferences", None),
            body.preferences,
        )
    await db.commit()
    await db.refresh(db_user)
    return await _user_out(db, db_user)


@router.post("/me/avatar", response_model=UserOut)
async def upload_avatar(
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> UserOut:
    data = await file.read()
    if len(data) > MAX_AVATAR_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="Avatar must be 1 MB or smaller",
        )
    if not data.startswith(PNG_MAGIC):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Upload a PNG")
    result = await db.execute(select(User).where(User.id == user.id))
    db_user = result.scalar_one()
    await get_artifact_storage().put(_avatar_key(db_user.id), data, "image/png")
    prefs = dict(getattr(db_user, "preferences", None) or {})
    prefs["avatarImage"] = True
    prefs["avatarImageAt"] = datetime.now(timezone.utc).isoformat()
    db_user.preferences = prefs
    flag_modified(db_user, "preferences")
    await db.commit()
    await db.refresh(db_user)
    return await _user_out(db, db_user)


@router.delete("/me/avatar", response_model=UserOut)
async def delete_avatar(
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> UserOut:
    result = await db.execute(select(User).where(User.id == user.id))
    db_user = result.scalar_one()
    try:
        await get_artifact_storage().delete(_avatar_key(db_user.id))
    except FileNotFoundError:
        pass
    except HTTPStatusError:
        pass
    prefs = dict(getattr(db_user, "preferences", None) or {})
    prefs.pop("avatarImage", None)
    prefs.pop("avatarImageAt", None)
    db_user.preferences = prefs
    flag_modified(db_user, "preferences")
    await db.commit()
    await db.refresh(db_user)
    return await _user_out(db, db_user)


@router.get("/avatars/{user_id}")
async def get_avatar(
    user_id: UUID,
    _user: User = Depends(get_current_user),
) -> Response:
    try:
        data = await get_artifact_storage().get(_avatar_key(user_id))
    except FileNotFoundError:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Avatar not found")
    except HTTPStatusError as exc:
        if exc.response.status_code == 404:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Avatar not found")
        raise
    return Response(content=data, media_type="image/png")


