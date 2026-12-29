"""Search AI General Search — authoritative intelligence pipeline (v1).

Discover (Tavily) → fetch/extract (Docs AI) → expand (one-hop Traverse) →
rank (authority + entity relevance) → ground (OpenAI cites only evidence) →
cite (ranked references + structured answers).

Call from process_general_search_row when config.intelligencePipeline == "v1".
Legacy path stays in search_ai.process_general_search_row for rollback.
"""

from __future__ import annotations

import json
import re
import time
from typing import Any
from urllib.parse import urlparse
from uuid import UUID

import httpx

from app.config import get_settings
from app.models import SearchAiRow
from app.services.docs_ai_bundle import UniquenessState, bundle_webpage
from app.services.llm import chat_completions
from app.services.usage.ledger import (
    ProviderDisabled,
    record_event,
    require_credits,
    assert_provider_enabled,
)
from app.services.docs_ai_traverse import (
    TraverseLead,
    TraversePolicy,
    traverse_seed,
)
from app.services.search_ai import (
    _looks_like_pdf_url,
    _significant_tokens,
    build_general_search_query,
    detail_web_hits,
    general_search_entity_match,
)

# Cost / latency gates — overridden per researchEffort (quick | standard | deep)
MAX_TAVILY_CALLS = 2
MAX_HTML_EXTRACTS = 2
MAX_TRAVERSE_SEEDS = 1
MAX_HOP_BUNDLES = 2
ROW_BUDGET_SEC = 75.0

# Effort profiles control browse depth, not just prompts.
# sentences = max selected evidence sentences kept for the dossier.
_EFFORT_PROFILES: dict[str, dict[str, Any]] = {
    "quick": {
        "id": "quick",
        "tavilyCalls": 1,
        "searchDepth": "basic",
        "seedExtracts": 1,
        "traverseSeeds": 0,
        "hopExtracts": 0,
        "budgetSec": 55.0,
        "maxSentences": 48,
        "overviewWords": "80–140",
        "questionSearch": False,
    },
    "standard": {
        "id": "standard",
        "tavilyCalls": 2,
        "searchDepth": "advanced",
        "seedExtracts": 2,
        "traverseSeeds": 1,
        "hopExtracts": 3,
        "budgetSec": 110.0,
        "maxSentences": 120,
        "overviewWords": "120–220",
        "questionSearch": True,
    },
    "deep": {
        "id": "deep",
        "tavilyCalls": 3,
        "searchDepth": "advanced",
        "seedExtracts": 4,
        "traverseSeeds": 2,
        "hopExtracts": 6,
        "budgetSec": 220.0,
        "maxSentences": 240,
        "overviewWords": "160–280",
        "questionSearch": True,
    },
}


def parse_research_effort(raw: Any) -> dict[str, Any]:
    key = str(raw or "standard").strip().lower()
    if key not in _EFFORT_PROFILES:
        key = "standard"
    return dict(_EFFORT_PROFILES[key])

# Prefer civic / environmental / authority domains when available.
_AUTHORITY_DOMAIN_HINTS = (
    "epa.gov",
    "cdc.gov",
    "usgs.gov",
    "usda.gov",
    "ca.gov",
    "ny.gov",
    "tx.gov",
    "wa.gov",
    "or.gov",
    "az.gov",
    "nv.gov",
    "noaa.gov",
    "frs.",
    "echo.epa",
    "envirofacts",
    "waterboards",
)

_UTILITY_HINTS = (
    "utility",
    "utilities",
    "sanitation",
    "waterdistrict",
    "water-district",
    "sewer",
    "wastewater",
    "municip",
    "publicworks",
    "cityof",
    "countyof",
)

_LOW_AUTHORITY_HINTS = (
    "pinterest.",
    "facebook.",
    "twitter.",
    "x.com",
    "instagram.",
    "tiktok.",
    "yelp.",
    "tripadvisor.",
    "reddit.",
    "quora.",
    "fandom.",
    "imdb.",
    "rottentomatoes.",
)

_GOV_PREFER_DOMAINS = [
    "epa.gov",
    "cdc.gov",
    "usgs.gov",
    "usda.gov",
    "noaa.gov",
    "energy.gov",
    "dot.gov",
]

# Soft domain floor for hop inclusion
AUTHORITY_FLOOR = 35.0

_HOP_POLICY = TraversePolicy(
    name="search_ai_hop",
    drop_chrome_webpages=True,
    content_only=False,
    min_score=40.0,
    max_leads=16,
)


def score_source_authority(
    url: str,
    title: str = "",
) -> dict[str, Any]:
    """Domain / title authority tier for ranking sources."""
    host = (urlparse(url or "").netloc or "").lower()
    if host.startswith("www."):
        host = host[4:]
    path = (urlparse(url or "").path or "").lower()
    title_l = (title or "").lower()
    score = 40.0
    reasons: list[str] = []
    tier = "medium"

    if any(h in host for h in _LOW_AUTHORITY_HINTS):
        return {
            "tier": "low",
            "score": 8.0,
            "reasons": ["social-or-review-site"],
        }

    if host.endswith(".gov") or ".gov." in host:
        score += 50
        reasons.append("gov-tld")
        tier = "high"
    if host.endswith(".edu"):
        score += 28
        reasons.append("edu-tld")
        if tier != "high":
            tier = "high"
    if host.endswith(".org"):
        score += 10
        reasons.append("org-tld")

    for tip in _AUTHORITY_DOMAIN_HINTS:
        if tip in host:
            score += 18
            reasons.append(f"authority-host:{tip}")
            tier = "high"
            break

    blob = f"{host} {path} {title_l}"
    if any(h in blob for h in _UTILITY_HINTS):
        score += 14
        reasons.append("utility-cue")
        if tier == "medium":
            tier = "high"

    if "wikipedia.org" in host:
        score += 6
        reasons.append("wikipedia")
        tier = "medium" if tier == "low" else tier

    if any(x in host for x in ("blogspot.", "wordpress.com", "medium.com", "wixsite.")):
        score -= 18
        reasons.append("personal-blog")
        if score < 25:
            tier = "low"

    if _looks_like_pdf_url(url):
        score += 4
        reasons.append("pdf-document")

    score = max(0.0, min(100.0, score))
    if score >= 70:
        tier = "high"
    elif score >= 40:
        tier = "medium" if tier != "high" else tier
    else:
        tier = "low"
    return {"tier": tier, "score": round(score, 1), "reasons": reasons}


