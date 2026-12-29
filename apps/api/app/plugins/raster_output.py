"""Ingest plug-in raster outputs on their native grid.

The copy keeps the source profile (CRS and pixel size) the same way catalog
raster ingest does. It does not warp or resample.
"""

from __future__ import annotations

import tempfile
from pathlib import Path
from typing import Any
from uuid import uuid4

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Plugin, PluginRun, Project, ProjectLayer
from app.plugins.ingest import layer_identity
from app.plugins.manifest import Manifest
from app.plugins.report_summary import (
    _categories_from_description,
    _raster_categories,
    _raster_kind,
)
from app.services.artifact_storage import get_artifact_storage
from app.services.raster_clip import raster_window_key
from app.services.raster_color import CLASS_PALETTE, color_table_rows


def listed_rasters(status: dict[str, Any] | None, manifest: Manifest) -> list[dict[str, Any]]:
    """Raster files named by a job status, labeled from the status or the manifest."""
    outputs = status.get("outputs") if isinstance(status, dict) else None
    rows = outputs.get("rasters") if isinstance(outputs, dict) else None
    if not isinstance(rows, list):
        return []
    declared = {item.key: item for item in manifest.outputs if item.kind == "raster"}
    found: list[dict[str, Any]] = []
    for row in rows:
        if not isinstance(row, dict):
            continue
        key = str(row.get("key") or "").strip()
        path = str(row.get("path") or "").strip()
        if not key or not path:
            continue
        spec = declared.get(key)
        label = _text(row, "label")
        if label is None and "label" not in row and spec is not None and spec.label:
            label = spec.label
        if label is None:
            label = key.replace("_", " ").strip().title()
        if "units" in row:
            units = _text(row, "units")
        elif spec is not None:
            units = spec.units
        else:
            units = None
        found.append({"key": key, "path": path, "label": label[:300], "units": units})
    return found


def _text(row: dict[str, Any], key: str) -> str | None:
    value = row.get(key)
    if isinstance(value, str) and value.strip():
        return value.strip()
    return None


def _tiff_block(size: int) -> int | None:
    """TIFF tiles must be a multiple of 16. A short side stays untiled."""
    block = min(512, size)
    block -= block % 16
    if block < 16:
        return None
    return block


def _parse_hex_color(raw: str) -> tuple[int, int, int, int] | None:
    text = str(raw).strip()
    if not text.startswith("#") or len(text) < 7:
        return None
    try:
        r = int(text[1:3], 16)
        g = int(text[3:5], 16)
        b = int(text[5:7], 16)
    except ValueError:
        return None
    return r, g, b, 230


def _colormap_for_categories(categories: Any) -> dict[int, tuple[int, int, int, int]] | None:
    """Build a paint table from normalized report categories (list or value→label map)."""
    rows = categories
    if not isinstance(rows, (list, dict)):
        rows = _raster_categories(categories)
    if not rows:
        return None
    out: dict[int, tuple[int, int, int, int]] = {}
    if isinstance(rows, dict):
        for index, (key, _label) in enumerate(rows.items()):
            try:
                code = int(key)
            except (TypeError, ValueError):
                continue
            out[code] = CLASS_PALETTE[index % len(CLASS_PALETTE)]
        return out or None
    for index, row in enumerate(rows):
        if not isinstance(row, dict):
            continue
        try:
            code = int(row["value"])
        except (KeyError, TypeError, ValueError):
            continue
        color = None
        raw_color = row.get("color")
        if isinstance(raw_color, str):
            color = _parse_hex_color(raw_color)
        if color is None:
            color = CLASS_PALETTE[index % len(CLASS_PALETTE)]
        out[code] = color
    return out or None


def _category_labels(categories: Any) -> dict[str, str]:
    labels: dict[str, str] = {}
    if isinstance(categories, dict):
        for key, label in categories.items():
            if isinstance(label, str) and label.strip():
                labels[str(key)] = label.strip()
        return labels
    if isinstance(categories, list):
        for row in categories:
            if not isinstance(row, dict):
                continue
            if row.get("value") is None or not isinstance(row.get("label"), str):
                continue
            labels[str(row["value"])] = row["label"].strip()
    return labels


