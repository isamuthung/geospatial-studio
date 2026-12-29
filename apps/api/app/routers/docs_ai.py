"""Docs AI Traverse + Bundle API."""

from __future__ import annotations

from typing import Any
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user
from app.db import get_db
from app.models import User
from app.services.usage.context import usage_scope
from app.services.citation_meta import (
    enrich_citation_with_crossref,
    extract_html_citation,
    extract_pdf_citation,
)
from app.services.docs_ai_assist import maybe_normalize_bundle_with_ai
from app.services.docs_ai_bundle import (
    UniquenessState,
    bundle_webpage,
    pdf_passthrough_bundle,
)
from app.services.docs_ai_fetch import assert_url_safe_for_fetch, fetch_pdf, fetch_url, looks_like_pdf_url
from app.services.docs_ai_pdf import extract_pdf_passages, pdf_text_bundle
from app.services.docs_ai_traverse import (
    POLICY_SEED,
    fetch_result_is_pdf,
    reroll_from_seeds,
    traverse_seed,
)

router = APIRouter(prefix="/docs-ai", tags=["docs-ai"])


class TraverseRequest(BaseModel):
    seedUrl: str = Field(..., min_length=3, max_length=2048)
    intent: str | None = Field(default=None, max_length=500)


class RerollRequest(BaseModel):
    seedUrls: list[str] = Field(..., min_length=1, max_length=20)
    excludeUrls: list[str] = Field(default_factory=list, max_length=800)
    intent: str | None = Field(default=None, max_length=500)


class RecommendRequest(BaseModel):
    """Research Discover only. Sources Collect AI is retired."""

    topic: str = Field(..., min_length=1, max_length=500)
    count: int = Field(default=6, ge=3, le=20)
    # research = open-ended Research AI Web Search (no facility framing).
    intent: str | None = Field(default=None, max_length=32)
    # auto | deep — Exa search type for research intent (deep = hard facets).
    depth: str | None = Field(default="auto", max_length=16)
    # When true, search topic as a single query (facet already planned client-side).
    singleQuery: bool = False
    preferGov: bool = True
    preferPdfs: bool = False
    projectId: UUID | None = None


class BundleItemIn(BaseModel):
    sourceId: str
    kind: str = "webpage"
    title: str = "Source"
    pageUrl: str | None = None
    uploadFileId: str | None = None


class BundleRequest(BaseModel):
    items: list[BundleItemIn] = Field(..., min_length=1, max_length=40)
    bundlePdfs: bool = False
    uniqueness: dict[str, Any] | None = None


class CitationMetaRequest(BaseModel):
    url: str = Field(..., min_length=8, max_length=2048)


def _leads_payload(leads: list[Any]) -> list[dict[str, Any]]:
    return [
        {
            "url": L.url,
            "finalUrl": L.final_url,
            "title": L.title,
            "kind": L.kind,
            "score": round(L.score, 2),
            "chrome": L.chrome,
            "hub": L.hub,
        }
        for L in leads
    ]


@router.get("/pdf")
async def docs_ai_pdf(
    url: str = Query(..., min_length=3, max_length=2048),
    user: User = Depends(get_current_user),
) -> Response:
    """Proxy a remote PDF for the Source AI native viewer (SSRF-safe)."""
    _ = user
    try:
        result = await fetch_pdf(url)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"PDF fetch failed: {exc}") from exc
    return Response(
        content=result.body,
        media_type="application/pdf",
        headers={
            "Cache-Control": "private, max-age=300",
            "X-Final-Url": result.final_url[:512],
        },
    )


