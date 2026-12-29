/** Workflow definition model — Scope + Sheet + recipe deltas bound to one Design tab. */

import type { DesignFormat } from "@/lib/design-document";
import type { LayerStyleSpec } from "@/lib/symbology-schema";
import type { LayerCondition } from "@/lib/layer-filter";

export type WorkflowStatus = "draft" | "ready" | "archived";

export type WorkflowStudyAreaKind = "county" | "custom" | "project";

export type WorkflowStudyArea = {
  key: string;
  label: string;
  kind: WorkflowStudyAreaKind;
  boundaryId?: string;
  /** GeoJSON geometry for custom drawn workflow boundaries (kind=custom). */
  geometry?: GeoJSON.Geometry | null;
  boundaryType?: string | null;
};

export type WorkflowVariableSource =
  | "manual"
  | "metadata"
  | "derived";

export type WorkflowDerivedAggregation =
  | "highest-name"
  | "lowest-name"
  | "max"
  | "min"
  | "sum"
  | "count";

export type WorkflowDerivedConfig = {
  layerKey?: string;
  projectLayerId?: string;
  field?: string;
  nameField?: string;
  aggregation: WorkflowDerivedAggregation;
};

export type WorkflowVariableDef = {
  id: string;
  key: string;
  label: string;
  source: WorkflowVariableSource;
  metadataField?: string;
  derivedConfig?: WorkflowDerivedConfig;
  required?: boolean;
};

export type WorkflowSheetRow = {
  id: string;
  studyAreaKey: string;
  values: Record<string, string>;
  exportFileName?: string;
  recipientEmail?: string;
};

export type WorkflowRecipeParamKind =
  | "symbology"
  | "condition"
  | "layout"
  | "filter"
  | "other";

export type WorkflowRecipeParam = {
  id: string;
  kind: WorkflowRecipeParamKind;
  path: string;
  label: string;
  value: unknown;
  targetKey?: string;
  sheetVisible?: boolean;
};

export type WorkflowAnalytical = {
  blockRefs: string[];
  symbologyByLayerKey: Record<string, LayerStyleSpec>;
  conditionsByBlockId: Record<string, LayerCondition>;
  conditionTargetsByBlockId: Record<string, string>;
  mapTabId?: string | null;
  recipeParams: WorkflowRecipeParam[];
};

export type WorkflowTemplateRef = {
  format: DesignFormat;
  designTabId?: string;
  layoutSnapshot?: unknown;
  /** Full workspace recipe captured at Create Workflow (deterministic replay). */
  recipeSnapshot?: import("@/lib/workflow-recipe").WorkflowRecipeSnapshot | null;
};

export type WorkflowExportFormat = "pdf" | "png" | "jpeg";
export type WorkflowExportResolution = "standard" | "high" | "print";
export type WorkflowPackaging = "zip" | "individual";

export type WorkflowFileNamePreset =
  | "{county} - {map}"
  | "{project} - {county}"
  | "{row} - {county}"
  | "{row} - {map} - {county}"
  | "{row} - {map}"
  /** Legacy hyphenated presets (still resolve correctly). */
  | "{county}-{map}"
  | "{project}-{county}"
  | "{row}-{county}"
  | "{row}-{map}-{county}"
  | "{row}-{map}";

export type WorkflowExportSettings = {
  format: WorkflowExportFormat;
  resolution: WorkflowExportResolution;
  packaging: WorkflowPackaging;
  fileNamePattern?: WorkflowFileNamePreset | string;
  planEmailDistribution?: boolean;
  /** When packaging as ZIP, include manifest.json (off by default). */
  includeManifest?: boolean;
  /** When packaging as ZIP, include the adaptive summary CSV. */
  includeSummaryCsv?: boolean;
  /**
   * Presentation Workflow — expand Template Slide(s) into the deck
   * instead of ZIP-per-row capture. Default true for presentation formats.
   */
  presentationExpandDeck?: boolean;
  /** Ordered Template Slide ids to expand (Presentation). */
  templateSlideIds?: string[];
};

export type WorkflowScope = {
  studyAreas: WorkflowStudyArea[];
  variables: WorkflowVariableDef[];
  notes?: string;
};

export type WorkflowSheet = {
  rows: WorkflowSheetRow[];
  locked?: boolean;
};

export type WorkflowDefinition = {
  id: string;
  name: string;
  projectId: string;
  status: WorkflowStatus;
  analytical: WorkflowAnalytical;
  template: WorkflowTemplateRef;
  scope: WorkflowScope;
  sheet: WorkflowSheet;
  exportSettings: WorkflowExportSettings;
  createdAt: string;
  updatedAt: string;
};

