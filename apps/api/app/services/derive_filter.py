"""Attribute filter for a derived layer.

A derive stores the condition and copies the matching rows into that layer.
Those rows are also saved as an ingested source in the project's private
catalog folder.
"""

from __future__ import annotations

import hashlib
import json
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession

from app.lifecycle_errors import VIEWPORT_TILES
from app.models import Project, ProjectLayer

_OPS = {"eq", "neq", "gt", "gte", "lt", "lte", "contains"}
# International foot. Matches the sheet's square-footage column.
_SQFT_PER_SQM = 1 / (0.3048 ** 2)
# At or under this, the map gets the filtered features. Above it, filtered tiles.
FILTER_GEOJSON_MAX = 20_000


def is_filter_layer(layer: ProjectLayer) -> bool:
    return (layer.layer_key or "").startswith("filter:")


def filter_uses_tiles(count: int) -> bool:
    return int(count) > FILTER_GEOJSON_MAX


def derive_condition(raw: str | None) -> dict[str, Any] | None:
    """Condition stored on the layer, or None when this is not a derive filter."""
    text_raw = raw or ""
    if text_raw.startswith(f"{VIEWPORT_TILES}|") and "\n" in text_raw:
        payload = text_raw.partition("\n")[2]
        try:
            data = json.loads(payload)
        except json.JSONDecodeError:
            return None
        if isinstance(data, dict) and data.get("kind") == "derive":
            return data
        return None
    if text_raw.startswith("{"):
        try:
            data = json.loads(text_raw)
        except json.JSONDecodeError:
            return None
        if not isinstance(data, dict):
            return None
        cond = data.get("condition")
        if isinstance(cond, dict):
            return {"kind": "derive", **cond}
    return None


def encode_derive_tiles(family: str, condition: dict[str, Any]) -> str:
    fam = family if family in {"point", "line", "polygon"} else "polygon"
    payload = {
        "kind": "derive",
        "combine": "or" if condition.get("combine") == "or" else "and",
        "rules": _clean_rules(condition.get("rules")),
    }
    return f"{VIEWPORT_TILES}|{fam}\n{json.dumps(payload, separators=(',', ':'))}"


def _clean_rules(raw: Any) -> list[dict[str, str]]:
    if not isinstance(raw, list):
        return []
    out: list[dict[str, str]] = []
    for rule in raw:
        if not isinstance(rule, dict):
            continue
        field = str(rule.get("field") or "").strip()
        if not field or len(field) > 120:
            continue
        op = str(rule.get("op") or "eq")
        if op not in _OPS:
            op = "eq"
        out.append({"field": field, "op": op, "value": str(rule.get("value") or "")})
    return out


def _finite(value: Any) -> float | None:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    if number != number or number in (float("inf"), float("-inf")):
        return None
    return number


def _sanitize_node(node: Any, depth: int = 0) -> dict[str, Any] | None:
    """Arithmetic only. Anything else is dropped so it cannot become SQL."""
    if depth > 12 or not isinstance(node, dict):
        return None
    kind = node.get("k")
    if kind == "num":
        number = _finite(node.get("n"))
        if number is None:
            return None
        return {"k": "num", "n": number}
    if kind == "field":
        name = str(node.get("name") or "").strip()
        if not name or len(name) > 120 or name.startswith("__"):
            return None
        return {"k": "field", "name": name}
    if kind == "area" and node.get("unit") in {"ft2", "m2"}:
        return {"k": "area", "unit": node["unit"]}
    if kind == "un" and node.get("op") == "-":
        inner = _sanitize_node(node.get("v"), depth + 1)
        if inner is None:
            return None
        return {"k": "un", "op": "-", "v": inner}
    if kind == "bin" and node.get("op") in {"+", "-", "*", "/"}:
        left = _sanitize_node(node.get("l"), depth + 1)
        right = _sanitize_node(node.get("r"), depth + 1)
        if left is None or right is None:
            return None
        return {"k": "bin", "op": node["op"], "l": left, "r": right}
    return None


def sanitize_computed(raw: Any) -> dict[str, dict[str, Any]]:
    """Formula fields a derive can evaluate in SQL. Keys are the sheet column names."""
    if not isinstance(raw, dict):
        return {}
    out: dict[str, dict[str, Any]] = {}
    for key, spec in list(raw.items())[:32]:
        name = str(key or "").strip()
        if not name or len(name) > 120 or not isinstance(spec, dict):
            continue
        expr = _sanitize_node(spec.get("expr"))
        if expr is None:
            continue
        item: dict[str, Any] = {"expr": expr}
        decimals = spec.get("decimals")
        if isinstance(decimals, bool):
            decimals = None
        if isinstance(decimals, float) and decimals.is_integer():
            decimals = int(decimals)
        if isinstance(decimals, int) and 0 <= decimals <= 10:
            item["decimals"] = decimals
        out[name] = item
    return out


