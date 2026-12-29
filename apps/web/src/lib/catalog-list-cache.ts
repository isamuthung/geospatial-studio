import { isTransientCatalogConnectionError } from "@/lib/api-connection-error";

/**
 * In-memory Home Catalog lists. Public and Private fetch independently
 * and keep the last good payload so tab switches never wait on another scope.
 */

export type CatalogListStatus = "idle" | "loading" | "ready" | "error";

export type CatalogListSnapshot<T> = {
  data: T[];
  error: string | null;
  status: CatalogListStatus;
};

const EMPTY: CatalogListSnapshot<unknown> = {
  data: [],
  error: null,
  status: "idle",
};

const STALE_MS = 45_000;
const FETCH_MS = 20_000;

type Slot<T> = {
  snapshot: CatalogListSnapshot<T>;
  fetchedAt: number;
  inflight: Promise<T[]> | null;
};

const slots = new Map<string, Slot<unknown>>();
const listeners = new Map<string, Set<() => void>>();

function emptySnapshot<T>(): CatalogListSnapshot<T> {
  return EMPTY as CatalogListSnapshot<T>;
}

function getSlot<T>(key: string): Slot<T> | undefined {
  return slots.get(key) as Slot<T> | undefined;
}

function emit(key: string) {
  const set = listeners.get(key);
  if (!set) return;
  for (const fn of set) fn();
}

function write<T>(key: string, snapshot: CatalogListSnapshot<T>, fetchedAt?: number) {
  const prev = getSlot<T>(key);
  slots.set(key, {
    snapshot,
    fetchedAt: fetchedAt ?? prev?.fetchedAt ?? 0,
    inflight: prev?.inflight ?? null,
  });
  emit(key);
}

export function peekCatalogList<T>(key: string): CatalogListSnapshot<T> {
  return getSlot<T>(key)?.snapshot ?? emptySnapshot<T>();
}

export function subscribeCatalogList(key: string, onChange: () => void): () => void {
  let set = listeners.get(key);
  if (!set) {
    set = new Set();
    listeners.set(key, set);
  }
  set.add(onChange);
  return () => {
    set?.delete(onChange);
    if (set && set.size === 0) listeners.delete(key);
  };
}

export function invalidateCatalogList(key: string) {
  const prev = getSlot(key);
  if (prev) prev.fetchedAt = 0;
}

export function patchCatalogListItem<T extends { id: string }>(
  key: string,
  id: string,
  patch: Partial<T>,
) {
  const prev = getSlot<T>(key)?.snapshot;
  if (!prev) return;
  write<T>(
    key,
    {
      ...prev,
      data: prev.data.map((row) =>
        row.id === id ? { ...row, ...patch } : row,
      ),
    },
    getSlot<T>(key)?.fetchedAt,
  );
}

export function replaceCatalogList<T extends { id: string }>(
  key: string,
  data: T[],
) {
  write<T>(
    key,
    {
      data: withoutCancelledCatalogSources(data),
      error: null,
      status: "ready",
    },
    Date.now(),
  );
}

export async function loadCatalogList<T extends { id: string }>(
  key: string,
  url: string,
  opts?: { force?: boolean },
): Promise<T[]> {
  const existing = getSlot<T>(key);
  const now = Date.now();
  const fresh =
    !opts?.force &&
    existing?.snapshot.status === "ready" &&
    existing.fetchedAt > 0 &&
    now - existing.fetchedAt < STALE_MS;
  if (fresh && existing) return existing.snapshot.data;

  if (existing?.inflight) return existing.inflight as Promise<T[]>;

  if (existing) {
    write<T>(key, {
      data: existing.snapshot.data,
      error: existing.snapshot.error,
      status: existing.snapshot.data.length ? "ready" : "loading",
    });
  } else {
    write<T>(key, { data: [], error: null, status: "loading" });
  }

  const request = (async () => {
    let res: Response;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_MS);
    try {
      res = await fetch(url, { cache: "no-store", signal: controller.signal });
    } catch {
      const keep = getSlot<T>(key)?.snapshot.data || [];
      write<T>(key, {
        data: keep,
        error: keep.length ? null : "Could Not Load Catalog",
        status: keep.length ? "ready" : "error",
      });
      throw new Error(
        keep.length ? "Catalog list timed out" : "Could Not Load Catalog",
      );
    } finally {
      clearTimeout(timer);
    }
    const payload = await res.json().catch(() => []);
    if (!res.ok) {
      const message =
        typeof (payload as { detail?: unknown })?.detail === "string"
          ? String((payload as { detail: string }).detail)
          : "Could Not Load Catalog";
      const keep = getSlot<T>(key)?.snapshot.data || [];
      const transient =
        keep.length > 0 && isTransientCatalogConnectionError(message);
      write<T>(key, {
        data: keep,
        error: transient ? null : message,
        status: keep.length ? "ready" : "error",
      });
      throw new Error(message);
    }
    const raw = Array.isArray(payload) ? (payload as T[]) : [];
    forgetCancelledIfAbsent(raw.map((row) => String(row.id || "")));
    const data = withoutCancelledCatalogSources(raw);
    const slot = getSlot<T>(key);
    if (slot) slot.inflight = null;
    write<T>(key, { data, error: null, status: "ready" }, Date.now());
    return data;
  })();

  const slot = getSlot<T>(key);
  if (slot) slot.inflight = request;
  try {
    return await request;
  } finally {
    const done = getSlot<T>(key);
    if (done && done.inflight === request) done.inflight = null;
  }
}

/** IDs removed locally (Cancel Job) until the server list catches up. */
const cancelledSourceIds = new Set<string>();

export function markCatalogSourceCancelled(id: string) {
  const trimmed = id.trim();
  if (trimmed) cancelledSourceIds.add(trimmed);
}

export function forgetCancelledIfAbsent(serverIds: Iterable<string>) {
  if (!cancelledSourceIds.size) return;
  const present = new Set(serverIds);
  for (const id of [...cancelledSourceIds]) {
    if (!present.has(id)) cancelledSourceIds.delete(id);
  }
}

export function withoutCancelledCatalogSources<T extends { id: string }>(
  rows: T[],
): T[] {
  if (!cancelledSourceIds.size) return rows;
  return rows.filter((row) => !cancelledSourceIds.has(row.id));
}

export const CATALOG_LIST_KEYS = {
  public: "catalog:public",
  private: "catalog:private",
  collabGroups: "catalog:collab-groups",
  collabCatalog: (groupId: string) => `catalog:collab:${groupId}`,
} as const;
