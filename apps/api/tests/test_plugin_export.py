"""Plug-in exports keep the native raster grid and do not cap feature counts."""

from pathlib import Path

import numpy as np
import pytest
import rasterio
from rasterio.transform import from_origin

from app.plugins.export import (
    STUDY_SCOPE_SQL,
    VECTOR_FEATURE_SQL,
    VECTOR_KEYS_SQL,
    VECTOR_TYPES_SQL,
    window_raster,
    write_empty_vector,
)
from app.plugins.form import build_job_request
from app.plugins.ingest import aliases_from_docs, field_docs, include_output_layer, layer_identity, layers_produced
from app.plugins.manifest import parse_manifest
from tests.test_plugin_manifest import _manifest


def test_vector_export_sql_has_no_feature_cap():
    for statement in (VECTOR_FEATURE_SQL, VECTOR_KEYS_SQL, VECTOR_TYPES_SQL, STUDY_SCOPE_SQL):
        assert "LIMIT" not in statement.upper()
        assert "50000" not in statement
        assert "50_000" not in statement


def test_job_request_for_a_run_uses_forward_slashes():
    body = build_job_request(
        parse_manifest(_manifest()),
        {
            "slots": {
                "parcels": [
                    {
                        "sourceKind": "project_layer",
                        "sourceId": "11111111-1111-1111-1111-111111111111",
                        "fieldMap": {"parcel_id": "APN"},
                        "valueMap": {},
                    }
                ]
            },
            "parameters": {},
        },
        names={"project_layer:11111111-1111-1111-1111-111111111111": "Parcels"},
        run_id="run_abc123",
    )
    path = body["inputs"]["parcels"][0]["path"]
    assert path == "run_abc123/inputs/parcels/0.gpkg"
    assert "\\" not in path
    assert body["run_id"] == "run_abc123"


def test_raster_window_keeps_native_crs_and_pixel_size(tmp_path: Path):
    src = tmp_path / "source.tif"
    dest = tmp_path / "window.tif"
    transform = from_origin(200000, -400000, 30, 30)
    data = np.arange(40 * 40, dtype="float32").reshape(1, 40, 40)
    with rasterio.open(
        src,
        "w",
        driver="GTiff",
        height=40,
        width=40,
        count=1,
        dtype="float32",
        crs="EPSG:3310",
        transform=transform,
        nodata=-9999,
    ) as dataset:
        dataset.write(data)
        bounds = dataset.bounds
    # Shrink the box in the raster CRS, then express that box in WGS 84.
    inset = 30 * 8
    from rasterio.warp import transform_bounds

    west, south, east, north = transform_bounds(
        "EPSG:3310",
        "EPSG:4326",
        bounds.left + inset,
        bounds.bottom + inset,
        bounds.right - inset,
        bounds.top - inset,
        densify_pts=21,
    )
    info = window_raster(src, dest, (west, south, east, north))
    assert info["crs"] == "EPSG:3310"
    assert info["crs"] == info["sourceCrs"]
    assert info["pixelWidth"] == pytest.approx(30)
    assert info["pixelHeight"] == pytest.approx(-30)
    assert info["pixelWidth"] == info["sourcePixelWidth"]
    assert info["pixelHeight"] == info["sourcePixelHeight"]
    assert info["nodata"] == -9999
    assert info["width"] < 40
    assert info["height"] < 40
    with rasterio.open(src) as source, rasterio.open(dest) as window:
        assert source.transform.a == window.transform.a
        assert source.transform.e == window.transform.e
        assert source.crs == window.crs
        x, y = window.xy(0, 0, offset="center")
        src_row, src_col = source.index(x, y)
        assert window.read(1)[0, 0] == source.read(1)[src_row, src_col]


def test_output_layer_identity_is_unique_per_run():
    catalog_id, layer_key = layer_identity("run_abc123def456", "example-plugin", "parcel_profile")
    assert catalog_id.startswith("plugin-")
    assert len(catalog_id) <= 64
    assert "parcel_profile" in catalog_id
    assert layer_key == "plugin:example-plugin:parcel_profile:run_abc123def456"
    other, _key = layer_identity("run_zzz123def456", "example-plugin", "parcel_profile")
    assert other != catalog_id


def test_field_descriptions_become_aliases():
    docs = field_docs(
        {
            "fields": {
                "parcel_profile": [
                    {"name": "canopy_mean_100m", "type": "number", "description": "Mean canopy within 100 m."}
                ]
            }
        },
        "parcel_profile",
    )
    aliases, descriptions = aliases_from_docs(docs)
    assert aliases["canopy_mean_100m"] == "Mean canopy within 100 m."
    assert descriptions["canopy_mean_100m"] == "Mean canopy within 100 m."


def test_mixed_polygon_layers_are_ingested_and_tables_are_not():
    assert include_output_layer("MultiPolygon", feature_count=2) is True
    assert include_output_layer("none") is False
    assert include_output_layer("") is False
    assert include_output_layer("unknown", feature_count=0, sample_has_geometry=False) is False
    assert include_output_layer("unknown", feature_count=2, sample_has_geometry=True) is True
    assert include_output_layer("unknown", feature_count=2, sample_has_geometry=False) is False


def test_a_summaries_only_run_does_not_require_the_main_layer():
    present = {"hex_summary", "run_report"}
    assert layers_produced(["parcel_profile", "hex_summary"], present) == ["hex_summary"]
    assert layers_produced(["hex_summary"], present) == ["hex_summary"]


def test_empty_vector_keeps_fields_and_crs(tmp_path: Path):
    import pyogrio

    dest = tmp_path / "empty.gpkg"
    write_empty_vector(dest, ["FHSZ_Description", "Name"], "MultiPolygon")
    info = pyogrio.read_info(dest, layer="data")
    assert int(info["features"]) == 0
    assert info["crs"] is not None
    assert "FHSZ_Description" in list(info["fields"])
    assert "Name" in list(info["fields"])
    assert info["geometry_type"] == "MultiPolygon"