export type DesignWorkflowTemplateBinding = {
  workflowId: string;
  locked: boolean;
};

export type WorkflowValidationCode =
  | "missing-template"
  | "unsupported-storymap"
  | "no-study-areas"
  | "derived-incomplete"
  | "empty-sheet"
  | "orphan-row"
  | "required-variable"
  | "too-many-rows"
  | "format-mvp"
  | "custom-missing-geometry"
  | "resolution-low"
  | "presentation-templates";

export type WorkflowValidationIssue = {
  code: WorkflowValidationCode;
  severity: "error" | "warning";
  message: string;
};

export type WorkflowValidationResult = {
  ok: boolean;
  issues: WorkflowValidationIssue[];
  estimate: {
    iterations: number;
    secondsApprox: number;
    format: string;
    packaging: string;
  };
};

export type WorkflowRunStatus =
  | "queued"
  | "running"
  | "succeeded"
  | "failed"
  | "cancelled";

export type WorkflowRowStage =
  | "materialize"
  | "replay"
  | "resolve"
  | "render"
  | "capture"
  | "upload"
  | "complete";

export type WorkflowRowResult = {
  rowId: string;
  studyAreaKey: string;
  status: "pending" | "running" | "succeeded" | "failed";
  stage?: WorkflowRowStage;
  message?: string;
  artifactName?: string;
  error?: string;
};

export type WorkflowRun = {
  id: string;
  workflowId: string;
  projectId: string;
  status: WorkflowRunStatus;
  trigger: "manual" | "schedule";
  startedAt: string;
  finishedAt?: string;
  rows: WorkflowRowResult[];
  log: string[];
  artifactIds?: string[];
};

function hex8(): string {
  return Math.random().toString(16).slice(2, 10).padEnd(8, "0");
}

export function newWorkflowId(): string {
  return `wf-${hex8()}`;
}

export function newWorkflowVarId(): string {
  return `wv-${hex8()}`;
}

export function newSheetRowId(): string {
  return `wr-${hex8()}`;
}

/** Slugify for study-area / variable keys. */
export function slugifyWorkflowVariableKey(raw: string): string {
  return (
    raw
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 48) || "value"
  );
}

export function projectStudyAreaEntry(opts: {
  countyName?: string | null;
  projectId: string;
  boundaryType?: string | null;
}): WorkflowStudyArea {
  const btype = opts.boundaryType || "county";
  // Dataset-backed boundaries (counties catalog, or any catalog study-boundary feature).
  const isDataset = btype === "county" || btype === "catalog";
  const label = isDataset
    ? opts.countyName?.trim() || "Project Study Area"
    : drawnStudyAreaLabel(btype);
  const keyBase = isDataset
    ? opts.countyName
      ? `project-${opts.countyName}`
      : `project-${opts.projectId}`
    : `project-drawn-${opts.projectId}`;
  return {
    key: slugifyWorkflowVariableKey(keyBase),
    label,
    kind: "project",
    boundaryType: btype,
  };
}

function drawnStudyAreaLabel(boundaryType: string | null | undefined): string {
  const labels: Record<string, string> = {
    radius: "Radius Study Area",
    square: "Square Study Area",
    rectangle: "Rectangle Study Area",
    hexagons: "Hex Paint Study Area",
    polygon: "Drawn Study Area",
  };
  return labels[boundaryType || ""] || "Drawn Study Area";
}

/** Add a custom drawn boundary to Workflow scope (deterministic replay via stored geometry). */
export function addCustomStudyArea(
  def: WorkflowDefinition,
  label: string,
  geometry: GeoJSON.Geometry,
): WorkflowDefinition {
  const key = slugifyWorkflowVariableKey(label);
  const exists = def.scope.studyAreas.some((s) => s.key === key);
  const area: WorkflowStudyArea = {
    key: exists ? `${key}-${def.scope.studyAreas.length + 1}` : key,
    label,
    kind: "custom",
    geometry,
  };
  return syncSheetRowsToStudyAreas({
    ...def,
    scope: {
      ...def.scope,
      studyAreas: [...def.scope.studyAreas, area],
    },
  });
}

/** Snapshot filter/derived conditions from a map tab's layer blocks into the analytical recipe. */
export function snapshotMapTabConditions(
  layerBlocks: { id: string; kind?: string; projectLayerId?: string | null; derivedLayerId?: string | null; sourceLayerId?: string | null; condition?: LayerCondition | null }[],
): {
  conditionsByBlockId: Record<string, LayerCondition>;
  conditionTargetsByBlockId: Record<string, string>;
} {
  const conditionsByBlockId: Record<string, LayerCondition> = {};
  const conditionTargetsByBlockId: Record<string, string> = {};
  for (const b of layerBlocks) {
    if (b.kind !== "filter" || !b.condition) continue;
    const stackKey = b.derivedLayerId || b.projectLayerId || b.id;
    conditionsByBlockId[stackKey] = b.condition;
    conditionsByBlockId[b.id] = b.condition;
    if (b.sourceLayerId) {
      conditionTargetsByBlockId[stackKey] = b.sourceLayerId;
      conditionTargetsByBlockId[b.id] = b.sourceLayerId;
    }
  }
  return { conditionsByBlockId, conditionTargetsByBlockId };
}

