"""Deterministic Bundle extract from HTML (Docs AI Stage 2 reader)."""

from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass, field
from html.parser import HTMLParser
from typing import Any
from urllib.parse import urljoin
import html as html_module

from app.services.citation_meta import extract_html_citation
from app.services.docs_ai_fetch import fetch_url
from app.services.docs_ai_bundle_links import enrich_blocks_with_main_links

MIN_PARA_CHARS = 72
MIN_PARA_COUNT = 2
MIN_TOTAL_PROSE = 320
MIN_HUB_LINK_ITEMS = 4

CHROME_TAGS = {"header", "nav", "footer", "aside", "script", "style", "noscript", "svg", "iframe"}
MAIN_IDS = {"content", "main", "main-content", "article", "post", "page-content"}
SPRITE_PATH_HINTS = ("sprite", "logo", "icon-", "/icons/", "favicon", "avatar", "badge")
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
# Sidebar / chrome regions that often live *inside* <main> on gov sites (EPA, etc.).
CHROME_CLASS_RE = re.compile(
    r"(?:^|\s)(?:"
    r"breadcrumb|usa-breadcrumb|"
    r"usa-sidenav|menu-sidenav|menu--sidenav|menu--sidenav-nav|"
    r"web-area-menu|block--web-area-menu|"
    r"usa-nav|"
    r"l-page__footer|page-footer|region-footer|site-footer|"
    r"node__links|social-share|share-links|usa-footer|"
    r"l-sidebar__sidebar|menu-sidenav__contact"
    r")(?:\s|$)",
    re.I,
)
# Callout / box titles that are not real <h*> tags.
BOX_TITLE_CLASS_RE = re.compile(
    r"(?:^|\s)(?:box__title|usa-alert__heading|callout__title|pane-title|slide__title)(?:\s|$)",
    re.I,
)
# Visual callout containers → linear `box` blocks in the Bundle.
# Prefer explicit box/alert classes; avoid bare "slide" alone (too broad on carousels).
BOX_CONTAINER_CLASS_RE = re.compile(
    r"(?:^|\s)(?:"
    r"box(?:\s|$)|box--|"
    r"usa-alert(?:\s|$)|usa-alert--|"
    r"callout(?:\s|$)|"
    r"related-info|"
    r"hero-callout|feature-card|promo-box"
    r")",
    re.I,
)
TRAILING_NOISE_HEADING_RE = re.compile(
    r"^(?:contact us|share this|related topics|footer|skip to|"
    r"also available in|languages?|chp resource center)\b",
    re.I,
)
BUNDLE_EXTRACT_VERSION = 12


@dataclass
class UniquenessState:
    chrome_texts: set[str] = field(default_factory=set)
    link_set_hashes: set[str] = field(default_factory=set)
    media_keys: set[str] = field(default_factory=set)

    def to_dict(self) -> dict[str, list[str]]:
        return {
            "chromeTexts": sorted(self.chrome_texts)[:400],
            "linkSetHashes": sorted(self.link_set_hashes)[:400],
            "mediaKeys": sorted(self.media_keys)[:400],
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any] | None) -> UniquenessState:
        if not data:
            return cls()
        return cls(
            chrome_texts=set(str(x) for x in (data.get("chromeTexts") or [])),
            link_set_hashes=set(str(x) for x in (data.get("linkSetHashes") or [])),
            media_keys=set(str(x) for x in (data.get("mediaKeys") or [])),
        )


