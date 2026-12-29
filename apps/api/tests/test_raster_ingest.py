"""Raster catalog ingest (PR 2) — COG convert, inspect rows, detect routing."""

import zipfile
from pathlib import Path

import pytest

from app.services.raster_detect import RasterIngestNotReady, pending_looks_like_raster
from app.services.raster_ingest import (
    build_cog_from_path,
    extract_geotiff_member,
    materialize_raster_input,
    raster_artifact_key,
    raster_has_pixel_signal,
    raster_inspect_rows,
    standalone_geotiff_members,
)
from app.services.catalog_ingest_prep import _pending_filename_allowed
from app.lifecycle_errors import RASTER_MAP_NOT_READY


def test_pending_filename_allows_geotiff():
    assert _pending_filename_allowed("WUI.tif") is True
    assert _pending_filename_allowed("cover.tiff") is True
    assert _pending_filename_allowed("grid.img") is True
    assert _pending_filename_allowed("counties.gdb.zip") is True
    assert _pending_filename_allowed("notes.pdf") is False


def test_pending_looks_like_raster_geotiff(tmp_path: Path):
    path = tmp_path / "wui.tif"
    path.write_bytes(b"II*\x00" + b"\x00" * 16)
    assert pending_looks_like_raster(path, "wui.tif") is True


def test_pending_looks_like_raster_geojson(tmp_path: Path):
    path = tmp_path / "counties.geojson"
    path.write_text('{"type":"FeatureCollection","features":[]}')
    assert pending_looks_like_raster(path, "counties.geojson") is False


def test_pending_looks_like_raster_fras_zip(tmp_path: Path):
    path = tmp_path / "WUI.gdb.zip"
    with zipfile.ZipFile(path, "w") as zf:
        zf.writestr("WUI.gdb/fras_ras_WUI_NUM", b"x")
        zf.writestr("WUI.gdb/a00000001.gdbtable", b"x")
    assert pending_looks_like_raster(path, "WUI.gdb.zip") is True


def test_standalone_geotiffs_skip_file_gdb_and_single_grid(tmp_path: Path):
    gdb_zip = tmp_path / "veg.zip"
    with zipfile.ZipFile(gdb_zip, "w") as zf:
        zf.writestr("fveg.gdb/a00000001.gdbtable", b"x")
        zf.writestr("fveg.gdb/fras_ras_fveg", b"x")
    assert standalone_geotiff_members(gdb_zip) == []

    one = tmp_path / "one.zip"
    with zipfile.ZipFile(one, "w") as zf:
        zf.writestr("CA/Only.tif", b"II*\x00")
    assert standalone_geotiff_members(one) == []

    many = tmp_path / "risk.zip"
    with zipfile.ZipFile(many, "w") as zf:
        zf.writestr("CA/Small.tif", b"II")
        zf.writestr("CA/Large.tif", b"II*\x00extra")
        zf.writestr("nested/other.zip", b"PK")
    assert [name for name, _size in standalone_geotiff_members(many)] == [
        "CA/Large.tif",
        "CA/Small.tif",
    ]
    dest = tmp_path / "out"
    written = extract_geotiff_member(many, "CA/Large.tif", dest)
    assert written.name == "Large.tif"
    assert written.read_bytes().startswith(b"II*")


def test_materialize_zip_picks_tif(tmp_path: Path):
    archive = tmp_path / "pack.zip"
    with zipfile.ZipFile(archive, "w") as zf:
        zf.writestr("nested/cover.tif", b"II*\x00" + b"\x00" * 8)
    found, tmp = materialize_raster_input(archive, "pack.zip")
    try:
        assert found.name == "cover.tif"
    finally:
        if tmp is not None:
            tmp.cleanup()


