"""Dataset citations for catalog sources, derived layers, and plug-in jobs.

A citation travels with a clip, filter, or buffer. The catalog id on the plug-in
request does not: that id means the features are still the catalog rows.
"""

from __future__ import annotations

import json
import re
from datetime import datetime
from typing import Any
from uuid import UUID

from app.models import CatalogSource, ProjectLayer

_YEAR = re.compile(r"\b((?:19|20)\d{2})\b")
_DATE = re.compile(r"^(\d{4}-\d{2}-\d{2})")
_URL = re.compile(r"^https?://", re.I)

NOTE_CLIP = "clipped to study area"
NOTE_FILTER = "filtered"
NOTE_BUFFER = "buffered"


def _text(value: Any, limit: int = 300) -> str | None:
    if value is None:
        return None
    text = str(value).strip()
    if not text:
        return None
    return text[:limit]


def _year(value: Any) -> int | None:
    match = _YEAR.search(str(value or ""))
    if not match:
        return None
    return int(match.group(1))


def _accessed(value: Any) -> str | None:
    text = _text(value, 40)
    if not text:
        return None
    match = _DATE.match(text)
    return match.group(1) if match else None


def _url(value: Any) -> str | None:
    text = _text(value, 1000)
    if not text or not _URL.match(text):
        return None
    return text


def clean_citation(raw: dict[str, Any] | None) -> dict[str, Any] | None:
    """Keep contract keys, plus note. Drop empties. Year is an integer when it is a year."""
    if not isinstance(raw, dict):
        return None
    title = _text(raw.get("title"))
    publisher = _text(raw.get("publisher"), 200)
    year = raw.get("year")
    year_n = year if isinstance(year, int) and 1800 <= year <= 2200 else _year(year)
    version = _text(raw.get("version"), 80)
    if version and year_n is not None and version == str(year_n):
        version = None
    url = _url(raw.get("url"))
    accessed = _accessed(raw.get("accessed"))
    license_ = _text(raw.get("license"), 200)
    note = _text(raw.get("note"), 160)
    out: dict[str, Any] = {}
    if title:
        out["title"] = title
    if publisher:
        out["publisher"] = publisher
    if year_n is not None:
        out["year"] = year_n
    if version:
        out["version"] = version
    if url:
        out["url"] = url
    if accessed:
        out["accessed"] = accessed
    if license_:
        out["license"] = license_
    if note:
        out["note"] = note
    return out or None


def with_note(citation: dict[str, Any] | None, note: str | None) -> dict[str, Any] | None:
    base = clean_citation(citation)
    extra = _text(note, 160)
    if base is None or not extra:
        return base
    prior = base.get("note")
    parts: list[str] = []
    for piece in (str(prior) if prior else "", extra):
        for bit in piece.split(";"):
            bit = bit.strip()
            if bit and bit not in parts:
                parts.append(bit)
    if parts:
        base["note"] = "; ".join(parts)
    return base


def citation_from_document(
    doc: dict[str, Any] | None,
    *,
    title: str | None = None,
    accessed_fallback: datetime | str | None = None,
) -> dict[str, Any] | None:
    """Catalog document → citation. Unknown keys are omitted."""
    document = doc if isinstance(doc, dict) else {}
    provenance = document.get("provenance") if isinstance(document.get("provenance"), dict) else {}
    artifact = document.get("artifact") if isinstance(document.get("artifact"), dict) else {}
    year = (
        _year(document.get("dataLastUpdated"))
        or _year(artifact.get("publishedDate"))
        or _year(document.get("datasetVersion"))
    )
    version = _text(document.get("datasetVersion"), 80)
    accessed = (
        _accessed(document.get("dateDownloaded"))
        or _accessed(provenance.get("retrievedAt"))
        or _accessed(accessed_fallback.isoformat() if isinstance(accessed_fallback, datetime) else accessed_fallback)
    )
    return clean_citation(
        {
            "title": title or document.get("displayTitle") or document.get("originalTitle"),
            "publisher": provenance.get("agency") or provenance.get("publisher") or document.get("publisher"),
            "year": year,
            "version": version,
            "url": provenance.get("canonicalUrl") or document.get("webPage") or provenance.get("sourceDocumentUrl"),
            "accessed": accessed,
            "license": document.get("license"),
        }
    )


