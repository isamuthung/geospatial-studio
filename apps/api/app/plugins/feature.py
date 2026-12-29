"""Plug-in product switch.

The hosted deployment leaves this off until a plug-in can run without a jobs
folder on the API machine. Catalog rows and migrations stay either way.
"""

from fastapi import HTTPException

from app.config import get_settings


def plugins_are_enabled() -> bool:
    return bool(get_settings().plugins_enabled)


def require_plugins_enabled() -> None:
    if not plugins_are_enabled():
        raise HTTPException(status_code=404, detail="Not found")
