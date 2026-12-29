/**
 * Client Workflow run orchestrator — materialize → replay → resolve → capture → package.
 *
 * DIAGNOSIS (2026-03 — execution contract audit vs reference SpatialBoard):
 * - FAILED applyRow bridge: layout-only staging without React commit gate; capture ran
 *   before county overlays/study outline reached DesignMapEmbedPreview.
 * - FAILED capture target: used [data-design-page] outer host, not [data-design-export-canvas].
 * - FAILED capture dimensions: PDF derived from raster aspect (often square map), not
 *   designState.pageWidth/pageHeight for Frame/Presentation.
 * - FAILED materialize scope: layer_ids not passed (all layers); no project↔catalog aliases
 *   for replay symbology lookup.
 * - PARTIAL replay: conditions applied per-layer but filter source→derived targets weak;
 *   symbology alias lookup added.
 * - OK materialize-row BFF + study_area_geojson response; county from scope.studyAreas.label.
 * - OK resolve/materializeWorkflowLayout token substitution path.
 *
 * Fixes applied in this module + WorkspaceShell capture override commit + export canvas.
 */

import type { DesignBlock, DesignDocument } from "@/lib/design-document";
import { cameraFromStudyArea } from "@/lib/design-map-camera";
import { waitForExportReady } from "@/lib/design-export-ready";
import type { MapOverlay } from "@/components/workspace/WorkspaceMapView";
import type { DynamicTextContext } from "@/lib/design-variables";
import type { LayerStyleSpec } from "@/lib/symbology-schema";
import { applyOpacityToStyle } from "@/lib/symbology-schema";
import type {
  WorkflowDefinition,
  WorkflowRun,
  WorkflowRowResult,
  WorkflowSheetRow,
} from "@/lib/workflow";
import { touchWorkflow } from "@/lib/workflow";
import {
  captureNodeToBlob,
  packageWorkflowExports,
  resolveWorkflowFileName,
  tokensForRow,
  type WorkflowExportArtifact,
} from "@/lib/workflow-export";
import { replayWorkflowRow } from "@/lib/workflow-replay";
import {
  materializeWorkflowLayout,
  resolveWorkflowVariableValues,
} from "@/lib/workflow-resolve";
import { validateWorkflow } from "@/lib/workflow-validate";
import {
  appendWorkflowRun,
  upsertWorkflowLibraryEntry,
} from "@/lib/workflow-library";
import type { WorkflowRecipeSnapshot } from "@/lib/workflow-recipe";
import type { WorkflowAnalytical } from "@/lib/workflow";
import { stackFromMap } from "@/lib/workspace-actions";
import type { MapBlock } from "@/lib/workspace-board";
import type { GeoFeatureLike } from "@/lib/workflow-derived";
import {
  materializeBodyForStudyArea,
  type WorkflowMaterializeBody,
} from "@/lib/workflow-materialize";
import { markerPointsForRule } from "@/lib/layer-markers";
import type { FeatureCollection } from "@/lib/layer-filter";

export type MaterializeRowResponse = {
  study_area: string;
  county_name: string;
  clip_mode?: string;
  study_area_geojson: Record<string, unknown>;
  layers: {
    project_layer_id: string;
    layer_key?: string | null;
    display_title?: string;
    feature_count: number;
    geojson: {
      type: "FeatureCollection";
      features: GeoFeatureLike[];
    };
  }[];
  feature_counts: Record<string, number>;
  /** Layers left out or cut short, in words for the run log. */
  warnings?: string[];
};

export type WorkflowRunStatePayload = {
  requestId?: number;
  rowId?: string;
  layoutDoc: DesignDocument;
  overlays: MapOverlay[];
  studyArea: Record<string, unknown> | null;
};

