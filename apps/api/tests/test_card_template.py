from app.services.card_template import parse_card_template
import pytest


def test_percentile_card_keeps_pattern_units_and_bar_scale():
    stored = parse_card_template(
        {
            "headerField": "parcel_id",
            "subheaderField": "hazard_class",
            "blocks": [
                {
                    "id": "fields",
                    "type": "fields",
                    "items": [
                        {
                            "field": "canopy_fraction",
                            "format": "percent",
                            "decimals": 1,
                            "units": "%",
                        }
                    ],
                },
                {
                    "id": "bars",
                    "type": "bars",
                    "scale": "fixed",
                    "min": 0,
                    "max": 100,
                    "items": [{"pattern": "*_pctile", "format": "number", "decimals": 0}],
                },
                {
                    "id": "note",
                    "type": "text",
                    "text": "Class {hazard_class}.",
                },
            ],
        }
    )
    assert stored["headerField"] == "parcel_id"
    assert stored["blocks"][1]["items"][0]["pattern"] == "*_pctile"
    assert stored["blocks"][1]["min"] == 0
    assert stored["blocks"][1]["max"] == 100


def test_symmetric_bars_and_list_are_stored():
    stored = parse_card_template(
        {
            "blocks": [
                {
                    "type": "bars",
                    "scale": "symmetric",
                    "items": [{"field": "slope_index"}],
                },
                {"type": "list", "field": "reason_1", "delimiter": "|"},
            ]
        }
    )
    assert stored["blocks"][0]["scale"] == "symmetric"
    assert stored["blocks"][1]["delimiter"] == "|"


def test_null_clears_the_template():
    assert parse_card_template(None) is None


def test_unknown_block_is_refused():
    with pytest.raises(ValueError, match="not supported"):
        parse_card_template({"blocks": [{"type": "chart"}]})
