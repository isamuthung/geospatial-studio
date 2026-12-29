import type { FeatureCollection } from "@/lib/layer-filter";

/** Fetch catalog-backed export LOD (finer than workspace display simplify). */
export async function fetchExportLodGeojson(
  projectId: string,
  layerId: string,
): Promise<FeatureCollection | null> {
  const res = await fetch(
    `/api/projects/${projectId}/layers/${layerId}/geojson?lod=export`,
  );
  if (!res.ok) return null;
  const data = (await res.json().catch(() => null)) as FeatureCollection | null;
  if (!data || !Array.isArray(data.features) || !data.features.length) {
    return null;
  }
  return { type: "FeatureCollection", features: data.features };
}

export async function fetchExportLodByLayer(
  projectId: string,
  layerIds: Array<string | null | undefined>,
): Promise<Record<string, FeatureCollection>> {
  const unique = [...new Set(layerIds.filter((id): id is string => Boolean(id)))];
  const out: Record<string, FeatureCollection> = {};
  await Promise.all(
    unique.map(async (layerId) => {
      const gj = await fetchExportLodGeojson(projectId, layerId);
      if (gj) out[layerId] = gj;
    }),
  );
  return out;
}
