"use client";

import { useEffect, useRef, type ReactNode } from "react";

export type PlaceholderFillOption = {
  id: string;
  label: string;
  hint?: string;
};

type Props = {
  open: boolean;
  onClose: () => void;
  title: string;
  options: PlaceholderFillOption[];
  emptyLabel: string;
  onPick: (id: string) => void;
  footer?: ReactNode;
};

/**
 * Compact popover for filling presentation layout placeholders —
 * same density as Design ribbon Insert flyouts.
 */
export function PlaceholderFillMenu({
  open,
  onClose,
  title,
  options,
  emptyLabel,
  onPick,
  footer,
}: Props) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      if (!ref.current?.contains(e.target as Node)) onClose();
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      ref={ref}
      data-no-select
      data-design-chrome
      className="absolute top-1/2 left-1/2 z-40 w-52 -translate-x-1/2 -translate-y-1/2 rounded-md border border-zinc-200 bg-white py-1 shadow-lg"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <p className="px-2.5 pt-1 pb-0.5 text-[9px] font-semibold tracking-wide text-zinc-400 uppercase">
        {title}
      </p>
      <div className="no-scrollbar max-h-48 overflow-y-auto">
        {options.length ? (
          options.map((o) => (
            <button
              key={o.id}
              type="button"
              title={o.hint}
              className="flex w-full cursor-pointer items-center gap-2 px-2.5 py-1.5 text-left text-[11px] text-zinc-700 hover:bg-zinc-50"
              onClick={() => {
                onPick(o.id);
                onClose();
              }}
            >
              <span className="min-w-0 flex-1 truncate">{o.label}</span>
            </button>
          ))
        ) : (
          <p className="px-2.5 py-2 text-[10px] leading-relaxed text-zinc-400">
            {emptyLabel}
          </p>
        )}
      </div>
      {footer}
    </div>
  );
}
