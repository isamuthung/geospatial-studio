"""Overlap keeps one dataset and does not revive the three-layer match."""

from uuid import uuid4

from app.schemas import ProjectLayerOut
from types import SimpleNamespace

from app.services.overlap import (
    OverlapColumn,
    OverlapPartner,
    OverlapSpec,
    attribute_overlap_sql,
    boundary_uses_own_rows,
    copy_overlap_catalog_sql,
    encode_overlap_marker,
    identify_overlap_sql,
    inner_uses_tiles,
    prepare_overlap_boundary_sql,
    materialize_overlap_sql,
    overlap_run_summary,
    overlap_spec_from_error,
    shape_properties,
    supported_mode,
    viewport_overlap_tile_sql,
)
from app.services.clip import viewport_tile_sql
from app.viewport_tiles import parse_viewport_tile_marker


def _spec(**overrides: object) -> OverlapSpec:
    base = dict(
        mode="within",
        meters=None,
        boundary_layer_id=str(uuid4()),
        boundary_source_id=None,
        keep_fields=None,
        transfer_field=None,
        transfer_as=None,
        transfer_values=None,
    )
    base.update(overrides)
    return OverlapSpec(**base)  # type: ignore[arg-type]


def test_catalog_detail_tiles_keep_original_vertices():
    from app.services.clip import SOURCE_DETAIL_ZOOM, catalog_detail_tile_sql

    sql = catalog_detail_tile_sql()
    assert SOURCE_DETAIL_ZOOM == 11
    assert "ST_ClipByBox2D" in sql
    assert "ST_Simplify" not in sql
    assert "catalog_source_features" in sql


def test_overlap_materialize_uses_catalog_geometry_when_present():
    sql = materialize_overlap_sql(_spec(inner_source_id=str(uuid4())))
    assert "catalog_source_features" in sql
    assert "study_area" in sql


def test_polygon_pair_keeps_features_inside_and_points_use_distance():
    assert supported_mode("polygon", "polygon") == "within"
    assert supported_mode("point", "polygon") == "within"
    assert supported_mode("line", "polygon") == "within"
    assert supported_mode("point", "point") == "distance"
    assert supported_mode("polygon", "point") is None
    assert supported_mode("line", "line") is None


def test_overlap_marker_keeps_the_point_tile_zoom():
    spec = _spec(mode="distance", meters=100.0, transfer_field="class", transfer_as="class")
    raw = encode_overlap_marker("point", spec)
    assert parse_viewport_tile_marker(raw).min_zoom == 11
    assert overlap_spec_from_error(raw) == spec
    out = ProjectLayerOut(
        id=uuid4(),
        catalog_layer_id="derived-overlap",
        display_title="Points within 100 m",
        status="clipped",
        error_message=raw,
        feature_count=90_000,
    )
    assert out.display_mode == "tiles"
    assert out.tile_min_zoom == 11
    assert out.error_message is None


def test_tile_sql_tests_the_boundary_inside_the_tile():
    sql = viewport_overlap_tile_sql(_spec(transfer_values=["High", "Very High"], transfer_field="HAZ"))
    assert "EXISTS" in sql
    assert "ST_Intersects" in sql
    assert "env.g" in sql
    assert ":tv0" in sql
    assert ":tv1" in sql
    assert "ST_DWithin" not in sql
    plain = viewport_tile_sql()
    assert "ST_Intersects" not in plain
    assert "EXISTS" not in plain


