"""Bundle hyperlink helpers (independent of Traverse).

Primary Bundle HTML parsing owns inline `<a>` segments. A second pass must
never invent hyperlinks on plain text that merely matches a link label
elsewhere on the page (e.g. every "Primer" after one real Primer link).
"""

from __future__ import annotations

from typing import Any


def enrich_blocks_with_main_links(
    blocks: list[dict[str, Any]],
    *,
    html: str,
    page_url: str,
) -> list[dict[str, Any]]:
    """No-op: keep primary-parser segments only.

    Historically this re-applied display-text → href maps and falsely linked
    duplicate labels. Callers may still invoke this hook; it returns blocks
    unchanged. `html` / `page_url` retained for API compatibility.
    """
    void = (html, page_url)
    del void
    return blocks
