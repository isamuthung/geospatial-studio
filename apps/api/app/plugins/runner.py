"""In-process plug-in runs. State lives in plugin_runs, and one worker claims a row."""

from __future__ import annotations

import asyncio
import json
import logging
import shutil
from datetime import UTC, datetime, timedelta
from pathlib import Path
from uuid import UUID, uuid4

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.db import SessionLocal
from app.models import Plugin, PluginRun, Project, ProjectLayer, UserPluginConnection
from app.plugins.client import PluginClient, PluginClientError, PluginUnreachable
from app.plugins.crypto import SecretsKeyError, decrypt_secret
from app.plugins.export import ExportError, export_inputs
from app.plugins.form import build_job_request, catalog_ids_from_layers
from app.plugins.ingest import ingest_outputs
from app.plugins.manifest import ManifestError, parse_manifest
from app.plugins.paths import run_directory, validate_run_id
from app.plugins.raster_output import ingest_raster_outputs, listed_rasters
from app.plugins.report_summary import store_style_notes, summarize_report
from app.plugins.site_bundle import SiteBundleError, bundle_is_site, public_results_site, publish_site
from app.plugins.styles import geometry_kind, styles_from_report, write_layer_styles
from app.services.artifact_storage import get_artifact_storage
from app.services.workspace import get_or_create_workspace_state, record_clipped_layers_on_map

log = logging.getLogger("app.plugins.runner")

_WORKER = uuid4().hex
_TERMINAL = {"succeeded", "failed", "cancelled", "failed_validation"}
_POLL_S = 2.0
_POLL_LIMIT_S = 4 * 60 * 60
_POLL_BACKOFF_MAX_S = 30.0
_UNREACHABLE_AFTER = timedelta(minutes=2)
_RETRY_MESSAGE = "Plug-in not responding, retrying…"
_CLAIM_STALE = "90 seconds"

_CLAIM = text(
    f"""
    UPDATE plugin_runs
    SET claim_token = :token,
        claimed_at = now(),
        updated_at = now()
    WHERE id = :id
      AND state IN ('queued', 'running')
      AND (
        claim_token IS NULL
        OR claim_token = :token
        OR claimed_at < now() - interval '{_CLAIM_STALE}'
      )
    RETURNING id
    """
)


class RunError(Exception):
    def __init__(self, message: str, *, code: str = "INTERNAL") -> None:
        super().__init__(message)
        self.message = message
        self.code = code


def new_run_id() -> str:
    return validate_run_id("run_" + uuid4().hex[:12])


def launch(run_id: str) -> None:
    asyncio.create_task(execute_run(run_id))


async def create_run(
    db: AsyncSession,
    *,
    project_id: UUID,
    plugin: Plugin,
    user_id: UUID,
    connection: UserPluginConnection,
    config: dict,
) -> PluginRun:
    from app.plugins.run_label import resolve_run_label

    prior = (
        await db.execute(
            select(PluginRun.id).where(
                PluginRun.project_id == project_id,
                PluginRun.plugin_id == plugin.id,
            )
        )
    ).scalars().all()
    run_label = resolve_run_label(config, run_index=len(prior) + 1)
    stored = dict(config) if isinstance(config, dict) else {}
    stored["runLabel"] = run_label
    row = PluginRun(
        id=new_run_id(),
        project_id=project_id,
        plugin_id=plugin.id,
        user_id=user_id,
        plugin_version=connection.plugin_version,
        contract_version=connection.contract_version,
        state="queued",
        phase="queued",
        progress=0,
        message="Starting",
        request_json={"config": stored, "runLabel": run_label},
        phases_json=[],
        output_layer_ids=[],
        bundle_artifact_ids=[],
    )
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return row


async def resume_plugin_runs() -> None:
    try:
        async with SessionLocal() as db:
            rows = (
                await db.execute(
                    select(PluginRun.id).where(PluginRun.state.in_(["queued", "running"]))
                )
            ).scalars().all()
        for run_id in rows:
            if await _claim(run_id):
                launch(run_id)
    except Exception:
        log.exception("plugin run resume failed")


async def cleanup_plugin_runs() -> None:
    """Delete run folders older than the retention window. Active runs stay."""
    try:
        settings = get_settings()
        root = Path(settings.plugin_jobs_root)
        if not root.is_dir():
            return
        cutoff = datetime.now(UTC) - timedelta(days=max(1, int(settings.plugin_run_retention_days)))
        async with SessionLocal() as db:
            active = set(
                (
                    await db.execute(
                        select(PluginRun.id).where(PluginRun.state.in_(["queued", "running"]))
                    )
                ).scalars().all()
            )
        for child in root.iterdir():
            if not child.is_dir() or child.name in active:
                continue
            modified = datetime.fromtimestamp(child.stat().st_mtime, UTC)
            if modified < cutoff:
                shutil.rmtree(child, ignore_errors=True)
    except Exception:
        log.exception("plugin run cleanup failed")


