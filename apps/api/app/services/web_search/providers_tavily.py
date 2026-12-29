"""Tavily search provider."""

from __future__ import annotations

from typing import Any

import httpx

from app.config import get_settings
from app.services.web_search.types import WebHit
from app.services.usage.ledger import (
    ProviderDisabled,
    assert_provider_enabled,
    record_event,
    require_credits,
)


async def tavily_search(
    query: str,
    *,
    limit: int = 8,
    search_depth: str = "advanced",
    include_domains: list[str] | None = None,
) -> list[WebHit]:
    settings = get_settings()
    key = (getattr(settings, "tavily_api_key", None) or "").strip()
    if not key or not query.strip():
        return []
    try:
        await assert_provider_enabled("tavily")
        await require_credits("search.web", estimate=1)
    except ProviderDisabled:
        raise
    depth = search_depth if search_depth in ("basic", "advanced") else "basic"
    payload: dict[str, Any] = {
        "api_key": key,
        "query": query.strip(),
        "search_depth": depth,
        "max_results": max(1, min(20, int(limit))),
        "include_answer": False,
    }
    domains = [d.strip() for d in (include_domains or []) if d and d.strip()]
    if domains:
        payload["include_domains"] = domains[:20]
    try:
        async with httpx.AsyncClient(timeout=45.0) as client:
            res = await client.post("https://api.tavily.com/search", json=payload)
        if res.status_code != 200:
            # Domain filter sometimes too tight — retry open.
            if domains:
                payload.pop("include_domains", None)
                async with httpx.AsyncClient(timeout=45.0) as client:
                    res = await client.post(
                        "https://api.tavily.com/search", json=payload
                    )
            if res.status_code != 200:
                await record_event(
                    "search.web", "tavily", units=0, ok=False, meta={"http": res.status_code}
                )
                return []
        data = res.json()
    except ProviderDisabled:
        raise
    except Exception:  # noqa: BLE001
        await record_event("search.web", "tavily", units=0, ok=False, meta={"error": "network"})
        return []

    results = data.get("results") if isinstance(data, dict) else None
    if not isinstance(results, list):
        return []
    out: list[WebHit] = []
    for i, item in enumerate(results[:limit]):
        if not isinstance(item, dict):
            continue
        url = str(item.get("url") or "").strip()
        if not url:
            continue
        title = str(item.get("title") or url).strip() or url
        snippet = str(item.get("content") or "").strip()
        raw_score = item.get("score")
        score = float(raw_score) if isinstance(raw_score, (int, float)) else max(
            0.0, 1.0 - i * 0.05
        )
        published = str(item.get("published_date") or item.get("published") or "").strip()
        out.append(
            WebHit(
                url=url,
                title=title,
                snippet=snippet[:800],
                provider="tavily",
                score=score,
                meta={"published": published} if published else {},
            )
        )
    await record_event("search.web", "tavily", units=1, ok=True, meta={"hits": len(out)})
    return out


def tavily_available() -> bool:
    settings = get_settings()
    return bool((getattr(settings, "tavily_api_key", None) or "").strip())