export type WorkflowRunHooks = {
  projectId: string;
  projectName: string;
  dynamicCtx: DynamicTextContext;
  mapTitle: string;
  /** Project layer UUIDs to clip (exclude UPL-* catalog layers). */
  projectLayerIds?: string[];
  /** project layer id ↔ catalog layer id (LAY-*) aliases for replay symbology. */
  layerKeyAliases?: Record<string, string>;
  /** Live Design document used as template (cloned per row). */
  getTemplateDoc: () => DesignDocument;
  /** Switch to the template Design tab before capture. */
  ensureDesignTab?: () => Promise<void>;
  /**
   * Push row overrides into the Design export surface and return the export canvas.
   * Must resolve only after React commit + map idle readiness is possible.
   */
  applyRow: (payload: {
    countyName: string;
    studyAreaKey: string;
    studyAreaGeoJSON: Record<string, unknown> | null;
    layers: {
      projectLayerId: string;
      features: GeoFeatureLike[];
      style: LayerStyleSpec | null;
    }[];
    layoutDoc: DesignDocument;
  }) => Promise<HTMLElement>;
  /** Restore project primary state after the run (or after each row). */
  restorePrimary?: () => Promise<void>;
  onProgress: (message: string, run: WorkflowRun) => void;
  onDefinitionUpdate: (def: WorkflowDefinition) => void;
  registerArtifact?: (opts: {
    name: string;
    workflowId: string;
    rowId: string;
  }) => Promise<string | void>;
};

function runId(): string {
  return `run-${Math.random().toString(16).slice(2, 10)}`;
}

async function materializeRowApi(
  projectId: string,
  body: WorkflowMaterializeBody,
): Promise<MaterializeRowResponse> {
  const res = await fetch(
    `/api/projects/${projectId}/workflow/materialize-row`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  if (!res.ok) {
    const detail = await res.json().catch(() => ({}));
    const msg =
      (detail as { detail?: { message?: string } | string })?.detail &&
      typeof (detail as { detail: unknown }).detail === "object"
        ? String(
            ((detail as { detail: { message?: string } }).detail.message ||
              "Materialize failed") as string,
          )
        : typeof (detail as { detail?: string }).detail === "string"
          ? (detail as { detail: string }).detail
          : `Materialize failed (${res.status})`;
    throw new Error(msg);
  }
  return res.json();
}

async function withRetries<T>(
  fn: () => Promise<T>,
  retries = 3,
): Promise<T> {
  let last: unknown;
  for (let i = 0; i < retries; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      await new Promise((r) => setTimeout(r, 250 * (i + 1)));
    }
  }
  throw last instanceof Error ? last : new Error(String(last));
}

/** Build map overlays from replayed workflow layers (county clip + symbology). */
export function buildWorkflowRunOverlays(
  layers: {
    projectLayerId: string;
    features: GeoFeatureLike[];
    style: LayerStyleSpec | null;
  }[],
): MapOverlay[] {
  return layers.map((layer) => overlayFromLayer(layer.projectLayerId, layer.features, layer.style));
}

function normalizeGeometry(geom: unknown): GeoJSON.Geometry | null {
  if (!geom) return null;
  if (typeof geom === "string") {
    try {
      return JSON.parse(geom) as GeoJSON.Geometry;
    } catch {
      return null;
    }
  }
  if (typeof geom === "object" && geom !== null && "type" in geom) {
    return geom as GeoJSON.Geometry;
  }
  return null;
}

function overlayFromLayer(
  projectLayerId: string,
  features: GeoFeatureLike[],
  style: LayerStyleSpec | null,
  mapBlockId?: string,
  title?: string,
): MapOverlay {
  return {
    id: mapBlockId
      ? `wf-ov-${mapBlockId}-${projectLayerId}`
      : `wf-ov-${projectLayerId}`,
    projectLayerId,
    mapBlockId,
    title,
    data: {
      type: "FeatureCollection" as const,
      features: features
        .map((f, i) => {
          const geometry = normalizeGeometry(f.geometry);
          if (!geometry) return null;
          return {
            type: "Feature" as const,
            geometry,
            properties: (f.properties || {}) as GeoJSON.GeoJsonProperties,
            id: i,
          };
        })
        .filter((f): f is NonNullable<typeof f> => f != null),
    },
    visible: true,
    style: style || undefined,
  };
}

