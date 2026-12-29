"""Bibliographic fields from HTML, PDF info, and Crossref (DOI only).

Crossref is free (no API key). We only call it when a DOI is already on the
page — never a fuzzy title search, which mis-cites generic web articles.
"""

from __future__ import annotations

import html as html_module
import io
import json
import logging
import os
import re
from typing import Any
from urllib.parse import urlparse

import httpx

logger = logging.getLogger(__name__)

_DOI_RE = re.compile(r"\b(10\.\d{4,9}/[-._;()/:A-Z0-9]+)\b", re.I)
_YEAR_RE = re.compile(r"\b((?:19|20)\d{2})\b")
_META_TAG_RE = re.compile(r"<meta\b([^>]*)/?>", re.I)
_ATTR_RE = re.compile(
    r"""([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))""",
    re.I,
)
_LD_JSON_RE = re.compile(
    r'<script[^>]+type=["\']application/ld\+json["\'][^>]*>([\s\S]*?)</script>',
    re.I,
)
_TITLE_RE = re.compile(r"<title[^>]*>([\s\S]*?)</title>", re.I)
_TAG_RE = re.compile(r"<[^>]+>")

_AUTHOR_KEYS = (
    "citation_author",
    "dc.creator",
    "dcterms.creator",
    "author",
    "article:author",
    "parsely-author",
)
_TITLE_KEYS = (
    "citation_title",
    "dc.title",
    "dcterms.title",
    "og:title",
    "twitter:title",
    "parsely-title",
)
_DATE_KEYS = (
    "citation_publication_date",
    "citation_date",
    "article:published_time",
    "og:published_time",
    "dc.date",
    "dcterms.date",
    "date",
    "parsely-pub-date",
    "citation_online_date",
)
_SITE_KEYS = (
    "og:site_name",
    "citation_journal_title",
    "citation_publisher",
    "dc.publisher",
    "publisher",
    "application-name",
)
_DOI_KEYS = ("citation_doi", "dc.identifier", "doi")

_CROSSREF_TIMEOUT_S = 4.0


def _clean(text: str | None) -> str:
    t = html_module.unescape(_TAG_RE.sub("", text or ""))
    t = re.sub(r"\s+", " ", t).strip()
    return t


def _attr_map(raw: str) -> dict[str, str]:
    out: dict[str, str] = {}
    for m in _ATTR_RE.finditer(raw or ""):
        key = (m.group(1) or "").strip().lower()
        val = m.group(2) or m.group(3) or m.group(4) or ""
        if key:
            out[key] = html_module.unescape(val).strip()
    return out


def _meta_values(html: str) -> dict[str, list[str]]:
    found: dict[str, list[str]] = {}
    for tag in _META_TAG_RE.finditer(html or ""):
        attrs = _attr_map(tag.group(1) or "")
        key = (
            attrs.get("name")
            or attrs.get("property")
            or attrs.get("itemprop")
            or ""
        ).strip().lower()
        val = _clean(attrs.get("content") or attrs.get("value") or "")
        if not key or not val:
            continue
        found.setdefault(key, []).append(val)
    return found


def _first(meta: dict[str, list[str]], keys: tuple[str, ...]) -> str | None:
    for k in keys:
        rows = meta.get(k) or []
        if rows and rows[0]:
            return rows[0]
    return None


def _all(meta: dict[str, list[str]], keys: tuple[str, ...]) -> list[str]:
    out: list[str] = []
    seen: set[str] = set()
    for k in keys:
        for v in meta.get(k) or []:
            t = _clean(v)
            low = t.lower()
            if t and low not in seen:
                seen.add(low)
                out.append(t)
    return out


def year_from_text(text: str | None) -> str | None:
    if not text:
        return None
    m = _YEAR_RE.search(text)
    return m.group(1) if m else None


def split_title_and_site(title: str | None) -> tuple[str, str | None]:
    raw = _clean(title)
    if not raw:
        return "", None
    parts = re.split(r"\s+[|\u2013\u2014]\s+", raw)
    if len(parts) >= 2:
        work = parts[0].strip()
        site = " | ".join(p.strip() for p in parts[1:] if p.strip())
        if work and site and len(site) < 80:
            return work, site
    return raw, None


def site_from_url(url: str | None) -> str | None:
    if not (url or "").strip():
        return None
    try:
        host = urlparse(url).hostname or ""
    except ValueError:
        return None
    host = host.lower().removeprefix("www.")
    return host or None


def _ld_name(node: Any) -> str | None:
    if isinstance(node, str):
        return _clean(node) or None
    if isinstance(node, dict):
        for key in ("name", "legalName"):
            n = _clean(str(node.get(key) or ""))
            if n:
                return n
    return None


