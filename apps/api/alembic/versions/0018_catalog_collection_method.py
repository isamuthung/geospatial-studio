"""Normalize catalog collectionMethod / extent enums in stored documents.

Revision ID: 0018_catalog_collection_method
Revises: 0017_catalog_ai_runs
Create Date: 2026-07-16
"""

from __future__ import annotations

import json
from typing import Any, Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0018_catalog_collection_method"
down_revision: Union[str, Sequence[str], None] = "0017_catalog_ai_runs"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

COLLECTION_METHODS = {"API", "Geoservice / GeoPackage"}
EXTENTS = {"State", "Regional", "County", "Local", "National"}


def _normalize_collection_method(value: Any, *, has_api_url: bool) -> str | None:
    if has_api_url:
        return "API"
    raw = str(value or "").strip()
    if not raw:
        return None
    if raw == "Geoservice / GeoPackage":
        return raw
    return "Geoservice / GeoPackage"


def _normalize_extent(value: Any) -> str | None:
    raw = str(value or "").strip()
    if not raw:
        return None
    if raw in EXTENTS:
        return raw
    lower = raw.lower()
    if lower in {"usa", "us", "united states", "nationwide", "country"}:
        return "National"
    if lower in {"statewide", "ca", "california"}:
        return "State"
    return None


def upgrade() -> None:
    bind = op.get_bind()
    rows = bind.execute(
        sa.text(
            "SELECT id, api_service_url, document FROM catalog_sources"
        )
    ).mappings().all()
    for row in rows:
        doc = row["document"]
        if isinstance(doc, str):
            doc = json.loads(doc)
        if not isinstance(doc, dict):
            continue
        has_api = bool(str(row["api_service_url"] or doc.get("apiServiceUrl") or "").strip())
        next_doc = dict(doc)
        next_doc["collectionMethod"] = _normalize_collection_method(
            doc.get("collectionMethod"), has_api_url=has_api
        )
        next_doc["extent"] = _normalize_extent(doc.get("extent"))
        if next_doc.get("collectionMethod") == doc.get("collectionMethod") and next_doc.get(
            "extent"
        ) == doc.get("extent"):
            continue
        bind.execute(
            sa.text(
                "UPDATE catalog_sources SET document = CAST(:document AS jsonb) WHERE id = :id"
            ),
            {"id": str(row["id"]), "document": json.dumps(next_doc)},
        )


def downgrade() -> None:
    # Irreversible data cleanup.
    pass
