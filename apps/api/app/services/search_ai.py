"""Search AI: join existing layers + Nominatim + Google Places + confidence."""

from __future__ import annotations

import asyncio
import json
import math
import re
from typing import Any
from uuid import UUID, uuid4

import httpx
from fastapi import HTTPException
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.config import get_settings
from app.models import Project, ProjectLayer, SearchAiRow, SearchAiRun, User
from app.services.clip import get_layer_geojson
from app.services.llm import LlmHttpError, LlmNotConfigured, chat_completions
from app.services.usage.context import usage_bind
from app.services.usage.ledger import (
    ProviderDisabled,
    assert_provider_enabled,
    record_event,
    require_credits,
)

ROW_CAP = 500
AGREE_M = 400.0

# Names that must not be web-searched as entities (movie/celebrity collisions).
_PLACEHOLDER_NAMES = frozenset(
    {
        "unknown",
        "n/a",
        "na",
        "n.a",
        "n.a.",
        "none",
        "null",
        "nil",
        "tbd",
        "tba",
        "undefined",
        "not available",
        "not applicable",
        "unspecified",
        "unnamed",
        "no name",
        "test",
        "xxx",
        "xxxx",
        "-",
        "--",
        "---",
        ".",
        "..",
        "...",
        "?",
        "??",
        "tbc",
        "pending",
        "blank",
        "empty",
        "other",
        "misc",
        "miscellaneous",
    }
)

# west, south, east, north
BiasBBox = tuple[float, float, float, float]


