"""Clean AI — persist a client-materialized FeatureCollection as a feature-backed derived layer."""

from __future__ import annotations

import json
from typing import Any
from uuid import UUID, uuid4

from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import ProjectLayer
from app.services.feature_ids import is_sheets_derived_layer

MAX_FEATURES = 8000


async def register_clean_ai_layer(
    db: AsyncSession,
    *,
    project_id: UUID,
    title: str,
    features: list[dict[str, Any]],
    lineage: dict[str, Any] | None = None,
    existing_layer_id: UUID | None = None,
) -> ProjectLayer:
    if not isinstance(features, list) or not features:
        raise HTTPException(status_code=400, detail="features required")
    if len(features) > MAX_FEATURES:
        raise HTTPException(
            status_code=400,
            detail=f"Too many features (max {MAX_FEATURES})",
        )

    lineage_payload = {
        "derived": True,
        "cleanAi": True,
        **(lineage if isinstance(lineage, dict) else {}),
    }

    if existing_layer_id is not None:
        layer = await db.get(ProjectLayer, existing_layer_id)
        if layer is None or layer.project_id != project_id:
            raise HTTPException(status_code=404, detail="Layer not found")
        catalog_key = (layer.catalog_layer_id or "").lower()
        layer_key = (layer.layer_key or "").lower()
        if not is_sheets_derived_layer(catalog_key, layer_key):
            raise HTTPException(
                status_code=400,
                detail="Not a Sheets layer",
            )
        await db.execute(
            text(
                "DELETE FROM project_layer_features WHERE project_layer_id = :lid"
            ),
            {"lid": str(layer.id)},
        )
        layer.display_title = (title or layer.display_title or "Sheet")[:300]
        layer.error_message = json.dumps(lineage_payload)
        await db.flush()
    else:
        existing = (
            await db.execute(
                text("SELECT COUNT(*) FROM project_layers WHERE project_id = :pid"),
                {"pid": str(project_id)},
            )
        ).scalar_one()
        if int(existing) >= 200:
            raise HTTPException(status_code=400, detail="Layer limit reached")

        clean_id = uuid4().hex[:12]
        layer = ProjectLayer(
            id=uuid4(),
            project_id=project_id,
            catalog_source_id=None,
            catalog_layer_id=f"clean-ai-{clean_id}",
            layer_key=f"clean-ai:{clean_id}",
            dimension="derived",
            display_title=(title or "Sheet")[:300],
            status="clipped",
            sort_order=int(existing) + 1,
            feature_count=0,
            error_message=json.dumps(lineage_payload),
        )
        db.add(layer)
        await db.flush()

    inserted = 0
    for feat in features:
        if not isinstance(feat, dict):
            continue
        geom = feat.get("geometry")
        props = feat.get("properties")
        if not isinstance(props, dict):
            props = {}
        clean_props = {
            k: v for k, v in props.items() if not str(k).startswith("__")
        }
        has_geom = (
            isinstance(geom, dict)
            and bool(geom.get("type"))
            and geom.get("coordinates") is not None
        )
        try:
            async with db.begin_nested():
                if has_geom:
                    await db.execute(
                        text(
                            """
                            INSERT INTO project_layer_features
                              (id, project_layer_id, properties, geom, created_at)
                            VALUES (
                              :id, :lid, CAST(:props AS jsonb),
                              ST_SetSRID(ST_GeomFromGeoJSON(:geom), 4326),
                              now()
                            )
                            """
                        ),
                        {
                            "id": str(uuid4()),
                            "lid": str(layer.id),
                            "props": json.dumps(clean_props),
                            "geom": json.dumps(geom),
                        },
                    )
                else:
                    await db.execute(
                        text(
                            """
                            INSERT INTO project_layer_features
                              (id, project_layer_id, properties, geom, created_at)
                            VALUES (
                              :id, :lid, CAST(:props AS jsonb),
                              NULL,
                              now()
                            )
                            """
                        ),
                        {
                            "id": str(uuid4()),
                            "lid": str(layer.id),
                            "props": json.dumps(clean_props),
                        },
                    )
            inserted += 1
        except Exception:
            continue

    if inserted == 0:
        await db.rollback()
        raise HTTPException(
            status_code=400,
            detail="No features to save",
        )

    layer.feature_count = inserted
    await db.commit()
    await db.refresh(layer)
    return layer


# --- Column AI (suggest / fuse) -------------------------------------------------

MAX_AI_CELLS = 120


