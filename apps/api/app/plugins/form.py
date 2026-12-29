"""Manifest-driven plug-in configuration. No plug-in-specific rules live here."""

from __future__ import annotations

import json
import re
from typing import Any

from app.plugins.manifest import Manifest, Profile
from app.plugins.paths import request_relpath, validate_run_id
from app.plugins.profiles import prefix_ok, profile_accepts

CHECK_RUN_ID = "check_preview"
IGNORE_VALUE = "__ignore__"
_KEY = re.compile(r"^[A-Za-z0-9_-]+$")
_INT = re.compile(r"-?\d+")


def form_issues(
    manifest: Manifest,
    config: dict[str, Any],
    *,
    known_fields: dict[str, set[str]] | None = None,
    distinct_values: dict[str, list[str]] | None = None,
    missing_sources: set[str] | None = None,
) -> list[str]:
    """Messages that block a run. Field and value checks run when those lookups are provided."""
    issues: list[str] = []
    used_prefixes: set[str] = set()
    for slot in _slots_required_first(manifest):
        rows = _assignments(config, slot.key)
        label = slot.label or slot.key
        if slot.required and not rows:
            issues.append(f"{label} needs a layer.")
        if not slot.multiple and len(rows) > 1:
            issues.append(f"{label} accepts one layer.")
        for index, row in enumerate(rows):
            source_key = f"{row['sourceKind']}:{row['sourceId']}"
            if missing_sources and source_key in missing_sources:
                issues.append(f"{label} uses a layer that is no longer available.")
                continue
            if slot.kind == "any":
                issues.extend(
                    _any_entry_issues(
                        slot,
                        row,
                        index,
                        label,
                        fields=None if known_fields is None else known_fields.get(source_key, set()),
                        distinct_values=distinct_values,
                        source_key=source_key,
                        used_prefixes=used_prefixes,
                    )
                )
                continue
            if slot.kind != "vector":
                continue
            fields = None if known_fields is None else known_fields.get(source_key, set())
            for role in slot.field_roles:
                chosen = row["fieldMap"].get(role.key) or ""
                role_label = role.label or role.key
                if role.required and not chosen:
                    issues.append(f"{role_label} on {label} needs a field.")
                    continue
                if not chosen:
                    continue
                if fields is not None and chosen not in fields:
                    issues.append(
                        f"{role_label} on {label} is mapped to a field that is not on this layer."
                    )
                    continue
                if role.type != "category" or not role.categories:
                    continue
                if distinct_values is None:
                    continue
                values = distinct_values.get(f"{source_key}:{chosen}")
                if values is None:
                    continue
                mapped = row["valueMap"].get(role.key) or {}
                allowed = set(role.categories) | {IGNORE_VALUE}
                pending = [
                    value
                    for value in values
                    if not isinstance(mapped.get(value), str) or mapped.get(value) not in allowed
                ]
                if pending:
                    issues.append(
                        f"Map each {role_label} value on {label}, or choose Ignore."
                    )
    issues.extend(_parameter_issues(manifest, config))
    return issues


def _job_context(raw: dict[str, Any] | None) -> dict[str, str]:
    if not isinstance(raw, dict):
        return {}
    out: dict[str, str] = {}
    for key in ("project_name", "study_area_name", "run_label"):
        value = raw.get(key)
        if isinstance(value, str) and value.strip():
            out[key] = value.strip()[:200]
    return out


