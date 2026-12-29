/** A project layer the automatic board cleanup is allowed to see. */
export type BoardLayer = {
  id: string;
  dimension?: string | null;
  layer_key?: string | null;
  catalog_layer_id?: string | null;
  catalog_source_id?: string | null;
};

/**
 * Every project layer survives automatic cleanup.
 * Plug-in inputs and preset layers are ordinary project layers and often
 * have no map card. The user deletes a layer from Contents or its card.
 */
export function layerSurvivesBoardCleanup(_layer: BoardLayer): boolean {
  return true;
}

/** Layer ids a board load would delete because they are not on a card or map. */
export function projectLayerIdsDroppedByBoardCleanup(
  layers: BoardLayer[],
  onBoard: ReadonlySet<string>,
): string[] {
  return layers
    .filter((layer) => !onBoard.has(layer.id) && !layerSurvivesBoardCleanup(layer))
    .map((layer) => layer.id);
}
