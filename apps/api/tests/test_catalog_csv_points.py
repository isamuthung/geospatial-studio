"""CSV → catalog point FeatureCollection."""

import pytest

from app.services.catalog_csv_points import (
    csv_bytes_to_point_geojson,
    detect_lat_lon_columns,
    peek_csv_points,
    resolve_csv_lat_lon,
)
from app.catalog_ingest import _read_spatial_upload_sync


SAMPLE = (
    "Substation,LATITUDE,LONGITUDE,Battery,LDES\n"
    "7th Standard,35.43981,-119.13113,0,0\n"
    "Alamitos,33.7715,-118.1,270,0\n"
    "Alberhill,33.727,-117.39,0,200\n"
).encode("utf-8")


def test_detect_latitude_longitude_headers():
    lat, lon = detect_lat_lon_columns(
        ["Substation", "LATITUDE", "LONGITUDE", "Battery"]
    )
    assert lat == "LATITUDE"
    assert lon == "LONGITUDE"


def test_peek_and_convert_csv_points():
    peek = peek_csv_points(SAMPLE)
    assert peek["columns"][0] == "Substation"
    assert peek["suggestedLatField"] == "LATITUDE"
    assert peek["suggestedLonField"] == "LONGITUDE"
    assert peek["rowCount"] == 3

    geo = csv_bytes_to_point_geojson(
        SAMPLE, lat_field="LATITUDE", lon_field="LONGITUDE"
    )
    assert geo["type"] == "FeatureCollection"
    assert len(geo["features"]) == 3
    first = geo["features"][0]
    assert first["geometry"]["type"] == "Point"
    assert first["geometry"]["coordinates"] == [-119.13113, 35.43981]
    assert first["properties"]["Substation"] == "7th Standard"
    assert first["properties"]["Battery"] == "0"


def test_resolve_requires_columns_when_undetectable():
    with pytest.raises(ValueError, match="Could not detect"):
        resolve_csv_lat_lon(["name", "value"])


def test_read_spatial_upload_accepts_csv():
    out = _read_spatial_upload_sync(SAMPLE, filename="substations.csv")
    assert len(out["features"]) == 3


def test_read_spatial_upload_csv_override_columns():
    alt = b"name,y,x\nA,37.7,-122.4\n"
    out = _read_spatial_upload_sync(
        alt, filename="pts.csv", lat_field="y", lon_field="x"
    )
    assert out["features"][0]["geometry"]["coordinates"] == [-122.4, 37.7]
