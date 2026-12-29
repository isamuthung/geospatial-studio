"""Orchestrate multi-provider research discovery.

Strategy:
1. Plan generalized queries (agency / docs / facets — not topic hardcodes).
2. Fan out across available providers (Exa + Tavily) in parallel.
3. Merge by URL; rank with authority + document boost + provider score.
4. If still thin, cascade: retry remaining provider with the primary query.
"""

from __future__ import annotations

import asyncio
import logging
from typing import Any

from app.services.web_search.providers_exa import exa_available, exa_search
from app.services.web_search.providers_tavily import tavily_available, tavily_search
from app.services.web_search.query_plan import plan_research_queries, plan_single_facet_query
from app.services.web_search.rank import (
    authority_score,
    diversify_by_host,
    document_boost,
    homepage_penalty,
    query_relevance,
)
from app.services.web_search.types import WebHit, WebSearchResult

logger = logging.getLogger(__name__)


def _url_key(url: str) -> str:
    return (url or "").strip().lower().rstrip("/")


def _merge_hits(buckets: list[list[WebHit]]) -> list[WebHit]:
    best: dict[str, WebHit] = {}
    for bucket in buckets:
        for hit in bucket:
            key = _url_key(hit.url)
            if not key:
                continue
            prev = best.get(key)
            if prev is None or hit.score > prev.score:
                # Preserve both providers in meta when colliding.
                if prev is not None and prev.provider != hit.provider:
                    hit.meta = {
                        **(hit.meta or {}),
                        "alsoFrom": prev.provider,
                        "prevScore": prev.score,
                    }
                best[key] = hit
    return list(best.values())


def _rank_hits(
    hits: list[WebHit],
    *,
    question: str,
    prefer_documents: bool,
    prefer_gov: bool = True,
) -> list[WebHit]:
    ranked: list[tuple[float, WebHit]] = []
    for h in hits:
        auth, reasons = authority_score(h.url, h.title)
        doc = document_boost(h.url)
        if prefer_documents:
            doc *= 1.35
        rel = query_relevance(question, h.title, h.snippet, h.url)
        home = homepage_penalty(h.url)
        # Provider prior: Exa slightly preferred for semantic research.
        prior = 0.06 if h.provider == "exa" else 0.0
        if h.meta.get("alsoFrom"):
            prior += 0.08  # seen by multiple providers
        if prefer_gov:
            # Civic bias on, but query fit still beats a mute homepage.
            final = (
                0.28 * float(h.score or 0)
                + 0.24 * auth
                + 0.12 * doc
                + 0.36 * rel
                + prior
                - home
            )
        else:
            # Google-like: query fit first; authority is a light tie-break.
            final = (
                0.38 * float(h.score or 0)
                + 0.08 * auth
                + 0.12 * doc
                + 0.42 * rel
                + prior
                - home
            )
        h.meta = {
            **(h.meta or {}),
            "authorityReasons": reasons,
            "queryRelevance": rel,
            "finalScore": final,
            "preferGov": prefer_gov,
        }
        ranked.append((final, h))
    ranked.sort(key=lambda t: t[0], reverse=True)
    return [h for _, h in ranked]


async def discover_web_sources(
    question: str,
    *,
    limit: int = 10,
    intent: str = "research",
    depth: str = "auto",
    single_query: bool = False,
    prefer_gov: bool = True,
    prefer_pdfs: bool = False,
) -> WebSearchResult:
    """Discover credible web sources for Collect / Research AI Web Search.

    single_query=True: search the topic as-is (used for already-planned facets).
    depth=deep: Exa type=deep (hard facets only; costlier).
    """
    _ = intent
    if single_query and question.strip():
        plan = plan_single_facet_query(
            question, prefer_gov=prefer_gov, prefer_pdfs=prefer_pdfs
        )
    else:
        plan = plan_research_queries(
            question,
            max_queries=4,
            prefer_gov=prefer_gov,
            prefer_pdfs=prefer_pdfs,
        )
    if not plan.queries:
        return WebSearchResult(trace={"error": "empty-question"})

    use_exa = exa_available()
    use_tavily = tavily_available()
    if not use_exa and not use_tavily:
        return WebSearchResult(
            queries=plan.queries,
            trace={"error": "no-providers", "hint": "Set EXA_API_KEY and/or TAVILY_API_KEY"},
        )

    exa_type = "deep" if (depth or "").strip().lower() == "deep" else "auto"
    nq = max(1, len(plan.queries))
    # Pull a wider pool than we return so ranking can drop homepages / off-topic.
    per_query = max(6, min(12, int(limit) if single_query else (limit // nq) + 4))
    tasks: list[Any] = []
    task_meta: list[tuple[str, str]] = []  # (provider, query)

    for q, domains in zip(plan.queries, plan.domain_filters):
        if use_exa:
            tasks.append(
                exa_search(
                    q,
                    limit=per_query,
                    include_domains=domains,
                    search_type=exa_type,
                )
            )
            task_meta.append(("exa", q))
        if use_tavily:
            tasks.append(
                tavily_search(
                    q,
                    limit=per_query,
                    search_depth="advanced",
                    include_domains=domains,
                )
            )
            task_meta.append(("tavily", q))

    results = await asyncio.gather(*tasks, return_exceptions=True)
    buckets: list[list[WebHit]] = []
    providers_used: set[str] = set()
    call_trace: list[dict[str, Any]] = []

    for (prov, q), res in zip(task_meta, results):
        if isinstance(res, Exception):
            logger.warning("web_search %s failed: %s", prov, res)
            call_trace.append({"provider": prov, "query": q, "ok": False, "error": str(res)})
            continue
        hits = res if isinstance(res, list) else []
        call_trace.append(
            {
                "provider": prov,
                "query": q,
                "ok": True,
                "count": len(hits),
                "depth": exa_type if prov == "exa" else "advanced",
            }
        )
        if hits:
            providers_used.add(prov)
            buckets.append(hits)

    merged = _merge_hits(buckets)

    # Cascade: if one provider yielded nothing useful, retry primary query alone.
    if len(merged) < max(3, limit // 3):
        primary = plan.queries[0]
        if use_exa and "exa" not in providers_used:
            extra = await exa_search(
                primary, limit=limit, search_type="auto"
            )
            if extra:
                providers_used.add("exa")
                buckets.append(extra)
                merged = _merge_hits(buckets)
        if use_tavily and "tavily" not in providers_used:
            extra = await tavily_search(primary, limit=limit, search_depth="advanced")
            if extra:
                providers_used.add("tavily")
                buckets.append(extra)
                merged = _merge_hits(buckets)

    ranked = _rank_hits(
        merged,
        question=question,
        prefer_documents=plan.prefer_documents or prefer_pdfs,
        prefer_gov=prefer_gov,
    )
    top = diversify_by_host(
        ranked,
        max(1, min(40, int(limit))),
        max_per_host=2 if prefer_gov else 4,
    )

    return WebSearchResult(
        hits=top,
        providers_used=sorted(providers_used),
        queries=plan.queries,
        trace={
            "calls": call_trace,
            "preferDocuments": plan.prefer_documents or prefer_pdfs,
            "preferGov": prefer_gov,
            "preferPdfs": prefer_pdfs,
            "merged": len(merged),
            "returned": len(top),
            "depth": exa_type,
            "singleQuery": single_query,
        },
    )
