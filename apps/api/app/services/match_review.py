"""Match Within Distance — Needs Review queue + Switch/Ignore resolve."""

from __future__ import annotations

import json
from typing import Any
from uuid import UUID, uuid4

from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import ProjectLayer
from app.services.spatial_ops import _layer


def _parse_lineage(layer: ProjectLayer) -> dict[str, Any] | None:
    raw = layer.error_message or ""
    if not raw.strip().startswith("{"):
        return None
    try:
        data = json.loads(raw)
    except json.JSONDecodeError:
        return None
    lineage = data.get("match_lineage")
    return lineage if isinstance(lineage, dict) else None


def _props_label(props: dict[str, Any] | None) -> str:
    """Best-effort label from properties — name-like keys first, then any string."""
    if not props:
        return "Feature"
    # Score keys similarly to web field-priority (no dataset-specific hardcodes).
    def score(key: str) -> int:
        k = key.lower().replace(" ", "_")
        if k.startswith(("match_", "a_", "b_", "source_", "__")):
            return 900
        if k in ("name", "title", "label"):
            return 10
        if "name" in k:
            return 20
        if any(t in k for t in ("facility", "plant", "project", "site", "org")):
            return 30
        if k in ("id", "objectid", "fid", "gid"):
            return 800
        return 200

    ranked = sorted(props.keys(), key=score)
    for key in ranked:
        val = props.get(key)
        if val is None:
            continue
        s = str(val).strip()
        if s and score(key) < 700:
            return s[:120]
    for key, val in props.items():
        if val is not None and str(val).strip():
            return str(val).strip()[:120]
    return "Feature"


async def match_review_queue(
    db: AsyncSession,
    *,
    project_id: UUID,
    matched_layer_id: UUID,
    include_all: bool = False,
    focus_feature_id: UUID | None = None,
) -> dict[str, Any]:
    matched = await _layer(db, project_id, matched_layer_id)
    lineage = _parse_lineage(matched)
    if not lineage:
        raise HTTPException(
            status_code=400,
            detail="Matched layer has no match lineage (re-run Match Within Distance)",
        )

    source_a_id = UUID(str(lineage["source_a_layer_id"]))
    source_b_id = UUID(str(lineage["source_b_layer_id"]))
    dist_m = float(lineage.get("distance_m") or 1609.344)
    await _layer(db, project_id, source_a_id)
    await _layer(db, project_id, source_b_id)

    if focus_feature_id is not None:
        amb_filter = "m.id = CAST(:focus_id AS uuid)"
    elif include_all:
        amb_filter = "TRUE"
    else:
        amb_filter = (
            "COALESCE((m.properties->>'match_needs_review')::boolean, false) = true"
        )

    # Matched rows (+ optional focus) with all B candidates within threshold of that A.
    rows = (
        await db.execute(
            text(
                f"""
                WITH ambiguous AS (
                  SELECT
                    m.id AS matched_id,
                    m.properties AS matched_props,
                    ST_X(ST_Centroid(m.geom)) AS mx,
                    ST_Y(ST_Centroid(m.geom)) AS my,
                    (m.properties->>'a_feature_id')::uuid AS a_id,
                    (m.properties->>'b_feature_id')::uuid AS b_id
                  FROM project_layer_features m
                  WHERE m.project_layer_id = CAST(:matched_id AS uuid)
                    AND {amb_filter}
                )
                SELECT
                  amb.matched_id::text AS matched_feature_id,
                  amb.matched_props,
                  amb.mx,
                  amb.my,
                  amb.a_id::text AS a_feature_id,
                  amb.b_id::text AS primary_b_feature_id,
                  ST_X(ST_Centroid(a.geom)) AS ax,
                  ST_Y(ST_Centroid(a.geom)) AS ay,
                  a.properties AS a_props,
                  b.id::text AS cand_b_id,
                  ST_X(ST_Centroid(b.geom)) AS bx,
                  ST_Y(ST_Centroid(b.geom)) AS by,
                  b.properties AS b_props,
                  ST_Distance(a.geom::geography, b.geom::geography) AS dist_m,
                  (b.id = amb.b_id) AS is_primary
                FROM ambiguous amb
                INNER JOIN project_layer_features a ON a.id = amb.a_id
                INNER JOIN project_layer_features b
                  ON b.project_layer_id = CAST(:b_layer AS uuid)
                 AND ST_DWithin(
                   a.geom::geography,
                   b.geom::geography,
                   CAST(:dist_m AS double precision)
                 )
                ORDER BY amb.matched_id, is_primary DESC, dist_m, b.id
                """
            ),
            {
                "matched_id": str(matched_layer_id),
                "b_layer": str(source_b_id),
                "dist_m": dist_m,
                **(
                    {"focus_id": str(focus_feature_id)}
                    if focus_feature_id is not None
                    else {}
                ),
            },
        )
    ).mappings().all()

    by_matched: dict[str, dict[str, Any]] = {}
    for r in rows:
        mid = str(r["matched_feature_id"])
        item = by_matched.get(mid)
        if item is None:
            item = {
                "matchedFeatureId": mid,
                "aFeatureId": str(r["a_feature_id"]),
                "primaryBFeatureId": str(r["primary_b_feature_id"]),
                "distanceThresholdM": dist_m,
                "a": {
                    "id": str(r["a_feature_id"]),
                    "lng": float(r["ax"]),
                    "lat": float(r["ay"]),
                    "label": _props_label(r["a_props"]),
                    "properties": r["a_props"] or {},
                },
                "candidates": [],
            }
            by_matched[mid] = item
        item["candidates"].append(
            {
                "id": str(r["cand_b_id"]),
                "lng": float(r["bx"]),
                "lat": float(r["by"]),
                "label": _props_label(r["b_props"]),
                "distanceM": float(r["dist_m"]),
                "isPrimary": bool(r["is_primary"]),
                "properties": r["b_props"] or {},
            }
        )

    items = list(by_matched.values())
    return {
        "distanceM": dist_m,
        "sourceALayerId": str(source_a_id),
        "sourceBLayerId": str(source_b_id),
        "matchedLayerId": str(matched_layer_id),
        "onlyALayerId": str(lineage.get("only_a_layer_id") or ""),
        "onlyBLayerId": str(lineage.get("only_b_layer_id") or ""),
        "count": len(items),
        "items": items,
    }