def _norm(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", (s or "").lower()).strip()


def is_placeholder_facility_name(name: str) -> bool:
    """True for empty / N/A / Unknown-style cells that should not be searched."""
    raw = (name or "").strip()
    if not raw:
        return True
    if raw.lower() in _PLACEHOLDER_NAMES:
        return True
    if re.fullmatch(r"[-–—_./\\|\s]+", raw):
        return True
    if re.fullmatch(r"[\d\W_]+", raw) and len(raw) <= 4:
        return True
    return False


def _looks_like_pdf_url(url: str) -> bool:
    u = (url or "").strip().lower().split("?")[0]
    return u.endswith(".pdf") or ".pdf/" in u


def _significant_tokens(text: str) -> list[str]:
    stop = {
        "the",
        "of",
        "and",
        "a",
        "an",
        "for",
        "to",
        "in",
        "on",
        "at",
        "plant",
        "facility",
        "treatment",
        "wastewater",
        "waste",
        "water",
        "wwtp",
        "district",
        "county",
        "city",
        "sanitation",
        "works",
        "department",
        "inc",
        "llc",
        "co",
        "corp",
    }
    return [t for t in _norm(text).split() if len(t) >= 3 and t not in stop]


def general_search_entity_match(
    *,
    name: str,
    place_bits: list[str],
    hits: list[dict[str, Any]],
) -> tuple[bool, str]:
    """Heuristic: do search hits look like the same facility (not a movie/brand)?"""
    name_tokens = _significant_tokens(name)
    place_tokens = _significant_tokens(" ".join(place_bits))
    if not hits:
        return False, "No web results"
    blob = " ".join(
        f"{h.get('title') or ''} {h.get('snippet') or ''} {h.get('url') or ''}"
        for h in hits
    ).lower()
    if name_tokens:
        hit_n = sum(1 for t in name_tokens if t in blob)
        # Require a majority of distinctive name tokens (or all if ≤2).
        need = max(1, (len(name_tokens) + 1) // 2) if len(name_tokens) > 2 else len(name_tokens)
        if hit_n < need:
            return (
                False,
                "Web results do not match this facility name (possible wrong entity)",
            )
    elif place_tokens:
        if not any(t in blob for t in place_tokens):
            return False, "Web results do not match place context"
    # Soft preference: utility / civic cues when present in the query domain
    return True, ""


def build_general_search_query(
    source: dict[str, Any],
    field_map: dict[str, Any],
    *,
    query_columns: list[str] | None = None,
    domain_context: str | None = None,
) -> tuple[str, str, list[str]]:
    """Return (query, display_name, place_bits). Empty query ⇒ skip search.

    ``domain_context`` is an optional freeform bias (industry, topic, sector).
    When empty, the query is entity + place only — domain-neutral.
    """
    name_key = field_map.get("displayName") or field_map.get("name")
    name = str(source.get(name_key) or "").strip() if name_key else ""
    if is_placeholder_facility_name(name):
        # Fall back to first non-placeholder query column value
        for col in query_columns or []:
            v = str(source.get(col) or "").strip()
            if v and not is_placeholder_facility_name(v):
                name = v
                break
    if is_placeholder_facility_name(name):
        return "", name, []

    place_bits: list[str] = []
    for key in (field_map.get("city"), field_map.get("state"), field_map.get("address")):
        if not key:
            continue
        v = str(source.get(key) or "").strip()
        if v and not is_placeholder_facility_name(v):
            place_bits.append(v)

    base = build_query(source, field_map, query_columns=query_columns)
    if is_placeholder_facility_name(base) or not base.strip():
        base = name
    # Ensure place context is present
    for p in place_bits:
        if _norm(p) and _norm(p) not in _norm(base):
            base = f"{base}, {p}" if base else p
    # Optional domain / topic bias (any sector — wastewater, power, schools, …)
    ctx = (domain_context or "").strip()
    if ctx:
        lower = base.lower()
        ctx_tokens = [t for t in re.split(r"\s+", ctx.lower()) if len(t) >= 3]
        if not ctx_tokens or not any(t in lower for t in ctx_tokens[:4]):
            base = f"{base} {ctx}".strip()
    return base.strip(), name, place_bits


async def synthesize_facility_summary(
    *,
    name: str,
    query: str,
    hits: list[dict[str, Any]],
    tavily_answer: str | None,
) -> str:
    """Longer grounded summary from Tavily snippets (+ optional OpenAI)."""
    settings = get_settings()
    snippets: list[str] = []
    for h in hits[:8]:
        title = str(h.get("title") or "").strip()
        url = str(h.get("url") or "").strip()
        snip = str(h.get("snippet") or "").strip()
        snippets.append(f"- {title} ({url}): {snip[:900]}")
    evidence = "\n".join(snippets)
    seed = (tavily_answer or "").strip()

    def _fallback() -> str:
        # Prefer a readable multi-sentence block over a one-line Tavily answer.
        chunks: list[str] = []
        if seed:
            chunks.append(seed)
        for h in hits[:6]:
            snip = str(h.get("snippet") or "").strip()
            title = str(h.get("title") or "").strip()
            if snip:
                chunks.append(f"{title}: {snip}" if title else snip)
        text = " ".join(chunks).strip()
        if not text:
            text = evidence.strip()
        return text[:4500] + ("…" if len(text) > 4500 else "")

    def _word_count(text: str) -> int:
        return len(re.findall(r"\b\w+\b", text or ""))

    if not (settings.openai_api_key or "").strip():
        return _fallback()

    prompt = (
        f"Entity / subject: {name!r}\n"
        f"Search query: {query!r}\n"
        f"Tavily short answer (incomplete draft — expand, do not copy briefly): {seed!r}\n"
        f"Source snippets:\n{evidence}\n\n"
        "Write a solid briefing for a planning / research analyst about THIS "
        "subject only.\n"
        "Length: one dense paragraph of at least 140 words, then optionally a "
        "second short paragraph (target 180–320 words total). Not 2–3 short "
        "sentences.\n"
        "Cover: what it is; location / organization when known; operations, "
        "capacity, role, or service details when sources state them; "
        "and how the sources relate. If sources conflict or lack detail, say so "
        "explicitly.\n"
        "Do not invent numbers. Do not discuss movies, brands, or unrelated "
        "entities. If the sources are clearly about the wrong entity, reply with "
        "exactly: WRONG_ENTITY"
    )
    system = (
        "You write grounded research briefings from provided web snippets only. "
        "Never invent facts. Prefer a full analytical paragraph over a short blurb. "
        "Tavily answers are seeds — expand them into a proper briefing."
    )

    async def _complete(user_prompt: str) -> str:
        try:
            result = await chat_completions(
                messages=[
                    {"role": "system", "content": system},
                    {"role": "user", "content": user_prompt},
                ],
                temperature=0.25,
                max_tokens=900,
                timeout=60.0,
            )
        except ProviderDisabled:
            raise
        except (LlmNotConfigured, LlmHttpError):
            return ""
        return (result.content or "").strip()

    try:
        content = await _complete(prompt)
        if content.upper().startswith("WRONG_ENTITY"):
            return ""
        # One expansion pass if the model still returns a short blurb.
        if content and _word_count(content) < 110:
            expand = await _complete(
                f"Expand the following research briefing to at least 140 words "
                f"(one solid paragraph, optional second). Keep only facts supported "
                f"by these snippets; do not invent.\n\n"
                f"Draft:\n{content}\n\nSource snippets:\n{evidence}\n\n"
                f"Subject: {name!r}"
            )
            if expand and not expand.upper().startswith("WRONG_ENTITY"):
                content = expand
        if not content.strip():
            return _fallback()
        return content[:4500] + ("…" if len(content) > 4500 else "")
    except Exception:  # noqa: BLE001
        return _fallback()


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def in_bbox(lat: float, lng: float, bbox: BiasBBox | None) -> bool | None:
    if not bbox:
        return None
    w, s, e, n = bbox
    return w <= lng <= e and s <= lat <= n


# Marketing / project suffixes that hurt Google Maps–style POI lookup.
_FACILITY_NOISE = re.compile(
    r"\b("
    r"microgrid|battery\s+storage|energy\s+storage|solar(\s+pv)?|"
    r"project|phase\s*[0-9ivx]+|expansion|upgrade|retrofit|"
    r"feasibility\s+study|pilot|demonstration"
    r")\b",
    re.I,
)


def simplify_facility_name(name: str) -> str:
    """Strip project fluff so Places matches the real facility (Maps-style)."""
    cleaned = _FACILITY_NOISE.sub(" ", name or "")
    cleaned = re.sub(r"\s{2,}", " ", cleaned)
    cleaned = re.sub(r"\s*,\s*,+", ", ", cleaned).strip(" ,")
    return cleaned or (name or "").strip()


def _append_query_part(parts: list[str], seen_norm: set[str], value: str) -> None:
    v = (value or "").strip()
    if not v:
        return
    n = _norm(v)
    if n in seen_norm:
        return
    if len(n) > 2 and any(n in p for p in seen_norm):
        return
    seen_norm.add(n)
    parts.append(v)


def build_query(
    source: dict[str, Any],
    field_map: dict[str, Any],
    *,
    query_columns: list[str] | None = None,
    simplify_name: bool = False,
) -> str:
    """Build a Maps-style query from mapped / AI-selected columns."""
    parts: list[str] = []
    seen_norm: set[str] = set()
    name_key = field_map.get("name")

    if query_columns:
        for col in query_columns:
            if not col or col not in source:
                continue
            v = str(source.get(col) or "").strip()
            if simplify_name and name_key and col == name_key:
                v = simplify_facility_name(v)
            _append_query_part(parts, seen_norm, v)
        return ", ".join(parts)

    for key in (
        field_map.get("name"),
        field_map.get("address"),
        field_map.get("city"),
        field_map.get("state"),
    ):
        if not key:
            continue
        v = str(source.get(key) or "").strip()
        if simplify_name and key == name_key:
            v = simplify_facility_name(v)
        _append_query_part(parts, seen_norm, v)
    return ", ".join(parts)


def _generic_facility_name(name: str) -> bool:
    """True when the name alone is too vague for Maps (needs org/city)."""
    n = _norm(name)
    if not n:
        return True
    tokens = n.split()
    if len(tokens) <= 3 and any(
        t in n
        for t in (
            "wastewater treatment",
            "waste water treatment",
            "treatment plant",
            "wwtp",
            "facility",
            "plant",
        )
    ):
        # e.g. "Wastewater Treatment Plant" / "WWTP"
        if not any(
            t
            for t in tokens
            if t
            not in {
                "wastewater",
                "waste",
                "water",
                "treatment",
                "plant",
                "facility",
                "wwtp",
                "the",
                "of",
                "and",
                "a",
            }
        ):
            return True
    return False


def find_org_facility_columns(
    source: dict[str, Any], field_map: dict[str, Any]
) -> tuple[str | None, str | None]:
    """Return (org_col, facility_col) from mapped name + other headers."""
    keys = [str(k) for k in source.keys()]
    lower = {k: k.lower().strip() for k in keys}
    name_key = field_map.get("name")
    name_l = str(name_key).lower() if name_key else ""

    def find(*needles: str) -> str | None:
        for raw, key in lower.items():
            if any(n in key for n in needles):
                return raw
        return None

    facility = find("facility", "plant", "project/facility", "site name")
    org = find("organization", "operator", "owner", "utility", "agency", "district")
    # If user mapped Organization as name, treat that as org and look for facility.
    if name_key and ("organiz" in name_l or name_l in {"operator", "owner"}):
        org = name_key
        if not facility:
            facility = find("facility", "plant", "project", "name", "site")
            if facility == org:
                facility = None
    elif name_key and facility is None:
        facility = name_key
    elif name_key and facility and name_key != facility:
        # Mapped name is preferred facility label.
        if "organiz" not in name_l:
            facility = name_key
    return org, facility


def build_query_variants(
    source: dict[str, Any],
    field_map: dict[str, Any],
    *,
    query_columns: list[str] | None = None,
) -> list[str]:
    """Short Maps-style queries: facility (+ city + state). Avoid overlong strings."""
    variants: list[str] = []

    def add(q: str) -> None:
        q = re.sub(r"\s{2,}", " ", (q or "").strip(" ,"))
        # Places prefers concise queries — drop trailing junk / hard cap.
        if len(q) > 120:
            q = q[:120].rsplit(",", 1)[0].strip(" ,")
        if q and q not in variants:
            variants.append(q)

    org_col, facility_col = find_org_facility_columns(source, field_map)
    city_key = field_map.get("city")
    state_key = field_map.get("state")
    city = str(source.get(city_key) or "").strip() if city_key else ""
    state = str(source.get(state_key) or "").strip() if state_key else ""
    facility = str(source.get(facility_col) or "").strip() if facility_col else ""
    if not facility:
        name_key = field_map.get("name")
        facility = str(source.get(name_key) or "").strip() if name_key else ""
    org = str(source.get(org_col) or "").strip() if org_col else ""
    org_clean = re.split(r"\s*/\s*", org)[0].strip() if org else ""
    if org_clean and any(
        x in _norm(org_clean)
        for x in ("capstone", "calpwr", "anaergia", "fuel cell", "clearway")
    ):
        org_clean = ""

    fac_simple = simplify_facility_name(facility) if facility else ""

    # 1) Clean facility + city + state (best Maps-style query).
    if fac_simple:
        parts = [fac_simple]
        if city and _norm(city) not in _norm(fac_simple):
            parts.append(city)
        if state:
            parts.append(state)
        add(", ".join(parts))

    # 2) Raw facility + city + state (if different).
    if facility and facility != fac_simple:
        parts = [facility]
        if city and _norm(city) not in _norm(facility):
            parts.append(city)
        if state:
            parts.append(state)
        add(", ".join(parts))

    # 3) Only if the name is generic ("WWTP"): org + city + state.
    if org_clean and (
        _generic_facility_name(facility) or _generic_facility_name(fac_simple)
    ):
        parts = [org_clean]
        if city:
            parts.append(city)
        if state:
            parts.append(state)
        add(", ".join(parts))

    # Fallback from packaged columns, but never more than name/city/state.
    if not variants:
        slim_cols = [
            c
            for c in (query_columns or [])
            if c
            and not any(
                x in str(c).lower()
                for x in ("organiz", "technolog", "capacity", "market", "sector")
            )
        ][:3]
        add(
            build_query(
                source,
                field_map,
                query_columns=slim_cols or None,
                simplify_name=True,
            )
        )

    return variants[:2]


async def project_study_bbox(db: AsyncSession, project_id: UUID) -> BiasBBox | None:
    row = (
        await db.execute(
            text(
                """
                SELECT ST_XMin(study_area), ST_YMin(study_area),
                       ST_XMax(study_area), ST_YMax(study_area)
                FROM projects
                WHERE id = :pid AND study_area IS NOT NULL
                """
            ),
            {"pid": str(project_id)},
        )
    ).first()
    if not row or row[0] is None:
        return None
    try:
        return (float(row[0]), float(row[1]), float(row[2]), float(row[3]))
    except (TypeError, ValueError):
        return None


async def point_in_study_area(
    db: AsyncSession, project_id: UUID, lat: float, lng: float
) -> bool | None:
    row = (
        await db.execute(
            text(
                """
                SELECT ST_Contains(
                  study_area,
                  ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)
                )
                FROM projects
                WHERE id = :pid AND study_area IS NOT NULL
                """
            ),
            {"pid": str(project_id), "lng": lng, "lat": lat},
        )
    ).first()
    if not row or row[0] is None:
        return None
    return bool(row[0])


async def nominatim_search(
    query: str, *, bias_bbox: BiasBBox | None = None
) -> dict[str, Any] | None:
    if not query.strip():
        return None
    try:
        await assert_provider_enabled("nominatim")
    except ProviderDisabled:
        raise
    url = "https://nominatim.openstreetmap.org/search"
    params: dict[str, str] = {
        "q": query,
        "format": "json",
        "limit": "1",
        # Prefer US results — bare city names like Ontario otherwise hit Canada.
        "countrycodes": "us",
    }
    if bias_bbox:
        w, s, e, n = bias_bbox
        # Nominatim viewbox: left,top,right,bottom
        params["viewbox"] = f"{w},{n},{e},{s}"
        params["bounded"] = "0"
    async with httpx.AsyncClient(timeout=20.0) as client:
        res = await client.get(
            url,
            params=params,
            headers={
                "User-Agent": "SpatialIntelligence/1.0 (search-ai)",
                "Accept": "application/json",
            },
        )
    if res.status_code != 200:
        await record_event(
            "geocode.nominatim",
            "nominatim",
            units=0,
            ok=False,
            meta={"http": res.status_code},
        )
        return None
    await record_event("geocode.nominatim", "nominatim", units=1, ok=True)
    rows = res.json()
    if not isinstance(rows, list) or not rows:
        return None
    row = rows[0]
    try:
        lat = float(row["lat"])
        lng = float(row["lon"])
    except (KeyError, TypeError, ValueError):
        return None
    return {
        "provider": "nominatim",
        "lat": lat,
        "lng": lng,
        "label": str(row.get("display_name") or query),
        "placeId": None,
        "attribution": "© OpenStreetMap Nominatim",
    }


def _candidate_from_place(top: dict[str, Any], query: str) -> dict[str, Any] | None:
    loc = top.get("location") if isinstance(top.get("location"), dict) else {}
    try:
        lat = float(loc["latitude"])
        lng = float(loc["longitude"])
    except (KeyError, TypeError, ValueError):
        return None
    display = top.get("displayName")
    display_text = (
        str(display.get("text") or "").strip()
        if isinstance(display, dict)
        else ""
    )
    address = str(top.get("formattedAddress") or "").strip()
    label = address or display_text or query
    place_id = top.get("id")
    if isinstance(place_id, str) and place_id.startswith("places/"):
        place_id = place_id.split("/", 1)[-1]
    return {
        "provider": "places",
        "lat": lat,
        "lng": lng,
        "label": label,
        "placeId": place_id,
        "attribution": "Google Places",
        "_displayName": display_text,
    }


GEOCODE_VERSION = "places_new_v4"
# Written into run.config + row evidence so UI can detect a stale API worker.
SEARCH_AI_PROCESS_VERSION = "gs-intel-sentences-effort-2026-08-10"


def unresolved_reason(evidence: dict[str, Any] | None, *, has_chosen: bool) -> str:
    """Human-readable why a row has no usable point."""
    if has_chosen:
        return ""
    ev = evidence or {}
    err = str(ev.get("places_error") or "").strip()
    if err in {"missing_api_key", "no_key"}:
        return "Places API key missing on server"
    if err.startswith("http_"):
        return f"Places HTTP error ({err})"
    if "denied" in err.lower() or "REQUEST_DENIED" in err:
        return "Places API denied (enable Places API New)"
    if err in {"network", "timeout"}:
        return "Places network error"
    if ev.get("places_hit"):
        return "Places hit but rejected by scoring"
    if ev.get("nominatim_hit"):
        return "Only weak Nominatim hit"
    if ev.get("llm_rewrite"):
        return "No Maps match after LLM query rewrite"
    diag = ev.get("places_attempts")
    if isinstance(diag, int) and diag > 0:
        return "Places returned no results for query variants"
    return "No geocoder hit (Places + Nominatim empty)"


async def places_text_search(
    query: str,
    *,
    bias_bbox: BiasBBox | None = None,
    match_name: str | None = None,
    diag: dict[str, Any] | None = None,
) -> dict[str, Any] | None:
    """Places API (New) Text Search — pick best of top results by name match."""
    settings = get_settings()
    key = (settings.google_places_api_key or "").strip()
    if not key:
        if diag is not None:
            diag["places_error"] = "missing_api_key"
        return None
    if not query.strip():
        return None
    try:
        await assert_provider_enabled("places")
        await require_credits("geocode.places", estimate=1)
    except ProviderDisabled:
        raise
    url = "https://places.googleapis.com/v1/places:searchText"
    headers = {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": key,
        "X-Goog-FieldMask": (
            "places.id,places.displayName,places.formattedAddress,places.location"
        ),
    }
    body: dict[str, Any] = {
        "textQuery": query.strip(),
        "regionCode": "US",
        "maxResultCount": 5,
    }
    if bias_bbox:
        w, s, e, n = bias_bbox
        body["locationBias"] = {
            "rectangle": {
                "low": {"latitude": s, "longitude": w},
                "high": {"latitude": n, "longitude": e},
            }
        }
    try:
        async with httpx.AsyncClient(timeout=20.0) as client:
            res = await client.post(url, headers=headers, json=body)
    except ProviderDisabled:
        raise
    except Exception as exc:  # noqa: BLE001
        if diag is not None:
            diag["places_error"] = "network"
            diag["places_exception"] = type(exc).__name__
        await record_event("geocode.places", "places", units=0, ok=False, meta={"error": "network"})
        return None
    if diag is not None:
        diag["places_http"] = res.status_code
        diag["places_attempts"] = int(diag.get("places_attempts") or 0) + 1
    if res.status_code != 200:
        if diag is not None:
            try:
                payload = res.json()
                msg = ""
                if isinstance(payload, dict):
                    err = payload.get("error")
                    if isinstance(err, dict):
                        msg = str(err.get("message") or err.get("status") or "")
                diag["places_error"] = f"http_{res.status_code}" + (
                    f": {msg[:160]}" if msg else ""
                )
            except Exception:
                diag["places_error"] = f"http_{res.status_code}"
        await record_event(
            "geocode.places",
            "places",
            units=0,
            ok=False,
            meta={"http": res.status_code},
        )
        return None
    data = res.json()
    places = data.get("places") if isinstance(data, dict) else None
    if not isinstance(places, list) or not places:
        if diag is not None and not diag.get("places_error"):
            diag["places_error"] = "zero_results"
        await record_event("geocode.places", "places", units=1, ok=True, meta={"hits": 0})
        return None

    needle = simplify_facility_name(match_name or query)
    best: dict[str, Any] | None = None
    best_score = -1.0
    for raw in places:
        if not isinstance(raw, dict):
            continue
        cand = _candidate_from_place(raw, query)
        if not cand:
            continue
        display = str(cand.pop("_displayName", "") or "")
        score = max(
            fuzzy_name_score(needle, display),
            fuzzy_name_score(needle, str(cand.get("label") or "")),
            fuzzy_name_score(needle, query),
        )
        # Prefer US CA-ish results when query mentions CA / California.
        label_l = str(cand.get("label") or "").lower()
        if " ca " in f" {label_l} " or label_l.endswith(", ca") or ", ca " in label_l:
            score += 0.05
        if score > best_score:
            best_score = score
            best = {**cand, "_nameScore": round(score, 3)}
    if best is None and diag is not None and not diag.get("places_error"):
        diag["places_error"] = "unparseable_results"
    await record_event(
        "geocode.places",
        "places",
        units=1,
        ok=True,
        meta={"hits": 1 if best else 0},
    )
    return best


_MAPS_REWRITE_SCHEMA: dict[str, Any] = {
    "type": "object",
    "additionalProperties": False,
    "properties": {
        "queries": {
            "type": "array",
            "items": {"type": "string"},
            "minItems": 1,
            "maxItems": 3,
        },
    },
    "required": ["queries"],
}


async def llm_maps_queries(
    source: dict[str, Any],
    *,
    prior_query: str = "",
) -> list[str]:
    """Ask OpenAI what a human would type into Google Maps for this facility."""
    settings = get_settings()
    if not (settings.openai_api_key or "").strip():
        return []
    # Keep prompt small — full row minus huge numeric noise.
    slim = {
        k: v
        for k, v in source.items()
        if str(k).lower()
        not in {
            "technologies (a-z)",
            "total capacity (kw)",
            "last verified",
            "first install year",
            "most recent install",
            "microgrid",
        }
    }
    prompt = (
        "You help locate industrial / wastewater / utility facilities on Google Maps.\n"
        "Return 1–3 short search strings a human would type into Google Maps to find "
        "the facility's address (facility name + city + state). Prefer the plant/"
        "facility name over vendor/partner organization names. Never invent "
        "coordinates or street addresses — only search phrases.\n"
        f"Prior search that failed or was weak: {prior_query!r}\n"
        f"Row: {json.dumps(slim, default=str)[:2500]}\n"
    )
    payload = {
        "model": settings.catalog_ai_model,
        "messages": [
            {
                "role": "system",
                "content": (
                    "Return only schema-valid JSON with Maps search phrases. "
                    "Do not invent lat/lng or street numbers."
                ),
            },
            {"role": "user", "content": prompt},
        ],
        "temperature": 0,
        "response_format": {
            "type": "json_schema",
            "json_schema": {
                "name": "maps_queries",
                "strict": True,
                "schema": _MAPS_REWRITE_SCHEMA,
            },
        },
    }
    try:
        result = await chat_completions(
            messages=payload["messages"],
            temperature=0,
            response_format=payload["response_format"],
            timeout=40.0,
        )
        parsed = json.loads(result.content)
        raw = parsed.get("queries") if isinstance(parsed, dict) else None
        if not isinstance(raw, list):
            return []
        out: list[str] = []
        for q in raw:
            s = str(q or "").strip()
            if s and s not in out:
                out.append(s)
        return out[:3]
    except ProviderDisabled:
        raise
    except Exception:
        return []


async def resolve_places(
    source: dict[str, Any],
    field_map: dict[str, Any],
    *,
    bias_bbox: BiasBBox | None = None,
    query_columns: list[str] | None = None,
    use_llm: bool = True,
) -> tuple[dict[str, Any] | None, str, dict[str, Any]]:
    """Try Maps-style query variants (+ optional LLM rewrite) until a strong hit."""
    meta: dict[str, Any] = {"llm_rewrite": False}
    places_diag: dict[str, Any] = {}
    org_col, facility_col = find_org_facility_columns(source, field_map)
    match_name = ""
    if facility_col:
        match_name = str(source.get(facility_col) or "").strip()
    if not match_name:
        name_key = field_map.get("name")
        match_name = str(source.get(name_key) or "").strip() if name_key else ""

    variants = build_query_variants(
        source, field_map, query_columns=query_columns
    )
    best: dict[str, Any] | None = None
    best_score = -1.0
    used_query = variants[0] if variants else ""
    for q in variants:
        hit = await places_text_search(
            q,
            bias_bbox=bias_bbox,
            match_name=match_name or q,
            diag=places_diag,
        )
        if not hit:
            continue
        score = float(hit.get("_nameScore") or 0.0)
        # Prefer queries that include the city when scores are close.
        city_key = field_map.get("city")
        city = str(source.get(city_key) or "").strip() if city_key else ""
        if city and _norm(city) in _norm(str(hit.get("label") or "")):
            score += 0.08
        if score > best_score:
            best = hit
            best_score = score
            used_query = q
        # Only stop early on a very strong, city-aligned hit.
        if score >= 0.9:
            break

    if use_llm and (best is None or best_score < 0.5):
        rewritten = await llm_maps_queries(source, prior_query=used_query)
        if rewritten:
            meta["llm_rewrite"] = True
            meta["llm_queries"] = rewritten
        for q in rewritten:
            hit = await places_text_search(
                q,
                bias_bbox=bias_bbox,
                match_name=match_name or q,
                diag=places_diag,
            )
            if not hit:
                continue
            score = float(hit.get("_nameScore") or 0.0)
            city_key = field_map.get("city")
            city = str(source.get(city_key) or "").strip() if city_key else ""
            if city and _norm(city) in _norm(str(hit.get("label") or "")):
                score += 0.08
            if score > best_score:
                best = hit
                best_score = score
                used_query = q
            if score >= 0.9:
                break

    # Refresh _nameScore after city boost for tiering.
    if best is not None:
        best = {**best, "_nameScore": round(min(best_score, 1.0), 3)}
        places_diag.pop("places_error", None)

    meta.update(places_diag)
    meta["places_name_score"] = round(best_score, 3) if best else None
    meta["org_col"] = org_col
    meta["facility_col"] = facility_col
    meta["unresolved_reason"] = unresolved_reason(
        meta, has_chosen=best is not None
    )
    return best, used_query, meta


_SUGGEST_SCHEMA: dict[str, Any] = {
    "type": "object",
    "additionalProperties": False,
    "properties": {
        "name": {"type": ["string", "null"]},
        "city": {"type": ["string", "null"]},
        "state": {"type": ["string", "null"]},
        "address": {"type": ["string", "null"]},
        "displayName": {"type": ["string", "null"]},
        "queryColumns": {
            "type": "array",
            "items": {"type": "string"},
        },
        "rationale": {"type": "string"},
    },
    "required": [
        "name",
        "city",
        "state",
        "address",
        "displayName",
        "queryColumns",
        "rationale",
    ],
}


def heuristic_search_package(
    columns: list[str], samples: list[dict[str, Any]] | None = None
) -> dict[str, Any]:
    """Fallback field packaging when OpenAI is unavailable."""
    lower = [(c, c.lower().strip()) for c in columns]

    def find(*needles: str) -> str | None:
        for raw, key in lower:
            for n in needles:
                if key == n or key.startswith(n) or key.endswith(n):
                    return raw
                # Avoid "name" matching inside "organization".
                if len(n) >= 5 and n in key:
                    return raw
        return None

    name = (
        find("project/facility", "facility", "plant", "site", "title")
        or find("name")
        or find("organization")
        or (columns[0] if columns else None)
    )
    city = find("city", "municipality", "town")
    state = find("state", "province")
    address = find("address", "street", "addr", "location")
    org = find("organization", "operator", "owner")
    # Facility-first Maps package — keep it short (no org in default query).
    ordered = [name, city, state]
    if address:
        ordered.insert(1, address)
    query_columns: list[str] = []
    for c in ordered:
        if c and c not in query_columns:
            query_columns.append(c)
    return {
        "fieldMap": {
            "name": name,
            "city": city,
            "state": state,
            "address": address,
            "displayName": name or org,
        },
        "queryColumns": query_columns,
        "rationale": "Heuristic column match (OpenAI unavailable or skipped).",
    }


async def suggest_search_package(
    columns: list[str],
    samples: list[dict[str, Any]],
) -> dict[str, Any]:
    """Ask OpenAI which columns to package into a Google Maps–style search."""
    settings = get_settings()
    if not (settings.openai_api_key or "").strip() or not columns:
        return heuristic_search_package(columns, samples)

    col_set = set(columns)
    sample_preview = samples[:3]
    prompt = (
        "You package spreadsheet columns for Google Maps / Places facility lookup.\n"
        "Never invent coordinates. Only choose which existing columns to use.\n"
        "Prefer a Project/Facility/Plant column as name — NOT Organization alone "
        "(organizations geocode to offices/HQ). Include org in queryColumns only as "
        "a supporting field when facility names are generic.\n"
        "Pick name (facility/project name), optional address/city/state, displayName.\n"
        "queryColumns: ordered list of column names worth including in the search "
        "string (usually facility + city + state; skip IDs, dates, market sector, "
        "budgets, status, URLs, notes).\n"
        f"Columns: {json.dumps(columns)}\n"
        f"Sample rows: {json.dumps(sample_preview, default=str)[:4000]}\n"
    )
    payload = {
        "model": settings.catalog_ai_model,
        "messages": [
            {
                "role": "system",
                "content": (
                    "You design geocode search packages for facility lists. "
                    "Return only schema-valid JSON. Use exact column names from the list."
                ),
            },
            {"role": "user", "content": prompt},
        ],
        "temperature": 0,
        "response_format": {
            "type": "json_schema",
            "json_schema": {
                "name": "search_ai_package",
                "strict": True,
                "schema": _SUGGEST_SCHEMA,
            },
        },
    }
    try:
        result = await chat_completions(
            messages=payload["messages"],
            temperature=0,
            response_format=payload["response_format"],
            timeout=45.0,
        )
        parsed = json.loads(result.content)
    except ProviderDisabled:
        raise
    except Exception:
        return heuristic_search_package(columns, samples)

    def pick(key: str) -> str | None:
        v = parsed.get(key)
        if isinstance(v, str) and v in col_set:
            return v
        return None

    field_map = {
        "name": pick("name") or heuristic_search_package(columns)["fieldMap"]["name"],
        "city": pick("city"),
        "state": pick("state"),
        "address": pick("address"),
        "displayName": pick("displayName") or pick("name"),
    }
    qcols_raw = parsed.get("queryColumns")
    query_columns: list[str] = []
    if isinstance(qcols_raw, list):
        for c in qcols_raw:
            if isinstance(c, str) and c in col_set and c not in query_columns:
                query_columns.append(c)
    if not query_columns:
        query_columns = [
            c
            for c in (
                field_map.get("name"),
                field_map.get("address"),
                field_map.get("city"),
                field_map.get("state"),
            )
            if c
        ]
    return {
        "fieldMap": field_map,
        "queryColumns": query_columns,
        "rationale": str(parsed.get("rationale") or "").strip()[:400],
    }


def fuzzy_name_score(a: str, b: str) -> float:
    na, nb = _norm(a), _norm(b)
    if not na or not nb:
        return 0.0
    if na == nb:
        return 1.0
    if na in nb or nb in na:
        return 0.85
    ta, tb = set(na.split()), set(nb.split())
    if not ta or not tb:
        return 0.0
    return len(ta & tb) / max(len(ta | tb), 1)


async def join_project_layer(
    db: AsyncSession,
    *,
    project: Project,
    layer_id: UUID,
    name: str,
    city: str | None,
) -> dict[str, Any] | None:
    if not name.strip():
        return None
    try:
        fc = await get_layer_geojson(db, project, layer_id, limit=8000)
    except Exception:
        return None
    features = fc.get("features") if isinstance(fc, dict) else None
    if not isinstance(features, list):
        return None
    best: tuple[float, dict[str, Any]] | None = None
    for feat in features:
        if not isinstance(feat, dict):
            continue
        props = feat.get("properties") if isinstance(feat.get("properties"), dict) else {}
        geom = feat.get("geometry") if isinstance(feat.get("geometry"), dict) else None
        if not geom or geom.get("type") != "Point":
            # Accept first coordinate of MultiPoint / LineString as a weak fallback
            coords = (geom or {}).get("coordinates")
            if geom and geom.get("type") == "MultiPoint" and isinstance(coords, list) and coords:
                first = coords[0]
                if isinstance(first, list) and len(first) >= 2:
                    try:
                        lng, lat = float(first[0]), float(first[1])
                    except (TypeError, ValueError):
                        continue
                else:
                    continue
            else:
                continue
        else:
            coords = geom.get("coordinates")
            if not isinstance(coords, list) or len(coords) < 2:
                continue
            try:
                lng, lat = float(coords[0]), float(coords[1])
            except (TypeError, ValueError):
                continue
        # score against common name fields
        candidates = [
            str(props.get(k) or "")
            for k in (
                "PRIMARY_NAME",
                "FACILITY_NAME",
                "NAME",
                "name",
                "FacilityName",
                "SITE_NAME",
                "TITLE",
            )
        ]
        score = max((fuzzy_name_score(name, c) for c in candidates if c), default=0.0)
        if city:
            city_vals = [
                str(props.get(k) or "")
                for k in ("CITY_NAME", "CITY", "city", "MUNICIPALITY")
            ]
            city_hit = any(fuzzy_name_score(city, c) >= 0.7 for c in city_vals if c)
            if city_hit:
                score = min(1.0, score + 0.1)
            elif any(city_vals):
                score *= 0.85
        if score < 0.55:
            continue
        label = next((c for c in candidates if c.strip()), name)
        cand = {
            "provider": "join",
            "lat": lat,
            "lng": lng,
            "label": label,
            "placeId": None,
            "attribution": f"Project layer {layer_id}",
        }
        if best is None or score > best[0]:
            best = (score, cand)
    if not best:
        return None
    out = dict(best[1])
    out["_joinScore"] = best[0]
    return out


def score_tier(
    *,
    candidates: list[dict[str, Any]],
    bias_bbox: BiasBBox | None,
    require_study: bool,
    in_study: bool | None,
    places_name_score: float | None = None,
) -> tuple[str, dict[str, Any], dict[str, Any] | None]:
    evidence: dict[str, Any] = {
        "join_hit": False,
        "places_hit": False,
        "nominatim_hit": False,
        "provider_agree": False,
        "llm_name_match": None,
        "in_scope": None,
    }
    if places_name_score is not None:
        evidence["places_name_score"] = places_name_score
    if not candidates:
        return "unresolved", evidence, None

    by_p = {c["provider"]: c for c in candidates if c.get("provider")}
    evidence["join_hit"] = "join" in by_p
    evidence["places_hit"] = "places" in by_p
    evidence["nominatim_hit"] = "nominatim" in by_p

    chosen: dict[str, Any] | None = None
    if "join" in by_p:
        chosen = by_p["join"]
        evidence["in_scope"] = True
        return "high", evidence, chosen

    places = by_p.get("places")
    nom = by_p.get("nominatim")
    if places and nom:
        d = haversine_m(places["lat"], places["lng"], nom["lat"], nom["lng"])
        evidence["provider_agree"] = d <= AGREE_M
        evidence["agree_m"] = round(d, 1)

    if places:
        chosen = places
    elif nom:
        chosen = nom
    else:
        return "unresolved", evidence, None

    inside_bbox = in_bbox(float(chosen["lat"]), float(chosen["lng"]), bias_bbox)
    evidence["in_scope"] = inside_bbox if inside_bbox is not None else True
    if bias_bbox and inside_bbox is False:
        return "low", evidence, chosen
    if require_study and in_study is False:
        evidence["in_scope"] = False
        return "low", evidence, chosen

    if places and nom and evidence.get("provider_agree"):
        return "high", evidence, chosen
    # Trust a strong Google Places name match like a human Maps lookup.
    try:
        ns = (
            float(places_name_score)
            if places_name_score is not None
            else float(evidence.get("places_name_score") or 0)
        )
        if places and ns >= 0.55:
            return "high", evidence, chosen
    except (TypeError, ValueError):
        pass
    if places:
        return "medium", evidence, chosen
    if nom:
        return "medium", evidence, chosen
    return "low", evidence, chosen


async def process_row(
    db: AsyncSession,
    *,
    project: Project,
    row: SearchAiRow,
    config: dict[str, Any],
    bias_bbox: BiasBBox | None = None,
) -> None:
    field_map = config.get("fieldMap") if isinstance(config.get("fieldMap"), dict) else {}
    require_study = bool(config.get("requireInStudyArea"))
    join_layer = config.get("joinLayerId")
    source = row.source if isinstance(row.source, dict) else {}
    name_key = field_map.get("name")
    name = str(source.get(name_key) or "").strip() if name_key else ""
    if not name:
        row.status = "skipped"
        row.tier = "unresolved"
        row.error_message = "Empty name"
        return

    query_columns_raw = config.get("queryColumns")
    query_columns: list[str] | None = None
    if isinstance(query_columns_raw, list):
        query_columns = [str(c) for c in query_columns_raw if str(c).strip()]

    variants = build_query_variants(
        source, field_map, query_columns=query_columns
    )
    query = variants[0] if variants else build_query(
        source, field_map, query_columns=query_columns
    )
    row.query = query
    candidates: list[dict[str, Any]] = []
    places_name_score: float | None = None

    if join_layer:
        try:
            jid = UUID(str(join_layer))
            city_key = field_map.get("city")
            city = str(source.get(city_key) or "").strip() if city_key else None
            joined = await join_project_layer(
                db, project=project, layer_id=jid, name=name, city=city
            )
            if joined:
                score = joined.pop("_joinScore", None)
                candidates.append(joined)
                if score is not None:
                    row.evidence = {**(row.evidence or {}), "joinScore": score}
        except (ValueError, TypeError):
            pass

    if not any(c.get("provider") == "join" for c in candidates):
        places, used_q, places_meta = await resolve_places(
            source,
            field_map,
            bias_bbox=bias_bbox,
            query_columns=query_columns,
            # LLM rewrite is slow (stuck-feeling); only use for weak/miss.
            use_llm=False,
        )
        if used_q:
            row.query = used_q
        if places_meta:
            row.evidence = {**(row.evidence or {}), **{
                k: v for k, v in places_meta.items() if k != "places_name_score"
            }}
        if places:
            places_name_score = places.pop("_nameScore", None)
            try:
                places_name_score = (
                    float(places_name_score)
                    if places_name_score is not None
                    else None
                )
            except (TypeError, ValueError):
                places_name_score = None
            candidates.append(places)
        # Nominatim only when Places missed entirely (avoid 1s/row stall).
        need_nom = places is None
        if need_nom:
            # One LLM rewrite attempt before Nominatim when Places missed.
            places2, used_q2, meta2 = await resolve_places(
                source,
                field_map,
                bias_bbox=bias_bbox,
                query_columns=query_columns,
                use_llm=True,
            )
            if meta2:
                row.evidence = {**(row.evidence or {}), **{
                    k: v for k, v in meta2.items() if k != "places_name_score"
                }}
            if places2:
                places_name_score = places2.pop("_nameScore", None)
                try:
                    places_name_score = (
                        float(places_name_score)
                        if places_name_score is not None
                        else None
                    )
                except (TypeError, ValueError):
                    places_name_score = None
                if used_q2:
                    row.query = used_q2
                candidates.append(places2)
                need_nom = False
        if need_nom:
            await asyncio.sleep(1.05)  # Nominatim public rate limit
            nom = await nominatim_search(row.query or query, bias_bbox=bias_bbox)
            if nom:
                candidates.append(nom)

    in_study: bool | None = None
    tier, evidence, chosen = score_tier(
        candidates=candidates,
        bias_bbox=bias_bbox,
        require_study=require_study,
        in_study=None,
        places_name_score=places_name_score,
    )
    if require_study and chosen and chosen.get("provider") != "join":
        in_study = await point_in_study_area(
            db, project.id, float(chosen["lat"]), float(chosen["lng"])
        )
        if in_study is False:
            evidence = {**evidence, "in_scope": False}
            tier = "low"
        elif in_study is True:
            evidence = {**evidence, "in_scope": True}
    row.candidates = candidates
    row.chosen = chosen
    row.evidence = {**(row.evidence or {}), **evidence}
    row.tier = tier
    row.status = "done"
    row.error_message = None


LOCATE_CAP = 80
LOCATE_CONCURRENCY = 3


async def geocode_query_text(
    db: AsyncSession,
    *,
    project: Project,
    query: str,
    bias_bbox: BiasBBox | None = None,
    prefer_nominatim: bool = False,
) -> dict[str, Any]:
    """Geocode one name/address string (Dataset AI Column → Locate)."""
    _ = (db, project)
    q = " ".join((query or "").split()).strip()
    if not q or is_placeholder_facility_name(q):
        return {
            "ok": False,
            "query": q,
            "tier": "unresolved",
            "reason": "Empty or placeholder name",
        }
    source = {"name": q}
    field_map = {"name": "name"}
    query_columns = ["name"]
    candidates: list[dict[str, Any]] = []
    places_name_score: float | None = None
    used_q = q
    places = None
    used_q2 = None
    places_meta: dict[str, Any] | None = None
    if not prefer_nominatim:
        places, used_q2, places_meta = await resolve_places(
            source,
            field_map,
            bias_bbox=bias_bbox,
            query_columns=query_columns,
            use_llm=False,
        )
    if used_q2:
        used_q = used_q2
    evidence: dict[str, Any] = dict(places_meta or {})
    if places:
        places_name_score = places.pop("_nameScore", None)
        try:
            places_name_score = (
                float(places_name_score) if places_name_score is not None else None
            )
        except (TypeError, ValueError):
            places_name_score = None
        candidates.append(places)
    if not candidates and not prefer_nominatim:
        places2, used_q3, meta2 = await resolve_places(
            source,
            field_map,
            bias_bbox=bias_bbox,
            query_columns=query_columns,
            use_llm=True,
        )
        if meta2:
            evidence.update(meta2)
        if places2:
            places_name_score = places2.pop("_nameScore", None)
            try:
                places_name_score = (
                    float(places_name_score)
                    if places_name_score is not None
                    else None
                )
            except (TypeError, ValueError):
                places_name_score = None
            if used_q3:
                used_q = used_q3
            candidates.append(places2)
    if not candidates:
        await asyncio.sleep(1.05)
        nom = await nominatim_search(used_q or q, bias_bbox=bias_bbox)
        if nom:
            candidates.append(nom)

    tier, scored, chosen = score_tier(
        candidates=candidates,
        bias_bbox=bias_bbox,
        require_study=False,
        in_study=None,
        places_name_score=places_name_score,
    )
    evidence.update(scored)
    if not chosen:
        return {
            "ok": False,
            "query": used_q,
            "tier": tier,
            "reason": unresolved_reason(evidence, has_chosen=False),
        }
    try:
        lat = float(chosen["lat"])
        lng = float(chosen["lng"])
    except (KeyError, TypeError, ValueError):
        return {
            "ok": False,
            "query": used_q,
            "tier": "unresolved",
            "reason": "Geocoder returned a hit without coordinates",
        }
    return {
        "ok": True,
        "query": used_q,
        "lat": lat,
        "lng": lng,
        "label": str(chosen.get("label") or q),
        "provider": chosen.get("provider"),
        "tier": tier,
    }


async def locate_queries(
    db: AsyncSession,
    *,
    project: Project,
    items: list[dict[str, str]],
    prefer_nominatim: bool = False,
) -> list[dict[str, Any]]:
    """Batch geocode for Dataset AI. Caps at LOCATE_CAP."""
    capped = items[:LOCATE_CAP]
    bbox = await project_study_bbox(db, project.id)
    sem = asyncio.Semaphore(LOCATE_CONCURRENCY)

    async def one(item: dict[str, str]) -> dict[str, Any]:
        row_id = str(item.get("id") or "").strip()
        query = str(item.get("query") or "").strip()
        async with sem:
            result = await geocode_query_text(
                db,
                project=project,
                query=query,
                bias_bbox=bbox,
                prefer_nominatim=prefer_nominatim,
            )
        return {"id": row_id, **result}

    return list(await asyncio.gather(*[one(it) for it in capped]))


async def create_run(
    db: AsyncSession,
    *,
    project_id: UUID,
    owner_id: UUID,
    rows: list[dict[str, Any]],
    config: dict[str, Any],
) -> SearchAiRun:
    if not rows:
        raise HTTPException(status_code=400, detail="No rows to search")
    if len(rows) > ROW_CAP:
        raise HTTPException(
            status_code=400,
            detail=f"Row cap is {ROW_CAP}. Split the CSV or filter first.",
        )

    cfg = dict(config or {})
    field_map = cfg.get("fieldMap") if isinstance(cfg.get("fieldMap"), dict) else {}
    field_map = dict(field_map)

    # Package columns once from header + samples (OpenAI when keyed).
    columns: list[str] = []
    for src in rows[:5]:
        if isinstance(src, dict):
            for k in src.keys():
                sk = str(k)
                if sk not in columns:
                    columns.append(sk)
    samples = [src for src in rows[:3] if isinstance(src, dict)]
    if columns and (
        not field_map.get("name")
        or not isinstance(cfg.get("queryColumns"), list)
        or not cfg.get("queryColumns")
    ):
        pkg = await suggest_search_package(columns, samples)
        pkg_map = pkg.get("fieldMap") if isinstance(pkg.get("fieldMap"), dict) else {}
        for key in ("name", "city", "state", "address", "displayName"):
            if not field_map.get(key) and pkg_map.get(key):
                field_map[key] = pkg_map[key]
        if not isinstance(cfg.get("queryColumns"), list) or not cfg.get("queryColumns"):
            cfg["queryColumns"] = pkg.get("queryColumns") or []
        if pkg.get("rationale"):
            cfg["packageRationale"] = pkg["rationale"]

    # If the user mapped Organization as Name but a facility column exists,
    # prefer the facility for geocoding (org alone → HQ / city hall).
    name_l = str(field_map.get("name") or "").lower()
    if "organiz" in name_l or name_l in {"operator", "owner"}:
        fac = next(
            (
                c
                for c in columns
                if any(
                    n in c.lower()
                    for n in ("facility", "plant", "project/facility", "site")
                )
            ),
            None,
        )
        if fac and fac != field_map.get("name"):
            field_map["displayName"] = field_map.get("displayName") or field_map.get(
                "name"
            )
            field_map["name"] = fac
            qcols = list(cfg.get("queryColumns") or [])
            if fac not in qcols:
                qcols = [fac, *[c for c in qcols if c != fac]]
            cfg["queryColumns"] = qcols
            cfg["packageRationale"] = (
                (cfg.get("packageRationale") or "")
                + " Coerced Name from Organization → facility column for Places."
            ).strip()

    cfg["fieldMap"] = field_map
    if not field_map.get("name"):
        raise HTTPException(status_code=400, detail="fieldMap.name is required")

    run = SearchAiRun(
        id=uuid4(),
        project_id=project_id,
        owner_id=owner_id,
        status="pending",
        config=cfg,
        row_count=len(rows),
        done_count=0,
    )
    db.add(run)
    await db.flush()
    for i, src in enumerate(rows):
        if not isinstance(src, dict):
            continue
        clean = {str(k): str(v) if v is not None else "" for k, v in src.items()}
        db.add(
            SearchAiRow(
                id=uuid4(),
                run_id=run.id,
                row_index=i,
                source=clean,
                query="",
                status="pending",
            )
        )
    await db.commit()
    await db.refresh(run)
    return run


async def process_run(db: AsyncSession, run_id: UUID) -> SearchAiRun:
    result = await db.execute(
        select(SearchAiRun)
        .where(SearchAiRun.id == run_id)
        .options(selectinload(SearchAiRun.rows))
    )
    run = result.scalar_one_or_none()
    if not run:
        raise HTTPException(status_code=404, detail="Run not found")
    project = await db.get(Project, run.project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    owner = await db.get(User, run.owner_id)
    cfg0 = dict(run.config or {})
    purpose = str(cfg0.get("purpose") or "")
    method0 = str(cfg0.get("method") or "find_coordinates")
    surface = (
        "sheets.find"
        if purpose == "find_metrics" or method0 == "general_search"
        else "sheets.locate"
    )
    if owner is None:
        return await _process_run_body(db, run_id)
    async with usage_bind(db, owner, project=project, surface=surface):
        return await _process_run_body(db, run_id)


async def _process_run_body(db: AsyncSession, run_id: UUID) -> SearchAiRun:
    result = await db.execute(
        select(SearchAiRun)
        .where(SearchAiRun.id == run_id)
        .options(selectinload(SearchAiRun.rows))
    )
    run = result.scalar_one_or_none()
    if not run:
        raise HTTPException(status_code=404, detail="Run not found")
    project = await db.get(Project, run.project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    settings = get_settings()
    cfg = dict(run.config or {})
    method = str(cfg.get("method") or "find_coordinates").strip()
    if method not in {"find_coordinates", "general_search"}:
        method = "find_coordinates"

    if method == "general_search":
        key_present = bool((getattr(settings, "tavily_api_key", None) or "").strip())
        pipeline_mode = str(cfg.get("intelligencePipeline") or "v1").strip().lower()
        if pipeline_mode not in ("legacy", "v1"):
            pipeline_mode = "v1"
        cfg["intelligencePipeline"] = pipeline_mode
        cfg["_searchDiag"] = {
            "version": "general_search_v1",
            "processVersion": SEARCH_AI_PROCESS_VERSION,
            "method": method,
            "intelligencePipeline": pipeline_mode,
            "tavilyKeyPresent": key_present,
            "primaryProvider": (
                "tavily+docs_ai" if pipeline_mode == "v1" else "tavily"
            )
            if key_present
            else None,
            "researchQuestionCount": len(cfg.get("researchQuestions") or [])
            if isinstance(cfg.get("researchQuestions"), list)
            else 0,
        }
        run.config = cfg
        await db.refresh(run, attribute_names=["status"])
        if run.status == "paused":
            await db.commit()
            await db.refresh(run)
            return run
        run.status = "running"
        await db.commit()
        ordered = sorted(run.rows, key=lambda r: r.row_index)
        done = sum(1 for r in ordered if r.status == "done")
        run.done_count = done
        await db.commit()
        try:
            for row in ordered:
                await db.refresh(run, attribute_names=["status"])
                if run.status == "paused":
                    await db.commit()
                    await db.refresh(run)
                    return run
                if row.status == "done":
                    continue
                # Refresh config each row in case pause/resume mutated it.
                row_cfg = dict(run.config or {})
                row_cfg["intelligencePipeline"] = pipeline_mode
                try:
                    await process_general_search_row(
                        db,
                        row=row,
                        config=row_cfg,
                        run_id=run.id,
                    )
                    if row.status != "done":
                        row.status = "done"
                except Exception as row_exc:  # noqa: BLE001
                    # Never stall the whole job on one bad row.
                    row.status = "done"
                    row.tier = "unresolved"
                    row.chosen = None
                    row.evidence = {
                        "method": "general_search",
                        "provider": "tavily+docs_ai",
                        "pipeline": pipeline_mode,
                        "processVersion": SEARCH_AI_PROCESS_VERSION,
                        "unresolved_reason": f"Row failed: {str(row_exc)[:280]}",
                        "hits": [],
                        "answer": None,
                        "answers": [],
                    }
                    row.detail_bundle_id = None
                done += 1
                run.done_count = done
                await db.commit()
            await db.refresh(run, attribute_names=["status"])
            if run.status != "paused":
                run.status = "completed"
                run.done_count = done
                await db.commit()
        except Exception as exc:  # noqa: BLE001
            run.status = "error"
            run.error_message = str(exc)[:500]
            await db.commit()
        await db.refresh(run)
        return run

    key_present = bool((settings.google_places_api_key or "").strip())
    probe_diag: dict[str, Any] = {}
    probe = await places_text_search(
        "Oxnard Wastewater Treatment Plant, Oxnard, CA",
        diag=probe_diag,
    )
    cfg["_geocodeDiag"] = {
        "version": GEOCODE_VERSION,
        "method": method,
        "placesKeyPresent": key_present,
        "placesProbeOk": probe is not None,
        "placesProbeError": probe_diag.get("places_error"),
        "placesHttp": probe_diag.get("places_http"),
        "primaryProvider": "places" if key_present else "nominatim",
    }
    run.config = cfg
    await db.refresh(run, attribute_names=["status"])
    if run.status == "paused":
        await db.commit()
        await db.refresh(run)
        return run
    run.status = "running"
    await db.commit()

    bias_bbox = await project_study_bbox(db, project.id)

    ordered = sorted(run.rows, key=lambda r: r.row_index)
    done = sum(1 for r in ordered if r.status == "done")
    run.done_count = done
    await db.commit()
    try:
        for row in ordered:
            await db.refresh(run, attribute_names=["status"])
            if run.status == "paused":
                await db.commit()
                await db.refresh(run)
                return run
            if row.status == "done":
                continue
            await process_row(
                db,
                project=project,
                row=row,
                config=run.config or {},
                bias_bbox=bias_bbox,
            )
            # Stamp unresolved_reason after scoring for empty chosen.
            if not row.chosen:
                ev = dict(row.evidence or {})
                ev["unresolved_reason"] = unresolved_reason(ev, has_chosen=False)
                row.evidence = ev
            done += 1
            run.done_count = done
            await db.commit()
        await db.refresh(run, attribute_names=["status"])
        if run.status != "paused":
            run.status = "completed"
            run.done_count = done
            await db.commit()
    except Exception as exc:  # noqa: BLE001
        run.status = "error"
        run.error_message = str(exc)[:500]
        await db.commit()
    await db.refresh(run)
    return run


async def pause_run(db: AsyncSession, run_id: UUID, project_id: UUID) -> SearchAiRun:
    run = await get_run(db, run_id, project_id)
    if run.status in {"running", "pending"}:
        run.status = "paused"
        await db.commit()
    # Re-load with rows — commit expires relationships; lazy load fails under async.
    return await get_run(db, run_id, project_id)


async def resume_run(db: AsyncSession, run_id: UUID, project_id: UUID) -> SearchAiRun:
    run = await get_run(db, run_id, project_id)
    if run.status == "paused":
        run.status = "running"
        await db.commit()
    return await get_run(db, run_id, project_id)


async def process_general_search_row(
    db: AsyncSession,
    *,
    row: SearchAiRow,
    config: dict[str, Any],
    run_id: UUID,
) -> None:
    """Tavily research → summary + source links stored on the row (bundle-ready).

    Default ``intelligencePipeline`` is ``v1`` (discover → extract → hop → rank
    → ground → cite). Set ``legacy`` for the previous single Tavily hop only.
    """
    pipeline_mode = str(config.get("intelligencePipeline") or "v1").strip().lower()
    if pipeline_mode not in ("legacy", "v1"):
        pipeline_mode = "v1"
    if pipeline_mode == "v1":
        # Late import avoids circular dependency with search_ai_intel.
        from app.services.search_ai_intel import run_intelligence_v1

        await run_intelligence_v1(row=row, config=config, run_id=run_id)
        # Stamp process version (intel also sets pipeline=v1 on evidence).
        if isinstance(row.evidence, dict):
            row.evidence = {
                **row.evidence,
                "processVersion": SEARCH_AI_PROCESS_VERSION,
            }
        await db.flush()
        return

    # --- Legacy single-hop path (rollback) ---
    field_map = config.get("fieldMap") or {}
    query_columns = config.get("queryColumns") or []
    source = row.source if isinstance(row.source, dict) else {}
    domain_context = (
        config.get("domainContext")
        if isinstance(config.get("domainContext"), str)
        else None
    )
    query, display_name, place_bits = build_general_search_query(
        source,
        field_map,
        query_columns=query_columns,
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
            "provider": "tavily",
            "pipeline": "legacy",
            "unresolved_reason": (
                "Skipped placeholder / empty name (e.g. Unknown, N/A, --)"
            ),
            "hits": [],
            "answer": None,
        }
        row.detail_bundle_id = None
        await db.flush()
        return

    packed = await detail_web_hits(
        query,
        limit=5,
        include_answer=True,
        search_depth="advanced",
        answer_char_limit=2500,
    )
    hits = packed.get("hits") or []
    answer = packed.get("answer")
    if not hits:
        row.tier = "unresolved"
        row.status = "done"
        row.chosen = None
        row.candidates = []
        row.evidence = {
            "method": "general_search",
            "provider": "tavily",
            "pipeline": "legacy",
            "unresolved_reason": (
                "No Tavily results (check TAVILY_API_KEY) or empty query"
            ),
            "hits": [],
            "answer": None,
        }
        row.detail_bundle_id = None
        await db.flush()
        return

    ok_match, match_reason = general_search_entity_match(
        name=display_name or query,
        place_bits=place_bits,
        hits=hits,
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
            for h in hits
        ]
        row.evidence = {
            "method": "general_search",
            "provider": "tavily",
            "pipeline": "legacy",
            "unresolved_reason": match_reason,
            "hits": hits,
            "answer": answer,
        }
        row.detail_bundle_id = None
        await db.flush()
        return

    summary = await synthesize_facility_summary(
        name=display_name or query,
        query=query,
        hits=hits,
        tavily_answer=answer if isinstance(answer, str) else None,
    )
    if not summary.strip():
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
            for h in hits
        ]
        row.evidence = {
            "method": "general_search",
            "provider": "tavily",
            "pipeline": "legacy",
            "unresolved_reason": (
                "Sources look like the wrong entity; no facility briefing produced"
            ),
            "hits": hits,
            "answer": answer,
        }
        row.detail_bundle_id = None
        await db.flush()
        return

    # Prefer a non-PDF landing page so Bundles opens as text, not native PDF.
    primary_url = None
    primary_title = None
    for h in hits:
        url = str(h.get("url") or "").strip()
        if url and not _looks_like_pdf_url(url):
            primary_url = url
            primary_title = str(h.get("title") or url).strip()
            break
    if not primary_url:
        primary_url = str(hits[0].get("url") or "").strip() or None
        primary_title = str(hits[0].get("title") or primary_url or "").strip()

    source_items: list[str] = []
    source_segments: list[list[dict[str, str]]] = []
    references: list[dict[str, str]] = []
    for h in hits:
        url = str(h.get("url") or "").strip()
        if not url:
            continue
        label = str(h.get("title") or url).strip() or url
        if _looks_like_pdf_url(url) and not label.lower().startswith("[pdf]"):
            label = f"[PDF] {label}"
        source_items.append(label)
        source_segments.append([{"text": label, "href": url}])
        references.append({"label": label, "url": url})
    blocks: list[dict[str, Any]] = [
        {"type": "heading", "level": 2, "text": "Summary"},
        {
            "type": "paragraph",
            "text": summary[:4500] + ("…" if len(summary) > 4500 else ""),
        },
    ]
    if source_items:
        blocks.append({"type": "heading", "level": 2, "text": "Sources"})
        blocks.append(
            {
                "type": "list",
                "items": source_items,
                "itemSegments": source_segments,
            }
        )
    bundle_id = f"sai-gs-{run_id.hex[:8]}-{row.row_index}"
    title = (display_name or "").strip() or str(primary_title or query)
    bundle = {
        "id": bundle_id,
        "sourceId": bundle_id,
        "title": title[:200],
        "pageUrl": primary_url,
        "status": "ready",
        "blocks": blocks,
        "references": references,
        "extractVersion": 12,
    }
    row.tier = "high"
    row.status = "done"
    row.chosen = {
        "label": title[:200],
        "provider": "tavily",
        "lat": None,
        "lng": None,
        "confidence": 0.8,
    }
    row.candidates = [
        {
            "label": h.get("title") or h.get("url"),
            "provider": "tavily",
            "url": h.get("url"),
            "snippet": h.get("snippet"),
        }
        for h in hits
    ]
    row.evidence = {
        "method": "general_search",
        "provider": "tavily",
        "pipeline": "legacy",
        "processVersion": SEARCH_AI_PROCESS_VERSION,
        "hits": hits,
        "answer": summary,
        "tavilyAnswer": answer,
        "bundle": bundle,
    }
    row.detail_bundle_id = bundle_id
    await db.flush()


async def get_run(db: AsyncSession, run_id: UUID, project_id: UUID) -> SearchAiRun:
    result = await db.execute(
        select(SearchAiRun)
        .where(SearchAiRun.id == run_id, SearchAiRun.project_id == project_id)
        .options(selectinload(SearchAiRun.rows))
    )
    run = result.scalar_one_or_none()
    if not run:
        raise HTTPException(status_code=404, detail="Run not found")
    return run


def run_to_out(run: SearchAiRun) -> dict[str, Any]:
    rows = sorted(run.rows or [], key=lambda r: r.row_index)
    cfg = run.config or {}
    return {
        "id": str(run.id),
        "projectId": str(run.project_id),
        "status": run.status,
        "config": cfg,
        "geocodeDiag": cfg.get("_geocodeDiag")
        if isinstance(cfg.get("_geocodeDiag"), dict)
        else None,
        "rowCount": run.row_count,
        "doneCount": run.done_count,
        "errorMessage": run.error_message,
        "rows": [
            {
                "index": r.row_index,
                "source": r.source or {},
                "query": r.query or "",
                "tier": r.tier,
                "candidates": r.candidates or [],
                "chosen": r.chosen,
                "evidence": r.evidence or {},
                "unresolvedReason": (
                    (r.evidence or {}).get("unresolved_reason")
                    if not r.chosen
                    else None
                ),
                "status": r.status,
                "error": r.error_message,
                "detailBundleId": r.detail_bundle_id,
            }
            for r in rows
        ],
    }


async def export_point_layer(
    db: AsyncSession,
    *,
    project_id: UUID,
    run_id: UUID,
    title: str,
    min_tier: str = "all",
) -> ProjectLayer:
    run = await get_run(db, run_id, project_id)
    if min_tier == "high":
        allowed = {"high"}
    elif min_tier == "medium":
        allowed = {"high", "medium"}
    else:
        allowed = {"high", "medium", "low", "unresolved"}
    points: list[tuple[float, float, dict[str, Any]]] = []
    for r in sorted(run.rows or [], key=lambda x: x.row_index):
        if r.tier not in allowed:
            continue
        chosen = r.chosen if isinstance(r.chosen, dict) else None
        if not chosen:
            continue
        try:
            lat = float(chosen["lat"])
            lng = float(chosen["lng"])
        except (KeyError, TypeError, ValueError):
            continue
        props = dict(r.source or {})
        # Stable, readable key order: identity → address → geo → rest
        preferred = [
            "Facility Name",
            "Facility_Name",
            "facility_name",
            "Plant Name",
            "Plant_Name",
            "plant_name",
            "Project Name",
            "Project_Name",
            "project_name",
            "Name",
            "name",
            "Title",
            "title",
            "Address",
            "address",
            "City",
            "city",
            "State",
            "state",
        ]
        ordered: dict[str, Any] = {}
        used: set[str] = set()
        for key in preferred:
            if key in props and key not in used:
                ordered[key] = props[key]
                used.add(key)
        for key, val in props.items():
            if key not in used:
                ordered[key] = val
                used.add(key)
        ordered["Latitude"] = lat
        ordered["Longitude"] = lng
        ordered["Address"] = str(
            chosen.get("label") or ordered.get("Address") or ""
        )
        ordered["__search_ai_tier"] = r.tier
        ordered["__search_ai_query"] = r.query
        ordered["__search_ai_provider"] = chosen.get("provider")
        ordered["__search_ai_label"] = chosen.get("label")
        if chosen.get("placeId"):
            ordered["__search_ai_place_id"] = chosen.get("placeId")
        points.append((lng, lat, ordered))

    if not points:
        raise HTTPException(
            status_code=400,
            detail="No rows with coordinates to export",
        )

    existing = (
        await db.execute(
            text("SELECT COUNT(*) FROM project_layers WHERE project_id = :pid"),
            {"pid": str(project_id)},
        )
    ).scalar_one()
    if int(existing) >= 200:
        raise HTTPException(status_code=400, detail="Layer limit reached")

    layer = ProjectLayer(
        id=uuid4(),
        project_id=project_id,
        catalog_source_id=None,
        catalog_layer_id=f"search-ai-{uuid4().hex[:12]}",
        layer_key=f"search-ai:{run_id}:{uuid4().hex[:6]}",
        dimension="derived",
        display_title=(title or "Search AI Points")[:300],
        status="clipped",
        sort_order=int(existing) + 1,
        feature_count=len(points),
        error_message=json.dumps(
            {"derived": True, "searchAiRunId": str(run_id), "minTier": min_tier}
        ),
    )
    db.add(layer)
    await db.flush()

    for lng, lat, props in points:
        await db.execute(
            text(
                """
                INSERT INTO project_layer_features (id, project_layer_id, properties, geom)
                VALUES (
                  :id, :lid, CAST(:props AS jsonb),
                  ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)
                )
                """
            ),
            {
                "id": str(uuid4()),
                "lid": str(layer.id),
                "props": json.dumps(props),
                "lng": lng,
                "lat": lat,
            },
        )
    await db.commit()
    await db.refresh(layer)
    return layer


async def detail_web_hits(
    query: str,
    *,
    limit: int = 3,
    include_answer: bool = False,
    search_depth: str = "basic",
    answer_char_limit: int = 1200,
    include_domains: list[str] | None = None,
) -> dict[str, Any]:
    """Fetch research via Tavily when configured.

    Returns ``{"hits": [...], "answer": str | None}``.
    """
    settings = get_settings()
    key = (getattr(settings, "tavily_api_key", None) or "").strip()
    empty: dict[str, Any] = {"hits": [], "answer": None}
    if not key or not query.strip():
        return empty
    await assert_provider_enabled("tavily")
    await require_credits("search.web", estimate=1)
    depth = search_depth if search_depth in ("basic", "advanced") else "basic"
    payload: dict[str, Any] = {
        "api_key": key,
        "query": query,
        "search_depth": depth,
        "max_results": limit,
        "include_answer": include_answer,
    }
    domains = [
        d.strip()
        for d in (include_domains or [])
        if isinstance(d, str) and d.strip()
    ]
    if domains:
        payload["include_domains"] = domains[:20]
    async with httpx.AsyncClient(timeout=45.0) as client:
        res = await client.post(
            "https://api.tavily.com/search",
            json=payload,
        )
    if res.status_code != 200:
        await record_event(
            "search.web", "tavily", units=0, ok=False, meta={"http": res.status_code}
        )
        return empty
    data = res.json()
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
