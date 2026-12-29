"""Container entry point for the standalone edition.

Prepares everything a fresh install needs, then starts the API:

1. brings the database schema up to date
2. on an empty catalog only, loads the bundled sources and the demo project

Everything it loads is in this repository, so a first run works offline.
"""

from __future__ import annotations

import asyncio
import os
import subprocess
import sys


async def _catalog_is_empty() -> bool:
    from sqlalchemy import func, select

    from app.db import SessionLocal, engine
    from app.models import CatalogSource

    try:
        async with SessionLocal() as db:
            return not await db.scalar(select(func.count()).select_from(CatalogSource))
    finally:
        await engine.dispose()


def load_starter_content() -> None:
    subprocess.run([sys.executable, "-m", "app.seed_catalog"], check=True)
    demo = subprocess.run([sys.executable, "-m", "app.demo_project"])
    if demo.returncode:
        print("[standalone] The demo project was not created. The app will start without it.", flush=True)


def main() -> None:
    print("[standalone] Updating the database schema", flush=True)
    subprocess.run([sys.executable, "-m", "alembic", "upgrade", "head"], check=True)
    if asyncio.run(_catalog_is_empty()):
        print("[standalone] First run: loading the bundled data and the demo project", flush=True)
        load_starter_content()
    print("[standalone] Starting the API", flush=True)
    os.execvp(
        sys.executable,
        [sys.executable, "-m", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"],
    )


if __name__ == "__main__":
    main()
