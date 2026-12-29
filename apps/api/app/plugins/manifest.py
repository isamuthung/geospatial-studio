"""Manifest models for any contract 0.x.y. Unknown fields are ignored. A different major is refused."""

from __future__ import annotations

import re
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

SUPPORTED_MAJOR = 0
_SEMVER = re.compile(r"^(\d+)\.(\d+)\.(\d+)$")
_ACCENT = re.compile(r"^#[0-9A-Fa-f]{6}$")
_ICON_LIMIT = 32768


class ManifestError(ValueError):
    """The manifest cannot be used. The message is safe to show to the user."""


def _clean_short_label(value: Any) -> str | None:
    if not isinstance(value, str):
        return None
    text = value.strip()
    if not text or len(text) > 24:
        return None
    return text


def _clean_icon(value: Any) -> "Icon | None":
    """Keep a self-contained icon. A bad hint is dropped; the manifest still loads."""
    if not isinstance(value, dict):
        return None
    svg = value.get("svg") if isinstance(value.get("svg"), str) else None
    png = value.get("png_base64") if isinstance(value.get("png_base64"), str) else None
    svg_ok = bool(svg and svg.strip())
    png_ok = bool(png and png.strip())
    if svg_ok == png_ok:
        return None
    image = (svg if svg_ok else png) or ""
    if len(image) > _ICON_LIMIT:
        return None
    if svg_ok and not _svg_is_self_contained(image):
        return None
    if png_ok and not re.fullmatch(r"[A-Za-z0-9+/=\s]+", image):
        return None
    accent = value.get("accent")
    accent_text = accent.strip() if isinstance(accent, str) else ""
    return Icon(
        svg=image.strip() if svg_ok else None,
        png_base64=image.strip() if png_ok else None,
        accent=accent_text if _ACCENT.fullmatch(accent_text) else None,
    )


def _svg_is_self_contained(svg: str) -> bool:
    text = svg.strip()
    if not re.match(r"<svg[\s>]", text, re.IGNORECASE):
        return False
    if re.search(r"<\s*script[\s>]", text, re.IGNORECASE):
        return False
    if re.search(r"<\s*foreignObject[\s>]", text, re.IGNORECASE):
        return False
    if re.search(r"\son[a-z]+\s*=", text, re.IGNORECASE):
        return False
    if re.search(r"url\(\s*(?!#)", text, re.IGNORECASE):
        return False
    for match in re.finditer(r"""(?:xlink:)?href\s*=\s*["']([^"']*)["']""", text, re.IGNORECASE):
        target = match.group(1).strip()
        if target and not target.startswith("#"):
            return False
    return True


class FieldRole(BaseModel):
    model_config = ConfigDict(extra="ignore")

    key: str
    label: str
    type: Literal["string", "integer", "number", "date", "year", "category"]
    required: bool = False
    suggest: list[str] = Field(default_factory=list)
    categories: list[str] | None = None


class RasterExpectations(BaseModel):
    model_config = ConfigDict(extra="ignore")

    raster_kind: Literal["categorical", "continuous"]
    units: str | None = None
    code_scheme: str | None = None
    valid_codes: list[int] | None = None
    min: float | None = None
    max: float | None = None


class Slot(BaseModel):
    model_config = ConfigDict(extra="ignore")

    key: str
    label: str
    description: str = ""
    kind: Literal["vector", "raster", "any"]
    geometry: Literal["polygon", "line", "point"] | None = None
    required: bool = False
    multiple: bool = False
    is_target: bool = False
    context_radius_m: float | None = None
    field_roles: list[FieldRole] = Field(default_factory=list)
    raster: RasterExpectations | None = None
    short_label: str | None = None
    # Kind `any`: each added layer is read with one of these profiles.
    profiles: list[Any] = Field(default_factory=list)
    reserved_prefixes: list[str] = Field(default_factory=list)

    @field_validator("profiles", mode="before")
    @classmethod
    def _profiles(cls, value: Any) -> list[Any]:
        if not isinstance(value, list):
            return []
        parsed: list[Any] = []
        for item in value:
            if isinstance(item, Profile):
                parsed.append(item)
                continue
            if isinstance(item, dict):
                parsed.append(Profile.model_validate(item))
        return parsed

    @field_validator("reserved_prefixes", mode="before")
    @classmethod
    def _reserved(cls, value: Any) -> list[str]:
        if not isinstance(value, list):
            return []
        return [item.strip() for item in value if isinstance(item, str) and item.strip()]

    @field_validator("short_label", mode="before")
    @classmethod
    def _short_label(cls, value: Any) -> str | None:
        return _clean_short_label(value)


