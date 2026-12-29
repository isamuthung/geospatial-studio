"""Pluggable web discovery for Research AI / Bundles Collect.

Providers return a common hit shape; the orchestrator plans queries,
fans out across available providers, merges, and ranks.
"""

from app.services.web_search.orchestrator import discover_web_sources
from app.services.web_search.types import WebHit, WebSearchResult

__all__ = [
    "WebHit",
    "WebSearchResult",
    "discover_web_sources",
]
