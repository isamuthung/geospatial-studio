"use client";

import { Info } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

export function InfoTip({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLSpanElement>(null);
  const tipId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <span ref={rootRef} className="relative inline-flex">
      <button
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-controls={open ? tipId : undefined}
        onClick={() => setOpen((value) => !value)}
        className="inline-flex size-5 items-center justify-center rounded text-[var(--pp-muted)] hover:bg-[var(--pp-hover)]"
      >
        <Info className="size-3.5" strokeWidth={1.75} />
      </button>
      {open ? (
        <div
          id={tipId}
          role="tooltip"
          className="absolute left-0 top-6 z-30 w-72 rounded-md border border-[var(--pp-border)] bg-[var(--pp-card)] p-2 text-left text-[12px] font-normal leading-5 text-[var(--pp-fg)] shadow-lg"
        >
          {children}
        </div>
      ) : null}
    </span>
  );
}
