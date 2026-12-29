"""Project layer geometry kind helpers used by Dataset AI polygon pickers."""

from app.catalog_ingest import geometry_kind_from_summary


def test_clipped_feature_summary_maps_postgis_polygon():
    assert geometry_kind_from_summary({"ST_MultiPolygon": 4}) == "polygon"
    assert geometry_kind_from_summary({"ST_Point": 12}) == "point"
    assert geometry_kind_from_summary({"ST_LineString": 2, "ST_MultiLineString": 1}) == "line"


def test_mixed_geometry_summary():
    assert geometry_kind_from_summary({"ST_Point": 1, "ST_Polygon": 1}) == "mixed"