async def match_review_resolve(
    db: AsyncSession,
    *,
    project_id: UUID,
    body: dict[str, Any],
) -> dict[str, Any]:
    try:
        return await _match_review_resolve_inner(
            db, project_id=project_id, body=body
        )
    except HTTPException:
        raise
    except Exception as exc:  # noqa: BLE001 — surface DB errors to the client
        await db.rollback()
        raise HTTPException(
            status_code=400,
            detail=f"Resolve failed: {exc}",
        ) from exc


async def _match_review_resolve_inner(
    db: AsyncSession,
    *,
    project_id: UUID,
    body: dict[str, Any],
) -> dict[str, Any]:
    action = str(body.get("action") or "").lower().strip()
    if action not in ("switch", "ignore"):
        raise HTTPException(status_code=400, detail="action must be switch or ignore")

    matched_layer_id = UUID(str(body.get("matchedLayerId")))
    matched_feature_id = UUID(str(body.get("matchedFeatureId")))
    matched = await _layer(db, project_id, matched_layer_id)
    lineage = _parse_lineage(matched)
    if not lineage:
        raise HTTPException(status_code=400, detail="Matched layer has no match lineage")

    only_a_id = UUID(str(lineage["only_a_layer_id"]))
    only_b_id = UUID(str(lineage["only_b_layer_id"]))
    source_a_id = UUID(str(lineage["source_a_layer_id"]))
    source_b_id = UUID(str(lineage["source_b_layer_id"]))
    dist_m = float(lineage.get("distance_m") or 1609.344)
    priority = str(lineage.get("geometry_priority") or "a")
    await _layer(db, project_id, only_a_id)
    await _layer(db, project_id, only_b_id)

    row = (
        await db.execute(
            text(
                """
                SELECT id::text, properties,
                       ST_AsGeoJSON(geom)::json AS geojson
                FROM project_layer_features
                WHERE id = CAST(:fid AS uuid)
                  AND project_layer_id = CAST(:lid AS uuid)
                """
            ),
            {"fid": str(matched_feature_id), "lid": str(matched_layer_id)},
        )
    ).mappings().first()
    if not row:
        raise HTTPException(status_code=404, detail="Matched feature not found")

    props = dict(row["properties"] or {})
    a_feature_id = str(props.get("a_feature_id") or "")
    old_b_feature_id = str(props.get("b_feature_id") or "")
    if not a_feature_id or not old_b_feature_id:
        raise HTTPException(status_code=400, detail="Matched feature missing a/b ids")

    if action == "ignore":
        # Accept the current (closest) primary match and clear review.
        # Other B candidates within range stay unmatched (Only B / other pairs).
        props["match_needs_review"] = False
        props["match_candidates_n"] = 1
        await db.execute(
            text(
                """
                UPDATE project_layer_features
                SET properties = CAST(:props AS jsonb)
                WHERE id = CAST(:fid AS uuid)
                """
            ),
            {
                "props": json.dumps(props),
                "fid": str(matched_feature_id),
            },
        )
    else:
        chosen_b = body.get("chosenBFeatureId")
        if not chosen_b:
            raise HTTPException(status_code=400, detail="chosenBFeatureId required for switch")
        chosen_b_id = UUID(str(chosen_b))
        if str(chosen_b_id) == old_b_feature_id:
            return await _review_counts(db, matched_layer_id, only_a_id, only_b_id, dist_m)

        # If chosen B is already matched to another A, ignore that other match first.
        other = (
            await db.execute(
                text(
                    """
                    SELECT id::text AS mid,
                           properties->>'a_feature_id' AS a_id,
                           properties->>'b_feature_id' AS b_id
                    FROM project_layer_features
                    WHERE project_layer_id = CAST(:lid AS uuid)
                      AND properties->>'b_feature_id' = :bid
                      AND id <> CAST(:fid AS uuid)
                    """
                ),
                {
                    "lid": str(matched_layer_id),
                    "bid": str(chosen_b_id),
                    "fid": str(matched_feature_id),
                },
            )
        ).mappings().first()
        if other:
            await db.execute(
                text(
                    "DELETE FROM project_layer_features WHERE id = CAST(:mid AS uuid)"
                ),
                {"mid": other["mid"]},
            )
            if other["a_id"]:
                await _copy_source_feature_to_layer(
                    db,
                    source_feature_id=UUID(str(other["a_id"])),
                    dest_layer_id=only_a_id,
                )

        # Remove chosen B from Only B if present.
        await db.execute(
            text(
                """
                DELETE FROM project_layer_features
                WHERE project_layer_id = CAST(:lid AS uuid)
                  AND (
                    id = CAST(:bid AS uuid)
                    OR properties->>'__source_feature_id' = :bid
                  )
                """
            ),
            {"lid": str(only_b_id), "bid": str(chosen_b_id)},
        )

        # Rebuild matched props from source A + chosen B.
        a_row = (
            await db.execute(
                text(
                    """
                    SELECT properties, geom
                    FROM project_layer_features
                    WHERE id = CAST(:aid AS uuid)
                    """
                ),
                {"aid": a_feature_id},
            )
        ).mappings().first()
        b_row = (
            await db.execute(
                text(
                    """
                    SELECT properties, geom,
                           ST_Distance(
                             (SELECT geom FROM project_layer_features WHERE id = CAST(:aid AS uuid))::geography,
                             geom::geography
                           ) AS dist_m
                    FROM project_layer_features
                    WHERE id = CAST(:bid AS uuid)
                    """
                ),
                {"aid": a_feature_id, "bid": str(chosen_b_id)},
            )
        ).mappings().first()
        if not a_row or not b_row:
            raise HTTPException(status_code=404, detail="Source A/B feature not found")

        # Count remaining candidates for needs_review flag.
        cand_n = int(
            (
                await db.execute(
                    text(
                        """
                        SELECT COUNT(*)::int
                        FROM project_layer_features b
                        WHERE b.project_layer_id = CAST(:blid AS uuid)
                          AND ST_DWithin(
                            (SELECT geom FROM project_layer_features WHERE id = CAST(:aid AS uuid))::geography,
                            b.geom::geography,
                            CAST(:dist_m AS double precision)
                          )
                        """
                    ),
                    {
                        "blid": str(source_b_id),
                        "aid": a_feature_id,
                        "dist_m": dist_m,
                    },
                )
            ).scalar()
            or 1
        )

        a_props = dict(a_row["properties"] or {})
        b_props = dict(b_row["properties"] or {})
        new_props = {
            **a_props,
            **{f"b_{k}": v for k, v in b_props.items()},
            "match_distance_m": float(b_row["dist_m"] or 0),
            "match_distance_mi": float(b_row["dist_m"] or 0) / 1609.344,
            "match_priority": priority,
            "match_candidates_n": cand_n,
            "match_needs_review": cand_n > 1,
            "a_feature_id": a_feature_id,
            "b_feature_id": str(chosen_b_id),
            "a_layer_title": props.get("a_layer_title"),
            "b_layer_title": props.get("b_layer_title"),
            "source_a_layer_id": str(source_a_id),
            "source_b_layer_id": str(source_b_id),
            "match_distance_threshold_m": dist_m,
        }

        if priority == "b":
            geom_sql = "b.geom"
        elif priority == "midpoint":
            geom_sql = (
                "ST_LineInterpolatePoint("
                "ST_MakeLine(ST_Centroid(a.geom), ST_Centroid(b.geom)), 0.5)"
            )
        else:
            geom_sql = "a.geom"

        await db.execute(
            text(
                f"""
                UPDATE project_layer_features m
                SET properties = CAST(:props AS jsonb),
                    geom = (
                      SELECT {geom_sql}
                      FROM project_layer_features a,
                           project_layer_features b
                      WHERE a.id = CAST(:aid AS uuid)
                        AND b.id = CAST(:bid AS uuid)
                    )
                WHERE m.id = CAST(:fid AS uuid)
                """
            ),
            {
                "props": json.dumps(new_props),
                "aid": a_feature_id,
                "bid": str(chosen_b_id),
                "fid": str(matched_feature_id),
            },
        )

        # Old B becomes Only B (if not still matched elsewhere).
        still = (
            await db.execute(
                text(
                    """
                    SELECT 1
                    FROM project_layer_features
                    WHERE project_layer_id = CAST(:lid AS uuid)
                      AND properties->>'b_feature_id' = :bid
                    LIMIT 1
                    """
                ),
                {"lid": str(matched_layer_id), "bid": old_b_feature_id},
            )
        ).first()
        if not still:
            await _copy_source_feature_to_layer(
                db,
                source_feature_id=UUID(old_b_feature_id),
                dest_layer_id=only_b_id,
            )

    await _refresh_feature_counts(db, [matched_layer_id, only_a_id, only_b_id])
    await db.commit()
    return await _review_counts(db, matched_layer_id, only_a_id, only_b_id, dist_m)