async def execute_run(run_id: str) -> None:
    if not await _claim(run_id):
        return
    try:
        await _drive(run_id)
    except (ExportError, RunError) as exc:
        message = exc.message if isinstance(exc, (ExportError, RunError)) else str(exc)
        code = exc.code if isinstance(exc, RunError) else "EXPORT"
        await _fail(run_id, code, message)
    except Exception:
        log.exception("plugin run failed id=%s", run_id)
        await _fail(run_id, "INTERNAL", "The run stopped unexpectedly.")


async def cancel_run(db: AsyncSession, row: PluginRun) -> PluginRun:
    if row.state in _TERMINAL:
        return row
    row.state = "cancelled"
    row.phase = "cancelled"
    row.message = "Cancelled"
    row.finished_at = datetime.now(UTC)
    await db.commit()
    if row.job_id:
        try:
            connection = await _connection(db, row)
            secret = _secret(connection)
            await PluginClient().cancel_job(connection.base_url, secret, row.job_id)
        except (PluginClientError, SecretsKeyError, RunError):
            pass
    return row


def public_run(row: PluginRun, layers: list[dict] | None = None) -> dict:
    from app.plugins.run_label import run_label_from_request

    return {
        "id": row.id,
        "state": row.state,
        "phase": row.phase,
        "progress": row.progress,
        "message": row.message,
        "jobId": row.job_id,
        "error": row.error_json,
        "phases": row.phases_json if isinstance(row.phases_json, list) else [],
        "outputLayerIds": row.output_layer_ids if isinstance(row.output_layer_ids, list) else [],
        "layers": layers or [],
        "runLabel": run_label_from_request(
            row.request_json if isinstance(row.request_json, dict) else None
        ),
        "startedAt": row.started_at.isoformat() if row.started_at else None,
        "finishedAt": row.finished_at.isoformat() if row.finished_at else None,
        "report": summarize_report(row.report_json if isinstance(row.report_json, dict) else None),
        "resultsSite": public_results_site(
            row.id,
            row.result_site_json if isinstance(row.result_site_json, dict) else None,
        ),
    }


async def layer_summaries(db: AsyncSession, row: PluginRun) -> list[dict]:
    ids = row.output_layer_ids if isinstance(row.output_layer_ids, list) else []
    parsed: list[UUID] = []
    for item in ids:
        try:
            parsed.append(UUID(str(item)))
        except ValueError:
            continue
    if not parsed:
        return []
    layers = (
        await db.execute(select(ProjectLayer).where(ProjectLayer.id.in_(parsed)))
    ).scalars().all()
    return [
        {
            "id": str(layer.id),
            "title": layer.display_title,
            "featureCount": int(layer.feature_count or 0),
            "catalogLayerId": layer.catalog_layer_id,
            "kind": (layer.lineage or {}).get("coverageKind") if isinstance(layer.lineage, dict) else None,
            "units": (layer.lineage or {}).get("units") if isinstance(layer.lineage, dict) else None,
            "crs": (layer.lineage or {}).get("crs") if isinstance(layer.lineage, dict) else None,
        }
        for layer in layers
    ]


