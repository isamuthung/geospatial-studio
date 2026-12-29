"use client";

import type { OffscreenBlockCue } from "@/lib/board-viewport";

type Props = {
  cues: OffscreenBlockCue[];
  onGoTo: (cue: OffscreenBlockCue) => void;
};

/** Edge arrows when blocks sit outside the current board viewport. */
export function BoardOffscreenCues({ cues, onGoTo }: Props) {
  if (!cues.length) return null;
  return (
    <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
      {cues.map((cue, i) => (
        <button
          key={`${Math.round(cue.angle)}-${i}`}
          type="button"
          title={
            cue.count > 1
              ? `${cue.count} blocks this way — click to go`
              : "Block this way — click to go"
          }
          aria-label={
            cue.count > 1
              ? `Go to ${cue.count} off-screen blocks`
              : "Go to off-screen block"
          }
          className="board-offscreen-cue pointer-events-auto absolute flex size-7 -translate-x-1/2 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-[var(--accent)]/30 bg-white/95 text-[var(--accent)] shadow-md transition hover:scale-110 hover:bg-[var(--accent-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]"
          style={{ left: cue.x, top: cue.y }}
          onClick={(e) => {
            e.stopPropagation();
            onGoTo(cue);
          }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <svg
            viewBox="0 0 16 16"
            className="size-3.5"
            fill="none"
            aria-hidden
            style={{ transform: `rotate(${cue.angle}deg)` }}
          >
            <path
              d="M3.5 8h7.5M8 4.5L11.5 8 8 11.5"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      ))}
    </div>
  );
}
