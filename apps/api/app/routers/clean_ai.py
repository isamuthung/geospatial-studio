"""Clean AI API — suggest-column / fuse-cells (+ layer create lives on projects router)."""

from __future__ import annotations

from typing import Any
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user
from app.db import get_db
from app.models import User
from app.routers.projects import _owned_project
from app.services import clean_ai as clean_ai_svc
from app.services import clean_ai_columns as clean_ai_columns_svc
from app.services import clean_ai_find as clean_ai_find_svc
from app.services import search_ai as search_ai_svc
from app.services.usage.context import usage_scope

router = APIRouter(prefix="/projects/{project_id}/clean-ai", tags=["clean-ai"])


class CleanAiCellIn(BaseModel):
    rowId: str = Field(..., min_length=1, max_length=200)
    value: str = Field(default="", max_length=2000)


class CleanAiSuggestColumnBody(BaseModel):
    fieldId: str = Field(..., min_length=1, max_length=80)
    fieldName: str = Field(..., min_length=1, max_length=120)
    fieldAlias: str | None = Field(default=None, max_length=200)
    cells: list[CleanAiCellIn] = Field(..., min_length=1, max_length=120)


class CleanAiPairIn(BaseModel):
    rowId: str = Field(..., min_length=1, max_length=200)
    a: str = Field(default="", max_length=2000)
    b: str = Field(default="", max_length=2000)


class CleanAiFuseCellsBody(BaseModel):
    fieldId: str = Field(..., min_length=1, max_length=80)
    fieldName: str = Field(..., min_length=1, max_length=120)
    fieldAlias: str | None = Field(default=None, max_length=200)
    pairs: list[CleanAiPairIn] = Field(..., min_length=1, max_length=120)


class CleanAiFindQuestionIn(BaseModel):
    id: str = Field(..., min_length=1, max_length=80)
    text: str = Field(..., min_length=1, max_length=280)
    kind: str | None = Field(default="metric", max_length=20)


class CleanAiFindRowIn(BaseModel):
    id: str = Field(..., min_length=1, max_length=200)
    name: str = Field(..., min_length=1, max_length=400)
    city: str | None = Field(default="", max_length=120)
    state: str | None = Field(default="", max_length=80)


class CleanAiFindMetricsBody(BaseModel):
    rows: list[CleanAiFindRowIn] = Field(..., min_length=1, max_length=20)
    questions: list[CleanAiFindQuestionIn] = Field(..., min_length=1, max_length=20)
    effort: str | None = Field(default="standard", max_length=20)


class CleanAiSpatialPointIn(BaseModel):
    id: str = Field(..., min_length=1, max_length=200)
    lng: float
    lat: float


class CleanAiSpatialWithinBody(BaseModel):
    polygonLayerId: str = Field(..., min_length=1, max_length=80)
    nameField: str = Field(..., min_length=1, max_length=80)
    catalogLayerId: str | None = Field(default=None, max_length=80)
    overlapMode: str | None = Field(default=None, max_length=20)
    missMode: str | None = Field(default=None, max_length=20)
    points: list[CleanAiSpatialPointIn] = Field(..., min_length=1, max_length=500)


class CleanAiLookupItemIn(BaseModel):
    id: str = Field(..., min_length=1, max_length=200)
    key: str = Field(default="", max_length=400)


class CleanAiLookupBody(BaseModel):
    lookupLayerId: str = Field(..., min_length=1, max_length=80)
    lookupKeyField: str = Field(..., min_length=1, max_length=80)
    lookupValueField: str = Field(..., min_length=1, max_length=80)
    items: list[CleanAiLookupItemIn] = Field(..., min_length=1, max_length=2000)


class CleanAiUniqueValuesBody(BaseModel):
    layerId: str = Field(..., min_length=1, max_length=80)
    field: str = Field(..., min_length=1, max_length=80)
    mode: str | None = Field(default="unique", max_length=20)


def _spawn_search_process(run_id, background: BackgroundTasks) -> None:
    async def _bg() -> None:
        from app.db import SessionLocal

        async with SessionLocal() as session:
            await search_ai_svc.process_run(session, run_id)

    try:
        import asyncio

        asyncio.get_running_loop().create_task(_bg())
    except RuntimeError:
        background.add_task(_bg)


