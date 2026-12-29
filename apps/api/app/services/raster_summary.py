"""Zonal summary of a catalog raster window in the raster's own CRS."""

from __future__ import annotations

from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import CatalogSource, ProjectLayer


async def summarize_cog_layer(
    db: AsyncSession,
    *,
    project_id: UUID,
    layer: ProjectLayer,
    zone_layer_id: str | None,
) -> dict:
    from rasterio.io import MemoryFile

    from app.services.artifact_storage import get_artifact_storage
    from app.services.live_raster import zone_geojson_4326
    from app.services.raster_clip import raster_window_key
    from app.services.raster_zonal import zonal_class_counts, zonal_mean

    source = None
    if layer.catalog_source_id is not None:
        source = await db.get(CatalogSource, layer.catalog_source_id)
    doc = source.document if source is not None and isinstance(source.document, dict) else {}
    raster = doc.get("raster") if isinstance(doc.get("raster"), dict) else {}
    if str(doc.get("coverageKind") or "").lower() != "raster" and not raster:
        raise ValueError("Add the live raster to the map before summarizing it")
    storage = get_artifact_storage()
    try:
        data = await storage.get(raster_window_key(project_id, layer.id))
    except Exception as exc:
        raise ValueError("Add this raster to the map before summarizing it") from exc
    geom = await zone_geojson_4326(
        db, project_id=project_id, zone_layer_id=zone_layer_id
    )
    kind = str(raster.get("rasterKind") or "categorical").lower()
    with MemoryFile(data) as mem:
        with mem.open() as src:
            if src.crs is None:
                raise ValueError("Define the CRS on the GeoTIFF before upload.")
            if kind == "continuous":
                mean = zonal_mean(src, geom)
                return {
                    "kind": "continuous",
                    "mean": mean,
                    "rows": [
                        {
                            "name": f"Mean {mean:.4g}",
                            "color": "#3f3f46",
                            "cells": 1,
                            "areaKm2": 0,
                            "share": 1,
                        }
                    ],
                    "resolution": abs(float(src.res[0])) if src.res else None,
                }
            counts = zonal_class_counts(src, geom)
    total = sum(counts.values())
    rows = [
        {
            "name": str(code),
            "color": "#3f3f46",
            "cells": count,
            "areaKm2": 0,
            "share": round(count / total, 4) if total else 0,
        }
        for code, count in sorted(counts.items(), key=lambda item: item[1], reverse=True)
    ]
    return {
        "kind": "categorical",
        "rows": rows[:40],
        "cells": total,
        "omitted": max(0, len(rows) - 40),
        "resolution": None,
    }