class _BundleParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.page_title = ""
        self._title_bits: list[str] = []
        self._in_title = False
        self._skip_depth = 0
        self._tag_stack: list[tuple[str, dict[str, str]]] = []
        self.blocks: list[dict[str, Any]] = []
        self.media: list[dict[str, str]] = []
        self.references: list[dict[str, str]] = []
        self.chrome_link_hrefs: list[str] = []
        self.sidebar_link_hrefs: list[str] = []
        self.chrome_texts: list[str] = []
        self._buf = ""
        self._segments: list[dict[str, str]] = []
        self._link_stack: list[str] = []
        self._capturing: str | None = None  # p|h|li|blockquote|box_title|cell
        self._capture_level = 1
        self._in_chrome = False
        self._in_aside = False
        self._chrome_region_depth = 0
        self._box_title_depth = 0
        self._base_href = ""
        self._in_figure = False
        self._figure_src = ""
        self._figure_alt = ""
        self._figure_caption_bits: list[str] = []
        self._in_figcaption = False
        self._seen_media_srcs: set[str] = set()
        # Callout boxes: [{tag, title, blocks}]
        self._box_stack: list[dict[str, Any]] = []
        # Simple tables
        self._table_depth = 0
        self._table_rows: list[list[dict[str, Any]]] = []
        self._table_row: list[dict[str, Any]] = []
        self._in_cell = False
        self._cell_is_header = False

    def set_base(self, base: str) -> None:
        self._base_href = base

    def _target_blocks(self) -> list[dict[str, Any]]:
        if self._box_stack:
            return self._box_stack[-1]["blocks"]
        return self.blocks

    def _append_block(self, block: dict[str, Any]) -> None:
        self._target_blocks().append(block)

    def _emit_figure(
        self,
        *,
        src: str,
        alt: str = "",
        caption: str = "",
    ) -> None:
        key = src.split("?")[0].lower()
        if not key or key in self._seen_media_srcs:
            return
        if any(x in key for x in SPRITE_PATH_HINTS):
            return
        self._seen_media_srcs.add(key)
        self._flush()
        cap = re.sub(r"\s+", " ", caption).strip()
        block = {
            "type": "figure",
            "src": src,
            "alt": (alt or "").strip()[:240],
            "caption": cap[:400] if cap else "",
        }
        self._append_block(block)
        # Keep media[] for uniqueness / Hide Media metadata — not a separate reader section.
        self.media.append(
            {
                "src": src,
                "alt": (alt or "").strip()[:240],
                "caption": cap[:400] if cap else "",
            }
        )

    def _chrome_active(self) -> bool:
        return self._in_chrome or self._in_aside or self._chrome_region_depth > 0

    def _class_str(self, ad: dict[str, str]) -> str:
        return ad.get("class") or ""

    def _open_box(self, tag: str) -> None:
        self._flush()
        # nest counts this container + descendants; close when nest returns to 0.
        self._box_stack.append({"tag": tag, "title": "", "blocks": [], "nest": 0})

    def _close_box(self) -> None:
        self._flush()
        if not self._box_stack:
            return
        frame = self._box_stack.pop()
        children = frame.get("blocks") or []
        title = re.sub(r"\s+", " ", str(frame.get("title") or "")).strip()
        if not children and not title:
            return
        if (
            title
            and children
            and children[0].get("type") == "heading"
            and (children[0].get("text") or "").strip() == title
        ):
            children = children[1:]
        box: dict[str, Any] = {"type": "box", "blocks": children[:40]}
        if title:
            box["title"] = title[:200]
        self._append_block(box)

    def _note_box_start(self) -> None:
        if self._box_stack:
            self._box_stack[-1]["nest"] = int(self._box_stack[-1].get("nest") or 0) + 1

    def _note_box_end(self) -> None:
        if not self._box_stack:
            return
        self._box_stack[-1]["nest"] = int(self._box_stack[-1].get("nest") or 0) - 1
        if self._box_stack[-1]["nest"] <= 0:
            self._close_box()

    def _emit_table(self) -> None:
        rows = [r for r in self._table_rows if r]
        self._table_rows = []
        self._table_row = []
        if not rows:
            return
        # Drop empty / single-spacer tables
        cells = sum(len(r) for r in rows)
        if cells < 2:
            return
        self._append_block({"type": "table", "rows": rows[:40]})

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        ad = {k.lower(): (v or "") for k, v in attrs}
        t = tag.lower()
        cls = self._class_str(ad)
        if t == "title":
            self._in_title = True
            self._title_bits = []
        if self._skip_depth:
            self._skip_depth += 1
            return
        if t in CHROME_TAGS or t in {"form"}:
            if t in {"script", "style", "noscript", "svg", "iframe"}:
                self._skip_depth = 1
                return
            if t in {"header", "nav", "footer"}:
                self._in_chrome = True
            if t == "aside":
                self._in_aside = True
        role = ad.get("role", "").lower()
        if role in {"banner", "navigation", "contentinfo"}:
            self._in_chrome = True
        if CHROME_CLASS_RE.search(cls):
            self._chrome_region_depth += 1
        # Void tags never get endtags — do not push them onto the stack.
        if t not in VOID_TAGS:
            self._tag_stack.append((t, ad))
            self._note_box_start()
        if t == "br" and self._capturing:
            self._append_capture_text("\n")
            return
        if self._chrome_active():
            if t == "a":
                href = ad.get("href") or ""
                if href and not href.startswith(
                    ("javascript:", "data:", "mailto:", "tel:")
                ) and href != "#":
                    abs_h = urljoin(self._base_href, href)
                    if self._in_aside or self._chrome_region_depth > 0:
                        self.sidebar_link_hrefs.append(abs_h)
                    else:
                        self.chrome_link_hrefs.append(abs_h)
            return

        # Box containers (callouts) — linear segmentation in the Bundle.
        if (
            BOX_CONTAINER_CLASS_RE.search(cls)
            and t in {"div", "section", "article"}
            and not self._in_figure
            and self._table_depth == 0
            and not self._box_stack
        ):
            self._flush()
            # nest already at 0 (stack was empty); _note_box_start was a no-op.
            self._box_stack.append(
                {"tag": t, "title": "", "blocks": [], "nest": 1}
            )

        if t == "table" and not self._in_figure:
            self._flush()
            self._table_depth += 1
            if self._table_depth == 1:
                self._table_rows = []
                self._table_row = []
            return
        if self._table_depth and t == "tr":
            self._flush()
            self._table_row = []
            return
        if self._table_depth and t in {"td", "th"}:
            self._flush()
            self._capturing = "cell"
            self._cell_is_header = t == "th"
            self._reset_capture()
            return

        if t == "figure":
            self._flush()
            self._in_figure = True
            self._figure_src = ""
            self._figure_alt = ""
            self._figure_caption_bits = []
            return
        if t == "figcaption" and self._in_figure:
            self._in_figcaption = True
            return
        # Callout box titles
        if BOX_TITLE_CLASS_RE.search(cls) and t in {
            "div",
            "span",
            "p",
            "strong",
            "h2",
            "h3",
            "h4",
        }:
            self._flush()
            self._capturing = "box_title"
            self._capture_level = 2
            self._reset_capture()
            self._box_title_depth = 1
            return
        if t in {"h1", "h2", "h3", "h4"}:
            self._flush()
            self._capturing = "h"
            self._capture_level = int(t[1])
            self._reset_capture()
        elif t == "p" and not self._in_figure and self._table_depth == 0:
            self._flush()
            self._capturing = "p"
            self._reset_capture()
        elif t == "li" and self._table_depth == 0:
            self._flush()
            self._capturing = "li"
            self._reset_capture()
        elif t == "blockquote":
            self._flush()
            self._capturing = "blockquote"
            self._reset_capture()
        elif t == "img":
            src = ad.get("src") or ad.get("data-src") or ""
            if not src:
                return
            abs_src = urljoin(self._base_href, src)
            alt = ad.get("alt") or ""
            title = ad.get("title") or ""
            if self._in_figure:
                if not self._figure_src:
                    self._figure_src = abs_src
                    self._figure_alt = alt or title
                return
            caption = title or ""
            self._emit_figure(src=abs_src, alt=alt, caption=caption)
        elif t == "a":
            href = (ad.get("href") or "").strip()
            if (
                href
                and href != "#"
                and not href.startswith(("javascript:", "data:", "mailto:", "tel:"))
            ):
                abs_h = urljoin(self._base_href, href)
                if self._capturing and not abs_h.lower().endswith(".css"):
                    self._link_stack.append(abs_h)
                if self._capturing and (
                    ad.get("rel") == "footnote"
                    or re.match(r"^#?(fn|footnote|cite)", href, re.I)
                    or re.match(r"^\[\d+\]$", (ad.get("title") or ""))
                ):
                    self.references.append({"label": href, "url": abs_h})
        elif t == "sup" and self._capturing:
            self._append_capture_text("^")

    def handle_endtag(self, tag: str) -> None:
        t = tag.lower()
        if self._skip_depth:
            self._skip_depth -= 1
            return
        if t in VOID_TAGS:
            return
        if t == "title":
            self._in_title = False
            self.page_title = "".join(self._title_bits).strip()
        if t == "figcaption":
            self._in_figcaption = False
        if t == "figure":
            if self._in_figure and self._figure_src:
                self._emit_figure(
                    src=self._figure_src,
                    alt=self._figure_alt,
                    caption="".join(self._figure_caption_bits),
                )
            self._in_figure = False
            self._in_figcaption = False
            self._figure_src = ""
            self._figure_alt = ""
            self._figure_caption_bits = []
        if self._box_title_depth and t in {"div", "span", "p", "strong", "h2", "h3", "h4"}:
            self._flush()
            self._box_title_depth = 0
        if t in {"h1", "h2", "h3", "h4", "p", "li", "blockquote"}:
            self._flush()
        if self._table_depth and t in {"td", "th"}:
            self._flush()
        if self._table_depth and t == "tr":
            self._flush()
            if self._table_row:
                self._table_rows.append(self._table_row)
            self._table_row = []
        if t == "table" and self._table_depth:
            self._flush()
            self._table_depth -= 1
            if self._table_depth == 0:
                self._emit_table()
        if t == "a" and self._link_stack:
            self._link_stack.pop()
        if t in {"header", "nav", "footer"}:
            self._in_chrome = False
        if t == "aside":
            self._in_aside = False

        if self._tag_stack:
            _tag, ad = self._tag_stack[-1]
            if CHROME_CLASS_RE.search(self._class_str(ad)):
                self._chrome_region_depth = max(0, self._chrome_region_depth - 1)
            self._tag_stack.pop()
        # Nest-based box close (void tags never affect nest).
        self._note_box_end()

    def handle_data(self, data: str) -> None:
        if self._in_title:
            self._title_bits.append(data)
        if self._skip_depth:
            return
        if self._in_figcaption:
            self._figure_caption_bits.append(data)
            return
        if self._chrome_active():
            bit = data.strip()
            if len(bit) >= 8:
                self.chrome_texts.append(bit)
            return
        if self._capturing:
            self._append_capture_text(data)

    def _reset_capture(self) -> None:
        self._buf = ""
        self._segments = []
        self._link_stack = []

    def _append_capture_text(self, data: str) -> None:
        if not data:
            return
        link_href = self._link_stack[-1] if self._link_stack else None
        if link_href:
            if (
                self._segments
                and self._segments[-1].get("href") == link_href
            ):
                self._segments[-1]["text"] += data
            else:
                self._segments.append({"text": data, "href": link_href})
        elif self._segments and "href" not in self._segments[-1]:
            self._segments[-1]["text"] += data
        else:
            self._segments.append({"text": data})

    def _plain_from_segments(self) -> str:
        return "".join(s.get("text", "") for s in self._segments)

    def _segments_for_block(self) -> list[dict[str, str]] | None:
        out: list[dict[str, str]] = []
        for s in self._segments:
            # Collapse runs of whitespace but keep edge spaces so adjacent
            # plain/link runs do not glue words together.
            text = re.sub(r"\s+", " ", s.get("text") or "")
            if not text or not text.strip():
                continue
            seg: dict[str, str] = {"text": text}
            href = s.get("href")
            if href:
                seg["href"] = href
            out.append(seg)
        if not any(s.get("href") for s in out):
            return None
        merged: list[dict[str, str]] = []
        for seg in out:
            if (
                merged
                and "href" not in merged[-1]
                and "href" not in seg
            ):
                merged[-1]["text"] += seg["text"]
            elif (
                merged
                and merged[-1].get("href")
                and merged[-1].get("href") == seg.get("href")
            ):
                merged[-1]["text"] += seg["text"]
            else:
                merged.append(seg)
        # Trim outer whitespace on the first/last segment only.
        if merged:
            merged[0]["text"] = merged[0]["text"].lstrip()
            merged[-1]["text"] = merged[-1]["text"].rstrip()
            merged = [s for s in merged if s.get("text")]
        return merged or None

    def _block_payload(self, kind: str, level: int = 1) -> dict[str, Any] | None:
        text = re.sub(r"\s+", " ", self._plain_from_segments()).strip()
        if not text:
            return None
        segs = self._segments_for_block()
        if kind == "box_title":
            if self._box_stack:
                if not self._box_stack[-1].get("title"):
                    self._box_stack[-1]["title"] = text[:200]
                return None
            # Box titles render as headings — never hyperlink them.
            return {
                "type": "heading",
                "text": text,
                "level": 2,
            }
        if kind == "cell":
            cell: dict[str, Any] = {"text": text[:500]}
            if segs:
                cell["segments"] = segs
            if self._cell_is_header:
                cell["header"] = True
            self._table_row.append(cell)
            return None
        if kind == "h":
            # Headings stay plain text even when EPA wraps them in <a>
            # (permalinks) or an old enrichment pass invented a same-label link.
            block = {
                "type": "heading",
                "text": text,
                "level": level,
            }
            return block
        if kind == "blockquote":
            block = {"type": "quote", "text": text}
            if segs:
                block["segments"] = segs
            return block
        if kind == "li":
            block = {"type": "list", "items": [text]}
            if segs:
                block["itemSegments"] = [segs]
            return block
        block = {"type": "paragraph", "text": text}
        if segs:
            block["segments"] = segs
        return block

    def _flush(self) -> None:
        if not self._capturing:
            return
        kind = self._capturing
        level = self._capture_level
        self._capturing = None
        block = self._block_payload(kind, level)
        self._reset_capture()
        if block:
            self._append_block(block)


