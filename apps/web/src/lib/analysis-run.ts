import type { ToolboxCreatedLayer } from "@/lib/toolbox/run-spatial";
import type { AnalysisRunRecord } from "@/lib/workspace-board";

export function analysisKindLabel(tool: string): string {
  if (tool === "overlap_keep") return "Overlap Analysis";
  if (tool === "raster_summary") return "Raster Summary";
  if (tool === "clip") return "Clip";
  return "Analysis";
}

export function formatAnalysisCompletedAt(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return iso;
  return at.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/**
 * Percent while the analysis request is still open.
 * Starts at 0 and stays under 100 until the layer is inserted.
 */
export function analysisRunPercent(elapsedMs: number): number {
  const seconds = Math.max(0, elapsedMs / 1000);
  return Math.round(95 * (1 - Math.exp(-seconds * 0.06)));
}

/** Unique-looking block title: tool name plus the completion time. */
export function analysisBlockTitle(tool: string, completedAt: string): string {
  return `${analysisKindLabel(tool)} · ${formatAnalysisCompletedAt(completedAt)}`;
}

/** What a finished toolbox run hands the board. A layer is optional. */
export type AnalysisRunPayload = {
  tool: string;
  title: string;
  titleA: string;
  titleB: string;
  sourceALayerId?: string | null;
  sourceBLayerId?: string | null;
  run: AnalysisRunRecord;
  layer?: ToolboxCreatedLayer | null;
  fields?: string[];
  rows?: Record<string, unknown>[];
};

function asRecord(raw: unknown): AnalysisRunRecord | null {
  if (!raw || typeof raw !== "object") return null;
  const run = raw as Record<string, unknown>;
  const outcome =
    run.outcome === "layer" || run.outcome === "summary" ? run.outcome : "empty";
  const matched = run.matchedCount;
  return {
    outcome,
    innerCount: Number(run.innerCount ?? 0) || 0,
    boundaryCount: Number(run.boundaryCount ?? 0) || 0,
    matchedCount:
      typeof matched === "number" && Number.isFinite(matched) ? matched : null,
    matchedComplete: run.matchedComplete !== false,
    summary: String(run.summary || ""),
    detail: String(run.detail || ""),
    resultLabel: run.resultLabel != null ? String(run.resultLabel) : undefined,
  };
}

export function analysisRunFromResponse(
  data: {
    run?: unknown;
    message?: string;
    attributes?: { fields?: unknown; rows?: unknown };
  },
  layer: ToolboxCreatedLayer | null,
): AnalysisRunPayload | null {
  const run = asRecord(data.run);
  if (!run) return null;
  const body = data.run as Record<string, unknown>;
  const fields = Array.isArray(data.attributes?.fields)
    ? data.attributes.fields.filter((name): name is string => typeof name === "string")
    : [];
  const rows = Array.isArray(data.attributes?.rows)
    ? data.attributes.rows.filter(
        (row): row is Record<string, unknown> =>
          Boolean(row) && typeof row === "object",
      )
    : [];
  return {
    tool: String(body.tool || "analysis"),
    title: String(body.title || layer?.title || "Analysis"),
    titleA: String(body.titleA || "Input A"),
    titleB: String(body.titleB || "Input B"),
    sourceALayerId:
      body.sourceALayerId != null ? String(body.sourceALayerId) : null,
    sourceBLayerId:
      body.sourceBLayerId != null ? String(body.sourceBLayerId) : null,
    run,
    layer,
    fields,
    rows,
  };
}
