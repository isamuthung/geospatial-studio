from uuid import uuid4

from app.schemas import ProjectLayerOut
from app.services.workspace import record_clipped_layers_on_map
from app.services.clip import (
    EXPORT_SIMPLIFY,
    _export_catalog_sql,
    _point_clip_sql,
    attribute_preview_sql,
    clip_failure_message,
    viewport_identify_sql,
    viewport_tile_sql,
)
from app.viewport_tiles import (
    GEOJSON_DIRECT_MAX,
    attribute_preview_limit,
    draws_as_tiles,
    geometry_family,
    viewport_tile_rule,
)


class _Orig:
    def __init__(self, text: str):
        self._text = text

    def __str__(self) -> str:
        return self._text


class _Wrapped(Exception):
    def __init__(self, orig: object):
        self.orig = orig
        super().__init__(f"(sqlalchemy) {orig}\n[SQL: WITH sa AS ( SELECT … )]")


class QueryCanceledError(Exception):
    pass


def test_a_few_thousand_polygons_stay_shapes():
    assert GEOJSON_DIRECT_MAX == 30_000
    assert draws_as_tiles(9_633) is False
    assert draws_as_tiles(30_000) is True
    assert draws_as_tiles(50_000, geometry="point") is False
    assert viewport_tile_rule(9_633, "polygon") is None


def test_query_canceled_type():
    exc = _Wrapped(QueryCanceledError("canceling statement due to statement timeout"))
    assert "timed out" in clip_failure_message(exc).lower()


def test_export_catalog_sql_uses_fine_simplify():
    sql = _export_catalog_sql()
    assert "ST_SimplifyPreserveTopology" in sql
    assert "0.005" not in sql
    assert ":tol" in sql
    assert EXPORT_SIMPLIFY < 0.0002
    # Whole features used to run past the study area in published maps.
    assert "ST_Intersection" in sql


def test_point_clip_sql_skips_per_feature_simplify():
    sql = _point_clip_sql()
    assert "ST_NPoints" not in sql
    assert "ST_Simplify(f.geom" not in sql
    assert "ST_Intersects(f.geom, sa.g)" in sql
    assert "AS MATERIALIZED" in sql


def test_large_layers_switch_by_geometry():
    assert viewport_tile_rule(79_999, "point") is None
    assert viewport_tile_rule(80_000, "Point").min_zoom == 11
    assert viewport_tile_rule(39_999, "line") is None
    assert viewport_tile_rule(29_999, "polygon") is None
    assert viewport_tile_rule(30_000, "MultiPolygon") is not None
    assert viewport_tile_rule(30_000, "MultiPolygon").min_zoom == 13
    assert geometry_family("ST_MultiPoint") == "point"
    sql = viewport_tile_sql()
    assert "ST_AsMVT" in sql
    assert "ST_Envelope(study_area)" in sql
    assert viewport_tile_rule(30_000, "mixed").family == "polygon"


def test_large_layer_attribute_preview_is_capped():
    assert attribute_preview_limit(10_000) == 1000
    assert attribute_preview_limit(100) == 100
    assert attribute_preview_limit(1) == 1
    sql = attribute_preview_sql()
    assert "catalog_source_features" in sql
    assert "source_id" in sql
    assert "LIMIT :lim" in sql
    assert "ORDER BY" not in sql
    assert "geom" not in sql.lower()


def test_viewport_click_reads_one_catalog_row():
    sql = viewport_identify_sql()
    assert "catalog_source_features" in sql
    assert "source_id" in sql
    assert "ST_Intersects" in sql
    assert "LIMIT 1" in sql
    assert "ST_AsMVT" not in sql
    assert "ST_Area" in sql
    assert "ST_Intersection" in viewport_tile_sql()
    assert "ST_Intersects" not in viewport_tile_sql()


def test_packed_polygons_clump_along_real_edges():
    from app.services.clip import clump_grid_divisor, viewport_clump_tile_sql

    sql = viewport_clump_tile_sql()
    assert "ST_Union" in sql
    assert "catalog_source_features" in sql
    assert "ST_MakeEnvelope" not in sql
    assert clump_grid_divisor(13) == clump_grid_divisor(13)
    assert clump_grid_divisor(13) > clump_grid_divisor(9)
    assert clump_grid_divisor(11, detail=True) == clump_grid_divisor(11, detail=True)


def test_overview_tiles_are_a_staircase():
    from app.services.overlap import viewport_overview_tile_sql
    from app.viewport_tiles import OVERVIEW_MIN_ZOOM, overview_grid_size

    assert OVERVIEW_MIN_ZOOM == 0
    assert overview_grid_size(7) < overview_grid_size(9)
    assert overview_grid_size(10) == overview_grid_size(12)
    sql = viewport_overview_tile_sql(None)
    assert "LIMIT 1" in sql
    assert "ST_UnaryUnion" not in sql
    assert "ST_MakeEnvelope" in sql
    assert "ST_PointOnSurface" not in sql
    assert "ST_Intersects" not in sql
    assert "ST_Boundary" not in sql