async def _drive(run_id: str) -> None:
    async with SessionLocal() as db:
        row = await db.get(PluginRun, run_id)
        if row is None or row.state in _TERMINAL:
            return
        if row.job_id:
            await _poll(db, row)
            return
        connection = await _connection(db, row)
        plugin = await db.get(Plugin, row.plugin_id)
        project = await db.get(Project, row.project_id)
        if plugin is None or project is None:
            raise RunError("The project or plug-in is no longer available.")
        try:
            manifest = parse_manifest(connection.manifest_json)
        except ManifestError as exc:
            raise RunError(str(exc), code="CONTRACT_VERSION") from exc
        config = {}
        if isinstance(row.request_json, dict) and isinstance(row.request_json.get("config"), dict):
            config = row.request_json["config"]
        secret = _secret(connection)
        await _mark(db, row, "running", "exporting", 0.02, "Exporting inputs")
        await db.commit()
        names: dict[str, str] = {}
        root = Path(get_settings().plugin_jobs_root)
        await export_inputs(db, project, manifest, config, root, row.id, names=names)
        await db.refresh(project, attribute_names=["layers"])
        from app.services.source_citation import citations_for_request, job_context

        layers = list(project.layers or [])
        job = build_job_request(
            manifest,
            config,
            names=names,
            catalog_ids=catalog_ids_from_layers(layers),
            citations=await citations_for_request(db, layers, config),
            context=job_context(project, config.get("runLabel") if isinstance(config, dict) else None),
            run_id=row.id,
        )
        stored = {"config": config, "job": job}
        row.request_json = stored
        (run_directory(root, row.id) / "request.json").write_text(
            json.dumps(job, indent=2),
            encoding="utf-8",
        )
        await _mark(db, row, "running", "validating", 0.08, "Checking the exported inputs")
        await db.commit()
        try:
            report = await PluginClient().validate(connection.base_url, secret, job)
        except PluginUnreachable as exc:
            raise RunError(exc.message) from exc
        except PluginClientError as exc:
            raise RunError(exc.message, code=exc.code) from exc
        row.validation_json = report
        if not bool(report.get("ok")):
            errors = report.get("errors") if isinstance(report.get("errors"), list) else []
            first = errors[0] if errors and isinstance(errors[0], dict) else {}
            message = str(first.get("message") or "The plug-in rejected the inputs.")
            await _mark(db, row, "failed_validation", "validating", row.progress or 0.08, message)
            row.error_json = {"code": first.get("code") or "BAD_REQUEST", "message": message}
            row.finished_at = datetime.now(UTC)
            await db.commit()
            return
        await _mark(db, row, "running", "submitting", 0.12, "Sending the job")
        await db.commit()
        try:
            created = await PluginClient().start_job(connection.base_url, secret, job)
        except PluginUnreachable as exc:
            raise RunError(exc.message) from exc
        except PluginClientError as exc:
            raise RunError(exc.message, code=exc.code) from exc
        job_id = created.get("job_id") or created.get("jobId")
        if not isinstance(job_id, str) or not job_id.strip():
            raise RunError("The plug-in did not return a job id.")
        row.job_id = job_id.strip()
        await _mark(db, row, "running", "queued", 0.14, "Queued with the plug-in")
        await db.commit()
        await _poll(db, row)


def _backoff_s(attempt: int) -> float:
    """2s, 4s, 8s, 16s, then 30s. `attempt` is how many status polls have already failed in a row."""
    step = min(max(attempt, 0), 4)
    return min(_POLL_BACKOFF_MAX_S, _POLL_S * (2**step))


async def _poll(db: AsyncSession, row: PluginRun) -> None:
    connection = await _connection(db, row)
    secret = _secret(connection)
    client = PluginClient()
    started = datetime.now(UTC)
    failures_since: datetime | None = None
    attempt = 0
    while True:
        fresh = await db.get(PluginRun, row.id)
        if fresh is None or fresh.state in _TERMINAL:
            return
        try:
            status = await client.job_status(connection.base_url, secret, fresh.job_id or "")
        except PluginClientError:
            now = datetime.now(UTC)
            if failures_since is None:
                failures_since = now
            phase = "unreachable" if now - failures_since >= _UNREACHABLE_AFTER else (fresh.phase or "running")
            await _mark(db, fresh, "running", phase, fresh.progress or 0.14, _RETRY_MESSAGE)
            await db.commit()
            if (now - started).total_seconds() > _POLL_LIMIT_S:
                raise RunError("The run exceeded the time limit.", code="TIMEOUT")
            await asyncio.sleep(_backoff_s(attempt))
            attempt += 1
            continue
        failures_since = None
        attempt = 0
        state = str(status.get("state") or "running")
        phase = str(status.get("phase") or state)
        progress = status.get("progress")
        plugin_progress = float(progress) if isinstance(progress, (int, float)) else fresh.progress
        message = str(status.get("message") or phase)
        mapped = min(0.9, max(0.14, 0.14 + 0.76 * max(0.0, min(1.0, plugin_progress))))
        if state in {"succeeded", "failed", "cancelled"}:
            if state == "succeeded":
                await _ingest(db, fresh, connection, status)
            else:
                error = status.get("error") if isinstance(status.get("error"), dict) else {}
                await _mark(
                    db,
                    fresh,
                    state,
                    phase,
                    1.0 if state != "failed" else mapped,
                    str(error.get("message") or message),
                )
                if state == "failed":
                    fresh.error_json = error or {"code": "INTERNAL", "message": message}
                fresh.finished_at = datetime.now(UTC)
                await db.commit()
            return
        await _mark(db, fresh, "running", phase, mapped, message)
        await db.commit()
        if (datetime.now(UTC) - started).total_seconds() > _POLL_LIMIT_S:
            raise RunError("The run exceeded the time limit.", code="TIMEOUT")
        await asyncio.sleep(_POLL_S)


