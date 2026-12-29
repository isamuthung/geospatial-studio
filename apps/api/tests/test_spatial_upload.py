"""Spatial upload conversion (GeoPackage / Shapefile ZIP)."""

import io
import json
import zipfile
from datetime import datetime

import pytest

from app.catalog_ingest import (
    _layer_feature_count,
    _pick_file_gdb_layer_name,
    _read_spatial_upload_sync,
    _require_features_with_geometry,
    file_gdb_zip_members,
    json_safe,
    sanitize_feature_properties,
    zip_contains_file_gdb,
)


def test_gdb_folder_in_zip_names():
    from app.catalog_ingest import _gdb_folder_in_zip

    assert _gdb_folder_in_zip(["LACounty_Parcels.gdb/gdb"]) == "LACounty_Parcels.gdb"
    assert _gdb_folder_in_zip(["notes.txt"]) is None


def test_page_to_wkb_rows_reprojects_state_plane():
    import geopandas as gpd
    import shapely
    from shapely.geometry import Point

    from app.catalog_ingest import _page_to_wkb_rows

    frame = gpd.GeoDataFrame(
        {"AIN": ["1"]},
        geometry=[Point(6513350, 1847000)],
        crs="EPSG:2229",
    )
    rows = _page_to_wkb_rows(frame)
    assert len(rows) == 1
    geom = shapely.from_wkb(rows[0][0])
    assert -120 < geom.x < -117
    assert 33 < geom.y < 35
    assert rows[0][1]["AIN"] == "1"


def test_layer_feature_count_missing_path():
    assert _layer_feature_count("C:/definitely/missing/layer.gpkg") is None


def test_load_features_does_not_use_remote_byte_cap_for_local_files():
    """Expanded GeoJSON from FileGDB / shapefile / GeoJSON can exceed the download cap.

    catalog_remote_max_bytes is for ArcGIS fetches and non-admin uploads.
    Admin Catalog file uploads use a separate 3 GiB ceiling.
    """
    from app.config import get_settings

    settings = get_settings()
    assert settings.catalog_remote_max_bytes == 1_073_741_824
    assert settings.catalog_admin_upload_max_bytes == 3 * 1_073_741_824
    # Expanded geometry can exceed the upload cap; feature count is the gate.
    assert settings.hosted_geojson_max_features >= 1_000_000
    assert settings.geojson_feature_cap >= 3_000_000


def test_upload_limit_message_labels_gib_caps_as_gb():
    from app.services.catalog_ingest_prep import spatial_upload_limit_message

    assert (
        spatial_upload_limit_message(1_073_741_824)
        == "Spatial upload exceeds the 1 GB limit"
    )
    assert (
        spatial_upload_limit_message(3 * 1_073_741_824)
        == "Spatial upload exceeds the 3 GB limit"
    )
    assert "512 MB" in spatial_upload_limit_message(512 * 1024 * 1024)


def test_empty_upload_rejected():
    with pytest.raises(ValueError, match="empty"):
        _read_spatial_upload_sync(b"", filename="x.gpkg")


def test_bare_gdb_folder_upload_rejected():
    with pytest.raises(ValueError, match="folder"):
        _read_spatial_upload_sync(b"not-a-zip", filename="Counties.gdb")


def test_pick_file_gdb_layer_skips_attach_tables():
    class _Fake:
        columns = ["name", "geometry_type"]

        def __getitem__(self, key):
            if key == "name":
                return _Col(["Counties__ATTACH", "Counties"])
            return _Col(["None", "Polygon"])

    class _Col:
        def __init__(self, values):
            self._values = values

        def tolist(self):
            return self._values

    assert _pick_file_gdb_layer_name(_Fake()) == "Counties"


def test_pick_file_gdb_layer_prefers_largest_when_path_given(monkeypatch):
    class _Fake:
        columns = ["name", "geometry_type"]

        def __getitem__(self, key):
            if key == "name":
                return _Col(["small", "large"])
            return _Col(["Polygon", "Polygon"])

    class _Col:
        def __init__(self, values):
            self._values = values

        def tolist(self):
            return self._values

    def fake_count(_path, name):
        return {"small": 10, "large": 999}.get(name)

    monkeypatch.setattr("app.catalog_ingest._layer_feature_count", fake_count)
    assert _pick_file_gdb_layer_name(_Fake(), gdb_path="C:/x.gdb") == "large"
    assert _pick_file_gdb_layer_name(_Fake()) == "small"


def test_pick_file_gdb_layer_skips_empty_and_raster_tables(monkeypatch):
    class _Fake:
        columns = ["name", "geometry_type"]

        def __getitem__(self, key):
            if key == "name":
                return _Col(["fras_aux_WUI_NUM", "fras_ras_WUI_NUM", "WUI"])
            return _Col(["None", "None", "Polygon"])

    class _Col:
        def __init__(self, values):
            self._values = values

        def tolist(self):
            return self._values

    def fake_count(_path, name):
        return {"fras_aux_WUI_NUM": 0, "fras_ras_WUI_NUM": 0, "WUI": 18402}.get(name)

    monkeypatch.setattr("app.catalog_ingest._layer_feature_count", fake_count)
    assert _pick_file_gdb_layer_name(_Fake(), gdb_path="C:/wui.gdb") == "WUI"


