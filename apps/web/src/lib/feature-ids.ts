/**
 * Product names vs ids saved in workspace JSON and layer rows.
 *
 * Writers still emit the canonical id (`clean-ai`, `spatial-tools`,
 * `clean-ai:`). Readers accept the product-name aliases so a later release
 * can switch what it writes without breaking projects saved before that.
 *
 * Keep this list in lockstep with `apps/api/app/services/feature_ids.py`.
 * Do not start writing an alias until this reader is on every environment
 * that opens the same database.
 */

export type CanonicalTabType =
  | "clean-ai"
  | "search-ai"
  | "research-ai"
  | "docs-ai"
  | "spatial-tools";

/** First entry is the id we write today. Later entries are accepted on load. */
export const TAB_TYPE_ALIASES: Record<CanonicalTabType, readonly string[]> = {
  "clean-ai": ["clean-ai", "sheets", "sheets-ai", "dataset-ai"],
  "search-ai": ["search-ai", "locate"],
  "research-ai": ["research-ai", "research"],
  "docs-ai": ["docs-ai", "sources", "source-ai"],
  "spatial-tools": ["spatial-tools", "toolbox", "basic-analysis"],
};

/** JSON keys on a tab that hold that feature's session. First is what we write. */
export const TAB_SESSION_KEYS: Record<CanonicalTabType, readonly string[]> = {
  "clean-ai": ["cleanAi", "sheets", "sheetsAi", "datasetAi"],
  "search-ai": ["searchAi", "locate"],
  "research-ai": ["researchAi", "research"],
  "docs-ai": ["docsAi", "sources"],
  "spatial-tools": ["spatialTools", "toolbox"],
};

const TAB_ALIAS_TO_CANONICAL: Record<string, CanonicalTabType> = {};
for (const [canonical, aliases] of Object.entries(TAB_TYPE_ALIASES) as [
  CanonicalTabType,
  readonly string[],
][]) {
  for (const alias of aliases) TAB_ALIAS_TO_CANONICAL[alias] = canonical;
}

export function canonicalWorkspaceTabType(raw: unknown): CanonicalTabType | null {
  if (typeof raw !== "string") return null;
  return TAB_ALIAS_TO_CANONICAL[raw.trim().toLowerCase()] ?? null;
}

export function tabSessionPayload(
  tab: Record<string, unknown>,
  canonical: CanonicalTabType,
): unknown {
  for (const key of TAB_SESSION_KEYS[canonical]) {
    if (tab[key] != null) return tab[key];
  }
  return undefined;
}

/** Pane object keys in `snapshot.panes`. First is what we write. */
export const PANE_KEY_ALIASES: Record<string, readonly string[]> = {
  "spatial-tools": ["spatial-tools", "toolbox", "basic-analysis"],
};

export function paneRecord<T>(
  raw: Record<string, T | undefined>,
  canonical: string,
): T | undefined {
  const keys = PANE_KEY_ALIASES[canonical] ?? [canonical];
  for (const key of keys) {
    const hit = raw[key];
    if (hit != null) return hit;
  }
  return undefined;
}

/** Catalog id prefix written on a sheet-derived layer. */
export const SHEETS_LAYER_CATALOG_PREFIXES = ["clean-ai-", "sheets-"] as const;
/** Layer key prefix written on a sheet-derived layer. */
export const SHEETS_LAYER_KEY_PREFIXES = ["clean-ai:", "sheets:"] as const;

export function isSheetsDerivedLayerIds(
  catalogLayerId?: string | null,
  layerKey?: string | null,
): boolean {
  const cat = (catalogLayerId || "").toLowerCase();
  const key = (layerKey || "").toLowerCase();
  return (
    SHEETS_LAYER_CATALOG_PREFIXES.some((prefix) => cat.startsWith(prefix)) ||
    SHEETS_LAYER_KEY_PREFIXES.some((prefix) => key.startsWith(prefix))
  );
}