def _payload(raw: Any) -> dict[str, Any]:
    if isinstance(raw, dict):
        return raw
    if isinstance(raw, str) and raw.startswith("{"):
        try:
            parsed = json.loads(raw)
        except json.JSONDecodeError:
            return {}
        return parsed if isinstance(parsed, dict) else {}
    return {}


def _microsoft_buildings(layer: Any) -> bool:
    key = str(getattr(layer, "layer_key", "") or "")
    return key.startswith("service:microsoft-buildings")


def derivation_note(layer: Any) -> str | None:
    """Short note for a clip, filter, or buffer. None for the catalog layer itself."""
    if _microsoft_buildings(layer):
        return None
    lineage = getattr(layer, "lineage", None)
    tool = str(lineage.get("tool") or "") if isinstance(lineage, dict) else ""
    key = str(getattr(layer, "layer_key", "") or "")
    if tool == "buffer" or key.startswith("derived:Buffer"):
        return NOTE_BUFFER
    if tool == "clip" or key.startswith("clip:"):
        return NOTE_CLIP
    if tool == "filter" or key.startswith("filter:"):
        return NOTE_FILTER
    payload = _payload(getattr(layer, "error_message", None))
    if payload.get("derived") is True or payload.get("sourceLayerId"):
        if str(payload.get("geometry") or "") and str(payload.get("sourceGeometry") or ""):
            return NOTE_FILTER
        if key.startswith("filter:"):
            return NOTE_FILTER
    return None


def _blocks_catalog_citation(layer: Any) -> bool:
    """Service and plug-in products are not the catalog dataset they were built from."""
    if _microsoft_buildings(layer):
        return True
    dimension = str(getattr(layer, "dimension", "") or "").lower()
    if dimension in {"service", "plugin"}:
        return True
    key = str(getattr(layer, "layer_key", "") or "")
    if key.startswith(("service:", "plugin:")):
        return True
    lineage = getattr(layer, "lineage", None)
    if isinstance(lineage, dict) and str(lineage.get("tool") or "") in {"plugin", "service"}:
        return True
    return False


def _parent_id(layer: Any) -> str | None:
    lineage = getattr(layer, "lineage", None)
    if isinstance(lineage, dict):
        parent = lineage.get("sourceLayerId") or lineage.get("source_layer_id")
        if parent:
            return str(parent)
    payload = _payload(getattr(layer, "error_message", None))
    parent = payload.get("sourceLayerId") or payload.get("source_layer_id")
    return str(parent) if parent else None


def _stored_citation(layer: Any) -> dict[str, Any] | None:
    lineage = getattr(layer, "lineage", None)
    if not isinstance(lineage, dict):
        return None
    return clean_citation(lineage.get("citation") if isinstance(lineage.get("citation"), dict) else None)


def resolve_layer_citation(
    layer: Any,
    catalogs: dict[Any, CatalogSource],
    layers_by_id: dict[str, Any],
    *,
    _depth: int = 0,
) -> dict[str, Any] | None:
    """Citation for a project layer, including a derivation note when it was made from another."""
    if _microsoft_buildings(layer):
        from app.services.microsoft_buildings import microsoft_buildings_citation

        return microsoft_buildings_citation()
    stored = _stored_citation(layer)
    if stored is not None:
        return stored
    if _depth > 6:
        return None
    note = derivation_note(layer)
    parent_key = _parent_id(layer)
    parent = layers_by_id.get(parent_key or "")
    if parent is not None and parent is not layer:
        base = resolve_layer_citation(parent, catalogs, layers_by_id, _depth=_depth + 1)
        if base is not None:
            return with_note(base, note)
    if _blocks_catalog_citation(layer):
        return None
    catalog_id = getattr(layer, "catalog_source_id", None)
    source = catalogs.get(catalog_id) if catalog_id is not None else None
    if source is None:
        return None
    doc = source.document if isinstance(source.document, dict) else {}
    base = citation_from_document(
        doc,
        title=getattr(source, "display_title", None),
        accessed_fallback=getattr(source, "created_at", None),
    )
    return with_note(base, note)


