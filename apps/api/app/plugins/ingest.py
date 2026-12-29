"""Write a plug-in's vector outputs as project layers.

Each output gets its own catalog_layer_id. Field descriptions from the report
are stored on the layer and exposed as aliases when the layer is read.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Plugin, PluginRun, Project, ProjectLayer
from app.plugins.manifest import Manifest

_STAGE = """
CREATE TEMP TABLE IF NOT EXISTS plugin_wkb_stage (
  id uuid,
  project_layer_id uuid,
  properties text,
  geom bytea
) ON COMMIT DROP
"""

_STAGE_INSERT = """
INSERT INTO project_layer_features (id, project_layer_id, properties, geom)
SELECT
  id,
  project_layer_id,
  CAST(properties AS jsonb),
  ST_SetSRID(ST_GeomFromWKB(geom), 4326)
FROM plugin_wkb_stage
"""


def include_output_layer(
    geometry_type: str,
    *,
    feature_count: int = 0,
    sample_has_geometry: bool = False,
) -> bool:
    """Keep a result layer that can be drawn.

    A table (geometry type none) is skipped. A layer reported as unknown is
    kept when its features still have geometries. A GeoPackage layer that mixes
    polygon and multipolygon is reported that way.
    """
    kind = (geometry_type or "").strip().lower()
    if kind in {"", "none"}:
        return False
    if kind == "unknown":
        return feature_count > 0 and sample_has_geometry
    return True


def layers_produced(requested: list[Any], present: set[str]) -> list[str]:
    """Spatial layers the job listed that are in the file.

    The main target layer may be absent on a summaries-only run. A name that
    is not in the file is skipped. ``run_report`` is the report table, not a map layer.
    """
    chosen: list[str] = []
    seen: set[str] = set()
    for name in requested:
        if not isinstance(name, str) or not name or name == "run_report":
            continue
        if name not in present or name in seen:
            continue
        seen.add(name)
        chosen.append(name)
    return chosen


def layer_identity(run_id: str, slug: str, layer_name: str) -> tuple[str, str]:
    """catalog_layer_id (≤64) and layer_key (≤300) for one output layer."""
    token = run_id[4:16] if run_id.startswith("run_") else run_id[:12]
    catalog_id = f"plugin-{token}-{layer_name}"[:64]
    layer_key = f"plugin:{slug}:{layer_name}:{run_id}"[:300]
    return catalog_id, layer_key


def field_docs(report: dict[str, Any] | None, layer_name: str) -> list[dict[str, Any]]:
    fields = report.get("fields") if isinstance(report, dict) else None
    rows = fields.get(layer_name) if isinstance(fields, dict) else None
    if not isinstance(rows, list):
        return []
    docs = []
    for row in rows:
        if isinstance(row, dict) and isinstance(row.get("name"), str) and row["name"].strip():
            docs.append(
                {
                    "name": row["name"].strip(),
                    "type": row.get("type"),
                    "units": row.get("units"),
                    "group": row.get("group"),
                    "description": row.get("description") if isinstance(row.get("description"), str) else "",
                }
            )
    return docs


def aliases_from_docs(docs: list[dict[str, Any]]) -> tuple[dict[str, str], dict[str, str]]:
    aliases: dict[str, str] = {}
    descriptions: dict[str, str] = {}
    for doc in docs:
        text_value = str(doc.get("description") or "").strip()
        if not text_value:
            continue
        aliases[doc["name"]] = text_value
        descriptions[doc["name"]] = text_value
    return aliases, descriptions


async def ingest_outputs(
    db: AsyncSession,
    project: Project,
    plugin: Plugin,
    run: PluginRun,
    manifest: Manifest,
    result_path: Path,
    layer_names: list[str],
    report: dict[str, Any] | None,
) -> list[ProjectLayer]:
    """Create one project layer per spatial output. Commits nothing by itself."""
    import pyogrio

    listed = {str(item[0]) for item in pyogrio.list_layers(result_path)}
    created: list[ProjectLayer] = []
    for name in layers_produced(layer_names, listed):
        info = pyogrio.read_info(result_path, layer=name)
        geometry_name = str(info.get("geometry_type") or info.get("geometry_name") or "")
        total = int(info.get("features") or 0)
        sample_has_geometry = False
        if geometry_name.strip().lower() == "unknown" and total > 0:
            sample_has_geometry = _sample_has_geometry(result_path, name)
        if not include_output_layer(
            geometry_name,
            feature_count=total,
            sample_has_geometry=sample_has_geometry,
        ):
            continue
        catalog_id, layer_key = layer_identity(run.id, plugin.slug, name)
        docs = field_docs(report, name)
        from app.plugins.run_label import run_label_from_request, titled_output

        output_label = name.replace("_", " ").strip().title() or name
        run_label = (
            run_label_from_request(run.request_json if isinstance(run.request_json, dict) else None)
            or ""
        )
        layer = ProjectLayer(
            id=uuid4(),
            project_id=project.id,
            catalog_source_id=None,
            catalog_layer_id=catalog_id,
            layer_key=layer_key,
            dimension="plugin",
            display_title=titled_output(run_label, output_label),
            status="clipped",
            sort_order=1000 + len(created),
            feature_count=0,
            lineage={
                "tool": "plugin",
                "pluginId": str(plugin.id),
                "pluginSlug": plugin.slug,
                "pluginVersion": run.plugin_version,
                "runId": run.id,
                "runLabel": run_label or None,
                "outputLayer": name,
                "outputLabel": output_label,
                "fields": docs,
            },
        )
        db.add(layer)
        await db.flush()
        written = await _copy_features(db, result_path, name, layer.id, total)
        layer.feature_count = written
        created.append(layer)
    return created


def _sample_has_geometry(path: Path, name: str) -> bool:
    import pyogrio

    frame = pyogrio.read_dataframe(path, layer=name, max_features=8)
    if frame is None or getattr(frame, "geometry", None) is None:
        return False
    for geom in frame.geometry:
        if geom is not None and not geom.is_empty:
            return True
    return False


async def _asyncpg_connection(db: AsyncSession) -> Any:
    sa_conn = await db.connection()
    raw = await sa_conn.get_raw_connection()
    driver = getattr(raw, "driver_connection", None)
    if driver is None:
        raise RuntimeError("PostGIS COPY needs the asyncpg connection")
    return driver


async def _copy_features(
    db: AsyncSession,
    path: Path,
    layer_name: str,
    layer_id: UUID,
    total: int,
) -> int:
    import geopandas as gpd
    import pyogrio

    offset = 0
    written = 0
    await db.execute(text(_STAGE))
    while offset < total:
        frame = pyogrio.read_dataframe(path, layer=layer_name, skip_features=offset, max_features=2000)
        if frame is None or len(frame) == 0:
            break
        frame = gpd.GeoDataFrame(frame, geometry="geometry", crs=frame.crs)
        if frame.crs is not None and str(frame.crs).upper() not in {"EPSG:4326", "4326"}:
            frame = frame.to_crs(4326)
        prop_frame = frame.drop(columns=["geometry"], errors="ignore")
        records = prop_frame.to_dict(orient="records")
        batch: list[tuple[UUID, UUID, str, bytes]] = []
        for props_raw, geometry in zip(records, frame.geometry, strict=False):
            if geometry is None or geometry.is_empty:
                continue
            props = {
                str(key): _json_value(value)
                for key, value in props_raw.items()
                if not str(key).startswith("__")
            }
            batch.append((uuid4(), layer_id, json.dumps(props, default=str), bytes(geometry.wkb)))
        if batch:
            await db.execute(text("TRUNCATE plugin_wkb_stage"))
            driver = await _asyncpg_connection(db)
            await driver.copy_records_to_table(
                "plugin_wkb_stage",
                records=batch,
                columns=["id", "project_layer_id", "properties", "geom"],
            )
            await db.execute(text(_STAGE_INSERT))
            written += len(batch)
        offset += len(frame)
        if len(frame) < 2000:
            break
    return written


def _json_value(value: Any) -> Any:
    if value is None:
        return None
    if isinstance(value, bool | str | int | float):
        if isinstance(value, float) and value != value:
            return None
        return value
    try:
        import pandas as pd

        if pd.isna(value):
            return None
    except Exception:
        pass
    if hasattr(value, "item"):
        try:
            return _json_value(value.item())
        except Exception:
            pass
    return str(value)
