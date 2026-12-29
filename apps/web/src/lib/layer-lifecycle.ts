/** Authoritative layer lifecycle statuses for workspace UI. */

import type { ProjectLayer } from "@/lib/projects";
import type { LayerBlock } from "@/lib/workspace-board";

export type LayerLifecycleStatus =
  | "staged"
  | "needs_ingest"
  | "ready_to_clip"
  | "clipping"
  | "on_map"
  | "empty_clip"
  | "error";

export type LifecycleChip = {
  status: LayerLifecycleStatus;
  label: string;
  tone: "zinc" | "amber" | "sky" | "emerald" | "red";
  detail?: string | null;
};

export function parseErrorCode(raw: string | null | undefined): {
  code: string | null;
  message: string | null;
} {
  if (!raw) return { code: null, message: null };
  if (raw.includes("|")) {
    const [code, ...rest] = raw.split("|");
    return { code: code || null, message: rest.join("|") || null };
  }
  // Also accept API-split fields
  return { code: null, message: raw };
}

/** A raster window is empty only when the clip says so. feature_count 0 is normal before the window lands. */
export function rasterClipIsEmpty(
  errorCode: string | null | undefined,
  errorMessage: string | null | undefined,
): boolean {
  return (
    errorCode === "EMPTY_CLIP" ||
    parseErrorCode(errorMessage).code === "EMPTY_CLIP"
  );
}

/**
 * User-facing text from `error_message`.
 * Match layers stash lineage JSON in that column — never surface it in tooltips/UI.
 */
export function humanLayerMessage(
  raw: string | null | undefined,
): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) return null;
  const { code, message } = parseErrorCode(trimmed);
  const text = (message || "").trim();
  if (text.startsWith("{") || text.startsWith("[")) return null;
  if (
    /statement timeout/i.test(text) ||
    /QueryCanceled/i.test(text)
  ) {
    return "Clip timed out after 120s. Retry this layer — nationwide points should finish in seconds.";
  }
  if (/\[SQL:|WITH sa AS/i.test(text)) {
    return code === "CLIP_SQL_FAILED"
      ? "PostGIS clip failed"
      : "Clip failed";
  }
  if (text) return text;
  return code || null;
}

export function layerLifecycleChip(opts: {
  block: LayerBlock;
  projectLayer?: ProjectLayer | null;
  onMap?: boolean;
  clipBusy?: boolean;
  catalogIngestStatus?: string | null;
  catalogFeatureCount?: number | null;
  catalogCoverageKind?: string | null;
}): LifecycleChip {
  const { block, projectLayer, onMap, clipBusy } = opts;
  const errRaw = projectLayer?.error_message;
  const errCode =
    (projectLayer as { error_code?: string | null } | null)?.error_code ||
    parseErrorCode(errRaw).code;
  const errMsg = humanLayerMessage(errRaw);

  if (clipBusy) {
    return { status: "clipping", label: "Clipping…", tone: "sky" };
  }

  if (
    errCode === "TIER_II_NOT_INGESTED" ||
    opts.catalogIngestStatus === "empty" ||
    opts.catalogIngestStatus === "error" ||
    opts.catalogIngestStatus === "ingesting"
  ) {
    if (
      errCode === "TIER_II_NOT_INGESTED" ||
      (opts.catalogIngestStatus &&
        opts.catalogIngestStatus !== "ingested" &&
        block.status !== "clipped")
    ) {
      return {
        status: "needs_ingest",
        label: "Needs Ingest",
        tone: "amber",
        detail:
          errMsg ||
          "Open Catalog, find this source, and choose Load.",
      };
    }
  }

  const raster = projectLayer?.coverage_kind === "raster";
  if (
    errCode === "EMPTY_CLIP" ||
    (!raster &&
      block.status === "clipped" &&
      (projectLayer?.feature_count ?? 0) === 0)
  ) {
    return {
      status: "empty_clip",
      label: "Empty Clip",
      tone: "amber",
      detail:
        errMsg ||
        (projectLayer?.coverage_kind === "raster"
          ? "No raster cells intersect the study area"
          : "No features intersect the study area"),
    };
  }

  if (block.status === "error" || errCode) {
    return {
      status: "error",
      label: errCode || "Error",
      tone: "red",
      detail: errMsg,
    };
  }

  if (onMap && block.status === "clipped" && (projectLayer?.feature_count ?? 0) > 0) {
    return {
      status: "on_map",
      label: "On Map",
      tone: "emerald",
    };
  }

  // Clipped into the project but not placed on a map group — not "On Map".
  if (block.status === "clipped" && (projectLayer?.feature_count ?? 0) > 0) {
    return {
      status: "ready_to_clip",
      label: "Clipped",
      tone: "sky",
      detail:
        projectLayer?.coverage_kind === "raster"
          ? "Raster coverage windowed to the study area"
          : `${projectLayer?.feature_count?.toLocaleString() ?? ""} features in project layer`,
    };
  }

  const ingested =
    opts.catalogIngestStatus === "ingested" &&
    ((opts.catalogFeatureCount ?? 0) > 0 ||
      opts.catalogCoverageKind === "raster" ||
      projectLayer?.coverage_kind === "raster");
  if (ingested || block.status === "staged") {
    if (ingested) {
      return { status: "ready_to_clip", label: "Ready", tone: "sky" };
    }
    return { status: "staged", label: "Staged", tone: "zinc" };
  }

  return { status: "staged", label: block.status || "Staged", tone: "zinc" };
}

