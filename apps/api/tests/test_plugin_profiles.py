"""Any-slot profiles: prefix rules, the job entry, and a fallback when suggest is absent."""

from app.plugins.form import build_job_request, form_issues
from app.plugins.manifest import parse_manifest
from app.plugins.profiles import derive_prefix, propose_prefix
from tests.test_plugin_manifest import _manifest


def _any_manifest():
    payload = _manifest()
    payload["inputs"].append(
        {
            "key": "layers",
            "label": "Layers",
            "kind": "any",
            "multiple": True,
            "required": False,
            "geometry": None,
            "field_roles": [],
            "reserved_prefixes": ["bldg"],
            "profiles": [
                {
                    "id": "elevation",
                    "label": "Elevation",
                    "accepts": ["raster_continuous"],
                    "fallback_for": [],
                    "default_prefix": "elev",
                    "parameters": [
                        {"key": "at_point", "label": "At point", "type": "boolean", "default": True}
                    ],
                },
                {
                    "id": "continuous_raster",
                    "label": "Continuous raster",
                    "accepts": ["raster_continuous"],
                    "fallback_for": ["raster_continuous"],
                    "parameters": [],
                },
                {
                    "id": "polygons",
                    "label": "Polygons",
                    "accepts": ["polygon"],
                    "fallback_for": ["polygon"],
                    "field_roles": [
                        {"key": "name", "label": "Name", "type": "string", "required": False, "suggest": ["NAME"]}
                    ],
                    "parameters": [],
                },
            ],
        }
    )
    return parse_manifest(payload)


def test_prefix_comes_from_the_layer_name_and_stays_unique():
    assert derive_prefix("Tree Canopy.tif", set()) == "tree_canopy_tif"
    assert derive_prefix("123 Elevation", set()) == "elevation"
    taken = {"elev", "bldg"}
    assert propose_prefix("Elevation", "elev", taken) == "elevation"
    assert propose_prefix("Elevation", "bldg", taken) != "bldg"
    second = derive_prefix("tree canopy", {"tree_canopy"})
    assert second.startswith("tree_canopy") and second != "tree_canopy"


def test_any_slot_entry_carries_profile_prefix_and_options():
    manifest = _any_manifest()
    body = build_job_request(
        manifest,
        {
            "slots": {
                "parcels": [
                    {
                        "sourceKind": "project_layer",
                        "sourceId": "parcels",
                        "fieldMap": {"parcel_id": "APN"},
                        "valueMap": {},
                    }
                ],
                "layers": [
                    {
                        "sourceKind": "project_layer",
                        "sourceId": "dem",
                        "layerKind": "raster",
                        "profile": "elevation",
                        "prefix": "elev",
                        "options": {"at_point": False, "hidden": 1},
                        "fieldMap": {},
                        "valueMap": {},
                    }
                ],
            },
            "parameters": {},
        },
        names={"project_layer:dem": "elevation.tif"},
    )
    entry = body["inputs"]["layers"][0]
    assert entry["path"].endswith("/layers/0.tif")
    assert entry["layer"] is None
    assert entry["profile"] == "elevation"
    assert entry["prefix"] == "elev"
    assert entry["options"] == {"at_point": False}
    assert entry["source"]["platform_layer_id"] == "dem"
    assert entry["source"]["name"] == "elevation.tif"


def test_a_duplicate_or_reserved_prefix_blocks_the_run():
    manifest = _any_manifest()
    config = {
        "slots": {
            "parcels": [
                {"sourceKind": "project_layer", "sourceId": "parcels", "fieldMap": {"parcel_id": "APN"}, "valueMap": {}}
            ],
            "layers": [
                {
                    "sourceKind": "project_layer",
                    "sourceId": "a",
                    "layerKind": "raster",
                    "profile": "elevation",
                    "prefix": "bldg",
                    "fieldMap": {},
                    "valueMap": {},
                }
            ],
        },
        "parameters": {},
    }
    messages = form_issues(manifest, config, known_fields={"project_layer:parcels": {"APN"}})
    assert any("prefix" in message for message in messages)
