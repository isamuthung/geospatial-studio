/** Workflow export naming, ZIP packaging, and Design capture helpers. */

import { EXPORT_SCALE } from "@/lib/design-document";
import {
  jpegToSimplePdf,
  rasterizeElement,
  type ExportFormat,
} from "@/lib/design-exporters";
import {
  registerServerExportArtifact,
  saveExportArtifact,
  triggerBrowserDownload,
} from "@/lib/export-library";
import type {
  WorkflowDefinition,
  WorkflowExportResolution,
  WorkflowFileNamePreset,
  WorkflowSheetRow,
} from "@/lib/workflow";

export type WorkflowNameTokens = {
  county: string;
  map: string;
  project: string;
  row: string;
};

export const FILE_NAME_PRESETS: {
  id: WorkflowFileNamePreset;
  label: string;
}[] = [
  { id: "{county} - {map}", label: "County — Map" },
  { id: "{project} - {county}", label: "Project — County" },
  { id: "{row} - {county}", label: "Row — County" },
  { id: "{row} - {map} - {county}", label: "Row — Map — County" },
  { id: "{row} - {map}", label: "Row — Map" },
];

export function resolveWorkflowFileName(
  pattern: string | undefined,
  tokens: WorkflowNameTokens,
  ext: string,
): string {
  const p = pattern || "{county} - {map}";
  const base = p
    .replace(/\{county\}/gi, cleanName(tokens.county))
    .replace(/\{map\}/gi, cleanName(tokens.map))
    .replace(/\{project\}/gi, cleanName(tokens.project))
    .replace(/\{row\}/gi, cleanName(tokens.row))
    // Strip only characters illegal in common filesystems; keep spaces & case.
    .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, "")
    .replace(/\s+/g, " ")
    .replace(/^[\s.]+|[\s.]+$/g, "")
    .slice(0, 180);
  return `${base || "export"}.${ext}`;
}

/** Keep spaces and capitalization; remove path/illegal characters only. */
function cleanName(s: string): string {
  return (
    s
      .trim()
      .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, "")
      .replace(/\s+/g, " ")
      .slice(0, 80) || "x"
  );
}

function slug(s: string): string {
  return (
    s
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 48) || "x"
  );
}

export async function captureNodeToBlob(
  el: HTMLElement,
  opts: {
    format: ExportFormat;
    resolution: WorkflowExportResolution;
    /** Frame / Presentation / Docs page dimensions — required for correct PDF aspect. */
    pageSize?: { width: number; height: number };
  },
): Promise<Blob> {
  const scale = EXPORT_SCALE[opts.resolution];
  const layoutW = opts.pageSize?.width ?? Math.max(1, el.offsetWidth);
  const layoutH = opts.pageSize?.height ?? Math.max(1, el.offsetHeight);

  if (opts.format === "pdf") {
    const jpeg = await rasterizeElement(el, scale, "image/jpeg", 0.92, {
      width: layoutW,
      height: layoutH,
    });
    const buf = new Uint8Array(await jpeg.arrayBuffer());
    const imgW = Math.max(1, Math.round(layoutW * scale));
    const imgH = Math.max(1, Math.round(layoutH * scale));
    return jpegToSimplePdf(buf, imgW, imgH, layoutW, layoutH);
  }
  const mime = opts.format === "jpeg" ? "image/jpeg" : "image/png";
  return rasterizeElement(el, scale, mime, 0.92, {
    width: layoutW,
    height: layoutH,
  });
}

export type WorkflowExportArtifact = {
  filename: string;
  blob: Blob;
  rowId: string;
  studyAreaKey: string;
};

export type PackageWorkflowResult = {
  filename: string;
  blob: Blob;
  exportId?: string;
};

/**
 * Always produce a downloadable package (ZIP by default), trigger the browser
 * save dialog, and persist a copy under Home → Exports for re-download.
 */
