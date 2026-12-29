"""One-layer Traverse: extract + rank outbound links from a seed page.

Pipeline (modular stages — swap/extend without rewriting callers):
  1. fetch   — docs_ai_fetch.fetch_url / fetch_pdf
  2. extract — HTML anchors, or PDF URI annotations + http(s) in text
  3. filter  — assets, chrome-noise, thin titles, exclude set
  4. score   — _score_lead (+ policy boosts)
  5. richen  — probe top webpage bodies for long (~200-word) paragraphs
  6. merge   — best-by-URL across seeds (Re-Roll)
  7. rank    — sort + cap
"""

from __future__ import annotations

import asyncio
import re
from dataclasses import dataclass, field
from html.parser import HTMLParser
from urllib.parse import unquote, urljoin, urlparse

from app.services.docs_ai_fetch import (
    FetchResult,
    assert_url_safe_for_fetch,
    fetch_pdf,
    fetch_url,
    looks_like_pdf_url,
    normalize_url,
)
from app.services.docs_ai_pdf import extract_pdf_hyperlinks

MAX_LEADS = 300
MAX_REROLL_SEEDS = 12
# Body-richness probe (post-extract): fetch top webpage candidates and boost
# pages with long informational paragraphs (~200 words).
MAX_RICHNESS_PROBES = 12
RICH_PARA_WORDS = 200
NEAR_RICH_PARA_WORDS = 120

# Void / self-closing tags — must NOT stay on the open-tag stack
VOID_TAGS = {
    "area",
    "base",
    "br",
    "col",
    "embed",
    "hr",
    "img",
    "input",
    "link",
    "meta",
    "param",
    "source",
    "track",
    "wbr",
}

FILE_EXT_RE = re.compile(
    r"\.(pdf|docx?|xlsx?|pptx?|rtf|odt|epub)(?:$|\?)",
    re.I,
)
ASSET_EXT_RE = re.compile(
    r"\.(css|js|mjs|cjs|map|json|xml|rss|atom|woff2?|ttf|otf|eot|"
    r"png|jpe?g|gif|webp|svg|ico|mp4|webm|mp3|wav|zip|gz|tgz)(?:$|\?)",
    re.I,
)
ASSET_PATH_RE = re.compile(
    r"/(sites/.*/files/(css|js|styles)|/files/css|/files/js|"
    r"core/(modules|misc|themes)|wp-content/(themes|plugins)|"
    r"_next/static|static/(css|js)|cdn-cgi/|assets/(css|js)|"
    r"/\.well-known/|/themes/.*/css)",
    re.I,
)
NOISE_PATH_RE = re.compile(
    r"/(login|signin|signup|register|cart|checkout|search|account|"
    r"wp-admin|user/login|media/|print/?)(/|$)",
    re.I,
)
LANG_MIRROR_RE = re.compile(r"/(en|es|fr|de|zh|ja|pt|it|ko|ar)(-[a-z]{2})?(/|$)", re.I)
NODE_PATH_RE = re.compile(r"/node/\d+(/|$)", re.I)
DOC_FILE_PATH_RE = re.compile(
    r"/sites/.*/files/.+\.(pdf|docx?|xlsx?|pptx?)(?:$|\?)",
    re.I,
)
CHROME_TAGS = {"header", "footer"}
CHROME_ROLES = {"banner", "contentinfo"}
SITE_CHROME_HINTS = (
    "usa-nav",
    "usa-footer",
    "breadcrumb",
    "language-switcher",
    "lang-switch",
    "menu--utility",
    "menu--main",
    "region-header",
    "region-footer",
    "site-footer",
    "global-header",
    "mega-menu",
)
SECTION_NAV_HINTS = (
    "menu--sidenav",
    "sidenav",
    "l-sidebar",
    "block-sidenav",
    "sidebar-nav",
    "section-nav",
    "local-toc",
    "table-of-contents",
    "toc-",
)
MAIN_TAGS = {"main", "article"}
MAIN_ROLES = {"main"}
MAIN_IDS = {"content", "main", "main-content", "page-content", "block-system-main"}


@dataclass
class TraverseLead:
    url: str
    final_url: str
    title: str
    kind: str  # webpage | pdf | document
    score: float
    chrome: bool
    hub: bool
    in_domain: bool
    in_main: bool = False
    in_section_nav: bool = False