def _prefer_main_html(html: str) -> str:
    """Crude main extraction without BeautifulSoup — prefer marked regions."""
    for pattern in (
        r"<main\b[^>]*>([\s\S]*?)</main>",
        r"<article\b[^>]*>([\s\S]*?)</article>",
        r'<div[^>]+id=["\'](?:content|main|main-content|page-content)["\'][^>]*>([\s\S]*?)</div>',
    ):
        m = re.search(pattern, html, re.I)
        if m and len(m.group(1)) > 200:
            return m.group(1)
    m = re.search(r'<[^>]+role=["\']main["\'][^>]*>([\s\S]*?)</', html, re.I)
    if m and len(m.group(1)) > 200:
        return m.group(0)
    body = re.search(r"<body\b[^>]*>([\s\S]*)</body>", html, re.I)
    if body:
        return body.group(1)
    return html


def _count_link_rich_items(blocks: list[dict[str, Any]]) -> int:
    n = 0
    for b in blocks:
        t = b.get("type")
        if t == "list":
            for row in b.get("itemSegments") or []:
                if any(isinstance(s, dict) and s.get("href") for s in row):
                    n += 1
        elif t in {"paragraph", "heading", "quote"}:
            if any(
                isinstance(s, dict) and s.get("href")
                for s in (b.get("segments") or [])
            ):
                n += 1
        elif t == "box":
            n += _count_link_rich_items(b.get("blocks") or [])
        elif t == "table":
            for row in b.get("rows") or []:
                for cell in row:
                    if any(
                        isinstance(s, dict) and s.get("href")
                        for s in (cell.get("segments") or [])
                    ):
                        n += 1
    return n


