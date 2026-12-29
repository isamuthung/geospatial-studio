/**
 * Leaf helpers for “normal point” vs sprite vs badge.
 * No imports — keep this free of catalog / schema / React so webpack
 * cannot leave these bindings undefined during init.
 */

export const PLAIN_POINT_ICON_ID = "pt-circle";

export function isPlainPointIconId(id?: string | null): boolean {
  return !id || id === PLAIN_POINT_ICON_ID;
}

/** Filled primitives (keep in sync with `point-icons/catalog` group `primitives`). */
const FILLED_PRIMITIVE_ICON_IDS = new Set([
  "pt-square",
  "pt-rounded-square",
  "pt-triangle",
  "pt-diamond",
  "pt-hexagon",
  "pt-octagon",
  "pt-star",
]);

/**
 * White disc + outline only for pins, Lucide glyphs, and custom uploads.
 * Filled primitives paint the shape itself.
 */
export function iconIdUsesBadge(iconId?: string | null): boolean {
  if (isPlainPointIconId(iconId)) return false;
  if (iconId && FILLED_PRIMITIVE_ICON_IDS.has(iconId)) return false;
  return Boolean(iconId);
}
