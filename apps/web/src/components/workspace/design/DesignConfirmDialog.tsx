"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useLatestRef } from "@/lib/use-latest-ref";

type Props = {
  open: boolean;
  title: string;
  message?: string;
  /** Optional structured body under the message (lists, notes). */
  body?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Extra action (e.g. Copy) shown between Cancel and Confirm. */
  altConfirmLabel?: string;
  onAltConfirm?: () => void;
  /** When true, only the confirm button is shown (alert / notice). */
  hideCancel?: boolean;
  /** Disable confirm (e.g. nothing left to delete). */
  confirmDisabled?: boolean;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

/** Compact confirm popup aligned with Design chrome (replaces window.confirm). */
export function DesignConfirmDialog({
  open,
  title,
  message,
  body,
  confirmLabel = "Remove",
  cancelLabel = "Cancel",
  altConfirmLabel,
  onAltConfirm,
  hideCancel = false,
  confirmDisabled = false,
  danger = true,
  onConfirm,
  onCancel,
}: Props) {
  const readyRef = useRef(false);
  const onConfirmRef = useLatestRef(onConfirm);
  const onCancelRef = useLatestRef(onCancel);
  const onAltConfirmRef = useLatestRef(onAltConfirm);

  useEffect(() => {
    if (!open) {
      readyRef.current = false;
      return;
    }
    // Ignore the same click that opened the dialog (menu / Delete key).
    readyRef.current = false;
    const t = window.setTimeout(() => {
      readyRef.current = true;
    }, 0);
    return () => window.clearTimeout(t);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        onCancelRef.current();
      } else if (e.key === "Enter" && readyRef.current && !confirmDisabled) {
        e.preventDefault();
        onConfirmRef.current();
      }
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, confirmDisabled]);

  if (!open || typeof document === "undefined") return null;

  function confirm(e: React.SyntheticEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (!readyRef.current || confirmDisabled) return;
    onConfirmRef.current();
  }

  function cancel(e: React.SyntheticEvent) {
    e.preventDefault();
    e.stopPropagation();
    onCancelRef.current();
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[400] flex items-center justify-center bg-zinc-900/25 p-4 backdrop-blur-[2px]"
      role="presentation"
      onPointerDown={(e) => {
        if (e.target !== e.currentTarget) return;
        e.preventDefault();
        e.stopPropagation();
        if (!readyRef.current) return;
        onCancelRef.current();
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="design-confirm-title"
        className="w-full max-w-[340px] rounded-lg border border-zinc-200/90 bg-white px-3.5 py-3 shadow-xl"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <p
          id="design-confirm-title"
          className="text-[12px] font-semibold text-zinc-900"
        >
          {title}
        </p>
        {message ? (
          <p className="mt-1 text-[11px] leading-snug text-zinc-500">{message}</p>
        ) : null}
        {body ? <div className="mt-2">{body}</div> : null}
        <div className="mt-3 flex items-center justify-end gap-1.5">
          {!hideCancel ? (
            <button
              type="button"
              className="cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-medium text-zinc-600 hover:bg-zinc-100"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={cancel}
            >
              {cancelLabel}
            </button>
          ) : null}
          {altConfirmLabel ? (
            <button
              type="button"
              className="cursor-pointer rounded-md border border-zinc-200 px-2.5 py-1 text-[11px] font-medium text-zinc-800 hover:bg-zinc-50"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (!readyRef.current) return;
                onAltConfirmRef.current?.();
              }}
            >
              {altConfirmLabel}
            </button>
          ) : null}
          <button
            type="button"
            disabled={confirmDisabled}
            className={`cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-medium ${
              confirmDisabled
                ? "cursor-not-allowed bg-zinc-200 text-zinc-500"
                : danger
                  ? "bg-rose-500 text-white hover:bg-rose-600"
                  : "btn-accent"
            }`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={confirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** Mixed-selection notes: skipped (chat-linked) vs items that will delete. */
export function DeleteSelectionNotes({
  blockedLabel = "Delete the chat first",
  blocked,
  willDelete,
}: {
  blockedLabel?: string;
  blocked: string[];
  willDelete: string[];
}) {
  if (!blocked.length && !willDelete.length) return null;
  return (
    <div className="space-y-2 text-[11px] leading-snug">
      {blocked.length ? (
        <div>
          <p className="font-semibold text-amber-800">{blockedLabel}</p>
          <ul className="mt-0.5 list-disc pl-4 text-zinc-600">
            {blocked.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {willDelete.length ? (
        <div>
          <p className="font-semibold text-zinc-700">Will delete</p>
          <ul className="mt-0.5 list-disc pl-4 text-zinc-600">
            {willDelete.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