def rank_hits(
    hits: list[dict[str, Any]],
    *,
    entity_name: str,
    place_bits: list[str] | None = None,
) -> list[dict[str, Any]]:
    """Composite rank: authority + entity/place token match + non-PDF preference."""
    name_tokens = _significant_tokens(entity_name)
    place_tokens = _significant_tokens(" ".join(place_bits or []))
    ranked: list[dict[str, Any]] = []
    for h in hits:
        url = str(h.get("url") or "").strip()
        title = str(h.get("title") or "").strip()
        snippet = str(h.get("snippet") or "").strip()
        if not url:
            continue
        auth = score_source_authority(url, title)
        blob = f"{title} {snippet} {url}".lower()
        ent = sum(1 for t in name_tokens if t in blob)
        place = sum(1 for t in place_tokens if t in blob)
        rel = ent * 12.0 + place * 6.0
        if name_tokens and ent == 0:
            rel -= 20.0
        pdf_pen = -12.0 if _looks_like_pdf_url(url) else 8.0
        composite = float(auth["score"]) + rel + pdf_pen
        ranked.append(
            {
                **h,
                "url": url,
                "title": title or url,
                "snippet": snippet,
                "authorityTier": auth["tier"],
                "authorityScore": auth["score"],
                "authorityReasons": auth["reasons"],
                "entityHits": ent,
                "score": round(composite, 1),
                "role": h.get("role") or "seed",
            }
        )
    ranked.sort(
        key=lambda r: (
            float(r.get("score") or 0),
            0 if r.get("authorityTier") == "high" else 1,
            0 if not _looks_like_pdf_url(str(r.get("url") or "")) else 1,
        ),
        reverse=True,
    )
    # de-dupe by URL
    seen: set[str] = set()
    out: list[dict[str, Any]] = []
    for r in ranked:
        u = str(r["url"]).rstrip("/").lower()
        if u in seen:
            continue
        seen.add(u)
        out.append(r)
    return out


def _authority_label(tier: str) -> str:
    t = (tier or "medium").lower()
    if t == "high":
        return "gov"
    if t == "low":
        return "low"
    return "mid"


def high_authority_count(ranked: list[dict[str, Any]]) -> int:
    return sum(1 for r in ranked if r.get("authorityTier") == "high")


async def detail_web_hits_domains(
    query: str,
    *,
    limit: int = 5,
    include_domains: list[str] | None = None,
    include_answer: bool = True,
    search_depth: str = "advanced",
    answer_char_limit: int = 2500,
) -> dict[str, Any]:
    """Tavily search with optional include_domains bias."""
    settings = get_settings()
    key = (getattr(settings, "tavily_api_key", None) or "").strip()
    empty: dict[str, Any] = {"hits": [], "answer": None}
    if not key or not query.strip():
        return empty
    try:
        await assert_provider_enabled("tavily")
        await require_credits("search.web", estimate=1)
    except ProviderDisabled:
        raise
    depth = search_depth if search_depth in ("basic", "advanced") else "basic"
    body: dict[str, Any] = {
        "api_key": key,
        "query": query,
        "search_depth": depth,
        "max_results": limit,
        "include_answer": include_answer,
    }
    if include_domains:
        body["include_domains"] = include_domains[:20]
    try:
        async with httpx.AsyncClient(timeout=45.0) as client:
            res = await client.post("https://api.tavily.com/search", json=body)
        if res.status_code != 200:
            # Fall back without domain filter
            if include_domains:
                return await detail_web_hits(
                    query,
                    limit=limit,
                    include_answer=include_answer,
                    search_depth=search_depth,
                    answer_char_limit=answer_char_limit,
                )
            return empty
        data = res.json()
    except Exception:  # noqa: BLE001
        return empty
    results = data.get("results") if isinstance(data, dict) else None
    if not isinstance(results, list):
        return empty
    out: list[dict[str, str]] = []
    for item in results[:limit]:
        if not isinstance(item, dict):
            continue
        url = str(item.get("url") or "").strip()
        title = str(item.get("title") or url).strip()
        snippet = str(item.get("content") or "").strip()
        if url:
            out.append({"url": url, "title": title, "snippet": snippet[:800]})
    answer = None
    if include_answer and isinstance(data, dict):
        raw_ans = data.get("answer")
        if isinstance(raw_ans, str) and raw_ans.strip():
            lim = max(400, min(4000, int(answer_char_limit or 1200)))
            answer = raw_ans.strip()[:lim]
    await record_event("search.web", "tavily", units=1, ok=True, meta={"hits": len(out)})
    return {"hits": out, "answer": answer}


def parse_research_questions(raw: Any) -> list[dict[str, str]]:
    """Normalize research questions from run config."""
    if not isinstance(raw, list):
        return []
    out: list[dict[str, str]] = []
    for i, item in enumerate(raw):
        if not isinstance(item, dict):
            continue
        text = str(item.get("text") or "").strip()
        if not text or len(text) > 280:
            continue
        if re.fullmatch(r"[\W_]+", text):
            continue
        qid = str(item.get("id") or f"q{i + 1}").strip() or f"q{i + 1}"
        kind = str(item.get("kind") or "fact").strip().lower()
        if kind not in ("fact", "metric"):
            kind = "fact"
        out.append({"id": qid, "text": text, "kind": kind})
    return out[:20]


def build_query_with_domain(
    source: dict[str, Any],
    field_map: dict[str, Any],
    *,
    query_columns: list[str] | None = None,
    domain_context: str | None = None,
) -> tuple[str, str, list[str]]:
    """Build entity query with optional freeform domain/topic bias."""
    return build_general_search_query(
        source,
        field_map,
        query_columns=query_columns,
        domain_context=domain_context,
    )


def _paragraphs_from_bundle(bundle: dict[str, Any], *, max_chars: int = 2800) -> str:
    parts: list[str] = []
    total = 0
    for b in bundle.get("blocks") or []:
        if not isinstance(b, dict):
            continue
        t = b.get("type")
        if t == "paragraph":
            text = str(b.get("text") or "").strip()
        elif t == "heading":
            text = str(b.get("text") or "").strip()
            if text:
                text = f"## {text}"
        elif t == "list":
            items = b.get("items") or []
            text = "; ".join(str(i) for i in items if i)[:800]
        else:
            continue
        if not text:
            continue
        if total + len(text) > max_chars:
            remain = max_chars - total
            if remain > 80:
                parts.append(text[:remain] + "…")
            break
        parts.append(text)
        total += len(text)
    return "\n\n".join(parts)


async def _extract_pages(
    urls: list[str],
    *,
    bundle_prefix: str,
    max_n: int,
) -> tuple[list[dict[str, Any]], int]:
    """Fetch + extract HTML pages; returns (extracts, count).

    Each extract includes prose text, full Docs AI bundle (for figures/media),
    and optional media list for fact-sheet inclusion.
    """
    uniq = UniquenessState()
    extracts: list[dict[str, Any]] = []
    done = 0
    for i, url in enumerate(urls[:max_n]):
        if _looks_like_pdf_url(url):
            continue
        try:
            bid = f"{bundle_prefix}-ex{i}"
            bun, uniq = await bundle_webpage(
                url,
                source_id=bid,
                bundle_id=bid,
                uniqueness=uniq,
            )
            done += 1
            if not isinstance(bun, dict):
                continue
            status = str(bun.get("status") or "")
            if status != "ready":
                continue
            prose = _paragraphs_from_bundle(bun)
            if len(prose) < 80:
                continue
            figures: list[dict[str, Any]] = []
            for b in bun.get("blocks") or []:
                if isinstance(b, dict) and b.get("type") == "figure" and b.get("src"):
                    figures.append(
                        {
                            "type": "figure",
                            "src": str(b.get("src")),
                            "alt": str(b.get("alt") or "")[:200],
                            "caption": str(b.get("caption") or "")[:300],
                        }
                    )
            media = list(bun.get("media") or []) if isinstance(bun.get("media"), list) else []
            extracts.append(
                {
                    "url": str(bun.get("pageUrl") or url),
                    "title": str(bun.get("title") or url)[:200],
                    "text": prose,
                    "bundle": bun,
                    "figures": figures[:8],
                    "media": media[:8],
                    "role": "extract",
                }
            )
        except Exception:  # noqa: BLE001
            done += 1
            continue
    return extracts, done


