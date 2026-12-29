"""Reference plug-in for contract 0.2.0.

Measures polygon areas and, when a point layer is supplied, the distance from
each area to the nearest point. It also writes that distance as a GeoTIFF.
Nothing here is specific to any other plug-in.
"""

from __future__ import annotations

import hmac
import json
import math
import os
import re
import sqlite3
import threading
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import numpy as np
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from pyproj import Transformer
from shapely.ops import transform as shapely_transform

PLUGIN_ID = "area-nearest-point"
PLUGIN_VERSION = "0.1.0"
CONTRACT = "0.2.0"
_RUN_ID = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
NODATA = -9999.0
CELL_M = 40.0

MANIFEST: dict[str, Any] = {
    "contract_version": CONTRACT,
    "id": PLUGIN_ID,
    "name": "Area nearest point",
    "version": PLUGIN_VERSION,
    "description": "Area, perimeter, and distance to the nearest point for any polygon layer.",
    "inputs": [
        {
            "key": "areas",
            "label": "Areas",
            "description": "Polygons to measure. One output row per polygon.",
            "kind": "vector",
            "geometry": "polygon",
            "required": True,
            "multiple": False,
            "is_target": True,
            "context_radius_m": 0,
            "field_roles": [
                {
                    "key": "name_field",
                    "label": "Name",
                    "type": "string",
                    "required": False,
                    "suggest": ["name", "Name", "NAME", "label"],
                }
            ],
        },
        {
            "key": "points",
            "label": "Points",
            "description": "Optional points. Distance is measured to the nearest one.",
            "kind": "vector",
            "geometry": "point",
            "required": False,
            "multiple": False,
            "is_target": False,
            "context_radius_m": 0,
            "field_roles": [],
        },
    ],
    "parameters": [
        {
            "key": "measures",
            "label": "Measures",
            "type": "enum_list",
            "default": ["area", "perimeter", "nearest"],
            "options": ["area", "perimeter", "nearest"],
            "group": "Measures",
            "help": "Which columns to fill. The others are left empty.",
        },
        {
            "key": "ring_distances_m",
            "label": "Distance rings (m)",
            "type": "int_list",
            "default": [250, 1000],
            "min": 10,
            "max": 20000,
            "group": "points",
            "depends_on": "points",
            "help": "Cells farther than the largest ring are left empty on the distance raster.",
        },
    ],
    "outputs": [
        {
            "key": "areas_measured",
            "kind": "vector",
            "geometry": "polygon",
            "description": "Each area with the selected measures.",
        },
        {"key": "report", "kind": "report", "description": "Run report."},
        {
            "key": "distance_to_points",
            "kind": "raster",
            "label": "Distance to nearest point",
            "units": "m",
            "description": "Distance from each cell to the nearest point.",
        },
    ],
}

app = FastAPI()
_jobs: dict[str, dict[str, Any]] = {}
_lock = threading.Lock()


def _secret() -> str:
    return os.environ.get("PLUGIN_SHARED_SECRET", "").strip()


def _jobs_root() -> Path:
    raw = os.environ.get("PLUGIN_JOBS_ROOT", "").strip()
    if not raw:
        raise ValueError("PLUGIN_JOBS_ROOT is not set.")
    return Path(raw).resolve()


def _now() -> str:
    return datetime.now(UTC).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def _error(status: int, code: str, message: str) -> JSONResponse:
    return JSONResponse(status_code=status, content={"code": code, "message": message})


def _authorized(request: Request) -> JSONResponse | None:
    expected = _secret()
    header = request.headers.get("authorization") or ""
    token = header[7:].strip() if header.lower().startswith("bearer ") else ""
    if not expected or not token or not hmac.compare_digest(token, expected):
        return _error(401, "AUTH", "The secret was rejected.")
    return None


def _resolve(root: Path, run_id: str, rel: str) -> Path:
    text = str(rel or "").strip()
    if not text or "\\" in text or ":" in text or text.startswith("/") or ".." in text.split("/"):
        raise ValueError(f"Path is not a relative path inside the run: {text}")
    path = (root / text).resolve()
    base = (root / run_id).resolve()
    if path != base and base not in path.parents:
        raise ValueError("Path escapes the run folder.")
    return path