def build_job_request(
    manifest: Manifest,
    config: dict[str, Any],
    *,
    names: dict[str, str] | None = None,
    catalog_ids: dict[str, str] | None = None,
    citations: dict[str, dict[str, Any]] | None = None,
    context: dict[str, Any] | None = None,
    run_id: str | None = None,
) -> dict[str, Any]:
    """Job body for validate and for a run. Paths are relative and use forward slashes.

    ``catalog_ids`` maps ``project_layer:{id}`` → catalog source id so request.json
    records which catalog raster a project layer was exported from.
    ``citations`` uses the same keys. A missing or empty citation is omitted.
    ``context`` is the optional request-level project, study area, and run label.
    """
    run_id = validate_run_id(run_id or CHECK_RUN_ID)
    inputs: dict[str, list[dict[str, Any]]] = {}
    for slot in manifest.inputs:
        rows = _assignments(config, slot.key)
        if not rows:
            continue
        if not _KEY.fullmatch(slot.key):
            continue
        entries = []
        for index, row in enumerate(rows):
            source_key = f"{row['sourceKind']}:{row['sourceId']}"
            profile = _profile(slot, row.get("profile")) if slot.kind == "any" else None
            roles = profile.field_roles if profile is not None else slot.field_roles
            field_map = {
                role.key: row["fieldMap"][role.key]
                for role in roles
                if row["fieldMap"].get(role.key)
            }
            value_map = {
                role.key: {
                    str(source): str(target)
                    for source, target in (row["valueMap"].get(role.key) or {}).items()
                    if isinstance(source, str) and isinstance(target, str) and target
                }
                for role in roles
                if role.type == "category" and row["valueMap"].get(role.key)
            }
            value_map = {key: mapping for key, mapping in value_map.items() if mapping}
            source_name = (names or {}).get(source_key) or ""
            layer_kind = row.get("layerKind") or slot.kind
            if layer_kind not in {"raster", "vector"}:
                layer_kind = "raster" if slot.kind == "raster" else "vector"
            extension = "tif" if layer_kind == "raster" else "gpkg"
            catalog_id = None
            if row["sourceKind"] == "catalog_source":
                catalog_id = row["sourceId"]
            elif row["sourceKind"] == "project_layer" and catalog_ids:
                catalog_id = catalog_ids.get(source_key) or catalog_ids.get(str(row["sourceId"]))
            entry: dict[str, Any] = {
                "path": request_relpath(run_id, "inputs", slot.key, f"{index}.{extension}"),
                "layer": None if layer_kind == "raster" else "data",
                "source": {
                    "platform_layer_id": row["sourceId"] if row["sourceKind"] == "project_layer" else None,
                    "catalog_source_id": catalog_id,
                    "name": source_name or None,
                },
                "field_map": field_map,
                "value_map": value_map,
            }
            if profile is not None:
                entry["profile"] = profile.id
                entry["prefix"] = row.get("prefix") or ""
                entry["options"] = _profile_options(profile, row.get("options") or {})
            citation = (citations or {}).get(source_key) or (citations or {}).get(str(row["sourceId"]))
            if isinstance(citation, dict) and citation:
                entry["citation"] = citation
            entries.append(entry)
        if entries:
            inputs[slot.key] = entries
    body: dict[str, Any] = {
        "contract_version": manifest.contract_version,
        "run_id": run_id,
        "inputs": inputs,
        "parameters": resolved_parameters(manifest, config),
    }
    job_context = _job_context(context)
    if job_context:
        body["context"] = job_context
    return body


def catalog_ids_from_layers(layers: list[Any]) -> dict[str, str]:
    """``project_layer:{id}`` → catalog source id when the features come from that source.

    A copied id on a service output, plug-in result, buffer, or a filter that
    changed the geometry type is bookkeeping. The plug-in must not treat those
    features as the catalog source.
    """
    out: dict[str, str] = {}
    for layer in layers:
        layer_id = getattr(layer, "id", None)
        catalog_id = plugin_catalog_source_id(layer)
        if layer_id is None or catalog_id is None:
            continue
        out[f"project_layer:{layer_id}"] = catalog_id
        out[str(layer_id)] = catalog_id
    return out


def plugin_catalog_source_id(layer: Any) -> str | None:
    """Catalog id to record on a plug-in input, or none for a derived product."""
    catalog_id = getattr(layer, "catalog_source_id", None)
    if catalog_id is None or _derived_product(layer):
        return None
    return str(catalog_id)


def _derived_product(layer: Any) -> bool:
    dimension = str(getattr(layer, "dimension", "") or "").lower()
    if dimension in {"service", "plugin"}:
        return True
    key = str(getattr(layer, "layer_key", "") or "")
    if key.startswith(("service:", "plugin:")):
        return True
    lineage = getattr(layer, "lineage", None)
    if isinstance(lineage, dict):
        if str(lineage.get("tool") or "") in {"buffer", "plugin", "service"}:
            return True
        if _geometry_changed(lineage):
            return True
    raw = getattr(layer, "error_message", None)
    if isinstance(raw, str) and raw.startswith("{"):
        try:
            payload = json.loads(raw)
        except json.JSONDecodeError:
            payload = None
        if isinstance(payload, dict) and _geometry_changed(payload):
            return True
    return False


