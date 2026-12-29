/** Chart asset model — board blocks, Design embeds, correlation snapshots. */

import { PLATFORM_DEFAULTS, categoricalColors } from "@/lib/color-system";
import { fieldLabel, type FieldAliasMap } from "@/lib/field-labels";

export type ChartType =
  | "bar"
  | "line"
  | "pie"
  | "scatter"
  | "area"
  | "histogram";

export type ChartSeriesSpec = {
  field: string;
  label?: string;
  color?: string;
};

export type CorrelationAssetMeta = {
  kind: "correlation";
  r: number;
  n: number;
  strength: "none" | "weak" | "moderate" | "strong";
  direction: "positive" | "negative" | null;
  headline: string;
  fieldX: string;
  fieldY: string;
  layerId: string;
  createdAt: string;
  /** Bivariate palette colors (row-major, X fastest) for scatter points. */
  bivariateColors?: string[];
  bivariateClassesX?: number;
  bivariateClassesY?: number;
};

/** Prefer catalog alias; otherwise a light title-case of the raw field name. */
export function correlationFieldLabel(
  field: string,
  aliases?: FieldAliasMap,
  useAlias = true,
): string {
  const labeled = fieldLabel(field, aliases, { useAlias });
  if (labeled !== field) return labeled;
  return displayFieldName(field);
}

export function correlationFieldPair(
  meta: CorrelationAssetMeta,
  aliases?: FieldAliasMap,
  useAlias = true,
): string {
  return `${correlationFieldLabel(meta.fieldX, aliases, useAlias)} × ${correlationFieldLabel(meta.fieldY, aliases, useAlias)}`;
}

export function correlationChartTitle(meta: CorrelationAssetMeta): string {
  const strength =
    meta.strength.charAt(0).toUpperCase() + meta.strength.slice(1);
  const direction = meta.direction
    ? ` ${meta.direction.charAt(0).toUpperCase()}${meta.direction.slice(1)}`
    : "";
  return `${strength}${direction} Correlation (r = ${meta.r.toFixed(2)})`;
}

function displayFieldName(field: string): string {
  return field
    .replace(/_/g, " ")
    .replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
}

export type ChartConfig = {
  chartType: ChartType;
  xField?: string;
  series?: ChartSeriesSpec[];
  useRow1AsHeaders?: boolean;
  useColAAsLabels?: boolean;
  switchRowsCols?: boolean;
  /** Unset means on for pies and off for bars. */
  groupSmallSlices?: boolean;
  minSlicePercent?: number;
  /** Numeric sentinels to drop from stats/plots (e.g. −999). */
  excludeValues?: number[];
  /** Drop null / empty cells for the plotted measure fields. */
  excludeBlank?: boolean;
  meta?: CorrelationAssetMeta;
};

export type ChartStyle = {
  title?: string;
  xAxisTitle?: string;
  yAxisTitle?: string;
  showValueLabels?: boolean;
  seriesColors?: Record<string, string>;
  /** Indexed palette from Design embed color picker (overrides defaults by series index). */
  palette?: string[];
  fontFamily?: string;
  labelFontSize?: number;
  labelBold?: boolean;
  labelItalic?: boolean;
  backgroundColor?: string;
  borderColor?: string;
  borderWidth?: number;
  legendVisible?: boolean;
  legendPosition?: "top" | "bottom" | "right";
  gridlinesVisible?: boolean;
  ticksVisible?: boolean;
  /** Caption under the title (Sheets Visualize / Design). */
  subtitle?: string;
  /** Skip fill so the preview well / page shows through. */
  transparent?: boolean;
  /** Pie slice and legend percent + count. Default true. */
  showPercents?: boolean;
  /** Palette id from the Style library (continuous ramp, sampled to N series). */
  paletteId?: string;
  /** Category labels hidden from the plot and legend. */
  hiddenCategories?: string[];
  titleFontSize?: number;
  legendFontSize?: number;
};

/** Default chart ramp — Spectral from the Style library. */
export const DEFAULT_CHART_PALETTE_ID = PLATFORM_DEFAULTS.categorical;

/** @deprecated Compact chips are starred palettes via PalettePicker. */
export const CHART_PALETTE_CHOICES = [
  { id: PLATFORM_DEFAULTS.categorical, label: "Spectral" },
] as const;

/** Default series colors sampled from the Style library default. */
export const CHART_COLORS = categoricalColors(
  DEFAULT_CHART_PALETTE_ID,
  8,
) as string[];

export const CHART_TYPES: { id: ChartType; label: string }[] = [
  { id: "bar", label: "Bar" },
  { id: "line", label: "Line" },
  { id: "pie", label: "Pie" },
  { id: "scatter", label: "Scatter" },
  { id: "area", label: "Area" },
  { id: "histogram", label: "Histogram" },
];

