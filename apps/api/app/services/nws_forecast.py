"""NWS hourly forecast service — sample the study area and store point×hour rows."""

from __future__ import annotations

import asyncio
import json
import logging
import math
import os
import re
from datetime import UTC, datetime, timedelta
from typing import Any, Callable
from uuid import UUID, uuid4

import httpx
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm.attributes import flag_modified

from app.db import SessionLocal
from app.models import ProjectLayer
from app.services.study_area import get_study_area_geojson

logger = logging.getLogger(__name__)

NWS_BASE = "https://api.weather.gov"
DEFAULT_USER_AGENT = (
    "GeospatialIntelligence/1.0 (self-hosted map application)"
)
DEFAULT_SPACING_KM = 5.0
MAX_POINTS = 50
FORECAST_HOURS = 48
LAYER_KEY_PREFIX = "service:nws-forecast"
_DURATION = re.compile(
    r"^P(?:(?P<days>\d+)D)?(?:T(?:(?P<hours>\d+)H)?(?:(?P<minutes>\d+)M)?(?:(?P<seconds>\d+)S)?)?$",
    re.I,
)

_JOBS: dict[str, dict[str, Any]] = {}
_QUEUE: asyncio.Queue[str] | None = None
_PUMP: asyncio.Task[None] | None = None


def nws_user_agent() -> str:
    return (os.environ.get("NWS_USER_AGENT") or DEFAULT_USER_AGENT).strip() or DEFAULT_USER_AGENT


def expand_valid_time(valid_time: str) -> list[datetime]:
    """Expand an ISO-8601 start/duration into hourly UTC instants covering the interval."""
    raw = (valid_time or "").strip()
    if not raw:
        return []
    start_s, _, duration_s = raw.partition("/")
    try:
        start = datetime.fromisoformat(start_s.replace("Z", "+00:00")).astimezone(UTC)
    except ValueError:
        return []
    hours = 1
    if duration_s:
        match = _DURATION.match(duration_s)
        if match:
            days = int(match.group("days") or 0)
            hrs = int(match.group("hours") or 0)
            mins = int(match.group("minutes") or 0)
            secs = int(match.group("seconds") or 0)
            total = days * 24 + hrs + (1 if mins or secs else 0)
            hours = max(1, total)
        else:
            hours = 1
    return [start + timedelta(hours=i) for i in range(hours)]


def convert_temperature_f(value: float | None, uom: str | None) -> float | None:
    if value is None:
        return None
    unit = (uom or "").lower()
    if "degc" in unit or unit.endswith(":c"):
        return round(value * 9.0 / 5.0 + 32.0, 2)
    if "degf" in unit or unit.endswith(":f"):
        return round(float(value), 2)
    # NWS gridpoint temperature is °C when uom is present; assume °C if omitted.
    return round(value * 9.0 / 5.0 + 32.0, 2)


def convert_wind_mph(value: float | None, uom: str | None) -> float | None:
    if value is None:
        return None
    unit = (uom or "").lower().replace(" ", "")
    if "mile" in unit or "mi_h" in unit or "mph" in unit:
        return round(float(value), 2)
    if (
        "meter_second" in unit
        or "metersecond" in unit
        or "m_s-1" in unit
        or "m/s" in unit
    ):
        return round(value * 2.2369362920544, 2)
    if "km_h" in unit or "km/h" in unit or "kilometer" in unit:
        return round(value / 1.609344, 2)
    # Prefer km/h when NWS omits uom (common historical case).
    return round(value / 1.609344, 2)


def _ring_bbox(coords: list[list[float]]) -> tuple[float, float, float, float]:
    xs = [c[0] for c in coords]
    ys = [c[1] for c in coords]
    return min(xs), min(ys), max(xs), max(ys)