def _color_table_with_labels(
    colormap: dict[int, tuple[int, int, int, int]],
    categories: Any,
) -> list[dict[str, str]] | None:
    table = color_table_rows(colormap)
    if not table:
        return None
    labels = _category_labels(categories)
    for row in table:
        label = labels.get(str(row.get("value")))
        if label:
            row["label"] = label
    return table


def _codes_for_visible(
    categories: Any,
    visible_values: list[int | str],
) -> set[int] | None:
    """Map style-hint visible_values (codes or labels) to category codes.

    Returns None when the hint does not resolve to any known category.
    """
    if not visible_values:
        return None
    labels = _category_labels(categories)
    label_to_code: dict[str, int] = {}
    for code_text, label in labels.items():
        try:
            code = int(code_text)
        except (TypeError, ValueError):
            continue
        label_to_code[label.strip().lower()] = code
        label_to_code[code_text] = code
    wanted: set[int] = set()
    for item in visible_values:
        if isinstance(item, int):
            wanted.add(item)
            continue
        key = str(item).strip()
        if not key:
            continue
        try:
            wanted.add(int(key))
            continue
        except ValueError:
            pass
        code = label_to_code.get(key.lower())
        if code is not None:
            wanted.add(code)
    return wanted or None


def _paint_colormap(
    colormap: dict[int, tuple[int, int, int, int]],
    *,
    categories: Any,
    visible_values: list[int | str] | None,
) -> dict[int, tuple[int, int, int, int]]:
    """Keep only the classes named in visible_values so the map opens non-empty.

    Classes left out of the paint table stay transparent (integer 0 becomes
    nodata when it is not in the colormap). The full table stays on lineage.
    """
    if not visible_values:
        return colormap
    codes = _codes_for_visible(categories, visible_values)
    if not codes:
        return colormap
    painted = {code: color for code, color in colormap.items() if code in codes}
    return painted or colormap


def copy_native_raster(
    src_path: Path,
    dest_path: Path,
    *,
    nodata: float | int | None = None,
    colormap: dict[int, tuple[int, int, int, int]] | None = None,
) -> dict[str, Any]:
    """Write a GeoTIFF with the source CRS, transform, and cell values."""
    import rasterio

    with rasterio.open(src_path) as src:
        if src.crs is None:
            raise ValueError("The raster output has no CRS.")
        profile = src.profile.copy()
        width = int(src.width)
        height = int(src.height)
        for key in ("blockxsize", "blockysize", "tiled"):
            profile.pop(key, None)
        profile.update(driver="GTiff", compress="deflate", BIGTIFF="IF_SAFER")
        effective_nodata = nodata if nodata is not None else src.nodata
        if effective_nodata is not None:
            profile.update(nodata=effective_nodata)
        block_x = _tiff_block(width)
        block_y = _tiff_block(height)
        if block_x and block_y:
            profile.update(tiled=True, blockxsize=block_x, blockysize=block_y)
        dest_path.parent.mkdir(parents=True, exist_ok=True)
        with rasterio.open(dest_path, "w", **profile) as dst:
            for index in range(1, src.count + 1):
                dst.write(src.read(index), index)
                try:
                    dst.set_band_description(index, src.descriptions[index - 1] or "")
                except Exception:
                    pass
            if colormap:
                try:
                    dst.write_colormap(1, colormap)
                except Exception:
                    pass
        cell_x, cell_y = src.res
        return {
            "crs": str(src.crs),
            "pixelSize": [float(cell_x), float(cell_y)],
            "width": width,
            "height": height,
            "nodata": effective_nodata,
        }


def _report_raster_meta(
    report: dict[str, Any] | None, key: str
) -> dict[str, Any] | None:
    if not isinstance(report, dict):
        return None
    raw = report.get("rasters")
    if not isinstance(raw, dict):
        return None
    doc = raw.get(key)
    return doc if isinstance(doc, dict) else None