def _looks_like_error_or_thin(title: str, blocks: list[dict[str, Any]]) -> bool:
    title_l = title.lower()
    if any(x in title_l for x in ("404", "not found", "access denied", "error", "just a moment")):
        return True
    paras = [
        b
        for b in blocks
        if b.get("type") == "paragraph" and len(str(b.get("text") or "")) >= MIN_PARA_CHARS
    ]
    total = sum(
        len(str(b.get("text") or ""))
        for b in blocks
        if b.get("type") in {"paragraph", "quote"}
    )
    figures = sum(1 for b in blocks if b.get("type") == "figure")
    link_items = _count_link_rich_items(blocks)
    # Hub / resource-center pages are mostly link lists + images.
    if link_items >= MIN_HUB_LINK_ITEMS or (
        link_items >= 2 and figures >= 1
    ):
        return False
    if len(paras) < MIN_PARA_COUNT or total < MIN_TOTAL_PROSE:
        return True
    headings = [b for b in blocks if b.get("type") == "heading"]
    if len(paras) <= 2 and len(headings) >= 6:
        return True
    return False


def _looks_like_data_portal(html: str, title: str) -> bool:
    blob = f"{title}\n{html[:8000]}".lower()
    markers = 0
    for token in (
        "filter by",
        "facet",
        "apply filters",
        "data catalog",
        "opendata",
        "arcgis hub",
        "socrata",
        "ckan",
        "dataset search",
    ):
        if token in blob:
            markers += 1
    return markers >= 2