function findReplayedLayer(
  stackKey: string,
  replayed: {
    projectLayerId: string;
    layerKey?: string | null;
    features: GeoFeatureLike[];
    style: LayerStyleSpec | null;
  }[],
  layerKeyAliases?: Record<string, string>,
) {
  const alias = layerKeyAliases?.[stackKey];
  return (
    replayed.find((l) => l.projectLayerId === stackKey) ||
    replayed.find((l) => l.layerKey === stackKey) ||
    (alias ? replayed.find((l) => l.projectLayerId === alias || l.layerKey === alias) : undefined)
  );
}

function filterBlockForStackKey(
  recipe: WorkflowRecipeSnapshot,
  stackKey: string,
) {
  return recipe.mapTab.layerBlocks.find(
    (b) =>
      b.kind === "filter" &&
      (b.derivedLayerId === stackKey ||
        b.id === stackKey ||
        b.projectLayerId === stackKey),
  );
}

function findReplayedLayerForStack(
  stackKey: string,
  replayed: {
    projectLayerId: string;
    layerKey?: string | null;
    features: GeoFeatureLike[];
    style: LayerStyleSpec | null;
  }[],
  recipe: WorkflowRecipeSnapshot,
  layerKeyAliases?: Record<string, string>,
) {
  const filterBlock = filterBlockForStackKey(recipe, stackKey);
  if (filterBlock) {
    // Derived stack entries must use the filtered bag (even when empty) —
    // never fall through to the unfiltered source clip.
    for (const candidate of [
      filterBlock.derivedLayerId,
      filterBlock.id,
      filterBlock.projectLayerId,
      stackKey,
    ]) {
      if (!candidate) continue;
      const hit = findReplayedLayer(candidate, replayed, layerKeyAliases);
      if (hit) return hit;
    }
    return undefined;
  }

  return findReplayedLayer(stackKey, replayed, layerKeyAliases);
}

function styleKeysForStack(
  stackKey: string,
  recipe: WorkflowRecipeSnapshot,
  layerKeyAliases?: Record<string, string>,
): Set<string> {
  const keys = new Set<string>([stackKey]);
  const alias = layerKeyAliases?.[stackKey];
  if (alias) keys.add(alias);
  const filterBlock = filterBlockForStackKey(recipe, stackKey);
  if (filterBlock) {
    for (const k of [
      filterBlock.derivedLayerId,
      filterBlock.id,
      filterBlock.projectLayerId,
      filterBlock.sourceLayerId,
    ]) {
      if (k) keys.add(k);
    }
  }
  return keys;
}

/**
 * Prefer this map card's layerStyles so Map 1 / Map 2 keep independent symbology.
 * Do not use the recipe-wide merge (last-map-wins) when a per-map style exists.
 */
function resolveStyleForMapLayer(
  mapBlock: MapBlock,
  stackKey: string,
  replayStyle: LayerStyleSpec | null,
  recipe: WorkflowRecipeSnapshot,
  layerKeyAliases?: Record<string, string>,
): LayerStyleSpec | null {
  const keys = styleKeysForStack(stackKey, recipe, layerKeyAliases);
  const perMap = mapBlock.layerStyles || {};
  for (const k of keys) {
    if (perMap[k]) return perMap[k]!;
  }
  // Replay / merged bag only as fallback when this map has no style of its own.
  if (replayStyle) return replayStyle;
  for (const k of keys) {
    if (recipe.symbologyByLayerKey[k]) return recipe.symbologyByLayerKey[k]!;
    if (recipe.mapUi?.layerStyles?.[k]) return recipe.mapUi.layerStyles[k]!;
  }
  return null;
}

