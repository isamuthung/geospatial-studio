/**
 * In-memory Dataset AI preview cache for the SPA session.
 * Survives tab switches (component remounts); clears on full page reload.
 */

import type { FeatureCollection } from "geojson";

import type { SheetSession } from "@/lib/sheet-document";
import {
  activeSheetMatchRole,
  sheetMatchAnalysisLayerIds,
  sheetGeometryMeasureKey,
} from "@/lib/sheet-document";
import type { SheetPreviewRow } from "@/lib/sheet-materialize";

type BundleEntry = Record<string, FeatureCollection | null>;

const bundleCache = new Map<string, BundleEntry>();
const rowsCache = new Map<string, SheetPreviewRow[]>();
/** Keys whose cache came from a network GeoJSON/attributes fetch, not map hints. */
const bundleNetworked = new Set<string>();
/** In-flight GeoJSON loads — Values + workbook prefetch share one request. */
const bundleInflight = new Map<string, Promise<BundleEntry>>();
/**
 * A wide attribute table is one preview (properties for every column) plus
 * the feature bundle it was built from. Holding six of each kept old sheets
 * resident while the open grid was trying to pan, so the two limits differ:
 *
 * - Built rows (`SheetPreviewRow[]`) are what a sheet switch has to rebuild
 *   from scratch, so we keep more of them resident — this is what made
 *   flipping between sheets in a workbook feel heavy.
 * - Raw feature bundles carry full (if simplified) GeoJSON geometry and are
 *   far heavier in memory, so we hold fewer of them to protect panning.
 */
const MAX_BUNDLE_CACHE = 4;
const MAX_ROWS_CACHE = 8;

function evictOldest<T>(cache: Map<string, T>, max: number): void {
  while (cache.size > max) {
    const first = cache.keys().next().value;
    if (first == null) break;
    cache.delete(first);
  }
}

export function sheetSourceLayersKey(session: SheetSession): string {
  return session.sources.map((s) => `${s.key}:${s.projectLayerId}`).join("|");
}

export function sheetJoinCacheKey(session: SheetSession): string {
  if (session.join.kind === "match_analysis") {
    return `${session.join.matchedLayerId}|${session.join.onlyALayerId}|${session.join.onlyBLayerId}|${session.join.sourceALayerId || ""}|${session.join.sourceBLayerId || ""}|${session.join.geometrySourceKey || "A"}`;
  }
  return `${session.join.kind}:${session.join.kind !== "none" ? session.join.geometrySourceKey || "A" : "A"}`;
}

export function sheetFieldsCacheKey(session: SheetSession): string {
  return session.outputFields.map((f) => f.id).join(",");
}

export function sheetBundleCacheKey(
  projectId: string,
  session: SheetSession,
): string {
  const ids = new Set<string>();
  for (const s of session.sources) {
    if (s.projectLayerId) ids.add(s.projectLayerId);
  }
  if (session.join.kind === "match_analysis") {
    for (const id of sheetMatchAnalysisLayerIds(session)) ids.add(id);
  }
  const measure = sheetGeometryMeasureKey(session);
  return `${projectId}::bundle::v2::${[...ids].filter(Boolean).sort().join("|")}${measure ? `::${measure}` : ""}`;
}

export function sheetRowsCacheKey(
  projectId: string,
  session: SheetSession,
): string {
  // Field schema is applied at render time — do not bust this cache on alias
  // / column edits (that was refetching GeoJSON on every header rename).
  const workbook = session.sources.length
    ? ""
    : (session.workbookRowIds || []).join(",");
  const role = activeSheetMatchRole(session) || "all";
  const measure = sheetGeometryMeasureKey(session);
  return `${projectId}::rows::v2::${sheetSourceLayersKey(session)}::${sheetJoinCacheKey(session)}::${workbook}::${role}${measure ? `::${measure}` : ""}`;
}

export function getSheetBundleCache(key: string): BundleEntry | null {
  return bundleCache.get(key) ?? null;
}

export function setSheetBundleCache(key: string, bundle: BundleEntry): void {
  if (bundleCache.has(key)) bundleCache.delete(key);
  bundleCache.set(key, bundle);
  evictOldest(bundleCache, MAX_BUNDLE_CACHE);
}

export function markSheetBundleNetworked(key: string): void {
  bundleNetworked.add(key);
}

export function sheetBundleIsNetworked(key: string): boolean {
  return bundleNetworked.has(key);
}

export function getSheetBundleInflight(
  key: string,
): Promise<BundleEntry> | null {
  return bundleInflight.get(key) ?? null;
}

export function setSheetBundleInflight(
  key: string,
  pending: Promise<BundleEntry>,
): void {
  bundleInflight.set(key, pending);
}

export function clearSheetBundleInflight(key: string): void {
  bundleInflight.delete(key);
}

export function getSheetRowsCache(key: string): SheetPreviewRow[] | null {
  return rowsCache.has(key) ? (rowsCache.get(key) as SheetPreviewRow[]) : null;
}

export function setSheetRowsCache(
  key: string,
  rows: SheetPreviewRow[],
): void {
  if (rowsCache.has(key)) rowsCache.delete(key);
  rowsCache.set(key, rows);
  evictOldest(rowsCache, MAX_ROWS_CACHE);
}

/** Drop excluded rows from a cached preview without refetching GeoJSON. */
export function dropSheetRowsCacheIds(key: string, ids: string[]): void {
  const cur = rowsCache.get(key);
  if (!cur?.length || !ids.length) return;
  const drop = new Set(ids);
  rowsCache.set(
    key,
    cur.filter((r) => !drop.has(r.id)),
  );
}
