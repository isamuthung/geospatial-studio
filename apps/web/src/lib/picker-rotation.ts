/**
 * Visible swatch order for the symbology pickers.
 * Choosing something from More puts it first and drops the last chip.
 */

const STORAGE_KEY = "cu.symbology-picker-rotation.v1";

function readAll(): Record<string, string[]> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    const out: Record<string, string[]> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (!Array.isArray(value)) continue;
      out[key] = value.filter((id): id is string => typeof id === "string" && id.length > 0);
    }
    return out;
  } catch {
    return {};
  }
}

export function readPickerRotation(key: string): string[] | null {
  const ids = readAll()[key];
  return ids && ids.length ? ids : null;
}

/** Move `id` to the front. A new id pushes the last visible chip out. */
export function promotePickerRotation(
  key: string,
  id: string,
  visibleIds: string[],
  limit: number,
): string[] {
  const cap = Math.max(1, limit);
  const rest = visibleIds.filter((item) => item !== id);
  const next = [id, ...rest].slice(0, cap);
  const store = readAll();
  store[key] = next;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    /* private mode */
  }
  return next;
}

export function orderByRotation<T extends { id: string }>(
  saved: string[] | null,
  defaults: T[],
  limit: number,
  resolve: (id: string) => T | undefined,
): T[] {
  if (!saved?.length) return defaults.slice(0, limit);
  const seen = new Set<string>();
  const out: T[] = [];
  for (const id of saved) {
    if (seen.has(id)) continue;
    const item = resolve(id);
    if (!item) continue;
    seen.add(id);
    out.push(item);
    if (out.length >= limit) return out;
  }
  for (const item of defaults) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
    if (out.length >= limit) break;
  }
  return out;
}
