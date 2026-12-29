"""Citations follow a dataset through clips, filters, and buffers. Context rides on every job."""

from types import SimpleNamespace
from uuid import uuid4

import pytest

from app.catalog_document import normalize_document
from app.plugins.form import build_job_request, catalog_ids_from_layers
from app.plugins.manifest import ManifestError, parse_manifest
from app.services.microsoft_buildings import microsoft_buildings_citation
from app.services.source_citation import (
    citation_from_document,
    job_context,
    resolve_layer_citation,
)
from tests.test_plugin_manifest import _manifest


def _source():
    source_id = uuid4()
    source = SimpleNamespace(
        id=source_id,
        display_title="Los Angeles County Parcels",
        created_at=None,
        document={
            "publisher": "LA County",
            "webPage": "https://data.lacounty.gov/documents/parcels/about",
            "dataLastUpdated": "2024",
            "dateDownloaded": "2026-11-20T00:00:00Z",
            "datasetVersion": "2024",
        },
    )
    return source_id, source


def _layer(**kwargs):
    base = dict(
        id="layer",
        catalog_source_id=None,
        dimension="derived",
        layer_key="catalog",
        lineage=None,
        error_message=None,
        display_title="Layer",
    )
    base.update(kwargs)
    return SimpleNamespace(**base)


def test_document_citation_keeps_known_keys_and_a_year_integer():
    citation = citation_from_document(
        {
            "publisher": "MRLC",
            "webPage": "https://www.mrlc.gov/data",
            "dataLastUpdated": "2025-04-01",
            "dateDownloaded": "2026-11-25",
            "datasetVersion": "LF 2025",
        },
        title="NLCD Tree Canopy Cover 2025",
    )
    assert citation == {
        "title": "NLCD Tree Canopy Cover 2025",
        "publisher": "MRLC",
        "year": 2025,
        "version": "LF 2025",
        "url": "https://www.mrlc.gov/data",
        "accessed": "2026-11-25",
    }
    assert citation_from_document({"displayTitle": "Untitled"}) is None or "license" not in (
        citation_from_document({"publisher": "USGS"}) or {}
    )


def test_unknown_citation_is_omitted_and_context_is_optional():
    manifest = parse_manifest(_manifest())
    config = {
        "slots": {
            "parcels": [
                {
                    "sourceKind": "project_layer",
                    "sourceId": "layer-1",
                    "fieldMap": {"parcel_id": "APN"},
                    "valueMap": {},
                }
            ]
        },
        "parameters": {},
    }
    plain = build_job_request(manifest, config, names={"project_layer:layer-1": "Parcels"})
    assert "citation" not in plain["inputs"]["parcels"][0]
    assert "context" not in plain
    cited = build_job_request(
        manifest,
        config,
        names={"project_layer:layer-1": "Parcels"},
        citations={
            "project_layer:layer-1": {
                "title": "Parcels",
                "publisher": "LA County",
                "year": 2024,
            }
        },
        context={
            "project_name": "Big Earth Hackathon",
            "study_area_name": "La Cañada Flintridge",
            "run_label": "Big Earth Hackathon — La Cañada Flintridge",
            "ignored": "no",
        },
    )
    assert cited["inputs"]["parcels"][0]["citation"]["year"] == 2024
    assert cited["context"] == {
        "project_name": "Big Earth Hackathon",
        "study_area_name": "La Cañada Flintridge",
        "run_label": "Big Earth Hackathon — La Cañada Flintridge",
    }
    assert job_context(SimpleNamespace(name="  ", county_name=None), None) == {}


