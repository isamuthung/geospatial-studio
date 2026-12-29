/**
 * Starred platform point icons. Server SSOT: users.preferences.pointIcons.
 */

import {
  DEFAULT_STARRED_POINT_IDS,
  PLATFORM_POINT_ICONS,
  pointIconById,
  type PlatformPointIcon,
} from "@/lib/point-icons/catalog";

export const MAX_STARRED_POINT_ICONS = 10;

const STORAGE_KEY = "cu.point-icons.v1";

const HEX = /^#([0-9a-fA-F]{6})$/;

export type PointIconsStore = {
  starredIds?: string[];
  colors?: Record<string, string>;
  icons?: PlatformPointIcon[];
};

function cleanColors(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object") return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === "string" && HEX.test(v)) out[k] = v.toLowerCase();
  }
  return out;
}

type PrefsUser = {
  preferences?: {
    pointIcons?: PointIconsStore;
  };
};

let persistTimer: ReturnType<typeof setTimeout> | null = null;
let hydratePromise: Promise<void> | null = null;

function readStore(): PointIconsStore {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as PointIconsStore;
    return {
      starredIds: Array.isArray(parsed.starredIds) ? parsed.starredIds : [],
      colors: cleanColors(parsed.colors),
      icons: Array.isArray(parsed.icons) ? parsed.icons : [],
    };
  } catch {
    return {};
  }
}

function writeStore(store: PointIconsStore) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    /* ignore quota */
  }
}

function schedulePersist() {
  if (typeof window === "undefined") return;
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    void persistPointIconsToServer();
  }, 400);
}

export async function persistPointIconsToServer(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  const store = readStore();
  try {
    const res = await fetch("/api/auth/me", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        preferences: {
          pointIcons: {
            starredIds: store.starredIds || [],
            colors: store.colors || {},
            icons: store.icons || [],
          },
        },
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export function hydratePointIconsFromServer(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (hydratePromise) return hydratePromise;
  hydratePromise = (async () => {
    try {
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { user?: PrefsUser };
      const remote = data.user?.preferences?.pointIcons;
      const local = readStore();
      const remoteStars = Array.isArray(remote?.starredIds)
        ? remote!.starredIds
        : [];
      const remoteColors = cleanColors(remote?.colors);
      const remoteIcons = Array.isArray(remote?.icons) ? remote!.icons : [];
      if (
        remoteStars.length > 0 ||
        Object.keys(remoteColors).length > 0 ||
        remoteIcons.length > 0
      ) {
        writeStore({
          starredIds: remoteStars.length > 0 ? remoteStars : local.starredIds,
          colors:
            Object.keys(remoteColors).length > 0 ? remoteColors : local.colors,
          icons: remoteIcons.length > 0 ? remoteIcons : local.icons,
        });
        return;
      }
      if (
        (local.starredIds && local.starredIds.length > 0) ||
        (local.colors && Object.keys(local.colors).length > 0) ||
        (local.icons && local.icons.length > 0)
      ) {
        await persistPointIconsToServer();
      }
    } catch {
      /* keep local */
    } finally {
      hydratePromise = null;
    }
  })();
  return hydratePromise;
}

export function effectiveStarredPointIds(): string[] {
  const stored = readStore().starredIds;
  if (stored && stored.length > 0) {
    return stored.slice(0, MAX_STARRED_POINT_ICONS);
  }
  return [...DEFAULT_STARRED_POINT_IDS];
}

export function isPointIconStarred(id: string): boolean {
  return effectiveStarredPointIds().includes(id);
}

export function resolvePointIcon(
  id: string | null | undefined,
): PlatformPointIcon | undefined {
  if (!id) return undefined;
  return pointIconById(id) || listCustomPointIcons().find((p) => p.id === id);
}

export function starredPointIcons(): PlatformPointIcon[] {
  return effectiveStarredPointIds()
    .map((id) => resolvePointIcon(id))
    .filter((p): p is PlatformPointIcon => !!p);
}

export function toggleStarPointIcon(
  id: string,
): { ok: true; starred: boolean } | { ok: false; reason: string } {
  const current = [...effectiveStarredPointIds()];
  if (current.includes(id)) {
    const store = readStore();
    store.starredIds = current.filter((s) => s !== id);
    writeStore(store);
    schedulePersist();
    return { ok: true, starred: false };
  }
  if (current.length >= MAX_STARRED_POINT_ICONS) {
    return {
      ok: false,
      reason: `You can star up to ${MAX_STARRED_POINT_ICONS} point icons. Unstar one first.`,
    };
  }
  const store = readStore();
  store.starredIds = [...current, id];
  writeStore(store);
  schedulePersist();
  return { ok: true, starred: true };
}

export function pointColorOverride(id: string): string | undefined {
  return readStore().colors?.[id];
}

export function setPointIconColor(id: string, hex: string) {
  if (!HEX.test(hex)) return;
  const store = readStore();
  store.colors = { ...(store.colors || {}), [id]: hex.toLowerCase() };
  writeStore(store);
  schedulePersist();
}

export function resetPointIconColor(id: string) {
  const store = readStore();
  if (!store.colors?.[id]) return;
  const next = { ...store.colors };
  delete next[id];
  store.colors = next;
  writeStore(store);
  schedulePersist();
}

export function listCustomPointIcons(): PlatformPointIcon[] {
  return readStore().icons || [];
}

export function saveCustomPointIcon(icon: PlatformPointIcon): PlatformPointIcon {
  const store = readStore();
  const next = { ...icon, custom: true, folder: "custom", group: "custom" };
  const icons = [...(store.icons || [])];
  const idx = icons.findIndex((p) => p.id === next.id);
  if (idx >= 0) icons[idx] = next;
  else icons.push(next);
  store.icons = icons;
  writeStore(store);
  schedulePersist();
  return next;
}

export function deleteCustomPointIcon(id: string) {
  const store = readStore();
  store.icons = (store.icons || []).filter((p) => p.id !== id);
  if (store.starredIds?.includes(id)) {
    store.starredIds = store.starredIds.filter((s) => s !== id);
  }
  writeStore(store);
  schedulePersist();
}

export function allPlatformPointIcons(): PlatformPointIcon[] {
  return [...PLATFORM_POINT_ICONS, ...listCustomPointIcons()];
}
