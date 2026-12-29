"use client";

import { EyeOff, PanelRight, Trash2, Upload } from "lucide-react";
import { useEffect, useRef } from "react";

import type { CatalogSource } from "@/lib/catalog-types";

export type CatalogRowAction =
  | "details"
  | "remove"
;

export function CatalogRowPopout({
  source,
  anchorRect,
  busy,
  onAction,
  onClose,
}: {
  source: CatalogSource;
  anchorRect: DOMRect;
  busy?: boolean;
  onAction: (action: CatalogRowAction) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    function onPointer(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    }
    function onScroll(event: Event) {
      const target = event.target;
      if (target instanceof Node && ref.current?.contains(target)) return;
      onClose();
    }
    document.addEventListener("scroll", onScroll, true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onPointer);
    return () => {
      document.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onPointer);
    };
  }, [onClose]);

  const MENU_W = 184;
  const MENU_H = 132;
  const pad = 8;
  const vw = typeof window !== "undefined" ? window.innerWidth : 1200;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;

  // Prefer click / anchor point; clamp into the viewport (row rect.left goes
  // negative when the table is scrolled horizontally).
  let left = anchorRect.left;
  let top = anchorRect.bottom + 4;
  if (left + MENU_W > vw - pad) left = vw - MENU_W - pad;
  if (left < pad) left = pad;
  if (top + MENU_H > vh - pad) top = Math.max(pad, anchorRect.top - MENU_H - 4);
  if (top < pad) top = pad;

  return (
    <div
      ref={ref}
      role="menu"
      className="fixed z-40 min-w-[11.5rem] rounded-lg border border-zinc-200 bg-white py-1 shadow-lg"
      style={{ top, left }}
    >
      <PopBtn title="Open" onClick={() => onAction("details")}>
        <PanelRight className="h-3.5 w-3.5 shrink-0" />
        Open
      </PopBtn>
      <div className="my-1 border-t border-zinc-100" />
      <PopBtn
        title="Remove"
        danger
        onClick={() => onAction("remove")}
        disabled={busy}
      >
        <Trash2 className="h-3.5 w-3.5 shrink-0" />
        Remove
      </PopBtn>
    </div>
  );
}

function PopBtn({
  title,
  children,
  onClick,
  disabled,
  danger,
}: {
  title: string;
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-[11px] font-medium disabled:opacity-40 ${
        danger
          ? "text-red-600 hover:bg-red-50"
          : "text-zinc-700 hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]"
      }`}
    >
      {children}
    </button>
  );
}
