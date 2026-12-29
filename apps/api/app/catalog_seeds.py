"""Load the bundled Catalog sources."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.catalog_document import normalize_document
from app.catalog_ingest import load_features_into_postgis
from app.catalog_serialize import apply_document_to_source, source_to_out
from app.models import CatalogSource, User, Visibility
from app.schemas import CatalogSourceOut
from app.seed_features import load_seed_feature_collection

SEED_JSON = Path(__file__).resolve().parent / "seed" / "catalog_api_sources.json"


def load_seed_documents() -> list[dict[str, Any]]:
    raw = json.loads(SEED_JSON.read_text(encoding="utf-8"))
    if not isinstance(raw, list):
        raise ValueError(f"{SEED_JSON.name} must be a JSON array")
    return raw


# Module-level alias for callers that expect ALL_SEEDS
ALL_SEEDS = load_seed_documents()


async def upsert_seed_sources(
    db: AsyncSession,
    *,
    user: User | None = None,
    documents: list[dict[str, Any]] | None = None,
    load_bundled_features: bool = True,
) -> list[CatalogSourceOut]:
    """Idempotent metadata upsert.

    When a document has ``seedFeatures`` (path under ``app/seed/``), also loads
    those geometries into Tier II so study boundaries match across environments
    without ArcGIS re-fetch.
    """
    docs_in = documents if documents is not None else load_seed_documents()
    out_ids: list = []
    for raw in docs_in:
        doc = normalize_document(raw)
        existing = await db.scalar(
            select(CatalogSource).where(CatalogSource.layer_id == doc["layerId"])
        )
        if existing:
            prev_ingest = existing.ingest_status
            prev_count = existing.feature_count
            prev_bbox = existing.bbox
            prev_artifact = existing.artifact_path
            apply_document_to_source(existing, doc)
            if not (load_bundled_features and doc.get("seedFeatures")):
                existing.ingest_status = prev_ingest
                existing.feature_count = prev_count
                existing.bbox = prev_bbox
                existing.artifact_path = prev_artifact
            item = existing
        else:
            item = CatalogSource(
                id=uuid4(),
                visibility=Visibility.public,
                status=doc.get("status") or "published",
                ingest_status="empty",
                feature_count=0,
                created_by=user.id if user else None,
            )
            apply_document_to_source(item, doc)
            db.add(item)
        await db.flush()

        seed_rel = str(doc.get("seedFeatures") or "").strip()
        if load_bundled_features and seed_rel:
            try:
                geojson = load_seed_feature_collection(seed_rel)
                n, _ = await load_features_into_postgis(db, item, geojson)
                print(
                    f"  bundled {item.layer_id}: loaded {n} features from seed/{seed_rel}"
                )
            except Exception as exc:  # noqa: BLE001 — surface per-source, continue
                item.ingest_status = "error"
                print(f"  bundled {item.layer_id}: FAILED ({exc})")

        out_ids.append(item.id)
    await db.commit()
    refreshed: list[CatalogSourceOut] = []
    if out_ids:
        result = await db.execute(
            select(CatalogSource).where(CatalogSource.id.in_(out_ids))
        )
        by_id = {row.id: row for row in result.scalars().all()}
        for sid in out_ids:
            item = by_id.get(sid)
            if item is not None:
                refreshed.append(source_to_out(item))
    return refreshed
