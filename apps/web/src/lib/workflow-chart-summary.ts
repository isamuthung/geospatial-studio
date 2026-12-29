/**
 * Workflow deliverable summary CSV — adaptive to whatever the recipe contains.
 *
 * Priority (highest first). A section is included only when the recipe has that
 * asset type; we walk the list top-down per county:
 *
 *   1. correlation  — bivariate r, fields, n, headline text
 *   2. chart        — chart type, category/value fields, row count
 *   3. table        — bound table row count / fields
 *   4. map_layer    — per-stack feature counts (+ empty when omitted)
 *   5. marker       — marker rule hits and label text
 *   6. warning      — clip/filter gap notes from prepare
 *
 * Long-format rows keep one stable column schema across all workflow kinds.
 */

import {
  correlationChartTitle,
  correlationFieldPair,
  type ChartConfig,
} from "@/lib/chart-model";
import { pearsonCorrelationFromRows } from "@/lib/correlation";
import type { WorkflowPreviewSession } from "@/lib/workflow-prepare";
import type { WorkflowAssetBinding } from "@/lib/workflow-recipe";
import type { WorkflowRowInstance } from "@/lib/workflow-instance";
import { stackFromMap } from "@/lib/workspace-actions";

/** Ordered sections — do not reorder without updating docs / consumers. */
export const WORKFLOW_SUMMARY_PRIORITY = [
  "correlation",
  "chart",
  "table",
  "map_layer",
  "marker",
  "warning",
] as const;

export type WorkflowSummaryRecordType =
  (typeof WORKFLOW_SUMMARY_PRIORITY)[number];

export type WorkflowSummaryRow = {
  studyArea: string;
  studyAreaKey: string;
  status: string;
  recordType: WorkflowSummaryRecordType;
  /** Chart title, layer name, marker rule, etc. */
  name: string;
  /** Metric key: r, feature_count, row_count, label, empty_reason, … */
  metric: string;
  value: string;
  detail: string;
};

export type WorkflowSummaryPlan = {
  /** Sections that apply to this recipe (priority order). */
  sections: WorkflowSummaryRecordType[];
  hasCorrelation: boolean;
  hasChart: boolean;
  hasTable: boolean;
  hasMapLayers: boolean;
  hasMarkers: boolean;
};