def test_viewport_tiles_are_not_an_error():
    out = ProjectLayerOut(
        id=uuid4(),
        catalog_layer_id="LAY-PARCELS",
        display_title="Los Angeles County Parcels",
        status="clipped",
        error_message="VIEWPORT_TILES|polygon",
        feature_count=2_433_059,
        extent=[-118.9, 32.8, -117.6, 34.8],
    )
    assert out.display_mode == "tiles"
    assert out.tile_min_zoom == 13
    assert out.error_code is None
    assert out.error_message is None
    assert out.extent is not None
    points = ProjectLayerOut(
        id=uuid4(),
        catalog_layer_id="LAY-PTS",
        display_title="Points",
        status="clipped",
        error_message="VIEWPORT_TILES|point",
        feature_count=90_000,
    )
    assert points.tile_min_zoom == 11
    legacy = ProjectLayerOut(
        id=uuid4(),
        catalog_layer_id="LAY-OLD",
        display_title="Older mark",
        status="clipped",
        error_message="VIEWPORT_TILES|Zoom in to see individual features.",
        feature_count=20_000,
    )
    assert legacy.display_mode == "tiles"
    assert legacy.tile_min_zoom == 13


def test_clip_records_one_row_on_the_named_map():
    layer_id = "163f9487-4920-4e39-86b9-2ef38367ac5d"
    snap = {
        "tabs": [
            {
                "id": "map-1",
                "type": "map",
                "mapBlocks": [
                    {
                        "id": "map-a",
                        "title": "Map",
                        "stack": [
                            {
                                "projectLayerId": layer_id,
                                "title": "Los Angeles County Parcels",
                                "visible": True,
                            },
                            {
                                "projectLayerId": layer_id,
                                "title": "Los Angeles County Parcels",
                                "visible": True,
                            },
                        ],
                    },
                    {"id": "map-b", "title": "Map 1", "stack": []},
                ],
                "layerBlocks": [
                    {
                        "id": "lb-parcels",
                        "projectLayerId": layer_id,
                        "title": "Los Angeles County Parcels",
                        "kind": "catalog",
                    }
                ],
            }
        ]
    }
    saved = record_clipped_layers_on_map(
        snap,
        [{"id": layer_id, "title": "Los Angeles County Parcels", "status": "clipped"}],
        "map-a",
    )
    tab = saved["tabs"][0]
    assert tab["layerBlocks"] == []
    assert tab["mapBlocks"][1]["stack"] == []
    stack = tab["mapBlocks"][0]["stack"]
    assert len(stack) == 1
    assert stack[0]["projectLayerId"] == layer_id
    again = record_clipped_layers_on_map(
        saved,
        [{"id": layer_id, "title": "Los Angeles County Parcels", "status": "clipped"}],
        "map-a",
    )
    assert len(again["tabs"][0]["mapBlocks"][0]["stack"]) == 1


def test_failed_clip_keeps_its_card_and_the_other_layers():
    failed_id = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
    other_id = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"
    snap = {
        "tabs": [
            {
                "id": "map-1",
                "type": "map",
                "mapBlocks": [
                    {
                        "id": "map-a",
                        "title": "Map",
                        "stack": [
                            {"projectLayerId": failed_id, "title": "Still ingesting", "visible": True},
                            {"projectLayerId": other_id, "title": "Ready", "visible": True},
                        ],
                    }
                ],
                "layerBlocks": [
                    {"id": "lb-fail", "projectLayerId": failed_id, "title": "Still ingesting", "kind": "catalog"},
                    {"id": "lb-ok", "projectLayerId": other_id, "title": "Ready", "kind": "catalog"},
                ],
            }
        ]
    }
    saved = record_clipped_layers_on_map(
        snap,
        [
            {"id": failed_id, "title": "Still ingesting", "status": "error"},
            {"id": other_id, "title": "Ready", "status": "clipped"},
        ],
        "map-a",
    )
    tab = saved["tabs"][0]
    block_ids = [block["projectLayerId"] for block in tab["layerBlocks"]]
    stack_ids = [entry["projectLayerId"] for entry in tab["mapBlocks"][0]["stack"]]
    assert failed_id in block_ids
    assert other_id not in block_ids
    assert failed_id in stack_ids
    assert other_id in stack_ids


def test_other_db_error_uses_orig_not_sql():
    exc = _Wrapped(_Orig("TopologyException: found non-noded intersection"))
    msg = clip_failure_message(exc)
    assert "TopologyException" in msg
    assert "SQL:" not in msg
