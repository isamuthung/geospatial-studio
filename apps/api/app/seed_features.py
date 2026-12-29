"""Bundled catalog GeoJSON fixtures under ``app/seed/`` (repo SSOT).

Study-boundary pairs (US States Fast / Detailed) ship as committed files so
local Docker and Neon stay aligned without re-fetching ArcGIS.
"""

from __future__ import annotations

import gzip
import json
from pathlib import Path
from typing import Any

SEED_DIR = Path(__file__).resolve().parent / "seed"


def resolve_seed_features_path(relative: str) -> Path:
    rel = (relative or "").strip().replace("\\", "/").lstrip("/")
    if not rel or ".." in rel.split("/"):
        raise ValueError(f"Invalid seedFeatures path: {relative!r}")
    path = (SEED_DIR / rel).resolve()
    if not str(path).startswith(str(SEED_DIR.resolve())):
        raise ValueError(f"seedFeatures escapes seed dir: {relative!r}")
    if not path.is_file():
        raise FileNotFoundError(f"Missing seed features file: {path}")
    return path


def load_seed_feature_collection(relative: str) -> dict[str, Any]:
    """Load a FeatureCollection from ``app/seed/<relative>`` (.geojson or .gz)."""
    path = resolve_seed_features_path(relative)
    raw = path.read_bytes()
    name = path.name.lower()
    if name.endswith(".gz") or name.endswith(".geojson.gz"):
        raw = gzip.decompress(raw)
    data = json.loads(raw.decode("utf-8"))
    if not isinstance(data, dict) or data.get("type") != "FeatureCollection":
        raise ValueError(f"{path.name} is not a GeoJSON FeatureCollection")
    feats = data.get("features")
    if not isinstance(feats, list):
        raise ValueError(f"{path.name} has no features array")
    return data
