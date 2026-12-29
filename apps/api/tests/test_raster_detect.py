"""Raster detect (PR 1) — refuse grids before the vector convert worker."""

import io
import zipfile

import pytest

from app.catalog_document import normalize_document
from app.catalog_ingest import _read_spatial_upload_sync
from app.catalog_serialize import catalog_coverage_kind, catalog_hides_failed_empty
from app.services.raster_detect import (
    RASTER_INGEST_NOT_READY,
    RasterIngestNotReady,
    filename_looks_like_raster,
    pending_looks_like_raster,
    refuse_raster_upload,
    zip_names_look_like_raster_only,
    zip_raster_dominates_shapefile,
)


def test_filename_looks_like_raster():
    assert filename_looks_like_raster("WUI.tif") is True
    assert filename_looks_like_raster("cover.tiff") is True
    assert filename_looks_like_raster("counties.gdb.zip") is False
    assert filename_looks_like_raster("points.csv") is False


def test_zip_names_fras_without_shapefile_is_raster_only():
    names = [
        "Wildland Urban Interface 2025.gdb/a00000001.gdbtable",
        "Wildland Urban Interface 2025.gdb/fras_ras_WUI_NUM",
    ]
    assert zip_names_look_like_raster_only(names) is True


def test_zip_names_mixed_shapefile_is_not_raster_only():
    names = [
        "package.gdb/fras_ras_WUI_NUM",
        "package.shp",
        "package.dbf",
    ]
    assert zip_names_look_like_raster_only(names) is False


def test_refuse_geotiff_magic():
    with pytest.raises(RasterIngestNotReady, match="Could Not Be Opened"):
        refuse_raster_upload(filename="grid.bin", data=b"II*\x00" + b"\x00" * 8)


def test_geotiff_upload_never_enters_vector_convert():
    payload = b"II*\x00" + b"\x00" * 64
    with pytest.raises(RasterIngestNotReady, match="Could Not Be Opened"):
        _read_spatial_upload_sync(payload, filename="wui.tif")


def test_fras_zip_never_enters_vector_convert():
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("WUI.gdb/fras_ras_WUI_NUM", b"not-a-real-gdb")
        zf.writestr("WUI.gdb/a00000001.gdbtable", b"x")
    with pytest.raises(RasterIngestNotReady, match="Could Not Be Opened"):
        _read_spatial_upload_sync(buf.getvalue(), filename="WUI.gdb.zip")


def test_pending_raster_gdb_finds_fras_inside_table(tmp_path):
    path = tmp_path / "WUI.gdb.zip"
    with zipfile.ZipFile(path, "w") as zf:
        zf.writestr("WUI25_1.gdb/a00000001.gdbtable", b"xxxxfras_ras_WUI_NUMyyyy")
        zf.writestr("WUI25_1.gdb/a00000001.gdbtablx", b"idx")
    assert pending_looks_like_raster(path, "WUI.gdb.zip") is True


def test_landfire_style_zip_is_raster_not_the_outline(tmp_path):
    path = tmp_path / "LF2025_FBFM40.zip"
    with zipfile.ZipFile(path, "w", compression=zipfile.ZIP_STORED) as zf:
        zf.writestr("Tif/LF2025_FBFM40.tif", b"\x00" * (8 * 1024 * 1024))
        zf.writestr("Tif/LF2025_FBFM40.tif.ovr", b"\x00" * 64)
        zf.writestr("Spatial_Metadata/su_0k.shp", b"\x00" * 128)
        zf.writestr("Spatial_Metadata/su_0k.dbf", b"\x00" * 64)
        zf.writestr("CSV_Data/LF2025_FBFM40.csv", b"VALUE,FBFM40\n1,NB\n")
    assert zip_raster_dominates_shapefile(path) is True
    assert pending_looks_like_raster(path, path.name) is True
    with pytest.raises(RasterIngestNotReady):
        _read_spatial_upload_sync(path.read_bytes(), filename=path.name)


def test_shapefile_larger_than_preview_tif_stays_vector(tmp_path):
    path = tmp_path / "parcels.zip"
    with zipfile.ZipFile(path, "w") as zf:
        zf.writestr("preview.tif", b"II*\x00" + b"\x00" * 32)
        zf.writestr("parcels.shp", b"\x00" * 4096)
        zf.writestr("parcels.dbf", b"\x00" * 256)
    assert zip_raster_dominates_shapefile(path) is False
    assert pending_looks_like_raster(path, path.name) is False


def test_failed_raster_row_is_hidden_from_catalog():
    dead = type(
        "Src",
        (),
        {
            "id": None,
            "ingest_status": "error",
            "feature_count": 0,
            "document": {"coverageKind": "raster"},
        },
    )()
    vector_dead = type(
        "Src",
        (),
        {
            "id": None,
            "ingest_status": "error",
            "feature_count": 0,
            "document": {},
        },
    )()
    assert catalog_coverage_kind(dead) == "raster"
    assert catalog_hides_failed_empty(dead) is True
    assert catalog_hides_failed_empty(vector_dead) is True


def test_normalize_document_keeps_coverage_kind():
    doc = normalize_document(
        {
            "layerId": "PRIV-TEST",
            "displayTitle": "WUI FRAS",
            "sourceType": "spatial",
            "coverageKind": "raster",
        }
    )
    assert doc["coverageKind"] == "raster"
    assert "Could Not Be Opened For Catalog Ingest" in RASTER_INGEST_NOT_READY