def _ld_authors(node: Any) -> list[str]:
    authors = node.get("author") if isinstance(node, dict) else None
    if authors is None:
        authors = node.get("creator") if isinstance(node, dict) else None
    if authors is None:
        return []
    if not isinstance(authors, list):
        authors = [authors]
    out: list[str] = []
    for item in authors:
        name = _ld_name(item)
        if name:
            out.append(name)
    return out


def _walk_ld(node: Any, acc: list[dict[str, Any]]) -> None:
    if isinstance(node, list):
        for item in node:
            _walk_ld(item, acc)
        return
    if not isinstance(node, dict):
        return
    if "@graph" in node:
        _walk_ld(node.get("@graph"), acc)
        return
    acc.append(node)


def _from_json_ld(html: str) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for m in _LD_JSON_RE.finditer(html or ""):
        raw = (m.group(1) or "").strip()
        if not raw:
            continue
        try:
            data = json.loads(raw)
        except json.JSONDecodeError:
            continue
        nodes: list[dict[str, Any]] = []
        _walk_ld(data, nodes)
        for node in nodes:
            types = node.get("@type") or node.get("type") or ""
            if isinstance(types, list):
                types = " ".join(str(t) for t in types)
            types_l = str(types).lower()
            authors = _ld_authors(node)
            if authors and "authors" not in out:
                out["authors"] = authors
            headline = _clean(str(node.get("headline") or node.get("name") or ""))
            if headline and "title" not in out and "breadcrumb" not in types_l:
                if types_l and not any(
                    t in types_l
                    for t in (
                        "article",
                        "webpage",
                        "newsarticle",
                        "report",
                        "scholarlyarticle",
                        "blogposting",
                        "techarticle",
                    )
                ):
                    pass
                else:
                    out["title"] = headline
            date = _clean(
                str(
                    node.get("datePublished")
                    or node.get("dateCreated")
                    or node.get("dateModified")
                    or ""
                )
            )
            if date and "date" not in out:
                out["date"] = date
            pub = _ld_name(node.get("publisher"))
            if pub and "siteName" not in out:
                out["siteName"] = pub
            ident = node.get("identifier") or node.get("doi")
            doi = None
            if isinstance(ident, str):
                dm = _DOI_RE.search(ident)
                doi = dm.group(1) if dm else None
            elif isinstance(ident, dict):
                dm = _DOI_RE.search(str(ident.get("value") or ident.get("name") or ""))
                doi = dm.group(1) if dm else None
            if doi and "doi" not in out:
                out["doi"] = doi
    return out


def _doi_from_html(html: str, meta: dict[str, list[str]]) -> str | None:
    for key in _DOI_KEYS:
        for val in meta.get(key) or []:
            m = _DOI_RE.search(val)
            if m:
                return m.group(1).rstrip(".")
    m = _DOI_RE.search(html or "")
    return m.group(1).rstrip(".") if m else None


def extract_html_citation(
    html: str,
    *,
    page_url: str | None = None,
    updated_label: str | None = None,
    page_title: str | None = None,
) -> dict[str, str]:
    """Return compact bibliographic fields (omit empty)."""
    meta = _meta_values(html or "")
    ld = _from_json_ld(html or "")
    title_tag = ""
    tm = _TITLE_RE.search(html or "")
    if tm:
        title_tag = _clean(tm.group(1))
    raw_title = (
        _first(meta, _TITLE_KEYS)
        or ld.get("title")
        or page_title
        or title_tag
        or ""
    )
    work, title_site = split_title_and_site(raw_title)
    authors = _all(meta, _AUTHOR_KEYS) or list(ld.get("authors") or [])
    # JSON-LD Organization-as-author often duplicates the site; keep one.
    author_s = "; ".join(authors[:8]).strip()
    date = _first(meta, _DATE_KEYS) or ld.get("date") or updated_label or ""
    year = year_from_text(str(date))
    site = (
        _first(meta, _SITE_KEYS)
        or ld.get("siteName")
        or title_site
        or site_from_url(page_url)
        or ""
    )
    doi = _doi_from_html(html or "", meta) or ld.get("doi") or ""
    if doi:
        doi = str(doi).lower().removeprefix("doi:").strip()

    out: dict[str, str] = {}
    if work:
        out["title"] = work[:300]
    if author_s:
        out["authors"] = author_s[:400]
    if year:
        out["year"] = year
    if site and site.lower() not in {"web", "pdf", "source"}:
        out["siteName"] = site[:160]
    if doi:
        out["doi"] = doi[:128]
    if page_url:
        out["url"] = page_url
    return out


