"""Style hints become existing symbology, and the report summary stays generic."""

from app.plugins.report_summary import store_style_notes, summarize_report
from app.plugins.styles import (
    class_breaks,
    resolve_ramp,
    sample_ramp,
    style_hint_options,
    styles_from_report,
    write_layer_styles,
)

REPORT = {
    "counts": {"targets": 10, "scored": 8, "skipped": 2},
    "skip_reasons": {"no_building": 2},
    "warnings": [{"code": "EDGE_PROXIMITY", "message": "Near the edge", "count": 3}],
    "metrics": {"holdout": {"auc": 0.81, "top20_capture": 0.4}},
    "fields": {
        "parcel_profile": [
            {
                "name": "canopy_mean_100m",
                "type": "number",
                "units": "percent",
                "description": "Mean canopy within 100 m.",
            }
        ]
    },
    "inputs_missing": ["utility_threat"],
    "style_hints": [
        {"layer": "parcel_profile", "type": "graduated", "field": "canopy_mean_100m", "classes": 5, "ramp": "YlGn"},
        {"layer": "hex_summary", "type": "graduated", "field": "n_parcels", "classes": 5, "ramp": "YlOrRd"},
        {"layer": "areas_summary", "type": "categorical", "field": "unit", "ramp": "NotARamp"},
        {"layer": "parcel_profile", "type": "heatmap", "field": "canopy_mean_100m"},
        {"layer": "missing", "type": "graduated", "field": "canopy_mean_100m"},
    ],
}


def test_ylorrd_maps_to_the_platform_ramp_and_unknown_ramps_fall_back():
    assert resolve_ramp("YlOrRd") == ("ramp-ylorrd", True)
    ramp, known = resolve_ramp("NotARamp")
    assert ramp == "ramp-viridis"
    assert known is False
    assert len(sample_ramp("ramp-ylorrd", 5)) == 5


def test_quantile_and_equal_breaks():
    values = [1, 2, 3, 4, 5, 6, 7, 8]
    equal, method = class_breaks(values, 4, "equal")
    assert method == "equal"
    assert len(equal) == 3
    quantile, qmethod = class_breaks(values, 4, "quantile")
    assert qmethod == "quantile"
    assert len(quantile) == 3
    assert quantile[0] < quantile[1] < quantile[-1]


def test_style_hints_and_generic_summary():
    styles, notes = styles_from_report(
        REPORT,
        layer_names={"parcel_profile", "hex_summary", "areas_summary"},
        values_for={
            "parcel_profile": [0.1, 0.4, 0.9],
            "hex_summary": [1, 4, 10],
        },
        geometry_for={
            "parcel_profile": "fill",
            "hex_summary": "fill",
            "areas_summary": "fill",
        },
    )
    graduated = styles["parcel_profile"]["graduated"]
    assert graduated["paletteId"] == "ramp-ylgn"
    assert graduated["field"] == "canopy_mean_100m"
    assert len(graduated["breaks"]) == 2
    summary = styles["hex_summary"]["graduated"]
    assert summary["field"] == "n_parcels"
    assert summary["paletteId"] == "ramp-ylorrd"
    assert styles["areas_summary"]["mode"] == "categorical"
    assert styles["areas_summary"]["categorical"]["paletteId"] == "ramp-viridis"
    assert any("heatmap" in note for note in notes)
    assert any("not in the results" in note for note in notes)
    summary = summarize_report(store_style_notes(REPORT, notes))
    assert summary["counts"]["scored"] == 8
    assert summary["warnings"][0]["message"] == "Near the edge"
    assert summary["metrics"] == [
        {"name": "holdout.auc", "value": "0.81"},
        {"name": "holdout.top20_capture", "value": "0.4"},
    ]
    assert summary["fields"][0]["description"] == "Mean canopy within 100 m."
    assert summary["modelVersion"] is None
    assert summary["rasters"] == []
    assert summary["inputsMissing"] == ["utility_threat"]
    assert summary["styleNotes"] == notes
    assert "_platform" not in summary


