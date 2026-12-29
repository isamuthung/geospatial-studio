"""A fake plug-in response can deliver a raster on its native grid."""

from pathlib import Path

import numpy as np
import rasterio

from app.plugins.manifest import parse_manifest
from app.plugins.raster_output import (
    _paint_colormap,
    copy_native_raster,
    listed_rasters,
)
from tests.test_plugin_manifest import _manifest


def _status(path: str) -> dict:
    return {
        "state": "succeeded",
        "outputs": {
            "rasters": [
                {
                    "key": "hazard",
                    "path": path,
                    "label": "Hazard index",
                    "units": "index",
                }
            ]
        },
    }


def test_fake_response_keeps_native_crs_pixel_size_label_and_units(tmp_path: Path):
    src = tmp_path / "hazard.tif"
    dest = tmp_path / "stored.tif"
    transform = rasterio.transform.from_origin(200000, -400000, 30, 30)
    data = np.arange(8 * 8, dtype="float32").reshape(1, 8, 8)
    with rasterio.open(
        src,
        "w",
        driver="GTiff",
        height=8,
        width=8,
        count=1,
        dtype="float32",
        crs="EPSG:3310",
        transform=transform,
        nodata=-9999,
    ) as dataset:
        dataset.write(data)
    payload = _manifest(contract_version="0.2.0")
    payload["outputs"].append(
        {"key": "hazard", "kind": "raster", "label": "From the manifest", "units": "other"}
    )
    manifest = parse_manifest(payload)
    rows = listed_rasters(_status("run_demo/outputs/hazard.tif"), manifest)
    assert rows == [
        {
            "key": "hazard",
            "path": "run_demo/outputs/hazard.tif",
            "label": "Hazard index",
            "units": "index",
        }
    ]
    meta = copy_native_raster(src, dest)
    assert meta["crs"] == "EPSG:3310"
    assert meta["pixelSize"] == [30.0, 30.0]
    with rasterio.open(src) as source, rasterio.open(dest) as stored:
        assert stored.crs == source.crs
        assert stored.transform == source.transform
        assert stored.read(1)[0, 0] == source.read(1)[0, 0]
        assert stored.nodata == -9999


def test_copy_tiles_a_raster_whose_sides_are_not_multiples_of_16(tmp_path: Path):
    src = tmp_path / "odd.tif"
    dest = tmp_path / "stored.tif"
    data = np.arange(20 * 30, dtype="float32").reshape(1, 30, 20)
    with rasterio.open(
        src,
        "w",
        driver="GTiff",
        height=30,
        width=20,
        count=1,
        dtype="float32",
        crs="EPSG:4326",
        transform=rasterio.transform.from_origin(-118.2, 34.3, 0.001, 0.001),
        nodata=-9999,
    ) as dataset:
        dataset.write(data)
    meta = copy_native_raster(src, dest)
    assert meta["width"] == 20
    assert meta["height"] == 30
    with rasterio.open(dest) as stored:
        assert stored.profile["tiled"] is True
        assert stored.profile["blockxsize"] % 16 == 0
        assert stored.profile["blockysize"] % 16 == 0
        assert stored.read(1).shape == (30, 20)


def test_empty_raster_list_and_null_units_are_accepted():
    manifest = parse_manifest(_manifest(contract_version="0.2.0"))
    assert listed_rasters({"outputs": {"rasters": []}}, manifest) == []
    assert listed_rasters({"outputs": {}}, manifest) == []
    payload = _manifest(contract_version="0.2.0")
    payload["outputs"].append({"key": "codes", "kind": "raster", "label": "Codes", "units": "code"})
    manifest = parse_manifest(payload)
    rows = listed_rasters(
        {"outputs": {"rasters": [{"key": "codes", "path": "run/outputs/codes.tif"}]}},
        manifest,
    )
    assert rows[0]["units"] == "code"
    assert rows[0]["label"] == "Codes"
    rows = listed_rasters(
        {
            "outputs": {
                "rasters": [
                    {"key": "codes", "path": "run/outputs/codes.tif", "label": "Codes", "units": None}
                ]
            }
        },
        manifest,
    )
    assert rows[0]["units"] is None


def test_paint_colormap_keeps_only_visible_classes():
    categories = [
        {"value": 0, "label": "unburned", "color": "#cccccc"},
        {"value": 1, "label": "surface", "color": "#f4a261"},
        {"value": 2, "label": "passive crown", "color": "#e76f51"},
        {"value": 3, "label": "active crown", "color": "#9b2226"},
    ]
    full = {
        0: (204, 204, 204, 230),
        1: (244, 162, 97, 230),
        2: (231, 111, 81, 230),
        3: (155, 34, 38, 230),
    }
    painted = _paint_colormap(full, categories=categories, visible_values=[1, 2, 3])
    assert set(painted) == {1, 2, 3}
    by_label = _paint_colormap(
        full, categories=categories, visible_values=["surface", "active crown"]
    )
    assert set(by_label) == {1, 3}
    assert _paint_colormap(full, categories=categories, visible_values=None) == full
