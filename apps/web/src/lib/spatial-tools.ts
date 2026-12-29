/**
 * Spatial operation registry + legacy tool catalog.
 * Toolbox tools pick a subset (Overlap Analysis uses match / intersect ids).
 * See `lib/toolbox/catalog.ts`.
 */

import type { LayerCondition } from "@/lib/layer-filter";

export type SpatialToolCategory =
  | "geometry-prep"
  | "proximity"
  | "overlay"
  | "data-prep"
  | "numerical"
  | "summary";

export type SpatialToolId =
  | "buffer"
  | "dissolve"
  | "find_nearest"
  | "match_within_distance"
  | "spatial_aggregate"
  | "ratio"
  | "percent_change"
  | "z_score"
  | "summary_stats"
  | "spatial_filter"
  | "clip"
  | "intersect"
  | "union"
  | "erase"
  | "multipart_to_singlepart"
  | "feature_to_point"
  | "generate_near_table"
  | "multiple_ring_buffer"
  | "thiessen"
  | "spatial_join"
  | "summarize_within"
  | "tabulate_intersection"
  | "join_table"
  | "calculate_geometry"
  | "add_xy"
  | "frequency";

export type GeometryRequirement = "any" | "point" | "line" | "polygon" | "none";

export type SpatialToolDef = {
  id: SpatialToolId;
  label: string;
  category: SpatialToolCategory;
  ready: boolean;
  geometry: GeometryRequirement;
  description: string;
};

/** Legacy flat catalog — keep for compatibility during rollout. */
export const SPATIAL_TOOLS: SpatialToolDef[] = [
  {
    id: "buffer",
    label: "Buffer & Zones",
    category: "geometry-prep",
    ready: true,
    geometry: "any",
    description: "Buffer features by distance",
  },
  {
    id: "dissolve",
    label: "Merge & Dissolve",
    category: "geometry-prep",
    ready: true,
    geometry: "polygon",
    description: "Dissolve polygons, optional group field",
  },
  {
    id: "multipart_to_singlepart",
    label: "Multipart To Singlepart",
    category: "geometry-prep",
    ready: false,
    geometry: "any",
    description: "Coming soon",
  },
  {
    id: "feature_to_point",
    label: "Feature To Point",
    category: "geometry-prep",
    ready: false,
    geometry: "any",
    description: "Coming soon",
  },
  {
    id: "multiple_ring_buffer",
    label: "Multiple Ring Buffer",
    category: "geometry-prep",
    ready: false,
    geometry: "any",
    description: "Coming soon",
  },
  {
    id: "find_nearest",
    label: "Find Nearest",
    category: "proximity",
    ready: true,
    geometry: "any",
    description: "Nearest features between layers",
  },
  {
    id: "match_within_distance",
    label: "Match Within Distance",
    category: "proximity",
    ready: true,
    geometry: "any",
    description:
      "1:1 nearest match within distance → Matched / Only A / Only B (Open in Sheets to review)",
  },
  {
    id: "generate_near_table",
    label: "Generate Near Table",
    category: "proximity",
    ready: false,
    geometry: "any",
    description: "Coming soon",
  },
  {
    id: "thiessen",
    label: "Thiessen",
    category: "proximity",
    ready: false,
    geometry: "point",
    description: "Coming soon",
  },
  {
    id: "clip",
    label: "Clip",
    category: "overlay",
    ready: false,
    geometry: "any",
    description: "Coming soon",
  },
  {
    id: "intersect",
    label: "Intersect",
    category: "overlay",
    ready: false,
    geometry: "any",
    description: "Coming soon",
  },
  {
    id: "union",
    label: "Union",
    category: "overlay",
    ready: false,
    geometry: "polygon",
    description: "Coming soon",
  },
  {
    id: "erase",
    label: "Erase",
    category: "overlay",
    ready: false,
    geometry: "any",
    description: "Coming soon",
  },
  {
    id: "spatial_join",
    label: "Spatial Join",
    category: "overlay",
    ready: false,
    geometry: "any",
    description: "Coming soon",
  },
  {
    id: "spatial_filter",
    label: "Spatial Filter",
    category: "overlay",
    ready: false,
    geometry: "any",
    description: "Coming soon",
  },
  {
    id: "summarize_within",
    label: "Summarize Within",
    category: "overlay",
    ready: false,
    geometry: "polygon",
    description: "Coming soon",
  },
  {
    id: "tabulate_intersection",
    label: "Tabulate Intersection",
    category: "overlay",
    ready: false,
    geometry: "any",
    description: "Coming soon",
  },
  {
    id: "spatial_aggregate",
    label: "Spatial Aggregate",
    category: "summary",
    ready: true,
    geometry: "polygon",
    description: "Aggregate points/lines in polygons",
  },
  {
    id: "summary_stats",
    label: "Summary Statistics",
    category: "summary",
    ready: true,
    geometry: "none",
    description: "Field statistics table",
  },
  {
    id: "ratio",
    label: "Normalize / Ratio",
    category: "numerical",
    ready: true,
    geometry: "none",
    description: "Numerator / denominator field",
  },
  {
    id: "percent_change",
    label: "Percent Change",
    category: "numerical",
    ready: true,
    geometry: "none",
    description: "Percent change between fields",
  },
  {
    id: "z_score",
    label: "Z-Score",
    category: "numerical",
    ready: true,
    geometry: "none",
    description: "Standardize a numeric field",
  },
  {
    id: "join_table",
    label: "Join Table",
    category: "data-prep",
    ready: false,
    geometry: "none",
    description: "Coming soon",
  },
  {
    id: "calculate_geometry",
    label: "Calculate Geometry",
    category: "data-prep",
    ready: false,
    geometry: "any",
    description: "Coming soon",
  },
  {
    id: "add_xy",
    label: "Add XY",
    category: "data-prep",
    ready: false,
    geometry: "point",
    description: "Coming soon",
  },
  {
    id: "frequency",
    label: "Frequency",
    category: "data-prep",
    ready: false,
    geometry: "none",
    description: "Coming soon",
  },
];

