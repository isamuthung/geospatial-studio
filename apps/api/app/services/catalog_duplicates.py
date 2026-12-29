"""Soft duplicate detection for catalog sources (warning, not a hard block)."""

from __future__ import annotations

from typing import Any
from uuid import UUID

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.catalog_document import normalize_arcgis_service_url
from app.models import CatalogSource, Visibility


def _norm_page(url: str | None) -> str:
    return (url or "").strip().rstrip("/\\").lower()


def _norm_api(url: str | None) -> str:
    raw = (url or "").strip()
    if not raw:
        return ""
    try:
        return normalize_arcgis_service_url(raw).lower()
    except Exception:
        return raw.rstrip("/\\").lower()


async def find_similar_sources(
    db: AsyncSession,
    *,
    api_service_url: str | None,
    web_page: str | None,
    source_doc: str | None = None,
    exclude_id: UUID | None = None,
    visibility: Visibility | None = None,
    owner_id: UUID | None = None,
    limit: int = 8,
) -> list[dict[str, Any]]:
    """Return existing sources that share an API URL or access/document link."""

    api_key = _norm_api(api_service_url)
    page_key = _norm_page(web_page)
    doc_key = _norm_page(source_doc)
    if not api_key and not page_key and not doc_key:
        return []

    stmt = select(CatalogSource)
    if visibility is not None:
        stmt = stmt.where(CatalogSource.visibility == visibility)
    if owner_id is not None:
        # Private flow: warn against the user's own private copies and any public source.
        stmt = stmt.where(
            or_(
                CatalogSource.visibility == Visibility.public,
                (CatalogSource.visibility == Visibility.private)
                & (CatalogSource.created_by == owner_id),
            )
        )
    if exclude_id is not None:
        stmt = stmt.where(CatalogSource.id != exclude_id)

    # Keep the scan bounded — catalog sizes are modest.
    result = await db.execute(stmt.limit(2_000))
    matches: list[dict[str, Any]] = []
    for item in result.scalars():
        doc = item.document if isinstance(item.document, dict) else {}
        reasons: list[str] = []
        if api_key and _norm_api(item.api_service_url or doc.get("apiServiceUrl")) == api_key:
            reasons.append("apiServiceUrl")
        if page_key and _norm_page(str(doc.get("webPage") or "")) == page_key:
            reasons.append("webPage")
        if doc_key and _norm_page(str(doc.get("sourceDoc") or "")) == doc_key:
            reasons.append("sourceDoc")
        if not reasons:
            continue
        matches.append(
            {
                "id": str(item.id),
                "layerId": item.layer_id,
                "displayTitle": item.display_title,
                "visibility": item.visibility.value
                if hasattr(item.visibility, "value")
                else str(item.visibility),
                "matchedOn": reasons,
            }
        )
        if len(matches) >= limit:
            break
    return matches


def duplicate_warning_detail(matches: list[dict[str, Any]]) -> dict[str, Any]:
    titles = ", ".join(
        f"{m['displayTitle']} ({m['layerId']})" for m in matches[:3]
    )
    more = f" and {len(matches) - 3} more" if len(matches) > 3 else ""
    return {
        "code": "DUPLICATE_SOURCE",
        "message": (
            "A similar source already exists with the same API or access link: "
            f"{titles}{more}. You can save anyway if this is intentional."
        ),
        "matches": matches,
    }
