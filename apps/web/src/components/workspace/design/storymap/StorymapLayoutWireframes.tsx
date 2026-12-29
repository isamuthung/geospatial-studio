"use client";

import type {
  StorymapCoverLayout,
  StorymapCoverPanelMargin,
  StorymapImmersiveLayout,
} from "@/lib/storymap-document";
import { STORYMAP_COVER_MARGIN_MAX } from "@/lib/storymap-document";

/** Shared muted wireframe vocabulary: media = mid grey hatch, text = light block. */
const MEDIA = "bg-zinc-400/55";
const TEXT = "bg-zinc-200";
const FRAME = "rounded-[3px] border border-zinc-300/80 bg-zinc-50";

function MediaPatch({ className = "" }: { className?: string }) {
  return (
    <div
      className={`relative overflow-hidden rounded-[2px] ${MEDIA} ${className}`}
      aria-hidden
    >
      <div
        className="absolute inset-0 opacity-40"
        style={{
          backgroundImage:
            "repeating-linear-gradient(-45deg,transparent,transparent 2px,rgba(255,255,255,.35) 2px,rgba(255,255,255,.35) 4px)",
        }}
      />
    </div>
  );
}

function TextPatch({ className = "" }: { className?: string }) {
  return (
    <div
      className={`flex flex-col justify-center gap-0.5 rounded-[2px] p-0.5 ${TEXT} ${className}`}
      aria-hidden
    >
      <span className="h-0.5 w-[70%] rounded-full bg-zinc-400/70" />
      <span className="h-0.5 w-full rounded-full bg-zinc-400/50" />
      <span className="h-0.5 w-[55%] rounded-full bg-zinc-400/50" />
    </div>
  );
}

function overlayInsets(margin?: Pick<StorymapCoverPanelMargin, "top" | "left">) {
  const t = margin?.top ?? 0;
  const l = margin?.left ?? 0;
  const insetY = 5 + (t / STORYMAP_COVER_MARGIN_MAX.height) * 9;
  const insetX = 7 + (l / STORYMAP_COVER_MARGIN_MAX.width) * 16;
  return { insetY, insetX };
}

/** Blue title card in a cover thumb — Height/Width inset the rectangle. */
function TitlePanelPatch({
  color,
  margin,
}: {
  color: string;
  margin?: Pick<StorymapCoverPanelMargin, "top" | "left">;
}) {
  const { insetY, insetX } = overlayInsets(margin);
  return (
    <div
      className="absolute rounded-[2px] shadow-sm"
      style={{
        top: insetY,
        bottom: insetY,
        left: insetX,
        right: insetX,
        background: color,
      }}
      aria-hidden
    />
  );
}

/** Cover / introduction layout previews (media vs title). */
export function CoverLayoutThumb({
  layout,
  panelMargin,
  panelColor = "#2563eb",
}: {
  layout: StorymapCoverLayout;
  panelMargin?: Pick<StorymapCoverPanelMargin, "top" | "left">;
  panelColor?: string;
}) {
  if (layout === "full-bleed") {
    return (
      <div className={`relative h-10 ${FRAME}`}>
        <MediaPatch className="absolute inset-0.5" />
        <TitlePanelPatch color={panelColor} margin={panelMargin} />
      </div>
    );
  }
  if (layout === "overlay") {
    return (
      <div className={`relative h-10 ${FRAME} bg-zinc-700`}>
        <MediaPatch className="absolute inset-0.5 opacity-70" />
        <TitlePanelPatch color={panelColor} margin={panelMargin} />
      </div>
    );
  }
  if (layout === "transparent") {
    return (
      <div className={`relative h-10 ${FRAME} bg-zinc-700`}>
        <MediaPatch className="absolute inset-0.5 opacity-80" />
        <div className="absolute inset-x-3 top-1/2 flex -translate-y-1/2 flex-col gap-0.5">
          <span className="h-1 w-8 rounded-full bg-white/90" />
          <span className="h-0.5 w-12 rounded-full bg-white/70" />
        </div>
      </div>
    );
  }
  if (layout === "centered") {
    return (
      <div className={`relative h-10 ${FRAME}`}>
        <TitlePanelPatch color={panelColor} margin={panelMargin} />
        <MediaPatch className="absolute bottom-0.5 left-1/2 h-2.5 w-[70%] -translate-x-1/2" />
      </div>
    );
  }
  if (layout === "minimal") {
    return (
      <div className={`relative h-10 ${FRAME}`}>
        <TitlePanelPatch color={panelColor} margin={panelMargin} />
      </div>
    );
  }
  if (layout === "split-text") {
    return (
      <div className={`grid h-10 grid-cols-2 gap-0.5 p-0.5 ${FRAME}`}>
        <div className="relative h-full overflow-hidden rounded-[2px]">
          <TitlePanelPatch color={panelColor} margin={panelMargin} />
        </div>
        <MediaPatch className="h-full" />
      </div>
    );
  }
  // split-media — media left, text right
  return (
    <div className={`grid h-10 grid-cols-2 gap-0.5 p-0.5 ${FRAME}`}>
      <MediaPatch className="h-full" />
      <div className="relative h-full overflow-hidden rounded-[2px]">
        <TitlePanelPatch color={panelColor} margin={panelMargin} />
      </div>
    </div>
  );
}

