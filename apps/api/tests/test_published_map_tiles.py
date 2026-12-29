"""Published maps tile a layer by size, for any layer."""

from app.services.published_map_tiles import (
    EMBED_MAX_BYTES,
    EMBED_MAX_FEATURES,
    geometry_family,
    polygon_min_zoom,
    should_serve_as_tiles,
)


def test_small_layers_stay_embedded():
    assert should_serve_as_tiles(19, 40_000) is False
    assert should_serve_as_tiles(859, 900_000) is False
    assert should_serve_as_tiles(EMBED_MAX_FEATURES, EMBED_MAX_BYTES) is False


def test_count_or_bytes_sends_a_layer_to_tiles():
    assert should_serve_as_tiles(EMBED_MAX_FEATURES + 1, 1_000) is True
    assert should_serve_as_tiles(4_032, EMBED_MAX_BYTES + 1) is True


def test_geometry_family_and_polygon_floor():
    assert geometry_family("ST_MultiPolygon") == "polygon"
    assert geometry_family("ST_LineString") == "line"
    assert geometry_family("ST_Point") == "point"
    assert polygon_min_zoom(None) == 14
    assert polygon_min_zoom(15) == 15
    assert polygon_min_zoom(10) == 14