@dataclass(frozen=True)
class TraversePolicy:
    """Ranking/filter knobs. Seed Traverse vs Re-Roll share extract; policy differs."""

    name: str = "seed"
    # Drop pure site-chrome links unless they are PDFs/docs
    drop_chrome_webpages: bool = False
    # Prefer main + section-nav; demote everything else harder
    content_only: bool = False
    min_score: float = 25.0
    max_leads: int = MAX_LEADS


POLICY_SEED = TraversePolicy(name="seed")
POLICY_REROLL = TraversePolicy(
    name="reroll",
    drop_chrome_webpages=True,
    content_only=True,
    min_score=40.0,
    max_leads=MAX_LEADS,
)


class _LinkExtractor(HTMLParser):
    """Extract only <a>/<area> hrefs; track chrome vs main reliably."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.links: list[dict] = []
        # Each frame: (tag, chrome_inc, main_inc)
        self._frames: list[tuple[str, int, int]] = []
        self._chrome_depth = 0
        self._main_depth = 0
        self._section_nav_depth = 0
        self._capture_text = False
        self._current: dict | None = None
        self._title_bits: list[str] = []
        self.page_title = ""
        self._in_title = False

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        ad = {k.lower(): (v or "") for k, v in attrs}
        t = tag.lower()
        role = ad.get("role", "").lower()
        eid = ad.get("id", "").lower()
        classes = (ad.get("class") or "").lower()

        if t not in VOID_TAGS:
            chrome_inc = 0
            main_inc = 0
            section_inc = 0
            blob = f"{classes} {role} {eid}".lower()
            is_section_nav = any(h in blob for h in SECTION_NAV_HINTS)
            is_site_chrome = (
                t in CHROME_TAGS
                or role in CHROME_ROLES
                or any(h in blob for h in SITE_CHROME_HINTS)
            )
            if is_section_nav:
                section_inc = 1
            elif is_site_chrome:
                chrome_inc = 1
            elif (
                self._main_depth == 0
                and self._section_nav_depth == 0
                and t == "nav"
            ):
                chrome_inc = 1
            elif (
                self._main_depth == 0
                and self._section_nav_depth == 0
                and t in {"div", "ul", "aside"}
                and ("menu" in classes or "sidebar" in classes or "nav-" in classes)
                and not is_section_nav
            ):
                chrome_inc = 1

            if (
                t in MAIN_TAGS
                or role in MAIN_ROLES
                or eid in MAIN_IDS
                or "l-main" in classes
                or "main-content" in classes
                or "node__content" in classes
                or "field--name-body" in classes
                or "usa-table" in classes
                or t == "table"
            ):
                # Prefer real main; tables in body are content (EPA resource tables)
                if t == "table":
                    if self._chrome_depth == 0:
                        main_inc = 1
                else:
                    main_inc = 1

            self._chrome_depth += chrome_inc
            self._main_depth += main_inc
            self._section_nav_depth += section_inc
            self._frames.append((t, chrome_inc, main_inc, section_inc))

        if t == "title":
            self._in_title = True
            self._title_bits = []

        if t not in {"a", "area"}:
            return
        href = (ad.get("href") or "").strip()
        if not href or href.startswith(("#", "javascript:", "data:", "mailto:", "tel:")):
            return

        in_main = self._main_depth > 0
        in_section_nav = self._section_nav_depth > 0 and not in_main
        in_chrome = self._chrome_depth > 0 and not in_main and not in_section_nav
        self._current = {
            "href": href,
            "chrome": in_chrome,
            "in_main": in_main,
            "in_section_nav": in_section_nav,
            "text": "",
            "title_attr": (ad.get("title") or "").strip(),
            "aria": (ad.get("aria-label") or "").strip(),
        }
        self._capture_text = True

    def handle_endtag(self, tag: str) -> None:
        t = tag.lower()
        if t == "title":
            self._in_title = False
            self.page_title = "".join(self._title_bits).strip()
        if self._capture_text and t in {"a", "area"}:
            if self._current is not None:
                self.links.append(self._current)
                self._current = None
            self._capture_text = False

        if t in VOID_TAGS or not self._frames:
            return

        # Pop until matching tag
        for i in range(len(self._frames) - 1, -1, -1):
            if self._frames[i][0] == t:
                while len(self._frames) > i:
                    _tag, chrome_inc, main_inc, section_inc = self._frames.pop()
                    self._chrome_depth = max(0, self._chrome_depth - chrome_inc)
                    self._main_depth = max(0, self._main_depth - main_inc)
                    self._section_nav_depth = max(
                        0, self._section_nav_depth - section_inc
                    )
                break

    def handle_data(self, data: str) -> None:
        if self._in_title:
            self._title_bits.append(data)
        if self._capture_text and self._current is not None:
            self._current["text"] = (self._current["text"] + " " + data).strip()


def _classify_kind(url: str) -> str:
    path = urlparse(url).path.lower()
    if path.endswith(".pdf") or ".pdf?" in url.lower() or DOC_FILE_PATH_RE.search(url):
        if path.endswith(".pdf") or ".pdf?" in url.lower():
            return "pdf"
        return "document"
    if FILE_EXT_RE.search(path):
        return "document"
    return "webpage"


def _is_asset_url(url: str) -> bool:
    path = urlparse(url).path.lower()
    low = url.lower()
    if ASSET_EXT_RE.search(path):
        return True
    if ASSET_PATH_RE.search(url):
        return True
    if "modules/system/css" in path:
        return True
    if "/stable/css/" in path or "/components/" in path and ".css" in path:
        return True
    if ".module.css" in path or "/css/" in path and (".css" in path or "css_" in path):
        return True
    if "/themes/" in path and (".css" in path or ".js" in path):
        return True
    if any(x in low for x in ("/wp-includes/", "/wp-content/themes/", "/_next/static/")):
        return True
    return False


def _is_hub(url: str, seed_netloc: str) -> bool:
    parsed = urlparse(url)
    if parsed.netloc != seed_netloc:
        return False
    parts = [p for p in parsed.path.split("/") if p]
    if len(parts) <= 1:
        return True
    last = parts[-1].lower()
    if last in {"index", "index.html", "home", "default"}:
        return True
    return False


def _human_title(link: dict, url: str) -> str:
    for key in ("text", "aria", "title_attr"):
        raw = (link.get(key) or "").strip()
        raw = re.sub(r"\s+", " ", raw)
        # Strip trailing size notes like "(pdf)" keep them — they're useful
        if raw and not _title_looks_like_url(raw, url):
            return raw[:200]
    path = urlparse(url).path.rstrip("/")
    last = path.split("/")[-1] if path else ""
    if last and not last.isdigit() and not NODE_PATH_RE.search(url):
        try:
            nice = unquote(last).replace("-", " ").replace("_", " ")
            nice = re.sub(r"\.pdf$", "", nice, flags=re.I)
            if len(nice) >= 3 and re.search(r"[a-zA-Z]", nice):
                return nice[:200]
        except Exception:
            pass
    return ""


def _title_looks_like_url(title: str, url: str) -> bool:
    t = title.strip().lower()
    u = url.lower()
    if t.startswith("http://") or t.startswith("https://"):
        return True
    if t == u or t.rstrip("/") == u.rstrip("/"):
        return True
    if "/" in t and "." in t and " " not in t:
        return True
    return False


def _seed_path_prefix(seed_url: str) -> str:
    path = urlparse(seed_url).path or "/"
    parts = [p for p in path.split("/") if p]
    if not parts:
        return "/"
    return "/" + parts[0].lower()


def _title_path_affinity(title: str, url: str) -> int:
    slug = (urlparse(url).path.rstrip("/").split("/")[-1] or "").lower()
    if not slug or not title:
        return 0
    slug_bits = set(re.findall(r"[a-z0-9]{3,}", slug.replace("-", " ")))
    title_bits = set(re.findall(r"[a-z0-9]{3,}", title.lower()))
    return len(slug_bits & title_bits)


WEAK_CTA_RE = re.compile(
    r"^(click here|learn more|read more|see more|more info|here|link)\b",
    re.I,
)
FOOTERISH_TITLE_RE = re.compile(
    r"\b("
    r"contact us|privacy|accessibility|feedback|report a (?:problem|violation)|"
    r"share this|subscribe|sign up|cookie|terms of (?:use|service)"
    r")\b",
    re.I,
)
# Short topical labels like "What is CHP?" / "CHP Benefits" on hub pages.
TOPIC_LINK_TITLE_RE = re.compile(
    r"^(what is|is my|how (?:to|do)|chp\b|[a-z].{2,40})$",
    re.I,
)


def _score_lead(
    *,
    title: str,
    url: str,
    chrome: bool,
    hub: bool,
    kind: str,
    in_domain: bool,
    in_main: bool,
    in_section_nav: bool,
    intent: str | None,
    seed_prefix: str,
) -> float:
    score = 30.0
    path = urlparse(url).path.lower()
    under_seed = seed_prefix != "/" and path.startswith(seed_prefix)
    is_doc = kind in {"pdf", "document"} or bool(DOC_FILE_PATH_RE.search(url))

    # Main-body links are the primary quote sources
    if in_main:
        score += 55
    elif in_section_nav:
        score += 42
    if chrome:
        score -= 45
    if hub and not in_main and not in_section_nav:
        score -= 18

    if is_doc:
        score += 55
        if in_main or in_section_nav:
            score += 30
        if "(pdf)" in title.lower() or title.lower().endswith("pdf)"):
            score += 8

    if in_domain:
        score += 12
    else:
        score -= 5

    if NOISE_PATH_RE.search(url):
        score -= 45
    if LANG_MIRROR_RE.search(path):
        score -= 15
    if NODE_PATH_RE.search(path) and (not title or _title_looks_like_url(title, url)):
        score -= 80
    elif NODE_PATH_RE.search(path):
        score -= 20

    if under_seed:
        score += 28
        if in_section_nav:
            score += 12
    elif is_doc and in_domain:
        # PDFs often live under /sites/.../files/ — still on-topic if linked from main
        score += 18 if (in_main or in_section_nav) else 4
    elif seed_prefix != "/" and seed_prefix.strip("/") in path:
        score += 10
    elif in_domain and seed_prefix != "/" and not is_doc:
        score -= 22

    if title and not _title_looks_like_url(title, url):
        score += 35
        if " " in title:
            score += 10
        if len(title) >= 18:
            score += 8
        elif len(title) >= 8:
            score += 4
        score += min(12, _title_path_affinity(title, url) * 4)
        if WEAK_CTA_RE.match(title.strip()):
            score -= 30
        if FOOTERISH_TITLE_RE.search(title):
            score -= 90
        # Prefer compact topical display names from main hub lists.
        if in_main and 4 <= len(title) <= 56 and title.count(" ") <= 7:
            if not WEAK_CTA_RE.match(title.strip()) and not FOOTERISH_TITLE_RE.search(
                title
            ):
                score += 22
                if title.rstrip().endswith("?") or TOPIC_LINK_TITLE_RE.match(
                    title.strip()
                ):
                    score += 8
        elif in_main and len(title) > 72:
            score -= 18
    else:
        score -= 25

    text = f"{title} {url}".lower()
    if intent:
        for token in re.findall(r"[a-z0-9]{3,}", intent.lower()):
            if token in text:
                score += 5

    return score


def _prefer_lead(a: TraverseLead, b: TraverseLead) -> TraverseLead:
    """Pick the better of two leads for the same URL."""
    if a.score > b.score + 0.5:
        return a
    if b.score > a.score + 0.5:
        return b
    if int(a.in_main) != int(b.in_main):
        return a if a.in_main else b
    if int(a.in_section_nav) != int(b.in_section_nav):
        return a if a.in_section_nav else b
    if _kind_rank(a.kind) != _kind_rank(b.kind):
        return a if _kind_rank(a.kind) > _kind_rank(b.kind) else b
    if _title_path_affinity(a.title, a.url) != _title_path_affinity(b.title, b.url):
        return (
            a
            if _title_path_affinity(a.title, a.url)
            > _title_path_affinity(b.title, b.url)
            else b
        )
    if len(a.title) > len(b.title) + 8 and not WEAK_CTA_RE.match(a.title):
        return a
    if len(b.title) > len(a.title) + 8 and not WEAK_CTA_RE.match(b.title):
        return b
    return a if a.score >= b.score else b


def _apply_policy(lead: TraverseLead, policy: TraversePolicy) -> TraverseLead | None:
    if lead.score < policy.min_score:
        return None
    is_doc = lead.kind in {"pdf", "document"}
    if policy.drop_chrome_webpages and lead.chrome and not is_doc:
        return None
    if policy.content_only and not is_doc:
        if not (lead.in_main or lead.in_section_nav):
            return None
    if policy.content_only and is_doc and lead.chrome and not lead.in_main:
        # Keep chrome-adjacent PDFs slightly, but don't invent score bumps here
        pass
    return lead


def _leads_from_raw_links(
    links: list[dict],
    *,
    base_url: str,
    intent: str | None = None,
    policy: TraversePolicy | None = None,
    exclude_urls: set[str] | None = None,
) -> list[TraverseLead]:
    policy = policy or POLICY_SEED
    exclude = {u.rstrip("/").lower() for u in (exclude_urls or set()) if u}
    seed = urlparse(base_url)
    seed_netloc = (seed.netloc or "").lower()
    seed_prefix = _seed_path_prefix(base_url)
    seed_norm = normalize_url(base_url) or base_url
    exclude.add(seed_norm.rstrip("/").lower())

    best_by_url: dict[str, TraverseLead] = {}

    for link in links:
        href = link.get("href") or ""
        abs_url = urljoin(base_url, href)
        norm = normalize_url(abs_url)
        if not norm:
            continue
        if norm.rstrip("/").lower() in exclude:
            continue
        if _is_asset_url(norm):
            continue

        kind = _classify_kind(norm)
        if kind == "webpage" and ASSET_EXT_RE.search(urlparse(norm).path):
            continue

        host = (urlparse(norm).hostname or "").lower()
        in_domain = host == seed_netloc or host.endswith("." + seed_netloc)
        chrome = bool(link.get("chrome"))
        in_main = bool(link.get("in_main"))
        in_section_nav = bool(link.get("in_section_nav"))
        hub = _is_hub(norm, seed_netloc) if kind == "webpage" else False
        title = _human_title(link, norm)
        if kind == "webpage" and not title and (
            chrome or (not in_main and not in_section_nav)
        ):
            continue
        if kind == "webpage" and NODE_PATH_RE.search(norm) and (
            not title or _title_looks_like_url(title, norm)
        ):
            continue

        score = _score_lead(
            title=title or norm,
            url=norm,
            chrome=chrome,
            hub=hub,
            kind=kind,
            in_domain=in_domain,
            in_main=in_main,
            in_section_nav=in_section_nav,
            intent=intent,
            seed_prefix=seed_prefix,
        )
        if policy.content_only and (in_main or in_section_nav):
            score += 8

        display = title or (norm if kind != "webpage" else "")
        if not display:
            if kind == "webpage":
                continue
            display = norm

        lead = TraverseLead(
            url=norm,
            final_url=norm,
            title=display[:200],
            kind=kind,
            score=score,
            chrome=chrome,
            hub=hub,
            in_domain=in_domain,
            in_main=in_main,
            in_section_nav=in_section_nav,
        )
        lead = _apply_policy(lead, policy)
        if lead is None:
            continue

        prev = best_by_url.get(norm)
        best_by_url[norm] = lead if prev is None else _prefer_lead(lead, prev)

    leads = list(best_by_url.values())
    leads.sort(
        key=lambda L: (
            L.score,
            _kind_rank(L.kind),
            int(L.in_main),
            int(L.in_section_nav),
            len(L.title),
        ),
        reverse=True,
    )
    return leads[: policy.max_leads]


def extract_leads_from_html(
    html: str,
    *,
    base_url: str,
    intent: str | None = None,
    policy: TraversePolicy | None = None,
    exclude_urls: set[str] | None = None,
) -> list[TraverseLead]:
    parser = _LinkExtractor()
    try:
        parser.feed(html)
        parser.close()
    except Exception:
        pass
    return _leads_from_raw_links(
        parser.links,
        base_url=base_url,
        intent=intent,
        policy=policy,
        exclude_urls=exclude_urls,
    )


def extract_leads_from_pdf(
    body: bytes,
    *,
    base_url: str,
    intent: str | None = None,
    policy: TraversePolicy | None = None,
    exclude_urls: set[str] | None = None,
) -> list[TraverseLead]:
    """Rank outbound PDF URI annotations (and http(s) strings in page text)."""
    raw: list[dict] = []
    for hit in extract_pdf_hyperlinks(body):
        raw.append(
            {
                "href": hit.get("url") or "",
                "text": hit.get("title") or "",
                "aria": "",
                "title_attr": "",
                "chrome": False,
                "in_main": True,
                "in_section_nav": False,
            }
        )
    return _leads_from_raw_links(
        raw,
        base_url=base_url,
        intent=intent,
        policy=policy,
        exclude_urls=exclude_urls,
    )


def _kind_rank(kind: str) -> int:
    if kind == "pdf":
        return 3
    if kind == "document":
        return 2
    return 1


def _prefer_main_slice(html: str) -> str:
    for pattern in (
        r"<article\b[^>]*>([\s\S]*?)</article>",
        r"<main\b[^>]*>([\s\S]*?)</main>",
    ):
        m = re.search(pattern, html, re.I)
        if m and len(m.group(1)) > 200:
            return m.group(1)
    return html


def measure_html_paragraph_richness(html: str) -> tuple[int, int]:
    """Return (long_paragraph_count, max_paragraph_words) from main-ish HTML."""
    if not html:
        return 0, 0
    slice_html = _prefer_main_slice(html)
    # Drop scripts/styles before reading paragraphs.
    cleaned = re.sub(
        r"<(script|style|noscript|svg|iframe)\b[^>]*>[\s\S]*?</\1>",
        " ",
        slice_html,
        flags=re.I,
    )
    max_words = 0
    long_count = 0
    for m in re.finditer(r"<p\b[^>]*>([\s\S]*?)</p>", cleaned, re.I):
        text = re.sub(r"<[^>]+>", " ", m.group(1))
        text = re.sub(r"\s+", " ", text).strip()
        words = len(text.split()) if text else 0
        if words > max_words:
            max_words = words
        if words >= RICH_PARA_WORDS:
            long_count += 1
    return long_count, max_words


def richness_score_boost(long_paras: int, max_words: int) -> float:
    """Bump pages with article-length paragraphs above thin link hubs."""
    boost = 0.0
    if long_paras > 0:
        boost += min(3, long_paras) * 28.0
    elif max_words >= NEAR_RICH_PARA_WORDS:
        boost += 14.0
    if max_words >= RICH_PARA_WORDS:
        boost += 12.0
    return boost


def _sort_leads(leads: list[TraverseLead]) -> list[TraverseLead]:
    leads.sort(
        key=lambda L: (
            L.score,
            _kind_rank(L.kind),
            int(L.in_main),
            int(L.in_section_nav),
            len(L.title),
        ),
        reverse=True,
    )
    return leads


async def enrich_leads_with_body_richness(
    leads: list[TraverseLead],
    *,
    max_probes: int = MAX_RICHNESS_PROBES,
) -> list[TraverseLead]:
    """Fetch top webpage candidates and boost those with long paragraphs."""
    if not leads or max_probes <= 0:
        return leads
    # Probe highest-ranked webpages first (pre-richness order).
    ranked = _sort_leads(list(leads))
    probe_idxs: list[int] = []
    for i, lead in enumerate(ranked):
        if lead.kind != "webpage":
            continue
        probe_idxs.append(i)
        if len(probe_idxs) >= max_probes:
            break
    if not probe_idxs:
        return ranked

    async def _probe(url: str) -> tuple[int, int]:
        try:
            result = await fetch_url(url)
            if result.status_code >= 400 or not result.text:
                return 0, 0
            return measure_html_paragraph_richness(result.text)
        except Exception:
            return 0, 0

    results = await asyncio.gather(*[_probe(ranked[i].url) for i in probe_idxs])
    for idx, (long_paras, max_words) in zip(probe_idxs, results):
        bump = richness_score_boost(long_paras, max_words)
        if bump:
            ranked[idx].score = float(ranked[idx].score) + bump
    return _sort_leads(ranked)


def merge_leads(
    batches: list[list[TraverseLead]],
    *,
    policy: TraversePolicy | None = None,
    exclude_urls: set[str] | None = None,
) -> list[TraverseLead]:
    """Merge multi-seed extracts: best URL wins, then rank + cap."""
    policy = policy or POLICY_SEED
    exclude = {u.rstrip("/").lower() for u in (exclude_urls or set()) if u}
    best: dict[str, TraverseLead] = {}
    for batch in batches:
        for lead in batch:
            key = lead.url.rstrip("/").lower()
            if key in exclude:
                continue
            filtered = _apply_policy(lead, policy)
            if filtered is None:
                continue
            prev = best.get(key)
            best[key] = filtered if prev is None else _prefer_lead(filtered, prev)
    leads = _sort_leads(list(best.values()))
    return leads[: policy.max_leads]


def _url_looks_pdf(url: str) -> bool:
    return looks_like_pdf_url(url)


def fetch_result_is_pdf(result: FetchResult) -> bool:
    ctype = (result.content_type or "").lower()
    if "pdf" in ctype:
        return True
    return bool(result.body and result.body.lstrip().startswith(b"%PDF"))


async def traverse_seed(
    seed_url: str,
    *,
    intent: str | None = None,
    policy: TraversePolicy | None = None,
    exclude_urls: set[str] | None = None,
    probe_richness: bool = True,
) -> tuple[FetchResult, list[TraverseLead]]:
    if _url_looks_pdf(seed_url):
        try:
            result = await fetch_pdf(seed_url)
        except ValueError:
            result = await fetch_url(seed_url)
    else:
        result = await fetch_url(seed_url)
    if result.status_code >= 400:
        return result, []
    if fetch_result_is_pdf(result):
        leads = extract_leads_from_pdf(
            result.body,
            base_url=result.final_url or result.request_url,
            intent=intent,
            policy=policy,
            exclude_urls=exclude_urls,
        )
        return result, leads
    if not result.text:
        return result, []
    leads = extract_leads_from_html(
        result.text,
        base_url=result.final_url or result.request_url,
        intent=intent,
        policy=policy,
        exclude_urls=exclude_urls,
    )
    if probe_richness and leads:
        leads = await enrich_leads_with_body_richness(leads)
        if policy:
            leads = leads[: policy.max_leads]
        else:
            leads = leads[:MAX_LEADS]
    return result, leads


@dataclass
class RerollResult:
    candidates: list[TraverseLead] = field(default_factory=list)
    seeds_ok: list[str] = field(default_factory=list)
    seeds_failed: list[str] = field(default_factory=list)
    seeds_skipped: list[str] = field(default_factory=list)


async def reroll_from_seeds(
    seed_urls: list[str],
    *,
    exclude_urls: list[str] | None = None,
    intent: str | None = None,
    policy: TraversePolicy | None = None,
) -> RerollResult:
    """Re-Roll: one-layer Traverse from each seed (same ranking as seed Traverse)."""
    policy = policy or POLICY_SEED
    exclude = {u.rstrip("/").lower() for u in (exclude_urls or []) if u}
    cleaned: list[str] = []
    seen_seed: set[str] = set()
    for raw in seed_urls:
        try:
            safe = assert_url_safe_for_fetch(raw)
        except Exception:
            continue
        norm = normalize_url(safe) or safe
        key = norm.rstrip("/").lower()
        if key in seen_seed:
            continue
        seen_seed.add(key)
        cleaned.append(norm)
        if len(cleaned) >= MAX_REROLL_SEEDS:
            break

    out = RerollResult()
    if not cleaned:
        return out

    async def _one(url: str) -> tuple[str, list[TraverseLead], str | None]:
        try:
            result, leads = await traverse_seed(
                url,
                intent=intent,
                policy=policy,
                exclude_urls=exclude,
                probe_richness=False,
            )
            if result.status_code >= 400:
                return url, [], f"status {result.status_code}"
            return url, leads, None
        except Exception as exc:  # noqa: BLE001
            return url, [], str(exc)[:120]

    results = await asyncio.gather(*[_one(u) for u in cleaned])
    batches: list[list[TraverseLead]] = []
    for url, leads, err in results:
        if err:
            out.seeds_failed.append(url)
        else:
            out.seeds_ok.append(url)
            batches.append(leads)
            # Never suggest the seed pages themselves again
            exclude.add(url.rstrip("/").lower())

    merged = merge_leads(batches, policy=policy, exclude_urls=exclude)
    out.candidates = await enrich_leads_with_body_richness(merged)
    if policy:
        out.candidates = out.candidates[: policy.max_leads]
    return out