def _point_in_ring(lon: float, lat: float, ring: list[list[float]]) -> bool:
    inside = False
    n = len(ring)
    if n < 4:
        return False
    j = n - 1
    for i in range(n):
        xi, yi = ring[i][0], ring[i][1]
        xj, yj = ring[j][0], ring[j][1]
        if ((yi > lat) != (yj > lat)) and (
            lon < (xj - xi) * (lat - yi) / ((yj - yi) or 1e-15) + xi
        ):
            inside = not inside
        j = i
    return inside


def _geometry_rings(geom: dict[str, Any]) -> list[list[list[float]]]:
    gtype = geom.get("type")
    coords = geom.get("coordinates") or []
    if gtype == "Polygon":
        return [coords[0]] if coords else []
    if gtype == "MultiPolygon":
        return [poly[0] for poly in coords if poly]
    return []


def sample_study_points(
    study_area: dict[str, Any],
    *,
    spacing_km: float = DEFAULT_SPACING_KM,
    max_points: int = MAX_POINTS,
) -> list[tuple[float, float]]:
    """Centroid plus a grid across the study area. Returns (lon, lat) pairs."""
    rings = _geometry_rings(study_area)
    if not rings:
        return []
    spacing = max(0.5, float(spacing_km or DEFAULT_SPACING_KM))
    cap = max(1, min(int(max_points or MAX_POINTS), MAX_POINTS))

    all_coords = [pt for ring in rings for pt in ring]
    west, south, east, north = _ring_bbox(all_coords)
    # Approximate centroid of outer ring
    outer = rings[0]
    area = 0.0
    cx = 0.0
    cy = 0.0
    for i in range(len(outer) - 1):
        x0, y0 = outer[i][0], outer[i][1]
        x1, y1 = outer[i + 1][0], outer[i + 1][1]
        cross = x0 * y1 - x1 * y0
        area += cross
        cx += (x0 + x1) * cross
        cy += (y0 + y1) * cross
    if abs(area) < 1e-12:
        centroid = ((west + east) / 2.0, (south + north) / 2.0)
    else:
        area *= 0.5
        centroid = (cx / (6.0 * area), cy / (6.0 * area))

    mid_lat = (south + north) / 2.0
    dlat = spacing / 111.32
    dlon = spacing / max(0.2, 111.32 * math.cos(math.radians(mid_lat)))

    # Collect the full in-polygon grid first, then keep the centroid plus an
    # even stride subsample. Taking the first N from the SW corner left large
    # study areas without forecast points in the north/east (FORECAST_FAR).
    seen: set[tuple[float, float]] = set()
    grid: list[tuple[float, float]] = []
    y = south
    while y <= north + 1e-12:
        x = west
        while x <= east + 1e-12:
            if any(_point_in_ring(x, y, ring) for ring in rings):
                key = (round(x, 5), round(y, 5))
                if key not in seen:
                    seen.add(key)
                    grid.append((x, y))
            x += dlon
        y += dlat

    ckey = (round(centroid[0], 5), round(centroid[1], 5))
    out: list[tuple[float, float]] = [centroid]
    rest = [pt for pt in grid if (round(pt[0], 5), round(pt[1], 5)) != ckey]
    if not rest:
        return out[:cap]
    remain = cap - 1
    if len(rest) <= remain:
        out.extend(rest)
        return out

    # Farthest-point sample so large rectangles keep NE/NW corners, not a
    # diagonal band from row-major stride.
    def _d2(a: tuple[float, float], b: tuple[float, float]) -> float:
        dx = a[0] - b[0]
        dy = a[1] - b[1]
        return dx * dx + dy * dy

    while len(out) < cap and rest:
        best_i = 0
        best_min = -1.0
        for i, pt in enumerate(rest):
            nearest = min(_d2(pt, kept) for kept in out)
            if nearest > best_min:
                best_min = nearest
                best_i = i
        out.append(rest.pop(best_i))
    return out


