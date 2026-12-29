/**
 * Detect map-stack layers that vanish for a Workflow county (clip empty
 * vs derive-filter empty) so prepare logs / toasts can explain Marin-style gaps.
 */

import type { MapOverlay } from "@/components/workspace/WorkspaceMapView";
import type { WorkflowRecipeSnapshot } from "@/lib/workflow-recipe";
import type { MaterializeRowResponse } from "@/lib/workflow-run";
import { stackFromMap } from "@/lib/workspace-actions";

export type WorkflowEmptyLayerReason =
  /** No features intersect the study area after clip. */
  | "clip_empty"
  /** Clip had features, but the derived/filter condition removed all of them. */
  | "filter_empty"
  /** On the map stack but no replay bag resolved (missing materialize). */
  | "unresolved";

export type WorkflowEmptyLayerFinding = {
  projectLayerId: string;
  title: string;
  reason: WorkflowEmptyLayerReason;
  clipCount: number;
  filteredCount: number;
  sourceLayerId?: string | null;
  markersExpected: boolean;
};

export type WorkflowLayerAuditResult = {
  findings: WorkflowEmptyLayerFinding[];
  /** Human lines for prepare log (each starts with WARNING:). */
  warnings: string[];
};

function titleFor(
  stackKey: string,
  entryTitle: string | undefined,
  mat: MaterializeRowResponse,
): string {
  if (entryTitle?.trim()) return entryTitle.trim();
  const hit = mat.layers.find((l) => l.project_layer_id === stackKey);
  if (hit?.display_title?.trim()) return hit.display_title.trim();
  return stackKey.slice(0, 8) + "…";
}

function clipCountFor(
  layerId: string,
  mat: MaterializeRowResponse,
): number {
  const fromCounts = mat.feature_counts?.[layerId];
  if (typeof fromCounts === "number") return fromCounts;
  const layer = mat.layers.find((l) => l.project_layer_id === layerId);
  return layer?.feature_count ?? 0;
}

/**
 * Compare recipe map stacks to materialize + replay bags + built overlays.
 * Empty overlays are intentional; this makes the cause visible.
 */
export function auditWorkflowEmptyStackLayers(opts: {
  countyLabel: string;
  recipe: WorkflowRecipeSnapshot;
  materialize: MaterializeRowResponse;
  replayed: {
    projectLayerId: string;
    layerKey?: string | null;
    filteredFeatures: unknown[];
  }[];
  overlays: MapOverlay[];
  layerKeyAliases?: Record<string, string>;
}): WorkflowLayerAuditResult {
  const findings: WorkflowEmptyLayerFinding[] = [];
  const overlayIds = new Set(
    opts.overlays
      .filter((o) => o.kind !== "markers" && o.projectLayerId)
      .map((o) => o.projectLayerId!),
  );
  const markerOverlayIds = new Set(
    opts.overlays
      .filter((o) => o.kind === "markers" && o.projectLayerId)
      .map((o) => o.projectLayerId!),
  );

  const replayById = new Map<string, (typeof opts.replayed)[number]>();
  for (const r of opts.replayed) {
    replayById.set(r.projectLayerId, r);
    if (r.layerKey) replayById.set(r.layerKey, r);
    const alias = opts.layerKeyAliases?.[r.projectLayerId];
    if (alias) replayById.set(alias, r);
  }

  const filterBlocks = (opts.recipe.mapTab.layerBlocks || []).filter(
    (b) => b.kind === "filter",
  );

  for (const mapBlock of opts.recipe.mapTab.mapBlocks || []) {
    for (const entry of stackFromMap(mapBlock)) {
      const stackKey = entry.projectLayerId;
      if (!stackKey || entry.visible === false) continue;
      if (overlayIds.has(stackKey)) continue;

      const filterBlock = filterBlocks.find(
        (b) =>
          b.derivedLayerId === stackKey ||
          b.id === stackKey ||
          b.projectLayerId === stackKey,
      );
      const sourceId =
        filterBlock?.sourceLayerId ||
        filterBlock?.projectLayerId ||
        null;
      const hit =
        replayById.get(stackKey) ||
        (sourceId ? replayById.get(sourceId) : undefined);
      const filteredCount = hit?.filteredFeatures?.length ?? 0;

      let clipCount = clipCountFor(stackKey, opts.materialize);
      if (filterBlock && sourceId) {
        clipCount = clipCountFor(sourceId, opts.materialize);
      }

      let reason: WorkflowEmptyLayerReason;
      if (!hit && clipCount === 0) {
        reason = "clip_empty";
      } else if (!hit) {
        reason = "unresolved";
      } else if (filterBlock && clipCount > 0 && filteredCount === 0) {
        reason = "filter_empty";
      } else if (filteredCount === 0 || clipCount === 0) {
        reason = "clip_empty";
      } else {
        // Has features in replay but no overlay — treat as unresolved.
        reason = "unresolved";
      }

      const markersExpected = Boolean(
        mapBlock.layerMarkers?.[stackKey]?.rules?.some((r) => r.enabled),
      );

      findings.push({
        projectLayerId: stackKey,
        title: titleFor(stackKey, entry.title, opts.materialize),
        reason,
        clipCount,
        filteredCount,
        sourceLayerId: sourceId,
        markersExpected,
      });

      // Markers expected but none produced for this empty layer.
      if (markersExpected && !markerOverlayIds.has(stackKey)) {
        // Already covered by the empty layer finding; note in console only.
      }
    }
  }

  const warnings: string[] = [];
  if (!findings.length) {
    return { findings, warnings };
  }

  const byReason = (r: WorkflowEmptyLayerReason) =>
    findings.filter((f) => f.reason === r);

  const clipEmpty = byReason("clip_empty");
  const filterEmpty = byReason("filter_empty");
  const unresolved = byReason("unresolved");

  if (clipEmpty.length) {
    warnings.push(
      `WARNING: ${opts.countyLabel} — ${clipEmpty.length} layer(s) have no features in this study area (clip empty): ${clipEmpty
        .map((f) => f.title)
        .join(", ")}. Map/legend/markers for those layers will be omitted.`,
    );
  }
  if (filterEmpty.length) {
    warnings.push(
      `WARNING: ${opts.countyLabel} — ${filterEmpty.length} derived layer(s) filtered to 0 features (source clip had data): ${filterEmpty
        .map(
          (f) =>
            `${f.title} (source had ${f.clipCount}, filter kept ${f.filteredCount})`,
        )
        .join("; ")}. Check derive conditions (e.g. capacity > 10 MW).`,
    );
  }
  if (unresolved.length) {
    warnings.push(
      `WARNING: ${opts.countyLabel} — ${unresolved.length} stack layer(s) unresolved after materialize/replay: ${unresolved
        .map((f) => f.title)
        .join(", ")}.`,
    );
  }

  for (const f of findings) {
    console.warn("[workflow:layer-empty]", {
      county: opts.countyLabel,
      layerId: f.projectLayerId,
      title: f.title,
      reason: f.reason,
      clipCount: f.clipCount,
      filteredCount: f.filteredCount,
      sourceLayerId: f.sourceLayerId,
      markersExpected: f.markersExpected,
    });
  }

  return { findings, warnings };
}
