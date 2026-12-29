"""Shared types for web discovery providers."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any


@dataclass
class WebHit:
    url: str
    title: str
    snippet: str = ""
    provider: str = ""
    score: float = 0.0
    # Extra provider metadata (Exa score, Tavily raw, etc.).
    meta: dict[str, Any] = field(default_factory=dict)


@dataclass
class WebSearchResult:
    hits: list[WebHit] = field(default_factory=list)
    providers_used: list[str] = field(default_factory=list)
    queries: list[str] = field(default_factory=list)
    trace: dict[str, Any] = field(default_factory=dict)