class Parameter(BaseModel):
    model_config = ConfigDict(extra="ignore")

    key: str
    label: str
    type: Literal["integer", "number", "string", "boolean", "enum", "enum_list", "int_list"]
    default: Any = None
    options: list[Any] | None = None
    help: str | None = None
    min: float | None = None
    max: float | None = None
    # Slot key, or any other section name. The form draws it with that section.
    group: str | None = None
    # Slot key. Hidden, and left out of the job, when that slot has no layer.
    depends_on: str | None = None
    short_label: str | None = None
    # Conditions on other parameters. Hidden, and left out of the job, while any is false.
    visible_when: list[dict[str, Any]] = Field(default_factory=list)

    @field_validator("short_label", mode="before")
    @classmethod
    def _short_label(cls, value: Any) -> str | None:
        return _clean_short_label(value)

    @field_validator("visible_when", mode="before")
    @classmethod
    def _visible_when(cls, value: Any) -> list[dict[str, Any]]:
        return _clean_visible_when(value)


class Profile(BaseModel):
    """How an `any` slot reads one layer. Parameter keys are local to the profile."""

    model_config = ConfigDict(extra="ignore")

    id: str
    label: str
    short_label: str | None = None
    help: str | None = None
    accepts: list[Literal["raster_continuous", "raster_categorical", "polygon", "line", "point"]]
    fallback_for: list[str] = Field(default_factory=list)
    field_roles: list[FieldRole] = Field(default_factory=list)
    parameters: list[Parameter] = Field(default_factory=list)
    context_radius_m: float | None = None
    default_prefix: str | None = None

    @field_validator("short_label", mode="before")
    @classmethod
    def _short_label(cls, value: Any) -> str | None:
        return _clean_short_label(value)

    @field_validator("fallback_for", mode="before")
    @classmethod
    def _fallback(cls, value: Any) -> list[str]:
        if not isinstance(value, list):
            return []
        return [item for item in value if isinstance(item, str) and item in _ACCEPTS]


_ACCEPTS = {"raster_continuous", "raster_categorical", "polygon", "line", "point"}


class OutputSpec(BaseModel):
    model_config = ConfigDict(extra="ignore")

    key: str
    kind: Literal["vector", "raster", "report", "bundle"]
    geometry: Literal["polygon", "line", "point"] | None = None
    description: str = ""
    label: str | None = None
    units: str | None = None


class ModelInfo(BaseModel):
    model_config = ConfigDict(extra="ignore")

    version: str
    trained_on: str | None = None
    validation_summary: str | None = None


class Icon(BaseModel):
    model_config = ConfigDict(extra="ignore")

    svg: str | None = None
    png_base64: str | None = None
    accent: str | None = None