/** Live Height / Width preview for Introduction → Panel margin. */
export function CoverPanelMarginPreview({
  panelMargin,
  panelColor = "#2563eb",
}: {
  panelMargin: Pick<StorymapCoverPanelMargin, "top" | "left">;
  panelColor?: string;
}) {
  return (
    <div className={`relative h-16 ${FRAME}`}>
      <MediaPatch className="absolute inset-0.5" />
      <TitlePanelPatch color={panelColor} margin={panelMargin} />
    </div>
  );
}

/** Immersive sidecar / tour / timeline layout previews. */
export function ImmersiveLayoutThumb({
  layout,
}: {
  layout: StorymapImmersiveLayout;
}) {
  if (layout === "dock-left") {
    return (
      <div className={`grid h-10 grid-cols-[2fr_5fr] gap-0.5 p-0.5 ${FRAME}`}>
        <TextPatch className="h-full" />
        <MediaPatch className="h-full" />
      </div>
    );
  }
  if (layout === "dock-right") {
    return (
      <div className={`grid h-10 grid-cols-[5fr_2fr] gap-0.5 p-0.5 ${FRAME}`}>
        <MediaPatch className="h-full" />
        <TextPatch className="h-full" />
      </div>
    );
  }
  if (layout === "stack") {
    return (
      <div className={`flex h-10 flex-col gap-0.5 p-0.5 ${FRAME}`}>
        <TextPatch className="h-3 shrink-0" />
        <MediaPatch className="min-h-0 flex-1" />
      </div>
    );
  }
  // float-*
  const box =
    layout === "float-right"
      ? "right-1"
      : layout === "float-center"
        ? "left-1/2 -translate-x-1/2"
        : "left-1";
  return (
    <div className={`relative h-10 p-0.5 ${FRAME}`}>
      <MediaPatch className="h-full w-full" />
      <div className={`absolute top-1.5 h-5 w-[38%] ${box}`}>
        <TextPatch className="h-full !bg-white/90 shadow-sm ring-1 ring-zinc-300/60" />
      </div>
    </div>
  );
}

export function LayoutLegend() {
  return (
    <div className="mt-1.5 flex items-center justify-center gap-3 text-[9px] text-zinc-500">
      <span className="inline-flex items-center gap-1">
        <span className={`inline-block size-2.5 rounded-sm ${TEXT}`} />
        Text
      </span>
      <span className="inline-flex items-center gap-1">
        <span
          className={`inline-block size-2.5 rounded-sm ${MEDIA}`}
          style={{
            backgroundImage:
              "repeating-linear-gradient(-45deg,transparent,transparent 1px,rgba(255,255,255,.4) 1px,rgba(255,255,255,.4) 2px)",
          }}
        />
        Media / map
      </span>
    </div>
  );
}