def _geometry_changed(payload: dict[str, Any]) -> bool:
    source = payload.get("sourceGeometry") or payload.get("source_geometry")
    output = payload.get("geometry") or payload.get("geometryKind") or payload.get("outputGeometry")
    if not isinstance(source, str) or not isinstance(output, str):
        return False
    left = source.strip().lower()
    right = output.strip().lower()
    return bool(left) and bool(right) and left != right


def parameter_shown(
    manifest: Manifest,
    config: dict[str, Any],
    param: Any,
    _stack: set[str] | None = None,
) -> bool:
    """False when depends_on has no layer, or visible_when is false, including a hidden parent."""
    if not parameter_active(manifest, config, getattr(param, "depends_on", None)):
        return False
    conditions = getattr(param, "visible_when", None) or []
    if not conditions:
        return True
    stack = _stack if _stack is not None else set()
    if param.key in stack:
        return False
    by_key = {item.key: item for item in manifest.parameters}
    raw = config.get("parameters") if isinstance(config.get("parameters"), dict) else {}
    stack.add(param.key)
    try:
        for condition in conditions:
            if not isinstance(condition, dict):
                return False
            other = by_key.get(str(condition.get("param") or ""))
            if other is None or not parameter_shown(manifest, config, other, stack):
                return False
            value = raw.get(other.key, other.default)
            if not _condition_holds(condition, value):
                return False
        return True
    finally:
        stack.discard(param.key)


def _same_value(left: Any, right: Any) -> bool:
    if left == right:
        return True
    if isinstance(left, bool) or isinstance(right, bool) or left is None or right is None:
        return False
    return str(left) == str(right)


def _condition_holds(condition: dict[str, Any], value: Any) -> bool:
    if "equals" in condition:
        return _same_value(value, condition.get("equals"))
    if "in" in condition:
        choices = condition.get("in")
        return isinstance(choices, list) and any(_same_value(value, choice) for choice in choices)
    if "includes" in condition:
        items = value if isinstance(value, list) else []
        return any(_same_value(item, condition.get("includes")) for item in items)
    return False


def parameter_active(manifest: Manifest, config: dict[str, Any], depends_on: str | None) -> bool:
    """Hide a parameter only when `depends_on` names a slot that has no layer.

    A dependency that is not a slot stays visible. The plug-in ignores a value
    sent for an empty slot, so omitting it is the contract's request shape.
    """
    if not depends_on:
        return True
    if depends_on not in {slot.key for slot in manifest.inputs}:
        return True
    return any(True for _row in _assignments(config, depends_on))


def resolved_parameters(manifest: Manifest, config: dict[str, Any]) -> dict[str, Any]:
    raw = config.get("parameters") if isinstance(config.get("parameters"), dict) else {}
    resolved: dict[str, Any] = {}
    for param in manifest.parameters:
        if not parameter_shown(manifest, config, param):
            continue
        value = raw.get(param.key, param.default)
        if param.type == "int_list":
            parsed = parse_int_list(value)
            resolved[param.key] = parsed if parsed is not None else value
        elif param.type == "enum_list":
            resolved[param.key] = parse_enum_list(value, param.options or [])
        else:
            resolved[param.key] = value
    return resolved


def parse_int_list(value: Any) -> list[int] | None:
    if isinstance(value, list):
        if all(_is_int(item) for item in value):
            return [int(item) for item in value]
        return None
    if isinstance(value, str):
        parts = [part.strip() for part in value.split(",")]
        parts = [part for part in parts if part]
        if not parts:
            return [] if not value.strip() else None
        if any(_INT.fullmatch(part) is None for part in parts):
            return None
        return [int(part) for part in parts]
    return None


def parse_enum_list(value: Any, options: list[Any]) -> list[Any]:
    """Distinct listed choices, in the order given. An empty list is allowed.

    ``8`` and ``"8"`` both match an option of either type. Unknown choices are dropped.
    """
    if isinstance(value, str):
        items: list[Any] = [part.strip() for part in value.split(",") if part.strip()]
    elif isinstance(value, list):
        items = list(value)
    elif value is None or value == "":
        items = []
    else:
        items = [value]
    chosen = []
    for item in items:
        match = next((option for option in options if option == item or str(option) == str(item)), None)
        if match is not None and match not in chosen:
            chosen.append(match)
    return chosen


