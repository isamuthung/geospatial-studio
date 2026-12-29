"""Search AI API — create/process runs, export point layers, detailed research."""

from __future__ import annotations

from typing import Any
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user
from app.db import get_db
from app.models import User
from app.routers.projects import _owned_project, project_layers_to_out
from app.services import search_ai as search_ai_svc
from app.services.usage.context import usage_scope
from app.services.docs_ai_bundle import UniquenessState, bundle_webpage
from app.services.docs_ai_assist import maybe_normalize_bundle_with_ai

router = APIRouter(prefix="/projects/{project_id}/search-ai", tags=["search-ai"])


class SearchAiCreateBody(BaseModel):
    rows: list[dict[str, Any]] = Field(..., min_length=1, max_length=500)
    config: dict[str, Any] = Field(default_factory=dict)


class SearchAiExportBody(BaseModel):
    title: str = Field(default="Search AI Points", max_length=300)
    minTier: str = Field(default="all")


class SearchAiDetailBody(BaseModel):
    rowIndex: int = Field(..., ge=0)
    folderId: str | None = None


class SearchAiSuggestBody(BaseModel):
    columns: list[str] = Field(..., min_length=1, max_length=80)
    samples: list[dict[str, Any]] = Field(default_factory=list, max_length=5)


class SearchAiLocateItem(BaseModel):
    id: str = Field(..., min_length=1, max_length=120)
    query: str = Field(..., min_length=1, max_length=400)


class SearchAiLocateBody(BaseModel):
    items: list[SearchAiLocateItem] = Field(..., min_length=1, max_length=80)
    preferNominatim: bool = False


