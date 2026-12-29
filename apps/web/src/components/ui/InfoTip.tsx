"use client";

import { Info } from "lucide-react";
import { useId, useState } from "react";

/** Compact (i) control — explanatory copy lives in a hover/focus tooltip. */
export function InfoTip({
  text,
  label = "More info",
  className = "",
  align = "left",
  wide = false,
}: {
  text: string;
  label?: string;
  className?: string;
  align?: "left" | "right" | "center";
  /** Wider panel for multi-sentence help. */
  wide?: boolean;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const pos =
    align === "right"
      ? "right-0 left-auto translate-x-0"
      : align === "center"
        ? "left-1/2 -translate-x-1/2"
        : "left-0 translate-x-0";

  return (
    <span
      className={`relative inline-flex shrink-0 ${className}`}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
    >
      <button
        type="button"
        aria-label={label}
        aria-describedby={open ? id : undefined}
        className="inline-flex size-3.5 cursor-pointer items-center justify-center rounded-full text-zinc-400 transition hover:bg-zinc-100 hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent-ring)]"
      >
        <Info className="size-2.5" strokeWidth={2.25} aria-hidden />
      </button>
      {open ? (
        <span
          id={id}
          role="tooltip"
          className={`absolute top-full z-50 mt-1 whitespace-pre-line rounded border border-zinc-200 bg-white px-2.5 py-2 text-left font-normal normal-case tracking-normal text-zinc-600 shadow-md ${
            wide
              ? "w-[20rem] max-w-[min(20rem,calc(100vw-2rem))] text-[11px] leading-relaxed"
              : "w-max max-w-[13rem] text-[9px] leading-snug"
          } ${pos}`}
        >
          {text}
        </span>
      ) : null}
    </span>
  );
}
