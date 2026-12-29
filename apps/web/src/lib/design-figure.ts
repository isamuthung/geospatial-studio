/**
 * Figure embed (merged Big Number + Variable) — static or derived display value.
 */

import type { DesignAssetEmbedBlock } from "@/lib/design-document";
import {
  applyLayerCondition,
  type FeatureCollection,
  type LayerCondition,
  emptyCondition,
  usableRules,
} from "@/lib/layer-filter";
import { toNumber } from "@/lib/chart-model";
import { computeSheetStat } from "@/lib/sheet-visual-assets";

export type FigureMode = "static" | "derived";

export type FigureDeriveKind = "extreme" | "condition" | "count" | "aggregate";

export type FigureAggregation =
  | "count"
  | "sum"
  | "mean"
  | "median"
  | "mode"
  | "min"
  | "max"
  | "range"
  | "stdev"
  | "variance"
  | "quartiles"
  | "unique"
  | "blanks"
  | "filled_pct"
  | "most_common"
  | "avg_length";

const FIGURE_AGGREGATION_LABEL: Record<FigureAggregation, string> = {
  count: "Count",
  sum: "Sum",
  mean: "Mean",
  median: "Median",
  mode: "Mode",
  min: "Min",
  max: "Max",
  range: "Range",
  stdev: "Stdev",
  variance: "Variance",
  quartiles: "Quartiles",
  unique: "Unique",
  blanks: "Blanks",
  filled_pct: "% filled",
  most_common: "Most common",
  avg_length: "Avg length",
};

export function figureAggregationFromMeasure(measure: string): FigureAggregation {
  return measure in FIGURE_AGGREGATION_LABEL
    ? (measure as FigureAggregation)
    : "count";
}

export type FigureLook = {
  opacity?: number;
  fontSize?: number;
  fontWeight?: number;
  color?: string;
  labelColor?: string;
  align?: "left" | "center" | "right";
  wrap?: boolean;
};

export type FigureDerive = {
  kind: FigureDeriveKind;
  projectLayerId?: string;
  /** Field used for min/max ranking (extreme), aggregate measure, or shown when displayField is empty. */
  valueField?: string;
  /** Optional field from the winning feature to show (e.g. plant name). */
  displayField?: string | null;
  which?: "max" | "min";
  condition?: LayerCondition;
  /** When kind is aggregate — count/sum/mean/min/max (Attribute Table Stats). */
  aggregation?: FigureAggregation;
  /** Numeric sentinels to drop (e.g. −999). */
  excludeValues?: number[];
  /** Drop null / empty cells for the measure field. */
  excludeBlank?: boolean;
};

export function isFigureEmbed(block: DesignAssetEmbedBlock): boolean {
  return block.kind === "stats" || block.kind === "variable";
}

export function isImageEmbed(block: DesignAssetEmbedBlock): boolean {
  return block.kind === "snapshot";
}

export function defaultFigureLook(): Required<FigureLook> {
  return {
    opacity: 1,
    fontSize: 28,
    fontWeight: 600,
    color: "#18181b",
    labelColor: "#a1a1aa",
    align: "center",
    wrap: true,
  };
}

export function figureLookFromBlock(block: DesignAssetEmbedBlock): Required<FigureLook> {
  const d = defaultFigureLook();
  return {
    opacity:
      typeof block.figureOpacity === "number"
        ? Math.min(1, Math.max(0, block.figureOpacity))
        : d.opacity,
    fontSize:
      typeof block.figureFontSize === "number"
        ? Math.min(96, Math.max(10, block.figureFontSize))
        : block.kind === "variable"
          ? 13
          : d.fontSize,
    fontWeight:
      typeof block.figureFontWeight === "number"
        ? block.figureFontWeight
        : d.fontWeight,
    color: block.figureColor || d.color,
    labelColor: block.figureLabelColor || d.labelColor,
    align: block.figureAlign || d.align,
    wrap: block.figureWrap !== false,
  };
}

function numProp(
  props: Record<string, unknown> | null | undefined,
  field: string,
): number | null {
  if (!field || !props) return null;
  return toNumber(props[field]);
}

function isBlankCell(v: unknown): boolean {
  return v == null || (typeof v === "string" && v.trim() === "");
}

function formatFigureNumber(n: number): string {
  if (Number.isInteger(n)) return n.toLocaleString();
  return Number(n.toPrecision(6)).toLocaleString();
}

export function formatFigureAggregationLabel(
  aggregation: FigureAggregation,
  fieldLabel?: string,
): string {
  const agg = FIGURE_AGGREGATION_LABEL[aggregation] || aggregation;
  if (aggregation === "count" && !fieldLabel) return "Count";
  if (fieldLabel) return `${agg} · ${fieldLabel}`;
  return agg;
}