function applyMapOpacity(
  mapBlock: MapBlock,
  stackKey: string,
  style: LayerStyleSpec | null,
): LayerStyleSpec | null {
  if (!style) return null;
  const opacity = mapBlock.blockOpacity?.[stackKey];
  if (opacity == null) return { ...style, opacityMultiplier: 1 };
  return applyOpacityToStyle(style, opacity);
}

/**
 * Build overlays for a workflow row — one tagged set per map card so Design
 * embeds (and legends) keep independent symbology / stacks.
 */
export function buildWorkflowMapOverlays(opts: {
  replayedLayers: {
    projectLayerId: string;
    layerKey?: string | null;
    features: GeoFeatureLike[];
    style: LayerStyleSpec | null;
  }[];
  recipe: WorkflowRecipeSnapshot;
  analytical: WorkflowAnalytical;
  layerKeyAliases?: Record<string, string>;
}): MapOverlay[] {
  void opts.analytical;
  const maps = opts.recipe.mapTab.mapBlocks || [];
  const overlays: MapOverlay[] = [];

  const resolveHit = (stackKey: string) =>
    findReplayedLayerForStack(
      stackKey,
      opts.replayedLayers,
      opts.recipe,
      opts.layerKeyAliases,
    );

  if (maps.length) {
    for (const mapBlock of maps) {
      const markerOverlays: MapOverlay[] = [];
      for (const entry of stackFromMap(mapBlock)) {
        const stackKey = entry.projectLayerId;
        if (!stackKey || entry.visible === false) continue;
        const hit = resolveHit(stackKey);
        // Include empty derived clips so a county with no matches stays empty
        // (do not fall back to unfiltered source features).
        if (!hit) continue;
        const style = applyMapOpacity(
          mapBlock,
          stackKey,
          resolveStyleForMapLayer(
            mapBlock,
            stackKey,
            hit.style,
            opts.recipe,
            opts.layerKeyAliases,
          ),
        );
        if (hit.features.length) {
          overlays.push(
            overlayFromLayer(
              stackKey,
              hit.features,
              style,
              mapBlock.id,
              entry.title,
            ),
          );
        }

        // Replay map-card markers against this row's clipped/filtered features.
        const markersCfg = mapBlock.layerMarkers?.[stackKey];
        if (markersCfg?.rules?.length && markersCfg.visible !== false) {
          const fc: FeatureCollection = {
            type: "FeatureCollection",
            features: hit.features
              .map((f, i) => {
                const geometry = normalizeGeometry(f.geometry);
                if (!geometry) return null;
                return {
                  type: "Feature" as const,
                  geometry,
                  properties: (f.properties || {}) as Record<string, unknown>,
                  id: i,
                };
              })
              .filter((f): f is NonNullable<typeof f> => f != null),
          };
          for (const rule of markersCfg.rules) {
            if (!rule.enabled) continue;
            const points = markerPointsForRule(fc, rule);
            if (!points.features.length) continue;
            markerOverlays.push({
              id: `wf-mk-${mapBlock.id}-${stackKey}-${rule.id}`,
              mapBlockId: mapBlock.id,
              projectLayerId: stackKey,
              data: points as MapOverlay["data"],
              visible: true,
              kind: "markers",
              markerStyle: rule.style,
              color: rule.style.color,
            });
          }
        }
      }
      // Markers always sit above every data layer regardless of stack order.
      overlays.push(...markerOverlays);
    }
    return overlays;
  }

  // Legacy: no map cards on the recipe — untagged overlays from replay.
  const seen = new Set<string>();
  for (const layer of opts.replayedLayers) {
    if (!layer.features.length) continue;
    if (seen.has(layer.projectLayerId)) continue;
    seen.add(layer.projectLayerId);
    overlays.push(
      overlayFromLayer(layer.projectLayerId, layer.features, layer.style),
    );
  }
  return overlays;
}

