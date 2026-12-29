"""Vector exports declare one geometry type, promoting mixed single and multi parts."""

import warnings
from pathlib import Path

import geopandas as gpd
import pyogrio
from shapely.geometry import LineString, MultiLineString, MultiPoint, MultiPolygon, Point, Polygon

from app.plugins.export import _write_gpkg_batch
from app.services.vector_export import layer_geometry_type, write_vector_frame

POLY = {"type": "Polygon", "coordinates": [[[0, 0], [1, 0], [1, 1], [0, 0]]]}
MULTI = {
    "type": "MultiPolygon",
    "coordinates": [
        [[[2, 0], [3, 0], [3, 1], [2, 0]]],
        [[[4, 0], [5, 0], [5, 1], [4, 0]]],
    ],
}


def test_layer_geometry_type_promotes_a_mixed_family() -> None:
    assert layer_geometry_type(["Polygon"]) == "Polygon"
    assert layer_geometry_type(["MultiPolygon"]) == "MultiPolygon"
    assert layer_geometry_type(["ST_Polygon", "ST_MultiPolygon"]) == "MultiPolygon"
    assert layer_geometry_type(["POLYGON", "MULTIPOLYGON"]) == "MultiPolygon"
    assert layer_geometry_type(["Polygon Z", "MultiPolygon"]) == "MultiPolygon"
    assert layer_geometry_type(["LineString", "MultiLineString"]) == "MultiLineString"
    assert layer_geometry_type(["Point", "MultiPoint"]) == "MultiPoint"
    assert layer_geometry_type(["Point", "Polygon"]) == "Unknown"
    assert layer_geometry_type(["GeometryCollection"]) == "Unknown"
    assert layer_geometry_type([]) is None
    assert layer_geometry_type([None, ""]) is None


def test_batched_gpkg_uses_the_dataset_type(tmp_path: Path) -> None:
    dest = tmp_path / "buildings.gpkg"
    declared = layer_geometry_type(["Polygon", "MultiPolygon"])
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        _write_gpkg_batch(
            dest, ["name"], [{"name": "single"}], [POLY], append=False, geometry_type=declared
        )
        _write_gpkg_batch(
            dest, ["name"], [{"name": "multi"}], [MULTI], append=True, geometry_type=declared
        )
    assert _runtime_warnings(caught) == []
    info = pyogrio.read_info(dest, layer="data")
    assert info["geometry_type"] == "MultiPolygon"
    frame = pyogrio.read_dataframe(dest, layer="data")
    assert len(frame) == 2
    assert set(frame.geometry.geom_type) == {"MultiPolygon"}


def test_uniform_polygons_stay_a_polygon_layer(tmp_path: Path) -> None:
    dest = tmp_path / "parcels.gpkg"
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        _write_gpkg_batch(
            dest, ["name"], [{"name": "a"}], [POLY], append=False, geometry_type="Polygon"
        )
        _write_gpkg_batch(
            dest, ["name"], [{"name": "b"}], [POLY], append=True, geometry_type="Polygon"
        )
    assert _runtime_warnings(caught) == []
    assert pyogrio.read_info(dest, layer="data")["geometry_type"] == "Polygon"


def test_one_frame_promotes_mixed_lines_points_and_shapefile(tmp_path: Path) -> None:
    lines = gpd.GeoDataFrame(
        {"name": ["a", "b"]},
        geometry=[
            LineString([(0, 0), (1, 1)]),
            MultiLineString([[(2, 2), (3, 3)], [(4, 4), (5, 5)]]),
        ],
        crs="EPSG:4326",
    )
    points = gpd.GeoDataFrame(
        {"name": ["a", "b"]},
        geometry=[Point(0, 0), MultiPoint([(1, 1), (2, 2)])],
        crs="EPSG:4326",
    )
    areas = gpd.GeoDataFrame(
        {"name": ["a", "b"]},
        geometry=[
            Polygon([(0, 0), (1, 0), (1, 1), (0, 0)]),
            MultiPolygon(
                [
                    Polygon([(2, 0), (3, 0), (3, 1), (2, 0)]),
                    Polygon([(4, 0), (5, 0), (5, 1), (4, 0)]),
                ]
            ),
        ],
        crs="EPSG:4326",
    )
    line_path = tmp_path / "lines.gpkg"
    point_path = tmp_path / "points.gpkg"
    shape_path = tmp_path / "areas.shp"
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        assert write_vector_frame(lines, line_path, driver="GPKG") == "MultiLineString"
        assert write_vector_frame(points, point_path, driver="GPKG") == "MultiPoint"
        assert write_vector_frame(areas, shape_path) == "MultiPolygon"
    assert _runtime_warnings(caught) == []
    assert pyogrio.read_info(line_path)["geometry_type"] == "MultiLineString"
    assert pyogrio.read_info(point_path)["geometry_type"] == "MultiPoint"
    assert len(pyogrio.read_dataframe(shape_path)) == 2


def _runtime_warnings(caught: list[warnings.WarningMessage]) -> list[str]:
    return [str(item.message) for item in caught if issubclass(item.category, RuntimeWarning)]