async def _ingest(db: AsyncSession, row: PluginRun, connection: UserPluginConnection, status: dict) -> None:
    outputs = status.get("outputs") if isinstance(status.get("outputs"), dict) else {}
    result = outputs.get("result") if isinstance(outputs.get("result"), dict) else {}
    report_ref = outputs.get("report") if isinstance(outputs.get("report"), dict) else {}
    root = Path(get_settings().plugin_jobs_root)
    run_dir = run_directory(root, row.id)
    await _mark(db, row, "running", "ingesting", 0.94, "Adding the result layers")
    await db.commit()
    report = _read_json(_contained(root, run_dir, str(report_ref.get("path") or "")))
    result_path = _contained(root, run_dir, str(result.get("path") or ""))
    names = result.get("layers") if isinstance(result.get("layers"), list) else []
    plugin = await db.get(Plugin, row.plugin_id)
    project = await db.get(Project, row.project_id)
    if plugin is None or project is None:
        raise RunError("The project or plug-in is no longer available.")
    try:
        manifest = parse_manifest(connection.manifest_json)
    except ManifestError as exc:
        raise RunError(str(exc), code="CONTRACT_VERSION") from exc
    raster_specs = listed_rasters(status, manifest)
    raster_files: list[tuple[dict, Path]] = []
    for spec in raster_specs:
        path = _contained(root, run_dir, spec["path"])
        if path is None or not path.is_file():
            raise RunError(f"The raster output {spec['key']} is missing.")
        raster_files.append((spec, path))
    if (result_path is None or not result_path.is_file()) and not raster_files:
        raise RunError("The plug-in finished without a result file.")
    layers = []
    if result_path is not None and result_path.is_file():
        layers = await ingest_outputs(
            db,
            project,
            plugin,
            row,
            manifest,
            result_path,
            [str(name) for name in names],
            report if isinstance(report, dict) else None,
        )
    layers.extend(
        await ingest_raster_outputs(
            db,
            project,
            plugin,
            row,
            raster_files,
            report=report if isinstance(report, dict) else None,
        )
    )
    bundles = []
    site_meta = None
    storage = get_artifact_storage()
    for item in outputs.get("bundles") or []:
        if not isinstance(item, dict):
            continue
        path = _contained(root, run_dir, str(item.get("path") or ""))
        if path is None or not path.is_file():
            continue
        data = path.read_bytes()
        key = f"plugin-runs/{row.id}/{item.get('key') or path.stem}.zip"
        await storage.put(key, data, "application/zip")
        bundles.append(key)
        if site_meta is None and bundle_is_site(item, data):
            try:
                site_meta = await publish_site(
                    storage,
                    run_id=row.id,
                    user_id=str(row.user_id),
                    zip_key=key,
                    item=item,
                    data=data,
                )
            except SiteBundleError as exc:
                log.warning("plug-in site bundle rejected run=%s reason=%s", row.id, exc)
    by_name = {
        str((layer.lineage or {}).get("outputLayer")): layer
        for layer in layers
        if isinstance((layer.lineage or {}).get("outputLayer"), str)
    }
    values_for: dict[str, list[float]] = {}
    geometry_for: dict[str, str] = {}
    for name, layer in by_name.items():
        geometry_for[name] = geometry_kind(await _geometry_type(db, layer.id))
        field = _graduated_field(report, name)
        if field:
            values_for[name] = await _numeric_values(db, layer.id, field)
    styles, notes = styles_from_report(
        report if isinstance(report, dict) else None,
        layer_names=set(by_name),
        values_for=values_for,
        geometry_for=geometry_for,
    )
    row.report_json = store_style_notes(report if isinstance(report, dict) else None, notes)
    row.output_layer_ids = [str(layer.id) for layer in layers]
    row.bundle_artifact_ids = bundles
    row.result_site_json = site_meta
    await _attach(
        db,
        project,
        layers,
        {str(by_name[name].id): style for name, style in styles.items() if name in by_name},
    )
    await _mark(db, row, "succeeded", "ingesting", 1.0, "Finished")
    row.finished_at = datetime.now(UTC)
    await db.commit()


