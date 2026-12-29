/**
 * Export a prepared Workflow preview session — instances already materialized.
 */

import { waitForExportReady } from "@/lib/design-export-ready";
import type { DynamicTextContext } from "@/lib/design-variables";
import type { WorkflowDefinition, WorkflowRun } from "@/lib/workflow";
import { touchWorkflow } from "@/lib/workflow";
import { effectiveLayoutDoc } from "@/lib/workflow-instance";
import type { WorkflowPreviewSession } from "@/lib/workflow-prepare";
import {
  captureNodeToBlob,
  packageWorkflowExports,
  resolveWorkflowFileName,
  tokensForRow,
  type WorkflowExportArtifact,
} from "@/lib/workflow-export";
import {
  appendWorkflowRun,
  upsertWorkflowLibraryEntry,
} from "@/lib/workflow-library";

export type ExportPreparedHooks = {
  projectId: string;
  projectName: string;
  mapTitle: string;
  applyRow: (inst: import("@/lib/workflow-instance").WorkflowRowInstance) => Promise<HTMLElement>;
  restorePrimary?: () => Promise<void>;
  onProgress: (message: string) => void;
  onDefinitionUpdate: (def: WorkflowDefinition) => void;
};

function runId(): string {
  return `run-${Math.random().toString(16).slice(2, 10)}`;
}

export async function exportPreparedWorkflowSession(
  defIn: WorkflowDefinition,
  session: WorkflowPreviewSession,
  hooks: ExportPreparedHooks,
): Promise<{ run: WorkflowRun; definition: WorkflowDefinition }> {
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
    log: [`Exporting ${rows.length} prepared instance(s)`],
    artifactIds: [],
  };

  const artifacts: WorkflowExportArtifact[] = [];
  let failed = 0;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    const inst = session.instances[row.id];
    const county = inst?.countyName || row.studyAreaKey;
    hooks.onProgress(`${i + 1}/${rows.length} — capturing ${county}…`);
    run.log.push(`→ ${county}: capture`);

    if (!inst || inst.status !== "ready") {
      failed += 1;
      const msg = inst?.error || "Instance not ready";
      run.rows = run.rows.map((r) =>
        r.rowId === row.id
          ? { ...r, status: "failed", error: msg, message: msg }
          : r,
      );
      run.log.push(`✗ ${county}: ${msg}`);
      continue;
    }

    try {
      const canvasEl = await hooks.applyRow(inst);
      await waitForExportReady(canvasEl, 12_000);

      const layoutDoc = effectiveLayoutDoc(inst);
      const pageSize = {
        width: layoutDoc.pageWidth,
        height: layoutDoc.pageHeight,
      };

      const blob = await captureNodeToBlob(canvasEl, {
        format: def.exportSettings.format,
        resolution: def.exportSettings.resolution,
        pageSize,
      });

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

      run.rows = run.rows.map((r) =>
        r.rowId === row.id
          ? {
              ...r,
              status: "succeeded",
              stage: "complete",
              artifactName: filename,
              message: "Done",
            }
          : r,
      );
      run.log.push(`✓ ${county}: ${filename}`);
    } catch (e) {
      failed += 1;
      const msg = e instanceof Error ? e.message : String(e);
      run.rows = run.rows.map((r) =>
        r.rowId === row.id
          ? { ...r, status: "failed", error: msg, message: msg }
          : r,
      );
      run.log.push(`✗ ${county}: ${msg}`);
    }
  }

  if (artifacts.length) {
    hooks.onProgress("Packaging ZIP…");
    const extraFiles: { name: string; blob: Blob }[] = [];
    if (
      def.exportSettings.packaging !== "individual" &&
      def.exportSettings.includeSummaryCsv !== false
    ) {
      const { buildWorkflowSummaryCsvBlob } = await import(
        "@/lib/workflow-chart-summary"
      );
      const summary = buildWorkflowSummaryCsvBlob(session);
      if (summary) {
        const csvName =
          `workflow-summary-${def.name || "export"}.csv`.replace(
            /[^\w.\-]+/g,
            "_",
          );
        extraFiles.push({ name: csvName, blob: summary.blob });
        run.log.push(`Included summary CSV (${summary.rows} row(s))`);
      }
    }
    const packaged = await packageWorkflowExports(
      def,
      artifacts,
      hooks.projectName,
      { runId: run.id, projectId: hooks.projectId, extraFiles },
    );
    if (packaged?.exportId) {
      run.artifactIds = [packaged.exportId];
      run.log.push(`Saved package: ${packaged.filename}`);
    }
  }

  if (hooks.restorePrimary) await hooks.restorePrimary();

  run.finishedAt = new Date().toISOString();
  run.status = failed ? "failed" : "succeeded";
  if (!failed) def = touchWorkflow({ ...def, status: "ready" });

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

  return { run, definition: def };
}

export type { DynamicTextContext };
