/**
 * Shared legend entry builders for workspace map view and Design chrome.
 */

import { defaultBivariateColors } from "@/lib/bivariate";
import { fieldLabel } from "@/lib/field-labels";
import {
  graduatedRangeLabels,
  resolveCategoricalColors,
} from "@/lib/layer-symbology";
import {
  continuousLegendKind,
  rasterSchemeId,
  rasterSchemeLabel,
} from "@/lib/raster-code-schemes";
import { pointSizeLegend, type SizeLegendRow } from "@/lib/point-size-by-value";
import type { LayerStyleSpec } from "@/lib/symbology-schema";

export type MapLegendListEntry = {
  kind: "list";
  layerId: string;
  layerTitle: string;
  title: string;
  items: { color: string; label: string }[];
  /** Dot sizes, when points are also sized by a number. */
  sizes?: SizeLegendRow[];
  sizesTitle?: string;
  legendHidden: boolean;
};

export type MapLegendBivariateEntry = {
  kind: "bivariate";
  layerId: string;
  layerTitle: string;
  title: string;
  fieldX: string;
  fieldY: string;
  classesX: number;
  classesY: number;
  colors: string[];
  legendHidden: boolean;
};

export type MapLegendGradientEntry = {
  kind: "gradient";
  layerId: string;
  layerTitle: string;
  title: string;
  /** Low to high. */
  stops: string[];
  labels: string[];
  legendHidden: boolean;
};

export type MapLegendEntry =
  | MapLegendListEntry
  | MapLegendBivariateEntry
  | MapLegendGradientEntry;

export type LegendSwatch = { color: string; label: string };

type FeatureLike = {
  properties?: Record<string, unknown> | null;
};

type BuildOpts = {
  layerId: string;
  layerTitle: string;
  style: LayerStyleSpec | null | undefined;
  features?: FeatureLike[] | null;
  fieldAliases?: Record<string, string> | null;
  useFieldAlias?: boolean;
};

function legendHeading(
  custom: string | undefined,
  fallback: string,
  titleHidden: boolean | undefined,
): string {
  if (titleHidden) return "";
  return custom?.trim() || fallback;
}

function alias(
  field: string,
  aliases: Record<string, string> | null | undefined,
  useAlias: boolean,
): string {
  return fieldLabel(field, aliases || null, { useAlias });
}

