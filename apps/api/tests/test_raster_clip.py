"""Raster study-area window (PR 3)."""

from app.services.raster_clip import _bounds_overlap, raster_window_key


def test_raster_window_key_shape():
    assert (
        raster_window_key("proj", "layer")
        == "project-rasters/proj/layer/window.tif"
    )


def test_bounds_overlap_hits():
    county = (-122.5, 37.2, -121.5, 38.0)
    wui = (-124.5, 32.5, -114.1, 42.0)
    assert _bounds_overlap(county, wui) is True


def test_bounds_overlap_miss():
    county = (-122.5, 37.2, -121.5, 38.0)
    other = (-80.0, 25.0, -79.0, 26.0)
    assert _bounds_overlap(county, other) is False