def _render_expr(
    node: dict[str, Any],
    alias: str,
    params: dict[str, Any],
    prefix: str,
    counter: list[int],
) -> str:
    props = f"{alias}.properties" if alias else "properties"
    kind = node["k"]
    if kind == "num":
        # Inlined. asyncpg rejects a numeric cast bound from a Python string.
        return f"({float(node['n'])})"
    if kind == "field":
        key = f"{prefix}f{counter[0]}"
        counter[0] += 1
        params[key] = node["name"]
        return (
            f"(CASE WHEN btrim({props} ->> :{key}) ~ "
            f"'^-?[0-9]+(\\.[0-9]+)?([eE][-+]?[0-9]+)?$' "
            f"THEN btrim({props} ->> :{key})::float8 ELSE NULL END)"
        )
    if kind == "area":
        geom = f"{alias}.geom" if alias else "geom"
        factor = _SQFT_PER_SQM if node.get("unit") == "ft2" else 1.0
        return (
            f"(CASE WHEN ST_GeometryType({geom}) IN "
            f"('ST_Polygon', 'ST_MultiPolygon') "
            f"THEN ROUND((ST_Area({geom}::geography) * ({factor}))::numeric, 2)::float8 "
            f"ELSE NULL END)"
        )
    if kind == "un":
        return f"(-({_render_expr(node['v'], alias, params, prefix, counter)}))"
    left = _render_expr(node["l"], alias, params, prefix, counter)
    right = _render_expr(node["r"], alias, params, prefix, counter)
    if node["op"] == "/":
        return f"(CASE WHEN ({right}) = 0 THEN NULL ELSE ({left}) / ({right}) END)"
    return f"(({left}) {node['op']} ({right}))"


def _computed_value_sql(
    spec: dict[str, Any],
    alias: str,
    params: dict[str, Any],
    prefix: str,
) -> str:
    expr = _render_expr(spec["expr"], alias, params, prefix, [0])
    decimals = spec.get("decimals")
    if isinstance(decimals, int):
        return f"round(({expr})::numeric, {decimals})::float8"
    return expr


def _computed_pred(
    col: str,
    index: int,
    op: str,
    value: str,
    params: dict[str, Any],
) -> str:
    """Compare one already-computed number. The bound value is a real float."""
    if op == "contains":
        params[f"dv{index}"] = value
        return (
            f"({col} IS NOT NULL AND position(:dv{index} in {col}::text) > 0)"
        )
    number = _finite(value)
    if number is None:
        return "TRUE" if op == "neq" else "FALSE"
    params[f"dv{index}"] = number
    if op == "eq":
        return f"({col} IS NOT NULL AND {col} = :dv{index})"
    if op == "neq":
        return f"(NOT ({col} IS NOT NULL AND {col} = :dv{index}))"
    sym = {"gt": ">", "gte": ">=", "lt": "<", "lte": "<="}[op]
    return f"({col} IS NOT NULL AND {col} {sym} :dv{index})"


def computed_overlay_sql(
    condition: dict[str, Any] | None,
    alias: str,
    params: dict[str, Any],
) -> str:
    """JSON merged onto copied properties so the formula column survives Create."""
    computed = sanitize_computed((condition or {}).get("computed"))
    if not computed:
        return ""
    args: list[str] = []
    for index, (name, spec) in enumerate(computed.items()):
        key = f"ovn{index}"
        params[key] = name
        expr = _computed_value_sql(spec, alias, params, f"ov{index}")
        # asyncpg cannot infer a bare text key inside jsonb_build_object.
        args.append(f"CAST(:{key} AS text)")
        args.append(f"to_jsonb({expr})")
    return " || jsonb_strip_nulls(jsonb_build_object(" + ", ".join(args) + "))"


def attribute_clause(
    condition: dict[str, Any] | None,
    alias: str = "f",
) -> tuple[str, dict[str, Any]]:
    """SQL boolean and bound params. Empty means no extra predicate."""
    rules = _clean_rules((condition or {}).get("rules"))
    if not rules:
        return "", {}
    computed = sanitize_computed((condition or {}).get("computed"))
    parts: list[str] = []
    params: dict[str, Any] = {}
    combine = " OR " if (condition or {}).get("combine") == "or" else " AND "
    for i, rule in enumerate(rules):
        props = f"{alias}.properties" if alias else "properties"
        spec = computed.get(rule["field"])
        if spec is not None:
            # One evaluation. Repeating the expression runs ST_Area again per row.
            expr = _computed_value_sql(spec, alias, params, f"c{i}")
            pred = _computed_pred("v", i, rule["op"], rule["value"], params)
            parts.append(f"(SELECT {pred} FROM (SELECT {expr} AS v) q)")
            continue
        params[f"dv{i}"] = rule["value"]
        col = f"COALESCE({props} ->> :df{i}, '')"
        num = (
            f"({col} ~ '^-?\\d+(\\.\\d+)?$' AND :dv{i} ~ '^-?\\d+(\\.\\d+)?$')"
        )
        eq = (
            f"(CASE WHEN {num} THEN ({col})::float = (:dv{i})::float "
            f"ELSE lower({col}) = lower(:dv{i}) END)"
        )
        op = rule["op"]
        if op == "eq":
            parts.append(eq)
        elif op == "neq":
            parts.append(f"(NOT ({eq}))")
        elif op == "contains":
            parts.append(f"(position(lower(:dv{i}) in lower({col})) > 0)")
        else:
            sym = {"gt": ">", "gte": ">=", "lt": "<", "lte": "<="}[op]
            parts.append(f"({num} AND ({col})::float {sym} (:dv{i})::float)")
        params[f"df{i}"] = rule["field"]
    return combine.join(parts), params


