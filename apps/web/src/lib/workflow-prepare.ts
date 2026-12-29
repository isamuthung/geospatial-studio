/**
 * Prepare all Workflow Sheet rows — materialize + replay + build instances for review.
 *
 * Architecture (one instance = one deliverable):
 *   clip → replay symbology/conditions → build overlays → fit camera → derive assets
 * Preview/export only *stage* that instance into Design — they must not re-derive
 * overlays from the live workspace map (that is the template county).
 */

import type { DynamicTextContext } from "@/lib/design-variables";
import type { WorkflowDefinition } from "@/lib/workflow";
import type { WorkflowRecipeSnapshot } from "@/lib/workflow-recipe";
import type { WorkflowRowInstance } from "@/lib/workflow-instance";
import { runWorkflowRowPipeline } from "@/lib/workflow-row-pipeline";

export type WorkflowPreviewSession = {
  workflowId: string;
  phase: "preparing" | "ready" | "exporting";
  activeRowId: string | null;
  instances: Record<string, WorkflowRowInstance>;
  recipe: WorkflowRecipeSnapshot;
  prepareLog: string[];
};

export async function prepareWorkflowInstances(opts: {
  def: WorkflowDefinition;
  recipe: WorkflowRecipeSnapshot;
  projectId: string;
  projectName: string;
  dynamicCtx: DynamicTextContext;
  projectLayerIds?: string[];
  layerKeyAliases?: Record<string, string>;
  onProgress?: (message: string, log: string[]) => void;
}): Promise<WorkflowPreviewSession> {
  const log: string[] = [`Preparing ${opts.def.sheet.rows.length} row(s)…`];
  opts.onProgress?.(log[0]!, log);

  const instances: Record<string, WorkflowRowInstance> = {};

  for (let i = 0; i < opts.def.sheet.rows.length; i++) {
    const row = opts.def.sheet.rows[i]!;
    const sa = opts.def.scope.studyAreas.find((s) => s.key === row.studyAreaKey);
    const label = sa?.label || row.studyAreaKey;
    const msg = `${i + 1}/${opts.def.sheet.rows.length} — ${label}`;
    log.push(`→ ${msg}`);
    opts.onProgress?.(msg, [...log]);

    const result = await runWorkflowRowPipeline({
      def: opts.def,
      row,
      recipe: opts.recipe,
      projectId: opts.projectId,
      projectLayerIds: opts.projectLayerIds,
      layerKeyAliases: opts.layerKeyAliases,
      dynamicCtx: opts.dynamicCtx,
      onStep: (entry) => {
        const warn = entry.message.startsWith("WARNING");
        const mark = !entry.ok ? "✗" : warn ? "⚠" : "✓";
        const line = `  ${mark} [${entry.step}] ${entry.message}`;
        log.push(line);
        opts.onProgress?.(entry.message, [...log]);
      },
    });

    if (result.ok) {
      instances[row.id] = result.instance;
      const warns = result.instance.materializeMeta?.layerWarnings?.length || 0;
      log.push(
        warns
          ? `✓ ${label} — pipeline complete (${warns} layer warning(s) — see above)`
          : `✓ ${label} — pipeline complete`,
      );
    } else {
      instances[row.id] = {
        rowId: row.id,
        studyAreaKey: row.studyAreaKey,
        countyName: label,
        status: "failed",
        error: result.error,
        studyAreaGeoJSON: null,
        geoByLayerId: {},
        layoutDoc: structuredClone(opts.recipe.designTemplate),
        overlays: [],
        mapTabSnapshot: structuredClone(opts.recipe.mapTab),
        assetRowsByBlockId: {},
      };
      log.push(`✗ ${label}: ${result.error}`);
    }
    opts.onProgress?.(msg, [...log]);
  }

  const ready = Object.values(instances).filter((x) => x.status === "ready").length;
  const warnCount = Object.values(instances).reduce(
    (n, inst) => n + (inst.materializeMeta?.layerWarnings?.length || 0),
    0,
  );
  const countiesWithGaps = Object.values(instances).filter(
    (inst) => (inst.materializeMeta?.layerWarnings?.length || 0) > 0,
  ).length;
  log.push(`Ready — ${ready}/${opts.def.sheet.rows.length} instances`);
  if (warnCount) {
    log.push(
      `⚠ ${countiesWithGaps} count(ies) omitted one or more map layers (empty clip or derive filter) — open browser console for [workflow:layer-empty] details`,
    );
  }
  opts.onProgress?.(`Ready — ${ready} of ${opts.def.sheet.rows.length}`, log);

  return {
    workflowId: opts.def.id,
    phase: "ready",
    activeRowId: opts.def.sheet.rows[0]?.id || null,
    instances,
    recipe: opts.recipe,
    prepareLog: log,
  };
}

export function patchRowInstanceLayout(
  session: WorkflowPreviewSession,
  rowId: string,
  layoutDoc: import("@/lib/design-document").DesignDocument,
): WorkflowPreviewSession {
  const inst = session.instances[rowId];
  if (!inst) return session;
  return {
    ...session,
    instances: {
      ...session.instances,
      [rowId]: {
        ...inst,
        userPatches: { ...inst.userPatches, layoutDoc },
      },
    },
  };
}

export function instanceForRow(
  session: WorkflowPreviewSession | null,
  row: import("@/lib/workflow").WorkflowSheetRow,
): WorkflowRowInstance | null {
  if (!session) return null;
  return session.instances[row.id] || null;
}

