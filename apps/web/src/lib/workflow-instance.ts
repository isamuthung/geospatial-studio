/**
 * Per-row Workflow instance — fully materialized deliverable before export.
 */

import type { FeatureCollection } from "geojson";

import type { MapOverlay } from "@/components/workspace/WorkspaceMapView";
import type { DesignDocument } from "@/lib/design-document";
import { rowsFromGeoJson } from "@/lib/chart-data";
import { applyTableSelectionCriteria } from "@/lib/table-selection";
import type { LayerStyleSpec } from "@/lib/symbology-schema";
import type {
  PlaceholderBlock,
  LayerBlock,
  MapBlock,
} from "@/lib/workspace-board";
import type { GeoFeatureLike } from "@/lib/workflow-derived";
import { stackFromMap } from "@/lib/workspace-actions";
import type { WorkflowRecipeSnapshot } from "@/lib/workflow-recipe";
import {
  applyRecipeMapCamerasOnLayout,
  buildWorkflowRunOverlays,
  fitMapEmbedCamerasOnLayout,
} from "@/lib/workflow-run";
import { materializeWorkflowLayout } from "@/lib/workflow-resolve";

export type WorkflowRowInstanceStatus = "ready" | "failed";

export type WorkflowRowInstance = {
  rowId: string;
  studyAreaKey: string;
  countyName: string;
  status: WorkflowRowInstanceStatus;
  error?: string;
  studyAreaGeoJSON: Record<string, unknown> | null;
  /** Clipped + replayed features keyed by project layer id. */
  geoByLayerId: Record<string, FeatureCollection>;
  layoutDoc: DesignDocument;
  overlays: MapOverlay[];
  /** Map tab blocks (structure mirrored from recipe; geo swapped per row). */
  mapTabSnapshot: {
    mapBlocks: MapBlock[];
    layerBlocks: LayerBlock[];
    otherBlocks: PlaceholderBlock[];
  };
  /** Precomputed chart/table rows keyed by board block id. */
  assetRowsByBlockId: Record<string, Record<string, unknown>[]>;
  /** Traceability — how this row was materialized. */
  materializeMeta?: {
    clipMode: string;
    featureCounts: Record<string, number>;
    preparedAt?: string;
    /** Empty clip / filter warnings for this county (map layers omitted). */
    layerWarnings?: string[];
  };
  /** User edits during review (optional patches). */
  userPatches?: {
    layoutDoc?: DesignDocument;
  };
};

export function effectiveLayoutDoc(instance: WorkflowRowInstance): DesignDocument {
  return instance.userPatches?.layoutDoc || instance.layoutDoc;
}

export function buildAssetRowsFromGeo(
  recipe: WorkflowRecipeSnapshot,
  geoByLayerId: Record<string, FeatureCollection>,
): Record<string, Record<string, unknown>[]> {
  const out: Record<string, Record<string, unknown>[]> = {};
  const filterBlocks = recipe.mapTab.layerBlocks.filter((b) => b.kind === "filter");
  for (const binding of recipe.assetBindings) {
    let layerId = binding.dataSource?.projectLayerId;
    if (!layerId) continue;
    const derived = filterBlocks.find(
      (b) =>
        b.sourceLayerId === layerId &&
        b.derivedLayerId &&
        geoByLayerId[b.derivedLayerId],
    );
    if (derived?.derivedLayerId) layerId = derived.derivedLayerId;
    const fc = geoByLayerId[layerId];
    if (!fc) continue;
    let rows = rowsFromGeoJson(fc);
    if (binding.kind === "table") {
      rows = applyTableSelectionCriteria(
        rows,
        binding.dataSource?.selectionCriteria,
        binding.dataSource?.visibleFields,
      );
    }
    out[binding.sourceBlockId] = rows;
  }
  return out;
}

export function buildRowInstance(opts: {
  rowId: string;
  studyAreaKey: string;
  countyName: string;
  studyAreaGeoJSON: Record<string, unknown> | null;
  recipe: WorkflowRecipeSnapshot;
  replayedLayers: {
    projectLayerId: string;
    layerKey?: string | null;
    features: GeoFeatureLike[];
    style: LayerStyleSpec | null;
  }[];
  variableValues: Record<string, string>;
  dynamicCtx: Record<string, unknown> & { countyName?: string | null };
  materializeMeta?: WorkflowRowInstance["materializeMeta"];
  overlaysOverride?: MapOverlay[];
}): WorkflowRowInstance {
  const geoByLayerId: Record<string, FeatureCollection> = {};
  for (const layer of opts.replayedLayers) {
    const features = layer.features
      .map((f, i) => {
        const geometry =
          typeof f.geometry === "string"
            ? (() => {
                try {
                  return JSON.parse(f.geometry) as GeoJSON.Geometry;
                } catch {
                  return null;
                }
              })()
            : (f.geometry as GeoJSON.Geometry | null);
        if (!geometry) return null;
        return {
          type: "Feature" as const,
          geometry,
          properties: (f.properties || {}) as Record<string, unknown>,
          id: i,
        };
      })
      .filter((f): f is NonNullable<typeof f> => f != null);
    const fc: FeatureCollection = { type: "FeatureCollection", features };
    geoByLayerId[layer.projectLayerId] = fc;
    if (layer.layerKey && layer.layerKey !== layer.projectLayerId) {
      geoByLayerId[layer.layerKey] = fc;
    }
  }
  // Mirror stack keys from the recipe map tab (derived/filter ids).
  for (const mapBlock of opts.recipe.mapTab.mapBlocks || []) {
    for (const entry of stackFromMap(mapBlock)) {
      const stackKey = entry.projectLayerId;
      if (!stackKey || geoByLayerId[stackKey]) continue;
      const hit = opts.replayedLayers.find(
        (l) => l.projectLayerId === stackKey || l.layerKey === stackKey,
      );
      if (hit && geoByLayerId[hit.projectLayerId]) {
        geoByLayerId[stackKey] = geoByLayerId[hit.projectLayerId]!;
      }
    }
  }

  const templateKey = opts.recipe.templateStudyAreaKey;
  const isTemplateRow = Boolean(
    templateKey && opts.studyAreaKey === templateKey,
  );

  let layoutDoc = materializeWorkflowLayout(
    structuredClone(opts.recipe.designTemplate),
    opts.variableValues,
    opts.dynamicCtx as import("@/lib/design-variables").DynamicTextContext,
  );
  if (isTemplateRow) {
    layoutDoc = applyRecipeMapCamerasOnLayout(
      layoutDoc,
      opts.recipe.mapEmbedCamerasByBlockId,
    );
  } else {
    layoutDoc = fitMapEmbedCamerasOnLayout(layoutDoc, opts.studyAreaGeoJSON);
  }

  const overlays =
    opts.overlaysOverride ||
    buildWorkflowRunOverlays(opts.replayedLayers);
  const assetRowsByBlockId = buildAssetRowsFromGeo(opts.recipe, geoByLayerId);

  return {
    rowId: opts.rowId,
    studyAreaKey: opts.studyAreaKey,
    countyName: opts.countyName,
    status: "ready",
    studyAreaGeoJSON: opts.studyAreaGeoJSON,
    geoByLayerId,
    layoutDoc,
    overlays,
    mapTabSnapshot: structuredClone(opts.recipe.mapTab),
    assetRowsByBlockId,
    materializeMeta: opts.materializeMeta
      ? {
          ...opts.materializeMeta,
          preparedAt: opts.materializeMeta.preparedAt || new Date().toISOString(),
        }
      : undefined,
  };
}
