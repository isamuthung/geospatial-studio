"""Home Workflows library index — workflow_definitions rows (not full recipe SSOT)."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import and_, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user
from app.db import get_db
from app.models import Project, User, WorkflowDefinition, WorkflowRun, WorkflowSchedule
from app.schemas import (
    WorkflowLibraryEntryIn,
    WorkflowLibraryEntryOut,
    WorkflowScheduleIn,
    WorkflowScheduleOut,
)
from app.services.project_access import (
    group_project_ids_for_member,
    shared_project_ids,
    user_is_group_admin_for_project,
)
from app.services.redis_cache import redis_cache

router = APIRouter(prefix="/workflows", tags=["workflows"])


def _parse_uuid(value: str, *, field: str) -> UUID:
    try:
        return UUID(str(value))
    except (TypeError, ValueError) as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid {field}",
        ) from exc


def _library_meta(definition: dict | None) -> dict:
    if not isinstance(definition, dict):
        return {}
    lib = definition.get("library")
    return lib if isinstance(lib, dict) else {}


def row_to_out(row: WorkflowDefinition) -> WorkflowLibraryEntryOut:
    meta = _library_meta(row.definition)
    updated = row.updated_at or row.created_at
    return WorkflowLibraryEntryOut(
        workflowId=row.client_id,
        projectId=str(row.project_id) if row.project_id else "",
        projectName=str(meta.get("projectName") or ""),
        name=row.name,
        format=str(meta.get("format") or "frame"),
        status=str(meta.get("status") or "draft"),
        lastRunStatus=meta.get("lastRunStatus"),
        lastRunAt=meta.get("lastRunAt"),
        updatedAt=updated.isoformat(),
    )


def _build_definition(body: WorkflowLibraryEntryIn, existing: dict | None) -> dict:
    base = dict(existing or {})
    base["library"] = {
        "format": body.format,
        "status": body.status,
        "projectName": body.projectName,
        "lastRunStatus": body.lastRunStatus,
        "lastRunAt": body.lastRunAt,
    }
    return base


@router.get("/library", response_model=list[WorkflowLibraryEntryOut])
async def list_library(
    group_id: UUID | None = Query(default=None, alias="groupId"),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> list[WorkflowLibraryEntryOut]:
    """Home Workflows are personal. ``groupId`` returns that Group's workflows."""
    if group_id is not None:
        ids = await group_project_ids_for_member(db, user.id, group_id)
        if not ids:
            return []
        scope = WorkflowDefinition.project_id.in_(ids)
    else:
        scope = WorkflowDefinition.owner_user_id == user.id
        shared_ids = await shared_project_ids(db, user.id)
        if shared_ids:
            scope = and_(
                scope,
                or_(
                    WorkflowDefinition.project_id.is_(None),
                    WorkflowDefinition.project_id.notin_(shared_ids),
                ),
            )
    result = await db.execute(
        select(WorkflowDefinition)
        .where(scope, WorkflowDefinition.enabled.is_(True))
        .order_by(WorkflowDefinition.updated_at.desc())
    )
    seen: set[tuple[str, str]] = set()
    out: list[WorkflowLibraryEntryOut] = []
    for row in result.scalars().all():
        key = (row.client_id, str(row.project_id or ""))
        if key in seen:
            continue
        seen.add(key)
        out.append(row_to_out(row))
    return out