export function getStyleDefaults(_kind: "chart" = "chart"): ChartStyle {
  return {
    title: "",
    xAxisTitle: "",
    yAxisTitle: "",
    showValueLabels: true,
    seriesColors: {},
    fontFamily: '"Inter", "Segoe UI", system-ui, sans-serif',
    labelFontSize: 12,
    labelBold: false,
    labelItalic: false,
    backgroundColor: "#ffffff",
    borderColor: "#e5e7eb",
    borderWidth: 0,
    legendVisible: true,
    legendPosition: "bottom",
    gridlinesVisible: true,
    ticksVisible: true,
    subtitle: "",
    transparent: false,
    showPercents: true,
    paletteId: DEFAULT_CHART_PALETTE_ID,
    hiddenCategories: [],
    titleFontSize: 13,
    legendFontSize: 11,
  };
}

export function defaultChartConfig(
  chartType: ChartType = "bar",
  opts?: { xField?: string; valueField?: string },
): ChartConfig {
  const xField = opts?.xField || "";
  const requested = opts?.valueField;
  const valueField =
    chartType === "scatter" || chartType === "histogram"
      ? requested || ""
      : !requested || requested === "__count__"
        ? "__count__"
        : requested;
  const seriesField =
    valueField ||
    (chartType === "scatter" || chartType === "histogram" ? "" : "__count__");
  return {
    chartType,
    xField: xField || valueField,
    series: seriesField
      ? [
          {
            field: seriesField,
            label:
              seriesField === "__count__"
                ? "Count"
                : seriesField === xField && chartType !== "scatter"
                  ? "Count"
                  : seriesField,
          },
        ]
      : [],
    useRow1AsHeaders: true,
    useColAAsLabels: true,
    switchRowsCols: false,
    groupSmallSlices: true,
    minSlicePercent: 1,
  };
}

export function normalizeChartType(raw: unknown): ChartType {
  const t = String(raw || "bar").toLowerCase();
  if (t === "categorical") return "bar";
  if (
    t === "bar" ||
    t === "line" ||
    t === "pie" ||
    t === "scatter" ||
    t === "area" ||
    t === "histogram"
  ) {
    return t;
  }
  return "bar";
}

export function seriesColor(
  style: ChartStyle | undefined,
  label: string,
  index: number,
): string {
  const fromMap = style?.seriesColors?.[label];
  if (fromMap) return fromMap;
  const palette = style?.palette;
  if (palette?.length) return palette[index % palette.length]!;
  const fromId = categoricalColors(
    style?.paletteId || DEFAULT_CHART_PALETTE_ID,
    8,
  );
  if (fromId.length) return fromId[index % fromId.length]!;
  return CHART_COLORS[index % CHART_COLORS.length]!;
}

export type ChartRow = Record<string, unknown>;

export type ValidateChartInput = {
  rows: ChartRow[];
  chartType: ChartType;
  xField?: string | null;
  valueField?: string | null;
  yField?: string | null;
};

export function validateChart(input: ValidateChartInput): string | null {
  const { rows, chartType } = input;
  if (!rows.length) return "No data connected.";

  const numericFields = detectNumericFields(rows);
  if (chartType === "scatter") {
    if (numericFields.length < 2) {
      return "Scatter needs at least 2 numeric fields.";
    }
  }
  if (chartType === "histogram") {
    if (numericFields.length < 1 && !isNumericColumn(rows, input.xField || input.valueField)) {
      return "Histogram needs at least 1 numeric field.";
    }
  }
  if (chartType === "line" || chartType === "area") {
    const cat = input.xField || input.valueField;
    const num = input.yField || input.valueField;
    if (!cat && !num) return "Line/area need a category and a numeric measure.";
  }
  if (chartType === "pie") {
    if (!input.xField && !input.valueField && numericFields.length < 1) {
      return "Pie needs a category or numeric field.";
    }
  }
  return null;
}

export function detectNumericFields(rows: ChartRow[]): string[] {
  if (!rows.length) return [];
  const keys = Object.keys(rows[0]!);
  return keys.filter((k) => isNumericColumn(rows, k));
}

function isBooleanLike(v: unknown): boolean {
  if (typeof v === "boolean") return true;
  if (typeof v !== "string") return false;
  const t = v.trim().toLowerCase();
  return t === "true" || t === "false" || t === "yes" || t === "no";
}

/** Display key for pie/bar categories — collapse true/True/TRUE. */
export function categoryLabel(v: unknown): string {
  if (v == null) return "(empty)";
  if (typeof v === "boolean") return v ? "True" : "False";
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  const s = String(v).trim();
  if (s === "") return "(empty)";
  const lower = s.toLowerCase();
  if (lower === "true") return "True";
  if (lower === "false") return "False";
  if (lower === "yes") return "Yes";
  if (lower === "no") return "No";
  return s;
}

export function isNumericColumn(
  rows: ChartRow[],
  field: string | null | undefined,
): boolean {
  if (!field || field === "__count__") return field === "__count__";
  let seen = 0;
  let numeric = 0;
  for (const row of rows.slice(0, 80)) {
    const v = row[field];
    if (v == null || v === "") continue;
    seen++;
    if (isBooleanLike(v)) continue;
    const n = typeof v === "number" ? v : Number(v);
    if (Number.isFinite(n)) numeric++;
  }
  return seen > 0 && numeric / seen >= 0.7;
}

export function toNumber(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}
