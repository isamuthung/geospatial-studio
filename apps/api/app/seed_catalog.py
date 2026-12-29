"""CLI: add the bundled Catalog sources and load their data.

Usage (from apps/api):
  python -m app.seed_catalog
"""

from __future__ import annotations

import asyncio

from app.auth import local_user
from app.catalog_seeds import upsert_seed_sources
from app.db import SessionLocal


async def _run() -> int:
    async with SessionLocal() as db:
        user = await local_user(db)
        results = await upsert_seed_sources(db, user=user)
    failed = [item for item in results if item.ingestStatus != "ingested"]
    print(f"Loaded {len(results) - len(failed)} of {len(results)} bundled sources.")
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(_run()))