def heuristic_normalize_string(value: str) -> str:
    """Lightweight cleanup when OpenAI is unavailable."""
    cleaned = " ".join(str(value or "").split()).strip()
    if not cleaned:
        return ""
    # Title-case all-caps / all-lower tokens that look like names (keep IDs).
    if cleaned.isupper() and any(c.isalpha() for c in cleaned) and len(cleaned) > 3:
        return cleaned.title()
    if cleaned.islower() and any(c.isalpha() for c in cleaned) and " " in cleaned:
        return cleaned.title()
    return cleaned


def heuristic_fuse_strings(a: str, b: str) -> str:
    left = " ".join(str(a or "").split()).strip()
    right = " ".join(str(b or "").split()).strip()
    if not left:
        return right
    if not right:
        return left
    if left.lower() == right.lower():
        # Prefer the better-cased variant.
        if left.istitle() or left[0].isupper():
            return left
        if right.istitle() or right[0].isupper():
            return right
        return left
    # Prefer longer when one is a clear substring; else combine.
    if left.lower() in right.lower():
        return right
    if right.lower() in left.lower():
        return left
    return f"{left} / {right}"


async def _clean_ai_structured_call(
    *,
    system: str,
    prompt: str,
    schema_name: str,
    schema: dict[str, Any],
    timeout_seconds: float = 90.0,
) -> tuple[dict[str, Any], str]:
    from app.services.llm import LlmHttpError, LlmNotConfigured, chat_completions
    from app.services.usage.ledger import ProviderDisabled

    try:
        result = await chat_completions(
            messages=[
                {"role": "system", "content": system},
                {"role": "user", "content": prompt},
            ],
            temperature=0,
            response_format={
                "type": "json_schema",
                "json_schema": {
                    "name": schema_name,
                    "strict": True,
                    "schema": schema,
                },
            },
            timeout=timeout_seconds,
        )
    except LlmNotConfigured as exc:
        raise RuntimeError("OpenAI is not configured") from exc
    except ProviderDisabled:
        raise
    except LlmHttpError as exc:
        raise RuntimeError(f"OpenAI error ({exc.status_code}): {exc.detail}") from exc
    try:
        parsed = json.loads(result.content)
    except json.JSONDecodeError as exc:
        raise RuntimeError("AI provider returned invalid structured output") from exc
    if not isinstance(parsed, dict):
        raise RuntimeError("AI provider returned invalid structured output")
    return parsed, result.model


async def suggest_column_values(
    *,
    field_name: str,
    field_alias: str | None,
    cells: list[dict[str, Any]],
) -> dict[str, Any]:
    """Batch-normalize string cells for one output field.

    cells: [{ rowId, value }]  (max MAX_AI_CELLS)
    """
    if not cells:
        return {"suggestions": [], "model": None, "fallback": True}
    trimmed = cells[:MAX_AI_CELLS]
    prepared: list[dict[str, str]] = []
    for c in trimmed:
        if not isinstance(c, dict):
            continue
        row_id = str(c.get("rowId") or "").strip()
        if not row_id:
            continue
        prepared.append(
            {
                "rowId": row_id,
                "value": str(c.get("value") if c.get("value") is not None else ""),
            }
        )
    if not prepared:
        return {"suggestions": [], "model": None, "fallback": True}

    from app.config import get_settings

    settings = get_settings()
    if not (settings.openai_api_key or "").strip():
        return {
            "suggestions": [
                {
                    "rowId": c["rowId"],
                    "value": heuristic_normalize_string(c["value"]),
                }
                for c in prepared
            ],
            "model": None,
            "fallback": True,
        }

    label = (field_alias or field_name or "field").strip()
    schema = {
        "type": "object",
        "additionalProperties": False,
        "properties": {
            "suggestions": {
                "type": "array",
                "items": {
                    "type": "object",
                    "additionalProperties": False,
                    "properties": {
                        "rowId": {"type": "string"},
                        "value": {"type": "string"},
                    },
                    "required": ["rowId", "value"],
                },
            }
        },
        "required": ["suggestions"],
    }
    prompt = (
        f"Normalize string values for the column '{label}' (storage key: '{field_name}').\n"
        "Fix casing, spacing, and obvious typos. Do not invent new facts. "
        "Keep codes/IDs unchanged when they look like identifiers. "
        "Return one suggestion per input rowId; use empty string only if input is empty.\n"
        f"Cells: {json.dumps(prepared, default=str)[:12000]}\n"
    )
    try:
        parsed, model = await _clean_ai_structured_call(
            system=(
                "You clean tabular string columns for GIS datasets. "
                "Return only schema-valid JSON. Preserve rowId exactly."
            ),
            prompt=prompt,
            schema_name="clean_ai_suggest_column",
            schema=schema,
        )
    except Exception:
        return {
            "suggestions": [
                {
                    "rowId": c["rowId"],
                    "value": heuristic_normalize_string(c["value"]),
                }
                for c in prepared
            ],
            "model": None,
            "fallback": True,
        }

    by_id = {c["rowId"]: c["value"] for c in prepared}
    out: list[dict[str, str]] = []
    for item in parsed.get("suggestions") or []:
        if not isinstance(item, dict):
            continue
        rid = str(item.get("rowId") or "")
        if rid not in by_id:
            continue
        val = str(item.get("value") if item.get("value") is not None else "")
        out.append({"rowId": rid, "value": val})
    # Ensure every input row has an entry.
    seen = {x["rowId"] for x in out}
    for c in prepared:
        if c["rowId"] not in seen:
            out.append(
                {
                    "rowId": c["rowId"],
                    "value": heuristic_normalize_string(c["value"]),
                }
            )
    return {"suggestions": out, "model": model, "fallback": False}