def _inputs(body: dict[str, Any], key: str) -> list[dict[str, Any]]:
    raw = body.get("inputs")
    rows = raw.get(key) if isinstance(raw, dict) else None
    if not isinstance(rows, list):
        return []
    return [row for row in rows if isinstance(row, dict)]


def _parameters(body: dict[str, Any]) -> tuple[list[str], list[int], list[dict[str, Any]]]:
    raw = body.get("parameters") if isinstance(body.get("parameters"), dict) else {}
    warnings: list[dict[str, Any]] = []
    measures = raw.get("measures", MANIFEST["parameters"][0]["default"])
    rings = raw.get("ring_distances_m", MANIFEST["parameters"][1]["default"])
    if "measures" not in raw:
        measures = list(MANIFEST["parameters"][0]["default"])
    if "ring_distances_m" not in raw:
        rings = list(MANIFEST["parameters"][1]["default"])
    for key in raw:
        if key not in {"measures", "ring_distances_m"}:
            warnings.append(
                {
                    "code": "UNKNOWN_PARAMETER",
                    "message": f"Ignored unknown parameter {key}.",
                }
            )
    if not isinstance(measures, list) or any(item not in {"area", "perimeter", "nearest"} for item in measures):
        raise ValueError("measures must be a list of area, perimeter, and nearest.")
    if len(set(measures)) != len(measures):
        raise ValueError("measures lists each option once.")
    if not isinstance(rings, list):
        raise ValueError("ring_distances_m must be a list of integers.")
    clean: list[int] = []
    for item in rings:
        if isinstance(item, bool) or not isinstance(item, int) or item < 10 or item > 20000:
            raise ValueError("Each ring distance must be an integer from 10 to 20000.")
        clean.append(item)
    return [str(item) for item in measures], clean, warnings


def _check(body: dict[str, Any]) -> dict[str, Any]:
    if not isinstance(body, dict):
        return _fail_report("BAD_REQUEST", "The request must be an object.")
    version = str(body.get("contract_version") or "")
    if not version.startswith("0.2."):
        return {
            "ok": False,
            "slots": {},
            "errors": [
                {
                    "code": "CONTRACT_VERSION",
                    "message": f"This plug-in accepts contract 0.2.x, not {version or 'an empty version'}.",
                }
            ],
            "warnings": [],
            "_status": 409,
        }
    run_id = str(body.get("run_id") or "")
    if _RUN_ID.fullmatch(run_id) is None:
        return _fail_report("BAD_REQUEST", "run_id must be 1–64 letters, numbers, underscores, or hyphens.")
    try:
        root = _jobs_root()
        measures, rings, warnings = _parameters(body)
    except ValueError as exc:
        return _fail_report("BAD_REQUEST", str(exc))
    slots: dict[str, Any] = {}
    errors: list[dict[str, Any]] = []
    areas = _inputs(body, "areas")
    points = _inputs(body, "points")
    if not areas:
        slots["areas"] = {"status": "error", "messages": ["Areas is required."]}
        errors.append({"code": "BAD_REQUEST", "message": "Areas is required.", "slot": "areas"})
    else:
        message = _vector_ok(root, run_id, areas[0], "polygon")
        slots["areas"] = {
            "status": "ok" if message is None else "error",
            "messages": [] if message is None else [message],
        }
        if message:
            errors.append({"code": "PATH", "message": message, "slot": "areas"})
    if not points:
        slots["points"] = {
            "status": "skipped",
            "messages": ["Optional slot empty; distance columns will be empty."],
        }
    else:
        message = _vector_ok(root, run_id, points[0], "point")
        slots["points"] = {
            "status": "ok" if message is None else "error",
            "messages": [] if message is None else [message],
        }
        if message:
            errors.append({"code": "PATH", "message": message, "slot": "points"})
    return {
        "ok": not errors,
        "slots": slots,
        "errors": errors,
        "warnings": warnings,
        "_measures": measures,
        "_rings": rings,
    }


def _fail_report(code: str, message: str) -> dict[str, Any]:
    return {
        "ok": False,
        "slots": {},
        "errors": [{"code": code, "message": message}],
        "warnings": [],
    }