async def _attach(
    db: AsyncSession,
    project: Project,
    layers: list[ProjectLayer],
    styles: dict[str, dict] | None = None,
) -> None:
    if not layers:
        return
    state = await get_or_create_workspace_state(db, project, lock=True)
    snap = state.snapshot if isinstance(state.snapshot, dict) else {}
    map_id = _first_map_id(snap)
    if not map_id:
        return
    attached = record_clipped_layers_on_map(
        snap,
        [
            {"id": str(layer.id), "title": layer.display_title, "status": layer.status}
            for layer in layers
        ],
        map_id,
    )
    state.snapshot = write_layer_styles(attached, map_id, styles or {})


async def _geometry_type(db: AsyncSession, layer_id) -> str | None:
    return await db.scalar(
        text(
            """
            SELECT GeometryType(geom)
            FROM project_layer_features
            WHERE project_layer_id = CAST(:id AS uuid)
              AND geom IS NOT NULL
            LIMIT 1
            """
        ),
        {"id": str(layer_id)},
    )


async def _numeric_values(db: AsyncSession, layer_id, field: str) -> list[float]:
    rows = await db.execute(
        text(
            """
            SELECT properties->>:field
            FROM project_layer_features
            WHERE project_layer_id = CAST(:id AS uuid)
            LIMIT 20000
            """
        ),
        {"id": str(layer_id), "field": field},
    )
    values: list[float] = []
    for (raw,) in rows:
        try:
            values.append(float(raw))
        except (TypeError, ValueError):
            continue
    return values


def _graduated_field(report: dict | None, layer_name: str) -> str:
    hints = report.get("style_hints") if isinstance(report, dict) else None
    if not isinstance(hints, list):
        return ""
    for hint in hints:
        if not isinstance(hint, dict) or str(hint.get("layer") or "") != layer_name:
            continue
        if str(hint.get("type") or "").lower() != "graduated":
            continue
        return str(hint.get("field") or "").strip()
    return ""


def _first_map_id(snap: dict) -> str | None:
    for tab in snap.get("tabs") or []:
        if not isinstance(tab, dict):
            continue
        for block in tab.get("mapBlocks") or []:
            if isinstance(block, dict) and block.get("id"):
                return str(block["id"])
    return None


def _contained(root: Path, run_dir: Path, rel: str) -> Path | None:
    if not rel or "\\" in rel or ":" in rel or rel.startswith("/"):
        return None
    path = (root / rel).resolve()
    if path != run_dir and run_dir not in path.parents:
        return None
    return path


def _read_json(path: Path | None) -> dict | None:
    if path is None or not path.is_file():
        return None
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return payload if isinstance(payload, dict) else None


async def _connection(db: AsyncSession, row: PluginRun) -> UserPluginConnection:
    connection = await db.scalar(
        select(UserPluginConnection).where(
            UserPluginConnection.user_id == row.user_id,
            UserPluginConnection.plugin_id == row.plugin_id,
        )
    )
    if connection is None or connection.status != "connected" or not connection.manifest_json:
        raise RunError("The plug-in is not connected.")
    return connection


def _secret(connection: UserPluginConnection) -> str:
    try:
        return decrypt_secret(connection.secret_encrypted, get_settings().plugin_secrets_key)
    except SecretsKeyError as exc:
        raise RunError(str(exc)) from exc


async def _mark(
    db: AsyncSession,
    row: PluginRun,
    state: str,
    phase: str,
    progress: float,
    message: str,
) -> None:
    now = datetime.now(UTC)
    if row.started_at is None and state == "running":
        row.started_at = now
    row.state = state
    row.phase = phase
    row.progress = progress
    row.message = message
    row.updated_at = now
    row.claimed_at = now
    history = list(row.phases_json) if isinstance(row.phases_json, list) else []
    previous = history[-1] if history else None
    if not isinstance(previous, dict) or previous.get("phase") != phase or previous.get("message") != message:
        history.append(
            {"phase": phase, "progress": progress, "message": message, "at": now.isoformat()}
        )
    row.phases_json = history


async def _claim(run_id: str) -> bool:
    async with SessionLocal() as db:
        found = (await db.execute(_CLAIM, {"id": run_id, "token": _WORKER})).first()
        await db.commit()
        return found is not None


async def _fail(run_id: str, code: str, message: str) -> None:
    async with SessionLocal() as db:
        row = await db.get(PluginRun, run_id)
        if row is None or row.state in _TERMINAL:
            return
        await _mark(db, row, "failed", row.phase or "failed", row.progress or 0, message)
        row.error_json = {"code": code, "message": message}
        row.finished_at = datetime.now(UTC)
        await db.commit()
