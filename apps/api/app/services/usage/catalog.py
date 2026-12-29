"""Stable product meters vs swappable vendor adapters.

Meter IDs are jobs (`llm.chat`, `search.web`). Provider IDs are adapters
(`openai`, `exa`, `tavily`). Adding a vendor is a row here, not a UI rewrite.

`CATALOG_AI_MODEL` remains the env alias for the LLM model name.
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class MeterDef:
    id: str
    label: str
    """How we charge internal credits. 0 = count only."""
    credits_per_unit: float
    unit: str
    min_credits: int
    """Static USD estimate per unit for admin (not a live vendor invoice)."""
    usd_per_unit: float
    user_visible: bool


METERS: dict[str, MeterDef] = {
    "llm.chat": MeterDef(
        id="llm.chat",
        label="LLM chat",
        credits_per_unit=2 / 1000,
        unit="tokens",
        min_credits=1,
        usd_per_unit=0.00015,
        user_visible=True,
    ),
    "search.web": MeterDef(
        id="search.web",
        label="Web search",
        credits_per_unit=3.0,
        unit="requests",
        min_credits=3,
        usd_per_unit=0.008,
        user_visible=True,
    ),
    "geocode.places": MeterDef(
        id="geocode.places",
        label="Places geocode",
        credits_per_unit=1.0,
        unit="requests",
        min_credits=1,
        usd_per_unit=0.032,
        user_visible=True,
    ),
    "geocode.nominatim": MeterDef(
        id="geocode.nominatim",
        label="Nominatim geocode",
        credits_per_unit=0.0,
        unit="requests",
        min_credits=0,
        usd_per_unit=0.0,
        user_visible=False,
    ),
    "live.query": MeterDef(
        id="live.query",
        label="Live query",
        credits_per_unit=1.0,
        unit="requests",
        min_credits=1,
        usd_per_unit=0.0,
        user_visible=False,
    ),
    "basemap.carto_session": MeterDef(
        id="basemap.carto_session",
        label="CARTO map load (estimate)",
        credits_per_unit=1.0,
        unit="sessions",
        min_credits=1,
        usd_per_unit=0.0,
        user_visible=True,
    ),
    "basemap.esri_tile": MeterDef(
        id="basemap.esri_tile",
        label="Esri tiles",
        credits_per_unit=0.0,
        unit="tiles",
        min_credits=0,
        usd_per_unit=0.0,
        user_visible=False,
    ),
    "images.stock": MeterDef(
        id="images.stock",
        label="Stock images",
        credits_per_unit=0.0,
        unit="requests",
        min_credits=0,
        usd_per_unit=0.0,
        user_visible=False,
    ),
    "email.transactional": MeterDef(
        id="email.transactional",
        label="Transactional email",
        credits_per_unit=0.0,
        unit="messages",
        min_credits=0,
        usd_per_unit=0.0,
        user_visible=False,
    ),
}


def meter_by_id(meter_id: str) -> MeterDef:
    m = METERS.get(meter_id)
    if m is None:
        raise KeyError(f"Unknown meter {meter_id}")
    return m


def credits_for(meter_id: str, units: int | float) -> int:
    """Internal credits for a successful call. Count-only meters return 0."""
    meter = meter_by_id(meter_id)
    raw = float(units) * meter.credits_per_unit
    if meter.credits_per_unit <= 0:
        return 0
    n = int(raw) if raw == int(raw) else int(raw) + (1 if raw > 0 else 0)
    return max(meter.min_credits, n) if units else 0


def usd_estimate(meter_id: str, units: int | float) -> float:
    meter = meter_by_id(meter_id)
    return round(float(units) * meter.usd_per_unit, 6)
