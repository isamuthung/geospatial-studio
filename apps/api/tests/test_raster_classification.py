"""Class names come from the raster attribute table, not an outside legend."""

import ctypes
import os

import numpy as np
import pytest

from app.services.raster_classification import (
    build_legend,
    choose_charts,
    extract_classification,
    legend_from_arcgis_table,
)


def test_charts_use_the_coarse_column_and_the_specific_one():
    entries = {
        "1": ["Other", "Urban", "u1"],
        "2": ["Other", "Urban", "u2"],
        "3": ["Shrub", "Chaparral", "u3"],
        "4": ["Shrub", "Chaparral", "u4"],
        "5": ["Shrub", "Sagebrush", "u5"],
    }
    assert choose_charts(["Section", "Name", "Id"], entries) == ["Section", "Name"]


def test_attribute_table_keeps_names_and_embedded_colors():
    columns = [
        ("Value", "value"),
        ("Count", "count"),
        ("Section", "attribute"),
        ("Name", "name"),
        ("Red", "red"),
        ("Green", "green"),
        ("Blue", "blue"),
    ]
    rows = [
        {
            "Value": "154",
            "Count": "10",
            "Section": "Other",
            "Name": "Urban",
            "Red": "147",
            "Green": "149",
            "Blue": "152",
        },
        {
            "Value": "37682",
            "Count": "8",
            "Section": "Shrub",
            "Name": "Mixed Chaparral",
            "Red": "102",
            "Green": "31",
            "Blue": "83",
        },
        {
            "Value": "0",
            "Count": "3",
            "Section": "Skip",
            "Name": "Empty",
            "Red": "0",
            "Green": "0",
            "Blue": "0",
        },
    ]
    legend, colors = build_legend(columns, rows, source="attribute_table")
    assert legend["columns"] == ["Section", "Name"]
    assert legend["entries"]["154"] == ["Other", "Urban"]
    assert "0" not in legend["entries"]
    assert legend["charts"] == ["Section", "Name"]
    assert colors[154][:3] == (147, 149, 152)


def test_arcgis_table_uses_the_same_rules():
    legend = legend_from_arcgis_table(
        {
            "features": [
                {
                    "attributes": {
                        "Value": 1,
                        "Count": 4,
                        "WHR13NAME": "Shrub",
                        "WHRNAME": "Mixed Chaparral",
                        "Red": 0.4,
                        "Green": 0.2,
                        "Blue": 0,
                    }
                },
                {
                    "attributes": {
                        "Value": 2,
                        "Count": 8,
                        "WHR13NAME": "Herbaceous",
                        "WHRNAME": "Annual Grassland",
                        "Red": 0.9,
                        "Green": 0.8,
                        "Blue": 0.4,
                    }
                },
            ]
        }
    )
    assert legend["source"] == "attribute_table"
    assert legend["entries"]["1"] == ["Shrub", "Mixed Chaparral"]
    assert legend["charts"] == ["WHR13NAME", "WHRNAME"]


def test_geotiff_attribute_table_round_trip(tmp_path):
    rasterio = pytest.importorskip("rasterio")
    from rasterio.transform import from_origin

    from app.services.raster_classification import _gdal

    path = tmp_path / "classes.tif"
    with rasterio.open(
        path,
        "w",
        driver="GTiff",
        width=2,
        height=2,
        count=1,
        dtype="uint8",
        crs="EPSG:4326",
        transform=from_origin(0, 2, 1, 1),
    ) as dst:
        dst.write(np.array([[0, 1], [2, 1]], dtype=np.uint8), 1)

    gdal = _gdal()
    gdal.GDALCreateRasterAttributeTable.restype = ctypes.c_void_p
    gdal.GDALSetDefaultRAT.argtypes = [ctypes.c_void_p, ctypes.c_void_p]
    gdal.GDALRATCreateColumn.argtypes = [
        ctypes.c_void_p,
        ctypes.c_char_p,
        ctypes.c_int,
        ctypes.c_int,
    ]
    gdal.GDALRATSetValueAsString.argtypes = [
        ctypes.c_void_p,
        ctypes.c_int,
        ctypes.c_int,
        ctypes.c_char_p,
    ]
    dataset = gdal.GDALOpen(os.fsencode(path), 1)
    band = gdal.GDALGetRasterBand(dataset, 1)
    table = gdal.GDALCreateRasterAttributeTable()
    gdal.GDALRATCreateColumn(table, b"Value", 0, 3)
    gdal.GDALRATCreateColumn(table, b"Count", 0, 1)
    gdal.GDALRATCreateColumn(table, b"Section", 2, 0)
    gdal.GDALRATCreateColumn(table, b"Name", 2, 2)
    gdal.GDALRATSetValueAsString(table, 0, 0, b"1")
    gdal.GDALRATSetValueAsString(table, 0, 2, b"Other")
    gdal.GDALRATSetValueAsString(table, 0, 3, b"Urban")
    gdal.GDALRATSetValueAsString(table, 1, 0, b"2")
    gdal.GDALRATSetValueAsString(table, 1, 2, b"Shrub")
    gdal.GDALRATSetValueAsString(table, 1, 3, b"Mixed Chaparral")
    assert gdal.GDALSetDefaultRAT(band, table) == 0
    gdal.GDALClose(dataset)

    found = extract_classification(str(path))
    legend = found["legend"]
    assert legend["source"] == "attribute_table"
    assert legend["entries"]["1"] == ["Other", "Urban"]
    assert legend["entries"]["2"] == ["Shrub", "Mixed Chaparral"]
    assert legend["charts"] == ["Section", "Name"]


def test_plain_geotiff_has_no_class_table(tmp_path):
    rasterio = pytest.importorskip("rasterio")
    from rasterio.transform import from_origin

    path = tmp_path / "plain.tif"
    with rasterio.open(
        path,
        "w",
        driver="GTiff",
        width=2,
        height=2,
        count=1,
        dtype="uint8",
        crs="EPSG:4326",
        transform=from_origin(0, 2, 1, 1),
    ) as dst:
        dst.write(np.ones((2, 2), dtype=np.uint8), 1)
    found = extract_classification(str(path))
    assert found["legend"]["source"] == "none"
    assert found["legend"]["columns"] == []
    assert found["colors"] is None
