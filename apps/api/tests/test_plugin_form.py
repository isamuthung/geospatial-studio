"""Configuration checks stay generic: required slots, roles, values, and parameters."""

from app.plugins.form import (
    build_job_request,
    catalog_ids_from_layers,
    file_pending_report,
    form_issues,
    parse_enum_list,
)
from app.plugins.manifest import parse_manifest
from tests.test_plugin_manifest import _manifest


def _with_category():
    payload = _manifest()
    payload["inputs"].append(
        {
            "key": "zones",
            "label": "Zones",
            "kind": "vector",
            "geometry": "polygon",
            "required": False,
            "field_roles": [
                {
                    "key": "hazard_class",
                    "label": "Hazard class",
                    "type": "category",
                    "required": True,
                    "categories": ["High", "Very High"],
                    "suggest": ["HAZ_CLASS"],
                }
            ],
        }
    )
    payload["parameters"] = [
        {"key": "limit", "label": "Limit", "type": "integer", "default": 1, "min": 0, "max": 10},
        {"key": "mode", "label": "Mode", "type": "enum", "default": "a", "options": ["a", "b"]},
        {"key": "cells", "label": "Cells", "type": "int_list", "default": [1]},
    ]
    return parse_manifest(payload)


def test_required_slot_and_role_block_the_run():
    manifest = parse_manifest(_manifest())
    assert form_issues(manifest, {"slots": {}, "parameters": {}}) == ["Parcels needs a layer."]
    config = {
        "slots": {
            "parcels": [
                {
                    "sourceKind": "project_layer",
                    "sourceId": "layer-1",
                    "fieldMap": {},
                    "valueMap": {},
                }
            ]
        },
        "parameters": {},
    }
    assert form_issues(manifest, config) == ["Parcel ID on Parcels needs a field."]
    fields = {"project_layer:layer-1": {"NAME"}}
    mapped = {
        **config,
        "slots": {
            "parcels": [{**config["slots"]["parcels"][0], "fieldMap": {"parcel_id": "MISSING"}}]
        },
    }
    assert "not on this layer" in form_issues(manifest, mapped, known_fields=fields)[0]


def test_category_values_must_be_mapped_or_ignored():
    manifest = _with_category()
    config = {
        "slots": {
            "parcels": [
                {
                    "sourceKind": "project_layer",
                    "sourceId": "layer-1",
                    "fieldMap": {"parcel_id": "APN"},
                    "valueMap": {},
                }
            ],
            "zones": [
                {
                    "sourceKind": "catalog_source",
                    "sourceId": "src-1",
                    "fieldMap": {"hazard_class": "CLASS"},
                    "valueMap": {"hazard_class": {"VH": "Very High"}},
                }
            ],
        },
        "parameters": {"mode": "nope", "cells": "1, x", "limit": 11},
    }
    issues = form_issues(
        manifest,
        config,
        known_fields={
            "project_layer:layer-1": {"APN"},
            "catalog_source:src-1": {"CLASS"},
        },
        distinct_values={"catalog_source:src-1:CLASS": ["VH", "Low"]},
    )
    assert any("Map each Hazard class" in issue for issue in issues)
    assert any("Mode must be one of the listed choices." == issue for issue in issues)
    assert any("Cells must be whole numbers" in issue for issue in issues)
    assert any("Limit must be at most 10." == issue for issue in issues)

    config["slots"]["zones"][0]["valueMap"] = {
        "hazard_class": {"VH": "Very High", "Low": "__ignore__"}
    }
    config["parameters"] = {"mode": "a", "cells": "1, 2", "limit": 3}
    remaining = form_issues(
        manifest,
        config,
        known_fields={
            "project_layer:layer-1": {"APN"},
            "catalog_source:src-1": {"CLASS"},
        },
        distinct_values={"catalog_source:src-1:CLASS": ["VH", "Low"]},
    )
    assert remaining == []