export const CATEGORY_LABELS: Record<SpatialToolCategory, string> = {
  "geometry-prep": "Geometry",
  proximity: "Proximity",
  overlay: "Overlay",
  "data-prep": "Data Prep",
  numerical: "Numerical",
  summary: "Summary",
};

export function toolsForCategory(cat: SpatialToolCategory): SpatialToolDef[] {
  return SPATIAL_TOOLS.filter((t) => t.category === cat);
}

export function geometryMatches(
  req: GeometryRequirement,
  kind: string | null | undefined,
): boolean {
  if (req === "any" || req === "none") return true;
  const normalized = normalizeGeometryKind(kind);
  if (!normalized) return true;
  return normalized === req;
}

/* -------------------------------------------------------------------------- */
/* Question-first operation model                                              */
/* -------------------------------------------------------------------------- */

export type SpatialVerb =
  | "locate"
  | "count"
  | "measure"
  | "intersect"
  | "transform"
  | "calculate";

export type SpatialGeometry = "point" | "line" | "polygon";

export type SpatialOutput =
  | "layer"
  | "selection"
  | "table"
  | "figure"
  | "chart";

export type SpatialPredicate =
  | "within"
  | "contains"
  | "intersects"
  | "crosses"
  | "nearest"
  | "distance"
  | "buffer"
  | "dissolve"
  | "none";

export type SpatialGeometryRole = SpatialGeometry | "any" | "none";

export type SpatialOperationDef = {
  id: string;
  label: string;
  verb: SpatialVerb;
  primary: SpatialGeometryRole;
  related?: SpatialGeometryRole;
  predicates: SpatialPredicate[];
  outputs: SpatialOutput[];
  ready: boolean;
  legacyToolId?: SpatialToolId;
  description: string;
  examples: string[];
  /** True when the operation needs a second layer. */
  needsRelated?: boolean;
};

export const VERB_LABELS: Record<SpatialVerb, string> = {
  locate: "Locate",
  count: "Count",
  measure: "Measure",
  intersect: "Compare",
  transform: "Transform",
  calculate: "Calculate",
};

export const VERB_HELP: Record<SpatialVerb, string> = {
  locate:
    "Find features that match a spatial relationship and optional attribute filters.\nExample: schools inside selected districts.",
  count:
    "Summarize features by area or another layer — count, sum, average, min, max.",
  measure:
    "Compute nearest neighbors, distances, lengths, or areas between layers.",
  intersect:
    "Find overlapping / crossing relationships and return intersection features.",
  transform:
    "Change geometry — buffer, dissolve, clip, split, or convert feature types.",
  calculate:
    "Compute new attribute fields or summary statistics from existing fields.",
};

