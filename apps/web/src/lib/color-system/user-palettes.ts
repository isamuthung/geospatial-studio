/**
 * User-authored color palettes + starred ids.
 * Server SSOT: users.preferences.colorPalettes via PATCH /api/auth/me.
 * localStorage is a cache + one-time migrate for pre-cloud data.
 */

import type { ColorPalette, PaletteKind } from "@/lib/color-system/palettes";
import {
  DEFAULT_STARRED_IDS,
  MAX_STARRED_PALETTES,
  PLATFORM_PALETTES,
  platformPalettesOfKind,
  registerPaletteResolver,
} from "@/lib/color-system/palettes";
import { canonicalPaletteId } from "@/lib/color-system/legacy-palette-ids";

const STORAGE_KEY = "cu.color-palettes.v1";

export type CustomColorPalette = ColorPalette & {
  custom: true;
  updatedAt: string;
};

export type ColorPalettesStore = {
  palettes: CustomColorPalette[];
  preferredIds?: Partial<Record<PaletteKind, string>>;
  starredIds?: string[];
};

type PrefsUser = {
  preferences?: {
    colorPalettes?: ColorPalettesStore;
  };
};

let persistTimer: ReturnType<typeof setTimeout> | null = null;
let hydratePromise: Promise<void> | null = null;

function readStore(): ColorPalettesStore {
  if (typeof window === "undefined") return { palettes: [] };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { palettes: [] };
    const parsed = JSON.parse(raw) as ColorPalettesStore;
    return {
      palettes: Array.isArray(parsed.palettes) ? parsed.palettes : [],
      preferredIds: parsed.preferredIds || {},
      starredIds: Array.isArray(parsed.starredIds) ? parsed.starredIds : [],
    };
  } catch {
    return { palettes: [] };
  }
}

function writeStore(store: ColorPalettesStore) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    /* ignore quota */
  }
}

function schedulePersistToServer() {
  if (typeof window === "undefined") return;
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    void persistCustomPalettesToServer();
  }, 400);
}