def test_job_request_uses_relative_forward_slash_paths_and_defaults():
    manifest = parse_manifest(_manifest())
    body = build_job_request(
        manifest,
        {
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
        },
        names={"project_layer:layer-1": "Parcels"},
    )
    assert body["run_id"] == "check_preview"
    entry = body["inputs"]["parcels"][0]
    assert entry["path"] == "check_preview/inputs/parcels/0.gpkg"
    assert "\\" not in entry["path"]
    assert entry["field_map"] == {"parcel_id": "APN"}
    assert entry["source"]["platform_layer_id"] == "layer-1"
    assert entry["source"]["catalog_source_id"] is None
    assert body["parameters"]["hex_resolution"] == 8


def test_job_request_records_catalog_source_for_project_layers():
    manifest = parse_manifest(_manifest())
    body = build_job_request(
        manifest,
        {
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
        },
        names={"project_layer:layer-1": "LANDFIRE 2025 FBFM40 (LA County)"},
        catalog_ids={"project_layer:layer-1": "cat-lf2025"},
    )
    entry = body["inputs"]["parcels"][0]
    assert entry["source"]["platform_layer_id"] == "layer-1"
    assert entry["source"]["catalog_source_id"] == "cat-lf2025"


def test_derived_products_do_not_inherit_the_catalog_source():
    """A Microsoft Buildings output built from catalog parcels is not those parcels."""
    from types import SimpleNamespace

    parcels = SimpleNamespace(
        id="parcels",
        catalog_source_id="cat-parcels",
        dimension="derived",
        layer_key="overlap:54dd4af8:7560c052#FHSZ_Description",
        lineage=None,
        error_message="VIEWPORT_TILES|polygon",
    )
    buildings = SimpleNamespace(
        id="buildings",
        catalog_source_id="cat-parcels",
        dimension="service",
        layer_key="service:microsoft-buildings:parcels",
        lineage=None,
        error_message=None,
    )
    buffer = SimpleNamespace(
        id="buffer",
        catalog_source_id="cat-parcels",
        dimension="derived",
        layer_key="derived:Buffer · parcels",
        lineage={"tool": "buffer", "sourceLayerId": "parcels"},
        error_message=None,
    )
    plugin_result = SimpleNamespace(
        id="plugin-out",
        catalog_source_id="cat-parcels",
        dimension="plugin",
        layer_key="plugin:wildfire-parcel-profile:parcels:run_1",
        lineage={"tool": "plugin"},
        error_message=None,
    )
    centroids = SimpleNamespace(
        id="centroids",
        catalog_source_id="cat-parcels",
        dimension="derived",
        layer_key="filter:parcels",
        lineage=None,
        error_message='{"sourceGeometry": "polygon", "geometry": "point"}',
    )
    same_filter = SimpleNamespace(
        id="filtered",
        catalog_source_id="cat-parcels",
        dimension="derived",
        layer_key="filter:parcels",
        lineage=None,
        error_message=None,
    )
    ids = catalog_ids_from_layers(
        [parcels, buildings, buffer, plugin_result, centroids, same_filter]
    )
    assert ids["project_layer:parcels"] == "cat-parcels"
    assert ids["project_layer:filtered"] == "cat-parcels"
    assert "project_layer:buildings" not in ids
    assert "project_layer:buffer" not in ids
    assert "project_layer:plugin-out" not in ids
    assert "project_layer:centroids" not in ids


def test_dependent_parameters_are_omitted_until_the_slot_has_a_layer():
    payload = _manifest(contract_version="0.2.0")
    payload["inputs"].append(
        {
            "key": "buildings",
            "label": "Buildings",
            "kind": "vector",
            "geometry": "polygon",
            "required": False,
        }
    )
    payload["parameters"] = [
        {
            "key": "metrics",
            "label": "Metrics",
            "type": "enum_list",
            "default": ["area"],
            "options": ["area", "count"],
            "group": "buildings",
            "depends_on": "buildings",
        }
    ]
    manifest = parse_manifest(payload)
    empty = {"slots": {"parcels": [{"sourceKind": "project_layer", "sourceId": "layer-1", "fieldMap": {"parcel_id": "APN"}, "valueMap": {}}]}, "parameters": {"metrics": ["area", "nope"]}}
    body = build_job_request(manifest, empty)
    assert "metrics" not in body["parameters"]
    assert form_issues(manifest, empty) == []
    filled = {
        **empty,
        "slots": {
            **empty["slots"],
            "buildings": [{"sourceKind": "project_layer", "sourceId": "layer-2", "fieldMap": {}, "valueMap": {}}],
        },
    }
    sent = build_job_request(manifest, filled)
    assert sent["parameters"]["metrics"] == ["area"]


