"""Dataset AI Find metrics — wrap Search AI general-search runs."""

from __future__ import annotations

from typing import Any
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from app.services import search_ai as search_ai_svc

FIND_CAP = 20
FIND_TEST_ROWS = 5


def map_answers_to_find_fields(evidence: dict[str, Any] | None) -> dict[str, Any]:
    """Turn intel `answers[]` into fieldId → {status, value, url, title, excerpt}."""
    ev = evidence if isinstance(evidence, dict) else {}
    raw = ev.get("answers") if isinstance(ev.get("answers"), list) else []
    out: dict[str, Any] = {}
    for item in raw:
        if not isinstance(item, dict):
            continue
        field_id = str(item.get("questionId") or "").strip()
        if not field_id:
            continue
        status = str(item.get("status") or "unknown").strip().lower()
        if status == "not_applicable":
            status = "unknown"
        if status not in ("answered", "unknown", "unsupported"):
            status = "unknown"
        answer = str(item.get("answer") or "").strip()
        if status == "answered" and not answer:
            status = "unknown"
        cites = item.get("citations") if isinstance(item.get("citations"), list) else []
        first: dict[str, Any] = next((c for c in cites if isinstance(c, dict)), {})
        url = str(first.get("url") or "").strip()
        title = str(first.get("label") or first.get("title") or "").strip()
        out[field_id] = {
            "status": status,
            "value": answer if status == "answered" else None,
            "url": url or None,
            "title": title or None,
            "excerpt": answer[:500] if answer else None,
        }
    return out


def find_run_to_out(run: Any) -> dict[str, Any]:
    payload = search_ai_svc.run_to_out(run)
    rows_out: list[dict[str, Any]] = []
    for r in payload.get("rows") or []:
        if not isinstance(r, dict):
            continue
        source = r.get("source") if isinstance(r.get("source"), dict) else {}
        row_id = str(source.get("_rowId") or source.get("rowId") or "").strip()
        evidence = r.get("evidence") if isinstance(r.get("evidence"), dict) else {}
        rows_out.append(
            {
                "rowId": row_id,
                "status": r.get("status"),
                "query": r.get("query") or "",
                "fields": map_answers_to_find_fields(evidence),
            }
        )
    return {
        "id": payload.get("id"),
        "status": payload.get("status"),
        "rowCount": payload.get("rowCount"),
        "doneCount": payload.get("doneCount"),
        "errorMessage": payload.get("errorMessage"),
        "cap": FIND_CAP,
        "rows": rows_out,
    }


async def create_find_run(
    db: AsyncSession,
    *,
    project_id: UUID,
    owner_id: UUID,
    rows: list[dict[str, Any]],
    questions: list[dict[str, Any]],
    effort: str,
) -> Any:
    if not rows:
        raise HTTPException(status_code=400, detail="No rows to find")
    if len(rows) > FIND_CAP:
        raise HTTPException(
            status_code=400,
            detail=f"Find cap is {FIND_CAP} rows per run.",
        )
    qs: list[dict[str, str]] = []
    for q in questions:
        if not isinstance(q, dict):
            continue
        text = str(q.get("text") or q.get("question") or "").strip()
        qid = str(q.get("id") or "").strip()
        if not text or not qid:
            continue
        kind = str(q.get("kind") or "metric").strip().lower()
        if kind not in ("fact", "metric"):
            kind = "metric"
        qs.append({"id": qid, "text": text[:280], "kind": kind})
    if not qs:
        raise HTTPException(status_code=400, detail="Add at least one Find metric question")

    effort_id = effort.strip().lower() if isinstance(effort, str) else "standard"
    if effort_id not in ("quick", "standard", "deep"):
        effort_id = "standard"

    packed_rows: list[dict[str, Any]] = []
    for src in rows:
        if not isinstance(src, dict):
            continue
        row_id = str(src.get("id") or src.get("_rowId") or "").strip()
        name = str(src.get("name") or "").strip()
        if not row_id or not name:
            continue
        packed_rows.append(
            {
                "_rowId": row_id,
                "name": name[:400],
                "city": str(src.get("city") or "").strip()[:120],
                "state": str(src.get("state") or "").strip()[:80],
            }
        )
    if not packed_rows:
        raise HTTPException(status_code=400, detail="Each row needs an id and name")

    config = {
        "method": "general_search",
        "intelligencePipeline": "v1",
        "researchEffort": effort_id,
        "researchQuestions": qs,
        "fieldMap": {"name": "name", "city": "city", "state": "state"},
        "queryColumns": ["name", "city", "state"],
        "purpose": "find_metrics",
    }
    return await search_ai_svc.create_run(
        db,
        project_id=project_id,
        owner_id=owner_id,
        rows=packed_rows,
        config=config,
    )
