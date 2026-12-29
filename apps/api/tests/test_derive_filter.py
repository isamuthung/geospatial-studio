from app.services.derive_filter import (
    _pass_plan,
    attribute_clause,
    derive_condition,
    encode_derive_tiles,
    filter_uses_tiles,
)
from app.services.overlap import overlap_marker_broken, overlap_spec_from_error


def test_not_equal_clause_is_bound_and_case_insensitive():
    sql, params = attribute_clause(
        {
            "combine": "and",
            "rules": [{"field": "SRA", "op": "neq", "value": "LRA"}],
        }
    )
    assert "NOT" in sql
    assert ":df0" in sql
    assert ":dv0" in sql
    assert params == {"df0": "SRA", "dv0": "LRA"}
    assert "SRA" not in sql


def test_a_field_plan_still_draws_squares():
    from app.services.clip import _fine_cells_sql
    from app.services.microsoft_buildings import attach_field_plan

    raw = attach_field_plan("VIEWPORT_TILES|polygon", ["AIN", "APN"])
    assert overlap_marker_broken(raw) is False
    assert overlap_marker_broken('VIEWPORT_TILES|polygon\n{"kind":"overlap"}') is True
    assert overlap_marker_broken("VIEWPORT_TILES|polygon\n{") is True
    sql = _fine_cells_sql("project_layer_features", "f.project_layer_id = CAST(:lid AS uuid)")
    assert "generate_series" not in sql
    assert "ST_XMin" in sql


def test_derive_marker_is_not_a_broken_overlap():
    raw = encode_derive_tiles(
        "polygon",
        {"combine": "and", "rules": [{"field": "kind", "op": "neq", "value": "city"}]},
    )
    assert raw.startswith("VIEWPORT_TILES|polygon\n")
    assert overlap_marker_broken(raw) is False
    assert overlap_spec_from_error(raw) is None
    cond = derive_condition(raw)
    assert cond is not None
    assert cond["rules"][0]["op"] == "neq"


def test_filter_stays_geojson_until_twenty_thousand():
    assert filter_uses_tiles(7762) is False
    assert filter_uses_tiles(20_000) is False
    assert filter_uses_tiles(20_001) is True


def test_computed_ratio_is_bound_and_rounded():
    sql, params = attribute_clause(
        {
            "combine": "and",
            "rules": [{"field": "Percentage", "op": "lt", "value": "0.5"}],
            "computed": {
                "Percentage": {
                    "decimals": 2,
                    "expr": {
                        "k": "bin",
                        "op": "/",
                        "l": {"k": "field", "name": "Building SF"},
                        "r": {"k": "field", "name": "Parcel SF"},
                    },
                }
            },
        }
    )
    assert "round(" in sql
    assert "<" in sql
    assert "Building SF" not in sql
    assert "Parcel SF" not in sql
    assert "0.5" not in sql
    assert "Building SF" in params.values()
    assert "Parcel SF" in params.values()
    assert params["dv0"] == 0.5


def test_computed_area_uses_geography_not_a_property_name():
    sql, params = attribute_clause(
        {
            "rules": [{"field": "Percentage", "op": "lte", "value": "0.1"}],
            "computed": {
                "Percentage": {
                    "expr": {
                        "k": "bin",
                        "op": "/",
                        "l": {"k": "area", "unit": "ft2"},
                        "r": {"k": "field", "name": "Square Footage (ft²)"},
                    }
                }
            },
        }
    )
    assert sql.count("ST_Area") == 1
    assert "geography" in sql
    assert "Square Footage" not in sql
    assert any(v == "Square Footage (ft²)" for v in params.values())
    assert "<=" in sql
    extra, where, overlay, _params = _pass_plan(
        {
            "rules": [{"field": "Percentage", "op": "lte", "value": "0.1"}],
            "computed": {
                "Percentage": {
                    "expr": {
                        "k": "bin",
                        "op": "/",
                        "l": {"k": "area", "unit": "ft2"},
                        "r": {"k": "field", "name": "Square Footage (ft²)"},
                    }
                }
            },
        }
    )
    assert extra.count("ST_Area") == 1
    assert "c0" in where
    assert "to_jsonb(c0)" in overlay


def test_copy_writes_computed_columns_that_are_not_the_filter():
    extra, where, overlay, params = _pass_plan(
        {
            "rules": [{"field": "Percentage", "op": "lte", "value": "0.1"}],
            "computed": {
                "Percentage": {
                    "expr": {
                        "k": "bin",
                        "op": "/",
                        "l": {"k": "area", "unit": "ft2"},
                        "r": {"k": "field", "name": "Square Footage (ft²)"},
                    }
                },
                "__square_feet": {
                    "expr": {"k": "area", "unit": "ft2"},
                    "decimals": 2,
                },
            },
        }
    )
    assert extra.count("ST_Area") == 2
    assert "c0" in where
    assert "c1" not in where
    assert "to_jsonb(c0)" in overlay
    assert "to_jsonb(c1)" in overlay
    assert "__square_feet" in params.values()


def test_computed_rejects_raw_sql():
    sql, _params = attribute_clause(
        {
            "rules": [{"field": "Percentage", "op": "lt", "value": "1"}],
            "computed": {
                "Percentage": {"expr": {"k": "num", "n": "1; drop table x"}}
            },
        }
    )
    assert "drop" not in sql.lower()
    assert ":df0" in sql


def test_deferred_copy_is_readable_before_it_finishes():
    from uuid import uuid4

    from app.services.derive_filter import (
        _store_condition,
        copied_rows_readable,
        derive_copy_progress,
        filter_rows_stored,
    )

    raw = _store_condition(
        uuid4(),
        {
            "combine": "and",
            "rules": [{"field": "kind", "op": "eq", "value": "a"}],
        },
        stored=False,
        progress={
            "cursor": "00000000-0000-0000-0000-000000000000",
            "scanned": 0,
            "copied": 0,
            "total": 10,
            "done": False,
        },
    )
    progress = derive_copy_progress(raw)
    assert progress is not None
    assert progress["done"] is False
    assert progress["total"] == 10
    assert filter_rows_stored(raw) is False
    assert copied_rows_readable(raw) is True
    cond = derive_condition(raw)
    assert cond is not None
    assert cond["rules"][0]["field"] == "kind"


def test_legacy_json_condition_still_reads():
    raw = '{"derived": true, "condition": {"combine": "or", "rules": [{"field": "a", "op": "eq", "value": "1"}]}}'
    cond = derive_condition(raw)
    assert cond is not None
    assert cond["combine"] == "or"
    assert cond["rules"][0]["field"] == "a"