def _uses_area(node: Any) -> bool:
    if not isinstance(node, dict):
        return False
    if node.get("k") == "area":
        return True
    return (
        _uses_area(node.get("v"))
        or _uses_area(node.get("l"))
        or _uses_area(node.get("r"))
    )


def condition_needs_passes(condition: dict[str, Any] | None) -> bool:
    """Polygon area has to be measured per row. Do that in short passes."""
    computed = sanitize_computed((condition or {}).get("computed"))
    return any(_uses_area(spec.get("expr")) for spec in computed.values())


def _check_condition(condition: dict[str, Any]) -> None:
    """Reject a comparison that cannot match before scanning the layer."""
    rules = _clean_rules(condition.get("rules"))
    if not rules:
        raise HTTPException(status_code=400, detail="Add at least one condition")
    computed = sanitize_computed(condition.get("computed"))
    for rule in rules:
        if rule["field"] not in computed or rule["op"] == "contains":
            continue
        if _finite(rule["value"]) is None:
            raise HTTPException(
                status_code=400,
                detail=f"Enter a number for {rule['field']}",
            )


def _pass_plan(condition: dict[str, Any]) -> tuple[str, str, str, dict[str, Any]]:
    """Select extras, WHERE, property overlay, and params for one pass.

    Each formula is a column on the scored row, so the comparison and the
    copied value share that one result. Columns that are not in the filter
    are still written onto the copied row, in the sheet's column set.
    """
    rules = _clean_rules(condition.get("rules"))
    computed = sanitize_computed(condition.get("computed"))
    params: dict[str, Any] = {}
    col_for: dict[str, str] = {}
    extras: list[str] = []
    for name, spec in computed.items():
        col = f"c{len(extras)}"
        col_for[name] = col
        extras.append(
            f"{_computed_value_sql(spec, 'f', params, f'p{len(extras)}')} AS {col}"
        )
    parts: list[str] = []
    combine = " OR " if condition.get("combine") == "or" else " AND "
    for i, rule in enumerate(rules):
        col = col_for.get(rule["field"])
        if col is not None:
            parts.append(_computed_pred(col, i, rule["op"], rule["value"], params))
            continue
        params[f"dv{i}"] = rule["value"]
        props = "scored.properties"
        text_col = f"COALESCE({props} ->> :df{i}, '')"
        num = (
            f"({text_col} ~ '^-?\\d+(\\.\\d+)?$' AND :dv{i} ~ '^-?\\d+(\\.\\d+)?$')"
        )
        eq = (
            f"(CASE WHEN {num} THEN ({text_col})::float = (:dv{i})::float "
            f"ELSE lower({text_col}) = lower(:dv{i}) END)"
        )
        op = rule["op"]
        if op == "eq":
            parts.append(eq)
        elif op == "neq":
            parts.append(f"(NOT ({eq}))")
        elif op == "contains":
            parts.append(f"(position(lower(:dv{i}) in lower({text_col})) > 0)")
        else:
            sym = {"gt": ">", "gte": ">=", "lt": "<", "lte": "<="}[op]
            parts.append(f"({num} AND ({text_col})::float {sym} (:dv{i})::float)")
        params[f"df{i}"] = rule["field"]
    overlay = ""
    if col_for:
        args: list[str] = []
        for index, (name, col) in enumerate(col_for.items()):
            key = f"ovn{index}"
            params[key] = name
            # asyncpg cannot infer a bare text key inside jsonb_build_object.
            args.append(f"CAST(:{key} AS text)")
            args.append(f"to_jsonb({col})")
        overlay = " || jsonb_strip_nulls(jsonb_build_object(" + ", ".join(args) + "))"
    select_extra = (", " + ", ".join(extras)) if extras else ""
    where = combine.join(parts) if parts else "TRUE"
    return select_extra, where, overlay, params


def filter_salt(clause: str, params: dict[str, str]) -> str:
    if not clause:
        return ""
    raw = json.dumps({"sql": clause, "params": params}, sort_keys=True)
    return hashlib.sha1(raw.encode()).hexdigest()[:12]


def _source_layer_id(layer: ProjectLayer) -> UUID | None:
    key = layer.layer_key or ""
    if not key.startswith("filter:"):
        return None
    try:
        return UUID(key.split(":", 1)[1])
    except ValueError:
        return None