export const OUTPUT_LABELS: Record<SpatialOutput, string> = {
  layer: "Derived Layer",
  selection: "Select / Highlight",
  table: "Attribute Table",
  figure: "Figure / Stat",
  chart: "Chart",
};

export const OUTPUT_HELP: Record<SpatialOutput, string> = {
  layer: "Save matching features as a new project layer on the map.",
  selection: "Highlight matching features on the existing layer (no new layer).",
  table: "Open or export a tabular result of the matching features or summary.",
  figure: "Create a single number or short statistic for Design / Storymap.",
  chart: "Send summarized rows into a chart asset.",
};

export const PREDICATE_LABELS: Record<SpatialPredicate, string> = {
  within: "Within",
  contains: "Contains",
  intersects: "Intersects",
  crosses: "Crosses",
  nearest: "Nearest",
  distance: "Within Distance",
  buffer: "Buffer",
  dissolve: "Dissolve",
  none: "None",
};

export const PREDICATE_HELP: Record<SpatialPredicate, string> = {
  within: "Primary features completely inside the related layer.",
  contains: "Primary features that contain related features.",
  intersects: "Features that share any overlapping area or touch.",
  crosses: "Lines that cross other geometries without fully containing them.",
  nearest: "Closest related feature(s) for each primary feature.",
  distance: "Features within a specified distance of another layer.",
  buffer: "Expand features by a distance into zones.",
  dissolve: "Merge adjacent polygons, optionally by a group field.",
  none: "No spatial predicate — single-layer math or prep.",
};

export const GEOMETRY_LABELS: Record<SpatialGeometry, string> = {
  point: "Point",
  line: "Line",
  polygon: "Polygon",
};

