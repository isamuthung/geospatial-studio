"""Counts outside service calls, and lets the environment switch a service off."""

from __future__ import annotations

from typing import Any
from uuid import uuid4

from fastapi import HTTPException, status

from app.config import get_settings
from app.models import UsageEvent, UsageProviderState
from app.services.usage.catalog import credits_for, usd_estimate
from app.services.usage.context import current_bind


class ProviderDisabled(HTTPException):
    def __init__(self, provider: str):
        super().__init__(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={
                "code": "PROVIDER_DISABLED",
                "provider": provider,
                "message": f"{provider} is turned off in this app's settings.",
            },
        )


def _csv_set(raw: str | None) -> set[str]:
    return {p.strip().lower() for p in (raw or "").split(",") if p.strip()}


async def require_credits(meter: str, estimate: int = 1) -> None:
    """Stop when `usage_disabled_meters` lists this call. There is no quota."""
    disabled_meters = _csv_set(getattr(get_settings(), "usage_disabled_meters", ""))
    if meter and meter.lower() in disabled_meters:
        raise ProviderDisabled(meter)


async def assert_provider_enabled(provider: str) -> None:
    bind = current_bind()
    env_disabled = _csv_set(getattr(get_settings(), "usage_disabled_providers", ""))
    if provider.lower() in env_disabled:
        raise ProviderDisabled(provider)
    if bind is None:
        return
    row = await bind.db.get(UsageProviderState, provider)
    if row is not None and row.enabled is False:
        raise ProviderDisabled(provider)


async def record_event(
    meter: str,
    provider: str,
    *,
    units: int | float = 1,
    ok: bool = True,
    meta: dict[str, Any] | None = None,
) -> None:
    bind = current_bind()
    if bind is None:
        return
    credits = credits_for(meter, units) if ok else 0
    bind.db.add(
        UsageEvent(
            id=uuid4(),
            user_id=bind.user.id,
            project_id=bind.project_id,
            group_id=bind.group_id,
            meter=meter,
            provider=provider,
            surface=bind.surface or "",
            units=int(units),
            credits=credits,
            meta={
                **(meta or {}),
                "ok": ok,
                "estimatedUsd": usd_estimate(meter, units) if ok else 0,
            },
        )
    )
    await bind.db.flush()


async def emit_meter_call(
    meter: str,
    provider: str,
    *,
    units: int | float = 1,
    ok: bool = True,
    meta: dict[str, Any] | None = None,
) -> None:
    """Charge (or count) after a vendor round-trip. Require credits first."""
    await record_event(meter, provider, units=units, ok=ok, meta=meta)