@router.get("/geocode-status")
async def search_ai_geocode_status(
    project_id: UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    """Quick probe so UI/ops can see which Places stack is live."""
    await _owned_project(db, project_id, user)
    from app.config import get_settings

    settings = get_settings()
    key = bool((settings.google_places_api_key or "").strip())
    return {
        "version": search_ai_svc.GEOCODE_VERSION,
        "placesKeyPresent": key,
    }


@router.post("/locate")
async def search_ai_locate(
    project_id: UUID,
    body: SearchAiLocateBody,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    """Geocode name/address strings for Dataset AI Column → Locate."""
    project = await _owned_project(db, project_id, user)
    async with usage_scope(db, user, project=project, surface="sheets.locate"):
        results = await search_ai_svc.locate_queries(
            db,
            project=project,
            items=[{"id": it.id, "query": it.query} for it in body.items],
            prefer_nominatim=bool(body.preferNominatim),
        )
    located = sum(1 for r in results if r.get("ok"))
    return {
        "results": results,
        "located": located,
        "total": len(results),
        "cap": search_ai_svc.LOCATE_CAP,
        "geocodeVersion": search_ai_svc.GEOCODE_VERSION,
    }


@router.post("/suggest-fields")
async def suggest_search_ai_fields(
    project_id: UUID,
    body: SearchAiSuggestBody,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    """OpenAI (or heuristic) field map + which columns to include in Places queries."""
    project = await _owned_project(db, project_id, user)
    async with usage_scope(db, user, project=project, surface="search.package"):
        return await search_ai_svc.suggest_search_package(body.columns, body.samples)


@router.post("/runs")
async def create_search_ai_run(
    project_id: UUID,
    body: SearchAiCreateBody,
    background: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    project = await _owned_project(db, project_id, user)
    method = str((body.config or {}).get("method") or "").strip()
    if method == "general_search":
        raise HTTPException(
            status_code=410,
            detail="Use Research.",
        )
    run = await search_ai_svc.create_run(
        db,
        project_id=project.id,
        owner_id=user.id,
        rows=body.rows,
        config=body.config or {},
    )
    run_id = run.id

    async def _bg() -> None:
        from app.db import SessionLocal

        async with SessionLocal() as session:
            await search_ai_svc.process_run(session, run_id)

    # Prefer create_task so processing isn't tied to response teardown quirks.
    try:
        import asyncio

        asyncio.get_running_loop().create_task(_bg())
    except RuntimeError:
        background.add_task(_bg)
    return {
        "id": str(run.id),
        "status": run.status,
        "rowCount": run.row_count,
        "geocodeVersion": search_ai_svc.GEOCODE_VERSION,
    }


@router.get("/runs/{run_id}")
async def get_search_ai_run(
    project_id: UUID,
    run_id: UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    await _owned_project(db, project_id, user)
    run = await search_ai_svc.get_run(db, run_id, project_id)
    return search_ai_svc.run_to_out(run)


@router.post("/runs/{run_id}/process")
async def process_search_ai_run(
    project_id: UUID,
    run_id: UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    """Synchronous process (small batches / retry). Prefer background create."""
    await _owned_project(db, project_id, user)
    run = await search_ai_svc.get_run(db, run_id, project_id)
    if run.owner_id != user.id and True:
        pass
    run = await search_ai_svc.process_run(db, run_id)
    return search_ai_svc.run_to_out(run)


@router.post("/runs/{run_id}/pause")
async def pause_search_ai_run(
    project_id: UUID,
    run_id: UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    await _owned_project(db, project_id, user)
    run = await search_ai_svc.pause_run(db, run_id, project_id)
    return search_ai_svc.run_to_out(run)


@router.post("/runs/{run_id}/resume")
async def resume_search_ai_run(
    project_id: UUID,
    run_id: UUID,
    background: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    await _owned_project(db, project_id, user)
    run = await search_ai_svc.resume_run(db, run_id, project_id)
    if run.status != "running":
        return search_ai_svc.run_to_out(run)

    async def _bg() -> None:
        from app.db import SessionLocal

        async with SessionLocal() as session:
            await search_ai_svc.process_run(session, run_id)

    try:
        import asyncio

        asyncio.get_running_loop().create_task(_bg())
    except RuntimeError:
        background.add_task(_bg)
    return search_ai_svc.run_to_out(run)


@router.post("/runs/{run_id}/export")
async def export_search_ai_run(
    project_id: UUID,
    run_id: UUID,
    body: SearchAiExportBody,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    await _owned_project(db, project_id, user)
    min_tier = body.minTier if body.minTier in {"high", "medium", "all"} else "all"
    layer = await search_ai_svc.export_point_layer(
        db,
        project_id=project_id,
        run_id=run_id,
        title=body.title,
        min_tier=min_tier,
    )
    outs = await project_layers_to_out(db, [layer])
    return {"layer": outs[0].model_dump(mode="json")}


@router.post("/runs/{run_id}/detail")
async def detail_search_ai_row(
    project_id: UUID,
    run_id: UUID,
    body: SearchAiDetailBody,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    """Detailed Info: web search → HTML bundle extract for one High/Medium row."""
    await _owned_project(db, project_id, user)
    run = await search_ai_svc.get_run(db, run_id, project_id)
    row = next((r for r in (run.rows or []) if r.row_index == body.rowIndex), None)
    if not row:
        raise HTTPException(status_code=404, detail="Row not found")
    if row.tier not in {"high", "medium"}:
        raise HTTPException(
            status_code=400,
            detail="Detailed Info is available for High/Medium confidence rows only",
        )
    query = row.query or ""
    packed = await search_ai_svc.detail_web_hits(query, limit=3, include_answer=True)
    hits = packed.get("hits") or []
    answer = packed.get("answer")
    if not hits:
        # Fallback: use chosen label as a single search-less note bundle
        title = query or "Search AI Detail"
        return {
            "bundle": {
                "id": f"sai-{run_id.hex[:8]}-{body.rowIndex}",
                "title": title,
                "pageUrl": None,
                "blocks": [
                    {
                        "type": "paragraph",
                        "text": (
                            "No web search provider configured (set TAVILY_API_KEY), "
                            f"or no results for “{query}”. Chosen location: "
                            f"{(row.chosen or {}).get('label') or '—'}"
                        ),
                    }
                ],
                "extractVersion": 12,
            },
            "hits": [],
            "folderId": body.folderId,
        }

    uniqueness = UniquenessState()
    primary = hits[0]
    try:
        bundled, uniqueness = await bundle_webpage(
            primary["url"],
            source_id=f"sai-{body.rowIndex}",
            bundle_id=f"sai-{run_id.hex[:8]}-{body.rowIndex}",
            uniqueness=uniqueness,
        )
        bundled = await maybe_normalize_bundle_with_ai(bundled)
    except Exception as exc:  # noqa: BLE001
        bundled = {
            "id": f"sai-{run_id.hex[:8]}-{body.rowIndex}",
            "title": primary.get("title") or query,
            "pageUrl": primary.get("url"),
            "blocks": [
                {
                    "type": "paragraph",
                    "text": primary.get("snippet")
                    or f"Could not extract page ({exc}).",
                }
            ],
            "extractVersion": 12,
        }

    # Prefer Tavily answer, else stitch snippets
    summary = (answer or "").strip()
    if not summary:
        summary = " ".join(h.get("snippet") or "" for h in hits).strip()
    if summary and isinstance(bundled, dict):
        blocks = list(bundled.get("blocks") or [])
        blocks.insert(
            0,
            {
                "type": "paragraph",
                "text": summary[:600] + ("…" if len(summary) > 600 else ""),
            },
        )
        # Append source links for human verification
        link_lines = [
            f"• {h.get('title') or h.get('url')}: {h.get('url')}"
            for h in hits
            if h.get("url")
        ]
        if link_lines:
            blocks.insert(
                1,
                {
                    "type": "paragraph",
                    "text": "Sources:\n" + "\n".join(link_lines),
                },
            )
        bundled["blocks"] = blocks
        if not bundled.get("title"):
            bundled["title"] = primary.get("title") or query

    row.detail_bundle_id = str(bundled.get("id") or "")
    await db.commit()
    return {"bundle": bundled, "hits": hits, "answer": answer, "folderId": body.folderId}