def _layer_series(props: dict[str, Any], key: str) -> tuple[str | None, list[dict[str, Any]]]:
    block = props.get(key) if isinstance(props.get(key), dict) else {}
    uom = block.get("uom") if isinstance(block, dict) else None
    values = block.get("values") if isinstance(block, dict) else None
    if not isinstance(values, list):
        values = []
    return (str(uom) if uom else None, values)


def _series_by_hour(
    values: list[dict[str, Any]],
    convert: Callable[[float | None, str | None], float | None],
    uom: str | None,
    *,
    start: datetime,
    end: datetime,
) -> dict[datetime, float | None]:
    out: dict[datetime, float | None] = {}
    for entry in values:
        if not isinstance(entry, dict):
            continue
        raw = entry.get("validTime") or entry.get("valid_time")
        if not isinstance(raw, str):
            continue
        val = entry.get("value")
        if val is not None:
            try:
                val_f = float(val)
            except (TypeError, ValueError):
                val_f = None
        else:
            val_f = None
        converted = convert(val_f, uom)
        for hour in expand_valid_time(raw):
            if hour < start or hour >= end:
                continue
            out.setdefault(hour, converted)
    return out


def rows_from_gridpoint(
    *,
    lon: float,
    lat: float,
    grid_id: str,
    grid_props: dict[str, Any],
    fetched_at: datetime,
    hours: int = FORECAST_HOURS,
) -> list[dict[str, Any]]:
    """Build one property dict per hour for one sample point."""
    now = fetched_at.astimezone(UTC).replace(minute=0, second=0, microsecond=0)
    end = now + timedelta(hours=max(1, hours))
    temp_uom, temp_vals = _layer_series(grid_props, "temperature")
    wind_uom, wind_vals = _layer_series(grid_props, "windSpeed")
    gust_uom, gust_vals = _layer_series(grid_props, "windGust")
    dir_uom, dir_vals = _layer_series(grid_props, "windDirection")
    rh_uom, rh_vals = _layer_series(grid_props, "relativeHumidity")

    temps = _series_by_hour(temp_vals, convert_temperature_f, temp_uom, start=now, end=end)
    winds = _series_by_hour(wind_vals, convert_wind_mph, wind_uom, start=now, end=end)
    gusts = _series_by_hour(gust_vals, convert_wind_mph, gust_uom, start=now, end=end)
    dirs = _series_by_hour(dir_vals, lambda v, _u: None if v is None else round(float(v), 1), dir_uom, start=now, end=end)
    rhs = _series_by_hour(
        rh_vals,
        lambda v, _u: None if v is None else round(float(v), 1),
        rh_uom,
        start=now,
        end=end,
    )
    hours_set = sorted(set(temps) | set(winds) | set(gusts) | set(dirs) | set(rhs))
    fetched = fetched_at.astimezone(UTC).isoformat().replace("+00:00", "Z")
    rows: list[dict[str, Any]] = []
    for hour in hours_set:
        rows.append(
            {
                "lon": lon,
                "lat": lat,
                "properties": {
                    "valid_time": hour.isoformat().replace("+00:00", "Z"),
                    "wind_speed_mph": winds.get(hour),
                    "wind_gust_mph": gusts.get(hour),
                    "wind_from_deg": dirs.get(hour),
                    "temperature_f": temps.get(hour),
                    "relative_humidity_pct": rhs.get(hour),
                    "nws_grid_id": grid_id,
                    "fetched_at": fetched,
                },
            }
        )
    return rows


