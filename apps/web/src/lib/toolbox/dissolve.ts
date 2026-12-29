/**
 * Dissolve toolbox tool.
 * API tool: dissolve. One polygon layer, optional group field.
 */

import type { ToolboxToolId } from "@/lib/toolbox/catalog";
import type { SpatialQuestionRun } from "@/lib/spatial-tools";

export const DISSOLVE_TOOL_ID = "dissolve" satisfies ToolboxToolId;

export function dissolveQuestion(
  layerId: string,
  groupField: string,
): SpatialQuestionRun {
  const group = groupField.trim();
  return {
    mode: "question",
    operationId: "dissolve",
    primaryLayerId: layerId,
    ...(group ? { measure: { groupField: group } } : {}),
    output: "layer",
  };
}