def _extract_updated_label(html: str) -> str | None:
    """Pull Last updated / modified / written / published dates from full HTML."""
    patterns = (
        r'class=["\'][^"\']*last-updated[^"\']*["\'][^>]*>([^<]{6,120})',
        r'class=["\'][^"\']*(?:date-modified|field--name-changed)[^"\']*["\'][^>]*>([^<]{6,120})',
        r"(Last updated on\s+[^<\n]{4,80})",
        r"(Last updated:\s*[^<\n]{4,80})",
        r"(Last modified on\s+[^<\n]{4,80})",
        r"(Last modified:\s*[^<\n]{4,80})",
        r"(Written on\s+[^<\n]{4,80})",
        r"(Updated on\s+[^<\n]{4,80})",
        r"(Published on\s+[^<\n]{4,80})",
        r"(Date published:\s*[^<\n]{4,80})",
        r"(Date modified:\s*[^<\n]{4,80})",
    )
    for pat in patterns:
        m = re.search(pat, html, re.I)
        if not m:
            continue
        label = re.sub(r"\s+", " ", m.group(1)).strip()
        if not label:
            continue
        low = label.lower()
        if not any(
            low.startswith(p)
            for p in (
                "last updated",
                "last modified",
                "written on",
                "updated on",
                "published on",
                "date published",
                "date modified",
            )
        ):
            label = f"Last updated on {label}"
        return label[:160]
    return None