def test_derivations_keep_the_citation_and_drop_the_catalog_id():
    source_id, source = _source()
    parcels = _layer(
        id="parcels",
        catalog_source_id=source_id,
        layer_key="overlap:parcels",
        display_title="Los Angeles County Parcels",
    )
    clip = _layer(
        id="clip",
        layer_key="clip:parcels:city",
        lineage={
            "tool": "clip",
            "sourceLayerId": "parcels",
            "citation": {
                "title": "Los Angeles County Parcels",
                "publisher": "LA County",
                "year": 2024,
                "url": "https://data.lacounty.gov/documents/parcels/about",
                "accessed": "2026-11-20",
                "note": "clipped to study area",
            },
        },
    )
    buffered = _layer(
        id="buffer",
        catalog_source_id=source_id,
        layer_key="derived:Buffer · parcels",
        lineage={"tool": "buffer", "sourceLayerId": "parcels"},
    )
    filtered = _layer(
        id="filtered",
        catalog_source_id=source_id,
        layer_key="filter:parcels",
        lineage={"tool": "filter", "sourceLayerId": "parcels"},
    )
    centroids = _layer(
        id="centroids",
        catalog_source_id=source_id,
        layer_key="filter:parcels",
        error_message='{"sourceGeometry": "polygon", "geometry": "point", "sourceLayerId": "parcels"}',
    )
    buildings = _layer(
        id="buildings",
        catalog_source_id=source_id,
        dimension="service",
        layer_key="service:microsoft-buildings:parcels",
    )
    plugin_result = _layer(
        id="plugin-out",
        catalog_source_id=source_id,
        dimension="plugin",
        layer_key="plugin:example:run",
        lineage={"tool": "plugin"},
    )
    layers = {
        item.id: item
        for item in (parcels, clip, buffered, filtered, centroids, buildings, plugin_result)
    }
    catalogs = {source_id: source}

    direct = resolve_layer_citation(parcels, catalogs, layers)
    assert direct["publisher"] == "LA County"
    assert direct["year"] == 2024
    assert "note" not in direct

    assert resolve_layer_citation(clip, catalogs, layers)["note"] == "clipped to study area"
    assert resolve_layer_citation(buffered, catalogs, layers)["note"] == "buffered"
    assert resolve_layer_citation(filtered, catalogs, layers)["note"] == "filtered"
    assert resolve_layer_citation(centroids, catalogs, layers)["note"] == "filtered"

    chained = _layer(
        id="chain",
        layer_key="derived:Buffer · clip",
        lineage={"tool": "buffer", "sourceLayerId": "clip"},
    )
    layers["chain"] = chained
    assert resolve_layer_citation(chained, catalogs, layers)["note"] == "clipped to study area; buffered"

    buildings_citation = resolve_layer_citation(buildings, catalogs, layers)
    assert buildings_citation["publisher"] == "Microsoft"
    assert buildings_citation["title"] == "Global ML Building Footprints"
    assert buildings_citation["year"] == 2026
    assert buildings_citation["url"] == "https://github.com/microsoft/GlobalMLBuildingFootprints"
    assert "LA County" not in str(buildings_citation)
    assert resolve_layer_citation(plugin_result, catalogs, layers) is None

    ids = catalog_ids_from_layers([parcels, buffered, filtered, centroids, buildings, plugin_result, clip])
    assert ids["project_layer:parcels"] == str(source_id)
    assert ids["project_layer:filtered"] == str(source_id)
    assert "project_layer:buffer" not in ids
    assert "project_layer:centroids" not in ids
    assert "project_layer:buildings" not in ids
    assert "project_layer:plugin-out" not in ids
    assert "project_layer:clip" not in ids


def test_microsoft_release_year_comes_from_the_links_url():
    citation = microsoft_buildings_citation()
    assert citation["year"] == 2026
    assert citation["version"] == "2026-08-13"


def test_manifest_accepts_0_5_and_0_6_and_refuses_a_new_major():
    assert parse_manifest(_manifest(contract_version="0.5.1")).contract_version == "0.5.1"
    assert parse_manifest(_manifest(contract_version="0.6.0")).contract_version == "0.6.0"
    with pytest.raises(ManifestError):
        parse_manifest(_manifest(contract_version="1.0.0"))


def test_catalog_document_stores_license_and_dataset_version():
    doc = normalize_document(
        {
            "layerId": "parcels",
            "displayTitle": "Los Angeles County Parcels",
            "publisher": "LA County",
            "license": "  ",
            "datasetVersion": " 1/3 arc-second ",
        }
    )
    assert doc["license"] is None
    assert doc["datasetVersion"] == "1/3 arc-second"
    assert doc["publisher"] == "LA County"