class UiTab(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: str
    label: str
    description: str | None = None
    columns: Literal[1, 2] | None = None
    content: list[dict[str, Any]] = Field(default_factory=list)


class UiPreset(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: str
    label: str
    description: str = ""
    parameters: dict[str, Any] = Field(default_factory=dict)


class UiHints(BaseModel):
    model_config = ConfigDict(extra="ignore")

    tabs: list[UiTab] = Field(default_factory=list)
    presets: list[UiPreset] = Field(default_factory=list)
    widgets: dict[str, str] = Field(default_factory=dict)


class Manifest(BaseModel):
    model_config = ConfigDict(extra="ignore")

    contract_version: str
    id: str
    name: str
    version: str
    description: str = ""
    model: ModelInfo | None = None
    inputs: list[Slot]
    parameters: list[Parameter] = Field(default_factory=list)
    outputs: list[OutputSpec] = Field(default_factory=list)
    icon: Icon | None = None
    ui: UiHints | None = None
    capabilities: list[str] = Field(default_factory=list)

    @field_validator("capabilities", mode="before")
    @classmethod
    def _capabilities(cls, value: Any) -> list[str]:
        if not isinstance(value, list):
            return []
        return [item.strip() for item in value if isinstance(item, str) and item.strip()]

    @field_validator("icon", mode="before")
    @classmethod
    def _icon(cls, value: Any) -> Icon | None:
        return _clean_icon(value)

    @model_validator(mode="after")
    def _check_visible_when(self) -> "Manifest":
        by_key = {parameter.key: parameter for parameter in self.parameters}
        for parameter in self.parameters:
            parameter.visible_when = [
                condition
                for condition in parameter.visible_when
                if _condition_fits(condition, parameter, by_key)
            ]
        cyclic = _cyclic_parameters(self.parameters)
        for parameter in self.parameters:
            if parameter.key in cyclic:
                parameter.visible_when = []
        return self

    @field_validator("ui", mode="before")
    @classmethod
    def _ui(cls, value: Any) -> Any:
        if value is None or isinstance(value, UiHints):
            return value
        if not isinstance(value, dict):
            return None
        try:
            return UiHints.model_validate(value)
        except Exception:
            return None


def _clean_visible_when(value: Any) -> list[dict[str, Any]]:
    """Keep well-shaped conditions. A bad hint is dropped; the parameter stays visible."""
    items = value if isinstance(value, list) else [value]
    cleaned: list[dict[str, Any]] = []
    for item in items:
        if not isinstance(item, dict):
            continue
        param = item.get("param")
        if not isinstance(param, str) or not param.strip():
            continue
        tests = [key for key in ("equals", "in", "includes") if key in item]
        if len(tests) != 1:
            continue
        test = tests[0]
        if test == "in":
            choices = item.get("in")
            if not isinstance(choices, list) or not choices:
                continue
            cleaned.append({"param": param.strip(), "in": choices})
        else:
            cleaned.append({"param": param.strip(), test: item.get(test)})
    return cleaned


def _value_fits(parameter: Parameter, value: Any) -> bool:
    if parameter.type == "boolean":
        return isinstance(value, bool)
    if parameter.type == "integer":
        return isinstance(value, int) and not isinstance(value, bool)
    if parameter.type == "number":
        return isinstance(value, (int, float)) and not isinstance(value, bool)
    if parameter.type == "string":
        return isinstance(value, str)
    if parameter.type == "enum":
        return any(option == value or str(option) == str(value) for option in parameter.options or [])
    if parameter.type == "enum_list":
        return any(option == value or str(option) == str(value) for option in parameter.options or [])
    return False


def _condition_fits(condition: dict[str, Any], owner: Parameter, by_key: dict[str, Parameter]) -> bool:
    other = by_key.get(str(condition.get("param") or ""))
    if other is None or other.key == owner.key:
        return False
    if "includes" in condition:
        return other.type == "enum_list" and _value_fits(other, condition.get("includes"))
    if other.type in {"int_list", "enum_list"}:
        return False
    if "equals" in condition:
        return _value_fits(other, condition.get("equals"))
    choices = condition.get("in")
    return isinstance(choices, list) and all(_value_fits(other, choice) for choice in choices)


def _cyclic_parameters(parameters: list[Parameter]) -> set[str]:
    graph = {parameter.key: [str(item.get("param")) for item in parameter.visible_when] for parameter in parameters}
    cyclic: set[str] = set()
    state: dict[str, int] = {}

    def visit(key: str, stack: list[str]) -> None:
        state[key] = 1
        stack.append(key)
        for nxt in graph.get(key, []):
            if nxt not in graph:
                continue
            if state.get(nxt) == 1:
                cyclic.update(stack[stack.index(nxt) :])
            elif state.get(nxt) != 2:
                visit(nxt, stack)
        stack.pop()
        state[key] = 2

    for key in graph:
        if state.get(key) != 2:
            visit(key, [])
    return cyclic


def parse_manifest(payload: Any) -> Manifest:
    """Accept any contract 0.x.y. Refuse a different major or a missing target."""
    try:
        manifest = Manifest.model_validate(payload)
    except Exception as exc:
        raise ManifestError("The manifest does not match the plug-in contract.") from exc
    match = _SEMVER.fullmatch((manifest.contract_version or "").strip())
    if match is None:
        raise ManifestError("The manifest contract version is not a semantic version.")
    major = int(match.group(1))
    if major != SUPPORTED_MAJOR:
        raise ManifestError(
            f"This plug-in uses contract {manifest.contract_version}. "
            "This platform accepts contract 0.x."
        )
    targets = [slot for slot in manifest.inputs if slot.is_target]
    if len(targets) != 1:
        raise ManifestError("The manifest must declare exactly one target slot.")
    _check_any_slots(manifest)
    return manifest


def _check_any_slots(manifest: Manifest) -> None:
    """An `any` slot is a list of layers, each read with one profile."""
    for slot in manifest.inputs:
        profiles = [item for item in slot.profiles if isinstance(item, Profile)]
        slot.profiles = profiles
        if slot.kind != "any":
            continue
        label = slot.label or slot.key
        if not slot.multiple or slot.geometry is not None or slot.raster is not None or slot.field_roles:
            raise ManifestError(f"{label} must be a list of layers with profiles, not its own geometry or roles.")
        if not profiles:
            raise ManifestError(f"{label} needs at least one profile.")
        seen: set[str] = set()
        accepted: set[str] = set()
        fallbacks: dict[str, int] = {}
        for profile in profiles:
            if profile.id in seen:
                raise ManifestError(f"{label} repeats the profile {profile.id}.")
            seen.add(profile.id)
            if not profile.accepts:
                raise ManifestError(f"{profile.label or profile.id} must accept a layer kind.")
            accepted.update(profile.accepts)
            for kind in profile.fallback_for:
                if kind not in profile.accepts:
                    raise ManifestError(f"{profile.label or profile.id} falls back for a kind it does not accept.")
                fallbacks[kind] = fallbacks.get(kind, 0) + 1
            by_key = {parameter.key: parameter for parameter in profile.parameters}
            for parameter in profile.parameters:
                parameter.visible_when = [
                    condition
                    for condition in parameter.visible_when
                    if _condition_fits(condition, parameter, by_key)
                ]
            cyclic = _cyclic_parameters(profile.parameters)
            for parameter in profile.parameters:
                if parameter.key in cyclic:
                    parameter.visible_when = []
        for kind in accepted:
            if fallbacks.get(kind, 0) != 1:
                raise ManifestError(f"{label} needs exactly one fallback profile for {kind}.")