export async function packageWorkflowExports(
  def: WorkflowDefinition,
  artifacts: WorkflowExportArtifact[],
  projectName: string,
  opts?: {
    runId?: string;
    projectId?: string;
    /** Extra files to pack into the ZIP (e.g. summary CSV). */
    extraFiles?: { name: string; blob: Blob }[];
  },
): Promise<PackageWorkflowResult | null> {
  if (!artifacts.length) return null;

  const wantZip = def.exportSettings.packaging !== "individual";
  let outBlob: Blob;
  let outName: string;

  if (wantZip) {
    try {
      const { zipBlobs } = await import("@/lib/workflow-zip");
      const files: { name: string; blob: Blob }[] = [
        ...artifacts.map((a) => ({ name: a.filename, blob: a.blob })),
        ...(opts?.extraFiles ?? []),
      ];
      if (def.exportSettings.includeManifest) {
        const manifest = {
          workflowId: def.id,
          workflowName: def.name,
          project: projectName,
          format: def.exportSettings.format,
          resolution: def.exportSettings.resolution,
          generatedAt: new Date().toISOString(),
          files: artifacts.map((a) => ({
            filename: a.filename,
            rowId: a.rowId,
            studyAreaKey: a.studyAreaKey,
          })),
        };
        files.push({
          name: "manifest.json",
          blob: new Blob([JSON.stringify(manifest, null, 2)], {
            type: "application/json",
          }),
        });
      }
      outBlob = await zipBlobs(files);
      outName = `${slug(def.name || "workflow")}-${slug(projectName)}.zip`;
    } catch {
      // Fall through to individual if ZIP builder fails.
      for (const a of artifacts) triggerBrowserDownload(a.blob, a.filename);
      return null;
    }
  } else {
    for (const a of artifacts) triggerBrowserDownload(a.blob, a.filename);
    // Still archive the first file for Exports history when individual.
    outBlob = artifacts[0]!.blob;
    outName = artifacts[0]!.filename;
  }

  // Default: open the local save/download for the ZIP (or primary file).
  triggerBrowserDownload(outBlob, outName);

  let exportId: string | undefined;
  try {
    const saved = await registerServerExportArtifact({
      blob: outBlob,
      filename: outName,
      projectId: opts?.projectId || def.projectId,
      workflowId: def.id,
      workflowName: def.name,
      kind: wantZip ? "workflow-zip" : "workflow-file",
      runId: opts?.runId,
    });
    exportId = saved.id;
    // IndexedDB remains a best-effort local download cache only.
    void saveExportArtifact({
      blob: outBlob,
      filename: outName,
      kind: wantZip ? "workflow-zip" : "workflow-file",
      projectId: opts?.projectId || def.projectId,
      projectName,
      workflowId: def.id,
      workflowName: def.name,
      runId: opts?.runId,
      format: def.exportSettings.format,
      rowCount: artifacts.length,
    });
  } catch {
    try {
      const local = await saveExportArtifact({
        blob: outBlob,
        filename: outName,
        kind: wantZip ? "workflow-zip" : "workflow-file",
        projectId: opts?.projectId || def.projectId,
        projectName,
        workflowId: def.id,
        workflowName: def.name,
        runId: opts?.runId,
        format: def.exportSettings.format,
        rowCount: artifacts.length,
      });
      exportId = local.id;
    } catch {
      /* Download already fired. */
    }
  }

  return { filename: outName, blob: outBlob, exportId };
}

export function tokensForRow(
  def: WorkflowDefinition,
  row: WorkflowSheetRow,
  projectName: string,
  mapTitle: string,
  rowIndex: number,
): WorkflowNameTokens {
  const sa = def.scope.studyAreas.find((s) => s.key === row.studyAreaKey);
  return {
    county: sa?.label || row.studyAreaKey,
    map: mapTitle || def.template.format,
    project: projectName,
    row: String(rowIndex + 1),
  };
}
