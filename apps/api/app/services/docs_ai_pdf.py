"""Extract plain text from digital PDFs for Bundle Ask cites.

Scanned / image-only PDFs return no text — those stay viewer-only until OCR.
"""

from __future__ import annotations

import io
import logging
import re
from typing import Any

logger = logging.getLogger(__name__)

_MAX_PAGES = 80
_MAX_CHARS = 80_000
_MIN_PARA = 40


def extract_pdf_passages(
    body: bytes,
    *,
    max_pages: int = _MAX_PAGES,
    max_chars: int = _MAX_CHARS,
) -> list[dict[str, Any]]:
    """Return {text, page} from PDF bytes. Empty if scanned or unreadable."""
    if not body or not body.lstrip().startswith(b"%PDF"):
        return []
    try:
        from pypdf import PdfReader
    except ImportError:
        logger.warning("pypdf is not installed — PDF text extract skipped")
        return []

    try:
        reader = PdfReader(io.BytesIO(body), strict=False)
    except Exception as exc:  # noqa: BLE001
        logger.info("PDF parse failed: %s", exc)
        return []

    pages = list(reader.pages)[: max(1, max_pages)]
    chunks: list[dict[str, Any]] = []
    total = 0
    for page_i, page in enumerate(pages, start=1):
        try:
            raw = page.extract_text() or ""
        except Exception:  # noqa: BLE001
            continue
        text = re.sub(r"[ \t]+", " ", raw)
        text = re.sub(r"\n{3,}", "\n\n", text).strip()
        if not text:
            continue
        for para in re.split(r"\n\s*\n", text):
            p = re.sub(r"\s+", " ", para).strip()
            if len(p) < _MIN_PARA:
                continue
            if total + len(p) > max_chars:
                remain = max_chars - total
                if remain >= _MIN_PARA:
                    chunks.append({"text": p[:remain].rstrip() + "…", "page": page_i})
                return chunks
            chunks.append({"text": p, "page": page_i})
            total += len(p) + 1
        if total >= max_chars:
            break
    return chunks


def extract_pdf_paragraphs(
    body: bytes,
    *,
    max_pages: int = _MAX_PAGES,
    max_chars: int = _MAX_CHARS,
) -> list[str]:
    """Return paragraph strings from PDF bytes. Empty if scanned or unreadable."""
    return [
        str(x.get("text") or "")
        for x in extract_pdf_passages(body, max_pages=max_pages, max_chars=max_chars)
        if x.get("text")
    ]


def pdf_text_bundle(
    *,
    source_id: str,
    bundle_id: str,
    title: str,
    page_url: str | None,
    paragraphs: list[str] | None = None,
    passages: list[dict[str, Any]] | None = None,
    citation: dict[str, str] | None = None,
) -> dict[str, Any]:
    """Ready Bundle with paragraph blocks + URL for the native PDF viewer."""
    blocks: list[dict[str, Any]] = []
    if passages:
        for row in passages[:80]:
            text = str(row.get("text") or "").strip()
            if not text:
                continue
            block: dict[str, Any] = {"type": "paragraph", "text": text}
            page = row.get("page")
            try:
                n = int(page)  # type: ignore[arg-type]
            except (TypeError, ValueError):
                n = 0
            if n > 0:
                block["page"] = n
            blocks.append(block)
    else:
        blocks = [{"type": "paragraph", "text": p} for p in (paragraphs or [])[:80]]
    cite = citation or {}
    return {
        "id": bundle_id,
        "sourceId": source_id,
        "title": (cite.get("title") or title or page_url or "PDF")[:240],
        "pageUrl": page_url,
        "blocks": blocks,
        "media": [],
        "references": [],
        "citation": cite or None,
        "extractVersion": 12,
        "status": "ready",
    }


_HTTP_URL_RE = re.compile(r"https?://[^\s<>\"')\]]+", re.I)


def _clean_pdf_uri(raw: str) -> str:
    t = (raw or "").strip()
    t = t.replace("\\", "/")
    return t.rstrip(".,);]\"'")


def _annot_uri(obj: Any) -> str | None:
    action = obj.get("/A") if obj is not None else None
    if action is not None:
        try:
            action = action.get_object()
        except Exception:
            pass
        if action:
            kind = str(action.get("/S") or "")
            if kind in ("/URI", "URI"):
                uri = action.get("/URI")
                if uri:
                    return _clean_pdf_uri(str(uri))
            remote = action.get("/F")
            if remote and kind in ("/Launch", "Launch", "/GoToR", "GoToR"):
                return _clean_pdf_uri(str(remote))
    uri = obj.get("/URI") if obj is not None else None
    if uri:
        return _clean_pdf_uri(str(uri))
    return None


def extract_pdf_hyperlinks(body: bytes) -> list[dict[str, str]]:
    """Outbound http(s) links from URI annotations, then URLs in page text."""
    if not body or not body.lstrip().startswith(b"%PDF"):
        return []
    try:
        from pypdf import PdfReader
    except ImportError:
        logger.warning("pypdf is not installed — PDF hyperlink extract skipped")
        return []
    try:
        reader = PdfReader(io.BytesIO(body), strict=False)
    except Exception as exc:  # noqa: BLE001
        logger.info("PDF parse failed: %s", exc)
        return []

    found: list[dict[str, str]] = []
    seen: set[str] = set()

    def _add(url: str, title: str = "") -> None:
        u = _clean_pdf_uri(url)
        if not u.lower().startswith(("http://", "https://")):
            return
        key = u.rstrip("/").lower()
        if key in seen:
            return
        seen.add(key)
        found.append({"url": u, "title": (title or "")[:200]})

    for page in list(reader.pages)[:_MAX_PAGES]:
        annots = getattr(page, "annotations", None) or []
        for annot in annots:
            try:
                obj = annot.get_object()
            except Exception:
                continue
            uri = _annot_uri(obj)
            if not uri:
                continue
            title = ""
            try:
                title = str(obj.get("/Contents") or "").strip()
            except Exception:
                title = ""
            _add(uri, title)

    if found:
        return found

    for page in list(reader.pages)[:_MAX_PAGES]:
        try:
            raw = page.extract_text() or ""
        except Exception:
            continue
        for m in _HTTP_URL_RE.finditer(raw):
            _add(m.group(0))
            if len(found) >= 40:
                return found
    return found
