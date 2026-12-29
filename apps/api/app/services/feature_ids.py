"""Product names vs ids saved in workspace JSON and layer rows.

Writers still emit the canonical id (``clean-ai``, ``spatial-tools``,
``clean-ai:``). Readers accept the product-name aliases.

Keep this list in lockstep with ``apps/web/src/lib/feature-ids.ts``.
Do not start writing an alias until this reader is on every environment
that opens the same database.
"""

from __future__ import annotations

TAB_TYPE_ALIASES: dict[str, tuple[str, ...]] = {
    "clean-ai": ("clean-ai", "sheets", "sheets-ai", "dataset-ai"),
    "search-ai": ("search-ai", "locate"),
    "research-ai": ("research-ai", "research"),
    "docs-ai": ("docs-ai", "sources", "source-ai"),
    "spatial-tools": ("spatial-tools", "toolbox", "basic-analysis"),
}

TAB_SESSION_KEYS: dict[str, tuple[str, ...]] = {
    "clean-ai": ("cleanAi", "sheets", "sheetsAi", "datasetAi"),
    "search-ai": ("searchAi", "locate"),
    "research-ai": ("researchAi", "research"),
    "docs-ai": ("docsAi", "sources"),
    "spatial-tools": ("spatialTools", "toolbox"),
}

_TAB_ALIAS_TO_CANONICAL = {
    alias: canonical
    for canonical, aliases in TAB_TYPE_ALIASES.items()
    for alias in aliases
}

SHEETS_LAYER_CATALOG_PREFIXES = ("clean-ai-", "sheets-")
SHEETS_LAYER_KEY_PREFIXES = ("clean-ai:", "sheets:")


def canonical_tab_type(raw: object) -> str | None:
    if not isinstance(raw, str):
        return None
    return _TAB_ALIAS_TO_CANONICAL.get(raw.strip().lower())


def tab_session_payload(tab: dict, canonical: str) -> object:
    for key in TAB_SESSION_KEYS.get(canonical, ()):
        if tab.get(key) is not None:
            return tab.get(key)
    return None


def is_sheets_derived_layer(catalog_layer_id: str | None, layer_key: str | None) -> bool:
    cat = (catalog_layer_id or "").lower()
    key = (layer_key or "").lower()
    return any(cat.startswith(prefix) for prefix in SHEETS_LAYER_CATALOG_PREFIXES) or any(
        key.startswith(prefix) for prefix in SHEETS_LAYER_KEY_PREFIXES
    )