def test_styles_land_on_the_result_map_only():
    snap = {
        "tabs": [
            {
                "mapBlocks": [
                    {"id": "map-1", "layerStyles": {"keep": {"mode": "simple"}}},
                    {"id": "map-2", "layerStyles": {}},
                ]
            }
        ]
    }
    painted = write_layer_styles(snap, "map-1", {"layer-a": {"mode": "graduated"}})
    styles = painted["tabs"][0]["mapBlocks"][0]["layerStyles"]
    assert styles["keep"]["mode"] == "simple"
    assert styles["layer-a"]["mode"] == "graduated"
    assert painted["tabs"][0]["mapBlocks"][1]["layerStyles"] == {}


def test_style_hints_carry_visible_values_and_show_hour():
    styles, _notes = styles_from_report(
        {
            "style_hints": [
                {
                    "layer": "fire_type",
                    "type": "categorical",
                    "field": "fire_type",
                    "visible_values": [1, 2, 3],
                    "unknown_key": "ignored",
                },
                {
                    "layer": "perimeters",
                    "type": "graduated",
                    "field": "hour",
                    "classes": 5,
                    "ramp": "YlOrRd",
                    "show_hour": 6,
                },
            ]
        },
        layer_names={"fire_type", "perimeters"},
        values_for={"perimeters": [1.0, 2.0, 3.0, 4.0, 5.0, 6.0]},
        geometry_for={"fire_type": "fill", "perimeters": "fill"},
    )
    assert styles["fire_type"]["visibleValues"] == [1, 2, 3]
    assert styles["fire_type"]["categorical"]["visibleValues"] == [1, 2, 3]
    assert styles["perimeters"]["showHour"] == 6.0
    options = style_hint_options(
        {
            "style_hints": [
                {"layer": "fire_type", "visible_values": [1, "surface"], "extra": True},
                {"layer": "perimeters", "show_hour": 6},
                {"layer": "empty"},
            ]
        }
    )
    assert options["fire_type"]["visible_values"] == [1, "surface"]
    assert options["perimeters"]["show_hour"] == 6.0
    assert "empty" not in options


def test_a_report_without_a_model_still_lists_rasters():
    summary = summarize_report(
        {
            "counts": {"targets": 3},
            "fields": {
                "hex_summary": [
                    {"name": "n_parcels", "type": "integer", "description": "Parcels in the cell."}
                ]
            },
            "rasters": {
                "canopy_change": {
                    "band": "canopy_change",
                    "units": None,
                    "nodata": -9999,
                    "description": "2024 minus 2019.",
                }
            },
        }
    )
    assert summary["modelVersion"] is None
    assert summary["metrics"] == []
    assert summary["rasters"] == [
        {
            "key": "canopy_change",
            "band": "canopy_change",
            "units": None,
            "nodata": -9999,
            "description": "2024 minus 2019.",
            "kind": None,
            "categories": None,
        }
    ]
    assert summary["fields"][0]["name"] == "n_parcels"


def test_raster_summary_includes_kind_and_categories():
    summary = summarize_report(
        {
            "rasters": {
                "fuel_model": {
                    "band": "fuel_model",
                    "units": None,
                    "nodata": 0,
                    "description": "Scott fuel classes.",
                    "kind": "categorical",
                    "categories": [
                        {"value": 0, "label": "Non-burnable", "color": "#cccccc"},
                        {"value": 101, "label": "Timber", "color": "#2a9d8f"},
                    ],
                }
            }
        }
    )
    assert summary["rasters"][0]["kind"] == "categorical"
    assert summary["rasters"][0]["categories"][0]["label"] == "Non-burnable"


def test_raster_summary_reads_categories_documented_in_description():
    summary = summarize_report(
        {
            "rasters": {
                "fire_type": {
                    "band": "fire_type",
                    "units": None,
                    "nodata": 255,
                    "description": (
                        "Fire type when the fire reaches the cell: "
                        "0 unburned, 1 surface, 2 passive crown, 3 active crown; "
                        "NoData (255) outside the fuel data."
                    ),
                }
            }
        }
    )
    raster = summary["rasters"][0]
    assert raster["kind"] == "categorical"
    assert raster["categories"] == [
        {"value": 0, "label": "unburned"},
        {"value": 1, "label": "surface"},
        {"value": 2, "label": "passive crown"},
        {"value": 3, "label": "active crown"},
    ]
