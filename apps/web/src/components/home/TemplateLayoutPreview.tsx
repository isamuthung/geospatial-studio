"use client";

/**
 * Lightweight static preview of a DesignDocument layout for template galleries.
 * Outline-only — not a live canvas.
 */

import type { DesignBlock, DesignDocument } from "@/lib/design-document";
import { exportKindTone } from "@/lib/export-kind-tones";
import { libraryFormatLabel } from "@/lib/template-library";

type Props = {
  layout: DesignDocument | null | undefined;
  className?: string;
};

function blockKind(b: DesignBlock): string {
  if (b.type === "text") return b.role || "text";
  if (b.type === "map-embed") return "map";
  if (b.type === "asset-embed") {
    if (b.kind === "chart") return "chart";
    if (b.kind === "table") return "table";
    if (b.kind === "snapshot") return "image";
    return "figure";
  }
  if (b.type === "shape") return "shape";
  return b.type;
}

function blockTone(kind: string): string {
  switch (kind) {
    case "map":
      return exportKindTone("map").swatch;
    case "chart":
      return exportKindTone("chart").swatch;
    case "table":
      return exportKindTone("table").swatch;
    case "figure":
      return exportKindTone("figure").swatch;
    case "image":
      return "bg-amber-50 border-amber-200";
    case "title":
    case "heading":
      return "bg-zinc-200/80 border-zinc-300";
    case "shape":
      return exportKindTone("table").swatch;
    default:
      return exportKindTone("file").swatch;
  }
}

function previewBlocks(layout: DesignDocument): DesignBlock[] {
  if (layout.format === "presentation" && layout.slides?.length) {
    return layout.slides[0]!.blocks || [];
  }
  if (layout.format === "storymap" && layout.storymap?.blocks?.length) {
    // Storymap: fake frames stacked for outline preview
    return [];
  }
  return layout.blocks || [];
}

export function TemplateLayoutPreview({ layout, className = "" }: Props) {
  if (!layout) {
    return (
      <div
        className={`flex items-center justify-center rounded-lg border border-dashed border-zinc-200 bg-zinc-50 text-[10px] text-zinc-400 ${className}`}
      >
        No layout preview
      </div>
    );
  }

  const pageW = Math.max(1, layout.pageWidth || 816);
  const pageH = Math.max(1, layout.pageHeight || 1056);
  const blocks = previewBlocks(layout);

  if (layout.format === "storymap") {
    const smBlocks = layout.storymap?.blocks || [];
    return (
      <div
        className={`overflow-hidden rounded-lg border border-zinc-200 bg-white ${className}`}
      >
        <div className="border-b border-zinc-100 bg-zinc-50 px-2 py-1 text-[9px] font-medium tracking-wide text-zinc-400 uppercase">
          {libraryFormatLabel(layout.format)}
        </div>
        <div className="space-y-1 p-2">
          {smBlocks.slice(0, 6).map((b) => (
            <div
              key={b.id}
              className={`rounded border px-2 py-1.5 text-[9px] ${blockTone(
                b.kind === "map"
                  ? "map"
                  : b.kind === "chart" || b.kind === "table"
                    ? "chart"
                    : b.kind === "image"
                      ? "image"
                      : "paragraph",
              )}`}
            >
              <span className="font-medium text-zinc-700">{b.kind}</span>
              {b.title ? (
                <span className="text-zinc-500"> · {b.title}</span>
              ) : null}
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div
      className={`overflow-hidden rounded-lg border border-zinc-200 bg-zinc-100 ${className}`}
    >
      <div className="border-b border-zinc-200/80 bg-white/80 px-2 py-1 text-[9px] font-medium tracking-wide text-zinc-400 uppercase">
        {libraryFormatLabel(layout.format)}
        {layout.format === "presentation" && layout.slides?.length
          ? ` · ${layout.slides.length} slides`
          : ""}
      </div>
      <div className="flex justify-center p-3">
        <div
          className="relative bg-white shadow-sm"
          style={{
            width: "100%",
            maxWidth: 280,
            aspectRatio: `${pageW} / ${pageH}`,
          }}
        >
          {blocks.map((b) => {
            const kind = blockKind(b);
            const f = b.frame;
            return (
              <div
                key={b.id}
                className={`absolute overflow-hidden rounded-[2px] border ${blockTone(kind)}`}
                style={{
                  left: `${(f.x / pageW) * 100}%`,
                  top: `${(f.y / pageH) * 100}%`,
                  width: `${(f.width / pageW) * 100}%`,
                  height: `${(f.height / pageH) * 100}%`,
                }}
                title={kind}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}
