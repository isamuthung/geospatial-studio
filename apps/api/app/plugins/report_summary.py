"""Generic view of a plug-in report: counts, warnings, metrics, fields, rasters."""

from __future__ import annotations

from typing import Any


def summarize_report(report: dict[str, Any] | None) -> dict[str, Any] | None:
    if not isinstance(report, dict):
        return None
    platform = report.get("_platform") if isinstance(report.get("_platform"), dict) else {}
    notes = platform.get("styleNotes") if isinstance(platform.get("styleNotes"), list) else []
    return {
        "counts": _numbers(report.get("counts")),
        "warnings": _warnings(report.get("warnings")),
        "metrics": _metrics(report.get("metrics")),
        "modelVersion": _model_version(report.get("model_version")),
        "fields": _fields(report.get("fields")),
        "rasters": _rasters(report.get("rasters")),
        "styleNotes": [str(note) for note in notes if str(note).strip()],
        "inputsMissing": _strings(report.get("inputs_missing")),
        "skipReasons": _numbers(report.get("skip_reasons")),
    }


def store_style_notes(report: dict[str, Any] | None, notes: list[str]) -> dict[str, Any] | None:
    if not isinstance(report, dict):
        return None
    stored = dict(report)
    platform = dict(stored.get("_platform") or {}) if isinstance(stored.get("_platform"), dict) else {}
    platform["styleNotes"] = notes
    stored["_platform"] = platform
    return stored


def _numbers(value: Any) -> dict[str, float]:
    if not isinstance(value, dict):
        return {}
    out: dict[str, float] = {}
    for key, item in value.items():
        if isinstance(item, bool) or not isinstance(item, (int, float)):
            continue
        out[str(key)] = item
    return out


def _strings(value: Any) -> list[str]:
    if not isinstance(value, list):
        return []
    return [str(item) for item in value if isinstance(item, str) and item.strip()]


def _warnings(value: Any) -> list[dict[str, Any]]:
    if not isinstance(value, list):
        return []
    rows = []
    for item in value:
        if isinstance(item, str) and item.strip():
            rows.append({"code": "", "message": item.strip(), "count": None})
            continue
        if not isinstance(item, dict):
            continue
        count = item.get("count")
        rows.append(
            {
                "code": str(item.get("code") or ""),
                "message": str(item.get("message") or ""),
                "count": count if isinstance(count, (int, float)) and not isinstance(count, bool) else None,
            }
        )
    return rows


def _fields(value: Any) -> list[dict[str, Any]]:
    if not isinstance(value, dict):
        return []
    rows = []
    for layer, docs in value.items():
        if not isinstance(docs, list):
            continue
        for doc in docs:
            if not isinstance(doc, dict) or not isinstance(doc.get("name"), str):
                continue
            rows.append(
                {
                    "layer": str(layer),
                    "name": doc["name"],
                    "type": doc.get("type") if isinstance(doc.get("type"), str) else None,
                    "units": doc.get("units") if isinstance(doc.get("units"), str) else None,
                    "description": doc.get("description") if isinstance(doc.get("description"), str) else "",
                }
            )
    return rows


def _model_version(value: Any) -> str | None:
    """Missing and null are the same: a plug-in without a model has neither."""
    if not isinstance(value, str) or not value.strip():
        return None
    return value.strip()


def _raster_kind(doc: dict[str, Any]) -> str | None:
    raw = doc.get("kind")
    if not isinstance(raw, str) or not raw.strip():
        raw = doc.get("raster_kind")
    if not isinstance(raw, str) or not raw.strip():
        return None
    return raw.strip().lower()


def _categories_from_description(description: str) -> list[dict[str, Any]] | None:
    """Parse '0 unburned, 1 surface, 2 passive crown' style labels from description text."""
    import re

    text = (description or "").strip()
    if not text:
        return None
    matches = re.findall(
        r"(?<![.\d])(\d+)\s+([A-Za-z][A-Za-z0-9 /_-]*?)(?=\s*,\s*\d+\s+[A-Za-z]|\s*;|\s*$)",
        text,
    )
    if len(matches) < 2:
        return None
    rows: list[dict[str, Any]] = []
    for value, label in matches:
        cleaned = label.strip().rstrip(",")
        if not cleaned:
            continue
        rows.append({"value": int(value), "label": cleaned})
    return rows or None


def _raster_categories(value: Any) -> list[dict[str, Any]] | dict[str, str] | None:
    if isinstance(value, list):
        rows = []
        for item in value:
            if not isinstance(item, dict):
                continue
            label = item.get("label")
            val = item.get("value")
            if val is None or not isinstance(label, str):
                continue
            row: dict[str, Any] = {"value": val, "label": label.strip()}
            color = item.get("color")
            if isinstance(color, str) and color.strip():
                row["color"] = color.strip()
            rows.append(row)
        return rows or None
    if isinstance(value, dict):
        out: dict[str, str] = {}
        for k, v in value.items():
            if isinstance(v, str) and v.strip():
                out[str(k)] = v.strip()
        return out or None
    return None


def _rasters(value: Any) -> list[dict[str, Any]]:
    """report.json rasters: key → {band, units, nodata, description, kind, categories}."""
    if not isinstance(value, dict):
        return []
    rows = []
    for key, doc in value.items():
        if not isinstance(doc, dict):
            continue
        nodata = doc.get("nodata")
        description = doc.get("description") if isinstance(doc.get("description"), str) else ""
        kind = _raster_kind(doc)
        categories = _raster_categories(doc.get("categories"))
        if categories is None and description:
            categories = _categories_from_description(description)
            if categories is not None and kind is None:
                kind = "categorical"
        if kind is None and isinstance(doc.get("units"), str) and doc.get("units").strip():
            kind = "continuous"
        rows.append(
            {
                "key": str(key),
                "band": doc.get("band") if isinstance(doc.get("band"), str) else None,
                "units": doc.get("units") if isinstance(doc.get("units"), str) else None,
                "nodata": nodata if isinstance(nodata, (int, float)) and not isinstance(nodata, bool) else None,
                "description": description,
                "kind": kind,
                "categories": categories,
            }
        )
    return rows


def _metrics(value: Any) -> list[dict[str, str]]:
    rows: list[dict[str, str]] = []
    _walk(value, "", rows, 0)
    return rows


def _walk(value: Any, prefix: str, rows: list[dict[str, str]], depth: int) -> None:
    if depth > 4:
        return
    if isinstance(value, dict):
        for key, item in value.items():
            if str(key).startswith("_"):
                continue
            name = f"{prefix}.{key}" if prefix else str(key)
            _walk(item, name, rows, depth + 1)
        return
    if isinstance(value, list):
        shown = ", ".join(str(item) for item in value[:12])
        if prefix:
            rows.append({"name": prefix, "value": shown})
        return
    if isinstance(value, (int, float, str, bool)) or value is None:
        if prefix:
            rows.append({"name": prefix, "value": "" if value is None else str(value)})