/** Compute aggregate / count from a FeatureCollection using figure derive rules. */
export function resolveFigureDeriveValue(
  derive: FigureDerive,
  fc: FeatureCollection | null | undefined,
): string {
  if (!fc) return "—";

  const ban = new Set(
    (derive.excludeValues || []).filter((n) => Number.isFinite(n)),
  );
  const dropBlank = Boolean(derive.excludeBlank);

  if (derive.kind === "count") {
    if (!fc.features?.length) return "0";
    const filtered = usableRules(derive.condition).length
      ? applyLayerCondition(fc, derive.condition || emptyCondition())
      : fc;
    let n = 0;
    for (const f of filtered.features || []) {
      if (dropBlank && derive.valueField) {
        const props = (f.properties || {}) as Record<string, unknown>;
        if (isBlankCell(props[derive.valueField])) continue;
      }
      n++;
    }
    return formatFigureNumber(n);
  }

  if (derive.kind === "aggregate") {
    const aggregation = derive.aggregation || "count";
    const field = (derive.valueField || "").trim();
    const filtered = usableRules(derive.condition).length
      ? applyLayerCondition(fc, derive.condition || emptyCondition())
      : fc;
    const features = filtered.features || [];

    if (aggregation === "count") {
      let n = 0;
      for (const f of features) {
        if (dropBlank && field) {
          const props = (f.properties || {}) as Record<string, unknown>;
          if (isBlankCell(props[field])) continue;
        }
        n++;
      }
      return formatFigureNumber(n);
    }

    const rows: Record<string, unknown>[] = [];
    for (const f of features) {
      const props = (f.properties || {}) as Record<string, unknown>;
      if (field && ban.size) {
        const n = numProp(props, field);
        if (n != null && ban.has(n)) continue;
      }
      rows.push(props);
    }
    const raw = computeSheetStat(rows, field, aggregation, {
      excludeBlank:
        dropBlank && aggregation !== "blanks" && aggregation !== "filled_pct",
    });
    if (typeof raw === "number") {
      return Number.isFinite(raw) ? formatFigureNumber(raw) : "—";
    }
    return raw || "—";
  }

  if (!fc.features?.length) return "—";

  let feature = null as (typeof fc.features)[number] | null;

  if (derive.kind === "condition") {
    const filtered = applyLayerCondition(
      fc,
      derive.condition || emptyCondition(),
    );
    feature = filtered.features[0] || null;
  } else {
    // extreme
    const field = (derive.valueField || "").trim();
    if (!field) return "—";
    const scored = fc.features
      .map((f) => {
        const props = (f.properties || {}) as Record<string, unknown>;
        if (dropBlank && isBlankCell(props[field])) return null;
        const n = numProp(props, field);
        if (n == null || ban.has(n)) return null;
        return { f, n };
      })
      .filter(Boolean) as { f: (typeof fc.features)[number]; n: number }[];
    if (!scored.length) return "—";
    scored.sort((a, b) =>
      derive.which === "min" ? a.n - b.n : b.n - a.n,
    );
    feature = scored[0]!.f;
  }

  if (!feature) return "—";
  const props = (feature.properties || {}) as Record<string, unknown>;
  const displayField = (derive.displayField || "").trim();
  if (displayField && props[displayField] != null && props[displayField] !== "") {
    return String(props[displayField]);
  }
  const valueField = (derive.valueField || "").trim();
  if (valueField && props[valueField] != null) {
    const n = toNumber(props[valueField]);
    if (n != null) return formatFigureNumber(n);
    return String(props[valueField]);
  }
  return "—";
}

/** Resolve the display string for a figure from static text or layer derive. */
export function resolveFigureValue(
  block: DesignAssetEmbedBlock,
  opts: {
    dynamicResolve: (raw: string) => string;
    geojsonByLayer?: Record<string, FeatureCollection | undefined>;
  },
): string {
  const mode = block.figureMode || "static";
  if (mode !== "derived" || !block.figureDerive) {
    return opts.dynamicResolve(block.variableValue || "");
  }
  const derive = block.figureDerive as FigureDerive;
  const layerId = derive.projectLayerId || "";
  const fc = opts.geojsonByLayer?.[layerId];
  if (!fc) return opts.dynamicResolve(block.variableValue || "") || "—";

  const resolved = resolveFigureDeriveValue(derive, fc);
  if (resolved === "—" && (derive.kind === "extreme" || derive.kind === "condition")) {
    return opts.dynamicResolve(block.variableValue || "") || "—";
  }
  return resolved;
}

/** Build a figure derive from Attribute Table Stats. */
export function figureDeriveFromStats(opts: {
  projectLayerId: string;
  field: string;
  measure: FigureAggregation;
  excludeValues?: number[];
  excludeBlank?: boolean;
}): FigureDerive {
  return {
    kind: "aggregate",
    projectLayerId: opts.projectLayerId,
    valueField: opts.field,
    aggregation: opts.measure,
    excludeValues: opts.excludeValues?.length ? opts.excludeValues : undefined,
    excludeBlank: opts.excludeBlank || undefined,
  };
}
