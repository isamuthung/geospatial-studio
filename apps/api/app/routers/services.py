"""Built-in Services: Microsoft Buildings and NWS Forecast."""

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user
from app.db import get_db
from app.models import ProjectLayer, User
from app.services.microsoft_buildings import (
    control_job,
    footprint_squares,
    job_snapshot,
    jobs_for_project,
    polygon_page,
    start_microsoft_buildings,
)
from app.services import nws_forecast
from app.services.project_access import accessible_project

router = APIRouter(prefix="/projects", tags=["services"])


class JobControlIn(BaseModel):
    action: str = Field(pattern="^(cancel|keep)$")


class ServiceColumnIn(BaseModel):
    name: str
    label: str | None = None
    kind: str = "passthrough"
    unit: str | None = None


class MicrosoftBuildingsIn(BaseModel):
    sourceLayerId: UUID
    mode: str = Field(default="new", pattern="^new$")
    limit: int | None = None
    empty: str = Field(default="skip", pattern="^(skip|keep)$")
    overlap: str = Field(default="smallest", pattern="^(smallest|largest|each)$")
    featureId: UUID | None = None
    title: str | None = None
    heightField: str | None = None
    confidenceField: str | None = None
    parcelField: str | None = None
    statusField: str | None = None
    # None copies every field on the chosen dataset. A list copies those names.
    keepFields: list[str] | None = None
    # Square Footage / Square Meters columns from the attribute table.
    areaFields: list[str] | None = None
    # Attribute-table columns in table order. These win over keepFields.
    columns: list[ServiceColumnIn] | None = None

    def sample_limit(self) -> int | None:
        if self.limit is None:
            return None
        if self.limit not in (25, 100):
            raise HTTPException(status_code=400, detail="Sample must be 25 or 100 polygons")
        return self.limit