async def _feature_harvest(
    db: AsyncSession,
    layer: ProjectLayer,
) -> tuple[str, str, dict[str, Any]]:
    """Table, FROM/WHERE, and params for every geometry on this layer."""
    stored = int(layer.feature_count or 0)
    own = int(
        await db.scalar(
            text(
                """
                SELECT count(*)::int FROM project_layer_features
                WHERE project_layer_id = CAST(:id AS uuid)
                """
            ),
            {"id": str(layer.id)},
        )
        or 0
    )
    if own > 0 and (stored <= 0 or own >= stored):
        return (
            "project_layer_features",
            """
            FROM project_layer_features f
            WHERE f.project_layer_id = CAST(:src AS uuid)
              AND f.geom IS NOT NULL
            """,
            {"src": str(layer.id)},
        )
    if not layer.catalog_source_id:
        return (
            "project_layer_features",
            "FROM project_layer_features f WHERE FALSE",
            {},
        )
    return (
        "catalog_source_features",
        """
        FROM catalog_source_features f
        CROSS JOIN (
          SELECT ST_Envelope(study_area) AS g
          FROM projects WHERE id = CAST(:pid AS uuid)
        ) box
        WHERE f.source_id = CAST(:sid AS uuid)
          AND f.geom IS NOT NULL
          AND f.geom && box.g
        """,
        {"pid": str(layer.project_id), "sid": str(layer.catalog_source_id)},
    )


def _query_canceled(exc: DBAPIError) -> bool:
    orig = getattr(exc, "orig", None)
    if getattr(orig, "sqlstate", None) == "57014":
        return True
    return "statement timeout" in str(exc).lower()


async def _count_or_copy_in_passes(
    db: AsyncSession,
    layer: ProjectLayer,
    condition: dict[str, Any] | None,
    *,
    dest: UUID | None,
) -> int:
    """Copy or count in one pass. A timeout falls back to id ranges."""
    await db.execute(text("SET LOCAL statement_timeout = '0'"))
    await db.execute(text("SET LOCAL jit = off"))
    _table, from_where, harvest_params = await _feature_harvest(db, layer)
    select_extra, where, overlay, plan_params = _pass_plan(condition or {})
    bound = {**harvest_params, **plan_params, "lid": str(dest) if dest else None}
    scored = f"""
        WITH scored AS (
          SELECT f.properties, f.geom{select_extra}
          {from_where}
        )
    """
    if dest is None:
        statement = scored + f" SELECT count(*)::int FROM scored WHERE {where}"
    else:
        statement = scored + f"""
            , ins AS (
              INSERT INTO project_layer_features
                (id, project_layer_id, properties, geom)
              SELECT gen_random_uuid(), CAST(:lid AS uuid),
                     COALESCE(properties, '{{}}'::jsonb){overlay},
                     geom
              FROM scored
              WHERE {where}
              RETURNING 1
            )
            SELECT count(*)::int FROM ins
        """
    try:
        return int(await db.scalar(text(statement), bound) or 0)
    except DBAPIError as exc:
        if not _query_canceled(exc):
            raise
    return await _copy_by_id_range(
        db,
        from_where,
        select_extra,
        where,
        overlay,
        bound,
        dest=dest,
    )


