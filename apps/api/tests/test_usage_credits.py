"""Usage ledger math, kill switch, remnant general_search 410."""

from types import SimpleNamespace
from unittest.mock import patch

import pytest

from app.services.usage.catalog import credits_for, usd_estimate
from app.services.usage.ledger import (
    ProviderDisabled,
    assert_provider_enabled,
    require_credits,
)


def test_credits_for_llm_chat_min_one():
    assert credits_for("llm.chat", 1) == 1
    assert credits_for("llm.chat", 400) == 1
    assert credits_for("llm.chat", 1000) == 2
    assert credits_for("llm.chat", 1500) == 3


def test_credits_for_search_web():
    assert credits_for("search.web", 1) == 3
    assert credits_for("search.web", 2) == 6


def test_credits_for_count_only():
    assert credits_for("geocode.nominatim", 5) == 0
    assert credits_for("basemap.esri_tile", 40) == 0
    assert credits_for("images.stock", 1) == 0


def test_credits_for_places_and_live():
    assert credits_for("geocode.places", 1) == 1
    assert credits_for("live.query", 1) == 1
    assert credits_for("basemap.carto_session", 1) == 1


def test_usd_estimate_static_rate_card():
    assert usd_estimate("search.web", 1) == pytest.approx(0.008)
    assert usd_estimate("geocode.nominatim", 10) == 0.0


def test_require_credits_has_no_quota():
    import asyncio

    asyncio.run(require_credits("llm.chat", estimate=400))


def test_kill_switch_env_provider():
    import asyncio

    with patch("app.services.usage.ledger.get_settings") as gs:
        gs.return_value = SimpleNamespace(
            usage_disabled_providers="tavily,exa",
            usage_disabled_meters="",
        )
        with pytest.raises(ProviderDisabled) as ei:
            asyncio.run(assert_provider_enabled("tavily"))
        assert ei.value.status_code == 503


def test_kill_switch_env_meter():
    import asyncio

    with patch("app.services.usage.ledger.get_settings") as gs:
        gs.return_value = SimpleNamespace(
            usage_disabled_providers="",
            usage_disabled_meters="search.web",
        )
        with pytest.raises(ProviderDisabled):
            asyncio.run(require_credits("search.web", estimate=1))


def test_sources_collect_ai_retired_on_recommend():
    from pathlib import Path

    src = Path(__file__).resolve().parents[1] / "app" / "routers" / "docs_ai.py"
    text = src.read_text(encoding="utf-8")
    fn = text.split("async def docs_ai_recommend", 1)[1].split("async def ", 1)[0]
    assert "410" in fn
    assert "Sources is a library" in fn
    assert "detail_web_hits" not in fn
    assert 'surface = "sources.recommend"' not in fn


def test_general_search_rejected_on_create_route():
    from pathlib import Path

    src = Path(__file__).resolve().parents[1] / "app" / "routers" / "search_ai.py"
    text = src.read_text(encoding="utf-8")
    create = text.split("async def create_search_ai_run", 1)[1].split("async def ", 1)[0]
    locate = text.split("async def search_ai_locate", 1)[1].split("async def ", 1)[0]
    assert "410" in create
    assert "Use Research." in create
    assert "410" not in locate
