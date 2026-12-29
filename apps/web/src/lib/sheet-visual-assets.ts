import { toNumber, type ChartStyle } from "@/lib/chart-model";

export type SheetStatMeasure =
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
  | "avg_length"
  | "count_by"
  | "sum_by";

export type SheetStatNeed = "any" | "numeric";

export type SheetStatGroupId =
  | "summaries"
  | "spread"
  | "quality"
  | "text"
  | "group";

export type SheetVisualAssetKind = "stats" | "chart" | "table";

export type SheetVisualAsset = {
  id: string;
  title: string;
  subtitle?: string;
  kind: SheetVisualAssetKind;
  measure?: SheetStatMeasure;
  viz?: string;
  field: string;
  valueField?: string;
  groupField?: string;
  scope: "all" | "selected";
  excludeBlank?: boolean;
  sheetId?: string;
  style?: ChartStyle;
  columnAliases?: Record<string, string>;
  visibleFields?: string[];
};

export const SHEET_STAT_GROUPS: {
  id: SheetStatGroupId;
  label: string;
  items: { id: SheetStatMeasure; label: string; need: SheetStatNeed }[];
}[] = [
  {
    id: "summaries",
    label: "Summaries",
    items: [
      { id: "count", label: "Count", need: "any" },
      { id: "sum", label: "Sum", need: "numeric" },
      { id: "mean", label: "Mean", need: "numeric" },
      { id: "median", label: "Median", need: "numeric" },
      { id: "mode", label: "Mode", need: "any" },
      { id: "min", label: "Min", need: "numeric" },
      { id: "max", label: "Max", need: "numeric" },
      { id: "range", label: "Range", need: "numeric" },
    ],
  },
  {
    id: "spread",
    label: "Spread",
    items: [
      { id: "stdev", label: "Stdev", need: "numeric" },
      { id: "variance", label: "Variance", need: "numeric" },
      { id: "quartiles", label: "Quartiles", need: "numeric" },
    ],
  },
  {
    id: "quality",
    label: "Quality",
    items: [
      { id: "unique", label: "Unique", need: "any" },
      { id: "blanks", label: "Blanks", need: "any" },
      { id: "filled_pct", label: "% filled", need: "any" },
    ],
  },
  {
    id: "text",
    label: "Text",
    items: [
      { id: "most_common", label: "Most common", need: "any" },
      { id: "avg_length", label: "Avg length", need: "any" },
    ],
  },
  {
    id: "group",
    label: "Group",
    items: [
      { id: "count_by", label: "Count by", need: "any" },
      { id: "sum_by", label: "Sum by", need: "numeric" },
    ],
  },
];

export function newSheetVisualAssetId(): string {
  return `va-${Math.random().toString(36).slice(2, 9)}`;
}

export function parseSheetVisualAssets(raw: unknown): SheetVisualAsset[] {
  if (!Array.isArray(raw)) return [];
  const out: SheetVisualAsset[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    const field = String(o.field || "").trim();
    const kind = o.kind;
    if (
      !field ||
      (kind !== "stats" && kind !== "chart" && kind !== "table")
    ) {
      continue;
    }
    out.push({
      id: String(o.id || newSheetVisualAssetId()),
      title: String(o.title || "Untitled").trim() || "Untitled",
      subtitle: typeof o.subtitle === "string" ? o.subtitle : undefined,
      kind,
      measure:
        typeof o.measure === "string"
          ? (o.measure as SheetStatMeasure)
          : undefined,
      viz: typeof o.viz === "string" ? o.viz : undefined,
      field,
      valueField: typeof o.valueField === "string" ? o.valueField : undefined,
      groupField: typeof o.groupField === "string" ? o.groupField : undefined,
      scope: o.scope === "selected" ? "selected" : "all",
      excludeBlank: Boolean(o.excludeBlank),
      sheetId: typeof o.sheetId === "string" ? o.sheetId : undefined,
      style:
        o.style && typeof o.style === "object"
          ? (o.style as ChartStyle)
          : undefined,
      columnAliases:
        o.columnAliases && typeof o.columnAliases === "object"
          ? (o.columnAliases as Record<string, string>)
          : undefined,
      visibleFields: Array.isArray(o.visibleFields)
        ? o.visibleFields.map((x) => String(x))
        : undefined,
    });
  }
  return out.slice(0, 40);
}

function sortedNums(rows: Record<string, unknown>[], field: string): number[] {
  const nums: number[] = [];
  for (const r of rows) {
    const n = toNumber(r?.[field]);
    if (n != null) nums.push(n);
  }
  nums.sort((a, b) => a - b);
  return nums;
}