async def fuse_cell_pairs(
    *,
    field_name: str,
    field_alias: str | None,
    pairs: list[dict[str, Any]],
) -> dict[str, Any]:
    """Fuse paired A/B strings into one clean label (match rows)."""
    if not pairs:
        return {"suggestions": [], "model": None, "fallback": True}
    prepared: list[dict[str, str]] = []
    for p in pairs[:MAX_AI_CELLS]:
        if not isinstance(p, dict):
            continue
        row_id = str(p.get("rowId") or "").strip()
        if not row_id:
            continue
        prepared.append(
            {
                "rowId": row_id,
                "a": str(p.get("a") if p.get("a") is not None else ""),
                "b": str(p.get("b") if p.get("b") is not None else ""),
            }
        )
    if not prepared:
        return {"suggestions": [], "model": None, "fallback": True}

    from app.config import get_settings

    settings = get_settings()
    if not (settings.openai_api_key or "").strip():
        return {
            "suggestions": [
                {
                    "rowId": p["rowId"],
                    "value": heuristic_fuse_strings(p["a"], p["b"]),
                }
                for p in prepared
            ],
            "model": None,
            "fallback": True,
        }

    label = (field_alias or field_name or "name").strip()
    schema = {
        "type": "object",
        "additionalProperties": False,
        "properties": {
            "suggestions": {
                "type": "array",
                "items": {
                    "type": "object",
                    "additionalProperties": False,
                    "properties": {
                        "rowId": {"type": "string"},
                        "value": {"type": "string"},
                    },
                    "required": ["rowId", "value"],
                },
            }
        },
        "required": ["suggestions"],
    }
    prompt = (
        f"Fuse paired facility/place name strings for column '{label}'.\n"
        "Each pair has side A and side B from a spatial match. Produce one clean "
        "canonical label. Prefer the more complete / correctly spelled name; "
        "do not invent agencies or places that aren't in either string. "
        "If one side is empty, use the other. Preserve rowId.\n"
        f"Pairs: {json.dumps(prepared, default=str)[:12000]}\n"
    )
    try:
        parsed, model = await _clean_ai_structured_call(
            system=(
                "You fuse matched GIS attribute strings into one clean label. "
                "Return only schema-valid JSON. Preserve rowId exactly."
            ),
            prompt=prompt,
            schema_name="clean_ai_fuse_cells",
            schema=schema,
        )
    except Exception:
        return {
            "suggestions": [
                {
                    "rowId": p["rowId"],
                    "value": heuristic_fuse_strings(p["a"], p["b"]),
                }
                for p in prepared
            ],
            "model": None,
            "fallback": True,
        }

    known = {p["rowId"] for p in prepared}
    out: list[dict[str, str]] = []
    for item in parsed.get("suggestions") or []:
        if not isinstance(item, dict):
            continue
        rid = str(item.get("rowId") or "")
        if rid not in known:
            continue
        out.append(
            {
                "rowId": rid,
                "value": str(item.get("value") if item.get("value") is not None else ""),
            }
        )
    seen = {x["rowId"] for x in out}
    by_pair = {p["rowId"]: p for p in prepared}
    for rid in known:
        if rid not in seen:
            p = by_pair[rid]
            out.append(
                {
                    "rowId": rid,
                    "value": heuristic_fuse_strings(p["a"], p["b"]),
                }
            )
    return {"suggestions": out, "model": model, "fallback": False}
