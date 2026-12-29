/**
 * Overlap Analysis — first Toolbox tool.
 *
 * Package boundary:
 *   UI wizard  → OverlapAnalysisPane (5 steps; SpatialToolsPane implementation)
 *   Job draft  → basic-analysis-job (pane.jobDraft on spatial-tools)
 *   Run        → POST /projects/{id}/spatial/run
 *   Host hook  → onMatchAnalysisComplete (WorkspaceShell)
 *     closes the Toolbox pane, places Overlap Analysis Map + Results (Venn),
 *     Open in Sheets via analysis-result-sheets / clean-ai
 *
 * Host adapters stay in WorkspaceShell. New Toolbox tools get their own
 * folder + catalog entry — do not add buffer / dissolve / calculate here.
 */

import type { SpatialVerb } from "@/lib/spatial-tools";

export const OVERLAP_ANALYSIS_TOOL_ID = "overlap-analysis" as const;

export const OVERLAP_ANALYSIS_MAP_TITLE = "Overlap Analysis Map";
export const OVERLAP_ANALYSIS_RESULTS_TITLE = "Overlap Analysis Results";

/** Spatial operations that belong in this tool (ready or coming soon). */
export const OVERLAP_ANALYSIS_OPERATION_IDS = [
  "match_within_distance",
  "locate_points_in_polygons",
  "locate_lines_crossing_polygons",
  "locate_polygons_intersecting_polygons",
  "locate_points_near_lines",
  "generate_near_table",
  "intersect_layers",
  "clip_layers",
  "spatial_join",
] as const;

export type OverlapAnalysisOperationId =
  (typeof OVERLAP_ANALYSIS_OPERATION_IDS)[number];

export const OVERLAP_ANALYSIS_VERBS: SpatialVerb[] = [
  "locate",
  "measure",
  "intersect",
];

export function isOverlapAnalysisOperation(id: string): boolean {
  return (OVERLAP_ANALYSIS_OPERATION_IDS as readonly string[]).includes(id);
}