@router.get("/{project_id}/services/microsoft-buildings/jobs")
async def buildings_jobs(
    project_id: UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    await accessible_project(db, project_id, user, require_edit=True)
    jobs = []
    for job in jobs_for_project(project_id):
        jobs.append(
            {
                "jobId": job["id"],
                "status": job["status"],
                "phase": job["phase"],
                "message": job["message"],
                "tilesDone": job["tilesDone"],
                "tilesTotal": job["tilesTotal"],
                "bytesDone": int(job.get("bytesDone") or 0),
                "bytesTotal": int(job.get("bytesTotal") or 0),
                "startedAt": job.get("startedAt"),
                "buildings": job["buildings"],
                "mode": job["mode"],
                "preview": bool(job.get("preview")),
                "layerId": job.get("layerId"),
                "layerTitle": job.get("layerTitle") or job.get("title"),
            }
        )
    return {"jobs": jobs}


@router.post("/{project_id}/services/microsoft-buildings")
async def start_buildings(
    project_id: UUID,
    body: MicrosoftBuildingsIn,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    project = await accessible_project(db, project_id, user, require_edit=True)
    layer = await db.get(ProjectLayer, body.sourceLayerId)
    if layer is None or layer.project_id != project.id:
        raise HTTPException(status_code=404, detail="That layer is not on this project")
    job_id = start_microsoft_buildings(
        project.id,
        layer.id,
        body.mode,
        body.sample_limit(),
        body.empty,
        str(body.featureId) if body.featureId else None,
        body.title,
        body.heightField,
        body.confidenceField,
        body.parcelField,
        body.statusField,
        body.keepFields,
        body.areaFields,
        body.overlap,
        [column.model_dump() for column in body.columns] if body.columns is not None else None,
    )
    return {"jobId": job_id}


@router.get("/{project_id}/services/microsoft-buildings/polygon")
async def buildings_polygon(
    project_id: UUID,
    layerId: UUID,
    offset: int = Query(default=0, ge=0),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    await accessible_project(db, project_id, user, require_edit=True)
    layer = await db.get(ProjectLayer, layerId)
    if layer is None or layer.project_id != project_id:
        raise HTTPException(status_code=404, detail="That layer is not on this project")
    return await polygon_page(db, layer, project_id, offset)


@router.get("/{project_id}/services/microsoft-buildings/footprint")
async def buildings_footprint(
    project_id: UUID,
    layerId: UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    await accessible_project(db, project_id, user, require_edit=True)
    layer = await db.get(ProjectLayer, layerId)
    if layer is None or layer.project_id != project_id:
        raise HTTPException(status_code=404, detail="That layer is not on this project")
    return await footprint_squares(db, layer)


@router.post("/{project_id}/services/microsoft-buildings/{job_id}/control")
async def buildings_job_control(
    project_id: UUID,
    job_id: str,
    body: JobControlIn,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    await accessible_project(db, project_id, user, require_edit=True)
    job = job_snapshot(job_id)
    if job is None or job.get("projectId") != str(project_id):
        raise HTTPException(status_code=404, detail="That compile is no longer running")
    if not control_job(job_id, body.action):
        raise HTTPException(status_code=409, detail="That compile is already finished")
    return {"ok": True}


@router.get("/{project_id}/services/microsoft-buildings/{job_id}")
async def buildings_job(
    project_id: UUID,
    job_id: str,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    await accessible_project(db, project_id, user, require_edit=True)
    job = job_snapshot(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="That compile is no longer running")
    payload = {
        "jobId": job["id"],
        "status": job["status"],
        "phase": job["phase"],
        "message": job["message"],
        "tilesDone": job["tilesDone"],
        "tilesTotal": job["tilesTotal"],
        "buildings": job["buildings"],
        "mode": job["mode"],
        "preview": bool(job.get("preview")),
        "layerId": job.get("layerId"),
        "layerTitle": job.get("layerTitle"),
        "rows": job.get("rows") or [],
        "shapes": job.get("shapes") or [],
    }
    layer_id = job.get("layerId")
    if job["status"] == "done" and layer_id:
        from app.routers.projects import project_layers_to_out

        layer = await db.get(ProjectLayer, UUID(layer_id))
        if layer is not None and layer.project_id == project_id:
            outs = await project_layers_to_out(db, [layer])
            if outs:
                payload["layer"] = outs[0].model_dump(mode="json")
    return payload


class NwsForecastIn(BaseModel):
    spacingKm: float = Field(default=5.0, ge=0.5, le=50.0)
    maxPoints: int = Field(default=50, ge=1, le=50)
    title: str | None = Field(default=None, max_length=200)
    refreshLayerId: UUID | None = None


@router.get("/{project_id}/services/nws-forecast/jobs")
async def nws_jobs(
    project_id: UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    await accessible_project(db, project_id, user, require_edit=True)
    jobs = []
    for job in nws_forecast.jobs_for_project(project_id):
        jobs.append(
            {
                "jobId": job["id"],
                "status": job["status"],
                "phase": job["phase"],
                "message": job["message"],
                "startedAt": job.get("startedAt"),
                "layerId": job.get("layerId"),
                "layerTitle": job.get("layerTitle") or job.get("title"),
                "rows": job.get("rows") or 0,
                "points": job.get("points") or 0,
                "hours": job.get("hours") or nws_forecast.FORECAST_HOURS,
                "fetchedAt": job.get("fetchedAt"),
            }
        )
    return {"jobs": jobs}


@router.post("/{project_id}/services/nws-forecast")
async def start_nws(
    project_id: UUID,
    body: NwsForecastIn,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    project = await accessible_project(db, project_id, user, require_edit=True)
    if body.refreshLayerId is not None:
        layer = await db.get(ProjectLayer, body.refreshLayerId)
        if (
            layer is None
            or layer.project_id != project.id
            or not (layer.layer_key or "").startswith(nws_forecast.LAYER_KEY_PREFIX)
        ):
            raise HTTPException(status_code=404, detail="That forecast layer is not on this project")
    job_id = nws_forecast.start_nws_forecast(
        project.id,
        spacing_km=body.spacingKm,
        max_points=body.maxPoints,
        title=body.title,
        refresh_layer_id=body.refreshLayerId,
    )
    return {"jobId": job_id}


@router.get("/{project_id}/services/nws-forecast/{job_id}")
async def nws_job(
    project_id: UUID,
    job_id: str,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    await accessible_project(db, project_id, user, require_edit=True)
    job = nws_forecast.job_snapshot(job_id)
    if job is None or job.get("projectId") != str(project_id):
        raise HTTPException(status_code=404, detail="That forecast job is no longer available")
    payload = {
        "jobId": job["id"],
        "status": job["status"],
        "phase": job["phase"],
        "message": job["message"],
        "startedAt": job.get("startedAt"),
        "layerId": job.get("layerId"),
        "layerTitle": job.get("layerTitle"),
        "rows": job.get("rows") or 0,
        "points": job.get("points") or 0,
        "hours": job.get("hours") or nws_forecast.FORECAST_HOURS,
        "fetchedAt": job.get("fetchedAt"),
        "error": job.get("error"),
    }
    layer_id = job.get("layerId")
    if job["status"] == "done" and layer_id:
        from app.routers.projects import project_layers_to_out

        layer = await db.get(ProjectLayer, UUID(layer_id))
        if layer is not None and layer.project_id == project_id:
            outs = await project_layers_to_out(db, [layer])
            if outs:
                payload["layer"] = outs[0].model_dump(mode="json")
    return payload
