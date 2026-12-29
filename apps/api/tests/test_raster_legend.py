"""Raster legends stay keyed by class code."""

from app.services.raster_legend import legend_from_document, normalize_code, normalize_hex


def test_normalize_hex_and_code():
    assert normalize_hex("#FDFFC6") == "#fdffc6"
    assert normalize_hex("ebad3f") == "#ebad3f"
    assert normalize_hex("#abc") == "#aabbcc"
    assert normalize_hex("154") is None
    assert normalize_code("34038") == "34038"
    assert normalize_code("154") == "154"
    assert normalize_code("#FDFFC6") is None
    assert normalize_code("0") is None
    assert normalize_code("FDFFC6") is None


def test_legend_round_trip_ignores_bad_keys():
    stored = legend_from_document(
        {
            "raster": {
                "legend": {
                    "source": "attribute_table",
                    "columns": ["Section", "Section"],
                    "charts": ["Section", "Missing"],
                    "entries": {"#ff00aa": ["Nope"], "15": ["Shrub", "Coastal"]},
                }
            }
        }
    )
    assert stored["source"] == "attribute_table"
    assert stored["columns"] == ["Section", "Section 2"]
    assert stored["charts"] == ["Section"]
    assert stored["entries"]["15"] == ["Shrub", "Coastal"]
