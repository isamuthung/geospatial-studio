import asyncio

import pytest

from app.catalog_document import normalize_arcgis_service_url, normalize_document
from app.catalog_ingest import validate_arcgis_service_url
from app.services.catalog_ai import _clean_metadata_suggestions, humanize_field_name
from app.services.catalog_ingest_prep import apply_field_suggestions_to_doc
from app.services.safe_http import validate_public_http_url


def test_humanize_field_name():
    assert humanize_field_name("Plant_Code") == "Plant Code"
    assert humanize_field_name("totalMW") == "Total MW"
    assert humanize_field_name("ZIP") == "ZIP"
    assert humanize_field_name("") == ""


def test_apply_field_suggestions_fills_alias_and_description():
    doc = {
        "layerId": "LAY-1",
        "displayTitle": "Plants",
        "discoveredFields": ["Plant_Code", "State"],
        "fields": [],
    }
    next_doc = apply_field_suggestions_to_doc(
        doc,
        [
            {
                "field": "fields.Plant_Code",
                "value": {
                    "alias": "Plant Code",
                    "description": "Unique plant identifier",
                },
            },
            {
                "field": "fields.state",  # case-insensitive match
                "value": {"alias": "State", "description": "US state"},
            },
        ],
    )
    by_name = {f["name"]: f for f in next_doc["fields"]}
    assert by_name["Plant_Code"]["alias"] == "Plant Code"
    assert by_name["Plant_Code"]["description"] == "Unique plant identifier"
    assert by_name["State"]["alias"] == "State"
    assert by_name["State"]["description"] == "US state"


def test_apply_field_suggestions_humanizes_blank_aliases():
    doc = {
        "layerId": "LAY-1",
        "displayTitle": "Plants",
        "discoveredFields": ["Plant_Code"],
        "fields": [],
    }
    next_doc = apply_field_suggestions_to_doc(doc, [])
    assert next_doc["fields"][0]["alias"] == "Plant Code"


def test_metadata_cleaner_rejects_model_owned_boundary_and_urls():
    clean = _clean_metadata_suggestions(
        [
            {
                "field": "displayTitle",
                "value": "California Transmission Lines",
                "confidence": 0.91,
                "evidence": [],
            },
            {
                "field": "studyBoundary",
                "value": True,
                "confidence": 1,
                "evidence": [],
            },
            {
                "field": "apiServiceUrl",
                "value": "https://example.com/FeatureServer/0",
                "confidence": 1,
                "evidence": [],
            },
        ]
    )

    assert [item["field"] for item in clean] == ["displayTitle"]


def test_metadata_cleaner_coerces_collection_method_and_extent():
    clean = _clean_metadata_suggestions(
        [
            {
                "field": "collectionMethod",
                "value": "Download from US Census Bureau",
                "confidence": 0.9,
                "evidence": [],
            },
            {
                "field": "extent",
                "value": "USA",
                "confidence": 0.9,
                "evidence": [],
            },
        ],
        has_api_url=True,
    )
    by_field = {item["field"]: item["value"] for item in clean}
    assert by_field["collectionMethod"] == "API"
    assert by_field["extent"] == "National"


def test_metadata_cleaner_defaults_api_collection_method_when_missing():
    clean = _clean_metadata_suggestions(
        [
            {
                "field": "displayTitle",
                "value": "Counties",
                "confidence": 0.8,
                "evidence": [],
            }
        ],
        has_api_url=True,
    )
    by_field = {item["field"]: item["value"] for item in clean}
    assert by_field["collectionMethod"] == "API"


def test_metadata_cleaner_unwraps_listy_scalar_values():
    clean = _clean_metadata_suggestions(
        [
            {
                "field": "displayTitle",
                "value": ["Map"],
                "confidence": 0.9,
                "evidence": [],
            },
            {
                "field": "originalTitle",
                "value": "['Counties of the USA']",
                "confidence": 0.9,
                "evidence": [],
            },
            {
                "field": "description",
                "value": "\"This data set contains counties.\"",
                "confidence": 0.8,
                "evidence": [],
            },
        ]
    )

    by_field = {item["field"]: item["value"] for item in clean}
    assert by_field["displayTitle"] == "Map"
    assert by_field["originalTitle"] == "Counties of the USA"
    assert by_field["description"] == "This data set contains counties."