export const SPATIAL_OPERATIONS: SpatialOperationDef[] = [
  // Locate
  {
    id: "locate_points_in_polygons",
    label: "Points in Polygons",
    verb: "locate",
    primary: "point",
    related: "polygon",
    predicates: ["within", "intersects"],
    outputs: ["layer", "selection", "table"],
    ready: false,
    needsRelated: true,
    description: "Find points that fall inside polygon features.",
    examples: ["Schools inside Districts where status = active"],
  },
  {
    id: "locate_lines_crossing_polygons",
    label: "Lines Crossing Polygons",
    verb: "locate",
    primary: "line",
    related: "polygon",
    predicates: ["crosses", "intersects", "within"],
    outputs: ["layer", "selection", "table"],
    ready: false,
    needsRelated: true,
    description: "Find line features that cross or touch polygons.",
    examples: ["Roads crossing flood zones"],
  },
  {
    id: "locate_polygons_intersecting_polygons",
    label: "Polygons Intersecting Polygons",
    verb: "locate",
    primary: "polygon",
    related: "polygon",
    predicates: ["intersects", "within", "contains"],
    outputs: ["layer", "selection", "table"],
    ready: false,
    needsRelated: true,
    description: "Find polygons that overlap another polygon layer.",
    examples: ["Parcels intersecting conservation areas"],
  },
  {
    id: "locate_points_near_lines",
    label: "Points Near Lines",
    verb: "locate",
    primary: "point",
    related: "line",
    predicates: ["distance", "nearest"],
    outputs: ["layer", "selection", "table"],
    ready: false,
    needsRelated: true,
    description: "Find points within a distance of line features.",
    examples: ["Addresses within 200 m of a highway"],
  },

  // Count / summarize
  {
    id: "count_points_in_polygons",
    label: "Count Points in Polygons",
    verb: "count",
    primary: "polygon",
    related: "point",
    predicates: ["intersects", "within"],
    outputs: ["layer", "table", "figure", "chart"],
    ready: true,
    legacyToolId: "spatial_aggregate",
    needsRelated: true,
    description: "Aggregate points into polygons (count / sum / avg).",
    examples: ["Count schools per district"],
  },
  {
    id: "summarize_within",
    label: "Summarize Within",
    verb: "count",
    primary: "polygon",
    related: "any",
    predicates: ["intersects", "within"],
    outputs: ["layer", "table", "figure"],
    ready: false,
    legacyToolId: "summarize_within",
    needsRelated: true,
    description: "Summarize points or lines that fall inside each polygon.",
    examples: ["Sum road length per neighborhood"],
  },
  {
    id: "summary_stats",
    label: "Summary Statistics",
    verb: "count",
    primary: "none",
    predicates: ["none"],
    outputs: ["table", "figure"],
    ready: true,
    legacyToolId: "summary_stats",
    description: "Field statistics for a single layer (count, sum, avg, min, max).",
    examples: ["Average household income for selected tracts"],
  },

  // Measure
  {
    id: "find_nearest",
    label: "Find Nearest",
    verb: "measure",
    primary: "any",
    related: "any",
    predicates: ["nearest"],
    outputs: ["layer", "table"],
    ready: true,
    legacyToolId: "find_nearest",
    needsRelated: true,
    description: "For each primary feature, find the nearest related feature(s).",
    examples: ["Nearest park to each school"],
  },
  {
    id: "match_within_distance",
    label: "Match Within Distance",
    verb: "measure",
    primary: "any",
    related: "any",
    predicates: ["distance"],
    outputs: ["layer", "table"],
    ready: true,
    legacyToolId: "match_within_distance",
    needsRelated: true,
    description:
      "1:1 nearest match within a distance for points, lines, or polygons. Creates Matched, Only A, and Only B; ambiguous pairs are reviewed on the map.",
    examples: [
      "Imported sites vs catalog facilities within 10 miles → matched + unmatched sets",
    ],
  },
  {
    id: "generate_near_table",
    label: "Near Table",
    verb: "measure",
    primary: "any",
    related: "any",
    predicates: ["nearest", "distance"],
    outputs: ["table", "layer"],
    ready: false,
    legacyToolId: "generate_near_table",
    needsRelated: true,
    description: "Build a distance table between two layers.",
    examples: ["Distance from every address to the nearest fire station"],
  },

  // Compare / intersect
  {
    id: "intersect_layers",
    label: "Intersect",
    verb: "intersect",
    primary: "any",
    related: "any",
    predicates: ["intersects"],
    outputs: ["layer", "table"],
    ready: false,
    legacyToolId: "intersect",
    needsRelated: true,
    description: "Return geometries where two layers overlap.",
    examples: ["Intersection of rivers and counties"],
  },
  {
    id: "clip_layers",
    label: "Clip",
    verb: "intersect",
    primary: "any",
    related: "polygon",
    predicates: ["within", "intersects"],
    outputs: ["layer"],
    ready: false,
    legacyToolId: "clip",
    needsRelated: true,
    description: "Keep only the portion of features inside a polygon clip layer.",
    examples: ["Clip roads to the study area"],
  },
  {
    id: "spatial_join",
    label: "Spatial Join",
    verb: "intersect",
    primary: "any",
    related: "any",
    predicates: ["intersects", "within", "contains", "nearest"],
    outputs: ["layer", "table"],
    ready: false,
    legacyToolId: "spatial_join",
    needsRelated: true,
    description: "Transfer attributes between layers based on spatial relationship.",
    examples: ["Join district names onto school points"],
  },

  // Transform
  {
    id: "buffer",
    label: "Buffer & Zones",
    verb: "transform",
    primary: "any",
    predicates: ["buffer"],
    outputs: ["layer"],
    ready: true,
    legacyToolId: "buffer",
    description: "Create zones around features by distance.",
    examples: ["500 m buffer around each clinic"],
  },
  {
    id: "dissolve",
    label: "Merge & Dissolve",
    verb: "transform",
    primary: "polygon",
    predicates: ["dissolve"],
    outputs: ["layer"],
    ready: true,
    legacyToolId: "dissolve",
    description: "Merge polygons, optionally by a group field.",
    examples: ["Dissolve parcels by owner"],
  },
  {
    id: "feature_to_point",
    label: "Feature to Point",
    verb: "transform",
    primary: "any",
    predicates: ["none"],
    outputs: ["layer"],
    ready: false,
    legacyToolId: "feature_to_point",
    description: "Convert polygons or lines to representative points.",
    examples: ["Centroids of census tracts"],
  },
  {
    id: "multipart_to_singlepart",
    label: "Multipart to Singlepart",
    verb: "transform",
    primary: "any",
    predicates: ["none"],
    outputs: ["layer"],
    ready: false,
    legacyToolId: "multipart_to_singlepart",
    description: "Split multipart features into individual parts.",
    examples: ["Separate island groups into single polygons"],
  },

  // Calculate
  {
    id: "ratio",
    label: "Normalize / Ratio",
    verb: "calculate",
    primary: "none",
    predicates: ["none"],
    outputs: ["layer"],
    ready: true,
    legacyToolId: "ratio",
    description: "Create a ratio of two numeric fields.",
    examples: ["vacancy_rate = vacant / total"],
  },
  {
    id: "percent_change",
    label: "Percent Change",
    verb: "calculate",
    primary: "none",
    predicates: ["none"],
    outputs: ["layer"],
    ready: true,
    legacyToolId: "percent_change",
    description: "Percent change between an initial and final field.",
    examples: ["pop_change = (2020 - 2010) / 2010"],
  },
  {
    id: "z_score",
    label: "Z-Score",
    verb: "calculate",
    primary: "none",
    predicates: ["none"],
    outputs: ["layer"],
    ready: true,
    legacyToolId: "z_score",
    description: "Standardize a numeric field relative to the layer mean.",
    examples: ["z_income for income field"],
  },
  {
    id: "calculate_geometry",
    label: "Calculate Geometry",
    verb: "calculate",
    primary: "any",
    predicates: ["none"],
    outputs: ["layer", "table"],
    ready: false,
    legacyToolId: "calculate_geometry",
    description: "Write length, area, or centroid coordinates into fields.",
    examples: ["Add area_km2 to each polygon"],
  },
];