export function createWorkflowDefinition(opts: {
  projectId: string;
  name?: string;
  format: DesignFormat;
  designTabId: string;
  mapTabId?: string | null;
  studyArea: WorkflowStudyArea;
  symbologyByLayerKey?: Record<string, LayerStyleSpec>;
  conditionsByBlockId?: Record<string, LayerCondition>;
  conditionTargetsByBlockId?: Record<string, string>;
  blockRefs?: string[];
}): WorkflowDefinition {
  const now = new Date().toISOString();
  const id = newWorkflowId();
  const study = opts.studyArea;
  return {
    id,
    name: opts.name?.trim() || "Untitled Workflow",
    projectId: opts.projectId,
    status: "draft",
    analytical: {
      blockRefs: opts.blockRefs || [],
      symbologyByLayerKey: opts.symbologyByLayerKey || {},
      conditionsByBlockId: opts.conditionsByBlockId || {},
      conditionTargetsByBlockId: opts.conditionTargetsByBlockId || {},
      mapTabId: opts.mapTabId ?? null,
      recipeParams: [],
    },
    template: {
      format: opts.format,
      designTabId: opts.designTabId,
    },
    scope: {
      studyAreas: [study],
      variables: [],
    },
    sheet: {
      rows: [
        {
          id: newSheetRowId(),
          studyAreaKey: study.key,
          values: {},
        },
      ],
    },
    exportSettings: {
      format: "pdf",
      resolution: "high",
      packaging: "zip",
      fileNamePattern: "{county} - {map}",
      planEmailDistribution: false,
      includeManifest: false,
      includeSummaryCsv: true,
      presentationExpandDeck: opts.format === "presentation",
      templateSlideIds: [],
    },
    createdAt: now,
    updatedAt: now,
  };
}

export function normalizeWorkflowDefinition(
  raw: unknown,
): WorkflowDefinition | null {
  if (!raw || typeof raw !== "object") return null;
  const w = raw as Record<string, unknown>;
  if (typeof w.id !== "string" || !w.id.startsWith("wf-")) return null;
  const template = (w.template || {}) as Record<string, unknown>;
  const analytical = (w.analytical || {}) as Record<string, unknown>;
  const scope = (w.scope || {}) as Record<string, unknown>;
  const sheet = (w.sheet || {}) as Record<string, unknown>;
  const exportSettings = (w.exportSettings || {}) as Record<string, unknown>;
  const format = (template.format as DesignFormat) || "frame";
  return {
    id: w.id,
    name: typeof w.name === "string" ? w.name : "Untitled Workflow",
    projectId: typeof w.projectId === "string" ? w.projectId : "",
    status:
      w.status === "ready" || w.status === "archived" || w.status === "draft"
        ? w.status
        : "draft",
    analytical: {
      blockRefs: Array.isArray(analytical.blockRefs)
        ? (analytical.blockRefs as string[])
        : [],
      symbologyByLayerKey:
        (analytical.symbologyByLayerKey as Record<string, LayerStyleSpec>) ||
        {},
      conditionsByBlockId:
        (analytical.conditionsByBlockId as Record<string, LayerCondition>) ||
        {},
      conditionTargetsByBlockId:
        (analytical.conditionTargetsByBlockId as Record<string, string>) || {},
      mapTabId:
        typeof analytical.mapTabId === "string" ? analytical.mapTabId : null,
      recipeParams: Array.isArray(analytical.recipeParams)
        ? (analytical.recipeParams as WorkflowRecipeParam[])
        : [],
    },
    template: {
      format,
      designTabId:
        typeof template.designTabId === "string"
          ? template.designTabId
          : undefined,
      layoutSnapshot: template.layoutSnapshot,
    },
    scope: {
      studyAreas: Array.isArray(scope.studyAreas)
        ? (scope.studyAreas as WorkflowStudyArea[])
        : [],
      variables: Array.isArray(scope.variables)
        ? (scope.variables as WorkflowVariableDef[])
        : [],
      notes: typeof scope.notes === "string" ? scope.notes : undefined,
    },
    sheet: {
      rows: Array.isArray(sheet.rows)
        ? (sheet.rows as WorkflowSheetRow[])
        : [],
      locked: Boolean(sheet.locked),
    },
    exportSettings: {
      format:
        exportSettings.format === "png" ||
        exportSettings.format === "jpeg" ||
        exportSettings.format === "pdf"
          ? exportSettings.format
          : "pdf",
      resolution:
        exportSettings.resolution === "standard" ||
        exportSettings.resolution === "print" ||
        exportSettings.resolution === "high"
          ? exportSettings.resolution
          : "high",
      packaging:
        exportSettings.packaging === "individual" ? "individual" : "zip",
      fileNamePattern:
        typeof exportSettings.fileNamePattern === "string"
          ? exportSettings.fileNamePattern
          : "{county} - {map}",
      planEmailDistribution: Boolean(exportSettings.planEmailDistribution),
      includeManifest: exportSettings.includeManifest === true,
      includeSummaryCsv: exportSettings.includeSummaryCsv !== false,
      presentationExpandDeck:
        exportSettings.presentationExpandDeck === true ||
        (exportSettings.presentationExpandDeck !== false && format === "presentation"),
      templateSlideIds: Array.isArray(exportSettings.templateSlideIds)
        ? (exportSettings.templateSlideIds as string[]).filter(
            (id) => typeof id === "string" && id.length > 0,
          )
        : [],
    },
    createdAt:
      typeof w.createdAt === "string" ? w.createdAt : new Date().toISOString(),
    updatedAt:
      typeof w.updatedAt === "string" ? w.updatedAt : new Date().toISOString(),
  };
}

