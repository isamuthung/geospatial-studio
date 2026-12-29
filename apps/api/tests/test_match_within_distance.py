"""Unit tests for match_within_distance helpers / question mapping."""

import json
from uuid import uuid4

from app.models import ProjectLayer
from app.services.match_review import _parse_lineage, _props_label
from app.services.spatial_ops import _QUESTION_OPERATION_MAP, _meters


def test_meters_miles():
    assert abs(_meters(10, "miles") - 16093.44) < 0.01


def test_meters_km():
    assert abs(_meters(1, "kilometers") - 1000.0) < 1e-6


def test_match_within_mapped():
    assert (
        _QUESTION_OPERATION_MAP["match_within_distance"]
        == "match_within_distance"
    )


def test_resolve_question_tool_normalizes():
    from app.services.spatial_ops import _resolve_question_tool

    assert (
        _resolve_question_tool({"operationId": "Match_Within_Distance"})
        == "match_within_distance"
    )
    assert (
        _resolve_question_tool({"tool": "match-within-distance"})
        == "match_within_distance"
    )
    assert (
        _resolve_question_tool({"operationId": "spatial_aggregate"})
        == "spatial_aggregate"
    )


def test_props_label_prefers_name():
    assert _props_label({"name": "Plant A", "id": "x"}) == "Plant A"
    assert _props_label({"match_distance_m": 1, "foo": "Bar"}) == "Bar"


def test_parse_lineage_roundtrip():
    layer = ProjectLayer(
        id=uuid4(),
        project_id=uuid4(),
        catalog_layer_id="derived-x",
        display_title="Matched",
        status="clipped",
        error_message=json.dumps(
            {
                "match_lineage": {
                    "source_a_layer_id": "a",
                    "only_a_layer_id": "oa",
                }
            }
        ),
    )
    lin = _parse_lineage(layer)
    assert lin is not None
    assert lin["source_a_layer_id"] == "a"