@router.put("/library/{client_id}", response_model=WorkflowLibraryEntryOut)
async def upsert_library_entry(
    client_id: str,
    body: WorkflowLibraryEntryIn,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> WorkflowLibraryEntryOut:
    if body.workflowId != client_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="workflowId must match path",
        )
    project_id = _parse_uuid(body.projectId, field="projectId")
    result = await db.execute(
        select(WorkflowDefinition).where(
            WorkflowDefinition.owner_user_id == user.id,
            WorkflowDefinition.client_id == client_id,
        )
    )
    row = result.scalar_one_or_none()
    now = datetime.now(timezone.utc)
    if row is None:
        row = WorkflowDefinition(
            id=uuid4(),
            owner_user_id=user.id,
            project_id=project_id,
            client_id=client_id[:40],
            name=body.name.strip()[:200] or "Untitled Workflow",
            definition=_build_definition(body, None),
            input_layer_ids=[],
            enabled=True,
            updated_at=now,
        )
        db.add(row)
    else:
        if not row.enabled and not body.revive:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Workflow was removed from library; recreate to revive",
            )
        row.enabled = True
        row.project_id = project_id
        row.name = body.name.strip()[:200] or row.name
        row.definition = _build_definition(body, row.definition)
        row.updated_at = now
    await db.commit()
    await db.refresh(row)
    return row_to_out(row)


