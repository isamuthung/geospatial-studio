"""Research AI — decompose a prompt into as many search facets as it asks."""

from __future__ import annotations

import json
import logging
import re
from typing import Any


from app.config import get_settings
from app.services.llm import LlmHttpError, LlmNotConfigured, chat_completions
from app.services.research_intent import _heuristic_intent
from app.services.usage.ledger import ProviderDisabled

logger = logging.getLogger(__name__)

# One facet per distinct ask; cap spend on huge numbered lists.
_MAX_SUBQUERIES = 8

_HARD_CUE = re.compile(
    r"\b(financ|incentive|grant|criteria|feasib|upgrade|case study|"
    r"compar|benchmark|guidance|regulation|policy|how (to|do)|what makes)",
    re.I,
)

# Split compound prompts. Lookahead keeps "why/how/what…" on the next part.
_PART_SPLIT = re.compile(
    r"(?<=[?])\s+"
    r"|(?<=\.)\s+(?=[A-Z])"
    r"|\band then\b"
    r"|\bafter that\b"
    r"|;\s+"
    r"|,\s+and what\b"
    r"|\s+and\s+(?=why\b|how\b|what\b|when\b|where\b|who\b)"
    r"|(?<=\S)\s+(?=\d+[.)]\s)"
    r"|(?<=\S)\s+(?=[A-Za-z][.)]\s)",
    re.I,
)

_STOPWORDS = frozenset(
    """
    a an the of in on for to and or that this those these with from
    into about as is are was were be been being it its you your we
    can could would should will may might do does did doing have has
    had having not no nor so if then than too very just also please
    search find look looking tell give get me through onto upon such
    """.split()
)

# Neighboring-topic words the planner must not invent unless the user said them.
_PADDING_STEMS = frozenset(
    {
        "benefit",
        "benefits",
        "advantage",
        "advantages",
        "funding",
        "finance",
        "financing",
        "grant",
        "grants",
        "incentive",
        "incentives",
        "regulation",
        "regulations",
        "policy",
        "policies",
        "overview",
        "definition",
        "definitions",
        "characteristic",
        "characteristics",
        "comparison",
        "compare",
        "versus",
        "npdes",
        "eligibility",
        "eligible",
        "commission",
    }
)


def _is_hard_query(text: str) -> bool:
    return bool(_HARD_CUE.search(text or ""))


