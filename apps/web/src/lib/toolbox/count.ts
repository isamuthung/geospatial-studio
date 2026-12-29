/**
 * Count toolbox tool.
 * operationId count_points_in_polygons maps to API tool spatial_aggregate.
 * Areas are the primary layer; features are the candidate layer.
 */

import type { ToolboxToolId } from "@/lib/toolbox/catalog";
import type { SpatialQuestionRun } from "@/lib/spatial-tools";

export const COUNT_TOOL_ID = "count" satisfies ToolboxToolId;

export function countQuestion(
  areaLayerId: string,
  featureLayerId: string,
): SpatialQuestionRun {
  return {
    mode: "question",
    operationId: "count_points_in_polygons",
    primaryLayerId: areaLayerId,
    relatedLayerId: featureLayerId,
    summarize: { op: "count" },
    output: "layer",
  };
}
