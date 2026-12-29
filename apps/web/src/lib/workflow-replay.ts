/** Replay recipe deltas (conditions → reclassify symbology) on clipped features. */

import {
  applyLayerCondition,
  type FeatureCollection,
  type LayerCondition,
} from "@/lib/layer-filter";
import type { LayerStyleSpec } from "@/lib/symbology-schema";
import type { WorkflowAnalytical } from "@/lib/workflow";
import type { GeoFeatureLike } from "@/lib/workflow-derived";

export type ReplayLayerInput = {
  projectLayerId: string;
  layerKey?: string | null;
  features: GeoFeatureLike[];
  style?: LayerStyleSpec | null;
};

export type ReplayLayerOutput = ReplayLayerInput & {
  filteredFeatures: GeoFeatureLike[];
  appliedStyle: LayerStyleSpec | null;
};

function styleForLayer(
  analytical: WorkflowAnalytical,
  layer: ReplayLayerInput,
  aliases?: Record<string, string>,
): LayerStyleSpec | null {
  const keys = new Set<string>();
  keys.add(layer.projectLayerId);
  if (layer.layerKey) keys.add(layer.layerKey);
  const aliasA = aliases?.[layer.projectLayerId];
  const aliasB = layer.layerKey ? aliases?.[layer.layerKey] : undefined;
  if (aliasA) keys.add(aliasA);
  if (aliasB) keys.add(aliasB);
  for (const key of keys) {
    const hit = analytical.symbologyByLayerKey[key];
    if (hit) return hit;
  }
  return layer.style || null;
}

/** Apply stored conditions then prefer recipe symbology for the clip. */
export function replayWorkflowRow(
  analytical: WorkflowAnalytical,
  layers: ReplayLayerInput[],
  opts?: { layerKeyAliases?: Record<string, string> },
): ReplayLayerOutput[] {
  const featureBags = new Map<string, GeoFeatureLike[]>();
  for (const layer of layers) {
    featureBags.set(layer.projectLayerId, layer.features);
    if (layer.layerKey) featureBags.set(layer.layerKey, layer.features);
    const a = opts?.layerKeyAliases?.[layer.projectLayerId];
    const b = layer.layerKey ? opts?.layerKeyAliases?.[layer.layerKey] : undefined;
    if (a) featureBags.set(a, layer.features);
    if (b) featureBags.set(b, layer.features);
  }

  for (const [blockId, condition] of Object.entries(
    analytical.conditionsByBlockId,
  )) {
    if (!condition) continue;
    const sourceId = analytical.conditionTargetsByBlockId[blockId] || blockId;
    const sourceFeatures =
      featureBags.get(sourceId) ??
      (opts?.layerKeyAliases?.[sourceId]
        ? featureBags.get(opts.layerKeyAliases[sourceId]!)
        : undefined);
    if (!sourceFeatures) continue;
    const fc: FeatureCollection = {
      type: "FeatureCollection",
      features: sourceFeatures.map((f) => ({
        type: "Feature" as const,
        geometry: (f.geometry as GeoJSON.Geometry | null) ?? null,
        properties: (f.properties || {}) as Record<string, unknown>,
      })),
    };
    const filtered = applyLayerCondition(fc, condition).features;
    featureBags.set(blockId, filtered);
    const alias = opts?.layerKeyAliases?.[blockId];
    if (alias) featureBags.set(alias, filtered);
  }

  return layers.map((layer) => {
    const condition: LayerCondition | undefined =
      analytical.conditionsByBlockId[layer.projectLayerId] ||
      (layer.layerKey
        ? analytical.conditionsByBlockId[layer.layerKey]
        : undefined);

    let filtered =
      featureBags.get(layer.projectLayerId) ||
      (layer.layerKey ? featureBags.get(layer.layerKey) : undefined) ||
      layer.features;

    if (condition && filtered === layer.features) {
      const fc: FeatureCollection = {
        type: "FeatureCollection",
        features: layer.features.map((f) => ({
          type: "Feature" as const,
          geometry: (f.geometry as GeoJSON.Geometry | null) ?? null,
          properties: (f.properties || {}) as Record<string, unknown>,
        })),
      };
      filtered = applyLayerCondition(fc, condition).features;
    }

    const recipeStyle = styleForLayer(analytical, layer, opts?.layerKeyAliases);

    return {
      ...layer,
      filteredFeatures: filtered,
      appliedStyle: recipeStyle,
    };
  }).concat(
    (() => {
      const baseIds = new Set(layers.map((l) => l.projectLayerId));
      const extras: ReplayLayerOutput[] = [];
      for (const blockId of Object.keys(analytical.conditionsByBlockId)) {
        if (baseIds.has(blockId)) continue;
        // Prefer derived layer ids over ephemeral filter block ids on the map stack.
        if (blockId.startsWith("lb-filter-")) continue;
        const filtered = featureBags.get(blockId);
        if (!filtered) continue;
        extras.push({
          projectLayerId: blockId,
          layerKey: blockId,
          features: filtered,
          filteredFeatures: filtered,
          appliedStyle: styleForLayer(
            analytical,
            { projectLayerId: blockId, layerKey: blockId, features: filtered },
            opts?.layerKeyAliases,
          ),
        });
      }
      return extras;
    })(),
  );
}
