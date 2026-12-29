"""Contract 0.3 UI hints are stored when they are safe, and ignored when they are not."""

from app.plugins.manifest import parse_manifest
from app.routers.plugins import _public_manifest
from tests.test_plugin_manifest import _manifest


def _hinted(**overrides):
    payload = _manifest(contract_version="0.3.0")
    payload["inputs"][0]["short_label"] = "Parcels"
    payload["parameters"][0]["short_label"] = "Hexagon Size"
    payload["parameters"][0]["help"] = "8 ≈ 0.7 km² per cell."
    payload["icon"] = {
        "svg": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path fill="url(#flame)" d="M0 0"/></svg>',
        "accent": "#E4572E",
    }
    payload["ui"] = {
        "tabs": [
            {"id": "inputs", "label": "Inputs", "columns": 1, "content": [{"slots": "required"}]},
            {"id": "output", "label": "Output", "content": [{"parameters": ["hex_resolution"]}]},
        ],
        "presets": [{"id": "standard", "label": "Standard", "description": "Defaults.", "parameters": {}}],
        "widgets": {"hex_resolution": "select"},
    }
    payload.update(overrides)
    return payload


def test_ui_hints_and_short_labels_round_trip():
    manifest = parse_manifest(_hinted())
    assert manifest.contract_version == "0.3.0"
    assert manifest.inputs[0].short_label == "Parcels"
    assert manifest.parameters[0].short_label == "Hexagon Size"
    assert manifest.icon is not None and manifest.icon.accent == "#E4572E"
    assert manifest.ui is not None
    assert [tab.id for tab in manifest.ui.tabs] == ["inputs", "output"]
    public = _public_manifest(manifest.model_dump(mode="json"))
    assert public["inputs"][0]["shortLabel"] == "Parcels"
    assert public["parameters"][0]["shortLabel"] == "Hexagon Size"
    assert public["icon"]["accent"] == "#E4572E"
    assert public["ui"]["presets"][0]["id"] == "standard"
    assert public["ui"]["widgets"]["hex_resolution"] == "select"


def test_a_bad_icon_does_not_reject_the_manifest():
    manifest = parse_manifest(_hinted(icon={"svg": "<svg><script>alert(1)</script></svg>", "png_base64": "aaaa"}))
    assert manifest.icon is None
    assert manifest.ui is not None


def test_a_bad_visible_when_and_a_cycle_are_dropped():
    payload = _manifest(contract_version="0.4.0")
    payload["parameters"] = [
        {
            "key": "left",
            "label": "Left",
            "type": "boolean",
            "default": False,
            "visible_when": {"param": "right", "equals": True},
        },
        {
            "key": "right",
            "label": "Right",
            "type": "boolean",
            "default": False,
            "visible_when": {"param": "left", "equals": True},
        },
        {
            "key": "size",
            "label": "Size",
            "type": "integer",
            "default": 1,
            "visible_when": {"param": "missing", "equals": 1},
        },
    ]
    manifest = parse_manifest(payload)
    assert manifest.parameters[0].visible_when == []
    assert manifest.parameters[1].visible_when == []
    assert manifest.parameters[2].visible_when == []
    public = _public_manifest(manifest.model_dump(mode="json"))
    assert public["parameters"][2]["visibleWhen"] == []


def test_presets_item_survives_the_public_manifest():
    payload = _hinted()
    payload["ui"]["tabs"][1]["content"] = [{"presets": True}, {"parameters": ["hex_resolution"]}]
    manifest = parse_manifest(payload)
    public = _public_manifest(manifest.model_dump(mode="json"))
    assert public["ui"]["tabs"][1]["content"][0] == {"presets": True}


def test_a_manifest_without_hints_stays_complete():
    manifest = parse_manifest(_manifest())
    assert manifest.icon is None
    assert manifest.ui is None
    assert manifest.inputs[0].short_label is None
