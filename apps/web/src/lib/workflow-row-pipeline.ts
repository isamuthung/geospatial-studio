/**
 * Deterministic per-row Workflow pipeline — clip → replay → assets → layout → camera → overlays.
 * Each step appends to the log so prepare/export can show exactly where a row failed.
 */

import type { MapOverlay } from "@/components/workspace/WorkspaceMapView";
import type { DynamicTextContext } from "@/lib/design-variables";
import type { LayerStyleSpec } from "@/lib/symbology-schema";
import type { WorkflowAnalytical, WorkflowDefinition, WorkflowSheetRow } from "@/lib/workflow";
import type { WorkflowRecipeSnapshot } from "@/lib/workflow-recipe";
import type { GeoFeatureLike } from "@/lib/workflow-derived";
import { buildRowInstance, type WorkflowRowInstance } from "@/lib/workflow-instance";
import { materializeBodyForStudyArea } from "@/lib/workflow-materialize";
import { replayWorkflowRow } from "@/lib/workflow-replay";
import { resolveWorkflowVariableValues } from "@/lib/workflow-resolve";
import type { MaterializeRowResponse } from "@/lib/workflow-run";
import {
  buildWorkflowMapOverlays,
  countOverlayFeatures,
  fitMapEmbedCamerasOnLayout,
} from "@/lib/workflow-run";
import { auditWorkflowEmptyStackLayers } from "@/lib/workflow-layer-audit";

export type WorkflowPipelineStep =
  | "clip"
  | "replay-conditions"
  | "replay-symbology"
  | "resolve-variables"
  | "derive-assets"
  | "fit-camera"
  | "build-overlays";

export type WorkflowRowPipelineLog = {
  step: WorkflowPipelineStep;
  message: string;
  ok: boolean;
};

export type WorkflowRowPipelineResult =
  | { ok: true; instance: WorkflowRowInstance; logs: WorkflowRowPipelineLog[] }
  | { ok: false; error: string; logs: WorkflowRowPipelineLog[]; partial?: Partial<WorkflowRowInstance> };

async function materializeRowApi(
  projectId: string,
  body: ReturnType<typeof materializeBodyForStudyArea> & { layer_ids?: string[] },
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
      typeof (detail as { detail?: string }).detail === "string"
        ? (detail as { detail: string }).detail
        : `Materialize failed (${res.status})`;
    throw new Error(msg);
  }
  return res.json();
}

function logStep(
  logs: WorkflowRowPipelineLog[],
  step: WorkflowPipelineStep,
  message: string,
  ok = true,
): void {
  logs.push({ step, message, ok });
}

