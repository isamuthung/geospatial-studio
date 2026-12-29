/**
 * Shared visual tones for export / design / board asset kinds.
 *
 * Keep Home → Exports, Shared Exports search, and template previews aligned.
 * Prefer soft bg + mid text (chips / icon wells) over saturated fills.
 */

export type ExportVisualKind =
  | "map"
  | "chart"
  | "table"
  | "figure"
  | "frame"
  | "docs"
  | "presentation"
  | "storymap"
  | "collection"
  | "hosted_layer"
  | "visual_asset"
  | "file";

export type KindTone = {
  label: string;
  /** Soft chip / badge: bg + text + ring */
  chip: string;
  /** Icon well: bg + border + icon text */
  well: string;
  /** Icon-only text color */
  icon: string;
  /** Softer icon for empty card previews */
  iconMuted: string;
  /** Outline swatch for template / layout previews */
  swatch: string;
};

/**
 * Canonical hues (kept light — 50/100 fills, mid text):
 * - map → sky
 * - chart → violet
 * - table → emerald
 * - figure → amber
 * - frame → orange
 * - docs → indigo
 * - presentation → pink (warm, not rose/red)
 * - storymap → teal (matches Storymap editor chrome)
 * - collection → fuchsia
 * - hosted_layer → cyan
 * - file → zinc
 */
export const EXPORT_KIND_TONES: Record<ExportVisualKind, KindTone> = {
  map: {
    label: "Map",
    chip: "bg-sky-50/80 text-sky-700 ring-sky-100",
    well: "border-sky-100 bg-sky-50/70 text-sky-600",
    icon: "text-sky-500",
    iconMuted: "text-sky-300/90",
    swatch: "bg-sky-50 border-sky-100",
  },
  chart: {
    label: "Chart",
    chip: "bg-violet-50/80 text-violet-700 ring-violet-100",
    well: "border-violet-100 bg-violet-50/70 text-violet-600",
    icon: "text-violet-500",
    iconMuted: "text-violet-300/90",
    swatch: "bg-violet-50 border-violet-100",
  },
  table: {
    label: "Table",
    chip: "bg-emerald-50/80 text-emerald-700 ring-emerald-100",
    well: "border-emerald-100 bg-emerald-50/70 text-emerald-600",
    icon: "text-emerald-500",
    iconMuted: "text-emerald-300/90",
    swatch: "bg-emerald-50 border-emerald-100",
  },
  figure: {
    label: "Figure",
    chip: "bg-amber-50/80 text-amber-800 ring-amber-100",
    well: "border-amber-100 bg-amber-50/70 text-amber-700",
    icon: "text-amber-600",
    iconMuted: "text-amber-300/90",
    swatch: "bg-amber-50 border-amber-100",
  },
  frame: {
    label: "Frame",
    chip: "bg-orange-50/80 text-orange-800 ring-orange-100",
    well: "border-orange-100 bg-orange-50/70 text-orange-700",
    icon: "text-orange-600",
    iconMuted: "text-orange-300/90",
    swatch: "bg-orange-50 border-orange-100",
  },
  docs: {
    label: "Docs",
    chip: "bg-indigo-50/80 text-indigo-700 ring-indigo-100",
    well: "border-indigo-100 bg-indigo-50/70 text-indigo-600",
    icon: "text-indigo-500",
    iconMuted: "text-indigo-300/90",
    swatch: "bg-indigo-50 border-indigo-100",
  },
  presentation: {
    label: "Presentation",
    chip: "bg-pink-50/80 text-pink-700 ring-pink-100",
    well: "border-pink-100 bg-pink-50/70 text-pink-600",
    icon: "text-pink-500",
    iconMuted: "text-pink-300/90",
    swatch: "bg-pink-50 border-pink-100",
  },
  storymap: {
    label: "Storymap",
    chip: "bg-teal-50/80 text-teal-800 ring-teal-100",
    well: "border-teal-100 bg-teal-50/70 text-teal-700",
    icon: "text-teal-600",
    iconMuted: "text-teal-300/90",
    swatch: "bg-teal-50 border-teal-100",
  },
  collection: {
    label: "Collection",
    chip: "bg-fuchsia-50/80 text-fuchsia-700 ring-fuchsia-100",
    well: "border-fuchsia-100 bg-fuchsia-50/70 text-fuchsia-600",
    icon: "text-fuchsia-500",
    iconMuted: "text-fuchsia-300/90",
    swatch: "bg-fuchsia-50 border-fuchsia-100",
  },
  visual_asset: {
    label: "Visual",
    chip: "bg-violet-50/80 text-violet-700 ring-violet-100",
    well: "border-violet-100 bg-violet-50/70 text-violet-600",
    icon: "text-violet-500",
    iconMuted: "text-violet-300/90",
    swatch: "bg-violet-50 border-violet-100",
  },
  hosted_layer: {
    label: "Hosted Layer",
    chip: "bg-cyan-50/80 text-cyan-700 ring-cyan-100",
    well: "border-cyan-100 bg-cyan-50/70 text-cyan-600",
    icon: "text-cyan-500",
    iconMuted: "text-cyan-300/90",
    swatch: "bg-cyan-50 border-cyan-100",
  },
  file: {
    label: "File",
    chip: "bg-zinc-50/80 text-zinc-600 ring-zinc-100",
    well: "border-zinc-100 bg-zinc-50/70 text-zinc-500",
    icon: "text-zinc-400",
    iconMuted: "text-zinc-300/90",
    swatch: "bg-zinc-50 border-zinc-100",
  },
};

const FALLBACK: KindTone = EXPORT_KIND_TONES.file;

export function exportKindTone(
  kind: string | null | undefined,
): KindTone {
  if (!kind) return FALLBACK;
  const key = kind as ExportVisualKind;
  return EXPORT_KIND_TONES[key] ?? FALLBACK;
}

/** Soft preview gradients used on Shared Exports cards. */
export function exportKindPreviewGradient(kind: "map" | "chart" | "table"): string {
  switch (kind) {
    case "map":
      return "bg-[linear-gradient(145deg,#eef4f9_0%,#fafbfc_55%,#e8eef5_100%)]";
    case "chart":
      return "bg-[linear-gradient(160deg,#f6f2fc_0%,#fafafa_60%,#f0eaf8_100%)]";
    case "table":
      return "bg-[linear-gradient(160deg,#eef8f2_0%,#fafafa_60%,#e8f4ec_100%)]";
  }
}
