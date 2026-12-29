"""Research AI ask routes."""

from __future__ import annotations

from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user
from app.db import get_db
from app.models import User
from app.routers.projects import _owned_project
from app.services.research_ask import ask_over_bundles
from app.services.research_intent import (
    classify_research_intent,
    research_turn,
    reply_without_sources,
)
from app.services.research_plan import plan_research_subqueries
from app.services.usage.context import usage_scope

router = APIRouter(
    prefix="/projects/{project_id}/research-ai",
    tags=["research-ai"],
)


class AskSourceIn(BaseModel):
    bundleId: str = Field(..., min_length=1, max_length=128)
    title: str = Field(default="Bundle", max_length=300)
    url: str | None = Field(default=None, max_length=2048)
    text: str = Field(..., min_length=1, max_length=80_000)
    mediaKind: str | None = Field(default=None, max_length=32)


class AskHistoryIn(BaseModel):
    role: str = Field(..., max_length=16)
    content: str = Field(..., max_length=2500)


class AskRequest(BaseModel):
    question: str = Field(..., min_length=1, max_length=4000)
    mode: str = Field(default="web", max_length=32)
    sources: list[AskSourceIn] = Field(default_factory=list, max_length=300)
    # Optional per-facet digests for a merge / research-report pass.
    priorFindings: list[dict[str, str]] | None = Field(default=None, max_length=8)
    # Follow-up turns used to stuff chatbot context here — Research AI
    # no longer sends thread memory; extra questions are independent Discovers.
    history: list[AskHistoryIn] = Field(default_factory=list, max_length=6)
    # report = long-form briefing; digest = short facet stub (legacy);
    # source_notes = read one source; section = write a facet from notes;
    # source_brief = one-paragraph starter summary; source_qa = focused follow-up;
    # chat = conversational turn (no Bundles required).
    style: str = Field(default="answer", max_length=32)


class PlanRequest(BaseModel):
    question: str = Field(..., min_length=1, max_length=4000)


class TurnMessageIn(BaseModel):
    role: str = Field(..., max_length=16)
    content: str = Field(..., max_length=4000)


class TurnRequest(BaseModel):
    question: str = Field(..., min_length=1, max_length=4000)
    history: list[TurnMessageIn] = Field(default_factory=list, max_length=8)


@router.post("/plan")
async def research_ai_plan(
    project_id: UUID,
    body: PlanRequest,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    """Break a multi-part prompt into focused web-search sub-queries."""
    project = await _owned_project(db, project_id, user)
    async with usage_scope(db, user, project=project, surface="research.plan"):
        return await plan_research_subqueries(body.question)


@router.post("/turn")
async def research_ai_turn(
    project_id: UUID,
    body: TurnRequest,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    """Identity / refuse only. Research questions Discover on the client."""
    project = await _owned_project(db, project_id, user)
    # Extra questions in a chat are independent Discovers — ignore prior turns.
    async with usage_scope(db, user, project=project, surface="research.intent"):
        return await research_turn(body.question)


@router.post("/ask")
async def research_ai_ask(
    project_id: UUID,
    body: AskRequest,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    project = await _owned_project(db, project_id, user)
    # Ask is always passage RAG; collect modes (web/bundles) are client-side.
    # Accept legacy general/extensive + new labels during migrate.
    if body.mode not in ("bundles", "web", "general", "extensive"):
        raise HTTPException(status_code=400, detail="Invalid mode")
    async with usage_scope(db, user, project=project, surface="research.ask"):
        style = (
            body.style
            if body.style
            in (
                "answer",
                "report",
                "digest",
                "source_notes",
                "section",
                "source_brief",
                "source_qa",
                "chat",
            )
            else "answer"
        )
        # Grounded single-source / map-reduce styles — never reroute to chat.
        # source_qa is a close reading of one document (page-split passages).
        if style in (
            "source_notes",
            "section",
            "report",
            "digest",
            "source_brief",
            "source_qa",
        ):
            if not body.sources:
                raise HTTPException(status_code=400, detail="Sources required")
            mode = "extensive" if body.mode == "extensive" else "general"
            return await ask_over_bundles(
                question=body.question,
                mode=mode,
                sources=[s.model_dump() for s in body.sources],
                prior_findings=body.priorFindings,
                history=[m.model_dump() for m in body.history],
                style=style,
            )
        if style == "chat":
            return await reply_without_sources(body.question, "chat")
        # Grounded Ask: if Bundles are present, answer from them (NotebookLM).
        # Do not re-classify — /turn already decided this is a search turn.
        if not body.sources:
            intent = await classify_research_intent(body.question)
            if intent in ("chat", "refuse"):
                return await reply_without_sources(body.question, intent)
            raise HTTPException(
                status_code=400,
                detail="Sources required unless this is a chat turn",
            )
        mode = "extensive" if body.mode == "extensive" else "general"
        return await ask_over_bundles(
            question=body.question,
            mode=mode,
            sources=[s.model_dump() for s in body.sources],
            prior_findings=body.priorFindings,
            history=[m.model_dump() for m in body.history],
            style=style,
        )