@router.post("/suggest-column")
async def clean_ai_suggest_column(
    project_id: UUID,
    body: CleanAiSuggestColumnBody,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    project = await _owned_project(db, project_id, user)
    try:
        async with usage_scope(db, user, project=project, surface="sheets.clean"):
            result = await clean_ai_svc.suggest_column_values(
                field_name=body.fieldName,
                field_alias=body.fieldAlias,
                cells=[c.model_dump() for c in body.cells],
            )
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=502, detail=str(exc)[:400]) from exc
    return {
        "fieldId": body.fieldId,
        **result,
    }


@router.post("/fuse-cells")
async def clean_ai_fuse_cells(
    project_id: UUID,
    body: CleanAiFuseCellsBody,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    project = await _owned_project(db, project_id, user)
    try:
        async with usage_scope(db, user, project=project, surface="sheets.clean"):
            result = await clean_ai_svc.fuse_cell_pairs(
                field_name=body.fieldName,
                field_alias=body.fieldAlias,
                pairs=[p.model_dump() for p in body.pairs],
            )
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=502, detail=str(exc)[:400]) from exc
    return {
        "fieldId": body.fieldId,
        **result,
    }


@router.post("/find-metrics")
async def start_find_metrics(
    project_id: UUID,
    body: CleanAiFindMetricsBody,
    background: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    await _owned_project(db, project_id, user)
    run = await clean_ai_find_svc.create_find_run(
        db,
        project_id=project_id,
        owner_id=user.id,
        rows=[r.model_dump() for r in body.rows],
        questions=[q.model_dump() for q in body.questions],
        effort=body.effort or "standard",
    )
    _spawn_search_process(run.id, background)
    return {
        "id": str(run.id),
        "status": run.status or "pending",
        "rowCount": run.row_count,
        "doneCount": run.done_count or 0,
        "cap": clean_ai_find_svc.FIND_CAP,
        "rows": [],
    }


@router.get("/find-metrics/{run_id}")
async def get_find_metrics(
    project_id: UUID,
    run_id: UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    await _owned_project(db, project_id, user)
    run = await search_ai_svc.get_run(db, run_id, project_id)
    return clean_ai_find_svc.find_run_to_out(run)


@router.post("/find-metrics/{run_id}/pause")
async def pause_find_metrics(
    project_id: UUID,
    run_id: UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    await _owned_project(db, project_id, user)
    run = await search_ai_svc.pause_run(db, run_id, project_id)
    return clean_ai_find_svc.find_run_to_out(run)


@router.post("/find-metrics/{run_id}/resume")
async def resume_find_metrics(
    project_id: UUID,
    run_id: UUID,
    background: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    await _owned_project(db, project_id, user)
    run = await search_ai_svc.resume_run(db, run_id, project_id)
    if run.status == "running":
        _spawn_search_process(run.id, background)
    return clean_ai_find_svc.find_run_to_out(run)


@router.post("/spatial-within")
async def clean_ai_spatial_within(
    project_id: UUID,
    body: CleanAiSpatialWithinBody,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    await _owned_project(db, project_id, user)
    catalog = (body.catalogLayerId or "").strip() or None
    polygon_layer_id: UUID | None
    try:
        polygon_layer_id = UUID(str(body.polygonLayerId))
    except ValueError:
        catalog = catalog or str(body.polygonLayerId).strip() or None
        polygon_layer_id = None
    return await clean_ai_columns_svc.spatial_within(
        db,
        project_id=project_id,
        polygon_layer_id=polygon_layer_id,
        name_field=body.nameField,
        points_raw=[p.model_dump() for p in body.points],
        catalog_layer_id=catalog,
        overlap_mode=body.overlapMode or "join",
        miss_mode=body.missMode or "label",
    )


@router.post("/lookup")
async def clean_ai_lookup(
    project_id: UUID,
    body: CleanAiLookupBody,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    await _owned_project(db, project_id, user)
    try:
        lookup_layer_id = UUID(str(body.lookupLayerId))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Invalid lookupLayerId") from exc
    return await clean_ai_columns_svc.lookup_values(
        db,
        project_id=project_id,
        lookup_layer_id=lookup_layer_id,
        lookup_key_field=body.lookupKeyField,
        lookup_value_field=body.lookupValueField,
        items_raw=[i.model_dump() for i in body.items],
    )


@router.post("/unique-values")
async def clean_ai_unique_values(
    project_id: UUID,
    body: CleanAiUniqueValuesBody,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    await _owned_project(db, project_id, user)
    try:
        layer_id = UUID(str(body.layerId))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Invalid layerId") from exc
    return await clean_ai_columns_svc.unique_field_values(
        db,
        project_id=project_id,
        layer_id=layer_id,
        field=body.field,
        mode=body.mode or "unique",
    )