export function operationsForVerb(verb: SpatialVerb): SpatialOperationDef[] {
  return SPATIAL_OPERATIONS.filter((op) => op.verb === verb);
}

export function normalizeGeometryKind(
  kind: string | null | undefined,
): SpatialGeometry | null {
  const k = (kind || "").toLowerCase();
  if (!k) return null;
  if (k.includes("point") || k === "circle") return "point";
  if (k.includes("line") && !k.includes("boundary")) return "line";
  if (
    k.includes("polygon") ||
    k.includes("fill") ||
    k.includes("boundary") ||
    k.includes("multipolygon")
  ) {
    return "polygon";
  }
  return null;
}

export function geometryRoleMatches(
  role: SpatialGeometryRole,
  kind: string | null | undefined,
): boolean {
  if (role === "any" || role === "none") return true;
  const normalized = normalizeGeometryKind(kind);
  if (!normalized) return true;
  return normalized === role;
}

export function filterOperations(opts: {
  verb?: SpatialVerb | null;
  primaryKind?: string | null;
  relatedKind?: string | null;
  readyOnly?: boolean;
}): SpatialOperationDef[] {
  const { verb, primaryKind, relatedKind, readyOnly } = opts;
  return SPATIAL_OPERATIONS.filter((op) => {
    if (verb && op.verb !== verb) return false;
    if (readyOnly && !op.ready) return false;
    if (primaryKind && !geometryRoleMatches(op.primary, primaryKind)) {
      return false;
    }
    if (
      relatedKind &&
      op.related &&
      !geometryRoleMatches(op.related, relatedKind)
    ) {
      return false;
    }
    return true;
  });
}

export function getOperation(id: string): SpatialOperationDef | undefined {
  return SPATIAL_OPERATIONS.find((op) => op.id === id);
}

export type SpatialQuestionRun = {
  mode: "question";
  operationId: string;
  primaryLayerId: string;
  relatedLayerId?: string;
  /** Ordered, extensible layer roles for multi-layer analyses. */
  layerInputs?: {
    layerId: string;
    role: string;
    conditions?: LayerCondition[];
  }[];
  primaryConditions?: LayerCondition[];
  relatedConditions?: LayerCondition[];
  predicate?: SpatialPredicate;
  measure?: {
    distance?: number;
    units?: "meters" | "kilometers" | "feet" | "miles";
    style?: "overlap" | "dissolve";
    maxNearest?: number;
    groupField?: string;
    geometryPriority?: "a" | "b" | "midpoint";
    matchRule?: "nearest_within";
  };
  summarize?: {
    op: "count" | "sum" | "avg" | "min" | "max";
    field?: string;
    resultField?: string;
  };
  calculate?: {
    newFieldName?: string;
    expression?: string;
    numerator?: string;
    denominator?: string;
    valueField?: string;
    resultField?: string;
  };
  output: SpatialOutput;
};

