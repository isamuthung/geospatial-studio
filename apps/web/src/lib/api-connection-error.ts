/** Shown when the Next server loses its fetch to the API mid-upload or mid-poll. */
export const API_CONNECTION_DROPPED = "Connection dropped. Watch the % banner.";

/** Browser/fetch failures that mean the socket died, not a catalog validation error. */
export function isBrowserConnectionDrop(text: string): boolean {
  const lower = text.toLowerCase();
  return (
    lower === "fetch failed" ||
    lower.includes("econnreset") ||
    lower.includes("network error") ||
    lower.includes("failed to fetch")
  );
}

/** Shown when map GeoJSON could not be reached. A later retry clears it. */
export const MAP_DATA_UNAVAILABLE = "Couldn't load map data";

/** Socket drops and reloads, not an empty clip or a bad layer. */
export function isTransientMapLoadError(err: unknown): boolean {
  const text =
    typeof err === "string"
      ? err
      : err instanceof Error
        ? err.message
        : "";
  if (!text) return false;
  if (text === MAP_DATA_UNAVAILABLE) return true;
  if (isBrowserConnectionDrop(text)) return true;
  return isTransientCatalogConnectionError(text);
}

/**
 * List-poll failures that should keep the last catalog rows.
 * Does not match a real ingest error that merely contains "timeout".
 */
export function isTransientCatalogConnectionError(text: string): boolean {
  const lower = text.toLowerCase();
  return (
    lower.includes("connection dropped") ||
    lower.includes("lost connection") ||
    lower.includes("proxy timeout") ||
    lower.includes("econnreset") ||
    lower.includes("fetch failed")
  );
}
