"""Analysis CRS: buffer accuracy, ingest guards, and raster zonal math."""

import math

import numpy as np
import pytest
from shapely.geometry import Point, box, mapping

from app.services.analysis_crs import (
    GEOJSON_PROJECTED_MESSAGE,
    buffer_distance_in_crs,
    csv_xy_degree_warning,
    default_analysis_srid,
    validate_analysis_srid,
)


TARGET_AREA = math.pi * 100.0 * 100.0


def _buffer_area(lng: float, lat: float, srid: int, distance_m: float = 100.0) -> float:
    from pyproj import Geod, Transformer
    from shapely.ops import transform

    forward = Transformer.from_crs(4326, srid, always_xy=True)
    back = Transformer.from_crs(srid, 4326, always_xy=True)
    projected = transform(forward.transform, Point(lng, lat))
    zone = projected.buffer(buffer_distance_in_crs(distance_m, "meters", srid))
    geographic = transform(back.transform, zone)
    area, _perim = Geod(ellps="WGS84").geometry_area_perimeter(geographic)
    return abs(float(area))


@pytest.mark.parametrize(
    "lat,lng",
    [
        (34.05, -118.24),
        (33.0, -118.24),
        (37.0, -122.0),
        (41.0, -122.0),
    ],
)
def test_hundred_meter_buffer_matches_ellipsoid(lat, lng):
    area = _buffer_area(lng, lat, 3310)
    assert abs(area - TARGET_AREA) / TARGET_AREA < 0.005


def test_state_plane_feet_buffer_matches_ellipsoid():
    area = _buffer_area(-118.24, 34.05, 2229)
    assert abs(area - TARGET_AREA) / TARGET_AREA < 0.005
    feet = buffer_distance_in_crs(100, "meters", 2229)
    assert 328.0 < feet < 328.1


def test_default_analysis_srid_is_california_albers_or_utm():
    assert default_analysis_srid(-118.24, 34.05) == 3310
    assert default_analysis_srid(-121.95, 37.35) == 3310
    assert default_analysis_srid(-104.98, 39.74) == 32613
    assert default_analysis_srid(151.21, -33.87) == 32756


def test_custom_epsg_must_cover_the_study_area_and_be_projected():
    validate_analysis_srid(3310, -118.24, 34.05)
    validate_analysis_srid(2229, -118.24, 34.05)
    validate_analysis_srid(26911, -118.24, 34.05)
    with pytest.raises(ValueError, match="not a projected"):
        validate_analysis_srid(4326, -118.24, 34.05)
    with pytest.raises(ValueError, match="does not cover"):
        validate_analysis_srid(26910, -118.24, 34.05)


def test_geojson_with_projected_numbers_is_rejected():
    import geopandas as gpd

    from app.catalog_ingest import _page_to_wkb_rows

    frame = gpd.GeoDataFrame(
        {"id": ["1"]},
        geometry=[Point(6513350, 1847000)],
        crs="EPSG:4326",
    )
    with pytest.raises(ValueError, match="projected coordinates"):
        _page_to_wkb_rows(frame)
    assert "EPSG:4326" in GEOJSON_PROJECTED_MESSAGE


def test_csv_xy_columns_warn_that_values_must_be_degrees():
    assert csv_xy_degree_warning("x", "y")
    assert csv_xy_degree_warning("latitude", "longitude") is None


def test_state_plane_image_extent_becomes_wgs84():
    from pyproj import Transformer

    from app.services.live_raster import imagery_bounds

    to_sp = Transformer.from_crs(4326, 2229, always_xy=True)
    x0, y0 = to_sp.transform(-118.4, 33.9)
    x1, y1 = to_sp.transform(-118.1, 34.2)
    _merc, bounds = imagery_bounds(
        {
            "extent": {
                "xmin": min(x0, x1),
                "ymin": min(y0, y1),
                "xmax": max(x0, x1),
                "ymax": max(y0, y1),
                "spatialReference": {"wkid": 2229},
            }
        }
    )
    assert bounds is not None
    west, south, east, north = bounds
    assert west < -118.24 < east
    assert south < 34.05 < north


def _write_latitude_surface(epsg: int):
    from rasterio.io import MemoryFile
    from rasterio.transform import from_bounds
    from pyproj import Transformer

    west, south, east, north = -118.35, 33.95, -118.15, 34.15
    to_crs = Transformer.from_crs(4326, epsg, always_xy=True)
    back = Transformer.from_crs(epsg, 4326, always_xy=True)
    corners = [
        to_crs.transform(west, south),
        to_crs.transform(west, north),
        to_crs.transform(east, south),
        to_crs.transform(east, north),
    ]
    minx = min(pt[0] for pt in corners)
    maxx = max(pt[0] for pt in corners)
    miny = min(pt[1] for pt in corners)
    maxy = max(pt[1] for pt in corners)
    width = height = 48
    transform = from_bounds(minx, miny, maxx, maxy, width, height)
    data = np.zeros((height, width), dtype="float32")
    for row in range(height):
        for col in range(width):
            x, y = transform @ (col + 0.5, row + 0.5)
            _lng, lat = back.transform(x, y)
            data[row, col] = lat * 1000.0
    mem = MemoryFile()
    with mem.open(
        driver="GTiff",
        height=height,
        width=width,
        count=1,
        dtype="float32",
        crs=f"EPSG:{epsg}",
        transform=transform,
    ) as dst:
        dst.write(data, 1)
    return mem


def test_zonal_mean_matches_across_3310_and_5070():
    from app.services.raster_zonal import zonal_mean

    parcel = mapping(box(-118.28, 34.02, -118.22, 34.08))
    left = _write_latitude_surface(3310)
    right = _write_latitude_surface(5070)
    try:
        with left.open() as src_a, right.open() as src_b:
            mean_a = zonal_mean(src_a, parcel)
            mean_b = zonal_mean(src_b, parcel)
        assert abs(mean_a - mean_b) / max(abs(mean_a), 1.0) < 0.01
        assert abs(mean_a - 34050) / 34050 < 0.01
    finally:
        left.close()
        right.close()


def test_categorical_warp_does_not_invent_classes():
    from rasterio.io import MemoryFile
    from rasterio.transform import from_origin

    from app.services.raster_zonal import resampling_for_kind, warp_band_values
    from rasterio.enums import Resampling

    data = np.array(
        [
            [1, 1, 1, 2, 2],
            [1, 1, 2, 2, 2],
            [1, 3, 3, 2, 2],
            [3, 3, 3, 3, 2],
            [3, 3, 3, 3, 3],
        ],
        dtype="uint8",
    )
    assert resampling_for_kind("categorical") == Resampling.nearest
    assert resampling_for_kind("continuous") == Resampling.bilinear
    with MemoryFile() as mem:
        with mem.open(
            driver="GTiff",
            height=5,
            width=5,
            count=1,
            dtype="uint8",
            crs="EPSG:3310",
            transform=from_origin(200000, -400000, 30, 30),
        ) as dst:
            dst.write(data, 1)
        with mem.open() as src:
            warped = warp_band_values(src, 5070, "categorical")
    present = {int(v) for v in np.unique(np.rint(warped)) if np.isfinite(v)}
    assert present <= {1, 2, 3}
    assert present