function quantile(sorted: number[], q: number): number {
  if (!sorted.length) return NaN;
  const i = (sorted.length - 1) * q;
  const lo = Math.floor(i);
  const hi = Math.ceil(i);
  if (lo === hi) return sorted[lo]!;
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (i - lo);
}

export function computeSheetStat(
  rows: Record<string, unknown>[],
  field: string,
  measure: SheetStatMeasure,
  opts?: { excludeBlank?: boolean; groupField?: string; valueField?: string },
): string | number {
  const pool = opts?.excludeBlank
    ? rows.filter((r) => {
        const raw = r?.[field];
        return raw != null && String(raw).trim() !== "";
      })
    : rows;
  if (measure === "count") return pool.length;
  if (measure === "blanks") {
    return rows.filter((r) => {
      const raw = r?.[field];
      return raw == null || String(raw).trim() === "";
    }).length;
  }
  if (measure === "filled_pct") {
    if (!rows.length) return "—";
    const filled = rows.length - Number(computeSheetStat(rows, field, "blanks"));
    return `${((filled / rows.length) * 100).toFixed(1)}%`;
  }
  if (measure === "unique") {
    const set = new Set(
      pool.map((r) => String(r?.[field] ?? "").trim()).filter(Boolean),
    );
    return set.size;
  }
  if (measure === "most_common") {
    const counts = new Map<string, number>();
    for (const r of pool) {
      const k = String(r?.[field] ?? "").trim();
      if (!k) continue;
      counts.set(k, (counts.get(k) || 0) + 1);
    }
    let best = "";
    let n = 0;
    for (const [k, c] of counts) {
      if (c > n) {
        best = k;
        n = c;
      }
    }
    return best || "—";
  }
  if (measure === "avg_length") {
    if (!pool.length) return "—";
    const sum = pool.reduce(
      (s, r) => s + String(r?.[field] ?? "").trim().length,
      0,
    );
    return Number((sum / pool.length).toFixed(1));
  }
  if (measure === "mode") {
    return computeSheetStat(pool, field, "most_common");
  }
  if (measure === "count_by" || measure === "sum_by") {
    const group = opts?.groupField || field;
    const value = opts?.valueField || field;
    const counts = new Map<string, number>();
    for (const r of pool) {
      const k = String(r?.[group] ?? "").trim() || "(blank)";
      if (measure === "count_by") {
        counts.set(k, (counts.get(k) || 0) + 1);
      } else {
        const n = toNumber(r?.[value]);
        if (n != null) counts.set(k, (counts.get(k) || 0) + n);
      }
    }
    const lines = [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([k, v]) => `${k}: ${typeof v === "number" && !Number.isInteger(v) ? v.toFixed(2) : v}`);
    return lines.length ? lines.join("\n") : "—";
  }
  const nums = sortedNums(pool, field);
  if (!nums.length) return "—";
  if (measure === "sum") return nums.reduce((a, b) => a + b, 0);
  if (measure === "mean") return nums.reduce((a, b) => a + b, 0) / nums.length;
  if (measure === "min") return nums[0]!;
  if (measure === "max") return nums[nums.length - 1]!;
  if (measure === "range") return nums[nums.length - 1]! - nums[0]!;
  if (measure === "median") return quantile(nums, 0.5);
  if (measure === "stdev") {
    const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
    const v =
      nums.reduce((s, n) => s + (n - mean) ** 2, 0) /
      Math.max(1, nums.length - 1);
    return Math.sqrt(v);
  }
  if (measure === "variance") {
    const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
    return (
      nums.reduce((s, n) => s + (n - mean) ** 2, 0) /
      Math.max(1, nums.length - 1)
    );
  }
  if (measure === "quartiles") {
    const q1 = quantile(nums, 0.25);
    const q2 = quantile(nums, 0.5);
    const q3 = quantile(nums, 0.75);
    const fmt = (n: number) =>
      Number.isInteger(n) ? String(n) : n.toFixed(2);
    return `Q1 ${fmt(q1)} · med ${fmt(q2)} · Q3 ${fmt(q3)}\nIQR ${fmt(q3 - q1)}`;
  }
  return "—";
}

export function upsertSheetVisualAsset(
  list: SheetVisualAsset[] | undefined,
  asset: SheetVisualAsset,
): SheetVisualAsset[] {
  const cur = list || [];
  const i = cur.findIndex((a) => a.id === asset.id);
  if (i >= 0) {
    const next = cur.slice();
    next[i] = asset;
    return next;
  }
  return [...cur, asset].slice(-40);
}