async def ingest_raster_outputs(
    db: AsyncSession,
    project: Project,
    plugin: Plugin,
    run: PluginRun,
    specs: list[tuple[dict[str, Any], Path]],
    *,
    report: dict[str, Any] | None = None,
) -> list[ProjectLayer]:
    """Store each raster and add a project layer. Commits nothing by itself."""
    from app.plugins.styles import style_hint_options

    created: list[ProjectLayer] = []
    storage = get_artifact_storage()
    open_hints = style_hint_options(report)
    for spec, src in specs:
        layer_id = uuid4()
        key = str(spec["key"])
        catalog_id, layer_key = layer_identity(run.id, plugin.slug, key)
        dest_key = raster_window_key(project.id, layer_id)
        report_doc = _report_raster_meta(report, key)
        description = (
            str(report_doc.get("description") or "").strip() if report_doc else ""
        )
        units = spec.get("units")
        if report_doc and isinstance(report_doc.get("units"), str):
            units = report_doc.get("units")
        nodata = None
        if report_doc is not None:
            raw_nodata = report_doc.get("nodata")
            if isinstance(raw_nodata, (int, float)) and not isinstance(raw_nodata, bool):
                nodata = raw_nodata
        raster_kind = _raster_kind(report_doc) if report_doc else None
        categories = (
            _raster_categories(report_doc.get("categories")) if report_doc else None
        )
        if report_doc and categories is None and description:
            categories = _categories_from_description(description)
            if categories is not None and raster_kind is None:
                raster_kind = "categorical"
        if (
            report_doc
            and raster_kind is None
            and isinstance(report_doc.get("units"), str)
            and report_doc.get("units").strip()
        ):
            raster_kind = "continuous"
        hint = open_hints.get(key) or {}
        visible_values = hint.get("visible_values")
        show_hour = hint.get("show_hour")
        colormap = None
        paint_colormap = None
        if raster_kind == "categorical" and categories is not None:
            colormap = _colormap_for_categories(categories)
            if colormap:
                paint_colormap = _paint_colormap(
                    colormap,
                    categories=categories,
                    visible_values=visible_values if isinstance(visible_values, list) else None,
                )
        with tempfile.TemporaryDirectory() as tmp:
            dest = Path(tmp) / "window.tif"
            meta = copy_native_raster(
                src, dest, nodata=nodata, colormap=paint_colormap or colormap
            )
            await storage.put(dest_key, dest.read_bytes(), "image/tiff")
        lineage: dict[str, Any] = {
            "tool": "plugin",
            "pluginId": str(plugin.id),
            "pluginSlug": plugin.slug,
            "pluginVersion": run.plugin_version,
            "runId": run.id,
            "outputLayer": key,
            "coverageKind": "raster",
            "label": spec["label"],
            "units": units,
            "crs": meta["crs"],
            "pixelSize": meta["pixelSize"],
            "width": meta["width"],
            "height": meta["height"],
        }
        if description:
            lineage["description"] = description
        if nodata is not None:
            lineage["nodata"] = nodata
        if raster_kind:
            lineage["rasterKind"] = raster_kind
        if categories is not None:
            lineage["categories"] = categories
        if colormap:
            table = _color_table_with_labels(colormap, categories)
            if table:
                lineage["colorTable"] = table
        if isinstance(visible_values, list) and visible_values:
            lineage["visibleValues"] = list(visible_values)
        if isinstance(show_hour, (int, float)) and not isinstance(show_hour, bool):
            lineage["showHour"] = float(show_hour)
        from app.plugins.run_label import run_label_from_request, titled_output

        output_label = str(spec["label"])
        run_label = (
            run_label_from_request(run.request_json if isinstance(run.request_json, dict) else None)
            or ""
        )
        if run_label:
            lineage["runLabel"] = run_label
            lineage["outputLabel"] = output_label
        layer = ProjectLayer(
            id=layer_id,
            project_id=project.id,
            catalog_source_id=None,
            catalog_layer_id=catalog_id,
            layer_key=layer_key,
            dimension="raster",
            display_title=titled_output(run_label, output_label),
            status="clipped",
            sort_order=2000 + len(created),
            feature_count=0,
            lineage=lineage,
        )
        db.add(layer)
        created.append(layer)
    if created:
        await db.flush()
    return created