def _vector_ok(root: Path, run_id: str, row: dict[str, Any], family: str) -> str | None:
    try:
        path = _resolve(root, run_id, str(row.get("path") or ""))
    except ValueError as exc:
        return str(exc)
    if not path.is_file():
        return f"Input file was not found: {row.get('path')}"
    import pyogrio

    info = pyogrio.read_info(path, layer=str(row.get("layer") or "data"))
    if not info.get("crs"):
        return "The layer has no CRS."
    geom = str(info.get("geometry_type") or "")
    if family == "polygon" and "Polygon" not in geom:
        return f"Areas must be polygons, found {geom or 'no geometry'}."
    if family == "point" and "Point" not in geom:
        return f"Points must be points, found {geom or 'no geometry'}."
    return None


def _read_frame(path: Path, layer: str):
    import geopandas as gpd

    frame = gpd.read_file(path, layer=layer)
    if frame.crs is None:
        raise ValueError(f"{path.name} has no CRS.")
    return frame.to_crs(4326)


def _to_3310():
    return Transformer.from_crs(4326, 3310, always_xy=True).transform


def _run_job(job_id: str, body: dict[str, Any]) -> None:
    report = _check(body)
    if not report.get("ok"):
        _finish_failed(job_id, report["errors"][0])
        return
    run_id = str(body["run_id"])
    root = _jobs_root()
    try:
        _compute(job_id, body, root, run_id, report["_measures"], report["_rings"])
    except Exception as exc:
        _finish_failed(job_id, {"code": "INTERNAL", "message": str(exc)})


def _compute(
    job_id: str,
    body: dict[str, Any],
    root: Path,
    run_id: str,
    measures: list[str],
    rings: list[int],
) -> None:
    import geopandas as gpd

    _set(job_id, state="running", phase="reading", progress=0.2, message="Reading areas")
    areas_row = _inputs(body, "areas")[0]
    areas = _read_frame(_resolve(root, run_id, areas_row["path"]), str(areas_row.get("layer") or "data"))
    points_rows = _inputs(body, "points")
    points = None
    if points_rows:
        points = _read_frame(
            _resolve(root, run_id, points_rows[0]["path"]),
            str(points_rows[0].get("layer") or "data"),
        )
    project = _to_3310()
    projected_points = []
    if points is not None and not points.empty:
        for geom in points.geometry:
            if geom is None or geom.is_empty:
                continue
            projected_points.append(shapely_transform(project, geom))
    name_column = ""
    field_map = areas_row.get("field_map") if isinstance(areas_row.get("field_map"), dict) else {}
    if isinstance(field_map.get("name_field"), str):
        name_column = field_map["name_field"]
    want_area = "area" in measures
    want_perimeter = "perimeter" in measures
    want_nearest = "nearest" in measures and bool(projected_points)
    rows: list[dict[str, Any]] = []
    geoms = []
    projected_areas = []
    for _, record in areas.iterrows():
        geom = record.geometry
        if geom is None or geom.is_empty:
            continue
        projected = shapely_transform(project, geom)
        projected_areas.append(projected)
        nearest = None
        if projected_points:
            nearest = min(projected.distance(point) for point in projected_points)
        name = record[name_column] if name_column and name_column in areas.columns else None
        rows.append(
            {
                "area_name": None if name is None else str(name),
                "area_km2": round(projected.area / 1_000_000, 6) if want_area else None,
                "perimeter_km": round(projected.length / 1000, 6) if want_perimeter else None,
                "nearest_point_m": round(float(nearest), 3) if want_nearest and nearest is not None else None,
            }
        )
        geoms.append(geom)
    if _cancelled(job_id):
        return
    _set(job_id, state="running", phase="writing", progress=0.6, message="Writing outputs")
    out_dir = root / run_id / "outputs"
    out_dir.mkdir(parents=True, exist_ok=True)
    result = out_dir / "result.gpkg"
    frame = gpd.GeoDataFrame(rows, geometry=geoms, crs="EPSG:4326")
    frame.to_file(result, layer="areas_measured", driver="GPKG")
    report_doc = _report(body, run_id, measures, rings, len(rows), bool(points_rows))
    (out_dir / "report.json").write_text(json.dumps(report_doc, indent=2), encoding="utf-8")
    with sqlite3.connect(result) as db:
        db.execute("CREATE TABLE IF NOT EXISTS run_report (report_json TEXT)")
        db.execute("DELETE FROM run_report")
        db.execute("INSERT INTO run_report (report_json) VALUES (?)", (json.dumps(report_doc),))
    raster_path = out_dir / "distance_to_points.tif"
    cap = max(rings) if rings else None
    _write_distance_raster(raster_path, projected_areas, projected_points, cap)
    if _cancelled(job_id):
        return
    rel = f"{run_id}/outputs"
    _set(
        job_id,
        state="succeeded",
        phase="done",
        progress=1,
        message="Finished",
        finished_at=_now(),
        outputs={
            "result": {"path": f"{rel}/result.gpkg", "layers": ["areas_measured"]},
            "report": {"path": f"{rel}/report.json"},
            "bundles": [],
            "rasters": [
                {
                    "key": "distance_to_points",
                    "path": f"{rel}/distance_to_points.tif",
                    "label": "Distance to nearest point",
                    "units": "m",
                }
            ],
        },
    )


