"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLatestRef } from "@/lib/use-latest-ref";

type Props = {
  open: boolean;
  initialTitle: string;
  heading?: string;
  onConfirm: (title: string) => void;
  onCancel: () => void;
};

/** Compact rename popup aligned with Design chrome (replaces window.prompt). */
export function RenameLayerDialog({
  open,
  initialTitle,
  heading = "Rename Layer",
  onConfirm,
  onCancel,
}: Props) {
  const [draft, setDraft] = useState(initialTitle);
  const inputRef = useRef<HTMLInputElement>(null);
  const readyRef = useRef(false);
  const onConfirmRef = useLatestRef(onConfirm);
  const onCancelRef = useLatestRef(onCancel);

  useEffect(() => {
    if (!open) {
      readyRef.current = false;
      return;
    }
    readyRef.current = false;
    const id = window.setTimeout(() => {
      setDraft(initialTitle);
      readyRef.current = true;
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 0);
    return () => window.clearTimeout(id);
  }, [open, initialTitle]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        onCancelRef.current();
      }
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open]);

  if (!open || typeof document === "undefined") return null;

  function submit(e: React.SyntheticEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (!readyRef.current) return;
    const next = draft.trim();
    if (!next) {
      inputRef.current?.focus();
      return;
    }
    onConfirmRef.current(next);
  }

  function cancel(e: React.SyntheticEvent) {
    e.preventDefault();
    e.stopPropagation();
    onCancelRef.current();
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[380] flex items-center justify-center bg-black/25 p-4 backdrop-blur-md"
      role="presentation"
      onPointerDown={(e) => {
        if (e.target !== e.currentTarget) return;
        e.preventDefault();
        e.stopPropagation();
        if (!readyRef.current) return;
        onCancelRef.current();
      }}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="rename-layer-title"
        className="w-full max-w-[300px] rounded-lg border border-zinc-200/90 bg-white px-3.5 py-3 shadow-xl"
        onPointerDown={(e) => e.stopPropagation()}
        onSubmit={submit}
      >
        <p
          id="rename-layer-title"
          className="text-[12px] font-semibold text-zinc-900"
        >
          {heading}
        </p>
        <label className="mt-2 block">
          <span className="sr-only">{heading}</span>
          <input
            ref={inputRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            className="w-full rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-[12px] text-zinc-900 outline-none ring-[var(--accent)] focus:border-[var(--accent)] focus:ring-1"
            autoComplete="off"
            spellCheck={false}
          />
        </label>
        <div className="mt-3 flex items-center justify-end gap-1.5">
          <button
            type="button"
            className="cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-medium text-zinc-600 hover:bg-zinc-100"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={cancel}
          >
            Cancel
          </button>
          <button
            type="submit"
            className="btn-accent cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-medium"
            onPointerDown={(e) => e.stopPropagation()}
          >
            Save
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