def file_pending_report(report: dict[str, Any]) -> tuple[bool, list[str], str | None]:
    """Drop path errors from a validate report made before files are exported."""
    errors = report.get("errors") if isinstance(report.get("errors"), list) else []
    real = [error for error in errors if isinstance(error, dict) and not _file_not_ready(error)]
    messages = [
        str(error.get("message") or "The plug-in rejected an input.")
        for error in real
    ]
    if real:
        return False, messages, None
    if errors:
        return True, [], "The plug-in will check the files when a run starts."
    ok = bool(report.get("ok"))
    return ok, [], None if ok else "The plug-in rejected the configuration."


def _file_not_ready(error: dict[str, Any]) -> bool:
    if str(error.get("code") or "") == "PATH":
        return True
    message = str(error.get("message") or "").lower()
    return "not a file" in message or "does not exist" in message


def _parameter_issues(manifest: Manifest, config: dict[str, Any]) -> list[str]:
    raw = config.get("parameters") if isinstance(config.get("parameters"), dict) else {}
    issues: list[str] = []
    for param in manifest.parameters:
        if not parameter_shown(manifest, config, param):
            continue
        if param.key not in raw:
            continue
        value = raw.get(param.key)
        label = param.label or param.key
        if param.type == "integer":
            if not _is_int(value):
                issues.append(f"{label} must be a whole number.")
                continue
            issues.extend(_range_issue(label, float(value), param.min, param.max))
        elif param.type == "number":
            if isinstance(value, bool) or not isinstance(value, (int, float)):
                issues.append(f"{label} must be a number.")
                continue
            issues.extend(_range_issue(label, float(value), param.min, param.max))
        elif param.type == "boolean":
            if not isinstance(value, bool):
                issues.append(f"{label} must be on or off.")
        elif param.type == "string":
            if not isinstance(value, str):
                issues.append(f"{label} must be text.")
        elif param.type == "enum":
            options = param.options or []
            if value not in options:
                issues.append(f"{label} must be one of the listed choices.")
        elif param.type == "int_list":
            parsed = parse_int_list(value)
            if parsed is None:
                issues.append(f"{label} must be whole numbers separated by commas.")
                continue
            for item in parsed:
                issues.extend(_range_issue(f"{label} ({item:g})", float(item), param.min, param.max))
        elif param.type == "enum_list":
            if not isinstance(value, list):
                issues.append(f"{label} must be a list of the listed choices.")
                continue
            allowed = {str(option) for option in (param.options or [])}
            if any(str(item) not in allowed for item in value):
                issues.append(f"{label} must use the listed choices.")
    return issues


def _range_issue(label: str, value: float, low: float | None, high: float | None) -> list[str]:
    if low is not None and value < low:
        return [f"{label} must be at least {low:g}."]
    if high is not None and value > high:
        return [f"{label} must be at most {high:g}."]
    return []


def _assignments(config: dict[str, Any], slot_key: str) -> list[dict[str, Any]]:
    slots = config.get("slots")
    if not isinstance(slots, dict):
        return []
    raw = slots.get(slot_key)
    if not isinstance(raw, list):
        return []
    rows = []
    for item in raw:
        if not isinstance(item, dict):
            continue
        kind = item.get("sourceKind")
        source_id = item.get("sourceId")
        if kind not in {"project_layer", "catalog_source"} or not isinstance(source_id, str):
            continue
        source_id = source_id.strip()
        if not source_id:
            continue
        field_map = item.get("fieldMap") if isinstance(item.get("fieldMap"), dict) else {}
        value_map = item.get("valueMap") if isinstance(item.get("valueMap"), dict) else {}
        layer_kind = item.get("layerKind")
        geometry = item.get("geometry")
        options = item.get("options") if isinstance(item.get("options"), dict) else {}
        rows.append(
            {
                "sourceKind": kind,
                "sourceId": source_id,
                "fieldMap": {
                    str(key): str(name)
                    for key, name in field_map.items()
                    if isinstance(key, str) and isinstance(name, str) and name.strip()
                },
                "valueMap": {
                    str(role): mapping
                    for role, mapping in value_map.items()
                    if isinstance(role, str) and isinstance(mapping, dict)
                },
                "layerKind": layer_kind if layer_kind in {"vector", "raster"} else None,
                "geometry": geometry if isinstance(geometry, str) else None,
                "profile": item.get("profile") if isinstance(item.get("profile"), str) else None,
                "prefix": item.get("prefix").strip() if isinstance(item.get("prefix"), str) else "",
                "options": options,
            }
        )
    return rows