async def _hop_leads(
    seed_url: str,
    *,
    intent: str,
) -> list[TraverseLead]:
    try:
        # No body-richness probes — those add up to 12 extra full-page fetches
        # per hop and stall batch runs for minutes.
        _fr, leads = await traverse_seed(
            seed_url,
            intent=intent or None,
            policy=_HOP_POLICY,
            probe_richness=False,
        )
        return leads
    except Exception:  # noqa: BLE001
        return []


async def synthesize_answers(
    *,
    name: str,
    questions: list[dict[str, str]],
    evidence_text: str,
    ranked_sources: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Structured per-question answers grounded only in evidence."""
    if not questions:
        return []
    settings = get_settings()
    src_index = []
    for i, s in enumerate(ranked_sources[:12]):
        src_index.append(
            {
                "id": f"S{i + 1}",
                "url": s.get("url"),
                "title": s.get("title"),
            }
        )
    empty_answers = [
        {
            "questionId": q["id"],
            "text": q["text"],
            "status": "unknown",
            "answer": "",
            "citations": [],
        }
        for q in questions
    ]
    if not (settings.openai_api_key or "").strip():
        # Snippet heuristic: mark unknown without inventing
        return empty_answers

    catalog = json.dumps(src_index, ensure_ascii=False)
    qlist = json.dumps(
        [{"id": q["id"], "text": q["text"], "kind": q.get("kind", "fact")} for q in questions],
        ensure_ascii=False,
    )
    prompt = (
        f"Subject: {name!r}\n"
        f"Allowed sources (cite only these ids):\n{catalog}\n\n"
        f"Evidence text:\n{evidence_text[:12000]}\n\n"
        f"Questions:\n{qlist}\n\n"
        "For each question return JSON array only (no markdown). Each item:\n"
        '{"questionId","status","answer","citeIds"}\n'
        "status must be one of: answered | unknown | not_applicable | unsupported.\n"
        "- answered: only if evidence supports a concrete answer; never invent numbers.\n"
        "- unknown: evidence does not contain the fact.\n"
        "- not_applicable: question does not apply to this entity type.\n"
        "- unsupported: question is not factual web research.\n"
        "citeIds: subset of source ids S1.. used for answered items; [] otherwise.\n"
        "answer: short plain text (≤ 40 words)."
    )
    try:
        result = await chat_completions(
            messages=[
                {
                    "role": "system",
                    "content": (
                        "You extract structured research answers only from "
                        "provided evidence. Never invent facts."
                    ),
                },
                {"role": "user", "content": prompt},
            ],
            temperature=0.1,
            max_tokens=1200,
            timeout=55.0,
        )
        content = (result.content or "").strip()
        if content.startswith("```"):
            content = re.sub(r"^```(?:json)?\s*", "", content)
            content = re.sub(r"\s*```$", "", content)
        parsed = json.loads(content)
        if not isinstance(parsed, list):
            return empty_answers
    except ProviderDisabled:
        raise
    except Exception:  # noqa: BLE001
        return empty_answers

    by_id = {str(x.get("questionId")): x for x in parsed if isinstance(x, dict)}
    id_to_src = {s["id"]: s for s in src_index}
    out: list[dict[str, Any]] = []
    for q in questions:
        raw = by_id.get(q["id"]) or {}
        status = str(raw.get("status") or "unknown").strip().lower()
        if status not in (
            "answered",
            "unknown",
            "not_applicable",
            "unsupported",
        ):
            status = "unknown"
        answer = str(raw.get("answer") or "").strip()
        if status != "answered":
            answer = ""
        cites_raw = raw.get("citeIds") or []
        citations: list[dict[str, str]] = []
        if isinstance(cites_raw, list):
            for cid in cites_raw:
                s = id_to_src.get(str(cid))
                if s and s.get("url"):
                    citations.append(
                        {
                            "url": str(s["url"]),
                            "label": str(s.get("title") or s["url"])[:200],
                        }
                    )
        out.append(
            {
                "questionId": q["id"],
                "text": q["text"],
                "status": status,
                "answer": answer[:500],
                "citations": citations[:6],
            }
        )
    # Snippet backfill: if model left a metric/fact unknown, try conservative
    # regex pulls from evidence (capacity/MGD, phone, year built) without inventing.
    return _backfill_answers_from_evidence(out, evidence_text, ranked_sources)


_CAPACITY_PATTERNS = (
    re.compile(
        r"(?:design\s+capacity|permitted\s+(?:flow|capacity)|treatment\s+capacity|"
        r"capacity\s+of|treating\s+up\s+to|treats\s+up\s+to|rated\s+(?:at|for)|"
        r"average\s+(?:dry\s+weather\s+)?flow|ADWF|MGD)\D{0,40}"
        r"(\d{1,4}(?:\.\d+)?)\s*(?:mgd|MGD|million\s+gallons)",
        re.I,
    ),
    re.compile(
        r"(\d{1,4}(?:\.\d+)?)\s*(?:mgd|MGD)\b",
        re.I,
    ),
)


def _backfill_answers_from_evidence(
    answers: list[dict[str, Any]],
    evidence_text: str,
    ranked_sources: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    if not evidence_text or not answers:
        return answers
    text = evidence_text
    first_url = ""
    first_label = ""
    for s in ranked_sources:
        u = str(s.get("url") or "").strip()
        if u:
            first_url = u
            first_label = str(s.get("title") or u)[:200]
            break
    out: list[dict[str, Any]] = []
    for a in answers:
        if a.get("status") == "answered" and str(a.get("answer") or "").strip():
            out.append(a)
            continue
        qtext = f"{a.get('text') or ''} {a.get('questionId') or ''}".lower()
        ans = dict(a)
        if any(
            k in qtext
            for k in (
                "capacity",
                "mgd",
                "permitted flow",
                "design capacity",
                "flow rate",
            )
        ):
            for pat in _CAPACITY_PATTERNS:
                m = pat.search(text)
                if not m:
                    continue
                val = m.group(1)
                # Prefer patterns that include context (first pattern has group 1 = number)
                snippet = m.group(0).strip()
                if len(snippet) > 120:
                    snippet = f"{val} MGD"
                else:
                    # Normalize to short answer
                    if re.search(r"mgd", snippet, re.I):
                        snippet = re.sub(r"\s+", " ", snippet).strip()
                        if not re.search(r"\d", snippet[:3]):
                            snippet = f"{val} MGD (from sources)"
                    else:
                        snippet = f"{val} MGD"
                ans["status"] = "answered"
                ans["answer"] = snippet[:200]
                if first_url and not ans.get("citations"):
                    ans["citations"] = [{"url": first_url, "label": first_label}]
                break
        out.append(ans)
    return out


def _superscript_n(n: int) -> str:
    """Unicode superscript digits for footnote markers."""
    table = str.maketrans("0123456789", "⁰¹²³⁴⁵⁶⁷⁸⁹")
    return str(max(1, int(n))).translate(table)


def _source_catalog(ranked_sources: list[dict[str, Any]], *, limit: int = 10) -> list[dict[str, str]]:
    """Stable S1.. ids for grounding + citation. Prefer higher-ranked (authoritative)."""
    out: list[dict[str, str]] = []
    for s in ranked_sources[:limit]:
        url = str(s.get("url") or "").strip()
        if not url:
            continue
        tier = str(s.get("authorityTier") or "medium")
        title = str(s.get("title") or url).strip() or url
        out.append(
            {
                "id": f"S{len(out) + 1}",
                "url": url,
                "title": title[:200],
                "authorityTier": tier,
            }
        )
    return out


_CITE_TOKEN_RE = re.compile(r"\[(S\d+)\]", re.I)
_SENTENCE_SPLIT_RE = re.compile(r"(?<=[.!?])\s+(?=[A-Z0-9\"'“(])")
_NOISE_SENT_RE = re.compile(
    r"cookie|subscribe|sign[\s-]?in|log[\s-]?in|privacy policy|terms of use|"
    r"javascript|enable cookies|click here|all rights reserved|newsletter|"
    r"share on|follow us|advertisement|related articles",
    re.I,
)
_FACT_CUES_RE = re.compile(
    r"\b(mgd|MGD|million gallons|NPDES|permit|capacity|treats?|treatment|"
    r"operates?|operator|owned|facility|plant|wwtp|flow|effluent|"
    r"constructed|built|expanded|population|customers|gallons|"
    r"secondary|primary|tertiary|reuse|recycled|biosolids)\b",
    re.I,
)


def split_sentences(text: str) -> list[str]:
    raw = re.sub(r"\s+", " ", (text or "").strip())
    if not raw:
        return []
    parts = _SENTENCE_SPLIT_RE.split(raw)
    out: list[str] = []
    for p in parts:
        s = p.strip()
        if not s:
            continue
        # Re-split overlong blobs on semicolons.
        if len(s) > 420:
            for sub in re.split(r";\s+", s):
                sub = sub.strip()
                if sub:
                    out.append(sub)
        else:
            out.append(s)
    return out


def score_sentence_judgment(
    sentence: str,
    *,
    entity_tokens: set[str],
    place_bits: list[str],
    authority_score: float,
) -> dict[str, Any]:
    """Judge one sentence: keepable fact unit or discard.

    Returns score components + keep flag (researcher-style gate).
    """
    s = (sentence or "").strip()
    reasons: list[str] = []
    if len(s) < 42 or len(s) > 480:
        return {"keep": False, "score": 0.0, "reasons": ["length"]}
    if _NOISE_SENT_RE.search(s):
        return {"keep": False, "score": 0.0, "reasons": ["noise"]}
    # Too many links / emails → junk
    if s.count("http") > 1 or s.count("@") > 0 and "www." in s.lower():
        return {"keep": False, "score": 0.0, "reasons": ["link_spam"]}

    tokens = set(_significant_tokens(s))
    ent_hit = len(tokens & entity_tokens)
    place_hit = 0
    sl = s.lower()
    for p in place_bits or []:
        if p and len(p) >= 3 and p.lower() in sl:
            place_hit += 1

    fact = 1.0 if _FACT_CUES_RE.search(s) else 0.0
    digit = 1.0 if re.search(r"\d", s) else 0.0
    # Require some signal: entity, place, or domain fact cue
    if ent_hit == 0 and place_hit == 0 and fact < 1:
        return {"keep": False, "score": 0.0, "reasons": ["no_entity_or_fact"]}

    auth = max(0.0, min(100.0, float(authority_score))) / 100.0
    score = (
        35.0 * auth
        + 18.0 * min(2, ent_hit)
        + 10.0 * min(2, place_hit)
        + 22.0 * fact
        + 12.0 * digit
        + min(15.0, len(s) / 30.0)  # prefer informational length
    )
    if ent_hit:
        reasons.append("entity")
    if place_hit:
        reasons.append("place")
    if fact:
        reasons.append("fact_cue")
    if digit:
        reasons.append("numeric")
    if auth >= 0.55:
        reasons.append("authority")
    return {"keep": score >= 38.0, "score": round(score, 2), "reasons": reasons}


def harvest_evidence_sentences(
    *,
    extracts: list[dict[str, Any]],
    ranked_sources: list[dict[str, Any]],
    entity_name: str,
    place_bits: list[str] | None,
    max_sentences: int,
) -> list[dict[str, Any]]:
    """Pull and rank individual sentences as the atomic research unit."""
    entity_tokens = set(_significant_tokens(entity_name or ""))
    places = [str(p).strip() for p in (place_bits or []) if str(p).strip()]
    url_auth: dict[str, float] = {}
    for r in ranked_sources:
        u = str(r.get("url") or "").strip()
        if u:
            url_auth[u] = float(
                r.get("authorityScore")
                or r.get("score")
                or score_source_authority(u, str(r.get("title") or ""))["score"]
            )

    candidates: list[dict[str, Any]] = []
    for ex in extracts:
        url = str(ex.get("url") or "").strip()
        title = str(ex.get("title") or url)[:200]
        auth = url_auth.get(url) or float(
            score_source_authority(url, title)["score"]
        )
        for sent in split_sentences(str(ex.get("text") or "")):
            j = score_sentence_judgment(
                sent,
                entity_tokens=entity_tokens,
                place_bits=places,
                authority_score=auth,
            )
            if not j["keep"]:
                continue
            candidates.append(
                {
                    "text": sent[:500],
                    "url": url,
                    "title": title,
                    "authorityScore": auth,
                    "score": j["score"],
                    "reasons": j["reasons"],
                    "role": ex.get("role") or "extract",
                }
            )

    # Snippets from high-authority SERP that we never fully extracted
    seen_urls = {str(ex.get("url") or "") for ex in extracts}
    for r in ranked_sources[:14]:
        url = str(r.get("url") or "").strip()
        if not url or url in seen_urls:
            continue
        snip = str(r.get("snippet") or "").strip()
        if len(snip) < 50:
            continue
        auth = float(
            r.get("authorityScore")
            or r.get("score")
            or score_source_authority(url, str(r.get("title") or ""))["score"]
        )
        if auth < AUTHORITY_FLOOR:
            continue
        for sent in split_sentences(snip):
            j = score_sentence_judgment(
                sent,
                entity_tokens=entity_tokens,
                place_bits=places,
                authority_score=auth,
            )
            if not j["keep"]:
                continue
            candidates.append(
                {
                    "text": sent[:500],
                    "url": url,
                    "title": str(r.get("title") or url)[:200],
                    "authorityScore": auth,
                    "score": j["score"] * 0.85,  # snippets less trusted than extract
                    "reasons": j["reasons"] + ["snippet"],
                    "role": "snippet",
                }
            )

    # Dedupe near-identical sentences (prefix)
    candidates.sort(key=lambda x: float(x["score"]), reverse=True)
    out: list[dict[str, Any]] = []
    seen_keys: set[str] = set()
    for c in candidates:
        key = re.sub(r"\W+", " ", c["text"].lower())[:96].strip()
        if not key or key in seen_keys:
            continue
        seen_keys.add(key)
        c["id"] = f"e{len(out) + 1}"
        out.append(c)
        if len(out) >= max_sentences:
            break
    return out


def sentences_to_evidence_text(sentences: list[dict[str, Any]], *, limit: int = 160) -> str:
    lines = []
    for s in sentences[:limit]:
        lines.append(
            f"[{s.get('id')}] ({s.get('title')}) {s.get('url')}\n{s.get('text')}"
        )
    return "\n\n".join(lines)


def catalog_from_sentences_and_ranked(
    sentences: list[dict[str, Any]],
    ranked: list[dict[str, Any]],
    *,
    limit: int = 14,
) -> list[dict[str, str]]:
    """Prefer sources that contributed kept sentences, then filled by ranked."""
    ordered: list[dict[str, Any]] = []
    seen: set[str] = set()
    for s in sentences:
        u = str(s.get("url") or "").strip()
        if not u or u in seen:
            continue
        seen.add(u)
        ordered.append(
            {
                "url": u,
                "title": s.get("title") or u,
                "authorityTier": score_source_authority(u, str(s.get("title") or ""))[
                    "tier"
                ],
                "authorityScore": s.get("authorityScore"),
            }
        )
    for r in ranked:
        u = str(r.get("url") or "").strip()
        if not u or u in seen:
            continue
        seen.add(u)
        ordered.append(r)
    return _source_catalog(ordered, limit=limit)


def _url_to_source_id(catalog: list[dict[str, str]]) -> dict[str, str]:
    return {str(c["url"]): str(c["id"]) for c in catalog if c.get("url") and c.get("id")}


def collect_media_from_extracts(extracts: list[dict[str, Any]], *, limit: int = 10) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    seen: set[str] = set()
    for ex in extracts:
        for fig in list(ex.get("figures") or []) + [
            {"type": "figure", "src": m.get("src"), "alt": m.get("alt"), "caption": m.get("caption")}
            for m in (ex.get("media") or [])
            if isinstance(m, dict) and m.get("src")
        ]:
            if not isinstance(fig, dict):
                continue
            src = str(fig.get("src") or "").strip()
            if not src or src in seen:
                continue
            if src.startswith("data:"):
                continue
            seen.add(src)
            out.append(
                {
                    "type": "figure",
                    "src": src,
                    "alt": str(fig.get("alt") or ex.get("title") or "")[:200],
                    "caption": str(fig.get("caption") or ex.get("title") or "")[:300],
                    "pageUrl": ex.get("url"),
                }
            )
            if len(out) >= limit:
                return out
    return out


def _build_bundle(
    *,
    bundle_id: str,
    title: str,
    primary_url: str | None,
    overview: str,
    catalog: list[dict[str, str]],
    sentences: list[dict[str, Any]],
    media: list[dict[str, Any]],
) -> dict[str, Any]:
    """Fact-sheet bundle: overview + judged sentence list + media + Sources.

    Atomic unit is the sentence (with provenance URL). Research Q answers live
    on the Answers spreadsheet, not duplicated here.
    """
    url_to_sid = _url_to_source_id(catalog)
    # Attach [S#] to sentences for numbering, then expand overview + list.
    marked_sents: list[str] = []
    for s in sentences:
        sid = url_to_sid.get(str(s.get("url") or ""))
        body = str(s.get("text") or "").strip()
        if not body:
            continue
        if sid:
            marked_sents.append(f"{body} [{sid}]")
        else:
            marked_sents.append(body)

    id_to = {str(c["id"]).upper(): c for c in catalog if c.get("id")}
    global_id_to_n: dict[str, int] = {}
    references: list[dict[str, Any]] = []

    def _ensure_ref(sid: str) -> dict[str, Any] | None:
        sid_u = sid.upper()
        if sid_u not in id_to:
            return None
        if sid_u not in global_id_to_n:
            c = id_to[sid_u]
            n = len(references) + 1
            global_id_to_n[sid_u] = n
            references.append(
                {
                    "id": f"ref-{n}",
                    "n": n,
                    "label": (
                        f"[{n}] [{_authority_label(c.get('authorityTier') or 'medium')}] "
                        f"{c['title']}"
                    ),
                    "url": c["url"],
                    "authorityTier": c.get("authorityTier") or "medium",
                    "sourceId": sid_u,
                }
            )
        n = global_id_to_n[sid_u]
        return {"n": n, "url": id_to[sid_u]["url"], "marker": str(n)}

    def _expand_marked(marked_para: str) -> tuple[str, list[dict[str, str]]]:
        segs: list[dict[str, str]] = []
        parts: list[str] = []
        pos = 0
        for m in _CITE_TOKEN_RE.finditer(marked_para):
            before = marked_para[pos : m.start()]
            if before:
                segs.append({"text": before})
                parts.append(before)
            ref = _ensure_ref(m.group(1))
            if ref:
                segs.append({"text": ref["marker"], "href": ref["url"]})
                parts.append(ref["marker"])
            pos = m.end()
        tail = marked_para[pos:]
        if tail:
            segs.append({"text": tail})
            parts.append(tail)
        plain = "".join(parts).strip()
        if not segs and plain:
            segs = [{"text": plain}]
        return plain, segs

    blocks: list[dict[str, Any]] = [
        {"type": "heading", "level": 2, "text": "Overview"},
    ]
    overview_marked = (overview or "").strip()
    if overview_marked:
        for mp in [p.strip() for p in re.split(r"\n\s*\n+", overview_marked) if p.strip()] or [
            overview_marked
        ]:
            p_plain, p_segs = _expand_marked(mp)
            blocks.append(
                {
                    "type": "paragraph",
                    "text": p_plain[:4500],
                    "segments": p_segs or [{"text": p_plain[:4500]}],
                }
            )
    else:
        blocks.append(
            {
                "type": "paragraph",
                "text": (
                    "Limited verified sentences were recovered for this facility. "
                    "Treat the dossier as incomplete."
                ),
            }
        )

    if marked_sents:
        blocks.append(
            {
                "type": "heading",
                "level": 2,
                "text": f"Evidence ({len(marked_sents)} sentences)",
            }
        )
        items: list[str] = []
        item_segments: list[list[dict[str, str]]] = []
        for ms in marked_sents:
            plain, segs = _expand_marked(ms)
            items.append(plain[:600])
            item_segments.append(segs or [{"text": plain[:600]}])
        blocks.append(
            {
                "type": "list",
                "items": items,
                "itemSegments": item_segments,
            }
        )

    if media:
        blocks.append({"type": "heading", "level": 2, "text": "Media"})
        for fig in media[:10]:
            src = str(fig.get("src") or "")
            if not src:
                continue
            blocks.append(
                {
                    "type": "figure",
                    "src": src,
                    "alt": str(fig.get("alt") or "")[:200],
                    "caption": str(fig.get("caption") or "")[:300],
                }
            )

    # Only sources actually cited in overview/evidence (trust).
    # Ensure at least the primary page if nothing was cited.
    if not references and primary_url:
        references.append(
            {
                "id": "ref-1",
                "n": 1,
                "label": f"[1] {title}",
                "url": primary_url,
            }
        )

    return {
        "id": bundle_id,
        "sourceId": bundle_id,
        "title": title[:200],
        "pageUrl": primary_url,
        "status": "ready",
        "blocks": blocks,
        "media": [
            {
                "src": str(m.get("src")),
                "alt": str(m.get("alt") or ""),
                "caption": str(m.get("caption") or ""),
            }
            for m in media[:10]
            if m.get("src")
        ],
        "references": [
            {
                "id": str(r.get("id") or f"ref-{i + 1}"),
                "label": str(r.get("label") or r.get("url") or ""),
                "url": str(r.get("url") or ""),
            }
            for i, r in enumerate(references)
            if r.get("url")
        ],
        "extractVersion": 12,
    }


# Keep legacy name used by tests that may still reference marker expand helpers.
def materialize_cited_text(
    text: str,
    catalog: list[dict[str, str]],
) -> tuple[str, list[dict[str, str]], list[dict[str, Any]]]:
    """Expand ``[S1]`` markers → plain text, segments, ordered references."""
    id_to = {str(c["id"]).upper(): c for c in catalog if c.get("id")}
    used_order: list[str] = []
    for m in _CITE_TOKEN_RE.finditer(text or ""):
        sid = m.group(1).upper()
        if sid in id_to and sid not in used_order:
            used_order.append(sid)
    for c in catalog:
        sid = str(c.get("id") or "").upper()
        if sid and sid in id_to and sid not in used_order:
            used_order.append(sid)

    references: list[dict[str, Any]] = []
    ref_by_sid: dict[str, dict[str, Any]] = {}
    for sid in used_order:
        c = id_to[sid]
        n = len(references) + 1
        rec = {
            "id": f"ref-{n}",
            "n": n,
            "label": f"[{n}] [{_authority_label(c.get('authorityTier') or 'medium')}] {c['title']}",
            "url": c["url"],
            "authorityTier": c.get("authorityTier") or "medium",
            "sourceId": sid,
        }
        references.append(rec)
        ref_by_sid[sid] = rec

    segments: list[dict[str, str]] = []
    plain_parts: list[str] = []
    pos = 0
    for m in _CITE_TOKEN_RE.finditer(text or ""):
        before = (text or "")[pos : m.start()]
        if before:
            segments.append({"text": before})
            plain_parts.append(before)
        sid = m.group(1).upper()
        ref = ref_by_sid.get(sid)
        if ref:
            marker = str(int(ref["n"]))
            segments.append({"text": marker, "href": str(ref["url"])})
            plain_parts.append(marker)
        pos = m.end()
    tail = (text or "")[pos:]
    if tail:
        segments.append({"text": tail})
        plain_parts.append(tail)
    plain = "".join(plain_parts).strip()
    if not segments and plain:
        segments = [{"text": plain}]
    return plain, segments, references



async def synthesize_cited_summary(
    *,
    name: str,
    query: str,
    catalog: list[dict[str, str]],
    evidence_text: str,
    tavily_answer: str | None,
) -> str:
    """Multi-paragraph briefing with [S#] citation markers from allowed catalog only."""
    settings = get_settings()
    seed = (tavily_answer or "").strip()
    cat_json = json.dumps(
        [
            {
                "id": c["id"],
                "title": c.get("title"),
                "url": c.get("url"),
                "authority": c.get("authorityTier"),
            }
            for c in catalog
        ],
        ensure_ascii=False,
    )

    def _fallback() -> str:
        bits: list[str] = []
        if seed:
            bits.append(seed)
        # Attach first source id when possible so UI still shows a cite.
        suffix = f" [{catalog[0]['id']}]" if catalog else ""
        text = " ".join(bits).strip() or (evidence_text or "")[:1200]
        if text and catalog and not _CITE_TOKEN_RE.search(text):
            text = text.rstrip() + suffix
        if not text.strip():
            text = (
                f"Limited authoritative public information was found for {name!r}. "
                "Treat details as incomplete until primary sources are confirmed."
            )
        return text[:4500]

    if not catalog:
        return _fallback()
    if not (settings.openai_api_key or "").strip():
        return _fallback()

    prompt = (
        f"Subject: {name!r}\n"
        f"Search query: {query!r}\n"
        f"Allowed sources (cite ONLY these ids as [S1], [S2], … after claims):\n{cat_json}\n\n"
        f"Tavily draft (seed only): {seed!r}\n\n"
        f"Evidence:\n{(evidence_text or '')[:14000]}\n\n"
        "Write a grounded briefing for a research analyst.\n"
        "- Prefer high-authority sources (.gov, utility, official). When sources "
        "agree, synthesize once and cite the best authority. When they conflict "
        "or only low-authority pages mention a fact, say so.\n"
        "- Prefer 1–2 dense paragraphs (about 150–320 words total). A third short "
        "paragraph is OK if needed for gaps.\n"
        "- Cover what it is, operator/location when known, operations/capacity/"
        "role when sources support it, and any important gaps.\n"
        "- After each factual claim, append one or more allowed markers like [S2] "
        "supporting that claim. Multiple markers allowed. Never invent numbers. "
        "Never cite an id not in the allowed list. Never paste bare URLs.\n"
        "- If evidence is thin: still write what is known, then explicitly note "
        "what could not be verified from authoritative sources.\n"
        "- If sources are clearly about the wrong entity, reply exactly: WRONG_ENTITY"
    )
    try:
        result = await chat_completions(
            messages=[
                {
                    "role": "system",
                    "content": (
                        "You write cited research briefings from provided "
                        "evidence only. Use [S#] markers after claims. "
                        "Never invent facts or citation ids."
                    ),
                },
                {"role": "user", "content": prompt},
            ],
            temperature=0.2,
            max_tokens=1100,
            timeout=60.0,
        )
        content = (result.content or "").strip()
        if content.upper().startswith("WRONG_ENTITY"):
            return ""
        if not content:
            return _fallback()
        return content[:4500]
    except ProviderDisabled:
        raise
    except Exception:  # noqa: BLE001
        return _fallback()


async def run_intelligence_v1(
    *,
    row: SearchAiRow,
    config: dict[str, Any],
    run_id: UUID,
) -> None:
    """Effort-aware research: discover → extract → hop → judge sentences → dossier.

    Atomic unit for the Bundle is the **sentence**: select credible/relevant
    sentences from pages, synthesize a short overview, surface evidence list
    + media, answer research questions from the same sentence pool.
    """
    t0 = time.monotonic()
    effort = parse_research_effort(config.get("researchEffort"))
    budget_sec = float(effort["budgetSec"])
    max_tavily = int(effort["tavilyCalls"])
    seed_extracts = int(effort["seedExtracts"])
    hop_extracts = int(effort["hopExtracts"])
    traverse_seeds = int(effort["traverseSeeds"])
    max_sentences = int(effort["maxSentences"])
    search_depth = str(effort.get("searchDepth") or "advanced")
    do_question_search = bool(effort.get("questionSearch"))

    field_map = config.get("fieldMap") or {}
    query_columns = config.get("queryColumns") or []
    source = row.source if isinstance(row.source, dict) else {}
    domain_context = None
    if isinstance(config.get("domainContext"), str):
        domain_context = config.get("domainContext")
    questions = parse_research_questions(config.get("researchQuestions"))

    query, display_name, place_bits = build_query_with_domain(
        source,
        field_map,
        query_columns=query_columns if isinstance(query_columns, list) else None,
        domain_context=domain_context,
    )
    row.query = query

    if not query:
        row.tier = "unresolved"
        row.status = "done"
        row.chosen = None
        row.candidates = []
        row.evidence = {
            "method": "general_search",
            "provider": "tavily+docs_ai",
            "pipeline": "v1",
            "researchEffort": effort["id"],
            "unresolved_reason": (
                "Skipped placeholder / empty name (e.g. Unknown, N/A, --)"
            ),
            "hits": [],
            "answer": None,
            "answers": [],
            "sentences": [],
        }
        row.detail_bundle_id = None
        return

    tavily_calls = 0
    packed = await detail_web_hits(
        query,
        limit=8 if effort["id"] == "deep" else 6,
        include_answer=True,
        search_depth=search_depth,
        answer_char_limit=2500 if effort["id"] != "quick" else 1200,
    )
    tavily_calls += 1
    hits: list[dict[str, Any]] = list(packed.get("hits") or [])
    answer = packed.get("answer")
    ranked = rank_hits(hits, entity_name=display_name or query, place_bits=place_bits)

    if (
        tavily_calls < max_tavily
        and high_authority_count(ranked) < 1
        and time.monotonic() - t0 < budget_sec * 0.35
    ):
        packed2 = await detail_web_hits_domains(
            query,
            limit=5,
            include_domains=list(_GOV_PREFER_DOMAINS),
            include_answer=True,
            search_depth=search_depth,
            answer_char_limit=2000,
        )
        tavily_calls += 1
        hits2 = packed2.get("hits") or []
        if hits2:
            hits = hits + list(hits2)
            if packed2.get("answer") and not answer:
                answer = packed2.get("answer")
            ranked = rank_hits(
                hits, entity_name=display_name or query, place_bits=place_bits
            )

    if (
        do_question_search
        and questions
        and tavily_calls < max_tavily
        and time.monotonic() - t0 < budget_sec * 0.4
    ):
        top_q = questions[0]["text"]
        q_query = f"{display_name or query} {top_q}"
        packed_q = await detail_web_hits(
            q_query,
            limit=5 if effort["id"] == "deep" else 4,
            include_answer=False,
            search_depth="basic" if effort["id"] == "quick" else search_depth,
            answer_char_limit=800,
        )
        tavily_calls += 1
        more = packed_q.get("hits") or []
        if more:
            hits = hits + list(more)
            ranked = rank_hits(
                hits, entity_name=display_name or query, place_bits=place_bits
            )

    if not ranked:
        row.tier = "unresolved"
        row.status = "done"
        row.chosen = None
        row.candidates = []
        row.evidence = {
            "method": "general_search",
            "provider": "tavily+docs_ai",
            "pipeline": "v1",
            "researchEffort": effort["id"],
            "unresolved_reason": (
                "No Tavily results (check TAVILY_API_KEY) or empty query"
            ),
            "hits": [],
            "answer": None,
            "sentences": [],
            "trace": {"tavilyCalls": tavily_calls, "extracts": 0, "hops": 0},
        }
        row.detail_bundle_id = None
        return

    ok_match, match_reason = general_search_entity_match(
        name=display_name or query,
        place_bits=place_bits,
        hits=ranked,
    )
    if not ok_match:
        row.tier = "unresolved"
        row.status = "done"
        row.chosen = None
        row.candidates = [
            {
                "label": h.get("title") or h.get("url"),
                "provider": "tavily",
                "url": h.get("url"),
                "snippet": h.get("snippet"),
            }
            for h in ranked[:8]
        ]
        row.evidence = {
            "method": "general_search",
            "provider": "tavily+docs_ai",
            "pipeline": "v1",
            "researchEffort": effort["id"],
            "unresolved_reason": match_reason,
            "hits": ranked,
            "rankedSources": ranked,
            "answer": answer,
            "sentences": [],
            "trace": {"tavilyCalls": tavily_calls, "extracts": 0, "hops": 0},
        }
        row.detail_bundle_id = None
        return

    extract_urls = [
        str(r["url"])
        for r in ranked
        if not _looks_like_pdf_url(str(r.get("url") or ""))
    ][: max(seed_extracts + 2, 4)]
    extracts: list[dict[str, Any]] = []
    extract_count = 0
    hops_count = 0
    budget_hit = False

    if time.monotonic() - t0 < budget_sec * 0.5 and seed_extracts > 0:
        extracts, extract_count = await _extract_pages(
            extract_urls,
            bundle_prefix=f"sai-gs-{run_id.hex[:8]}-{row.row_index}",
            max_n=seed_extracts,
        )
    elif seed_extracts > 0:
        budget_hit = True

    hop_sources: list[dict[str, Any]] = []
    if (
        not budget_hit
        and traverse_seeds > 0
        and extract_urls
        and hop_extracts > 0
        and time.monotonic() - t0 < budget_sec * 0.75
    ):
        seeds: list[str] = []
        for r in ranked:
            u = str(r.get("url") or "")
            if u and not _looks_like_pdf_url(u) and r.get("authorityTier") == "high":
                seeds.append(u)
        for u in extract_urls:
            if u not in seeds:
                seeds.append(u)
        seeds = seeds[:traverse_seeds]

        hop_urls: list[str] = []
        for seed in seeds:
            if time.monotonic() - t0 >= budget_sec * 0.8:
                budget_hit = True
                break
            leads = await _hop_leads(seed, intent=display_name or query)
            hops_count += 1 if leads else 0
            for lead in leads[:12]:
                u = lead.final_url or lead.url
                if (
                    not u
                    or _looks_like_pdf_url(u)
                    or u in hop_urls
                    or u in extract_urls
                ):
                    continue
                auth = score_source_authority(u, lead.title)
                if float(auth["score"]) < AUTHORITY_FLOOR:
                    continue
                hop_urls.append(u)
                hop_sources.append(
                    {
                        "url": u,
                        "title": lead.title or u,
                        "snippet": "",
                        "authorityTier": auth["tier"],
                        "authorityScore": auth["score"],
                        "score": float(auth["score"]) + 5.0,
                        "role": "hop",
                    }
                )
                if len(hop_urls) >= hop_extracts:
                    break
            if len(hop_urls) >= hop_extracts:
                break

        remain = hop_extracts
        if hop_urls and remain > 0 and time.monotonic() - t0 < budget_sec * 0.9:
            more, n2 = await _extract_pages(
                hop_urls[:remain],
                bundle_prefix=f"sai-gs-{run_id.hex[:8]}-{row.row_index}-h",
                max_n=remain,
            )
            extract_count += n2
            for m in more:
                m["role"] = "hop"
            extracts.extend(more)

    if hop_sources:
        ranked = rank_hits(
            ranked + hop_sources,
            entity_name=display_name or query,
            place_bits=place_bits,
        )

    if time.monotonic() - t0 >= budget_sec:
        budget_hit = True

    sentences = harvest_evidence_sentences(
        extracts=extracts,
        ranked_sources=ranked,
        entity_name=display_name or query,
        place_bits=place_bits if isinstance(place_bits, list) else [],
        max_sentences=max_sentences,
    )

    catalog = catalog_from_sentences_and_ranked(sentences, ranked, limit=14)
    media = collect_media_from_extracts(
        extracts, limit=10 if effort["id"] != "quick" else 4
    )
    evidence_text = sentences_to_evidence_text(sentences, limit=max_sentences)
    if answer:
        evidence_text = f"Tavily draft: {answer}\n\n{evidence_text}"

    summary = await synthesize_cited_summary(
        name=display_name or query,
        query=query,
        catalog=catalog,
        evidence_text=evidence_text[:14000],
        tavily_answer=answer if isinstance(answer, str) else None,
    )
    if not summary.strip() and not sentences:
        row.tier = "unresolved"
        row.status = "done"
        row.chosen = None
        row.candidates = [
            {
                "label": h.get("title") or h.get("url"),
                "provider": "tavily",
                "url": h.get("url"),
                "snippet": h.get("snippet"),
            }
            for h in ranked[:8]
        ]
        row.evidence = {
            "method": "general_search",
            "provider": "tavily+docs_ai",
            "pipeline": "v1",
            "researchEffort": effort["id"],
            "unresolved_reason": (
                "No keepable evidence sentences after judgment "
                "(wrong entity, thin pages, or budget)"
            ),
            "hits": ranked,
            "rankedSources": ranked,
            "answer": answer,
            "sentences": [],
            "trace": {
                "tavilyCalls": tavily_calls,
                "extracts": extract_count,
                "hops": hops_count,
                "budgetHit": budget_hit,
                "effort": effort["id"],
            },
        }
        row.detail_bundle_id = None
        return

    if not summary.strip() and sentences:
        top = sentences[:3]
        summary = (
            f"Verified sentence-level evidence was recovered for "
            f"{display_name or query}. "
            f"{top[0]['text'][:220]}"
        )
        sid_catalog = catalog_from_sentences_and_ranked(top, ranked, limit=4)
        if sid_catalog:
            summary = summary.rstrip() + f" [{sid_catalog[0]['id']}]"

    answers = await synthesize_answers(
        name=display_name or query,
        questions=questions,
        evidence_text=evidence_text[:14000],
        ranked_sources=ranked,
    )

    primary_url = None
    primary_title = None
    for r in ranked:
        u = str(r.get("url") or "").strip()
        if u and not _looks_like_pdf_url(u):
            primary_url = u
            primary_title = str(r.get("title") or u)
            if r.get("authorityTier") == "high":
                break
    if extracts:
        primary_url = str(extracts[0].get("url") or primary_url)
        primary_title = str(extracts[0].get("title") or primary_title)
    if sentences and not primary_url:
        primary_url = str(sentences[0].get("url") or "") or None

    bundle_id = f"sai-gs-{run_id.hex[:8]}-{row.row_index}"
    title = (display_name or "").strip() or str(primary_title or query)
    bundle = _build_bundle(
        bundle_id=bundle_id,
        title=title,
        primary_url=primary_url,
        overview=summary,
        catalog=catalog,
        sentences=sentences,
        media=media,
    )

    coverage = "full"
    if budget_hit or extract_count == 0 or len(sentences) < 5:
        coverage = "partial"
    if effort["id"] == "deep" and len(sentences) >= 40 and extract_count >= 3:
        coverage = "full"
    elif effort["id"] == "quick" and len(sentences) >= 8:
        coverage = "full" if not budget_hit else "partial"

    row.tier = "high" if sentences else "unresolved"
    row.status = "done"
    row.chosen = {
        "label": title[:200],
        "provider": "tavily+docs_ai",
        "lat": None,
        "lng": None,
        "confidence": 0.88 if coverage == "full" else 0.68,
    }
    row.candidates = [
        {
            "label": h.get("title") or h.get("url"),
            "provider": "tavily",
            "url": h.get("url"),
            "snippet": h.get("snippet"),
            "authorityTier": h.get("authorityTier"),
            "score": h.get("score"),
        }
        for h in ranked[:12]
    ]
    row.evidence = {
        "method": "general_search",
        "provider": "tavily+docs_ai",
        "pipeline": "v1",
        "researchEffort": effort["id"],
        "hits": ranked,
        "rankedSources": [
            {
                "url": h.get("url"),
                "title": h.get("title"),
                "authorityTier": h.get("authorityTier"),
                "score": h.get("score"),
                "role": h.get("role") or "seed",
            }
            for h in ranked
        ],
        "sentences": [
            {
                "id": s.get("id"),
                "text": s.get("text"),
                "url": s.get("url"),
                "title": s.get("title"),
                "score": s.get("score"),
                "reasons": s.get("reasons"),
            }
            for s in sentences
        ],
        "answers": answers,
        "coverage": coverage,
        "trace": {
            "tavilyCalls": tavily_calls,
            "extracts": extract_count,
            "hops": hops_count,
            "budgetHit": budget_hit,
            "effort": effort["id"],
            "sentenceCount": len(sentences),
            "mediaCount": len(media),
            "elapsedSec": round(time.monotonic() - t0, 1),
        },
        "answer": summary,
        "tavilyAnswer": answer,
        "bundle": bundle,
    }
    row.detail_bundle_id = bundle_id
