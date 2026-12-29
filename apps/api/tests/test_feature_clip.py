"""Toolbox clip request checks. Geometry runs against PostGIS, not here."""

from types import SimpleNamespace
from uuid import uuid4

import pytest
from fastapi import HTTPException

from app.services.feature_clip import (
    _empty_detail,
    _parse_feature_ids,
    _use_own_rows,
    clip_layer_title,
)


def test_clip_title_names_one_polygon_and_counts_the_rest() -> None:
    assert clip_layer_title("Rivers", ["Yellowstone Lake"]) == "Rivers clipped to Yellowstone Lake"
    assert clip_layer_title("Rivers", ["Lake", "Pond"]) == "Rivers clipped to 2 polygons"
    assert clip_layer_title("  ", []) == "Layer clipped"


def test_parse_feature_ids_keeps_unique_uuids() -> None:
    first = str(uuid4())
    second = str(uuid4())
    assert _parse_feature_ids([first, first.upper(), second]) == [first, second]
    with pytest.raises(HTTPException):
        _parse_feature_ids([])
    with pytest.raises(HTTPException):
        _parse_feature_ids(["not-a-polygon"])
    with pytest.raises(HTTPException):
        _parse_feature_ids([str(uuid4()) for _ in range(41)])


def test_empty_detail_names_the_first_gap() -> None:
    assert _empty_detail([{"label": "Lake", "empty": False}]) is None
    assert _empty_detail([{"label": "Lake", "empty": True}]) == "No target data in Lake"
    assert (
        _empty_detail(
            [
                {"label": "Lake", "empty": True},
                {"label": "Pond", "empty": True},
                {"label": "Bay", "empty": False},
            ]
        )
        == "No target data in Lake and 1 other polygon"
    )


def test_own_rows_follow_the_attribute_table() -> None:
    catalog = uuid4()
    clipped = SimpleNamespace(
        catalog_source_id=catalog,
        layer_key="catalog:rivers",
        feature_count=12,
        error_message=None,
    )
    assert _use_own_rows(clipped, 12) is True
    assert _use_own_rows(clipped, 0) is False
    tiled = SimpleNamespace(
        catalog_source_id=catalog,
        layer_key="catalog:rivers",
        feature_count=50000,
        error_message="VIEWPORT_TILES|polygon",
    )
    assert _use_own_rows(tiled, 10) is False
    overlap = SimpleNamespace(
        catalog_source_id=catalog,
        layer_key="overlap:abc:def",
        feature_count=4,
        error_message="VIEWPORT_TILES|polygon",
    )
    assert _use_own_rows(overlap, 4) is True