function csvEscape(value: string | number): string {
  const text = String(value ?? "");
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function isCorrelationBinding(binding: WorkflowAssetBinding): boolean {
  const config = binding.dataSource?.chartConfig;
  return (
    binding.kind === "correlation" ||
    config?.meta?.kind === "correlation"
  );
}

function isChartBinding(binding: WorkflowAssetBinding): boolean {
  if (isCorrelationBinding(binding)) return false;
  return (
    binding.kind === "chart" ||
    Boolean(binding.dataSource?.chartType) ||
    Boolean(binding.dataSource?.chartConfig)
  );
}

function isTableBinding(binding: WorkflowAssetBinding): boolean {
  return binding.kind === "table";
}

/** Decide which summary sections apply for this prepared recipe. */
export function planWorkflowSummary(
  session: WorkflowPreviewSession,
): WorkflowSummaryPlan {
  const bindings = session.recipe.assetBindings || [];
  const hasCorrelation = bindings.some(isCorrelationBinding);
  const hasChart = bindings.some(isChartBinding);
  const hasTable = bindings.some(isTableBinding);

  const maps = session.recipe.mapTab.mapBlocks || [];
  let hasMapLayers = false;
  let hasMarkers = false;
  for (const map of maps) {
    if (stackFromMap(map).some((e) => e.projectLayerId && e.visible !== false)) {
      hasMapLayers = true;
    }
    const markers = map.layerMarkers || {};
    for (const cfg of Object.values(markers)) {
      if (cfg?.visible !== false && cfg.rules?.some((r) => r.enabled)) {
        hasMarkers = true;
        break;
      }
    }
  }

  const sections = WORKFLOW_SUMMARY_PRIORITY.filter((section) => {
    switch (section) {
      case "correlation":
        return hasCorrelation;
      case "chart":
        return hasChart;
      case "table":
        return hasTable;
      case "map_layer":
        return hasMapLayers;
      case "marker":
        return hasMarkers;
      case "warning":
        // Emitted per-row only when that row has warnings.
        return true;
      default:
        return false;
    }
  });

  return {
    sections,
    hasCorrelation,
    hasChart,
    hasTable,
    hasMapLayers,
    hasMarkers,
  };
}

function assetRows(
  instance: WorkflowRowInstance,
  binding: WorkflowAssetBinding,
): Record<string, unknown>[] {
  return (
    instance.assetRowsByBlockId[binding.sourceBlockId] ||
    instance.assetRowsByBlockId[binding.designBlockId] ||
    []
  );
}

function featureCountForLayer(
  instance: WorkflowRowInstance,
  projectLayerId: string,
): number {
  const fromMeta = instance.materializeMeta?.featureCounts?.[projectLayerId];
  if (typeof fromMeta === "number") return fromMeta;
  const geo = instance.geoByLayerId?.[projectLayerId];
  if (geo?.features) return geo.features.length;
  const ov = instance.overlays.find(
    (o) => o.projectLayerId === projectLayerId && o.kind !== "markers",
  );
  return ov?.data?.features?.length ?? 0;
}

function pushCorrelationRows(
  out: WorkflowSummaryRow[],
  instance: WorkflowRowInstance,
  binding: WorkflowAssetBinding,
) {
  const config = binding.dataSource?.chartConfig as ChartConfig | undefined;
  const meta = config?.meta;
  const rows = assetRows(instance, binding);
  const base = {
    studyArea: instance.countyName || instance.studyAreaKey,
    studyAreaKey: instance.studyAreaKey,
    status: instance.status,
    recordType: "correlation" as const,
  };

  if (meta?.kind === "correlation" && meta.fieldX && meta.fieldY) {
    const result = pearsonCorrelationFromRows(rows, meta.fieldX, meta.fieldY);
    const liveMeta = {
      ...meta,
      r: result.r,
      n: result.n,
      strength: result.strength,
      direction: result.direction,
      headline: result.headline,
    };
    const name = correlationFieldPair(liveMeta);
    out.push({
      ...base,
      name,
      metric: "r",
      value: result.r.toFixed(4),
      detail: correlationChartTitle(liveMeta),
    });
    out.push({
      ...base,
      name,
      metric: "point_count",
      value: String(result.n),
      detail: `${meta.fieldX} × ${meta.fieldY}`,
    });
    out.push({
      ...base,
      name,
      metric: "correlation_text",
      value: correlationChartTitle(liveMeta),
      detail: "",
    });
    return;
  }

  out.push({
    ...base,
    name: "Correlation",
    metric: "point_count",
    value: String(rows.length),
    detail: "missing field pair on recipe",
  });
}

function pushChartRows(
  out: WorkflowSummaryRow[],
  instance: WorkflowRowInstance,
  binding: WorkflowAssetBinding,
) {
  const config = binding.dataSource?.chartConfig;
  const rows = assetRows(instance, binding);
  const chartType = String(
    config?.chartType || binding.dataSource?.chartType || "chart",
  );
  const fieldX = String(
    config?.xField ||
      binding.dataSource?.categoryField ||
      binding.dataSource?.field ||
      "",
  );
  const fieldY = String(
    config?.series?.[0]?.field || binding.dataSource?.valueField || "",
  );
  out.push({
    studyArea: instance.countyName || instance.studyAreaKey,
    studyAreaKey: instance.studyAreaKey,
    status: instance.status,
    recordType: "chart",
    name: chartType,
    metric: "row_count",
    value: String(rows.length),
    detail: [fieldX, fieldY].filter(Boolean).join(" × "),
  });
}

function pushTableRows(
  out: WorkflowSummaryRow[],
  instance: WorkflowRowInstance,
  binding: WorkflowAssetBinding,
) {
  const rows = assetRows(instance, binding);
  out.push({
    studyArea: instance.countyName || instance.studyAreaKey,
    studyAreaKey: instance.studyAreaKey,
    status: instance.status,
    recordType: "table",
    name: binding.dataSource?.field || "Table",
    metric: "row_count",
    value: String(rows.length),
    detail: binding.dataSource?.projectLayerId
      ? `layer ${binding.dataSource.projectLayerId.slice(0, 8)}…`
      : "",
  });
}

function pushMapLayerRows(
  out: WorkflowSummaryRow[],
  instance: WorkflowRowInstance,
  session: WorkflowPreviewSession,
) {
  for (const map of session.recipe.mapTab.mapBlocks || []) {
    for (const entry of stackFromMap(map)) {
      if (!entry.projectLayerId || entry.visible === false) continue;
      const count = featureCountForLayer(instance, entry.projectLayerId);
      const title =
        (entry.title && entry.title.trim()) ||
        entry.projectLayerId.slice(0, 8) + "…";
      out.push({
        studyArea: instance.countyName || instance.studyAreaKey,
        studyAreaKey: instance.studyAreaKey,
        status: instance.status,
        recordType: "map_layer",
        name: title,
        metric: "feature_count",
        value: String(count),
        detail: count === 0 ? "omitted_from_map" : "",
      });
      if (count === 0) {
        out.push({
          studyArea: instance.countyName || instance.studyAreaKey,
          studyAreaKey: instance.studyAreaKey,
          status: instance.status,
          recordType: "map_layer",
          name: title,
          metric: "empty_reason",
          value: "no_features_in_study_area_or_filtered",
          detail:
            "See prepare log [workflow:layer-empty] for clip vs derive filter",
        });
      }
    }
  }
}

function pushMarkerRows(
  out: WorkflowSummaryRow[],
  instance: WorkflowRowInstance,
  session: WorkflowPreviewSession,
) {
  const markerOverlays = instance.overlays.filter((o) => o.kind === "markers");

  for (const map of session.recipe.mapTab.mapBlocks || []) {
    for (const [layerId, cfg] of Object.entries(map.layerMarkers || {})) {
      if (cfg.visible === false) continue;
      for (const rule of cfg.rules || []) {
        if (!rule.enabled) continue;
        const exact = markerOverlays.filter(
          (o) => o.projectLayerId === layerId && o.id.includes(rule.id),
        );
        const onLayer = markerOverlays.filter(
          (o) => o.projectLayerId === layerId,
        );
        const hits = exact.length ? exact : onLayer;
        const points = hits.reduce(
          (n, o) => n + (o.data?.features?.length || 0),
          0,
        );
        const labels = hits
          .flatMap((o) =>
            (o.data?.features || []).map((f) => {
              const p = f.properties as Record<string, unknown> | null;
              return p?.__markerLabel != null ? String(p.__markerLabel) : "";
            }),
          )
          .filter(Boolean);

        out.push({
          studyArea: instance.countyName || instance.studyAreaKey,
          studyAreaKey: instance.studyAreaKey,
          status: instance.status,
          recordType: "marker",
          name: rule.title || "Marker",
          metric: "hit_count",
          value: String(points),
          detail:
            rule.mode === "extreme"
              ? `${rule.extreme.which} ${rule.extreme.field || ""}`.trim()
              : "condition",
        });
        for (const label of labels) {
          out.push({
            studyArea: instance.countyName || instance.studyAreaKey,
            studyAreaKey: instance.studyAreaKey,
            status: instance.status,
            recordType: "marker",
            name: rule.title || "Marker",
            metric: "label",
            value: label,
            detail: "",
          });
        }
      }
    }
  }
}

function pushWarningRows(
  out: WorkflowSummaryRow[],
  instance: WorkflowRowInstance,
) {
  for (const warning of instance.materializeMeta?.layerWarnings || []) {
    out.push({
      studyArea: instance.countyName || instance.studyAreaKey,
      studyAreaKey: instance.studyAreaKey,
      status: instance.status,
      recordType: "warning",
      name: "layer_gap",
      metric: "message",
      value: warning.replace(/^WARNING:\s*/i, ""),
      detail: "",
    });
  }
}

/**
 * Build long-format summary rows using the priority plan for this session.
 */
export function buildWorkflowSummaryRows(
  session: WorkflowPreviewSession,
): WorkflowSummaryRow[] {
  const plan = planWorkflowSummary(session);
  const bindings = session.recipe.assetBindings || [];
  const correlationBindings = bindings.filter(isCorrelationBinding);
  const chartBindings = bindings.filter(isChartBinding);
  const tableBindings = bindings.filter(isTableBinding);

  const out: WorkflowSummaryRow[] = [];

  for (const instance of Object.values(session.instances)) {
    for (const section of plan.sections) {
      switch (section) {
        case "correlation":
          for (const b of correlationBindings) {
            pushCorrelationRows(out, instance, b);
          }
          break;
        case "chart":
          for (const b of chartBindings) {
            pushChartRows(out, instance, b);
          }
          break;
        case "table":
          for (const b of tableBindings) {
            pushTableRows(out, instance, b);
          }
          break;
        case "map_layer":
          pushMapLayerRows(out, instance, session);
          break;
        case "marker":
          pushMarkerRows(out, instance, session);
          break;
        case "warning":
          pushWarningRows(out, instance);
          break;
      }
    }
  }

  return out;
}

/** @deprecated Use buildWorkflowSummaryRows — kept for callers expecting chart-only shape. */
export function buildWorkflowChartSummaryRows(
  session: WorkflowPreviewSession,
): WorkflowSummaryRow[] {
  return buildWorkflowSummaryRows(session).filter(
    (r) => r.recordType === "correlation" || r.recordType === "chart",
  );
}

export function workflowSummaryToCsv(rows: WorkflowSummaryRow[]): string {
  const headers = [
    "study_area",
    "study_area_key",
    "status",
    "record_type",
    "name",
    "metric",
    "value",
    "detail",
  ];
  const lines = [headers.join(",")];
  for (const row of rows) {
    lines.push(
      [
        row.studyArea,
        row.studyAreaKey,
        row.status,
        row.recordType,
        row.name,
        row.metric,
        row.value,
        row.detail,
      ]
        .map(csvEscape)
        .join(","),
    );
  }
  return `${lines.join("\n")}\n`;
}

/** @deprecated Use workflowSummaryToCsv */
export function workflowChartSummaryToCsv(rows: WorkflowSummaryRow[]): string {
  return workflowSummaryToCsv(rows);
}

export function downloadWorkflowSummaryCsv(
  session: WorkflowPreviewSession,
  filename = "workflow-summary.csv",
): { rows: number; sections: WorkflowSummaryRecordType[] } {
  const plan = planWorkflowSummary(session);
  const built = buildWorkflowSummaryCsvBlob(session);
  if (!built) return { rows: 0, sections: plan.sections };
  const url = URL.createObjectURL(built.blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
  return { rows: built.rows, sections: plan.sections };
}

/** Build summary CSV blob for ZIP packaging (no download). */
export function buildWorkflowSummaryCsvBlob(
  session: WorkflowPreviewSession,
): { blob: Blob; rows: number; sections: WorkflowSummaryRecordType[] } | null {
  const plan = planWorkflowSummary(session);
  const rows = buildWorkflowSummaryRows(session);
  if (!rows.length) return null;
  const csv = workflowSummaryToCsv(rows);
  return {
    blob: new Blob([csv], { type: "text/csv;charset=utf-8" }),
    rows: rows.length,
    sections: plan.sections,
  };
}

/** @deprecated Use downloadWorkflowSummaryCsv */
export function downloadWorkflowChartSummaryCsv(
  session: WorkflowPreviewSession,
  filename = "workflow-chart-summary.csv",
): number {
  return downloadWorkflowSummaryCsv(session, filename).rows;
}
