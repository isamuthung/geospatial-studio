"""Generalized authority + document URL ranking for research discovery.

Not topic-specific (no CHP / wastewater hardcodes). Prefer civic TLDs,
known agency hosts when the query names them, document-like URLs, and
hits whose title/snippet actually mention the asked terms.
"""

from __future__ import annotations

import re
from collections import Counter
from urllib.parse import urlparse

from app.services.web_search.types import WebHit

# Soft allowlist tips — used for scoring, not hard filters.
_AUTHORITY_HOST_TIPS = (
    "epa.gov",
    "cdc.gov",
    "usgs.gov",
    "usda.gov",
    "noaa.gov",
    "energy.gov",
    "dot.gov",
    "nih.gov",
    "nasa.gov",
    "nist.gov",
    "who.int",
    "oecd.org",
    "worldbank.org",
    "un.org",
)

_DOC_PATH_HINTS = (
    "/document",
    "/documents",
    "/publication",
    "/publications",
    "/report",
    "/reports",
    "/pdf",
    "/download",
    "/files/",
    "/media/",
    "/asset",
)


def host_of(url: str) -> str:
    try:
        return (urlparse(url).hostname or "").lower()
    except Exception:  # noqa: BLE001
        return ""


def authority_score(url: str, title: str = "") -> tuple[float, list[str]]:
    """Return (0..1 score, reasons). Higher = more credible for research."""
    host = host_of(url)
    reasons: list[str] = []
    score = 0.35
    if not host:
        return 0.1, ["no-host"]

    if host.endswith(".gov") or ".gov." in host:
        score += 0.35
        reasons.append("gov-tld")
    elif host.endswith(".edu") or ".edu." in host:
        score += 0.28
        reasons.append("edu-tld")
    elif host.endswith(".mil"):
        score += 0.3
        reasons.append("mil-tld")
    elif host.endswith(".org"):
        score += 0.08
        reasons.append("org-tld")

    for tip in _AUTHORITY_HOST_TIPS:
        if host == tip or host.endswith("." + tip):
            score += 0.12
            reasons.append(f"authority-host:{tip}")
            break

    path = ""
    try:
        path = (urlparse(url).path or "").lower()
    except Exception:  # noqa: BLE001
        path = ""

    if path.endswith(".pdf") or ".pdf?" in url.lower():
        score += 0.14
        reasons.append("pdf")
    elif any(h in path for h in _DOC_PATH_HINTS):
        score += 0.08
        reasons.append("doc-path")

    title_l = (title or "").lower()
    if any(w in title_l for w in ("report", "guidance", "technical", "fact sheet", "manual")):
        score += 0.05
        reasons.append("title-doc")

    return min(1.0, score), reasons


def document_boost(url: str) -> float:
    u = (url or "").lower()
    if u.endswith(".pdf") or ".pdf?" in u:
        return 0.2
    path = ""
    try:
        path = (urlparse(url).path or "").lower()
    except Exception:  # noqa: BLE001
        path = ""
    if any(h in path for h in _DOC_PATH_HINTS):
        return 0.1
    return 0.0


_STOP = frozenset(
    {
        "the",
        "and",
        "for",
        "are",
        "was",
        "were",
        "with",
        "from",
        "that",
        "this",
        "what",
        "when",
        "where",
        "which",
        "about",
        "into",
        "over",
        "your",
        "find",
        "look",
        "search",
        "research",
        "sources",
        "source",
        "official",
        "information",
        "please",
        "give",
        "need",
        "want",
        "some",
        "more",
        "than",
        "then",
        "them",
        "they",
        "have",
        "does",
        "how",
        "why",
        "who",
        "any",
        "all",
        "can",
        "you",
    }
)

_WORD_RE = re.compile(r"[a-z0-9]{3,}")

_HOME_PATHS = frozenset({"", "/", "/index.html", "/index.htm", "/home", "/en", "/en/"})


def query_tokens(question: str) -> set[str]:
    return {w for w in _WORD_RE.findall((question or "").lower()) if w not in _STOP}


def query_relevance(question: str, title: str = "", snippet: str = "", url: str = "") -> float:
    """Fraction of query terms that appear in title, snippet, or URL path."""
    toks = query_tokens(question)
    if not toks:
        return 0.35
    blob = f"{title or ''} {snippet or ''} {url or ''}".lower()
    hits = sum(1 for t in toks if t in blob)
    return hits / len(toks)


def homepage_penalty(url: str) -> float:
    """Agency homepages rank high on TLD but are usually not the document."""
    try:
        path = (urlparse(url).path or "").lower().rstrip("/")
        if path in _HOME_PATHS or path == "":
            return 0.22
        parts = [p for p in path.split("/") if p]
        if len(parts) <= 1 and not path.endswith(".pdf"):
            return 0.08
    except Exception:  # noqa: BLE001
        return 0.0
    return 0.0


def diversify_by_host(
    hits: list[WebHit],
    limit: int,
    *,
    max_per_host: int = 2,
) -> list[WebHit]:
    """Keep ranking order but cap how many URLs share a host."""
    want = max(1, int(limit))
    picked: list[WebHit] = []
    counts: Counter[str] = Counter()
    deferred: list[WebHit] = []
    for h in hits:
        host = host_of(h.url) or "_"
        if counts[host] < max_per_host:
            picked.append(h)
            counts[host] += 1
        else:
            deferred.append(h)
        if len(picked) >= want:
            return picked
    for h in deferred:
        picked.append(h)
        if len(picked) >= want:
            break
    return picked