@router.post("/traverse")
async def docs_ai_traverse(
    body: TraverseRequest,
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    _ = user
    try:
        assert_url_safe_for_fetch(body.seedUrl)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    try:
        result, leads = await traverse_seed(body.seedUrl, intent=body.intent)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Fetch failed: {exc}") from exc

    seed_kind = "pdf" if fetch_result_is_pdf(result) else "webpage"
    empty_reason = None
    if not leads:
        if result.status_code >= 400:
            empty_reason = "fetch-failed"
        else:
            empty_reason = "no-links"

    return {
        "seedUrl": result.request_url,
        "finalUrl": result.final_url,
        "pageTitle": None,
        "statusCode": result.status_code,
        "seedKind": seed_kind,
        "emptyReason": empty_reason,
        "ranking": "body-richness-v1",
        "extractVersion": 9,
        "candidates": _leads_payload(leads),
    }


@router.post("/recommend")
async def docs_ai_recommend(
    body: RecommendRequest,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    """Research Discover (Exa + Tavily). Sources Collect AI is gone — 410."""
    topic = body.topic.strip()
    if not topic:
        raise HTTPException(status_code=400, detail="Topic required for Discover")
    intent = (body.intent or "").strip().lower()
    if intent != "research":
        raise HTTPException(
            status_code=410,
            detail="Sources is a library. Use Research Discover.",
        )
    surface = "research.discover"
    async with usage_scope(db, user, project_id=body.projectId, surface=surface):
        query_meta = topic
        providers_meta: list[str] = []
        trace_meta: dict[str, Any] = {}
        try:
            want = int(body.count)
            from app.services.web_search import discover_web_sources

            discovered = await discover_web_sources(
                topic,
                limit=want,
                intent="research",
                depth=(body.depth or "auto"),
                single_query=bool(body.singleQuery),
                prefer_gov=body.preferGov is not False,
                prefer_pdfs=bool(body.preferPdfs),
            )
            query_meta = " | ".join(discovered.queries) if discovered.queries else topic
            providers_meta = list(discovered.providers_used)
            trace_meta = dict(discovered.trace or {})
            if discovered.trace.get("error") == "no-providers":
                raise HTTPException(
                    status_code=503,
                    detail=(
                        "No web search providers configured — set EXA_API_KEY "
                        "and/or TAVILY_API_KEY"
                    ),
                )
            hits = [
                {
                    "url": h.url,
                    "title": h.title,
                    "snippet": h.snippet,
                    "score": float((h.meta or {}).get("finalScore", h.score) or 0),
                    "provider": h.provider,
                    "published": str((h.meta or {}).get("published") or "").strip() or None,
                }
                for h in discovered.hits
            ]
        except HTTPException:
            raise
        except Exception as exc:  # noqa: BLE001
            raise HTTPException(status_code=502, detail=f"Discover failed: {exc}") from exc

        if not isinstance(hits, list):
            hits = []
        # URL-dedupe preserving order.
        deduped: list[dict[str, Any]] = []
        seen_urls: set[str] = set()
        for item in hits:
            if not isinstance(item, dict):
                continue
            url = str(item.get("url") or "").strip()
            if not url:
                continue
            key = url.lower().rstrip("/")
            if key in seen_urls:
                continue
            seen_urls.add(key)
            deduped.append(item)
            if len(deduped) >= want:
                break
        hits = deduped

        candidates: list[dict[str, Any]] = []
        for i, item in enumerate(hits):
            if not isinstance(item, dict):
                continue
            url = str(item.get("url") or "").strip()
            if not url:
                continue
            title = str(item.get("title") or url).strip() or url
            raw_score = item.get("score")
            score = (
                float(raw_score)
                if isinstance(raw_score, (int, float))
                else max(0.0, 1.0 - (i * 0.05))
            )
            kind = "pdf" if ".pdf" in url.lower() else "webpage"
            candidates.append(
                {
                    "url": url,
                    "finalUrl": url,
                    "title": title[:240],
                    "kind": kind,
                    "score": round(min(1.0, score), 2),
                    "chrome": False,
                    "hub": False,
                    "provider": str(item.get("provider") or "") or None,
                    "snippet": (str(item.get("snippet") or "").strip()[:400] or None),
                    "published": (
                        str(item.get("published") or item.get("published_date") or "").strip()
                        or None
                    ),
                }
            )
        return {
            "topic": topic,
            "query": query_meta,
            "count": len(candidates),
            "candidates": candidates,
            "providers": providers_meta,
            "trace": trace_meta,
        }


@router.post("/reroll")
async def docs_ai_reroll(
    body: RerollRequest,
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    """Expand Selected webpages one layer: replace Candidates with new leads."""
    _ = user
    if not body.seedUrls:
        raise HTTPException(status_code=400, detail="Select at least one webpage to Re-Roll")
    try:
        result = await reroll_from_seeds(
            body.seedUrls,
            exclude_urls=body.excludeUrls,
            intent=body.intent,
            policy=POLICY_SEED,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Re-Roll failed: {exc}") from exc

    return {
        "candidates": _leads_payload(result.candidates),
        "seedsOk": result.seeds_ok,
        "seedsFailed": result.seeds_failed,
        "seedsSkipped": result.seeds_skipped,
        "policy": POLICY_SEED.name,
    }


@router.post("/bundle")
async def docs_ai_bundle(
    body: BundleRequest,
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    _ = user
    uniqueness = UniquenessState.from_dict(body.uniqueness)
    bundles: list[dict[str, Any]] = []

    for item in body.items:
        bundle_id = f"bun-{uuid4().hex[:10]}"
        kind = (item.kind or "webpage").lower()
        if kind in {"pdf", "document"}:
            if not item.pageUrl:
                bundles.append(
                    pdf_passthrough_bundle(
                        source_id=item.sourceId,
                        bundle_id=bundle_id,
                        title=item.title,
                        page_url=None,
                    )
                )
                continue
            if not body.bundlePdfs:
                bundles.append(
                    pdf_passthrough_bundle(
                        source_id=item.sourceId,
                        bundle_id=bundle_id,
                        title=item.title,
                        page_url=item.pageUrl,
                    )
                )
                continue
            try:
                fetched = await fetch_pdf(item.pageUrl)
                passages = extract_pdf_passages(fetched.body)
            except Exception as exc:  # noqa: BLE001
                passthrough = pdf_passthrough_bundle(
                    source_id=item.sourceId,
                    bundle_id=bundle_id,
                    title=item.title,
                    page_url=item.pageUrl,
                )
                passthrough["error"] = (
                    f"PDF fetch/extract failed ({exc}). Viewer still works."
                )
                bundles.append(passthrough)
                continue
            if passages:
                cite = extract_pdf_citation(
                    fetched.body,
                    page_url=fetched.final_url or item.pageUrl,
                    fallback_title=item.title,
                )
                if cite.get("doi"):
                    cite = await enrich_citation_with_crossref(cite)
                bundles.append(
                    pdf_text_bundle(
                        source_id=item.sourceId,
                        bundle_id=bundle_id,
                        title=item.title or item.pageUrl,
                        page_url=fetched.final_url or item.pageUrl,
                        passages=passages,
                        citation=cite,
                    )
                )
            else:
                passthrough = pdf_passthrough_bundle(
                    source_id=item.sourceId,
                    bundle_id=bundle_id,
                    title=item.title,
                    page_url=fetched.final_url or item.pageUrl,
                )
                passthrough["error"] = (
                    "No extractable PDF text (likely scanned). Open in the viewer."
                )
                bundles.append(passthrough)
            continue

        url = (item.pageUrl or "").strip()
        if not url:
            bundles.append(
                {
                    "id": bundle_id,
                    "sourceId": item.sourceId,
                    "title": item.title,
                    "pageUrl": None,
                    "blocks": [],
                    "media": [],
                    "references": [],
                    "status": "error",
                    "error": "Missing page URL",
                }
            )
            continue
        try:
            assert_url_safe_for_fetch(url)
            bun, uniqueness = await bundle_webpage(
                url,
                source_id=item.sourceId,
                bundle_id=bundle_id,
                uniqueness=uniqueness,
            )
            bun = await maybe_normalize_bundle_with_ai(bun)
            bundles.append(bun)
        except ValueError as exc:
            bundles.append(
                {
                    "id": bundle_id,
                    "sourceId": item.sourceId,
                    "title": item.title,
                    "pageUrl": url,
                    "blocks": [],
                    "media": [],
                    "references": [],
                    "status": "error",
                    "error": str(exc),
                }
            )
        except Exception as exc:
            bundles.append(
                {
                    "id": bundle_id,
                    "sourceId": item.sourceId,
                    "title": item.title,
                    "pageUrl": url,
                    "blocks": [],
                    "media": [],
                    "references": [],
                    "status": "error",
                    "error": f"Bundle failed: {exc}"[:240],
                }
            )

    return {
        "bundles": bundles,
        "uniqueness": uniqueness.to_dict(),
    }


@router.post("/citation-meta")
async def docs_ai_citation_meta(
    body: CitationMetaRequest,
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    """Look up author / year / site / title for a URL (HTML meta, PDF, Crossref DOI)."""
    _ = user
    url = body.url.strip()
    try:
        assert_url_safe_for_fetch(url)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    looks_pdf = looks_like_pdf_url(url)
    try:
        if looks_pdf:
            fetched = await fetch_pdf(url)
            meta = extract_pdf_citation(
                fetched.body,
                page_url=fetched.final_url or url,
            )
            final = fetched.final_url or url
        else:
            result = await fetch_url(url)
            if result.status_code >= 400:
                raise HTTPException(
                    status_code=502,
                    detail=f"Could not fetch that page (HTTP {result.status_code}).",
                )
            if fetch_result_is_pdf(result):
                fetched = await fetch_pdf(result.final_url or url)
                meta = extract_pdf_citation(
                    fetched.body,
                    page_url=fetched.final_url or result.final_url,
                )
                final = fetched.final_url or result.final_url
            else:
                meta = extract_html_citation(
                    result.text or "",
                    page_url=result.final_url or url,
                )
                final = result.final_url or url
    except HTTPException:
        raise
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(
            status_code=502,
            detail=f"Could not read source details ({exc}).",
        ) from exc

    if meta.get("doi"):
        meta = await enrich_citation_with_crossref(meta)
    meta["url"] = final
    return meta