@router.delete("/library/{client_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_library_entry(
    client_id: str,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> None:
    result = await db.execute(
        select(WorkflowDefinition).where(
            WorkflowDefinition.owner_user_id == user.id,
            WorkflowDefinition.client_id == client_id,
        )
    )
    row = result.scalar_one_or_none()
    if row is None:
        return
    row.enabled = False
    row.updated_at = datetime.now(timezone.utc)
    await db.commit()


@router.post("/library/purge-project/{project_id}", status_code=status.HTTP_204_NO_CONTENT)
async def purge_project_library(
    project_id: UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> None:
    result = await db.execute(
        select(WorkflowDefinition).where(
            WorkflowDefinition.owner_user_id == user.id,
            WorkflowDefinition.project_id == project_id,
        )
    )
    now = datetime.now(timezone.utc)
    for row in result.scalars().all():
        row.enabled = False
        row.updated_at = now
    await db.commit()


_TICK_LOCK = "gi:wf:sched:tick"
_INTERVALS = frozenset({"daily", "weekly"})


def _next_run_at(interval: str, now: datetime) -> datetime:
    if interval == "weekly":
        return now + timedelta(days=7)
    return now + timedelta(days=1)


def _schedule_out(
    row: WorkflowSchedule, definition: WorkflowDefinition
) -> WorkflowScheduleOut:
    return WorkflowScheduleOut(
        id=str(row.id),
        workflowId=definition.client_id,
        projectId=str(definition.project_id) if definition.project_id else "",
        interval=row.interval_cron if row.interval_cron in _INTERVALS else "daily",
        enabled=row.enabled,
        nextRunAt=row.next_run_at.isoformat() if row.next_run_at else None,
        timezone=row.timezone,
    )


async def _definition_for_user(
    db: AsyncSession, user: User, client_id: str
) -> WorkflowDefinition:
    shared_ids = await shared_project_ids(db, user.id)
    conds = [WorkflowDefinition.owner_user_id == user.id]
    if shared_ids:
        conds.append(WorkflowDefinition.project_id.in_(shared_ids))
    result = await db.execute(
        select(WorkflowDefinition).where(
            WorkflowDefinition.client_id == client_id[:40],
            WorkflowDefinition.enabled.is_(True),
            or_(*conds),
        )
    )
    row = result.scalars().first()
    if row is None:
        raise HTTPException(status_code=404, detail="Workflow not found")
    return row


async def _can_manage_schedule(
    db: AsyncSession, user: User, definition: WorkflowDefinition
) -> bool:
    if definition.owner_user_id == user.id:
        return True
    if not definition.project_id:
        return False
    project = await db.get(Project, definition.project_id)
    if project and project.owner_id == user.id:
        return True
    return await user_is_group_admin_for_project(db, definition.project_id, user.id)


@router.get("/schedules", response_model=list[WorkflowScheduleOut])
async def list_schedules(
    group_id: UUID | None = Query(default=None, alias="groupId"),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> list[WorkflowScheduleOut]:
    if group_id is not None:
        ids = await group_project_ids_for_member(db, user.id, group_id)
        if not ids:
            return []
        scope = WorkflowDefinition.project_id.in_(ids)
    else:
        scope = WorkflowDefinition.owner_user_id == user.id
        shared_ids = await shared_project_ids(db, user.id)
        if shared_ids:
            scope = and_(
                scope,
                or_(
                    WorkflowDefinition.project_id.is_(None),
                    WorkflowDefinition.project_id.notin_(shared_ids),
                ),
            )
    result = await db.execute(
        select(WorkflowSchedule, WorkflowDefinition)
        .join(
            WorkflowDefinition,
            WorkflowDefinition.id == WorkflowSchedule.workflow_definition_id,
        )
        .where(WorkflowDefinition.enabled.is_(True), scope)
    )
    return [_schedule_out(sched, definition) for sched, definition in result.all()]


@router.put("/schedules/{client_id}", response_model=WorkflowScheduleOut)
async def upsert_schedule(
    client_id: str,
    body: WorkflowScheduleIn,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> WorkflowScheduleOut:
    definition = await _definition_for_user(db, user, client_id)
    if not await _can_manage_schedule(db, user, definition):
        raise HTTPException(status_code=403, detail="Group Admin or owner can schedule")
    interval = body.interval if body.interval in _INTERVALS else "daily"
    now = datetime.now(timezone.utc)
    result = await db.execute(
        select(WorkflowSchedule).where(
            WorkflowSchedule.workflow_definition_id == definition.id
        )
    )
    row = result.scalar_one_or_none()
    if row is None:
        row = WorkflowSchedule(
            id=uuid4(),
            workflow_definition_id=definition.id,
            kind="interval",
            interval_cron=interval,
            timezone="UTC",
            enabled=body.enabled,
            next_run_at=_next_run_at(interval, now) if body.enabled else None,
            updated_at=now,
        )
        db.add(row)
    else:
        row.interval_cron = interval
        row.enabled = body.enabled
        row.next_run_at = _next_run_at(interval, now) if body.enabled else None
        row.updated_at = now
    await db.commit()
    await db.refresh(row)
    return _schedule_out(row, definition)


@router.post("/schedules/tick")
async def tick_schedules(
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    """Enqueue due scheduled runs. ZIP/Insert still happen when someone exports."""
    del user
    try:
        held = await redis_cache.get(_TICK_LOCK)
        if held:
            return {"ticked": 0, "skipped": True}
        await redis_cache.setex(_TICK_LOCK, 25, b"1")
    except Exception:
        pass
    now = datetime.now(timezone.utc)
    result = await db.execute(
        select(WorkflowSchedule, WorkflowDefinition)
        .join(
            WorkflowDefinition,
            WorkflowDefinition.id == WorkflowSchedule.workflow_definition_id,
        )
        .where(
            WorkflowSchedule.enabled.is_(True),
            WorkflowSchedule.next_run_at.is_not(None),
            WorkflowSchedule.next_run_at <= now,
            WorkflowDefinition.enabled.is_(True),
        )
    )
    ticked = 0
    for sched, definition in result.all():
        interval = sched.interval_cron if sched.interval_cron in _INTERVALS else "daily"
        db.add(
            WorkflowRun(
                id=uuid4(),
                workflow_definition_id=definition.id,
                status="queued",
                trigger="schedule",
                artifact_ids=[],
                log=[
                    {
                        "at": now.isoformat(),
                        "message": "Due — open the project and export to write a new ZIP version.",
                    }
                ],
                started_at=now,
            )
        )
        lib = dict(definition.definition or {})
        meta = dict(lib.get("library") or {})
        meta["lastRunStatus"] = "queued"
        meta["lastRunAt"] = now.isoformat()
        lib["library"] = meta
        definition.definition = lib
        sched.next_run_at = _next_run_at(interval, now)
        sched.updated_at = now
        ticked += 1
    await db.commit()
    return {"ticked": ticked, "skipped": False}