def _hash_link_set(urls: list[str]) -> str:
    normed = sorted({u.split("#")[0].rstrip("/").lower() for u in urls if u})
    if len(normed) < 3:
        return ""
    digest = hashlib.sha1("|".join(normed[:40]).encode("utf-8")).hexdigest()
    return digest


def _merge_lists(blocks: list[dict[str, Any]]) -> list[dict[str, Any]]:
    merged: list[dict[str, Any]] = []
    for b in blocks:
        if b.get("type") == "box":
            children = _merge_lists(b.get("blocks") or [])
            nb = dict(b)
            nb["blocks"] = children
            merged.append(nb)
            continue
        if b.get("type") == "list" and merged and merged[-1].get("type") == "list":
            prev = merged[-1]
            prev_items = prev.setdefault("items", [])
            prev_segs = prev.setdefault("itemSegments", [])
            # Keep itemSegments index-aligned with items (pad gaps).
            while len(prev_segs) < len(prev_items):
                prev_segs.append([])
            new_items = list(b.get("items") or [])
            new_segs = list(b.get("itemSegments") or [])
            while len(new_segs) < len(new_items):
                new_segs.append([])
            prev_items.extend(new_items)
            prev_segs.extend(new_segs)
        else:
            merged.append(b)
    return merged


def _strip_trailing_noise(blocks: list[dict[str, Any]]) -> list[dict[str, Any]]:
    out = list(blocks)
    while out:
        last = out[-1]
        t = last.get("type")
        if t == "heading":
            text = str(last.get("text") or "").strip()
            if TRAILING_NOISE_HEADING_RE.search(text):
                out.pop()
                continue
        if t == "paragraph":
            text = str(last.get("text") or "").strip()
            if TRAILING_NOISE_HEADING_RE.search(text) and len(text) < 120:
                out.pop()
                continue
        break
    return out


