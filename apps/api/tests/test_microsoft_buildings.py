"""Quadkey coverage for the Microsoft Buildings compile. No network."""

from app.services.microsoft_buildings import (
    _area_overlay_sql,
    _building_match_sql,
    _match_page_sql,
    _clean_area,
    _clean_columns,
    _clean_overlap,
    _explicit_column_sql,
    _title_with_stop,
    apply_field_plan,
    attach_field_plan,
    control_job,
    quadkey_of,
    quadkeys_for_bounds,
    tile_xy,
)
import app.services.microsoft_buildings as buildings


def test_a_level_9_key_has_nine_digits():
    x, y = tile_xy(34.05, -118.25, 9)
    key = quadkey_of(x, y, 9)
    assert len(key) == 9
    assert set(key) <= set("0123")


def test_a_small_box_is_one_file_and_a_wide_box_is_more():
    one = quadkeys_for_bounds(-118.26, 34.04, -118.24, 34.06)
    assert len(one) == 1
    many = quadkeys_for_bounds(-118.7, 33.7, -117.7, 34.4)
    assert 1 < len(many) <= 40
    assert len(set(many)) == len(many)


def test_square_footage_is_the_polygon_area_and_other_names_are_not():
    assert _clean_area(["owner", "Square Footage (ft²)", "Square Meters (m²)"]) == [
        "Square Footage (ft²)",
        "Square Meters (m²)",
    ]
    sql, params = _area_overlay_sql(["Square Footage (ft²)"])
    assert "ST_Area(p.geom::geography)" in sql
    assert params["area_key_0"] == "Square Footage (ft²)"
    assert params["area_scale_0"] > 1
    assert "properties" in sql


def test_a_page_measures_only_the_polygon_that_is_kept():
    props = "ST_Area(p.geom::geography)"
    sql = _match_page_sql(props, "smallest")
    winner, shaped = sql.split("shaped AS", 1)
    assert "ST_Area(p.geom::geography)" not in winner
    assert "p.area ASC" in winner
    assert "ST_Area(p.geom::geography)" in shaped
    assert "LIMIT :batch" in sql
    each = _match_page_sql(props, "each")
    assert "DISTINCT ON" not in each.split("shaped AS", 1)[0]


def test_several_polygons_default_to_the_smallest():
    assert _clean_overlap("nope") == "smallest"
    small = _building_match_sql("props", "src", "smallest")
    assert "DISTINCT ON (b.id)" in small
    assert "ST_Area(p.geom) ASC" in small
    assert "ST_Area(p.geom) DESC" in _building_match_sql("props", "src", "largest")
    each = _building_match_sql("props", "src", "each")
    assert "DISTINCT ON" not in each
    assert "ST_Intersects" in each


def test_attribute_columns_keep_table_order_and_parcel_area():
    columns = _clean_columns(
        [
            {
                "name": "square_footage",
                "label": "Square Footage (ft²)",
                "kind": "polygon_area",
                "unit": "ft2",
            },
            {"name": "AIN", "label": "AIN", "kind": "passthrough"},
        ]
    )
    assert columns is not None
    assert [column["label"] for column in columns] == ["Square Footage (ft²)", "AIN"]
    sql, params = _explicit_column_sql(columns)
    assert "ST_Area(p.geom::geography)" in sql
    assert params["col_key_0"] == "Square Footage (ft²)"
    assert "-> CAST(:col_src_1 AS text)" in sql
    assert params["col_src_1"] == "AIN"
    stored = attach_field_plan(
        "VIEWPORT_TILES|polygon",
        ["building_height_m", "Square Footage (ft²)", "AIN"],
    )
    assert apply_field_plan(
        ["AIN", "Square Footage (ft²)", "building_height_m", "Shape_Area"],
        stored,
    ) == [
        "building_height_m",
        "Square Footage (ft²)",
        "AIN",
        "Shape_Area",
    ]


def test_a_finished_compile_keeps_its_name_and_the_stop_percent():
    assert _title_with_stop("Buildings in Parcels", 100) == "Buildings in Parcels · 100%"
    assert _title_with_stop("Buildings in Parcels · 40%", 40) == "Buildings in Parcels · 40%"


def test_cancel_removes_a_queued_compile():
    job_id = "test-cancel-queued"
    buildings._JOBS[job_id] = {
        "id": job_id,
        "status": "queued",
        "phase": "queued",
        "message": "Queued",
    }
    buildings._QUEUE.append(job_id)
    try:
        assert control_job(job_id, "cancel") is True
        assert job_id not in buildings._QUEUE
        assert buildings._JOBS[job_id]["status"] == "cancelled"
    finally:
        buildings._JOBS.pop(job_id, None)
        if job_id in buildings._QUEUE:
            buildings._QUEUE.remove(job_id)
