"""Manifest parsing accepts contract 0.x and refuses a different major or a bad target."""

import pytest

from app.plugins.manifest import ManifestError, parse_manifest


def _manifest(**overrides):
    payload = {
        "contract_version": "0.1.1",
        "id": "example-plugin",
        "name": "Example",
        "version": "0.1.0",
        "description": "An example plug-in",
        "model": {"version": "v1", "trained_on": "sample", "validation_summary": "ok"},
        "inputs": [
            {
                "key": "parcels",
                "label": "Parcels",
                "description": "Targets",
                "kind": "vector",
                "geometry": "polygon",
                "required": True,
                "is_target": True,
                "context_radius_m": 0,
                "field_roles": [
                    {
                        "key": "parcel_id",
                        "label": "Parcel ID",
                        "type": "string",
                        "required": True,
                        "suggest": ["APN"],
                    }
                ],
                "extra_hint": "ignored",
            }
        ],
        "parameters": [
            {
                "key": "hex_resolution",
                "label": "Size",
                "type": "enum",
                "default": 8,
                "options": [7, 8, 9],
            }
        ],
        "outputs": [{"key": "scores", "kind": "vector", "geometry": "polygon", "description": "Rows"}],
    }
    payload.update(overrides)
    return payload


def test_parse_accepts_contract_0_2_without_a_model():
    payload = _manifest(contract_version="0.2.0")
    del payload["model"]
    payload["parameters"] = [
        {
            "key": "metrics",
            "label": "Metrics",
            "type": "enum_list",
            "default": ["area"],
            "options": ["area", "count"],
            "group": "parcels",
            "depends_on": "buildings",
        }
    ]
    manifest = parse_manifest(payload)
    assert manifest.contract_version == "0.2.0"
    assert manifest.model is None
    assert manifest.parameters[0].type == "enum_list"
    assert manifest.parameters[0].group == "parcels"
    assert manifest.parameters[0].depends_on == "buildings"


def test_parse_accepts_contract_0_1_x_and_ignores_unknown_fields():
    manifest = parse_manifest(_manifest())
    assert manifest.contract_version == "0.1.1"
    assert manifest.inputs[0].is_target is True
    assert manifest.inputs[0].field_roles[0].suggest == ["APN"]
    assert parse_manifest(_manifest(contract_version="0.1.0")).contract_version == "0.1.0"


def test_parse_accepts_any_0_x_y_and_a_null_model():
    payload = _manifest(contract_version="0.10.2")
    payload["model"] = None
    payload["outputs"].append({"key": "canopy", "kind": "raster"})
    manifest = parse_manifest(payload)
    assert manifest.contract_version == "0.10.2"
    assert manifest.model is None
    raster = manifest.outputs[-1]
    assert raster.kind == "raster"
    assert raster.label is None
    assert raster.units is None


def test_parse_refuses_a_different_major():
    with pytest.raises(ManifestError, match="contract 1.0.0"):
        parse_manifest(_manifest(contract_version="1.0.0"))


def test_parse_requires_exactly_one_target():
    payload = _manifest()
    payload["inputs"].append(
        {
            "key": "other",
            "label": "Other",
            "kind": "vector",
            "geometry": "polygon",
            "is_target": True,
        }
    )
    with pytest.raises(ManifestError, match="exactly one target"):
        parse_manifest(payload)
    payload["inputs"] = [
        {
            "key": "context",
            "label": "Context",
            "kind": "raster",
            "is_target": False,
        }
    ]
    with pytest.raises(ManifestError, match="exactly one target"):
        parse_manifest(payload)