async def stamp_derived_citation(
    db: Any,
    layer: ProjectLayer,
    parent: Any,
    note: str,
    *,
    tool: str | None = None,
) -> None:
    """Store the parent's citation, plus a derivation note, on a new layer."""
    from sqlalchemy import select

    wanted: list[UUID] = []
    for item in (parent, layer):
        catalog_id = getattr(item, "catalog_source_id", None)
        if isinstance(catalog_id, UUID):
            wanted.append(catalog_id)
    catalogs: dict[Any, CatalogSource] = {}
    if wanted:
        rows = (
            await db.execute(select(CatalogSource).where(CatalogSource.id.in_(wanted)))
        ).scalars().all()
        catalogs = {row.id: row for row in rows}
    layers_by_id: dict[str, Any] = {}
    parent_id = getattr(parent, "id", None)
    if parent_id is not None:
        layers_by_id[str(parent_id)] = parent
    citation = inherited_citation(parent, note, catalogs, layers_by_id)
    lineage = dict(layer.lineage) if isinstance(layer.lineage, dict) else {}
    if tool and not lineage.get("tool"):
        lineage["tool"] = tool
    if parent_id is not None and not lineage.get("sourceLayerId"):
        lineage["sourceLayerId"] = str(parent_id)
    layer.lineage = lineage
    attach_citation(layer, citation)


def attach_citation(layer: ProjectLayer, citation: dict[str, Any] | None) -> None:
    cleaned = clean_citation(citation)
    if cleaned is None:
        return
    lineage = dict(layer.lineage) if isinstance(layer.lineage, dict) else {}
    lineage["citation"] = cleaned
    layer.lineage = lineage


def inherited_citation(
    parent: Any,
    note: str,
    catalogs: dict[Any, CatalogSource] | None = None,
    layers_by_id: dict[str, Any] | None = None,
) -> dict[str, Any] | None:
    base = resolve_layer_citation(parent, catalogs or {}, layers_by_id or {str(getattr(parent, "id", "")): parent})
    return with_note(base, note)


def job_context(project: Any, run_label: str | None) -> dict[str, str]:
    """Request-level context. Empty strings are omitted; an empty object is omitted by the caller."""
    out: dict[str, str] = {}
    name = _text(getattr(project, "name", None), 200)
    study = _text(getattr(project, "county_name", None), 120)
    label = _text(run_label, 200)
    if name:
        out["project_name"] = name
    if study:
        out["study_area_name"] = study
    if label:
        out["run_label"] = label
    return out


def _config_catalog_ids(config: dict[str, Any] | None) -> set[UUID]:
    found: set[UUID] = set()
    slots = config.get("slots") if isinstance(config, dict) else None
    if not isinstance(slots, dict):
        return found
    for rows in slots.values():
        if not isinstance(rows, list):
            continue
        for row in rows:
            if not isinstance(row, dict):
                continue
            if row.get("sourceKind") != "catalog_source":
                continue
            try:
                found.add(UUID(str(row.get("sourceId"))))
            except (TypeError, ValueError):
                continue
    return found


async def citations_for_request(
    db: Any,
    layers: list[Any],
    config: dict[str, Any] | None = None,
) -> dict[str, dict[str, Any]]:
    """Map ``project_layer:{id}`` and ``catalog_source:{id}`` to a citation object."""
    from sqlalchemy import select

    wanted: set[UUID] = set()
    for layer in layers:
        catalog_id = getattr(layer, "catalog_source_id", None)
        if isinstance(catalog_id, UUID):
            wanted.add(catalog_id)
    wanted.update(_config_catalog_ids(config))
    catalogs: dict[Any, CatalogSource] = {}
    if wanted:
        rows = (
            await db.execute(select(CatalogSource).where(CatalogSource.id.in_(wanted)))
        ).scalars().all()
        catalogs = {row.id: row for row in rows}
    layers_by_id = {str(layer.id): layer for layer in layers}
    out: dict[str, dict[str, Any]] = {}
    for layer in layers:
        citation = resolve_layer_citation(layer, catalogs, layers_by_id)
        if citation is None:
            continue
        out[f"project_layer:{layer.id}"] = citation
        out[str(layer.id)] = citation
    for source_id, source in catalogs.items():
        doc = source.document if isinstance(source.document, dict) else {}
        citation = citation_from_document(
            doc,
            title=source.display_title,
            accessed_fallback=source.created_at,
        )
        if citation is None:
            continue
        out[f"catalog_source:{source_id}"] = citation
        out[str(source_id)] = citation
    return out