def test_materialize_zip_picks_largest_tif(tmp_path: Path):
    archive = tmp_path / "pack.zip"
    with zipfile.ZipFile(archive, "w") as zf:
        zf.writestr("a_small.tif", b"II*\x00" + b"\x00" * 8)
        zf.writestr("b_fuel.tif", b"II*\x00" + b"\x00" * 64)
    found, tmp = materialize_raster_input(archive, "pack.zip")
    try:
        assert found is not None
        assert found.name == "b_fuel.tif"
    finally:
        if tmp is not None:
            tmp.cleanup()


def test_materialize_zip_prefers_gdb_over_aux_tif(tmp_path: Path):
    archive = tmp_path / "wui.zip"
    with zipfile.ZipFile(archive, "w") as zf:
        zf.writestr("preview.tif", b"II*\x00" + b"\x00" * 8)
        zf.writestr("WUI.gdb/a00000001.gdbtable", b"x")
        zf.writestr("WUI.gdb/fras_ras_WUI_NUM", b"x")
    found, tmp = materialize_raster_input(archive, "wui.zip")
    try:
        assert found.suffix.lower() == ".gdb"
    finally:
        if tmp is not None:
            tmp.cleanup()


def test_raster_inspect_rows():
    columns, rows = raster_inspect_rows(
        {
            "raster": {
                "width": 100,
                "height": 50,
                "bandCount": 1,
                "crs": "EPSG:3310",
                "bytes": 2048,
            }
        }
    )
    assert columns == ["Property", "Value"]
    by_prop = {row["Property"]: row["Value"] for row in rows}
    assert by_prop["Coverage"] == "Raster"
    assert "100" in by_prop["Grid Size"]
    assert by_prop["Bands"] == "1"
    assert by_prop["CRS"] == "EPSG:3310"


def test_raster_artifact_key_shape():
    assert raster_artifact_key("abc") == "catalog-rasters/abc/coverage.tif"


def test_raster_map_not_ready_code():
    assert RASTER_MAP_NOT_READY == "RASTER_MAP_NOT_READY"


def test_build_cog_requires_rasterio(tmp_path: Path):
    try:
        import rasterio  # noqa: F401
    except ImportError:
        with pytest.raises(RasterIngestNotReady, match="rasterio"):
            build_cog_from_path(tmp_path / "missing.tif", tmp_path / "out.tif")
        return
    pytest.skip("rasterio is installed on this API")


def test_build_cog_tiny_geotiff(tmp_path: Path):
    rasterio = pytest.importorskip("rasterio")
    numpy = pytest.importorskip("numpy")
    from rasterio.transform import from_origin

    src = tmp_path / "in.tif"
    dst = tmp_path / "out.tif"
    with rasterio.open(
        src,
        "w",
        driver="GTiff",
        height=32,
        width=32,
        count=1,
        dtype="uint8",
        crs="EPSG:4326",
        transform=from_origin(-120, 38, 0.01, 0.01),
    ) as ds:
        ds.write(numpy.ones((32, 32), dtype="uint8"), 1)
    meta = build_cog_from_path(src, dst)
    assert dst.is_file() and dst.stat().st_size > 0
    assert meta["width"] == 32
    assert meta["height"] == 32
    assert meta["bandCount"] == 1
    assert meta["bounds"] is not None
    with rasterio.open(dst) as check:
        assert raster_has_pixel_signal(check) is True


def test_build_cog_rejects_all_zero_grid(tmp_path: Path):
    rasterio = pytest.importorskip("rasterio")
    numpy = pytest.importorskip("numpy")
    from rasterio.transform import from_origin

    src = tmp_path / "empty.tif"
    dst = tmp_path / "out.tif"
    with rasterio.open(
        src,
        "w",
        driver="GTiff",
        height=32,
        width=32,
        count=1,
        dtype="uint8",
        crs="EPSG:4326",
        transform=from_origin(-120, 38, 0.01, 0.01),
    ) as ds:
        ds.write(numpy.zeros((32, 32), dtype="uint8"), 1)
    with pytest.raises(RasterIngestNotReady, match="No Cell Values"):
        build_cog_from_path(src, dst)