def extract_pdf_citation(
    body: bytes,
    *,
    page_url: str | None = None,
    fallback_title: str | None = None,
) -> dict[str, str]:
    if not body or not body.lstrip().startswith(b"%PDF"):
        out: dict[str, str] = {}
        if fallback_title:
            work, site = split_title_and_site(fallback_title)
            if work:
                out["title"] = work[:300]
            if site:
                out["siteName"] = site[:160]
        if page_url:
            out["url"] = page_url
        return out
    try:
        from pypdf import PdfReader
    except ImportError:
        return extract_pdf_citation(b"", page_url=page_url, fallback_title=fallback_title)

    title = ""
    authors = ""
    year = None
    doi = ""
    try:
        reader = PdfReader(io.BytesIO(body), strict=False)
        info = reader.metadata
        if info is not None:
            title = _clean(str(getattr(info, "title", None) or "") )
            authors = _clean(str(getattr(info, "author", None) or "") )
            created = getattr(info, "creation_date", None)
            if created is not None:
                year = year_from_text(str(getattr(created, "year", "") or created))
            raw_date = str(info.get("/CreationDate") or info.get("/ModDate") or "")
            if not year:
                year = year_from_text(raw_date)
        # DOI often lives on page 1.
        try:
            first = reader.pages[0].extract_text() or ""
        except Exception:  # noqa: BLE001
            first = ""
        dm = _DOI_RE.search(first)
        if dm:
            doi = dm.group(1).rstrip(".")
    except Exception as exc:  # noqa: BLE001
        logger.info("PDF citation meta failed: %s", exc)

    work, title_site = split_title_and_site(title or fallback_title)
    out: dict[str, str] = {}
    if work:
        out["title"] = work[:300]
    if authors and authors.lower() not in {"anonymous", "unknown", "n/a"}:
        out["authors"] = authors[:400]
    if year:
        out["year"] = year
    site = title_site or site_from_url(page_url)
    if site:
        out["siteName"] = site[:160]
    if doi:
        out["doi"] = doi[:128]
    if page_url:
        out["url"] = page_url
    return out


def _crossref_headers() -> dict[str, str]:
    mail = (os.environ.get("CROSSREF_MAILTO") or "").strip()
    ua = "GeospatialIntelligence/1.0"
    if mail:
        ua = f"{ua}; mailto:{mail}"
    return {"User-Agent": ua, "Accept": "application/json"}


def _authors_from_crossref(message: dict[str, Any]) -> str | None:
    rows = message.get("author") or []
    names: list[str] = []
    for row in rows[:8]:
        if not isinstance(row, dict):
            continue
        family = _clean(str(row.get("family") or ""))
        given = _clean(str(row.get("given") or ""))
        name = _clean(str(row.get("name") or ""))
        if family and given:
            names.append(f"{family}, {given}")
        elif family:
            names.append(family)
        elif name:
            names.append(name)
    return "; ".join(names) if names else None


async def enrich_citation_with_crossref(meta: dict[str, str]) -> dict[str, str]:
    """Fill missing authors/year/title from Crossref when a DOI is present."""
    doi = (meta.get("doi") or "").strip()
    if not doi:
        return meta
    url = f"https://api.crossref.org/works/{doi}"
    try:
        async with httpx.AsyncClient(timeout=_CROSSREF_TIMEOUT_S, follow_redirects=True) as client:
            res = await client.get(url, headers=_crossref_headers())
        if res.status_code >= 400:
            return meta
        payload = res.json()
        message = payload.get("message") if isinstance(payload, dict) else None
        if not isinstance(message, dict):
            return meta
    except Exception as exc:  # noqa: BLE001
        logger.info("Crossref lookup skipped: %s", exc)
        return meta

    out = dict(meta)
    authors = _authors_from_crossref(message)
    if authors and not out.get("authors"):
        out["authors"] = authors[:400]
    titles = message.get("title") or []
    if titles and not out.get("title"):
        out["title"] = _clean(str(titles[0]))[:300]
    issued = message.get("issued") or message.get("published-print") or {}
    parts = issued.get("date-parts") if isinstance(issued, dict) else None
    if parts and isinstance(parts, list) and parts and parts[0]:
        year = str(parts[0][0]) if parts[0] else ""
        if year and not out.get("year"):
            out["year"] = year
    container = message.get("container-title") or []
    if container and not out.get("siteName"):
        out["siteName"] = _clean(str(container[0]))[:160]
    publisher = _clean(str(message.get("publisher") or ""))
    if publisher and not out.get("siteName"):
        out["siteName"] = publisher[:160]
    return out