async def _copy_source_feature_to_layer(
    db: AsyncSession,
    *,
    source_feature_id: UUID,
    dest_layer_id: UUID,
) -> None:
    """Copy a source feature into a derived layer if not already present."""
    exists = (
        await db.execute(
            text(
                """
                SELECT 1 FROM project_layer_features
                WHERE project_layer_id = CAST(:lid AS uuid)
                  AND (
                    id = CAST(:sid AS uuid)
                    OR properties->>'__source_feature_id' = :sid
                  )
                LIMIT 1
                """
            ),
            {"lid": str(dest_layer_id), "sid": str(source_feature_id)},
        )
    ).first()
    if exists:
        return
    new_id = uuid4()
    await db.execute(
        text(
            """
            INSERT INTO project_layer_features (id, project_layer_id, properties, geom)
            SELECT
              CAST(:nid AS uuid),
              CAST(:lid AS uuid),
              COALESCE(properties, '{}'::jsonb)
                || jsonb_build_object('__source_feature_id', :sid),
              geom
            FROM project_layer_features
            WHERE id = CAST(:sid AS uuid)
            """
        ),
        {
            "nid": str(new_id),
            "lid": str(dest_layer_id),
            "sid": str(source_feature_id),
        },
    )


async def _refresh_feature_counts(db: AsyncSession, layer_ids: list[UUID]) -> None:
    for lid in layer_ids:
        n = int(
            (
                await db.execute(
                    text(
                        """
                        SELECT COUNT(*)::int FROM project_layer_features
                        WHERE project_layer_id = CAST(:lid AS uuid)
                        """
                    ),
                    {"lid": str(lid)},
                )
            ).scalar()
            or 0
        )
        await db.execute(
            text(
                """
                UPDATE project_layers
                SET feature_count = :n
                WHERE id = CAST(:lid AS uuid)
                """
            ),
            {"n": n, "lid": str(lid)},
        )