async def _http_get_json(
    client: httpx.AsyncClient,
    url: str,
    *,
    retries: int = 3,
) -> dict[str, Any]:
    last_exc: Exception | None = None
    for attempt in range(retries):
        try:
            response = await client.get(url)
            if response.status_code in {500, 502, 503, 504} and attempt + 1 < retries:
                await asyncio.sleep(0.6 * (attempt + 1))
                continue
            if response.status_code == 429 and attempt + 1 < retries:
                await asyncio.sleep(1.2 * (attempt + 1))
                continue
            response.raise_for_status()
            data = response.json()
            if not isinstance(data, dict):
                raise ValueError("NWS response was not an object")
            return data
        except (httpx.HTTPError, ValueError, json.JSONDecodeError) as exc:
            last_exc = exc
            if attempt + 1 < retries:
                await asyncio.sleep(0.6 * (attempt + 1))
                continue
            raise
    raise RuntimeError(str(last_exc) if last_exc else "NWS request failed")


async def fetch_point_forecast(
    client: httpx.AsyncClient,
    lon: float,
    lat: float,
    *,
    fetched_at: datetime,
    hours: int = FORECAST_HOURS,
) -> tuple[str, list[dict[str, Any]]]:
    """Return (nws_grid_id, rows) for one sample point."""
    points_url = f"{NWS_BASE}/points/{lat:.4f},{lon:.4f}"
    meta = await _http_get_json(client, points_url)
    props = meta.get("properties") if isinstance(meta.get("properties"), dict) else {}
    grid_url = props.get("forecastGridData")
    grid_id = props.get("gridId")
    grid_x = props.get("gridX")
    grid_y = props.get("gridY")
    if not grid_url or not isinstance(grid_url, str):
        raise ValueError(f"No forecastGridData for {lat},{lon}")
    cell = f"{grid_id}/{grid_x},{grid_y}" if grid_id is not None else grid_url
    grid = await _http_get_json(client, grid_url)
    grid_props = grid.get("properties") if isinstance(grid.get("properties"), dict) else {}
    rows = rows_from_gridpoint(
        lon=lon,
        lat=lat,
        grid_id=str(cell),
        grid_props=grid_props,
        fetched_at=fetched_at,
        hours=hours,
    )
    return str(cell), rows


