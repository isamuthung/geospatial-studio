"""CLI: ingest a catalog LAY-* into PostGIS Tier II.

Usage (from apps/api with venv active):
  python -m app.ingest_catalog --layer LAY-L001
  python -m app.ingest_catalog --all-api
"""

from __future__ import annotations

import argparse
import asyncio
import sys

from sqlalchemy import select

from app.catalog_ingest import fetch_arcgis_geojson, load_features_into_postgis
from app.db import SessionLocal
from app.models import CatalogSource, Visibility
from app.seed_features import load_seed_feature_collection


async def ingest_one(layer_id: str) -> int:
    async with SessionLocal() as db:
        item = await db.scalar(
            select(CatalogSource).where(CatalogSource.layer_id == layer_id)
        )
        if item is None:
            print(f"ERROR: {layer_id} not found in catalog_sources", file=sys.stderr)
            return 1
        url = (item.api_service_url or "").strip()
        seed_rel = ""
        if isinstance(item.document, dict):
            seed_rel = str(item.document.get("seedFeatures") or "").strip()
        if not url and not seed_rel:
            print(
                f"ERROR: {layer_id} has no apiServiceUrl or seedFeatures",
                file=sys.stderr,
            )
            return 1
        item.ingest_status = "ingesting"
        await db.commit()
        try:
            if seed_rel:
                print(f"Loading bundled {layer_id} from seed/{seed_rel} …")
                geojson = load_seed_feature_collection(seed_rel)
            else:
                print(f"Fetching {layer_id} …")
                geojson = await fetch_arcgis_geojson(url)
            n, _ = await load_features_into_postgis(db, item, geojson)
            await db.commit()
            print(f"OK {layer_id}: ingest_status={item.ingest_status} feature_count={n}")
            return 0
        except Exception as e:
            item.ingest_status = "error"
            await db.commit()
            print(f"ERROR {layer_id}: {e}", file=sys.stderr)
            return 1


async def ingest_all_api() -> int:
    async with SessionLocal() as db:
        result = await db.execute(
            select(CatalogSource).where(
                CatalogSource.visibility == Visibility.public,
                CatalogSource.status == "published",
                CatalogSource.api_service_url.is_not(None),
            )
        )
        items = list(result.scalars().all())
    # Catalog-driven order: study boundaries first, then larger feature counts.
    # Legacy seed ids (LAY-L001, …) are optional soft preferences only.
    soft = {
        "LAY-L001": 0,
        "LAY-L002": 1,
        "LAY-E002": 4,
        "LAY-E004": 5,
        "LAY-E001": 6,
    }
    items.sort(
        key=lambda i: (
            0 if bool(i.study_boundary) else 1,
            soft.get(i.layer_id or "", 50),
            -int(i.feature_count or 0),
            i.layer_id or "",
        )
    )
    failed = 0
    for item in items:
        failed += await ingest_one(item.layer_id)
    return 1 if failed else 0


def main() -> None:
    p = argparse.ArgumentParser(description="Ingest catalog Tier II features")
    p.add_argument("--layer", help="LAY-* id to ingest")
    p.add_argument(
        "--all-api",
        action="store_true",
        help="Ingest all published public sources with apiServiceUrl",
    )
    args = p.parse_args()
    if args.all_api:
        raise SystemExit(asyncio.run(ingest_all_api()))
    if not args.layer:
        p.error("Provide --layer LAY-* or --all-api")
    raise SystemExit(asyncio.run(ingest_one(args.layer)))


if __name__ == "__main__":
    main()
