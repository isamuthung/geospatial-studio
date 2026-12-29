"use client";

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useLatestRef } from "@/lib/use-latest-ref";

type Props = {
  open: boolean;
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  busy?: boolean;
  busyLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

/** In-app confirm for Catalog admin (replaces window.confirm). */
export function CatalogConfirmDialog({
  open,
  title,
  message,
  confirmLabel = "Delete",
  cancelLabel = "Cancel",
  busy = false,
  busyLabel = "Deleting…",
  danger = true,
  onConfirm,
  onCancel,
}: Props) {
  const readyRef = useRef(false);
  const onConfirmRef = useLatestRef(onConfirm);
  const onCancelRef = useLatestRef(onCancel);

  useEffect(() => {
    if (!open) {
      readyRef.current = false;
      return;
    }
    readyRef.current = false;
    const t = window.setTimeout(() => {
      readyRef.current = true;
    }, 0);
    return () => window.clearTimeout(t);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (busy) return;
      if (e.key === "Escape") {
        e.preventDefault();
        onCancelRef.current();
      } else if (e.key === "Enter" && readyRef.current) {
        e.preventDefault();
        onConfirmRef.current();
      }
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, busy]);

  if (!open || typeof document === "undefined") return null;

  function confirm(e: React.SyntheticEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (!readyRef.current || busy) return;
    onConfirmRef.current();
  }

  function cancel(e: React.SyntheticEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (busy) return;
    onCancelRef.current();
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[300] flex items-center justify-center bg-zinc-950/25 p-4"
      role="presentation"
      onPointerDown={(e) => {
        if (e.target !== e.currentTarget || busy) return;
        e.preventDefault();
        e.stopPropagation();
        if (!readyRef.current) return;
        onCancelRef.current();
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-busy={busy}
        aria-labelledby="catalog-confirm-title"
        className="w-full max-w-sm rounded-xl border border-zinc-200 bg-white p-4 shadow-xl"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <p
          id="catalog-confirm-title"
          className="text-sm font-semibold text-zinc-950"
        >
          {title}
        </p>
        {message ? (
          <p className="mt-1.5 text-xs leading-relaxed text-zinc-500">
            {message}
          </p>
        ) : null}
        <div className="mt-4 flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            className="cursor-pointer rounded-md px-3 py-1.5 text-xs font-medium text-zinc-600 hover:bg-zinc-100 disabled:cursor-wait disabled:opacity-50"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={cancel}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={busy}
            className={`inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold disabled:cursor-wait disabled:opacity-70 ${
              danger
                ? "bg-red-600 text-white hover:bg-red-700"
                : "btn-accent"
            }`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={confirm}
          >
            {busy ? (
              <>
                <span className="inline-block size-3 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                {busyLabel}
              </>
            ) : (
              confirmLabel
            )}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
