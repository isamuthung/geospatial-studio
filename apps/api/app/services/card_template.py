"""Validate an optional feature-card template stored on a project layer."""

from __future__ import annotations

import re

_NAME = re.compile(r"^[A-Za-z0-9_][A-Za-z0-9_.-]{0,119}$")
_PATTERN = re.compile(r"^[\w.*?-]{1,80}$")
_FORMATS = {"raw", "number", "integer", "percent"}


def _name(value: object, label: str) -> str | None:
    if value is None or value == "":
        return None
    if not isinstance(value, str) or not _NAME.match(value) or value.startswith("__"):
        raise ValueError(f"{label} must be a field name.")
    return value


def _spec(raw: object, label: str) -> dict:
    if not isinstance(raw, dict):
        raise ValueError(f"{label} must be an object.")
    field = _name(raw.get("field"), f"{label} field")
    pattern = raw.get("pattern")
    if pattern is not None and pattern != "":
        if not isinstance(pattern, str) or not _PATTERN.match(pattern) or not any(
            ch in pattern for ch in "*?"
        ):
            raise ValueError(f"{label} pattern must be a name pattern such as *_pctile.")
    else:
        pattern = None
    if not field and not pattern:
        raise ValueError(f"{label} needs a field or a pattern.")
    out: dict = {}
    if field:
        out["field"] = field
    if pattern:
        out["pattern"] = pattern
    label_text = raw.get("label")
    if label_text not in (None, ""):
        if not isinstance(label_text, str) or len(label_text) > 80:
            raise ValueError(f"{label} label is too long.")
        out["label"] = label_text.strip()
    fmt = raw.get("format")
    if fmt not in (None, ""):
        if fmt not in _FORMATS:
            raise ValueError(f"{label} format is not supported.")
        out["format"] = fmt
    decimals = raw.get("decimals")
    if decimals is not None:
        if isinstance(decimals, bool) or not isinstance(decimals, (int, float)):
            raise ValueError(f"{label} decimals must be a number.")
        out["decimals"] = max(0, min(8, int(decimals)))
    units = raw.get("units")
    if units not in (None, ""):
        if not isinstance(units, str) or len(units.strip()) > 16:
            raise ValueError(f"{label} units are too long.")
        out["units"] = units.strip()
    return out


def _items(raw: object, label: str) -> list[dict]:
    if raw is None:
        return []
    if not isinstance(raw, list):
        raise ValueError(f"{label} must be a list.")
    if len(raw) > 40:
        raise ValueError(f"{label} has too many fields.")
    return [_spec(item, f"{label} {index + 1}") for index, item in enumerate(raw)]


def parse_card_template(raw: object) -> dict | None:
    """Return a stored template, or None to clear it. Raises ValueError when invalid."""
    if raw is None:
        return None
    if not isinstance(raw, dict):
        raise ValueError("Card template must be an object.")
    header = _name(raw.get("headerField"), "Header")
    subheader = _name(raw.get("subheaderField"), "Subheader")
    blocks_in = raw.get("blocks", [])
    if not isinstance(blocks_in, list):
        raise ValueError("Card blocks must be a list.")
    if len(blocks_in) > 24:
        raise ValueError("A card can have at most 24 blocks.")
    blocks: list[dict] = []
    for index, entry in enumerate(blocks_in):
        if not isinstance(entry, dict):
            raise ValueError(f"Block {index + 1} must be an object.")
        kind = entry.get("type")
        block_id = entry.get("id")
        if not isinstance(block_id, str) or not block_id.strip() or len(block_id) > 40:
            block_id = f"b{index + 1}"
        else:
            block_id = block_id.strip()
        if kind == "fields":
            blocks.append({"id": block_id, "type": "fields", "items": _items(entry.get("items"), "Fields")})
        elif kind == "bars":
            scale = entry.get("scale") or "fixed"
            if scale not in ("fixed", "symmetric"):
                raise ValueError("Bar scale must be fixed or symmetric.")
            block: dict = {
                "id": block_id,
                "type": "bars",
                "scale": scale,
                "items": _items(entry.get("items"), "Bars"),
            }
            for key, default in (("min", 0), ("max", 100)):
                if key not in entry and scale == "symmetric":
                    continue
                value = entry.get(key, default)
                if isinstance(value, bool) or not isinstance(value, (int, float)):
                    raise ValueError(f"Bar {key} must be a number.")
                block[key] = float(value)
            blocks.append(block)
        elif kind == "list":
            field = _name(entry.get("field"), "List field")
            if not field:
                raise ValueError("A list block needs a field.")
            delimiter = entry.get("delimiter", ",")
            if not isinstance(delimiter, str) or len(delimiter) > 8:
                raise ValueError("List delimiter is too long.")
            block = {"id": block_id, "type": "list", "field": field, "delimiter": delimiter or ","}
            label = entry.get("label")
            if label not in (None, ""):
                if not isinstance(label, str) or len(label) > 80:
                    raise ValueError("List label is too long.")
                block["label"] = label.strip()
            blocks.append(block)
        elif kind == "text":
            text = entry.get("text", "")
            if not isinstance(text, str) or len(text) > 500:
                raise ValueError("Text block is too long.")
            blocks.append({"id": block_id, "type": "text", "text": text})
        else:
            raise ValueError(f"Block {index + 1} type is not supported.")
    out: dict = {"blocks": blocks}
    if header:
        out["headerField"] = header
    if subheader:
        out["subheaderField"] = subheader
    return out
