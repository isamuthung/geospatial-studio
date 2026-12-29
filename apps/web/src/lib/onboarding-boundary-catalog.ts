import type { CatalogSource } from "@/lib/catalog-types";

export type BoundaryRegionOption = {
  name: string;
  countyNum?: string | null;
  fips?: string | null;
  featureId?: string | null;
};

export type OnboardingBoundaryCatalog = {
  sources: CatalogSource[];
  privateSourceIds: string[];
  error: string | null;
};

let cached: OnboardingBoundaryCatalog | null = null;
let inflight: Promise<OnboardingBoundaryCatalog> | null = null;

const regionCache = new Map<string, BoundaryRegionOption[]>();
const regionInflight = new Map<string, Promise<BoundaryRegionOption[] | null>>();

export function isReadyBoundarySource(source: CatalogSource): boolean {
  return (
    Boolean(source.studyBoundary) &&
    source.ingestStatus === "ingested" &&
    (source.featureCount || 0) > 0
  );
}

function mergeReadySources(
  pubList: CatalogSource[],
  privList: CatalogSource[],
): CatalogSource[] {
  const byId = new Map<string, CatalogSource>();
  for (const source of [...pubList, ...privList]) {
    if (!isReadyBoundarySource(source)) continue;
    byId.set(source.id, source);
  }
  return [...byId.values()].sort((a, b) =>
    a.displayTitle.localeCompare(b.displayTitle),
  );
}

async function fetchOnboardingBoundaryCatalog(): Promise<OnboardingBoundaryCatalog> {
  const [pubRes, privRes] = await Promise.all([
    fetch("/api/catalog/sources?studyBoundary=true", { cache: "no-store" }),
    fetch("/api/catalog/private", { cache: "no-store" }),
  ]);
  const pubData = await pubRes.json().catch(() => []);
  const privData = await privRes.json().catch(() => []);
  if (!pubRes.ok && !privRes.ok) {
    return {
      sources: [],
      privateSourceIds: [],
      error:
        typeof pubData.detail === "string"
          ? pubData.detail
          : "Could not load boundary datasets from the catalog.",
    };
  }
  const pubList = Array.isArray(pubData) ? (pubData as CatalogSource[]) : [];
  const privList = Array.isArray(privData) ? (privData as CatalogSource[]) : [];
  const sources = mergeReadySources(pubList, privList);
  return {
    sources,
    privateSourceIds: privList.map((source) => source.id),
    error:
      sources.length === 0
        ? "No study-boundary sources are ready yet. In Catalog, mark a polygon source as Study Boundary and ingest it (Public or Private)."
        : null,
  };
}

/** Drop the warmed lists so a source added in this session shows up immediately. */
export function invalidateOnboardingBoundaryCatalog(): void {
  cached = null;
  inflight = null;
  regionCache.clear();
  regionInflight.clear();
}

/**
 * Warm the catalog before Study Boundary.
 * `refresh` always hits the network so a source published after the last
 * visit replaces the in-memory list.
 */
export function prefetchOnboardingBoundaryCatalog(options?: {
  refresh?: boolean;
}): Promise<OnboardingBoundaryCatalog> {
  if (!options?.refresh && cached && !cached.error) return Promise.resolve(cached);
  if (!options?.refresh && inflight) return inflight;
  inflight = fetchOnboardingBoundaryCatalog()
    .then((result) => {
      cached = result;
      if (!result.error) prefetchBoundaryRegionsForSources(result.sources);
      return result;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

export function cachedBoundaryRegions(
  sourceId: string,
): BoundaryRegionOption[] | null {
  return regionCache.get(sourceId) ?? null;
}

/** Names only. Geometry stays on the server until project create. */
export function prefetchBoundaryRegions(
  sourceId: string,
): Promise<BoundaryRegionOption[] | null> {
  const hit = regionCache.get(sourceId);
  if (hit) return Promise.resolve(hit);
  const pending = regionInflight.get(sourceId);
  if (pending) return pending;
  const task = fetch(`/api/catalog/sources/${sourceId}/boundary-regions`)
    .then(async (res) => {
      const data = await res.json().catch(() => null);
      if (!res.ok || !Array.isArray(data)) return null;
      const regions = data.filter(
        (row): row is BoundaryRegionOption =>
          Boolean(row) &&
          typeof row === "object" &&
          typeof (row as BoundaryRegionOption).name === "string" &&
          (row as BoundaryRegionOption).name.trim().length > 0,
      );
      regionCache.set(sourceId, regions);
      return regions;
    })
    .catch(() => null)
    .finally(() => {
      regionInflight.delete(sourceId);
    });
  regionInflight.set(sourceId, task);
  return task;
}

export function prefetchBoundaryRegionsForSources(sources: CatalogSource[]): void {
  for (const source of sources) void prefetchBoundaryRegions(source.id);
}

export function cachedOnboardingBoundaryCatalog(): OnboardingBoundaryCatalog | null {
  return cached && !cached.error ? cached : null;
}