def _report(
    body: dict[str, Any],
    run_id: str,
    measures: list[str],
    rings: list[int],
    count: int,
    has_points: bool,
) -> dict[str, Any]:
    return {
        "contract_version": CONTRACT,
        "plugin_id": PLUGIN_ID,
        "plugin_version": PLUGIN_VERSION,
        "run_id": run_id,
        "started_at": _now(),
        "finished_at": _now(),
        "inputs_used": {},
        "inputs_missing": [] if has_points else ["points"],
        "parameters": {"measures": measures, "ring_distances_m": rings},
        "counts": {"targets": count, "scored": count, "skipped": 0},
        "skip_reasons": {},
        "warnings": [],
        "fields": {
            "areas_measured": [
                {"name": "area_name", "type": "string", "description": "Value of the name field, when mapped."},
                {"name": "area_km2", "type": "number", "units": "km2", "description": "Area in square kilometers."},
                {"name": "perimeter_km", "type": "number", "units": "km", "description": "Perimeter in kilometers."},
                {
                    "name": "nearest_point_m",
                    "type": "number",
                    "units": "m",
                    "description": "Distance to the nearest point.",
                },
            ]
        },
        "rasters": {
            "distance_to_points": {
                "band": "distance_m",
                "units": "m",
                "nodata": NODATA,
                "description": "Distance from each cell to the nearest point.",
            }
        },
        "style_hints": [],
        "timings_s": {},
    }


def _write_distance_raster(
    path: Path,
    areas: list[Any],
    points: list[Any],
    cap: float | None,
) -> None:
    import rasterio
    from rasterio.transform import Affine

    if not areas:
        raise ValueError("There are no areas to cover.")
    minx = min(geom.bounds[0] for geom in areas)
    miny = min(geom.bounds[1] for geom in areas)
    maxx = max(geom.bounds[2] for geom in areas)
    maxy = max(geom.bounds[3] for geom in areas)
    width = max(16, math.ceil((maxx - minx) / CELL_M) or 1)
    height = max(16, math.ceil((maxy - miny) / CELL_M) or 1)
    xs = minx + (np.arange(width) + 0.5) * CELL_M
    ys = maxy - (np.arange(height) + 0.5) * CELL_M
    grid = np.full((height, width), NODATA, dtype="float32")
    if points:
        px = np.array([point.x for point in points], dtype="float64")
        py = np.array([point.y for point in points], dtype="float64")
        # Cell centers against every point. The reference run is a small extent.
        for row, y in enumerate(ys):
            dx = xs[None, :] - px[:, None]
            dy = y - py
            dist = np.sqrt(dx * dx + dy[:, None] * dy[:, None]).min(axis=0)
            if cap is not None:
                dist = np.where(dist <= cap, dist, NODATA)
            grid[row, :] = dist.astype("float32")
    transform = Affine(CELL_M, 0, minx, 0, -CELL_M, maxy)
    profile = {
        "driver": "GTiff",
        "width": width,
        "height": height,
        "count": 1,
        "dtype": "float32",
        "crs": "EPSG:3310",
        "transform": transform,
        "nodata": NODATA,
        "compress": "deflate",
        "tiled": True,
        "blockxsize": min(16, width),
        "blockysize": min(16, height),
    }
    with rasterio.open(path, "w", **profile) as dst:
        dst.write(grid, 1)
        dst.set_band_description(1, "distance_m")


