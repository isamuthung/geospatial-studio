"""Clip, export, and workflow SQL checked against PostGIS.

Set TEST_DATABASE_URL to run these. They use temporary tables only.
"""

import json
import os

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from app.models import ProjectLayer
from app.services.boundary_cut import cut_ctes
from app.services.clip import _export_catalog_sql, _point_clip_sql, _shape_clip_sql, owns_its_rows
from app.services.workflow_materialize import buffer_rows_sql, clip_rows_sql

URL = os.environ.get("TEST_DATABASE_URL", "")
needs_db = pytest.mark.skipif(not URL, reason="TEST_DATABASE_URL is not set")

PID = "00000000-0000-0000-0000-000000000001"
SID = "00000000-0000-0000-0000-000000000002"
LID = "00000000-0000-0000-0000-000000000003"
# A jagged circle near Fresno, so many shapes cross a detailed edge.
AREA = "ST_Buffer(ST_SetSRID(ST_MakePoint(-119.7, 36.7), 4326), 0.3, 200)"


async def _open():
    engine = create_async_engine(URL)
    conn = await engine.connect()
    for sql in (
        "CREATE TEMP TABLE projects (id uuid, study_area geometry)",
        "CREATE TEMP TABLE catalog_source_features (id uuid DEFAULT gen_random_uuid(), source_id uuid, properties jsonb, geom geometry)",
        "CREATE TEMP TABLE project_layer_features (id uuid, project_layer_id uuid, properties jsonb, geom geometry)",
        f"INSERT INTO projects VALUES ('{PID}', {AREA})",
    ):
        await conn.execute(text(sql))
    return engine, conn


async def _fill(conn, geom: str, step: float = 0.05):
    await conn.execute(text("TRUNCATE catalog_source_features"))
    await conn.execute(
        text(
            f"""
            INSERT INTO catalog_source_features (source_id, properties, geom)
            SELECT '{SID}', jsonb_build_object('x', x, 'y', y), {geom}
            FROM generate_series(-120.2, -119.2, {step}) x, generate_series(36.2, 37.2, {step}) y
            """
        )
    )


SQUARE = "ST_MakeEnvelope(x, y, x + 0.05, y + 0.05, 4326)"
LINE = "ST_SetSRID(ST_MakeLine(ST_MakePoint(x, y), ST_MakePoint(x + 0.4, y + 0.3)), 4326)"
POINT = "ST_SetSRID(ST_MakePoint(x + 0.013, y + 0.017), 4326)"


@needs_db
@pytest.mark.asyncio
@pytest.mark.parametrize("geom,size", [(SQUARE, "ST_Area"), (LINE, "ST_Length"), (POINT, "ST_NPoints")])
async def test_clip_export_and_workflow_agree_with_a_plain_intersection(geom, size):
    engine, conn = await _open()
    try:
        await _fill(conn, geom)
        n, total = (
            await conn.execute(
                text(
                    f"""
                    SELECT count(*), sum({size}(ST_Intersection(f.geom, p.study_area)))
                    FROM catalog_source_features f, projects p
                    WHERE ST_Intersects(f.geom, p.study_area)
                      -- A shape that only touches the edge has nothing inside it.
                      AND ST_Dimension(ST_Intersection(f.geom, p.study_area)) = ST_Dimension(f.geom)
                    """
                )
            )
        ).one()
        clip = _point_clip_sql() if geom == POINT else _shape_clip_sql()
        await conn.execute(text(clip), {"pid": PID, "sid": SID, "lid": LID})
        got_n, got = (
            await conn.execute(text(f"SELECT count(*), sum({size}(geom)) FROM project_layer_features"))
        ).one()
        assert got_n == n
        assert float(got) == pytest.approx(float(total), rel=1e-6)

        exported = (
            await conn.execute(
                text(_export_catalog_sql()),
                {"pid": PID, "sid": SID, "tol": 0.00008, "gate": 4000, "lim": 50_000},
            )
        ).all()
        assert len(exported) == n

        area = await conn.scalar(text("SELECT ST_AsGeoJSON(study_area, 15) FROM projects"))
        rows = (
            await conn.execute(
                text(clip_rows_sql("catalog_source_features", "f.source_id = CAST(:sid AS uuid)")),
                {"geom": area, "sid": SID, "lim": 50_000},
            )
        ).all()
        assert len(rows) == n
    finally:
        await conn.close()
        await engine.dispose()


@needs_db
@pytest.mark.asyncio
@pytest.mark.parametrize("dissolve", [False, True])
async def test_a_workflow_buffer_returns_zones_inside_the_study_area(dissolve):
    engine, conn = await _open()
    try:
        await _fill(conn, LINE, step=0.1)
        area = await conn.scalar(text("SELECT ST_AsGeoJSON(study_area, 15) FROM projects"))
        rows = (
            await conn.execute(
                text(buffer_rows_sql(dissolve=dissolve)),
                {"geom": area, "sid": SID, "srid": 3310, "dist": 1000.0, "lim": 50_000},
            )
        ).all()
        assert rows
        assert len(rows) == 1 if dissolve else len(rows) > 1
        assert {row.geometry["type"] for row in rows} <= {"Polygon", "MultiPolygon"}
        outside = await conn.scalar(
            text(
                """
                SELECT ST_Area(ST_Difference(ST_SetSRID(ST_GeomFromGeoJSON(:g), 4326), study_area))
                FROM projects
                """
            ),
            {"g": json.dumps(rows[0].geometry)},
        )
        assert outside < 1e-7
    finally:
        await conn.close()
        await engine.dispose()


def test_tool_results_are_not_read_from_the_catalog():
    for key in ("derived:Buffer · Lines", "clip:a:b", "overlap:x", "plugin:y", "clean-ai:z"):
        assert owns_its_rows(ProjectLayer(layer_key=key, feature_count=5))
    assert not owns_its_rows(ProjectLayer(layer_key="energy.transmission.cec", feature_count=5))
    assert not owns_its_rows(ProjectLayer(layer_key="filter:abc", feature_count=5))


def test_only_shapes_on_the_edge_are_intersected():
    sql = cut_ctes("SELECT 1")
    assert "ST_Subdivide" in sql
    assert "WHEN feat.crosses THEN" in sql