async def _copy_by_id_range(
    db: AsyncSession,
    from_where: str,
    select_extra: str,
    where: str,
    overlay: str,
    bound: dict[str, Any],
    *,
    dest: UUID | None,
) -> int:
    """Same filter, a few thousand source rows at a time."""
    matched = 0
    cursor = "00000000-0000-0000-0000-000000000000"
    batch = 8000
    while True:
        page = f"""
            WITH page AS MATERIALIZED (
              SELECT f.id, f.properties, f.geom
              {from_where}
                AND f.id > CAST(:cursor AS uuid)
              ORDER BY f.id
              LIMIT :batch
            ),
            scored AS (
              SELECT id, properties, geom{select_extra}
              FROM page f
            )
        """
        if dest is None:
            statement = page + f"""
                SELECT
                  (SELECT count(*)::int FROM scored WHERE {where}) AS matched,
                  (SELECT CAST(id AS text) FROM page ORDER BY id DESC LIMIT 1) AS tail,
                  (SELECT count(*)::int FROM page) AS scanned
            """
        else:
            statement = page + f"""
                , ins AS (
                  INSERT INTO project_layer_features
                    (id, project_layer_id, properties, geom)
                  SELECT gen_random_uuid(), CAST(:lid AS uuid),
                         COALESCE(properties, '{{}}'::jsonb){overlay},
                         geom
                  FROM scored
                  WHERE {where}
                  RETURNING 1
                )
                SELECT
                  (SELECT count(*)::int FROM ins) AS matched,
                  (SELECT CAST(id AS text) FROM page ORDER BY id DESC LIMIT 1) AS tail,
                  (SELECT count(*)::int FROM page) AS scanned
            """
        try:
            async with db.begin_nested():
                await db.execute(text("SET LOCAL statement_timeout = '0'"))
                await db.execute(text("SET LOCAL jit = off"))
                row = (
                    await db.execute(
                        text(statement),
                        {**bound, "cursor": cursor, "batch": batch},
                    )
                ).mappings().first()
        except DBAPIError as exc:
            if not _query_canceled(exc) or batch <= 500:
                raise
            batch = max(500, batch // 2)
            continue
        if row is None or not row["scanned"]:
            return matched
        matched += int(row["matched"] or 0)
        cursor = str(row["tail"])
        if int(row["scanned"]) < batch:
            return matched
        if batch < 8000:
            batch = min(8000, batch * 2)



async def count_source_filter(
    db: AsyncSession,
    layer: ProjectLayer,
    condition: dict[str, Any] | None,
) -> dict[str, int]:
    """How many stored source rows match. The total is the layer's real count."""
    stored = int(layer.feature_count or 0)
    clause, params = attribute_clause(condition)
    if not clause:
        return {"total": stored, "matches": stored}
    if condition_needs_passes(condition):
        matches = await _count_or_copy_in_passes(db, layer, condition, dest=None)
        total = stored
        if total <= 0:
            total = int(
                await db.scalar(
                    text(
                        """
                        SELECT count(*)::int FROM project_layer_features
                        WHERE project_layer_id = CAST(:id AS uuid)
                        """
                    ),
                    {"id": str(layer.id)},
                )
                or 0
            )
        return {"total": total, "matches": matches}
    await db.execute(text("SET LOCAL statement_timeout = '90s'"))
    await db.execute(text("SET LOCAL jit = off"))
    own = int(
        await db.scalar(
            text(
                """
                SELECT count(*)::int FROM project_layer_features
                WHERE project_layer_id = CAST(:id AS uuid)
                """
            ),
            {"id": str(layer.id)},
        )
        or 0
    )
    # A full clip lives in project_layer_features. A tile layer keeps the
    # catalog count and has no copied rows, so the filter runs there.
    use_copy = own > 0 and (stored <= 0 or own >= stored)
    if use_copy:
        matches = int(
            await db.scalar(
                text(
                    f"""
                    SELECT count(*)::int FROM project_layer_features f
                    WHERE f.project_layer_id = CAST(:id AS uuid)
                      AND ({clause})
                    """
                ),
                {"id": str(layer.id), **params},
            )
            or 0
        )
        total = stored if stored > 0 else own
        return {"total": total, "matches": matches}
    if not layer.catalog_source_id:
        return {"total": stored, "matches": stored}
    matches = int(
        await db.scalar(
            text(
                f"""
                WITH box AS (
                  SELECT ST_Envelope(study_area) AS g
                  FROM projects WHERE id = CAST(:pid AS uuid)
                )
                SELECT count(*)::int
                FROM catalog_source_features f
                CROSS JOIN box
                WHERE f.source_id = CAST(:sid AS uuid)
                  AND f.geom IS NOT NULL
                  AND f.geom && box.g
                  AND ({clause})
                """
            ),
            {
                "pid": str(layer.project_id),
                "sid": str(layer.catalog_source_id),
                **params,
            },
        )
        or 0
    )
    return {"total": stored, "matches": matches}


async def _study_ready(db: AsyncSession, project_id: UUID) -> bool:
    ok = await db.scalar(
        text("SELECT study_area IS NOT NULL FROM projects WHERE id = CAST(:pid AS uuid)"),
        {"pid": str(project_id)},
    )
    return bool(ok)


def _marker_json(raw: str | None) -> dict[str, Any] | None:
    text_raw = raw or ""
    if not text_raw.startswith("{"):
        return None
    try:
        data = json.loads(text_raw)
    except json.JSONDecodeError:
        return None
    return data if isinstance(data, dict) else None


def filter_rows_stored(raw: str | None) -> bool:
    """True once the matching rows have been copied onto the derived layer."""
    data = _marker_json(raw)
    return bool(data and data.get("stored") is True)


def derive_copy_progress(raw: str | None) -> dict[str, Any] | None:
    """Batch cursor for a derive that is copying rows into a new sheet."""
    data = _marker_json(raw)
    if not data:
        return None
    progress = data.get("progress")
    return progress if isinstance(progress, dict) else None


def copied_rows_readable(raw: str | None) -> bool:
    """True when the attribute table should read this layer's own rows.

    That includes a copy still in progress, so opening the new sheet does not
    start a second filter of the source.
    """
    return filter_rows_stored(raw) or derive_copy_progress(raw) is not None


def _counted(raw: str | None) -> bool:
    text_raw = raw or ""
    if not text_raw.startswith("{"):
        return False
    try:
        data = json.loads(text_raw)
    except json.JSONDecodeError:
        return False
    return isinstance(data, dict) and data.get("counted") is True


def _store_condition(
    source_id: UUID,
    condition: dict[str, Any],
    *,
    stored: bool = False,
    progress: dict[str, Any] | None = None,
) -> str:
    rules = _clean_rules(condition.get("rules"))
    payload: dict[str, Any] = {
        "derived": True,
        "sourceLayerId": str(source_id),
        "condition": {
            "combine": "or" if condition.get("combine") == "or" else "and",
            "rules": rules,
            **(
                {"computed": sanitize_computed(condition.get("computed"))}
                if sanitize_computed(condition.get("computed"))
                else {}
            ),
        },
        "counted": True,
        "stored": stored,
    }
    if progress is not None:
        payload["progress"] = progress
    return json.dumps(payload, separators=(",", ":"))


async def _source_layer(
    db: AsyncSession, project: Project, layer: ProjectLayer
) -> ProjectLayer:
    source_id = _source_layer_id(layer)
    src = await db.get(ProjectLayer, source_id) if source_id else None
    if src is None or src.project_id != project.id:
        raise HTTPException(status_code=400, detail="Derived layer is missing its source")
    return src


async def filtered_from(
    db: AsyncSession, project: Project, layer: ProjectLayer
) -> tuple[str, dict[str, Any], bool]:
    """FROM/WHERE for the matching source rows.

    The third value is true when those rows live on the catalog (a tile
    source) rather than the source layer's copied features.
    """
    condition = derive_condition(layer.error_message) or {"combine": "and", "rules": []}
    clause, params = attribute_clause(condition)
    if not clause:
        raise HTTPException(status_code=400, detail="Add at least one condition")
    src = await _source_layer(db, project, layer)
    own = int(
        await db.scalar(
            text(
                """
                SELECT count(*)::int FROM project_layer_features
                WHERE project_layer_id = CAST(:id AS uuid)
                """
            ),
            {"id": str(src.id)},
        )
        or 0
    )
    stored = int(src.feature_count or 0)
    use_copy = own > 0 and (stored <= 0 or own >= stored)
    if use_copy:
        sql = f"""
            FROM project_layer_features f
            WHERE f.project_layer_id = CAST(:src AS uuid)
              AND f.geom IS NOT NULL
              AND ({clause})
        """
        return sql, {"src": str(src.id), **params}, False
    if not src.catalog_source_id:
        raise HTTPException(status_code=400, detail="Derived layer is missing its source")
    sql = f"""
        FROM catalog_source_features f
        CROSS JOIN (
          SELECT ST_Envelope(study_area) AS g
          FROM projects WHERE id = CAST(:pid AS uuid)
        ) box
        WHERE f.source_id = CAST(:sid AS uuid)
          AND f.geom IS NOT NULL
          AND f.geom && box.g
          AND ({clause})
    """
    return (
        sql,
        {"pid": str(project.id), "sid": str(src.catalog_source_id), **params},
        True,
    )


async def read_filtered_attributes(
    db: AsyncSession,
    project: Project,
    layer: ProjectLayer,
    *,
    limit: int,
) -> list[dict[str, Any]]:
    body, params, catalog = await filtered_from(db, project, layer)
    try:
        async with db.begin_nested():
            await db.execute(text("SET LOCAL statement_timeout = '25s'"))
            if catalog:
                await db.execute(text("SET LOCAL enable_seqscan = off"))
            overlay = computed_overlay_sql(derive_condition(layer.error_message), "f", params)
            result = await db.execute(
                text(
                    f"""
                    SELECT f.id::text AS feature_id,
                           COALESCE(f.properties, '{{}}'::jsonb){overlay} AS properties
                    {body}
                    LIMIT :lim
                    """
                ),
                {**params, "lim": int(limit)},
            )
            rows = [dict(row) for row in result.mappings()]
    except DBAPIError as exc:
        raise HTTPException(
            status_code=504,
            detail="The attribute table did not finish loading",
        ) from exc
    return rows


async def read_filtered_features(
    db: AsyncSession,
    project: Project,
    layer: ProjectLayer,
    *,
    simplify: float | None,
    limit: int,
) -> list[dict[str, Any]]:
    body, params, _catalog = await filtered_from(db, project, layer)
    if simplify and simplify > 0:
        geom_sql = (
            "COALESCE("
            "ST_AsGeoJSON(ST_SimplifyPreserveTopology(f.geom, :tol))::json, "
            "ST_AsGeoJSON(f.geom)::json"
            ")"
        )
    else:
        geom_sql = "ST_AsGeoJSON(f.geom)::json"
    try:
        async with db.begin_nested():
            await db.execute(text("SET LOCAL statement_timeout = '25s'"))
            overlay = computed_overlay_sql(derive_condition(layer.error_message), "f", params)
            result = await db.execute(
                text(
                    f"""
                    SELECT f.id::text AS id,
                           COALESCE(f.properties, '{{}}'::jsonb){overlay} AS properties,
                           {geom_sql} AS geometry
                    {body}
                    LIMIT :lim
                    """
                ),
                {**params, "tol": simplify or 0, "lim": int(limit)},
            )
            rows = list(result.mappings())
    except DBAPIError as exc:
        raise HTTPException(
            status_code=504,
            detail="The filtered layer did not finish loading",
        ) from exc
    features: list[dict[str, Any]] = []
    for row in rows:
        if not row["geometry"]:
            continue
        features.append(
            {
                "type": "Feature",
                "id": row["id"],
                "properties": row["properties"] or {},
                "geometry": row["geometry"],
            }
        )
    return features


async def _copy_matching_rows(
    db: AsyncSession,
    project: Project,
    layer: ProjectLayer,
) -> int:
    """Insert only the rows that pass the filter. Returns how many landed."""
    body, params, _catalog = await filtered_from(db, project, layer)
    overlay = computed_overlay_sql(derive_condition(layer.error_message), "f", params)
    insert = f"""
        INSERT INTO project_layer_features (id, project_layer_id, properties, geom)
        SELECT gen_random_uuid(), CAST(:lid AS uuid),
               COALESCE(f.properties, '{{}}'::jsonb){overlay}, f.geom
        {body}
    """
    await db.execute(
        text(
            """
            DELETE FROM project_layer_features
            WHERE project_layer_id = CAST(:lid AS uuid)
            """
        ),
        {"lid": str(layer.id)},
    )
    condition = derive_condition(layer.error_message) or {"combine": "and", "rules": []}
    src = await _source_layer(db, project, layer)
    if condition_needs_passes(condition):
        return await _count_or_copy_in_passes(db, src, condition, dest=layer.id)
    try:
        async with db.begin_nested():
            await db.execute(text("SET LOCAL statement_timeout = '180s'"))
            await db.execute(text("SET LOCAL jit = off"))
            await db.execute(text(insert), {"lid": str(layer.id), **params})
            copied = int(
                await db.scalar(
                    text(
                        """
                        SELECT count(*)::int FROM project_layer_features
                        WHERE project_layer_id = CAST(:lid AS uuid)
                        """
                    ),
                    {"lid": str(layer.id)},
                )
                or 0
            )
    except DBAPIError:
        return await _count_or_copy_in_passes(db, src, condition, dest=layer.id)
    return copied


_STEP_BATCH = 4_000
_STEP_PREVIEW = 200
_NIL_CURSOR = "00000000-0000-0000-0000-000000000000"


def _preview_rows(raw: Any) -> list[dict[str, Any]]:
    preview = raw
    if isinstance(preview, str):
        try:
            preview = json.loads(preview)
        except json.JSONDecodeError:
            return []
    if not isinstance(preview, list):
        return []
    rows: list[dict[str, Any]] = []
    for item in preview:
        if not isinstance(item, dict):
            continue
        props = item.get("properties") or {}
        if isinstance(props, str):
            try:
                props = json.loads(props)
            except json.JSONDecodeError:
                props = {}
        shaped = dict(props) if isinstance(props, dict) else {}
        shaped["__feature_id"] = item.get("id")
        geom = item.get("geometry")
        if isinstance(geom, str):
            try:
                geom = json.loads(geom)
            except json.JSONDecodeError:
                geom = None
        if isinstance(geom, dict) and geom.get("type"):
            shaped["__geometry"] = geom
        rows.append(shaped)
    return rows


async def stage_filter_copy(
    db: AsyncSession,
    project: Project,
    layer: ProjectLayer,
) -> ProjectLayer:
    """Save the condition and return. Rows are copied one page at a time."""
    condition = derive_condition(layer.error_message) or {"combine": "and", "rules": []}
    _check_condition(condition)
    src = await _source_layer(db, project, layer)
    if not await _study_ready(db, project.id):
        raise HTTPException(
            status_code=400, detail="Add a study area before deriving this layer"
        )
    layer.catalog_source_id = src.catalog_source_id
    layer.feature_count = 0
    layer.status = "staged"
    layer.error_message = _store_condition(
        src.id,
        condition,
        stored=False,
        progress={
            "cursor": _NIL_CURSOR,
            "scanned": 0,
            "copied": 0,
            "total": int(src.feature_count or 0),
            "done": False,
        },
    )
    await db.flush()
    return layer


async def _copy_one_page(
    db: AsyncSession,
    *,
    from_where: str,
    select_extra: str,
    where: str,
    overlay: str,
    bound: dict[str, Any],
    cursor: str,
    batch: int,
) -> Any:
    statement = f"""
        WITH page AS MATERIALIZED (
          SELECT f.id, f.properties, f.geom
          {from_where}
            AND f.id > CAST(:cursor AS uuid)
          ORDER BY f.id
          LIMIT :batch
        ),
        scored AS (
          SELECT id, properties, geom{select_extra}
          FROM page f
        ),
        ins AS (
          INSERT INTO project_layer_features
            (id, project_layer_id, properties, geom)
          SELECT gen_random_uuid(), CAST(:lid AS uuid),
                 COALESCE(properties, '{{}}'::jsonb){overlay},
                 geom
          FROM scored
          WHERE {where}
          RETURNING id::text AS id, properties, geom
        )
        SELECT
          (SELECT count(*)::int FROM ins) AS matched,
          (SELECT CAST(id AS text) FROM page ORDER BY id DESC LIMIT 1) AS tail,
          (SELECT count(*)::int FROM page) AS scanned,
          (
            SELECT coalesce(
              json_agg(
                json_build_object(
                  'id', p.id,
                  'properties', p.properties,
                  'geometry', ST_AsGeoJSON(p.geom)::json
                )
              ),
              '[]'::json
            )
            FROM (SELECT id, properties, geom FROM ins LIMIT :preview) p
          ) AS preview
    """
    async with db.begin_nested():
        await db.execute(text("SET LOCAL statement_timeout = '25s'"))
        await db.execute(text("SET LOCAL jit = off"))
        return (
            await db.execute(
                text(statement),
                {**bound, "cursor": cursor, "batch": batch, "preview": _STEP_PREVIEW},
            )
        ).mappings().first()


async def copy_derive_step(
    db: AsyncSession,
    project: Project,
    layer: ProjectLayer,
) -> dict[str, Any]:
    """Copy one page of source rows that match, and report how far along that is."""
    progress = derive_copy_progress(layer.error_message)
    if progress is None:
        raise HTTPException(status_code=400, detail="This layer is not copying")
    if progress.get("done") is True:
        return {
            "scanned": int(progress.get("scanned") or 0),
            "copied": int(progress.get("copied") or layer.feature_count or 0),
            "total": int(progress.get("total") or 0),
            "done": True,
            "rows": [],
        }
    condition = derive_condition(layer.error_message) or {"combine": "and", "rules": []}
    src = await _source_layer(db, project, layer)
    select_extra, where, overlay, plan_params = _pass_plan(condition)
    _table, from_where, harvest_params = await _feature_harvest(db, src)
    cursor = str(progress.get("cursor") or _NIL_CURSOR)
    bound = {**harvest_params, **plan_params, "lid": str(layer.id)}
    batch = _STEP_BATCH
    row = None
    while True:
        try:
            row = await _copy_one_page(
                db,
                from_where=from_where,
                select_extra=select_extra,
                where=where,
                overlay=overlay,
                bound=bound,
                cursor=cursor,
                batch=batch,
            )
            break
        except DBAPIError as exc:
            if not _query_canceled(exc) or batch <= 2500:
                raise
            batch = 2500
    if row is None:
        raise HTTPException(status_code=504, detail="The copy paused on this batch.")
    scanned_page = int(row["scanned"] or 0)
    matched = int(row["matched"] or 0)
    tail = str(row["tail"]) if row["tail"] else cursor
    new_scanned = int(progress.get("scanned") or 0) + scanned_page
    new_copied = int(progress.get("copied") or 0) + matched
    total = int(progress.get("total") or src.feature_count or 0)
    done = scanned_page < batch
    layer.feature_count = new_copied
    layer.error_message = _store_condition(
        src.id,
        condition,
        stored=done,
        progress={
            "cursor": tail,
            "scanned": new_scanned,
            "copied": new_copied,
            "total": total,
            "done": done,
        },
    )
    if done:
        layer.status = "clipped"
        if layer.clipped_at is None:
            layer.clipped_at = datetime.now(UTC)
        if new_copied and not filter_uses_tiles(new_copied):
            from app.services.derived_catalog import publish_derived_catalog

            await publish_derived_catalog(db, project, layer)
    await db.flush()
    return {
        "scanned": new_scanned,
        "copied": new_copied,
        "total": total,
        "done": done,
        "rows": _preview_rows(row["preview"]),
    }


async def fill_filter_layer_if_empty(
    db: AsyncSession,
    project: Project,
    layer: ProjectLayer,
) -> ProjectLayer:
    """A derive with a condition and no rows still needs its matching rows copied."""
    if not is_filter_layer(layer):
        return layer
    if derive_condition(layer.error_message) is None:
        return layer
    if filter_rows_stored(layer.error_message):
        return layer
    # A sheet-origin Create copies in batches. Do not start a second full copy
    # when the new sheet asks for attributes mid-way.
    progress = derive_copy_progress(layer.error_message)
    if progress is not None and progress.get("done") is not True:
        return layer
    have = int(
        await db.scalar(
            text(
                """
                SELECT count(*)::int FROM project_layer_features
                WHERE project_layer_id = CAST(:id AS uuid)
                """
            ),
            {"id": str(layer.id)},
        )
        or 0
    )
    if have > 0 and _counted(layer.error_message):
        return layer
    layer = await ensure_filter_layer(db, project, layer)
    await db.commit()
    await db.refresh(layer)
    return layer


async def ensure_filter_layer(
    db: AsyncSession,
    project: Project,
    layer: ProjectLayer,
) -> ProjectLayer:
    """Keep the condition, and store only the rows that match it."""
    raw = layer.error_message or ""
    condition = derive_condition(raw) or {"combine": "and", "rules": []}
    _check_condition(condition)
    src = await _source_layer(db, project, layer)
    if not await _study_ready(db, project.id):
        raise HTTPException(status_code=400, detail="Add a study area before deriving this layer")
    layer.catalog_source_id = src.catalog_source_id
    # The copy reads the condition off the layer. Rows land before this is final.
    layer.error_message = _store_condition(src.id, condition, stored=False)
    try:
        copied = await _copy_matching_rows(db, project, layer)
    except DBAPIError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=504,
            detail="The filter could not finish on this layer. Try again.",
        ) from exc
    layer.feature_count = copied
    layer.error_message = _store_condition(src.id, condition, stored=True)
    layer.status = "clipped"
    if layer.clipped_at is None:
        layer.clipped_at = datetime.now(UTC)
    if not filter_uses_tiles(int(layer.feature_count or 0)):
        from app.services.derived_catalog import publish_derived_catalog

        await publish_derived_catalog(db, project, layer)
    await db.flush()
    return layer
