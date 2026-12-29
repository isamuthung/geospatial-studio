"use client";

import type { CSSProperties } from "react";

/** Soft placeholder textures for empty Storymap media & data slots. */

export type StorymapPlaceholderKind = "media" | "map" | "data";

const STYLES: Record<
  StorymapPlaceholderKind,
  { label: string; fg: string; bg: string; pattern: string }
> = {
  media: {
    label: "Add image or media",
    fg: "text-zinc-500",
    bg: "#f7f8f9",
    // Sparse, low-contrast contour strokes.
    pattern: `url("data:image/svg+xml,${encodeURIComponent(
      `<svg xmlns='http://www.w3.org/2000/svg' width='120' height='120' fill='none'>
        <path d='M-18 40c25-20 49-20 73 0s48 20 73 0' stroke='%23e5e9ec' stroke-width='0.65'/>
        <path d='M-12 88c23-18 47-18 70 0s47 18 72 0' stroke='%23e8ebee' stroke-width='0.6'/>
      </svg>`,
    )}")`,
  },
  map: {
    label: "Select Map Asset",
    fg: "text-zinc-500",
    bg: "#f7f8fa",
    pattern: `url("data:image/svg+xml,${encodeURIComponent(
      `<svg xmlns='http://www.w3.org/2000/svg' width='120' height='120' fill='none'>
        <path d='M-10 94C20 72 32 82 52 56S88 27 130 38' stroke='%23e3e8ed' stroke-width='0.7'/>
        <path d='M24-8c8 28 2 43-8 60S6 88 22 128' stroke='%23e8ecef' stroke-width='0.6'/>
      </svg>`,
    )}")`,
  },
  data: {
    label: "Choose a chart or table",
    fg: "text-zinc-500",
    bg: "#f8f8f9",
    pattern: `url("data:image/svg+xml,${encodeURIComponent(
      `<svg xmlns='http://www.w3.org/2000/svg' width='96' height='96' fill='none'>
        <path d='M0 32h96M0 64h96' stroke='%23e8e8eb' stroke-width='0.65'/>
        <path d='M32 0v96M64 0v96' stroke='%23eeeeef' stroke-width='0.55'/>
      </svg>`,
    )}")`,
  },
};

export function StorymapMediaPlaceholder({
  kind,
  height,
  label,
  className = "",
  style,
  /** When false (preview/published), hide editor CTA chips. */
  showCue = true,
}: {
  kind: StorymapPlaceholderKind;
  height?: number | string;
  label?: string;
  className?: string;
  style?: CSSProperties;
  showCue?: boolean;
}) {
  const s = STYLES[kind];
  const cue = showCue ? label || s.label : label || null;
  return (
    <div
      className={`relative flex items-center justify-center overflow-hidden border border-zinc-300/60 ${s.fg} ${className}`}
      style={{
        height: height !== undefined ? height : undefined,
        minHeight: typeof height === "number" ? height : undefined,
        backgroundColor: s.bg,
        backgroundImage: s.pattern,
        ...style,
      }}
      aria-hidden={cue ? undefined : true}
    >
      {cue ? (
        <span className="relative z-[1] rounded-none border border-zinc-400/35 bg-white/80 px-2.5 py-1 text-[11px] font-medium tracking-wide text-zinc-600 backdrop-blur-[1px]">
          {cue}
        </span>
      ) : null}
    </div>
  );
}