export function isStudyAreaSheetVariable(v: WorkflowVariableDef): boolean {
  return v.metadataField === "study-area" || v.metadataField === "county";
}

/** Preview text for a Sheet cell — stored override, else type-based default. */
export function sheetCellPreviewValue(
  v: WorkflowVariableDef,
  row: WorkflowSheetRow,
  studyAreas: WorkflowStudyArea[],
  opts?: { projectName?: string },
): string {
  const stored = (row.values[v.id] || "").trim();
  if (stored) return stored;
  if (isStudyAreaSheetVariable(v)) {
    return (
      studyAreas.find((s) => s.key === row.studyAreaKey)?.label || ""
    );
  }
  if (v.source === "metadata" && v.metadataField === "project-name") {
    return opts?.projectName || "";
  }
  return "";
}

/**
 * Ensure Study Area Name columns have each row's area name written into cells
 * (and repair legacy empty columns that were bound as study-area).
 */
export function ensureStudyAreaSheetPreviews(
  def: WorkflowDefinition,
): WorkflowDefinition {
  const areas = def.scope.studyAreas;
  const variables = def.scope.variables.map((v) => {
    if (isStudyAreaSheetVariable(v)) return v;
    if (v.source !== "manual") return v;
    const allEmpty = def.sheet.rows.every(
      (r) => !(r.values[v.id] || "").trim(),
    );
    if (!allEmpty) return v;
    // Legacy bind: column label matches a study area (e.g. "Los Angeles")
    const label = v.label.trim().toLowerCase();
    if (areas.some((sa) => sa.label.trim().toLowerCase() === label)) {
      return { ...v, metadataField: "study-area" as const };
    }
    return v;
  });

  const withVars =
    variables === def.scope.variables
      ? def
      : {
          ...def,
          scope: { ...def.scope, variables },
        };

  return syncSheetRowsToStudyAreas(withVars);
}

export function syncSheetRowsToStudyAreas(
  def: WorkflowDefinition,
): WorkflowDefinition {
  const keys = new Set(def.scope.studyAreas.map((s) => s.key));
  const byKey = new Map(def.sheet.rows.map((r) => [r.studyAreaKey, r]));
  const studyAreaVars = def.scope.variables.filter((v) =>
    isStudyAreaSheetVariable(v),
  );
  const rows: WorkflowSheetRow[] = def.scope.studyAreas.map((sa) => {
    const existing = byKey.get(sa.key);
    const base = existing || {
      id: newSheetRowId(),
      studyAreaKey: sa.key,
      values: {} as Record<string, string>,
    };
    if (!studyAreaVars.length) return base;
    const values = { ...base.values };
    for (const v of studyAreaVars) {
      if (!(values[v.id] || "").trim()) {
        values[v.id] = sa.label;
      }
    }
    return { ...base, values };
  });
  const filtered = rows.filter((r) => keys.has(r.studyAreaKey));
  return {
    ...def,
    sheet: { ...def.sheet, rows: filtered },
    updatedAt: new Date().toISOString(),
  };
}

export function touchWorkflow(def: WorkflowDefinition): WorkflowDefinition {
  return { ...def, updatedAt: new Date().toISOString() };
}