def test_pick_file_gdb_layer_skips_fras_even_with_geometry(monkeypatch):
    class _Fake:
        columns = ["name", "geometry_type"]

        def __getitem__(self, key):
            if key == "name":
                return _Col(["fras_aux_WUI_NUM", "fras_ras_WUI_NUM"])
            return _Col(["Polygon", "Polygon"])

    class _Col:
        def __init__(self, values):
            self._values = values

        def tolist(self):
            return self._values

    monkeypatch.setattr(
        "app.catalog_ingest._layer_feature_count", lambda *_a, **_k: 0
    )
    assert _pick_file_gdb_layer_name(_Fake(), gdb_path="C:/wui.gdb") is None


def test_pick_file_gdb_layer_raster_only_is_none(monkeypatch):
    class _Fake:
        columns = ["name", "geometry_type"]

        def __getitem__(self, key):
            if key == "name":
                return _Col(["fras_aux_WUI_NUM", "fras_ras_WUI_NUM"])
            return _Col(["None", "None"])

    class _Col:
        def __init__(self, values):
            self._values = values

        def tolist(self):
            return self._values

    monkeypatch.setattr(
        "app.catalog_ingest._layer_feature_count", lambda *_a, **_k: 0
    )
    assert _pick_file_gdb_layer_name(_Fake(), gdb_path="C:/wui.gdb") is None


def test_empty_feature_collection_is_rejected():
    with pytest.raises(ValueError, match="no features with geometry"):
        _require_features_with_geometry({"type": "FeatureCollection", "features": []})
    with pytest.raises(ValueError, match="no features with geometry"):
        _require_features_with_geometry(
            {
                "type": "FeatureCollection",
                "features": [
                    {"type": "Feature", "geometry": None, "properties": {}}
                ],
            }
        )


def test_mixed_esri_zip_prefers_gdb_and_skips_locks():
    names = [
        "FHSZSRA_23_3.shp",
        "FHSZSRA_23_3.dbf",
        "FHSZSRA_23_3.lyrx",
        "FHSZSRA_23_3.gdb/",
        "FHSZSRA_23_3.gdb/gdb",
        "FHSZSRA_23_3.gdb/a00000009.gdbtable",
        "FHSZSRA_23_3.gdb/FHSZSRA_23_3.FRP65952.sr.lock",
    ]
    assert zip_contains_file_gdb(names)
    members = file_gdb_zip_members(names)
    assert "FHSZSRA_23_3.gdb/a00000009.gdbtable" in members
    assert "FHSZSRA_23_3.gdb/gdb" in members
    assert not any(n.endswith(".shp") for n in members)
    assert not any(n.endswith(".lock") for n in members)


def test_shapefile_only_zip_is_not_treated_as_gdb():
    names = ["counties.shp", "counties.dbf", "counties.shx", "counties.prj"]
    assert not zip_contains_file_gdb(names)
    assert file_gdb_zip_members(names) == []


def test_zip_without_shp_gives_clear_error():
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("readme.txt", "no spatial data here")
    with pytest.raises(ValueError, match="Shapefile|File Geodatabase"):
        _read_spatial_upload_sync(buf.getvalue(), filename="bundle.zip")


def test_geojson_upload_reports_feature_progress():
    payload = {
        "type": "FeatureCollection",
        "features": [
            {
                "type": "Feature",
                "properties": {"name": "A"},
                "geometry": {"type": "Point", "coordinates": [-122.4, 37.8]},
            }
        ],
    }
    seen: list[dict] = []
    out = _read_spatial_upload_sync(
        json.dumps(payload).encode("utf-8"),
        filename="layer.geojson",
        on_progress=lambda **kwargs: seen.append(kwargs),
    )
    assert len(out["features"]) == 1
    assert any("GeoJSON" in str(row.get("message") or "") for row in seen)
    assert any(row.get("fetched") == 1 for row in seen)


def test_geojson_upload_bytes_are_accepted():
    payload = {
        "type": "FeatureCollection",
        "features": [
            {
                "type": "Feature",
                "properties": {"name": "A"},
                "geometry": {"type": "Point", "coordinates": [-122.4, 37.8]},
            }
        ],
    }
    raw = json.dumps(payload).encode("utf-8")
    out = _read_spatial_upload_sync(raw, filename="layer.geojson")
    assert out["type"] == "FeatureCollection"
    assert len(out["features"]) == 1
    assert out["features"][0]["properties"]["name"] == "A"


def test_json_safe_converts_timestamps_and_nats():
    ts = datetime(2024, 6, 15, 12, 30, 0)
    assert json_safe(ts) == "2024-06-15T12:30:00"
    assert json_safe(float("nan")) is None
    try:
        import pandas as pd

        assert json_safe(pd.Timestamp("2024-01-02")) == "2024-01-02T00:00:00"
        assert json_safe(pd.NaT) is None
    except ImportError:
        pytest.skip("pandas not installed")


def test_sanitize_feature_properties_is_json_dumps_safe():
    try:
        import pandas as pd
    except ImportError:
        pytest.skip("pandas not installed")
    props = sanitize_feature_properties(
        {
            "ID": 1,
            "SOURCEDATE": pd.Timestamp("2023-05-01"),
            "VAL_DATE": pd.NaT,
            "NAME": "Line A",
        }
    )
    encoded = json.dumps(props)
    assert "2023-05-01" in encoded
    assert "null" in encoded
    assert "Line A" in encoded