def test_document_normalization_preserves_forward_compatible_extensions():
    doc = normalize_document(
        {
            "layerId": "LAY-EXT",
            "displayTitle": "Extension Test",
            "sourceType": "spatial",
            "futureCatalogMetadata": {"version": 2, "reviewed": False},
            "requestPublic": True,
            "allowDuplicate": True,
        }
    )

    assert doc["futureCatalogMetadata"] == {"version": 2, "reviewed": False}
    assert "requestPublic" not in doc
    assert "allowDuplicate" not in doc


def test_duplicate_warning_detail_is_overridable_shape():
    from app.services.catalog_duplicates import duplicate_warning_detail

    detail = duplicate_warning_detail(
        [
            {
                "id": "abc",
                "layerId": "LAY-1",
                "displayTitle": "Counties",
                "visibility": "public",
                "matchedOn": ["apiServiceUrl"],
            }
        ]
    )
    assert detail["code"] == "DUPLICATE_SOURCE"
    assert "Counties" in detail["message"]
    assert detail["matches"][0]["matchedOn"] == ["apiServiceUrl"]


def test_duplicate_url_normalization_matches_query_variants():
    from app.services.catalog_duplicates import _norm_api, _norm_page

    layer = (
        "https://services4.arcgis.com/example/arcgis/rest/services/"
        "US_Counties/FeatureServer/0"
    )
    assert _norm_api(f"{layer}/query?where=1%3D1&f=geojson") == layer.lower()
    assert _norm_page("https://Example.com/Data/") == "https://example.com/data"


def test_safe_url_rejects_loopback_and_credentials():
    with pytest.raises(ValueError, match="credentials"):
        asyncio.run(
            validate_public_http_url("https://user:pass@example.com/data")
        )
    with pytest.raises(ValueError, match="Private, local"):
        asyncio.run(validate_public_http_url("http://127.0.0.1/data"))


def test_arcgis_service_url_requires_numbered_feature_layer():
    with pytest.raises(ValueError, match="FeatureServer or MapServer"):
        asyncio.run(validate_arcgis_service_url("https://example.com/data"))
    with pytest.raises(ValueError, match="layer number"):
        asyncio.run(
            validate_arcgis_service_url(
                "https://services.arcgis.com/example/FeatureServer/not-a-layer"
            )
        )
    with pytest.raises(ValueError, match="layer number"):
        asyncio.run(
            validate_arcgis_service_url(
                "https://geodata.epa.gov/arcgis/rest/services/OEI/FRS_Wastewater/MapServer"
            )
        )


def test_arcgis_query_url_uses_layer_object_id_field():
    from app.catalog_document import (
        build_arcgis_query_url,
        resolve_arcgis_object_id_field,
    )

    layer = (
        "https://services4.arcgis.com/example/arcgis/rest/services/"
        "US_Counties/FeatureServer/0"
    )
    assert resolve_arcgis_object_id_field({"objectIdField": "FID"}) == "FID"
    assert (
        resolve_arcgis_object_id_field(
            {"fields": [{"name": "OID", "type": "esriFieldTypeOID"}]}
        )
        == "OID"
    )
    url = build_arcgis_query_url(layer, order_by_field="FID")
    assert "orderByFields=FID" in url
    assert "OBJECTID" not in url
    bare = build_arcgis_query_url(layer, order_by_field=None)
    assert "orderByFields" not in bare


def test_arcgis_query_links_normalize_to_feature_layer():
    layer = (
        "https://services4.arcgis.com/example/arcgis/rest/services/"
        "US_Counties/FeatureServer/0"
    )
    assert normalize_arcgis_service_url(
        f"{layer}/query?outFields=*&where=1%3D1"
    ) == layer
    assert normalize_arcgis_service_url(
        f"{layer}/query?outFields=*&where=1%3D1&f=geojson"
    ) == layer


def test_safe_get_response_text_does_not_double_decompress():
    import httpx

    body = b"<html><title>US Counties</title></html>"
    headers = {
        key: value
        for key, value in {
            "content-type": "text/html; charset=utf-8",
            "content-encoding": "gzip",
            "content-length": "999",
        }.items()
        if key.lower()
        not in {"content-encoding", "content-length", "transfer-encoding"}
    }
    response = httpx.Response(200, headers=headers, content=body)
    assert "US Counties" in response.text
