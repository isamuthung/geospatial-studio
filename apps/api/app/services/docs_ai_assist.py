"""Optional OpenAI assist to normalize a deterministic Bundle JSON (Docs AI Phase 6).

Deterministic chrome removal / uniqueness remain SSOT. AI rewrite is disabled:
the structured schema historically stripped href segments, boxes, and tables.
"""

from __future__ import annotations

from typing import Any


async def maybe_normalize_bundle_with_ai(
    bundle: dict[str, Any],
) -> dict[str, Any]:
    """Return the deterministic Bundle unchanged.

    Kept as a no-op hook so callers/tests stay stable. Do not re-enable AI
    reshape without a schema that preserves segments, itemSegments, box, table,
    and figure blocks.
    """
    return bundle
