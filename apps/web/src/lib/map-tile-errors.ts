import type maplibregl from "maplibre-gl";

/**
 * MapLibre turns a tile request that never got a response into
 * `AJAXError: Failed to fetch (0)`. With no listener, that is printed
 * and the dev overlay treats it as an application error. The map retries.
 */
export function isDroppedTileFetch(error: unknown): boolean {
  const message = error instanceof Error ? error.message : "";
  return message.startsWith("AJAXError: Failed to fetch (0):");
}

export function quietDroppedTileFetches(map: maplibregl.Map) {
  map.on("error", (event) => {
    const error = (event as { error?: unknown }).error;
    if (isDroppedTileFetch(error)) return;
    if (error instanceof Error && error.name === "AbortError") return;
    console.error(error ?? event);
  });
}