/** Run the full deterministic pipeline for one Sheet row. */
export async function runWorkflowRowPipeline(opts: {
  def: WorkflowDefinition;
  row: WorkflowSheetRow;
  recipe: WorkflowRecipeSnapshot;
  projectId: string;
  projectLayerIds?: string[];
  layerKeyAliases?: Record<string, string>;
  dynamicCtx: DynamicTextContext;
  onStep?: (entry: WorkflowRowPipelineLog) => void;
}): Promise<WorkflowRowPipelineResult> {
  const logs: WorkflowRowPipelineLog[] = [];
  const emit = (step: WorkflowPipelineStep, message: string, ok = true) => {
    logStep(logs, step, message, ok);
    opts.onStep?.({ step, message, ok });
  };

  const sa = opts.def.scope.studyAreas.find((s) => s.key === opts.row.studyAreaKey);
  if (!sa) {
    const message = `Study area not found: ${opts.row.studyAreaKey}`;
    emit("clip", message, false);
    return { ok: false, error: message, logs };
  }
  const label = sa.label || opts.row.studyAreaKey;

  let mat: MaterializeRowResponse;
  try {
    emit("clip", "Processing…");
    mat = await materializeRowApi(opts.projectId, {
      ...materializeBodyForStudyArea(sa),
      layer_ids: opts.projectLayerIds,
    });
    const counts = Object.values(mat.feature_counts || {});
    const total = counts.reduce((a, b) => a + b, 0);
    const emptyClip = mat.layers.filter((l) => (l.feature_count || 0) === 0);
    emit(
      "clip",
      `Clip OK — ${mat.layers.length} layer(s), ${total} feature(s) (${mat.clip_mode || "county"})` +
        (emptyClip.length
          ? ` · ${emptyClip.length} empty (no intersect): ${emptyClip
              .map((l) => l.display_title || l.project_layer_id.slice(0, 8))
              .join(", ")}`
          : ""),
    );
    for (const warning of mat.warnings || []) {
      emit("clip", `WARNING: ${warning}`);
    }
    for (const l of emptyClip) {
      console.warn("[workflow:clip-empty]", {
        county: label,
        studyAreaKey: opts.row.studyAreaKey,
        layerId: l.project_layer_id,
        title: l.display_title,
        clipMode: mat.clip_mode,
        featureCount: l.feature_count,
      });
    }
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    emit("clip", `Clip failed: ${message}`, false);
    return { ok: false, error: message, logs };
  }

  const analytical: WorkflowAnalytical = {
    ...opts.def.analytical,
    symbologyByLayerKey: opts.recipe.symbologyByLayerKey,
    conditionsByBlockId: opts.recipe.conditionsByBlockId,
    conditionTargetsByBlockId: opts.recipe.conditionTargetsByBlockId,
  };

  let replayed: ReturnType<typeof replayWorkflowRow>;
  try {
    emit("replay-conditions", "Replaying filter / derived layer conditions…");
    replayed = replayWorkflowRow(
      analytical,
      mat.layers.map((l) => ({
        projectLayerId: l.project_layer_id,
        layerKey: l.layer_key,
        features: l.geojson?.features || [],
      })),
      { layerKeyAliases: opts.layerKeyAliases },
    );
    const condCount = Object.keys(analytical.conditionsByBlockId).length;
    const derivedExtras = replayed.filter(
      (l) =>
        !mat.layers.some((m) => m.project_layer_id === l.projectLayerId) &&
        analytical.conditionsByBlockId[l.projectLayerId],
    );
    const derivedEmpty = derivedExtras.filter(
      (d) => d.filteredFeatures.length === 0,
    );
    emit(
      "replay-conditions",
      `Conditions replayed — ${condCount} recipe condition(s) on clipped features` +
        (derivedExtras.length
          ? ` · ${derivedExtras
              .map((d) => `${d.projectLayerId.slice(0, 8)}…=${d.filteredFeatures.length}`)
              .join(", ")}`
          : ""),
    );
    if (derivedEmpty.length) {
      emit(
        "replay-conditions",
        `WARNING: ${derivedEmpty.length} derived layer(s) filtered to 0 for ${label} — map will omit them (check capacity/filter rules)`,
      );
      for (const d of derivedEmpty) {
        console.warn("[workflow:derive-empty]", {
          county: label,
          derivedLayerId: d.projectLayerId,
          filteredCount: 0,
        });
      }
    }
    emit(
      "replay-symbology",
      `Symbology bound — ${replayed.filter((l) => l.appliedStyle).length}/${replayed.length} layer(s) styled`,
    );
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    emit("replay-conditions", `Replay failed: ${message}`, false);
    return { ok: false, error: message, logs };
  }

  const layerBags = replayed.map((l) => ({
    projectLayerId: l.projectLayerId,
    layerKey: l.layerKey,
    features: l.filteredFeatures,
  }));

  let values: Record<string, string>;
  try {
    emit("resolve-variables", "Resolving workflow variables for row…");
    values = resolveWorkflowVariableValues(opts.def, opts.row, {
      dynamicCtx: { ...opts.dynamicCtx, countyName: mat.county_name || label },
      countyLabel: mat.county_name || label,
      layers: layerBags,
    });
    emit("resolve-variables", `Variables resolved — ${Object.keys(values).length} value(s)`);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    emit("resolve-variables", `Variable resolve failed: ${message}`, false);
    return { ok: false, error: message, logs };
  }

  const replayedLayers = replayed.map((l) => ({
    projectLayerId: l.projectLayerId,
    layerKey: l.layerKey,
    features: l.filteredFeatures,
    style: l.appliedStyle,
  }));
  let overlays: MapOverlay[];
  let layerWarnings: string[] = [];
  try {
    emit("build-overlays", "Building map overlays for design embed stack…");
    overlays = buildWorkflowMapOverlays({
      replayedLayers,
      recipe: opts.recipe,
      analytical,
      layerKeyAliases: opts.layerKeyAliases,
    });
    const featTotal = countOverlayFeatures(overlays);
    emit(
      "build-overlays",
      `Overlays ready — ${overlays.length} layer(s), ${featTotal} feature(s)`,
    );
    const layerAudit = auditWorkflowEmptyStackLayers({
      countyLabel: mat.county_name || label,
      recipe: opts.recipe,
      materialize: mat,
      replayed,
      overlays,
      layerKeyAliases: opts.layerKeyAliases,
    });
    layerWarnings = layerAudit.warnings;
    for (const warning of layerWarnings) {
      emit("build-overlays", warning);
    }
    if (!featTotal) {
      emit(
        "build-overlays",
        "WARNING: zero overlay features — map embed will look blank",
        false,
      );
    }
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    emit("build-overlays", `Overlay build failed: ${message}`, false);
    return { ok: false, error: message, logs };
  }

  try {
    const templateKey = opts.recipe.templateStudyAreaKey;
    const isTemplateRow =
      Boolean(templateKey && opts.row.studyAreaKey === templateKey);
    if (isTemplateRow) {
      emit("fit-camera", "Preserving template map embed cameras (Q-adjusted)…");
    } else {
      emit("fit-camera", "Fitting map embed cameras to study boundary…");
      const probe = fitMapEmbedCamerasOnLayout(
        structuredClone(opts.recipe.designTemplate),
        mat.study_area_geojson,
      );
      const mapEmbeds = (probe.blocks || []).filter((b) => b.type === "map-embed");
      emit("fit-camera", `Camera fit — ${mapEmbeds.length} map embed(s)`);
    }
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    emit("fit-camera", `Camera fit failed: ${message}`, false);
    return { ok: false, error: message, logs };
  }

  emit("derive-assets", "Deriving chart / table rows from clipped layers…");
  const instance = buildRowInstance({
    rowId: opts.row.id,
    studyAreaKey: opts.row.studyAreaKey,
    countyName: mat.county_name || label,
    studyAreaGeoJSON: mat.study_area_geojson || null,
    recipe: opts.recipe,
    replayedLayers: replayed.map((l) => ({
      projectLayerId: l.projectLayerId,
      layerKey: l.layerKey,
      features: l.filteredFeatures,
      style: l.appliedStyle,
    })),
    variableValues: values,
    dynamicCtx: { ...opts.dynamicCtx, countyName: mat.county_name || label },
    materializeMeta: {
      clipMode: mat.clip_mode || sa.kind,
      featureCounts: mat.feature_counts || {},
      layerWarnings,
    },
    overlaysOverride: overlays,
  });
  const assetCount = Object.keys(instance.assetRowsByBlockId).length;
  emit("derive-assets", `Assets derived — ${assetCount} chart/table binding(s)`);

  return { ok: true, instance, logs };
}