/** Feature count helper for prepare logs. */
export function countOverlayFeatures(overlays: MapOverlay[]): number {
  return overlays.reduce((n, o) => n + (o.data?.features?.length || 0), 0);
}

/** Restore Q-adjusted map-embed cameras captured in the workflow recipe. */
export function applyRecipeMapCamerasOnLayout(
  doc: DesignDocument,
  cameras: Record<string, import("@/lib/design-map-camera").DesignMapCamera> | undefined,
): DesignDocument {
  if (!cameras || !Object.keys(cameras).length) return doc;
  const patchBlocks = (blocks: DesignBlock[]): DesignBlock[] =>
    blocks.map((b) => {
      if (b.type !== "map-embed") return b;
      const frozen = cameras[b.id];
      return frozen
        ? {
            ...b,
            camera: {
              center: [frozen.center[0], frozen.center[1]],
              zoom: frozen.zoom,
            },
          }
        : b;
    });
  const next: DesignDocument = {
    ...doc,
    blocks: patchBlocks(doc.blocks || []),
  };
  if (doc.slides?.length) {
    next.slides = doc.slides.map((s) => ({
      ...s,
      blocks: patchBlocks(s.blocks || []),
    }));
  }
  return next;
}

/** Refit every map-embed camera to the row study area boundary. */
export function fitMapEmbedCamerasOnLayout(
  doc: DesignDocument,
  studyAreaGeoJSON: unknown,
): DesignDocument {
  const mapBlocks = (blocks: DesignBlock[]): DesignBlock[] =>
    blocks.map((b) => {
      if (b.type !== "map-embed") return b;
      const cam = cameraFromStudyArea(studyAreaGeoJSON, {
        width: b.frame.width,
        height: b.frame.height,
      }, { padding: 40, maxZoom: 12 });
      return cam ? { ...b, camera: cam } : b;
    });

  const next: DesignDocument = {
    ...doc,
    blocks: mapBlocks(doc.blocks || []),
  };
  if (doc.slides?.length) {
    next.slides = doc.slides.map((s) => ({
      ...s,
      blocks: mapBlocks(s.blocks || []),
    }));
  }
  return next;
}

/** Build project layer id ↔ catalog id aliases for replay + symbology lookup. */
export function buildWorkflowLayerKeyAliases(
  layers: {
    id: string;
    catalog_layer_id?: string;
    layer_key?: string | null;
  }[],
): { projectLayerIds: string[]; layerKeyAliases: Record<string, string> } {
  const projectLayerIds: string[] = [];
  const layerKeyAliases: Record<string, string> = {};
  for (const layer of layers) {
    const cid = layer.catalog_layer_id;
    if (cid?.startsWith("UPL-")) continue;
    projectLayerIds.push(layer.id);
    if (cid) {
      layerKeyAliases[layer.id] = layerKeyAliases[layer.id] || cid;
      layerKeyAliases[cid] = layer.id;
    }
    const lk = layer.layer_key;
    if (lk) {
      layerKeyAliases[lk] = layer.id;
      layerKeyAliases[layer.id] = layerKeyAliases[layer.id] || lk;
    }
  }
  return { projectLayerIds, layerKeyAliases };
}

