"""Generalized query planning for research discovery.

Splits a long user question into a few search queries and optional
domain biases. Agency → domain mapping is general (EPA, DOE, …), not
topic-specific hardcodes.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

# Query text cues → preferred domains (soft bias for one fan-out pass).
_AGENCY_DOMAIN_CUES: list[tuple[re.Pattern[str], list[str]]] = [
    (re.compile(r"\bepa\b|environmental protection agency", re.I), ["epa.gov"]),
    (re.compile(r"\bdoe\b|department of energy|energy\.gov", re.I), ["energy.gov"]),
    (re.compile(r"\busgs\b|geological survey", re.I), ["usgs.gov"]),
    (re.compile(r"\bcdc\b|centers for disease", re.I), ["cdc.gov"]),
    (re.compile(r"\bnoaa\b", re.I), ["noaa.gov"]),
    (re.compile(r"\busda\b|department of agriculture", re.I), ["usda.gov"]),
    (re.compile(r"\bfema\b", re.I), ["fema.gov"]),
    (re.compile(r"\bhud\b", re.I), ["hud.gov"]),
    (re.compile(r"\bwho\b|world health organization", re.I), ["who.int"]),
    (
        re.compile(
            r"waterboards\.ca\.gov|state water resources control board|"
            r"california water board",
            re.I,
        ),
        ["waterboards.ca.gov"],
    ),
    (
        re.compile(r"\bcarbb?\b|air resources board|arb\.ca\.gov", re.I),
        ["arb.ca.gov", "ww2.arb.ca.gov"],
    ),
]

_DOC_CUE = re.compile(
    r"\b(pdf|report|guidance|manual|white ?paper|technical document|"
    r"fact ?sheet|documentation|publication)\b",
    re.I,
)


@dataclass
class QueryPlan:
    """A small set of search passes derived from one user question."""

    queries: list[str] = field(default_factory=list)
    # Parallel list (or None) of include_domains for each query.
    domain_filters: list[list[str] | None] = field(default_factory=list)
    prefer_documents: bool = False


def _trim(q: str, n: int = 400) -> str:
    t = " ".join(q.split())
    return t if len(t) <= n else t[: n - 1].rstrip() + "…"


def plan_research_queries(
    question: str,
    *,
    max_queries: int = 4,
    prefer_gov: bool = True,
    prefer_pdfs: bool = False,
) -> QueryPlan:
    q = " ".join((question or "").split()).strip()
    if not q:
        return QueryPlan()

    prefer_docs = prefer_pdfs or bool(_DOC_CUE.search(q))
    queries: list[str] = [_trim(q)]
    domains: list[list[str] | None] = [None]

    # Agency-biased pass only when Prefer .gov is on and the query names one.
    if prefer_gov:
        for pat, doms in _AGENCY_DOMAIN_CUES:
            if pat.search(q):
                tip = doms[0]
                queries.append(_trim(f"{q} site:{tip}"))
                domains.append(list(doms))
                break

        # Soft civic pass when the question asks for official / government sources.
        if re.search(r"\b(official|government|federal|state agency|\.gov)\b", q, re.I):
            queries.append(_trim(f"{q} (site:.gov OR official guidance OR agency report)"))
            domains.append(None)

    # Document / PDF pass when the user asks for reports or Prefer PDFs is on.
    if prefer_docs:
        queries.append(
            _trim(f"{q} (filetype:pdf OR technical report OR guidance document)")
        )
        domains.append(None)

    # Facet split: if the question has multiple clauses, search a shorter core.
    parts = re.split(r"[;\n]|\band then\b|\bafter that\b", q, flags=re.I)
    parts = [p.strip(" ,.") for p in parts if len(p.strip()) > 40]
    if len(parts) >= 2:
        core = parts[0]
        if core.lower() not in {x.lower() for x in queries}:
            queries.append(_trim(core))
            domains.append(None)

    # Dedupe while preserving order.
    seen: set[str] = set()
    out_q: list[str] = []
    out_d: list[list[str] | None] = []
    for qi, di in zip(queries, domains):
        key = qi.lower()
        if key in seen:
            continue
        seen.add(key)
        out_q.append(qi)
        out_d.append(di)
        if len(out_q) >= max_queries:
            break

    return QueryPlan(
        queries=out_q,
        domain_filters=out_d,
        prefer_documents=prefer_docs,
    )


def plan_single_facet_query(
    question: str,
    *,
    prefer_gov: bool = True,
    prefer_pdfs: bool = False,
) -> QueryPlan:
    """Search a pre-planned facet as-is, plus a PDF pass when docs are asked."""
    q = " ".join((question or "").split()).strip()
    if not q:
        return QueryPlan()
    queries = [_trim(q)]
    domains: list[list[str] | None] = [None]
    prefer_docs = prefer_pdfs or bool(_DOC_CUE.search(q)) or bool(
        re.search(r"\bcase stud", q, re.I)
    )
    if prefer_gov:
        for pat, doms in _AGENCY_DOMAIN_CUES:
            if pat.search(q):
                queries.append(_trim(f"{q} site:{doms[0]}"))
                domains.append(list(doms))
                break
    if prefer_docs:
        extra = _trim(f"{q} (filetype:pdf OR technical report OR case study)")
        if extra.lower() not in {x.lower() for x in queries}:
            queries.append(extra)
            domains.append(None)
    return QueryPlan(
        queries=queries,
        domain_filters=domains,
        prefer_documents=prefer_docs,
    )
