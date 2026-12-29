/** Client-side materialize cache for derived filter layers. */

import {
  applyLayerCondition,
  conditionKey,
  type FeatureCollection,
  type LayerCondition,
} from "@/lib/layer-filter";

const cache = new Map<string, FeatureCollection>();

export function materializeDerivedLayer(
  derivedId: string,
  base: FeatureCollection | null | undefined,
  condition: LayerCondition | null | undefined,
): FeatureCollection {
  const key = `${derivedId}:${conditionKey(condition)}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const next = applyLayerCondition(base, condition);
  cache.set(key, next);
  return next;
}

export function invalidateDerivedMaterialize(derivedId?: string) {
  if (!derivedId) {
    cache.clear();
    return;
  }
  for (const k of [...cache.keys()]) {
    if (k.startsWith(`${derivedId}:`)) cache.delete(k);
  }
}
