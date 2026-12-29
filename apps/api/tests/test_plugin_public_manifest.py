"""Catalog manifests keep optional display fields without requiring them."""

from app.routers.plugins import _public_manifest


def test_short_label_is_optional_display_text():
    public = _public_manifest(
        {
            "inputs": [
                {
                    "key": "buildings",
                    "label": "Building footprints on the parcels",
                    "short_label": " Buildings ",
                    "kind": "vector",
                    "field_roles": [],
                },
                {"key": "parcels", "label": "Parcels", "kind": "vector"},
                {"key": "blank", "label": "Blank", "short_label": "  ", "kind": "vector"},
            ]
        }
    )
    assert public["inputs"][0]["shortLabel"] == "Buildings"
    assert public["inputs"][1]["shortLabel"] is None
    assert public["inputs"][2]["shortLabel"] is None