def test_distance_and_fields_stay_in_one_dataset():
    spec = _spec(
        mode="distance",
        meters=250.0,
        keep_fields=["apn"],
        transfer_field="name",
        transfer_as="name_boundary",
    )
    tile = viewport_overlap_tile_sql(spec)
    assert "ST_DWithin" in tile
    assert ":match_meters" in tile
    copied = materialize_overlap_sql(spec)
    assert "project_layer_features" in copied
    assert ":keep_fields" in copied
    assert "CAST(:transfer_as AS text)" in copied
    assert "jsonb_build_object(" in copied
    assert "very high" in copied
    identify = identify_overlap_sql(spec)
    assert "LIMIT 1" in identify
    assert "ST_AsGeoJSON" in identify
    preview = attribute_overlap_sql(spec)
    assert "DISTINCT ON (hit.id)" in preview
    assert "LIMIT :lim" in preview
    assert "LATERAL" in preview
    assert "ST_AsMVT" not in preview
    shaped = shape_properties(
        {"apn": "1", "owner": "Ada", "name": "inner"},
        spec,
        "Park",
    )
    assert shaped == {"apn": "1", "name_boundary": "Park"}
    assert list(shaped) == ["name_boundary", "apn"]


def test_a_derived_boundary_is_matched_from_its_own_rows():
    derived = SimpleNamespace(
        dimension="derived",
        layer_key="filter:abc",
        feature_count=7762,
        error_message="",
    )
    assert boundary_uses_own_rows(derived) is True
    plain = SimpleNamespace(dimension=None, layer_key=None, feature_count=100, error_message="")
    assert boundary_uses_own_rows(plain) is False
    spec = _spec(boundary_source_id=None)
    prepared = prepare_overlap_boundary_sql(spec)
    copied = copy_overlap_catalog_sql(spec)
    assert "ST_Subdivide" in prepared
    assert "project_layer_features b" in prepared
    assert "ST_Intersects" in copied
    assert "overlap_boundary" in copied
    from app.services.clip import outlines_from_zoom, viewport_tile_sql, wide_grid

    assert outlines_from_zoom(True) == 13
    assert outlines_from_zoom(False) == 14
    assert wide_grid(8) == 12
    from app.services.clip import uses_fine_squares

    assert uses_fine_squares(8) is True
    assert uses_fine_squares(10) is True
    assert uses_fine_squares(7) is True
    assert uses_fine_squares(11) is False
    assert wide_grid(11) == wide_grid(8)
    assert wide_grid(11) == 12
    assert wide_grid(12) == 12
    assert wide_grid(13) == 12
    from app.services.clip import viewport_coverage_tile_sql

    squares = viewport_coverage_tile_sql()
    assert "LIMIT 1" in squares
    assert "ST_Intersection" in squares
    assert "ST_Intersects" in squares
    assert "ST_XMin(f.geom)" not in squares
    tiled = viewport_tile_sql("", "AND ST_Intersects(f.geom, b.geom)")
    assert "ST_Intersects(f.geom, b.geom)" in tiled


def test_several_boundaries_use_and_and_or_and_blank_columns():
    flood = str(uuid4())
    zoning = str(uuid4())
    spec = _spec(
        partners=(OverlapPartner("and", flood, None), OverlapPartner("or", zoning, str(uuid4()))),
        extra_columns=(OverlapColumn(flood, "zone", "zone", ("High",)),),
        scalar_values=("Low",),
        transfer_field="class",
        transfer_as="class",
    )
    raw = encode_overlap_marker("polygon", spec)
    assert overlap_spec_from_error(raw) == spec
    sql = materialize_overlap_sql(spec)
    assert " AND " in sql
    assert " OR " in sql
    assert ":partner_layer_0" in sql
    assert ":partner_source_1" in sql
    assert ":xf0" in sql
    assert ":xas0" in sql
    assert "IN (:xv0_0)" in sql
    # The first column's value limit is applied once, on that column, not on the match.
    assert sql.count(":tv0") == 1


def test_a_large_catalog_source_still_draws_as_tiles():
    assert "No layer was added" in overlap_run_summary(matched=0, complete=True, page=0)
    assert overlap_run_summary(matched=12, complete=True, page=12) == "Kept 12 features."
    assert "at least 1,000" in overlap_run_summary(matched=None, complete=False, page=1000)