export async function persistCustomPalettesToServer(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  const store = readStore();
  try {
    const res = await fetch("/api/auth/me", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        preferences: {
          colorPalettes: {
            palettes: store.palettes,
            preferredIds: store.preferredIds || {},
            starredIds: store.starredIds || [],
          },
        },
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Load server palettes into local cache. If server is empty and local has
 * data, push local once (browser → Neon migrate).
 */
export function hydrateCustomPalettesFromServer(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (hydratePromise) return hydratePromise;
  hydratePromise = (async () => {
    try {
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { user?: PrefsUser };
      const remote = data.user?.preferences?.colorPalettes;
      const local = readStore();
      const remotePalettes = Array.isArray(remote?.palettes) ? remote!.palettes : [];
      const remoteStars = Array.isArray(remote?.starredIds) ? remote!.starredIds : [];
      if (remotePalettes.length > 0 || remoteStars.length > 0) {
        writeStore({
          palettes:
            remotePalettes.length > 0
              ? (remotePalettes as CustomColorPalette[])
              : local.palettes,
          preferredIds: remote?.preferredIds || local.preferredIds || {},
          starredIds: remoteStars,
        });
        return;
      }
      if (local.palettes.length > 0 || (local.starredIds && local.starredIds.length > 0)) {
        await persistCustomPalettesToServer();
      }
    } catch {
      /* keep local cache */
    } finally {
      hydratePromise = null;
    }
  })();
  return hydratePromise;
}

export function listCustomPalettes(kind?: PaletteKind): CustomColorPalette[] {
  const all = readStore().palettes;
  if (!kind) return all;
  if (kind === "bivariate") return all.filter((p) => p.kind === "bivariate");
  return all.filter((p) => p.kind !== "bivariate");
}

export function allPalettes(kind?: PaletteKind): ColorPalette[] {
  const platform = kind ? platformPalettesOfKind(kind) : [...PLATFORM_PALETTES];
  return [...platform, ...listCustomPalettes(kind)];
}

export function findPalette(id: string | null | undefined): ColorPalette | undefined {
  const cid = canonicalPaletteId(id);
  if (!cid) return undefined;
  return (
    PLATFORM_PALETTES.find((p) => p.id === cid) ||
    listCustomPalettes().find((p) => p.id === cid || p.id === id)
  );
}

registerPaletteResolver((id) => {
  const cid = canonicalPaletteId(id);
  return listCustomPalettes().find((p) => p.id === cid || p.id === id);
});

export function saveCustomPalette(
  input: Omit<CustomColorPalette, "custom" | "updatedAt" | "featured"> & {
    featured?: boolean;
  },
): CustomColorPalette {
  const store = readStore();
  const next: CustomColorPalette = {
    ...input,
    featured: input.featured ?? false,
    custom: true,
    updatedAt: new Date().toISOString(),
  };
  const idx = store.palettes.findIndex((p) => p.id === next.id);
  if (idx >= 0) store.palettes[idx] = next;
  else store.palettes.push(next);
  writeStore(store);
  schedulePersistToServer();
  return next;
}

export function deleteCustomPalette(id: string) {
  const store = readStore();
  store.palettes = store.palettes.filter((p) => p.id !== id);
  if (store.starredIds?.includes(id)) {
    store.starredIds = store.starredIds.filter((s) => s !== id);
  }
  writeStore(store);
  schedulePersistToServer();
}

export function getPreferredPaletteId(kind: PaletteKind): string | undefined {
  return readStore().preferredIds?.[kind];
}

export function setPreferredPaletteId(kind: PaletteKind, id: string) {
  const store = readStore();
  store.preferredIds = { ...store.preferredIds, [kind]: id };
  writeStore(store);
  schedulePersistToServer();
}

export function newCustomPaletteId(kind: PaletteKind): string {
  return `custom-${kind}-${Date.now().toString(36)}`;
}

/** Empty stored list means "use the 10 platform defaults". */
export function effectiveStarredIds(): string[] {
  const stored = readStore().starredIds;
  if (stored && stored.length > 0) {
    return stored.slice(0, MAX_STARRED_PALETTES);
  }
  return [...DEFAULT_STARRED_IDS];
}

export function isPaletteStarred(id: string): boolean {
  const cid = canonicalPaletteId(id) || id;
  return effectiveStarredIds().some((s) => s === id || s === cid);
}

export function starredPalettes(kind?: PaletteKind): ColorPalette[] {
  const ids = effectiveStarredIds();
  const out: ColorPalette[] = [];
  for (const id of ids) {
    const p = findPalette(id);
    if (!p) continue;
    if (kind && kind !== "bivariate" && p.kind === "bivariate") continue;
    if (kind === "bivariate" && p.kind !== "bivariate") continue;
    out.push(p);
  }
  return out;
}

export function starPalette(id: string): { ok: true } | { ok: false; reason: string } {
  const current = [...effectiveStarredIds()];
  if (current.includes(id)) return { ok: true };
  if (current.length >= MAX_STARRED_PALETTES) {
    return {
      ok: false,
      reason: `You can star up to ${MAX_STARRED_PALETTES} palettes. Unstar one first.`,
    };
  }
  const store = readStore();
  store.starredIds = [...current, id];
  writeStore(store);
  schedulePersistToServer();
  return { ok: true };
}

export function unstarPalette(id: string) {
  const current = effectiveStarredIds().filter((s) => s !== id);
  const store = readStore();
  store.starredIds = current;
  writeStore(store);
  schedulePersistToServer();
}

export function toggleStarPalette(
  id: string,
): { ok: true; starred: boolean } | { ok: false; reason: string } {
  if (isPaletteStarred(id)) {
    unstarPalette(id);
    return { ok: true, starred: false };
  }
  const res = starPalette(id);
  if (!res.ok) return res;
  return { ok: true, starred: true };
}
