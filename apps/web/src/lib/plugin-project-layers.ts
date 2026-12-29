/** Project layers the plug-in form may use. Catalog rows are not a project layer. */

export const REMOVED_LAYER_TOAST = "A layer used here was removed from the project";

type LayerRef = { sourceKind: string; sourceId: string };

export function projectLayerChoices<T extends LayerRef>(sources: T[]): T[] {
  return sources.filter((source) => source.sourceKind === "project_layer");
}

/** Keep assignments whose project layer is still in the list a reopened pane would show. */
export function keepProjectLayers<T extends LayerRef>(
  rows: T[],
  sources: LayerRef[],
): { kept: T[]; removed: string[] } {
  const present = new Set(projectLayerChoices(sources).map((source) => source.sourceId));
  const kept: T[] = [];
  const removed: string[] = [];
  for (const row of rows) {
    if (row.sourceKind === "project_layer" && present.has(row.sourceId)) kept.push(row);
    else removed.push(row.sourceId);
  }
  return { kept, removed };
}
