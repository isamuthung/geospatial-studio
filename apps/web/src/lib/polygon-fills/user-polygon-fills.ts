import {
  DEFAULT_STARRED_POLYGON_IDS,
  PLATFORM_POLYGON_FILLS,
  polygonFillById,
  type PlatformPolygonFill,
} from "@/lib/polygon-fills/catalog";

export const MAX_STARRED_POLYGON_FILLS = 10;

const STORAGE_KEY = "cu.polygon-fills.v1";

export type PolygonFillsStore = {
  starredIds?: string[];
  colors?: Record<string, string>;
  fills?: PlatformPolygonFill[];
};

type PrefsUser = {
  preferences?: {
    polygonFills?: PolygonFillsStore;
  };
};

const HEX = /^#([0-9a-fA-F]{6})$/;

let persistTimer: ReturnType<typeof setTimeout> | null = null;
let hydratePromise: Promise<void> | null = null;

function cleanColors(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object") return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === "string" && HEX.test(v)) out[k] = v.toLowerCase();
  }
  return out;
}

function readStore(): PolygonFillsStore {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as PolygonFillsStore;
    return {
      starredIds: Array.isArray(parsed.starredIds) ? parsed.starredIds : [],
      colors: cleanColors(parsed.colors),
      fills: Array.isArray(parsed.fills) ? parsed.fills : [],
    };
  } catch {
    return {};
  }
}

function writeStore(store: PolygonFillsStore) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    /* ignore */
  }
}

function schedulePersist() {
  if (typeof window === "undefined") return;
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    void persistPolygonFillsToServer();
  }, 400);
}

export async function persistPolygonFillsToServer(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  const store = readStore();
  try {
    const res = await fetch("/api/auth/me", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        preferences: {
          polygonFills: {
            starredIds: store.starredIds || [],
            colors: store.colors || {},
            fills: store.fills || [],
          },
        },
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export function hydratePolygonFillsFromServer(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (hydratePromise) return hydratePromise;
  hydratePromise = (async () => {
    try {
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { user?: PrefsUser };
      const remote = data.user?.preferences?.polygonFills;
      const local = readStore();
      const remoteStars = Array.isArray(remote?.starredIds) ? remote!.starredIds : [];
      const remoteColors = cleanColors(remote?.colors);
      const remoteFills = Array.isArray(remote?.fills) ? remote!.fills : [];
      if (
        remoteStars.length > 0 ||
        Object.keys(remoteColors).length > 0 ||
        remoteFills.length > 0
      ) {
        writeStore({
          starredIds: remoteStars.length > 0 ? remoteStars : local.starredIds,
          colors:
            Object.keys(remoteColors).length > 0 ? remoteColors : local.colors,
          fills: remoteFills.length > 0 ? remoteFills : local.fills,
        });
        return;
      }
      if (
        (local.starredIds && local.starredIds.length > 0) ||
        (local.colors && Object.keys(local.colors).length > 0) ||
        (local.fills && local.fills.length > 0)
      ) {
        await persistPolygonFillsToServer();
      }
    } catch {
      /* keep local */
    } finally {
      hydratePromise = null;
    }
  })();
  return hydratePromise;
}

export function effectiveStarredPolygonIds(): string[] {
  const stored = readStore().starredIds;
  if (stored && stored.length > 0) {
    return stored.slice(0, MAX_STARRED_POLYGON_FILLS);
  }
  return [...DEFAULT_STARRED_POLYGON_IDS];
}

export function resolvePolygonFill(
  id: string | null | undefined,
): PlatformPolygonFill | undefined {
  if (!id) return undefined;
  return (
    polygonFillById(id) ||
    (readStore().fills || []).find((p) => p.id === id)
  );
}

export function starredPolygonFills(): PlatformPolygonFill[] {
  return effectiveStarredPolygonIds()
    .map((id) => resolvePolygonFill(id))
    .filter((p): p is PlatformPolygonFill => !!p);
}

export function isPolygonFillStarred(id: string): boolean {
  return effectiveStarredPolygonIds().includes(id);
}

export function toggleStarPolygonFill(
  id: string,
): { ok: true; starred: boolean } | { ok: false; reason: string } {
  const current = [...effectiveStarredPolygonIds()];
  if (current.includes(id)) {
    const store = readStore();
    store.starredIds = current.filter((s) => s !== id);
    writeStore(store);
    schedulePersist();
    return { ok: true, starred: false };
  }
  if (current.length >= MAX_STARRED_POLYGON_FILLS) {
    return {
      ok: false,
      reason: `You can star up to ${MAX_STARRED_POLYGON_FILLS} polygon fills. Unstar one first.`,
    };
  }
  const store = readStore();
  store.starredIds = [...current, id];
  writeStore(store);
  schedulePersist();
  return { ok: true, starred: true };
}

export function polygonFillColor(style: PlatformPolygonFill): string {
  const over = readStore().colors?.[style.id];
  return over || style.fill;
}

export function setPolygonFillColor(id: string, hex: string) {
  if (!HEX.test(hex)) return;
  const store = readStore();
  store.colors = { ...(store.colors || {}), [id]: hex.toLowerCase() };
  writeStore(store);
  schedulePersist();
}

export function resetPolygonFillColor(id: string) {
  const store = readStore();
  if (!store.colors?.[id]) return;
  const next = { ...store.colors };
  delete next[id];
  store.colors = next;
  writeStore(store);
  schedulePersist();
}

export function saveCustomPolygonFill(
  fill: PlatformPolygonFill,
): PlatformPolygonFill {
  const store = readStore();
  const next = { ...fill, custom: true, folder: "custom", group: "custom" };
  const fills = [...(store.fills || [])];
  const idx = fills.findIndex((p) => p.id === next.id);
  if (idx >= 0) fills[idx] = next;
  else fills.push(next);
  store.fills = fills;
  writeStore(store);
  schedulePersist();
  return next;
}

export function deleteCustomPolygonFill(id: string) {
  const store = readStore();
  store.fills = (store.fills || []).filter((p) => p.id !== id);
  if (store.starredIds?.includes(id)) {
    store.starredIds = store.starredIds.filter((s) => s !== id);
  }
  writeStore(store);
  schedulePersist();
}

export function allPlatformPolygonFills(): PlatformPolygonFill[] {
  return [...PLATFORM_POLYGON_FILLS, ...(readStore().fills || [])];
}

export { polygonFillById };
