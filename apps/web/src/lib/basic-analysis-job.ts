/** Persisted Basic Analysis (formerly Spatial Tools) job draft. */

import type { LayerCondition } from "@/lib/layer-filter";
import type {
  SpatialOutput,
  SpatialPredicate,
  SpatialVerb,
} from "@/lib/spatial-tools";

export type BasicAnalysisBuilderStep =
  | "question"
  | "layers"
  | "conditions"
  | "parameters"
  | "result";

export type BasicAnalysisJobStatus = "new" | "in_progress" | "completed";

export type BasicAnalysisLayerInput = {
  key: string;
  layerId: string;
  role: string;
  condition: LayerCondition;
};

export type BasicAnalysisJobDraft = {
  status: BasicAnalysisJobStatus;
  step: BasicAnalysisBuilderStep;
  completedSteps: BasicAnalysisBuilderStep[];
  verb: SpatialVerb;
  operationId: string;
  layerInputs: BasicAnalysisLayerInput[];
  predicate: SpatialPredicate;
  output: SpatialOutput;
  distance: number;
  units: "meters" | "kilometers" | "feet" | "miles";
  bufferStyle: "overlap" | "dissolve";
  groupField: string;
  maxNearest: number;
  geometryPriority: "a" | "b" | "midpoint";
  newField: string;
  expression: string;
  numField: string;
  denField: string;
  valueField: string;
  statOp: "count" | "sum" | "avg" | "min" | "max";
};

export const BASIC_ANALYSIS_STEPS: BasicAnalysisBuilderStep[] = [
  "question",
  "layers",
  "conditions",
  "parameters",
  "result",
];

export function jobStatusLabel(status: BasicAnalysisJobStatus): string {
  if (status === "completed") return "Job Completed";
  if (status === "in_progress") return "Job in Progress";
  return "New Job";
}

export function defaultBasicAnalysisJobDraft(
  actingLayerId?: string | null,
  measurement: "metric" | "imperial" = "imperial",
): BasicAnalysisJobDraft {
  return {
    status: "new",
    step: "question",
    completedSteps: [],
    verb: "measure",
    operationId: "match_within_distance",
    layerInputs: [
      {
        key: "primary",
        layerId: actingLayerId || "",
        role: "Layer A",
        condition: { combine: "and", rules: [] },
      },
      {
        key: "related",
        layerId: "",
        role: "Layer B",
        condition: { combine: "and", rules: [] },
      },
    ],
    predicate: "distance",
    output: "layer",
    distance: 10,
    units: measurement === "metric" ? "kilometers" : "miles",
    bufferStyle: "overlap",
    groupField: "",
    maxNearest: 1,
    geometryPriority: "a",
    newField: "result",
    expression: "1",
    numField: "",
    denField: "",
    valueField: "",
    statOp: "count",
  };
}

export function normalizeBasicAnalysisJobDraft(
  raw: unknown,
): BasicAnalysisJobDraft | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const status =
    r.status === "in_progress" || r.status === "completed" || r.status === "new"
      ? r.status
      : "new";
  const step = BASIC_ANALYSIS_STEPS.includes(r.step as BasicAnalysisBuilderStep)
    ? (r.step as BasicAnalysisBuilderStep)
    : "question";
  const completedSteps = Array.isArray(r.completedSteps)
    ? (r.completedSteps.filter((s) =>
        BASIC_ANALYSIS_STEPS.includes(s as BasicAnalysisBuilderStep),
      ) as BasicAnalysisBuilderStep[])
    : [];
  const base = defaultBasicAnalysisJobDraft(
    typeof r.actingLayerId === "string" ? r.actingLayerId : null,
  );
  const layerInputs = Array.isArray(r.layerInputs)
    ? r.layerInputs
        .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === "object"))
        .map((x, i) => ({
          key: String(x.key || `layer-${i}`),
          layerId: String(x.layerId || ""),
          role: String(x.role || (i === 0 ? "Layer A" : "Layer B")),
          condition:
            x.condition && typeof x.condition === "object"
              ? (x.condition as LayerCondition)
              : ({ combine: "and", rules: [] } as LayerCondition),
        }))
    : base.layerInputs;

  return {
    ...base,
    status,
    step,
    completedSteps,
    verb: (typeof r.verb === "string" ? r.verb : base.verb) as SpatialVerb,
    operationId:
      typeof r.operationId === "string" ? r.operationId : base.operationId,
    layerInputs: layerInputs.length ? layerInputs : base.layerInputs,
    predicate: (typeof r.predicate === "string"
      ? r.predicate
      : base.predicate) as SpatialPredicate,
    output: (typeof r.output === "string" ? r.output : base.output) as SpatialOutput,
    distance: typeof r.distance === "number" ? r.distance : base.distance,
    units:
      r.units === "meters" ||
      r.units === "kilometers" ||
      r.units === "feet" ||
      r.units === "miles"
        ? r.units
        : base.units,
    bufferStyle:
      r.bufferStyle === "dissolve" || r.bufferStyle === "overlap"
        ? r.bufferStyle
        : base.bufferStyle,
    groupField: typeof r.groupField === "string" ? r.groupField : base.groupField,
    maxNearest: typeof r.maxNearest === "number" ? r.maxNearest : base.maxNearest,
    geometryPriority:
      r.geometryPriority === "a" ||
      r.geometryPriority === "b" ||
      r.geometryPriority === "midpoint"
        ? r.geometryPriority
        : base.geometryPriority,
    newField: typeof r.newField === "string" ? r.newField : base.newField,
    expression: typeof r.expression === "string" ? r.expression : base.expression,
    numField: typeof r.numField === "string" ? r.numField : base.numField,
    denField: typeof r.denField === "string" ? r.denField : base.denField,
    valueField: typeof r.valueField === "string" ? r.valueField : base.valueField,
    statOp:
      r.statOp === "count" ||
      r.statOp === "sum" ||
      r.statOp === "avg" ||
      r.statOp === "min" ||
      r.statOp === "max"
        ? r.statOp
        : base.statOp,
  };
}