def build_bundle_from_html(
    html: str,
    *,
    page_url: str,
    uniqueness: UniquenessState,
    source_id: str,
    bundle_id: str,
) -> dict[str, Any]:
    if _looks_like_data_portal(html, ""):
        return {
            "id": bundle_id,
            "sourceId": source_id,
            "title": "Skipped data portal",
            "pageUrl": page_url,
            "blocks": [],
            "media": [],
            "references": [],
            "status": "skipped",
            "error": "Page looks like a multi-filter data portal, not a quote source.",
        }

    title_m = re.search(r"<title[^>]*>([\s\S]*?)</title>", html, re.I)
    page_title = re.sub(r"\s+", " ", title_m.group(1)).strip() if title_m else ""

    main_html = _prefer_main_html(html)
    parser = _BundleParser()
    parser.set_base(page_url)
    try:
        parser.feed(main_html)
        parser.close()
    except Exception as exc:
        return {
            "id": bundle_id,
            "sourceId": source_id,
            "title": page_title or page_url,
            "pageUrl": page_url,
            "blocks": [],
            "media": [],
            "references": [],
            "status": "error",
            "error": str(exc)[:240],
        }

    # Close any unclosed boxes (malformed HTML).
    while parser._box_stack:
        parser._close_box()

    title = html_module.unescape(page_title or parser.page_title or page_url)

    for ct in parser.chrome_texts:
        key = ct.lower()[:160]
        if key in uniqueness.chrome_texts:
            continue
        uniqueness.chrome_texts.add(key)

    for _label, hrefs in (
        ("chrome", parser.chrome_link_hrefs),
        ("sidebar", parser.sidebar_link_hrefs),
    ):
        h = _hash_link_set(hrefs)
        if h and h not in uniqueness.link_set_hashes:
            uniqueness.link_set_hashes.add(h)

    media_out: list[dict[str, str]] = []
    for m in parser.media[:24]:
        key = (m.get("src") or "").split("?")[0].lower()
        if not key:
            continue
        if any(x in key for x in SPRITE_PATH_HINTS):
            continue
        # Track uniqueness for cross-page chrome fingerprints, but always keep
        # this page's figures in media[] so the reader is never empty.
        seen_before = key in uniqueness.media_keys
        uniqueness.media_keys.add(key)
        if seen_before:
            # Still include — uniqueness must not hide in-page media.
            pass
        media_out.append(
            {
                "src": m.get("src") or "",
                "alt": m.get("alt") or "",
                "caption": m.get("caption") or "",
            }
        )

    merged = _strip_trailing_noise(_merge_lists(parser.blocks))
    # Bundle-only pass: attach every main-content hyperlink (not Traverse policy).
    merged = enrich_blocks_with_main_links(
        merged, html=html, page_url=page_url
    )

    if _looks_like_error_or_thin(title, merged):
        return {
            "id": bundle_id,
            "sourceId": source_id,
            "title": title,
            "pageUrl": page_url,
            "blocks": [],
            "media": [],
            "references": [],
            "status": "skipped",
            "error": "Page failed quality gate (thin, error, or search-result shell).",
        }

    capped = merged[:140]
    updated_label = _extract_updated_label(html)
    citation = extract_html_citation(
        html,
        page_url=page_url,
        updated_label=updated_label,
        page_title=title,
    )
    return {
        "id": bundle_id,
        "sourceId": source_id,
        "title": (citation.get("title") or title)[:240],
        "pageUrl": page_url,
        "blocks": capped,
        "media": media_out[:16],
        "references": parser.references[:40],
        "updatedLabel": updated_label,
        "citation": citation,
        "extractVersion": BUNDLE_EXTRACT_VERSION,
        "status": "ready",
    }


async def bundle_webpage(
    url: str,
    *,
    source_id: str,
    bundle_id: str,
    uniqueness: UniquenessState,
) -> tuple[dict[str, Any], UniquenessState]:
    result = await fetch_url(url)
    if result.status_code >= 400:
        return (
            {
                "id": bundle_id,
                "sourceId": source_id,
                "title": url,
                "pageUrl": result.final_url,
                "blocks": [],
                "media": [],
                "references": [],
                "status": "error",
                "error": f"HTTP {result.status_code}",
            },
            uniqueness,
        )
    if not result.text:
        return (
            {
                "id": bundle_id,
                "sourceId": source_id,
                "title": url,
                "pageUrl": result.final_url,
                "blocks": [],
                "media": [],
                "references": [],
                "status": "skipped",
                "error": "Response was not HTML text.",
            },
            uniqueness,
        )
    bundle = build_bundle_from_html(
        result.text,
        page_url=result.final_url,
        uniqueness=uniqueness,
        source_id=source_id,
        bundle_id=bundle_id,
    )
    cite = bundle.get("citation") if isinstance(bundle.get("citation"), dict) else None
    if cite and cite.get("doi"):
        from app.services.citation_meta import enrich_citation_with_crossref

        bundle["citation"] = await enrich_citation_with_crossref(cite)
        if bundle["citation"].get("title"):
            bundle["title"] = str(bundle["citation"]["title"])[:240]
    return bundle, uniqueness


def pdf_passthrough_bundle(
    *,
    source_id: str,
    bundle_id: str,
    title: str,
    page_url: str | None,
) -> dict[str, Any]:
    """When Bundle PDFs is off — Stage 2 uses native viewer; mark skipped as bundle."""
    return {
        "id": bundle_id,
        "sourceId": source_id,
        "title": title,
        "pageUrl": page_url,
        "blocks": [],
        "media": [],
        "references": [],
        "status": "skipped",
        "error": "PDF kept for native viewer (Bundle PDFs off).",
    }