/** Map a question run onto the legacy { tool, layerId, candidateLayerId, params } payload. */
export function questionToLegacyPayload(q: SpatialQuestionRun): {
  tool: SpatialToolId;
  layerId: string;
  candidateLayerId?: string;
  params: Record<string, unknown>;
} | null {
  const op = getOperation(q.operationId);
  if (!op?.ready || !op.legacyToolId) return null;

  const params: Record<string, unknown> = {};
  if (q.measure) {
    if (q.measure.distance != null) params.distance = q.measure.distance;
    if (q.measure.units) params.units = q.measure.units;
    if (q.measure.style) params.style = q.measure.style;
    if (q.measure.maxNearest != null) params.maxNearest = q.measure.maxNearest;
    if (q.measure.groupField) params.groupField = q.measure.groupField;
    if (q.measure.geometryPriority)
      params.geometryPriority = q.measure.geometryPriority;
    if (q.measure.matchRule) params.matchRule = q.measure.matchRule;
  }
  if (q.summarize) {
    params.operation = q.summarize.op;
    if (q.summarize.field) params.valueField = q.summarize.field;
    if (q.summarize.resultField) params.resultField = q.summarize.resultField;
  }
  if (q.calculate) {
    if (q.calculate.newFieldName) params.newFieldName = q.calculate.newFieldName;
    if (q.calculate.expression) params.expression = q.calculate.expression;
    if (q.calculate.numerator) params.numerator = q.calculate.numerator;
    if (q.calculate.denominator) params.denominator = q.calculate.denominator;
    if (q.calculate.valueField) params.valueField = q.calculate.valueField;
    if (q.calculate.resultField) params.resultField = q.calculate.resultField;
  }

  // Spatial aggregate: area/primary = polygons, candidate = points/lines to summarize.
  // Buffer/dissolve/calculate use primary only.
  return {
    tool: op.legacyToolId,
    layerId: q.primaryLayerId,
    candidateLayerId: q.relatedLayerId,
    params,
  };
}

export function pairLabel(
  primary: SpatialGeometry | null,
  related: SpatialGeometry | null,
): string | null {
  if (!primary && !related) return null;
  if (primary && !related) return GEOMETRY_LABELS[primary];
  if (!primary || !related) return null;
  const a = GEOMETRY_LABELS[primary];
  const b = GEOMETRY_LABELS[related];
  if (primary === "point" && related === "polygon") return "Points in Polygons";
  if (primary === "line" && related === "polygon") return "Lines crossing Polygons";
  if (primary === "polygon" && related === "point") return "Polygons summarizing Points";
  if (primary === "line" && related === "line") return "Lines intersect Lines";
  if (primary === "polygon" && related === "polygon")
    return "Polygons intersect Polygons";
  if (primary === "point" && related === "line") return "Points near Lines";
  if (primary === "point" && related === "point") return "Points to Points";
  return `${a} × ${b}`;
}

export function buildQuestionSentence(opts: {
  operation?: SpatialOperationDef | null;
  primaryTitle?: string | null;
  relatedTitle?: string | null;
  predicate?: SpatialPredicate | null;
  output?: SpatialOutput | null;
}): string {
  const {
    operation,
    primaryTitle,
    relatedTitle,
    predicate,
    output,
  } = opts;
  if (!operation) return "Choose what you are trying to do.";
  const primary = primaryTitle?.trim() || "the primary layer";
  const related = relatedTitle?.trim() || "the related layer";
  const pred =
    predicate && predicate !== "none"
      ? PREDICATE_LABELS[predicate].toLowerCase()
      : null;
  const out = output ? OUTPUT_LABELS[output].toLowerCase() : "a result";

  switch (operation.verb) {
    case "locate":
      return `Find features from ${primary}${
        pred ? ` that ${pred}` : ""
      }${operation.needsRelated ? ` ${related}` : ""}, then create ${out}.`;
    case "count":
      if (operation.id === "summary_stats") {
        return `Summarize fields on ${primary}, then create ${out}.`;
      }
      return `Summarize features from ${related} for each feature in ${primary}, then create ${out}.`;
    case "measure":
      return `Measure ${pred || "nearest / distance"} from ${primary} to ${related}, then create ${out}.`;
    case "intersect":
      return `Compare ${primary} with ${related} (${pred || "intersects"}), then create ${out}.`;
    case "transform":
      return `${operation.label} on ${primary}, then create ${out}.`;
    case "calculate":
      return `Calculate a new field on ${primary}, then create ${out}.`;
    default:
      return `${operation.label} on ${primary}.`;
  }
}
