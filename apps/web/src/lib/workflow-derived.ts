/** Derived Workflow Variable aggregations over clipped features. */

import { maxOf, minOf } from "@/lib/array-stats";
import type {
  WorkflowDerivedAggregation,
  WorkflowDerivedConfig,
} from "@/lib/workflow";

export type GeoFeatureLike = {
  type?: string;
  properties?: Record<string, unknown> | null;
  geometry?: unknown;
};

export function computeDerivedValue(
  features: GeoFeatureLike[],
  cfg: WorkflowDerivedConfig,
): string {
  const field = cfg.field || "";
  const nameField = cfg.nameField || cfg.field || "";
  const agg = cfg.aggregation;

  if (agg === "count") {
    return String(features.length);
  }

  const rows = features
    .map((f) => {
      const props = f.properties || {};
      const raw = props[field];
      const num =
        typeof raw === "number"
          ? raw
          : typeof raw === "string"
            ? Number(raw.replace(/,/g, ""))
            : NaN;
      const name = String(
        props[nameField] ?? props.NAME ?? props.name ?? props[field] ?? "",
      );
      return { num, name, raw };
    })
    .filter((r) => {
      if (agg === "highest-name" || agg === "lowest-name") {
        return Number.isFinite(r.num);
      }
      if (agg === "sum" || agg === "max" || agg === "min") {
        return Number.isFinite(r.num);
      }
      return true;
    });

  if (!rows.length) return "";

  if (agg === "sum") {
    return String(rows.reduce((a, r) => a + r.num, 0));
  }
  if (agg === "max") {
    return String(maxOf(rows.map((r) => r.num)));
  }
  if (agg === "min") {
    return String(minOf(rows.map((r) => r.num)));
  }
  if (agg === "highest-name") {
    const best = rows.reduce((a, b) => (b.num > a.num ? b : a));
    return best.name || String(best.num);
  }
  if (agg === "lowest-name") {
    const best = rows.reduce((a, b) => (b.num < a.num ? b : a));
    return best.name || String(best.num);
  }
  return "";
}

export const DERIVED_AGG_OPTIONS: {
  id: WorkflowDerivedAggregation;
  label: string;
}[] = [
  { id: "highest-name", label: "Highest (Return Name)" },
  { id: "lowest-name", label: "Lowest (Return Name)" },
  { id: "max", label: "Maximum Value" },
  { id: "min", label: "Minimum Value" },
  { id: "sum", label: "Sum" },
  { id: "count", label: "Feature Count" },
];