def _profile(slot: Any, profile_id: str | None) -> Profile | None:
    if not profile_id:
        return None
    found = next((item for item in slot.profiles if isinstance(item, Profile) and item.id == profile_id), None)
    return found


def _profile_param_shown(parameters: list[Any], values: dict[str, Any], param: Any, stack: set[str] | None = None) -> bool:
    conditions = getattr(param, "visible_when", None) or []
    if not conditions:
        return True
    visiting = stack if stack is not None else set()
    if param.key in visiting:
        return False
    by_key = {item.key: item for item in parameters}
    visiting.add(param.key)
    try:
        for condition in conditions:
            other = by_key.get(str(condition.get("param") or ""))
            if other is None or not _profile_param_shown(parameters, values, other, visiting):
                return False
            value = values.get(other.key, other.default)
            if not _condition_holds(condition, value):
                return False
        return True
    finally:
        visiting.discard(param.key)


def _profile_options(profile: Profile, raw: dict[str, Any]) -> dict[str, Any]:
    resolved: dict[str, Any] = {}
    for param in profile.parameters:
        if not _profile_param_shown(profile.parameters, raw, param):
            continue
        value = raw.get(param.key, param.default)
        if param.type == "int_list":
            parsed = parse_int_list(value)
            resolved[param.key] = parsed if parsed is not None else value
        elif param.type == "enum_list":
            resolved[param.key] = parse_enum_list(value, param.options or [])
        else:
            resolved[param.key] = value
    return resolved


def _any_entry_issues(
    slot: Any,
    row: dict[str, Any],
    index: int,
    label: str,
    *,
    fields: set[str] | None,
    distinct_values: dict[str, list[str]] | None,
    source_key: str,
    used_prefixes: set[str],
) -> list[str]:
    issues: list[str] = []
    where = f"{label} layer {index + 1}"
    layer_kind = row.get("layerKind") or "vector"
    geometry = row.get("geometry")
    profile = _profile(slot, row.get("profile"))
    chosen = profile if profile is not None and profile_accepts(profile, layer_kind, geometry) else None
    if chosen is None:
        issues.append(f"{where} needs a profile for this layer.")
    prefix = row.get("prefix") or ""
    reserved = set(slot.reserved_prefixes or [])
    if not prefix_ok(prefix) or prefix in reserved or prefix in used_prefixes:
        issues.append(f"{where} needs a unique prefix of lowercase letters, numbers, and underscores.")
    elif prefix:
        used_prefixes.add(prefix)
    if chosen is None:
        return issues
    profile = chosen
    for role in profile.field_roles:
        chosen = row["fieldMap"].get(role.key) or ""
        role_label = role.label or role.key
        if role.required and not chosen:
            issues.append(f"{role_label} on {where} needs a field.")
            continue
        if not chosen or fields is None:
            continue
        if chosen not in fields:
            issues.append(f"{role_label} on {where} is mapped to a field that is not on this layer.")
            continue
        if role.type != "category" or not role.categories or distinct_values is None:
            continue
        values = distinct_values.get(f"{source_key}:{chosen}")
        if values is None:
            continue
        mapped = row["valueMap"].get(role.key) or {}
        allowed = set(role.categories) | {IGNORE_VALUE}
        pending = [
            value
            for value in values
            if not isinstance(mapped.get(value), str) or mapped.get(value) not in allowed
        ]
        if pending:
            issues.append(f"Map each {role_label} value on {where}, or choose Ignore.")
    return issues


def _slots_required_first(manifest: Manifest):
    return sorted(manifest.inputs, key=lambda slot: (not slot.required, slot.label.lower()))


def _is_int(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)
