"use client";

import type { ReactNode } from "react";

/**
 * Fixed modal rectangle — same chrome as workspace Usage.
 * Height stays locked; the body scrolls.
 */
export function FixedCenterPane({
  title,
  icon,
  onClose,
  children,
  footer,
  widthClass = "max-w-3xl",
  heightClass = "h-[min(40rem,calc(100dvh-2rem))]",
}: {
  title: string;
  icon?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  widthClass?: string;
  heightClass?: string;
}) {
  return (
    <div className="fixed inset-0 z-[400] flex items-center justify-center bg-black/30 p-4">
      <div
        className={`flex ${heightClass} w-full ${widthClass} flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-2xl`}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-zinc-100 px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-2">
            {icon}
            <h2 className="truncate text-base font-semibold text-zinc-900">
              {title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
            aria-label="Close"
          >
            ✕
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer ? (
          <div className="flex shrink-0 items-center justify-end gap-1.5 border-t border-zinc-100 px-5 py-3">
            {footer}
          </div>
        ) : null}
      </div>
    </div>
  );
}