def _set(job_id: str, **fields: Any) -> None:
    with _lock:
        row = _jobs.get(job_id)
        if row is None or row.get("state") == "cancelled":
            return
        row.update(fields)


def _cancelled(job_id: str) -> bool:
    with _lock:
        row = _jobs.get(job_id)
        return row is None or row.get("state") == "cancelled"


def _finish_failed(job_id: str, error: dict[str, Any]) -> None:
    _set(
        job_id,
        state="failed",
        phase="failed",
        progress=1,
        message=str(error.get("message") or "The job failed."),
        finished_at=_now(),
        error=error,
        outputs=None,
    )


def _public_status(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "job_id": row["job_id"],
        "run_id": row["run_id"],
        "state": row["state"],
        "phase": row["phase"],
        "progress": row["progress"],
        "message": row["message"],
        "started_at": row["started_at"],
        "finished_at": row["finished_at"],
        "warnings": row["warnings"],
        "error": row["error"],
        "outputs": row["outputs"],
    }


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "plugin_id": PLUGIN_ID, "version": PLUGIN_VERSION}


@app.get("/manifest")
def manifest(request: Request):
    denied = _authorized(request)
    if denied is not None:
        return denied
    return MANIFEST


@app.post("/validate")
async def validate(request: Request):
    denied = _authorized(request)
    if denied is not None:
        return denied
    body = await request.json()
    report = _check(body)
    status = int(report.pop("_status", 200))
    report.pop("_measures", None)
    report.pop("_rings", None)
    if status != 200:
        return JSONResponse(status_code=status, content=report["errors"][0] if report.get("errors") else report)
    return report


@app.post("/jobs", status_code=202)
async def start_job(request: Request):
    denied = _authorized(request)
    if denied is not None:
        return denied
    body = await request.json()
    report = _check(body)
    if not report.get("ok"):
        error = report["errors"][0]
        code = str(error.get("code") or "BAD_REQUEST")
        status = 409 if code == "CONTRACT_VERSION" else 400
        return _error(status, code, str(error.get("message") or "The request was rejected."))
    job_id = "job_" + uuid.uuid4().hex[:12]
    with _lock:
        _jobs[job_id] = {
            "job_id": job_id,
            "run_id": body.get("run_id"),
            "state": "queued",
            "phase": "queued",
            "progress": 0,
            "message": "Queued",
            "started_at": _now(),
            "finished_at": None,
            "warnings": report.get("warnings") or [],
            "error": None,
            "outputs": None,
        }
    threading.Thread(target=_run_job, args=(job_id, body), daemon=True).start()
    return {"job_id": job_id}


@app.get("/jobs/{job_id}")
def job_status(job_id: str, request: Request):
    denied = _authorized(request)
    if denied is not None:
        return denied
    with _lock:
        row = _jobs.get(job_id)
        if row is None:
            return _error(404, "NOT_FOUND", "No job with that id.")
        return _public_status(dict(row))


@app.post("/jobs/{job_id}/cancel", status_code=202)
def cancel_job(job_id: str, request: Request):
    denied = _authorized(request)
    if denied is not None:
        return denied
    with _lock:
        row = _jobs.get(job_id)
        if row is None:
            return _error(404, "NOT_FOUND", "No job with that id.")
        if row["state"] not in {"succeeded", "failed", "cancelled"}:
            row["state"] = "cancelled"
            row["phase"] = "cancelled"
            row["message"] = "Cancelled"
            row["finished_at"] = _now()
            row["error"] = {"code": "CANCELLED", "message": "Cancelled by request."}
    return {"job_id": job_id, "state": "cancelling"}