function hexChannels(hex: string): [number, number, number] | null {
  const raw = hex.trim().replace("#", "");
  const full =
    raw.length === 3
      ? raw
          .split("")
          .map((ch) => ch + ch)
          .join("")
      : raw;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return null;
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

function colorsNearlySame(a: string, b: string): boolean {
  const left = hexChannels(a);
  const right = hexChannels(b);
  if (!left || !right) return false;
  const dist = Math.max(
    Math.abs(left[0] - right[0]),
    Math.abs(left[1] - right[1]),
    Math.abs(left[2] - right[2]),
  );
  return dist <= 24;
}

/** One swatch per label, then one swatch per near-identical color. */
export function collapseLegendSwatches(items: LegendSwatch[]): LegendSwatch[] {
  const byLabel = new Map<string, LegendSwatch>();
  for (const item of items) {
    const label = item.label.trim();
    if (!label) continue;
    const key = label.toLowerCase();
    if (!byLabel.has(key)) byLabel.set(key, { color: item.color, label });
  }
  const groups: { color: string; labels: string[] }[] = [];
  for (const item of byLabel.values()) {
    const group = groups.find((entry) => colorsNearlySame(entry.color, item.color));
    if (group) {
      if (!group.labels.some((label) => label.toLowerCase() === item.label.toLowerCase())) {
        group.labels.push(item.label);
      }
    } else {
      groups.push({ color: item.color, labels: [item.label] });
    }
  }
  return groups.map((group) => ({
    color: group.color,
    label:
      group.labels.length <= 3
        ? group.labels.join(" / ")
        : `${group.labels.slice(0, 2).join(" / ")} + ${group.labels.length - 2} similar`,
  }));
}

function valuesInFeatures(
  features: FeatureLike[] | null | undefined,
  field: string,
): Set<string> | null {
  if (!features?.length || !field) return null;
  const found = new Set<string>();
  for (const feature of features) {
    const raw = feature.properties?.[field];
    if (raw == null || raw === "") continue;
    found.add(String(raw).trim().toLowerCase());
  }
  return found.size ? found : null;
}

/** Build one legend card for a layer style, or null if not legend-capable. */
export function buildMapLegendEntry(opts: BuildOpts): MapLegendEntry | null {
  const st = opts.style;
  if (!st) return null;
  const mode = st.renderMode || st.mode;
  const useAlias = opts.useFieldAlias !== false;
  const layerTitle = opts.layerTitle || "Layer";

  if (mode === "bivariate") {
    const g = st.graduated;
    const fieldX = g?.field;
    const fieldY = g?.field2;
    if (g && fieldX && fieldY) {
      const cx = Math.min(5, Math.max(2, g.bivariateClassesX || 3));
      const cy = Math.min(5, Math.max(2, g.bivariateClassesY || 3));
      const colors =
        g.bivariateColors?.length === cx * cy
          ? g.bivariateColors
          : defaultBivariateColors(
              cx,
              cy,
              (g.paletteId as "bivariate-cyan-purple" | "bivariate-pink-teal") ||
                "bivariate-cyan-purple",
            );
      const fx = alias(fieldX, opts.fieldAliases, useAlias);
      const fy = alias(fieldY, opts.fieldAliases, useAlias);
      return {
        kind: "bivariate",
        layerId: opts.layerId,
        layerTitle,
        title: legendHeading(g.legendTitle, layerTitle, g.legendTitleHidden),
        fieldX: g.bivariateLabelX?.trim() || fx,
        fieldY: g.bivariateLabelY?.trim() || fy,
        classesX: cx,
        classesY: cy,
        colors,
        legendHidden: false,
      };
    }
  }

  if (mode === "graduated" && st.graduated?.field) {
    const g = st.graduated;
    if (g.valueClasses?.length) {
      const colors = g.palette?.length
        ? g.palette
        : ["#7c6bc7"];
      return {
        kind: "list",
        layerId: opts.layerId,
        layerTitle,
        title: legendHeading(g.legendTitle, layerTitle, g.legendTitleHidden),
        items: g.valueClasses.map((name, i) => ({
          color: colors[i] || colors[colors.length - 1] || "#888",
          label: g.labels?.[i]?.trim() || name,
        })),
        legendHidden: false,
      };
    }
    const sample: number[] = [];
    for (const f of opts.features || []) {
      const n = Number(f.properties?.[g.field]);
      if (Number.isFinite(n)) sample.push(n);
    }
    const classes = Math.min(7, Math.max(2, g.classes || 5));
    const colors = g.palette?.length
      ? g.palette
      : Array.from({ length: classes }, (_, i) => {
          const t = classes <= 1 ? 0.5 : i / (classes - 1);
          const c = Math.round(40 + t * 160);
          return `rgb(${c},90,${200 - Math.round(t * 80)})`;
        });
    const fieldTitle = alias(g.field, opts.fieldAliases, useAlias);
    const labels =
      g.labels?.length === classes
        ? g.labels
        : graduatedRangeLabels(sample, classes, g.breaks);
    return {
      kind: "list",
      layerId: opts.layerId,
      layerTitle,
      title: legendHeading(g.legendTitle, layerTitle, g.legendTitleHidden),
      items: Array.from({ length: classes }, (_, i) => ({
        color: colors[i] || colors[colors.length - 1] || "#888",
        label: g.labels?.[i]?.trim() || labels[i] || `${fieldTitle} ${i + 1}`,
      })),
      legendHidden: false,
    };
  }

  if (mode === "categorical" && st.categorical?.field) {
    const cat = st.categorical;
    const colors = resolveCategoricalColors(st, opts.features);
    if (!Object.keys(colors).length) return null;
    const present = valuesInFeatures(opts.features, cat.field);
    const items = orderNumberedLabels(collapseLegendSwatches(
      Object.entries(colors)
        .filter(([label]) => !present || present.has(label.trim().toLowerCase()))
        .map(([label, color]) => ({
          label: cat.legendLabels?.[label]?.trim() || label,
          color,
        })),
    ));
    if (!items.length) return null;
    const sizes = pointSizeLegend(st);
    return {
      kind: "list",
      layerId: opts.layerId,
      layerTitle,
      title: legendHeading(cat.legendTitle, layerTitle, cat.legendTitleHidden),
      items,
      ...(sizes.length
        ? {
            sizes,
            sizesTitle:
              cat.sizeTitle?.trim() || alias(cat.sizeField!, opts.fieldAliases, useAlias),
          }
        : {}),
      legendHidden: false,
    };
  }

  if (mode === "simple" || !mode) {
    const fill =
      (st.simple?.fillColor as string | undefined) ||
      (st.simple?.strokeColor as string | undefined) ||
      "#7c6bc7";
    return {
      kind: "list",
      layerId: opts.layerId,
      layerTitle,
      title: st.graduated?.legendTitle?.trim() || layerTitle,
      items: [
        {
          color: fill,
          label: st.graduated?.labels?.[0]?.trim() || layerTitle,
        },
      ],
      legendHidden: st.graduated?.legendHidden !== false,
    };
  }

  return null;
}

/** "33 kV, 115 kV, 500 kV" in number order, with a label such as "Not recorded" last. */
export function orderNumberedLabels<T extends { label: string }>(items: T[]): T[] {
  const numbered = (label: string) => /^[<>≤≥~\s$]*-?\d/.test(label);
  if (items.filter((i) => !numbered(i.label)).length > 1) return items;
  return [...items].sort(
    (a, b) =>
      Number(!numbered(a.label)) - Number(!numbered(b.label)) ||
      a.label.localeCompare(b.label, "en", { numeric: true }),
  );
}

export function isClassifiedLegend(entry: MapLegendEntry | null): boolean {
  if (!entry) return false;
  if (entry.kind === "bivariate" || entry.kind === "gradient") return true;
  return entry.items.length > 0 && entry.kind === "list";
}

type RasterLineage = {
  rasterKind?: string;
  units?: string | null;
  description?: string;
  colorTable?: { value: string; color: string; label?: string }[];
  categories?:
    | Record<string, string>
    | { value: unknown; label: string; color?: string }[];
};

const RASTER_CLASS_COLORS = [
  "#e63946",
  "#ffbe0b",
  "#fb8500",
  "#06d6a0",
  "#118ab2",
  "#073b4c",
  "#8338ec",
  "#ff006e",
];

function rasterLegendTitle(
  layerTitle: string,
  lineage: RasterLineage,
): string {
  const desc =
    typeof lineage.description === "string" ? lineage.description.trim() : "";
  const units =
    typeof lineage.units === "string" ? lineage.units.trim() : "";
  const base = desc || layerTitle;
  if (units) return `${base} (${units})`;
  return base;
}

/** Legend card for plugin or catalog raster layers (lineage color table). */
export function buildRasterMapLegendEntry(opts: {
  layerId: string;
  layerTitle: string;
  lineage?: RasterLineage | Record<string, unknown> | null;
}): MapLegendListEntry | null {
  const lineage = opts.lineage as RasterLineage | undefined;
  if (!lineage || typeof lineage !== "object") return null;
  const title = rasterLegendTitle(opts.layerTitle, lineage);
  const table = lineage.colorTable;
  if (Array.isArray(table) && table.length) {
    return {
      kind: "list",
      layerId: opts.layerId,
      layerTitle: opts.layerTitle,
      title,
      items: table.map((row) => ({
        color: row.color || "#888",
        label: row.label?.trim() || String(row.value),
      })),
      legendHidden: false,
    };
  }
  const categories = lineage.categories;
  if (Array.isArray(categories) && categories.length) {
    return {
      kind: "list",
      layerId: opts.layerId,
      layerTitle: opts.layerTitle,
      title,
      items: categories.map((row, i) => ({
        color:
          row.color?.trim() ||
          RASTER_CLASS_COLORS[i % RASTER_CLASS_COLORS.length] ||
          "#888",
        label: row.label?.trim() || String(row.value),
      })),
      legendHidden: false,
    };
  }
  if (categories && typeof categories === "object" && !Array.isArray(categories)) {
    const items = Object.entries(categories).map(([value, label], i) => ({
      color: RASTER_CLASS_COLORS[i % RASTER_CLASS_COLORS.length] || "#888",
      label: label.trim() || value,
    }));
    if (!items.length) return null;
    return {
      kind: "list",
      layerId: opts.layerId,
      layerTitle: opts.layerTitle,
      title,
      items,
      legendHidden: false,
    };
  }
  const kind = String(lineage.rasterKind || "").toLowerCase();
  if (kind === "continuous" || kind === "categorical") {
    const stops =
      kind === "continuous"
        ? ["#ffffb2", "#fecc5c", "#fd8d3c", "#e31a1c", "#b10026"]
        : RASTER_CLASS_COLORS;
    return {
      kind: "list",
      layerId: opts.layerId,
      layerTitle: opts.layerTitle,
      title,
      items: stops
        .map((color, i) => ({
          color,
          label:
            kind === "continuous"
              ? i === 0
                ? "Low"
                : i === stops.length - 1
                  ? "High"
                  : ""
              : `Class ${i + 1}`,
        }))
        .filter((item) => item.label),
      legendHidden: false,
    };
  }
  return null;
}

/** Legend for a ramp painted on the tile, when the catalog has no color table. */
export function buildRasterRampLegend(opts: {
  layerId: string;
  layerTitle: string;
  ramp?: string | null;
}): MapLegendListEntry | null {
  const title = opts.layerTitle || "Layer";
  // Terrain is a continuous surface. The sampled cell range supplies the
  // labeled gradient; Low / Mid / High is not a legend.
  if (opts.ramp === "terrain") return null;
  if (opts.ramp === "fuel-family") {
    return {
      kind: "list",
      layerId: opts.layerId,
      layerTitle: title,
      title,
      items: [
        { color: "#d6c44a", label: "Grass" },
        { color: "#c4a35a", label: "Grass-shrub" },
        { color: "#7a9a3a", label: "Shrub" },
        { color: "#3d6b4f", label: "Timber understory" },
        { color: "#8b5a2b", label: "Timber litter" },
        { color: "#b05c30", label: "Slash" },
        { color: "#9aa0a6", label: "Non-burnable" },
      ],
      legendHidden: false,
    };
  }
  return null;
}

function metersToLegendLabel(meters: number): string {
  const feet = Math.round(meters * 3.28084);
  const rounded = Math.round(meters);
  return `${feet.toLocaleString("en-US")} ft (${rounded.toLocaleString("en-US")} m)`;
}

function gradientFromRange(
  opts: { layerId: string; layerTitle: string },
  stops: string[],
  labels: string[],
): MapLegendGradientEntry {
  return {
    kind: "gradient",
    layerId: opts.layerId,
    layerTitle: opts.layerTitle,
    title: opts.layerTitle,
    stops,
    labels,
    legendHidden: false,
  };
}

/** Legend from sampled raster cells: class names, or a labeled gradient. */
export function legendFromRasterPalette(opts: {
  layerId: string;
  layerTitle: string;
  palette: { color?: string; value?: string; label?: string }[];
}): MapLegendEntry | null {
  const rows = opts.palette.filter(
    (row) => row.color && row.value != null && String(row.value).trim(),
  );
  if (!rows.length) return null;
  const title = opts.layerTitle || "Layer";
  const scheme = rasterSchemeId(title);
  if (scheme) {
    const named = rows
      .filter((row) => String(row.value) !== "Other")
      .map((row) => ({
        color: row.color as string,
        label:
          row.label?.trim() ||
          rasterSchemeLabel(scheme, String(row.value)) ||
          String(row.value),
      }));
    const items = collapseLegendSwatches(named).slice(0, 24);
    if (!items.length) return null;
    return {
      kind: "list",
      layerId: opts.layerId,
      layerTitle: title,
      title,
      items,
      legendHidden: false,
    };
  }
  const numbered = rows
    .map((row) => ({
      color: row.color as string,
      value: String(row.value),
      n: Number(row.value),
    }))
    .filter((row) => Number.isFinite(row.n))
    .sort((a, b) => a.n - b.n);
  const kind = continuousLegendKind(title);
  const continuous = kind != null || numbered.length > 16;
  if (continuous && numbered.length >= 2) {
    const low = numbered[0]!;
    const high = numbered[numbered.length - 1]!;
    const mid = numbered[Math.floor(numbered.length / 2)]!;
    if (kind === "elevation") {
      return gradientFromRange(
        { layerId: opts.layerId, layerTitle: title },
        ["#2c6e49", "#d6b86a", "#f5f5f0"],
        [
          metersToLegendLabel(low.n),
          metersToLegendLabel((low.n + high.n) / 2),
          metersToLegendLabel(high.n),
        ],
      );
    }
    if (kind === "percent") {
      return gradientFromRange(
        { layerId: opts.layerId, layerTitle: title },
        [low.color, mid.color, high.color],
        ["0%", "50%", "100%"],
      );
    }
    const fmt = (n: number) =>
      Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10);
    return gradientFromRange(
      { layerId: opts.layerId, layerTitle: title },
      [low.color, mid.color, high.color],
      [fmt(low.n), fmt((low.n + high.n) / 2), fmt(high.n)],
    );
  }
  const items = rows.slice(0, 16).map((row) => ({
    color: row.color as string,
    label: row.label?.trim() || String(row.value),
  }));
  return {
    kind: "list",
    layerId: opts.layerId,
    layerTitle: title,
    title,
    items,
    legendHidden: false,
  };
}
