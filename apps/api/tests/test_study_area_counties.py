"""Contracts for catalog-driven study-boundary counties — empty cloud vs ready."""

import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock
from uuid import uuid4

import pytest
from fastapi import HTTPException

from app.services.study_area import (
    COUNTIES_LAYER_ID,
    _default_boundary_rank,
    get_counties_source,
    normalize_county_name,
)


def test_normalize_county_name_strips_suffix_and_space():
    assert normalize_county_name("  Santa Clara County ") == "Santa Clara"
    assert normalize_county_name("Alameda") == "Alameda"
    assert normalize_county_name("") == ""


def test_stored_city_keys_prefer_cdtfa_city():
    """Schema says CITY; ingested CA cities store CDTFA_CITY."""
    from app.services.study_area import _name_property_keys

    source = SimpleNamespace(
        document={
            "displayField": "CITY",
            "fields": [{"name": "CITY"}, {"name": "COUNTY"}],
        }
    )
    keys = _name_property_keys(
        source,
        stored_keys=[
            "OBJECTID",
            "CDTFA_COUNTY",
            "CDT_NAME_SHORT",
            "CENSUS_PLACE_NAME",
            "GNIS_PLACE_NAME",
            "CDTFA_CITY",
        ],
    )
    assert keys[0] == "CDTFA_CITY"
    assert "CDT_NAME_SHORT" not in keys
    assert "OBJECTID" not in keys


def test_stored_county_keys_prefer_county_nam():
    from app.services.study_area import _name_property_keys

    source = SimpleNamespace(
        document={
            "displayField": "COUNTY_NAME",
            "fields": [{"name": "COUNTY_NAME"}, {"name": "COUNTY_ABBREV"}],
        }
    )
    keys = _name_property_keys(
        source,
        stored_keys=["FID", "COUNTY_ABBREV", "CountyString", "COUNTY_NAM", "COUNTY_NUM"],
    )
    assert keys[0] == "COUNTY_NAM"
    assert "COUNTY_ABBREV" not in keys
    assert "COUNTY_NUM" not in keys


def test_stored_state_keys_keep_state_name():
    from app.services.study_area import _name_property_keys

    source = SimpleNamespace(
        document={
            "displayField": "STATE_NAME",
            "fields": [{"name": "STATE_NAME"}, {"name": "STATE_ABBR"}],
        }
    )
    keys = _name_property_keys(
        source,
        stored_keys=["OBJECTID", "STATE_FIPS", "STATE_ABBR", "STATE_NAME"],
    )
    assert keys[0] == "STATE_NAME"
    assert "STATE_ABBR" not in keys
    assert "STATE_FIPS" not in keys


def test_without_stored_keys_keeps_display_field_first():
    from app.services.study_area import _name_property_keys

    source = SimpleNamespace(document={"displayField": "STATE_NAME", "fields": []})
    keys = _name_property_keys(source)
    assert keys[0] == "STATE_NAME"


def test_coalesce_sql_nullifies_empty_strings():
    from app.services.study_area import _coalesce_sql

    sql = _coalesce_sql(["COUNTY_NAM", "NAME"])
    assert "NULLIF" in sql
    assert "COUNTY_NAM" in sql


def test_boundary_source_id_from_project():
    from app.services.study_area import boundary_source_id_from_project

    sid = uuid4()
    project = SimpleNamespace(onboarding={"boundarySourceId": str(sid)})
    assert boundary_source_id_from_project(project) == sid
    assert boundary_source_id_from_project(SimpleNamespace(onboarding={})) is None
    assert boundary_source_id_from_project(SimpleNamespace(onboarding=None)) is None


def test_default_boundary_rank_prefers_county_title_over_legacy_id():
    counties = SimpleNamespace(
        display_title="California Counties",
        layer_id="RANDOM-UUID-ISH",
        feature_count=58,
    )
    legacy = SimpleNamespace(
        display_title="Other polygons",
        layer_id=COUNTIES_LAYER_ID,
        feature_count=10,
    )
    assert _default_boundary_rank(counties) < _default_boundary_rank(legacy)


def test_get_counties_source_empty_catalog():
    """No ready study-boundary rows → clear 400 (do not require LAY-L001)."""

    async def _run() -> None:
        result = MagicMock()
        result.scalars.return_value.all.return_value = []
        db = AsyncMock()
        db.execute.return_value = result

        with pytest.raises(HTTPException) as exc:
            await get_counties_source(db)

        assert exc.value.status_code == 400
        detail = str(exc.value.detail).lower()
        assert "study-boundary" in detail or "study boundary" in detail
        assert COUNTIES_LAYER_ID not in str(exc.value.detail)

    asyncio.run(_run())


def test_get_counties_source_picks_ready_public_boundary():
    async def _run() -> None:
        source = SimpleNamespace(
            layer_id="PRIV-ABC",
            display_title="My Counties",
            study_boundary=True,
            ingest_status="ingested",
            feature_count=58,
            visibility="public",
            status="published",
        )
        result = MagicMock()
        result.scalars.return_value.all.return_value = [source]
        db = AsyncMock()
        db.execute.return_value = result

        got = await get_counties_source(db)
        assert got is source

    asyncio.run(_run())
