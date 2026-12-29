"""Contract 0.5.1 clarifications: any-kind target, union of target entries, plugin-generated main id."""

from uuid import UUID

from app.plugins.export import _target_sources
from app.plugins.form import build_job_request, form_issues
from app.plugins.ingest import aliases_from_docs, field_docs, layers_produced
from app.plugins.manifest import parse_manifest
from tests.test_plugin_manifest import _manifest


def _target_any_manifest():
    """Ignition-style target: kind any with point + polygon profiles (no slot ID role)."""
    payload = _manifest(contract_version="0.5.1")
    payload["inputs"] = [
        {
            "key": "ignition",
            "label": "Ignition",
            "kind": "any",
            "multiple": True,
            "required": True,
            "is_target": True,
            "geometry": None,
            "field_roles": [],
            "context_radius_m": 500,
            "reserved_prefixes": [],
            "profiles": [
                {
                    "id": "ignition_points",
                    "label": "Ignition points",
                    "accepts": ["point"],
                    "fallback_for": ["point"],
                    "default_prefix": "ign",
                    "field_roles": [
                        {
                            "key": "name",
                            "label": "Name",
                            "type": "string",
                            "required": False,
                            "suggest": ["NAME"],
                        }
                    ],
                    "parameters": [],
                },
                {
                    "id": "ignition_perimeters",
                    "label": "Current perimeters",
                    "accepts": ["polygon"],
                    "fallback_for": ["polygon"],
                    "default_prefix": "perim",
                    "field_roles": [
                        {
                            "key": "name",
                            "label": "Name",
                            "type": "string",
                            "required": False,
                            "suggest": ["NAME"],
                        }
                    ],
                    "parameters": [],
                },
            ],
        },
        {
            "key": "fuel_model",
            "label": "Fuel model",
            "kind": "raster",
            "required": True,
            "is_target": False,
            "context_radius_m": 0,
        },
    ]
    payload["outputs"] = [
        {"key": "ignition_summary", "kind": "vector", "geometry": "point", "description": "One row per ignition"},
        {"key": "arrival_time", "kind": "raster", "label": "Arrival time", "units": "hours"},
    ]
    return parse_manifest(payload)


def test_manifest_allows_any_kind_target_slot():
    manifest = _target_any_manifest()
    target = next(slot for slot in manifest.inputs if slot.is_target)
    assert target.key == "ignition"
    assert target.kind == "any"
    assert target.multiple is True
    assert target.field_roles == []
    assert {p.id for p in target.profiles} == {"ignition_points", "ignition_perimeters"}


def test_target_sources_include_every_any_entry():
    """Clip extent uses the union of all target entries (points and perimeters)."""
    manifest = _target_any_manifest()
    point_id = "11111111-1111-1111-1111-111111111111"
    perim_id = "22222222-2222-2222-2222-222222222222"
    fuel_id = "33333333-3333-3333-3333-333333333333"
    config = {
        "slots": {
            "ignition": [
                {
                    "sourceKind": "project_layer",
                    "sourceId": point_id,
                    "layerKind": "vector",
                    "profile": "ignition_points",
                    "prefix": "ign",
                    "fieldMap": {},
                    "valueMap": {},
                },
                {
                    "sourceKind": "project_layer",
                    "sourceId": perim_id,
                    "layerKind": "vector",
                    "profile": "ignition_perimeters",
                    "prefix": "perim",
                    "fieldMap": {},
                    "valueMap": {},
                },
            ],
            "fuel_model": [
                {
                    "sourceKind": "project_layer",
                    "sourceId": fuel_id,
                    "fieldMap": {},
                    "valueMap": {},
                }
            ],
        },
        "parameters": {},
    }
    targets = _target_sources(manifest, config)
    assert targets == [
        ("project_layer", UUID(point_id)),
        ("project_layer", UUID(perim_id)),
    ]
    assert form_issues(manifest, config) == []
    body = build_job_request(
        manifest,
        config,
        names={
            f"project_layer:{point_id}": "Ignition Points",
            f"project_layer:{perim_id}": "Perimeters",
            f"project_layer:{fuel_id}": "Fuel",
        },
        run_id="run_both",
    )
    assert len(body["inputs"]["ignition"]) == 2
    assert body["inputs"]["ignition"][0]["profile"] == "ignition_points"
    assert body["inputs"]["ignition"][1]["profile"] == "ignition_perimeters"


def test_ingest_accepts_main_layer_keyed_by_plugin_generated_id():
    """Main layer may be named by the plug-in; the join key lives in report.fields."""
    report = {
        "fields": {
            "ignition_summary": [
                {
                    "name": "ignition_id",
                    "type": "string",
                    "description": "Plugin-generated id: <prefix>_<n> for each ignition feature.",
                },
                {
                    "name": "arrival_hours",
                    "type": "number",
                    "units": "hours",
                    "description": "Hours from ignition to containment or end of run.",
                },
            ]
        }
    }
    docs = field_docs(report, "ignition_summary")
    aliases, descriptions = aliases_from_docs(docs)
    assert "ignition_id" in aliases
    assert "plugin-generated" in descriptions["ignition_id"].lower() or "prefix" in descriptions[
        "ignition_id"
    ].lower()
    # Requested main name need not match a fixed target slot key; only produced layers ingest.
    assert layers_produced(
        ["ignition_summary", "perimeters"],
        {"ignition_summary", "perimeters", "arrival_time"},
    ) == ["ignition_summary", "perimeters"]