def test_missing_files_do_not_hide_a_real_plug_in_error():
    pending_ok, messages, note = file_pending_report(
        {"ok": False, "errors": [{"code": "PATH", "message": "Path does not exist."}]}
    )
    assert pending_ok is True
    assert messages == []
    assert note is not None
    failed, real, _note = file_pending_report(
        {
            "ok": False,
            "errors": [
                {"code": "PATH", "message": "Path does not exist."},
                {"code": "FIELD_ROLE", "message": "Required field role is not mapped."},
            ],
        }
    )
    assert failed is False
    assert real == ["Required field role is not mapped."]


def test_enum_list_accepts_a_list_in_any_order_and_either_type():
    options = [7, 8, 9]
    assert parse_enum_list([], options) == []
    assert parse_enum_list(["8", 7, "8", 9], options) == [8, 7, 9]
    assert parse_enum_list(8, options) == [8]
    assert parse_enum_list("nope", options) == []


def test_int_list_limits_apply_to_each_item():
    payload = _manifest(contract_version="0.2.0")
    payload["parameters"] = [
        {
            "key": "radii",
            "label": "Radii",
            "type": "int_list",
            "default": [30, 100],
            "min": 10,
            "max": 1000,
        }
    ]
    manifest = parse_manifest(payload)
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
        "parameters": {"radii": [5, 30, 2000]},
    }
    issues = form_issues(manifest, config)
    assert any("5" in issue and "at least 10" in issue for issue in issues)
    assert any("2000" in issue and "at most 1000" in issue for issue in issues)
    assert form_issues(manifest, {**config, "parameters": {"radii": [30, 100]}}) == []


def test_a_dependency_that_is_not_a_slot_is_still_sent():
    payload = _manifest(contract_version="0.2.0")
    payload["parameters"] = [
        {
            "key": "note",
            "label": "Note",
            "type": "string",
            "default": "ok",
            "depends_on": "not_a_slot",
        }
    ]
    manifest = parse_manifest(payload)
    body = build_job_request(
        manifest,
        {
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
            "parameters": {"note": "kept"},
        },
    )
    assert body["parameters"]["note"] == "kept"


def _visibility_manifest():
    payload = _manifest(contract_version="0.4.0")
    payload["parameters"] = [
        {"key": "neighborhoods", "label": "Neighborhoods", "type": "boolean", "default": False},
        {
            "key": "units",
            "label": "Units",
            "type": "enum_list",
            "default": ["hex"],
            "options": ["hex", "areas"],
            "visible_when": {"param": "neighborhoods", "equals": True},
        },
        {
            "key": "size",
            "label": "Size",
            "type": "enum",
            "default": 8,
            "options": [7, 8, 9],
            "visible_when": [
                {"param": "neighborhoods", "equals": True},
                {"param": "units", "includes": "hex"},
            ],
        },
        {
            "key": "note",
            "label": "Note",
            "type": "string",
            "default": "ok",
            "visible_when": {"param": "note", "equals": "ok"},
        },
    ]
    return parse_manifest(payload)


def test_visible_when_omits_hidden_parameters_and_cascades():
    manifest = _visibility_manifest()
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
        "parameters": {"neighborhoods": False, "units": ["hex"], "size": 9, "note": "sent"},
    }
    body = build_job_request(manifest, config)
    assert "units" not in body["parameters"]
    assert "size" not in body["parameters"]
    assert body["parameters"]["neighborhoods"] is False
    assert body["parameters"]["note"] == "sent"
    assert form_issues(manifest, config) == []
    shown = build_job_request(
        manifest,
        {**config, "parameters": {"neighborhoods": True, "units": ["areas"], "size": 9}},
    )
    assert shown["parameters"]["units"] == ["areas"]
    assert "size" not in shown["parameters"]
    both = build_job_request(
        manifest,
        {**config, "parameters": {"neighborhoods": True, "units": ["hex"], "size": 9}},
    )
    assert both["parameters"]["size"] == 9
