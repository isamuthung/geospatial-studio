"""Idempotent deployment command: python -m app.backfill_exports."""

from __future__ import annotations

import asyncio

from app.db import SessionLocal
from app.services.export_index import backfill_export_assets


async def main() -> None:
    async with SessionLocal() as db:
        count = await backfill_export_assets(db)
        await db.commit()
    print(f"Synchronized {count} active export assets.")


if __name__ == "__main__":
    asyncio.run(main())
