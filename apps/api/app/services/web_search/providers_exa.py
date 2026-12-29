"""Exa search provider — semantic discovery for research / gov / docs."""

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


async def exa_search(
    query: str,
    *,
    limit: int = 8,
    include_domains: list[str] | None = None,
    search_type: str = "auto",
) -> list[WebHit]:
    settings = get_settings()
    key = (getattr(settings, "exa_api_key", None) or "").strip()
    if not key or not query.strip():
        return []
    try:
        await assert_provider_enabled("exa")
        await require_credits("search.web", estimate=1)
    except ProviderDisabled:
        raise

    # deep is slower/costlier — only used for hard research facets.
    st = (search_type or "auto").strip().lower()
    if st not in ("auto", "fast", "instant", "deep", "deep-lite"):
        st = "auto"
    timeout = 90.0 if st.startswith("deep") else 45.0
    link_extras = 8 if st.startswith("deep") else 5

    body: dict[str, Any] = {
        "query": query.strip(),
        "type": st,
        "numResults": max(1, min(25, int(limit))),
        "contents": {
            "highlights": True,
            "extras": {"links": link_extras},
        },
    }
    domains = [d.strip() for d in (include_domains or []) if d and d.strip()]
    if domains:
        body["includeDomains"] = domains[:40]

    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            res = await client.post(
                "https://api.exa.ai/search",
                headers={
                    "Authorization": f"Bearer {key}",
                    "Content-Type": "application/json",
                    "Accept": "application/json",
                },
                json=body,
            )
        if res.status_code != 200:
            if domains:
                body.pop("includeDomains", None)
                async with httpx.AsyncClient(timeout=timeout) as client:
                    res = await client.post(
                        "https://api.exa.ai/search",
                        headers={
                            "Authorization": f"Bearer {key}",
                            "Content-Type": "application/json",
                            "Accept": "application/json",
                        },
                        json=body,
                    )
            # deep sometimes unavailable on plan — fall back to auto once.
            if res.status_code != 200 and st.startswith("deep"):
                body["type"] = "auto"
                async with httpx.AsyncClient(timeout=45.0) as client:
                    res = await client.post(
                        "https://api.exa.ai/search",
                        headers={
                            "Authorization": f"Bearer {key}",
                            "Content-Type": "application/json",
                            "Accept": "application/json",
                        },
                        json=body,
                    )
            if res.status_code != 200:
                await record_event(
                    "search.web", "exa", units=0, ok=False, meta={"http": res.status_code}
                )
                return []
        data = res.json()
    except ProviderDisabled:
        raise
    except Exception:  # noqa: BLE001
        await record_event("search.web", "exa", units=0, ok=False, meta={"error": "network"})
        return []

    results = data.get("results") if isinstance(data, dict) else None
    if not isinstance(results, list):
        return []

    out: list[WebHit] = []
    seen: set[str] = set()

    def add(url: str, title: str, snippet: str, score: float, meta: dict[str, Any]) -> None:
        key_u = url.lower().rstrip("/")
        if not url or key_u in seen:
            return
        seen.add(key_u)
        out.append(
            WebHit(
                url=url,
                title=title or url,
                snippet=(snippet or "")[:800],
                provider="exa",
                score=score,
                meta=meta,
            )
        )

    for i, item in enumerate(results):
        if not isinstance(item, dict):
            continue
        url = str(item.get("url") or item.get("id") or "").strip()
        if not url:
            continue
        title = str(item.get("title") or url).strip() or url
        highlights = item.get("highlights")
        snippet = ""
        if isinstance(highlights, list) and highlights:
            snippet = " ".join(str(h) for h in highlights[:3] if h)
        elif isinstance(item.get("text"), str):
            snippet = item["text"][:800]
        raw_score = item.get("score")
        score = float(raw_score) if isinstance(raw_score, (int, float)) else max(
            0.0, 1.0 - i * 0.04
        )
        published = str(
            item.get("publishedDate") or item.get("published") or ""
        ).strip()
        add(
            url,
            title,
            snippet,
            score,
            {"exaIndex": i, **({"published": published} if published else {})},
        )

        # Promote linked PDFs / docs from the page (Traverse-lite via Exa extras).
        extras = item.get("extras") if isinstance(item.get("extras"), dict) else {}
        links = extras.get("links") if isinstance(extras, dict) else None
        if isinstance(links, list):
            for link in links[:5]:
                href = str(link).strip() if not isinstance(link, dict) else str(
                    link.get("url") or link.get("href") or ""
                ).strip()
                if not href:
                    continue
                low = href.lower()
                if not (
                    low.endswith(".pdf")
                    or ".pdf?" in low
                    or "/document" in low
                    or "/publication" in low
                    or "/report" in low
                ):
                    continue
                add(
                    href,
                    title_from_url(href),
                    f"Linked from {title}",
                    score * 0.95 + 0.05,
                    {"exaLinkedFrom": url},
                )

    trimmed = out[: max(limit * 2, limit)]
    await record_event("search.web", "exa", units=1, ok=True, meta={"hits": len(trimmed)})
    return trimmed


def title_from_url(url: str) -> str:
    try:
        from urllib.parse import unquote, urlparse

        path = unquote(urlparse(url).path or "")
        name = path.rstrip("/").split("/")[-1] or url
        return name.replace("-", " ").replace("_", " ")[:180]
    except Exception:  # noqa: BLE001
        return url


def exa_available() -> bool:
    settings = get_settings()
    return bool((getattr(settings, "exa_api_key", None) or "").strip())