async def collect_forecast_rows(
    study_area: dict[str, Any],
    *,
    spacing_km: float = DEFAULT_SPACING_KM,
    max_points: int = MAX_POINTS,
    hours: int = FORECAST_HOURS,
    client: httpx.AsyncClient | None = None,
    fetched_at: datetime | None = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Sample points, dedupe by NWS grid cell, return rows + summary."""
    points = sample_study_points(study_area, spacing_km=spacing_km, max_points=max_points)
    if not points:
        raise ValueError("The project study area has no polygon to sample.")
    fetched = fetched_at or datetime.now(UTC)
    own_client = client is None
    http = client or httpx.AsyncClient(
        timeout=60.0,
        headers={
            "User-Agent": nws_user_agent(),
            "Accept": "application/geo+json",
        },
    )
    rows: list[dict[str, Any]] = []
    seen_grids: set[str] = set()
    sample_count = 0
    try:
        for lon, lat in points:
            try:
                grid_id, point_rows = await fetch_point_forecast(
                    http, lon, lat, fetched_at=fetched, hours=hours
                )
            except Exception as exc:  # noqa: BLE001 — continue other points
                logger.warning("NWS point %s,%s failed: %s", lat, lon, exc)
                continue
            if grid_id in seen_grids:
                continue
            seen_grids.add(grid_id)
            sample_count += 1
            rows.extend(point_rows)
    finally:
        if own_client:
            await http.aclose()
    if not rows:
        raise ValueError("NWS returned no forecast rows for the study area.")
    summary = {
        "pointsSampled": sample_count,
        "pointsConsidered": len(points),
        "grids": len(seen_grids),
        "hours": hours,
        "rows": len(rows),
        "fetchedAt": fetched.astimezone(UTC).isoformat().replace("+00:00", "Z"),
        "spacingKm": spacing_km,
    }
    return rows, summary


def jobs_for_project(project_id: UUID) -> list[dict[str, Any]]:
    return [job for job in _JOBS.values() if job.get("projectId") == str(project_id)]


def job_snapshot(job_id: str) -> dict[str, Any] | None:
    job = _JOBS.get(job_id)
    return dict(job) if job else None


def start_nws_forecast(
    project_id: UUID,
    *,
    spacing_km: float = DEFAULT_SPACING_KM,
    max_points: int = MAX_POINTS,
    title: str | None = None,
    refresh_layer_id: UUID | None = None,
) -> str:
    job_id = uuid4().hex
    _JOBS[job_id] = {
        "id": job_id,
        "projectId": str(project_id),
        "status": "queued",
        "phase": "queued",
        "message": "Queued",
        "startedAt": datetime.now(UTC).isoformat().replace("+00:00", "Z"),
        "spacingKm": float(spacing_km),
        "maxPoints": int(max_points),
        "title": (title or "NWS Forecast").strip() or "NWS Forecast",
        "refreshLayerId": str(refresh_layer_id) if refresh_layer_id else None,
        "layerId": None,
        "layerTitle": None,
        "rows": 0,
        "points": 0,
        "hours": FORECAST_HOURS,
        "error": None,
    }
    _ensure_pump()
    assert _QUEUE is not None
    _QUEUE.put_nowait(job_id)
    return job_id


def _ensure_pump() -> None:
    global _QUEUE, _PUMP
    try:
        loop = asyncio.get_running_loop()
    except RuntimeError:
        return
    if _QUEUE is None:
        _QUEUE = asyncio.Queue()
    if _PUMP is None or _PUMP.done():
        _PUMP = loop.create_task(_pump())


async def _pump() -> None:
    assert _QUEUE is not None
    while True:
        job_id = await _QUEUE.get()
        try:
            await _run_job(job_id)
        except Exception:  # noqa: BLE001
            logger.exception("NWS forecast job %s crashed", job_id)
            job = _JOBS.get(job_id)
            if job:
                job["status"] = "error"
                job["phase"] = "error"
                job["message"] = "The forecast job failed."
                job["error"] = "The forecast job failed."


async def _run_job(job_id: str) -> None:
    job = _JOBS.get(job_id)
    if not job:
        return
    job["status"] = "running"
    job["phase"] = "study"
    job["message"] = "Reading the study area"
    project_id = UUID(job["projectId"])
    async with SessionLocal() as db:
        try:
            study = await get_study_area_geojson(db, project_id)
            if not study:
                raise ValueError("This project has no study area.")
            job["phase"] = "fetch"
            job["message"] = "Fetching NWS grid forecasts"
            rows, summary = await collect_forecast_rows(
                study,
                spacing_km=float(job["spacingKm"]),
                max_points=int(job["maxPoints"]),
            )
            job["phase"] = "save"
            job["message"] = "Saving forecast points"
            layer = await _save_rows(
                db,
                project_id,
                rows,
                summary=summary,
                title=str(job["title"]),
                refresh_layer_id=UUID(job["refreshLayerId"]) if job.get("refreshLayerId") else None,
            )
            await db.commit()
            job["status"] = "done"
            job["phase"] = "done"
            job["message"] = (
                f"Fetched {summary['pointsSampled']} points · "
                f"{summary['hours']} hours · {summary['rows']} rows"
            )
            job["layerId"] = str(layer.id)
            job["layerTitle"] = layer.display_title
            job["rows"] = summary["rows"]
            job["points"] = summary["pointsSampled"]
            job["hours"] = summary["hours"]
            job["fetchedAt"] = summary["fetchedAt"]
            # Attach layer out shape lazily via router
            job["layer"] = {
                "id": str(layer.id),
                "display_title": layer.display_title,
                "feature_count": layer.feature_count,
                "layer_key": layer.layer_key,
                "clipped_at": layer.clipped_at.isoformat() if layer.clipped_at else None,
                "status": layer.status,
            }
        except Exception as exc:  # noqa: BLE001
            await db.rollback()
            job["status"] = "error"
            job["phase"] = "error"
            job["message"] = str(exc)[:300]
            job["error"] = str(exc)[:300]
            logger.exception("NWS forecast job %s failed", job_id)


def _fetched_title(base: str, fetched_at: datetime) -> str:
    local = fetched_at.astimezone()
    hour = local.hour % 12 or 12
    suffix = "p" if local.hour >= 12 else "a"
    stamp = f"{local.strftime('%b')} {local.day}, {hour}:{local.strftime('%M')}{suffix}"
    root = (base or "NWS Forecast").split(" · Fetched ")[0].strip() or "NWS Forecast"
    return f"{root} · Fetched {stamp}"[:300]


async def _save_rows(
    db: AsyncSession,
    project_id: UUID,
    rows: list[dict[str, Any]],
    *,
    summary: dict[str, Any],
    title: str,
    refresh_layer_id: UUID | None,
) -> ProjectLayer:
    fetched_at = datetime.fromisoformat(summary["fetchedAt"].replace("Z", "+00:00"))
    layer: ProjectLayer | None = None
    if refresh_layer_id is not None:
        layer = await db.get(ProjectLayer, refresh_layer_id)
        if layer is None or layer.project_id != project_id:
            raise ValueError("That forecast layer is not on this project.")
        await db.execute(
            text("DELETE FROM project_layer_features WHERE project_layer_id = CAST(:lid AS uuid)"),
            {"lid": str(layer.id)},
        )
    if layer is None:
        layer = ProjectLayer(
            id=uuid4(),
            project_id=project_id,
            catalog_source_id=None,
            catalog_layer_id=f"service-nws-{uuid4().hex[:12]}",
            layer_key=f"{LAYER_KEY_PREFIX}:{project_id}"[:300],
            dimension="service",
            display_title=_fetched_title(title, fetched_at),
            status="clipped",
            sort_order=999,
            feature_count=0,
            clipped_at=fetched_at,
            lineage={
                "tool": "nws-forecast",
                "fetchedAt": summary["fetchedAt"],
                "pointsSampled": summary["pointsSampled"],
                "hours": summary["hours"],
                "spacingKm": summary["spacingKm"],
            },
        )
        db.add(layer)
        await db.flush()
    else:
        layer.display_title = _fetched_title(layer.display_title, fetched_at)
        layer.clipped_at = fetched_at
        layer.status = "clipped"
        layer.error_message = None
        lineage = dict(layer.lineage) if isinstance(layer.lineage, dict) else {}
        lineage.update(
            {
                "tool": "nws-forecast",
                "fetchedAt": summary["fetchedAt"],
                "pointsSampled": summary["pointsSampled"],
                "hours": summary["hours"],
                "spacingKm": summary["spacingKm"],
            }
        )
        layer.lineage = lineage
        flag_modified(layer, "lineage")

    # Batch insert
    batch: list[dict[str, Any]] = []
    for row in rows:
        batch.append(
            {
                "id": str(uuid4()),
                "lid": str(layer.id),
                "props": row["properties"],
                "lon": float(row["lon"]),
                "lat": float(row["lat"]),
            }
        )
        if len(batch) >= 500:
            await _insert_batch(db, batch)
            batch = []
    if batch:
        await _insert_batch(db, batch)
    layer.feature_count = len(rows)
    await db.flush()
    return layer


async def _insert_batch(db: AsyncSession, batch: list[dict[str, Any]]) -> None:
    await db.execute(
        text(
            """
            INSERT INTO project_layer_features (id, project_layer_id, properties, geom)
            SELECT CAST(x.id AS uuid), CAST(x.lid AS uuid), x.props,
                   ST_SetSRID(ST_MakePoint(x.lon, x.lat), 4326)
            FROM jsonb_to_recordset(CAST(:rows AS jsonb)) AS x(
              id text, lid text, props jsonb, lon double precision, lat double precision
            )
            """
        ),
        {"rows": json.dumps(batch)},
    )