export async function runWorkflow(
  defIn: WorkflowDefinition,
  hooks: WorkflowRunHooks,
): Promise<{ run: WorkflowRun; definition: WorkflowDefinition }> {
  const validation = validateWorkflow(defIn);
  if (!validation.ok) {
    throw new Error(
      validation.issues.find((i) => i.severity === "error")?.message ||
        "Validation failed",
    );
  }

  let def = { ...defIn };
  const rows = def.sheet.rows;
  const run: WorkflowRun = {
    id: runId(),
    workflowId: def.id,
    projectId: hooks.projectId,
    status: "running",
    trigger: "manual",
    startedAt: new Date().toISOString(),
    rows: rows.map((r) => ({
      rowId: r.id,
      studyAreaKey: r.studyAreaKey,
      status: "pending",
    })),
    log: [`Started run — ${rows.length} row(s)`],
    artifactIds: [],
  };

  const artifacts: WorkflowExportArtifact[] = [];
  let failed = 0;

  hooks.onProgress(`0/${rows.length} — starting…`, { ...run });

  if (hooks.ensureDesignTab) {
    await hooks.ensureDesignTab();
  }

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    const sa = def.scope.studyAreas.find((s) => s.key === row.studyAreaKey);
    if (!sa) {
      failed += 1;
      const msg = `Study area not found: ${row.studyAreaKey}`;
      patchRow(run, row.id, { status: "failed", error: msg, message: msg });
      run.log.push(`✗ ${row.studyAreaKey}: ${msg}`);
      continue;
    }
    const county = sa.label || row.studyAreaKey;
    patchRow(run, row.id, {
      status: "running",
      stage: "materialize",
      message: `Materializing ${county}…`,
    });
    hooks.onProgress(
      `${i + 1}/${rows.length} — materializing ${county}…`,
      { ...run, rows: [...run.rows] },
    );
    run.log.push(`→ ${county}: materialize`);

    try {
      const mat = await materializeRowApi(hooks.projectId, {
        ...materializeBodyForStudyArea(sa),
        layer_ids: hooks.projectLayerIds?.length
          ? hooks.projectLayerIds
          : undefined,
      });

      patchRow(run, row.id, { stage: "replay" });
      hooks.onProgress(`${i + 1}/${rows.length} — replaying recipe…`, {
        ...run,
        rows: [...run.rows],
      });

      const replayed = replayWorkflowRow(
        def.analytical,
        mat.layers.map((l) => ({
          projectLayerId: l.project_layer_id,
          layerKey: l.layer_key,
          features: l.geojson?.features || [],
        })),
        { layerKeyAliases: hooks.layerKeyAliases },
      );

      const layerBags = replayed.map((l) => ({
        projectLayerId: l.projectLayerId,
        layerKey: l.layerKey,
        features: l.filteredFeatures,
      }));
      const values = resolveWorkflowVariableValues(def, row, {
        dynamicCtx: {
          ...hooks.dynamicCtx,
          countyName: mat.county_name || county,
        },
        countyLabel: mat.county_name || county,
        layers: layerBags,
      });

      def = {
        ...def,
        sheet: {
          ...def.sheet,
          rows: def.sheet.rows.map((r) =>
            r.id === row.id
              ? {
                  ...r,
                  values: {
                    ...r.values,
                    ...Object.fromEntries(
                      def.scope.variables
                        .filter((v) => v.source === "derived")
                        .map((v) => [v.id, values[v.id] || ""]),
                    ),
                  },
                }
              : r,
          ),
        },
      };

      patchRow(run, row.id, { stage: "resolve" });
      let layoutDoc = materializeWorkflowLayout(
        structuredClone(hooks.getTemplateDoc()),
        values,
        {
          ...hooks.dynamicCtx,
          countyName: mat.county_name || county,
        },
      );
      layoutDoc = fitMapEmbedCamerasOnLayout(
        layoutDoc,
        mat.study_area_geojson,
      );

      patchRow(run, row.id, { stage: "render" });
      hooks.onProgress(`${i + 1}/${rows.length} — rendering ${county}…`, {
        ...run,
        rows: [...run.rows],
      });

      const canvasEl = await hooks.applyRow({
        countyName: mat.county_name || county,
        studyAreaKey: row.studyAreaKey,
        studyAreaGeoJSON: mat.study_area_geojson || null,
        layers: replayed.map((l) => ({
          projectLayerId: l.projectLayerId,
          features: l.filteredFeatures,
          style: l.appliedStyle,
        })),
        layoutDoc,
      });

      if (!canvasEl?.isConnected) {
        throw new Error(
          "Design export canvas not found — ensure Design template tab is mounted",
        );
      }

      patchRow(run, row.id, { stage: "capture" });
      hooks.onProgress(`${i + 1}/${rows.length} — capturing…`, {
        ...run,
        rows: [...run.rows],
      });

      await waitForExportReady(canvasEl, 12_000);

      const pageSize = {
        width: layoutDoc.pageWidth,
        height: layoutDoc.pageHeight,
      };

      const blob = await withRetries(() =>
        captureNodeToBlob(canvasEl, {
          format: def.exportSettings.format,
          resolution: def.exportSettings.resolution,
          pageSize,
        }),
      );

      const tokens = tokensForRow(
        def,
        row,
        hooks.projectName,
        hooks.mapTitle,
        i,
      );
      const filename = resolveWorkflowFileName(
        row.exportFileName || def.exportSettings.fileNamePattern,
        tokens,
        def.exportSettings.format,
      );

      artifacts.push({
        filename,
        blob,
        rowId: row.id,
        studyAreaKey: row.studyAreaKey,
      });

      if (hooks.registerArtifact) {
        const id = await hooks.registerArtifact({
          name: filename,
          workflowId: def.id,
          rowId: row.id,
        });
        if (id) run.artifactIds = [...(run.artifactIds || []), id];
      }

      patchRow(run, row.id, {
        status: "succeeded",
        stage: "complete",
        artifactName: filename,
        message: "Done",
      });
      run.log.push(`✓ ${county}: ${filename}`);
    } catch (e) {
      failed += 1;
      const msg = e instanceof Error ? e.message : String(e);
      patchRow(run, row.id, {
        status: "failed",
        error: msg,
        message: msg,
      });
      run.log.push(`✗ ${county}: ${msg}`);
    }
  }

  hooks.onProgress("Packaging…", { ...run, rows: [...run.rows] });
  if (artifacts.length) {
    const packaged = await packageWorkflowExports(
      def,
      artifacts,
      hooks.projectName,
      { runId: run.id, projectId: hooks.projectId },
    );
    if (packaged?.exportId) {
      run.artifactIds = [packaged.exportId];
      run.log.push(`Saved package: ${packaged.filename} (Home → Exports)`);
    } else if (packaged) {
      run.log.push(`Downloaded: ${packaged.filename}`);
    }
  }

  if (hooks.restorePrimary) {
    await hooks.restorePrimary();
  }

  run.finishedAt = new Date().toISOString();
  run.status = failed ? "failed" : "succeeded";
  if (failed) {
    run.log.push(
      `${failed} of ${rows.length} rows failed — see run log`,
    );
  } else {
    run.log.push("Done.");
    def = touchWorkflow({ ...def, status: "ready" });
  }

  hooks.onDefinitionUpdate(def);
  appendWorkflowRun(hooks.projectId, run);
  upsertWorkflowLibraryEntry({
    workflowId: def.id,
    projectId: hooks.projectId,
    projectName: hooks.projectName,
    name: def.name,
    format: def.template.format,
    status: def.status,
    lastRunStatus: run.status,
    lastRunAt: run.finishedAt,
    updatedAt: def.updatedAt,
  });

  hooks.onProgress(
    failed
      ? `${failed} of ${rows.length} rows failed — see run log`
      : "Done.",
    run,
  );

  return { run, definition: def };
}

function patchRow(
  run: WorkflowRun,
  rowId: string,
  patch: Partial<WorkflowRowResult>,
) {
  run.rows = run.rows.map((r) =>
    r.rowId === rowId ? { ...r, ...patch } : r,
  );
}

export function ensureSheetPrefill(
  def: WorkflowDefinition,
  row: WorkflowSheetRow,
  varId: string,
  value: string,
): WorkflowDefinition {
  return {
    ...def,
    sheet: {
      ...def.sheet,
      rows: def.sheet.rows.map((r) =>
        r.id === row.id
          ? { ...r, values: { ...r.values, [varId]: value } }
          : r,
      ),
    },
    updatedAt: new Date().toISOString(),
  };
}