def _cap_hard(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    hard_n = 0
    for item in items:
        if item.get("hard"):
            hard_n += 1
            if hard_n > 2:
                item["hard"] = False
    return items


def _content_stems(text: str) -> set[str]:
    return {
        t
        for t in re.findall(r"[a-z0-9]{3,}", (text or "").lower())
        if t not in _STOPWORDS
    }


def _ask_budget(question: str) -> tuple[int, int]:
    """Max facets = distinct asks. Min is always 1 — never force 3–4."""
    q = " ".join((question or "").split()).strip()
    parts = _split_prompt_parts(q)
    n = max(1, len(parts) if parts else 1)
    if n == 1:
        return 1, 1
    return 1, min(_MAX_SUBQUERIES, n)


def _facet_oversteps(query: str, prompt_stems: set[str]) -> bool:
    """True when a planned query invents a neighboring topic the user did not ask."""
    q_stems = _content_stems(query)
    if not q_stems:
        return True
    extra = q_stems - prompt_stems
    if extra & _PADDING_STEMS:
        return True
    if prompt_stems and not (q_stems & prompt_stems) and len(prompt_stems) >= 3:
        return True
    return False


def _too_similar(a: str, b: str) -> bool:
    sa, sb = _content_stems(a), _content_stems(b)
    if not sa or not sb:
        return False
    return len(sa & sb) / min(len(sa), len(sb)) >= 0.9


def _split_prompt_parts(q: str) -> list[str]:
    """Split a compound prompt into distinct asks (questions / numbered items)."""
    parts: list[str] = []
    for raw in _PART_SPLIT.split(q):
        t = re.sub(r"\s+", " ", (raw or "").strip(" ,.;"))
        t = re.sub(r"^\d+[.)]\s+", "", t)
        t = re.sub(r"^[A-Za-z][.)]\s+", "", t)
        if len(t) >= 8:
            parts.append(t[:400])
    return parts[:_MAX_SUBQUERIES]


def _heuristic_plan(question: str) -> list[dict[str, Any]]:
    """Follow the prompt: 1 ask → 1 facet; N asks → N facets (≤8). No topic padding."""
    q = " ".join((question or "").split()).strip()
    if not q:
        return []
    parts = _split_prompt_parts(q)
    if not parts:
        parts = [q[:400]]
    out: list[dict[str, Any]] = []
    for i, p in enumerate(parts[:_MAX_SUBQUERIES]):
        out.append(
            {
                "query": p[:400],
                "rationale": f"Facet {i + 1} from prompt",
                "hard": _is_hard_query(p),
            }
        )
    return _cap_hard(out)


_LABEL_STOP = frozenset(
    """
    a an the of in on for to and or that this those these with from
    into about as is are was were be been being it its you your we
    can could would should will may might do does did doing have has
    had having not no nor so if then than too very just also please
    search find look looking tell give get me through onto upon such
    how what why when where who which some sources talk connection
    basic level research researches researching
    """.split()
)


def heuristic_research_label(question: str) -> dict[str, Any]:
    """Short Title-Case name + a few keywords from the prompt."""
    q = " ".join((question or "").split()).strip()
    if not q:
        return {"title": "Web research", "keywords": []}
    part = re.split(r"[?.]| and then ", q, maxsplit=1, flags=re.I)[0].strip()
    tokens = re.findall(r"[A-Za-z][A-Za-z0-9-]{2,}", part)
    keep = [t for t in tokens if t.lower() not in _LABEL_STOP][:8]
    raw = " ".join(keep[:6]) or part[:42]
    raw = raw[:42].strip(" ,.-")
    title = " ".join(
        (w[:1].upper() + w[1:]) if w else w for w in raw.split()
    )
    keywords: list[str] = []
    seen: set[str] = set()
    for t in keep:
        k = t.lower()
        if k in seen:
            continue
        seen.add(k)
        keywords.append(k)
        if len(keywords) >= 4:
            break
    return {"title": title or "Web research", "keywords": keywords}


def _label_from_model(q: str, data: dict[str, Any] | None) -> dict[str, Any]:
    base = heuristic_research_label(q)
    if not isinstance(data, dict):
        return base
    title = str(data.get("title") or "").strip()
    if 3 <= len(title) <= 48:
        base["title"] = title
    raw = data.get("keywords")
    if isinstance(raw, list):
        kws: list[str] = []
        seen: set[str] = set()
        for item in raw:
            k = str(item or "").strip().lower()
            if len(k) < 3 or k in seen:
                continue
            seen.add(k)
            kws.append(k)
            if len(kws) >= 4:
                break
        if kws:
            base["keywords"] = kws
    return base


def _with_label(q: str, payload: dict[str, Any], data: dict[str, Any] | None = None) -> dict[str, Any]:
    label = _label_from_model(q, data)
    return {**payload, "title": label["title"], "keywords": label["keywords"]}


def _align_plan_to_prompt(
    question: str, planned: list[dict[str, Any]]
) -> list[dict[str, Any]]:
    """Keep LLM rewrites that stay on-prompt; drop padding; cap to the ask budget."""
    q = " ".join((question or "").split()).strip()
    heuristic = _heuristic_plan(q)
    _min_n, max_n = _ask_budget(q)
    prompt_stems = _content_stems(q)
    kept: list[dict[str, Any]] = []
    for item in planned:
        query = str(item.get("query") or "").strip()
        if len(query) < 8:
            continue
        if _facet_oversteps(query, prompt_stems):
            continue
        if any(_too_similar(query, str(x.get("query") or "")) for x in kept):
            continue
        kept.append(
            {
                "query": query[:400],
                "rationale": str(item.get("rationale") or "").strip()[:200]
                or "Planned facet",
                "hard": bool(item.get("hard")),
            }
        )
        if len(kept) >= max_n:
            break
    if not kept:
        return _cap_hard(heuristic[:max_n])
    return _cap_hard(kept[:max_n])


def _ensure_min_facets(
    question: str, planned: list[dict[str, Any]]
) -> list[dict[str, Any]]:
    """Keep a single question as one facet; don't collapse multi-part prompts."""
    return _align_plan_to_prompt(question, planned)


async def plan_research_subqueries(question: str) -> dict[str, Any]:
    """
    Return { subqueries: [{ query, rationale, hard }], provider: str }.
    hard=true → Exa type=deep for that facet only (max 2).
    Facet count matches the prompt (1–8), not a fixed 4.
    """
    q = " ".join((question or "").split()).strip()
    if not q:
        return _with_label(
            q, {"subqueries": [], "provider": "none", "error": "empty"}
        )

    # Cheap gate only — /turn already LLM-routed. Avoid a second router call.
    intent = _heuristic_intent(q)
    if intent != "research":
        return _with_label(
            q, {"subqueries": [], "provider": "none", "intent": intent}
        )

    settings = get_settings()
    if not (settings.openai_api_key or "").strip():
        return _with_label(
            q,
            {
                "subqueries": _heuristic_plan(q),
                "provider": "heuristic",
            },
        )

    _min_n, max_n = _ask_budget(q)
    system = (
        "You are a research planner. Turn the user's prompt into focused "
        "web-search queries. "
        f"Emit between 1 and {max_n} queries. Default to ONE. "
        "The count must match how many distinct things the user asked — "
        "1, 2, 3, or 5 are all fine when that is what they wrote. "
        "Never default to 4. Never pad to a quota. "
        "Split only when the user clearly asked several distinct things "
        "(numbered lists, or 'X, then Y, and why Z'). "
        "A single question stays ONE query even if it is long. "
        "Do not add definition, characteristics, funding, or benefits "
        "queries unless the user asked for those. "
        "You MAY rewrite an ask so it finds primary sources (named facilities, "
        "agency reports, PDFs, case studies). "
        "If the user is talking to the assistant (identity, purpose, thanks, "
        "slang like 'wat is ur purpose'), return {\"subqueries\":[]}. "
        "You may NOT invent neighboring topics the user did not ask "
        "(no padding with benefits, financing, regulations, EPA programs, "
        "or other angles). Do not pad to a fixed count. "
        "Each query must be self-contained and searchable on the open web. "
        "Set hard=true only for asks that need deeper evidence "
        "(funding, regulation, comparative case studies, feasibility). "
        "Overview/definition facets are hard=false. "
        "At most TWO facets may be hard=true. "
        "Also return title (Title Case, ≤6 words, ≤42 chars) naming the "
        "research topic — not a truncated prompt — and 2–4 short keywords. "
        "Respond as JSON only:\n"
        '{"title":string,"keywords":[string],'
        '"subqueries":[{"query":string,"rationale":string,"hard":boolean}]}'
    )
    user = f"User prompt:\n{q[:3500]}"

    try:
        result = await chat_completions(
            messages=[
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
            temperature=0.2,
            response_format={"type": "json_object"},
            timeout=45.0,
        )
        data = json.loads(result.content) if result.content else {}
        raw = data.get("subqueries") if isinstance(data, dict) else None
        out: list[dict[str, Any]] = []
        hard_n = 0
        if isinstance(raw, list):
            for item in raw:
                if not isinstance(item, dict):
                    continue
                query = str(item.get("query") or "").strip()
                if len(query) < 8:
                    continue
                hard = bool(item.get("hard")) or _is_hard_query(query)
                if hard:
                    hard_n += 1
                    if hard_n > 2:
                        hard = False
                out.append(
                    {
                        "query": query[:400],
                        "rationale": str(item.get("rationale") or "").strip()[:200]
                        or "Planned facet",
                        "hard": hard,
                    }
                )
                if len(out) >= _MAX_SUBQUERIES:
                    break
        out = _align_plan_to_prompt(q, out)
        return _with_label(q, {"subqueries": out, "provider": "openai"}, data if isinstance(data, dict) else None)
    except ProviderDisabled:
        raise
    except (LlmNotConfigured, LlmHttpError, Exception) as exc:  # noqa: BLE001
        logger.exception("research_plan failed: %s", exc)
        return _with_label(
            q,
            {
                "subqueries": _heuristic_plan(q),
                "provider": "heuristic",
            },
        )