export function formatClipErrorDetail(detail: unknown): string {
  if (typeof detail === "string") return detail;
  if (detail && typeof detail === "object") {
    const d = detail as {
      code?: string;
      message?: string;
      action?: string;
      catalogLayerId?: string;
      errors?: unknown;
    };
    const parts = [
      d.code,
      d.message,
      d.catalogLayerId ? `(${d.catalogLayerId})` : null,
      d.action,
    ].filter(Boolean);
    if (parts.length) return parts.join(" — ");
    try {
      return JSON.stringify(detail);
    } catch {
      return "Clip failed";
    }
  }
  return "Clip failed";
}

/** True when a workspace/stack title should win over catalog display_title. */
export function isUsableWorkspaceTitle(raw: string | null | undefined): boolean {
  const t = typeof raw === "string" ? raw.trim() : "";
  return Boolean(t && t !== "(" && t !== ")" && t.length > 1);
}

/** Prefer workspace rename (block title) → catalog display_title → ids. Never show junk like "(". */
export function resolveLayerTitle(
  layer?: {
    display_title?: string | null;
    catalog_layer_id?: string | null;
  } | null,
  block?: { title?: string | null; layerId?: string | null } | null,
): string {
  const candidates = [
    block?.title,
    layer?.display_title,
    layer?.catalog_layer_id,
    block?.layerId,
  ];
  for (const c of candidates) {
    const t = typeof c === "string" ? c.trim() : "";
    if (isUsableWorkspaceTitle(t)) return t;
  }
  for (const c of candidates) {
    const t = typeof c === "string" ? c.trim() : "";
    if (t) return t;
  }
  return "Layer";
}

export const CHIP_CLASS: Record<LifecycleChip["tone"], string> = {
  zinc: "bg-zinc-100 text-zinc-700 border-zinc-200",
  amber: "bg-amber-50 text-amber-900 border-amber-200",
  sky: "bg-sky-50 text-sky-800 border-sky-200",
  emerald: "bg-emerald-50 text-emerald-800 border-emerald-200",
  red: "bg-red-50 text-red-800 border-red-200",
};

/** Short chip labels so titles stay readable. */
export function shortChipLabel(chip: LifecycleChip): string {
  switch (chip.status) {
    case "needs_ingest":
      return "Needs ingest";
    case "ready_to_clip":
      return chip.label === "Clipped" ? "Clipped" : "Ready";
    case "clipping":
      return "Clipping…";
    case "on_map":
      return "On Map";
    case "empty_clip":
      return "Empty";
    case "error":
      return chip.label.length > 14 ? "Error" : chip.label;
    case "staged":
    default:
      return "Staged";
  }
}
