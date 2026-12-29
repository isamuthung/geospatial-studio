export type DesignRevisionRow = {
  id: string;
  tabId: string;
  format: string;
  createdAt: string;
  displayName?: string | null;
  canRestore?: boolean;
};

type CacheEntry = {
  rows: DesignRevisionRow[];
  ready: boolean;
  inflight: Promise<DesignRevisionRow[] | undefined> | null;
};

const cache = new Map<string, CacheEntry>();

function cacheKey(projectId: string, tabId: string): string {
  return `${projectId}:${tabId}`;
}

export function peekDesignRevisions(
  projectId: string,
  tabId: string,
): DesignRevisionRow[] | undefined {
  const entry = cache.get(cacheKey(projectId, tabId));
  if (!entry?.ready) return undefined;
  return entry.rows;
}

export function prefetchDesignRevisions(
  projectId: string,
  tabId: string,
): Promise<DesignRevisionRow[] | undefined> {
  const key = cacheKey(projectId, tabId);
  const existing = cache.get(key);
  if (existing?.inflight) return existing.inflight;

  const request = fetch(
    `/api/projects/${projectId}/tabs/${encodeURIComponent(tabId)}/revisions`,
    { credentials: "same-origin" },
  )
    .then(async (res) => {
      if (!res.ok) throw new Error(`revisions ${res.status}`);
      return res.json();
    })
    .then((data) => {
      const rows = Array.isArray(data) ? (data as DesignRevisionRow[]) : [];
      cache.set(key, { rows, ready: true, inflight: null });
      return rows;
    })
    .catch(() => {
      const prior = cache.get(key);
      const ready = prior?.ready ?? false;
      cache.set(key, {
        rows: prior?.rows ?? [],
        ready,
        inflight: null,
      });
      return ready ? prior?.rows : undefined;
    });

  cache.set(key, {
    rows: existing?.rows ?? [],
    ready: existing?.ready ?? false,
    inflight: request,
  });
  return request;
}
