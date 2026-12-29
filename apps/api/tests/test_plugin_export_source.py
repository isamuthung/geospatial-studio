"""A stored result is not replaced by the catalog it was built from."""

from types import SimpleNamespace
from uuid import uuid4

from app.routers.plugin_project import _marker_family
from app.services.clip import reads_catalog_tiles


def test_stored_building_rows_stay_out_of_the_parcel_catalog() -> None:
    layer = SimpleNamespace(
        error_message="VIEWPORT_TILES|polygon",
        catalog_source_id=uuid4(),
        feature_count=75099,
        layer_key="service:microsoft-buildings:7439d765-4ddf-4f83-872b-a6cfb963b748",
    )
    assert reads_catalog_tiles(layer) is False


def test_empty_viewport_layer_reads_the_catalog() -> None:
    layer = SimpleNamespace(
        error_message="VIEWPORT_TILES|polygon",
        catalog_source_id=uuid4(),
        feature_count=0,
        layer_key="catalog:wui-malibu:parcels",
    )
    assert reads_catalog_tiles(layer) is True


def test_viewport_marker_names_the_geometry_family() -> None:
    assert _marker_family("VIEWPORT_TILES|polygon") == "polygon"
    assert _marker_family('VIEWPORT_TILES|line\n{"kind":"overlap"}') == "line"
    assert _marker_family("VIEWPORT_TILES|Zoom in to see individual features.") is None
    assert _marker_family(None) is None


def test_catalog_viewport_layer_keeps_reading_the_catalog() -> None:
    layer = SimpleNamespace(
        error_message="VIEWPORT_TILES|polygon",
        catalog_source_id=uuid4(),
        feature_count=80781,
        layer_key="catalog:wui-malibu:parcels",
    )
    assert reads_catalog_tiles(layer) is True