async def _review_counts(
    db: AsyncSession,
    matched_id: UUID,
    only_a_id: UUID,
    only_b_id: UUID,
    dist_m: float,
) -> dict[str, Any]:
    async def count(lid: UUID) -> int:
        return int(
            (
                await db.execute(
                    text(
                        """
                        SELECT COUNT(*)::int FROM project_layer_features
                        WHERE project_layer_id = CAST(:lid AS uuid)
                        """
                    ),
                    {"lid": str(lid)},
                )
            ).scalar()
            or 0
        )

    needs = int(
        (
            await db.execute(
                text(
                    """
                    SELECT COUNT(*)::int FROM project_layer_features
                    WHERE project_layer_id = CAST(:lid AS uuid)
                      AND COALESCE((properties->>'match_needs_review')::boolean, false) = true
                    """
                ),
                {"lid": str(matched_id)},
            )
        ).scalar()
        or 0
    )
    return {
        "ok": True,
        "statistics": {
            "matched": await count(matched_id),
            "only_a": await count(only_a_id),
            "only_b": await count(only_b_id),
            "needs_review": needs,
            "distance_m": dist_m,
        },
        "layerIds": {
            "matched": str(matched_id),
            "only_a": str(only_a_id),
            "only_b": str(only_b_id),
        },
    }
