"use client";

import { useMemo, useState } from "react";
import { File, X } from "lucide-react";

import type { CsvSheetOption } from "@/lib/storymap-csv-chip";

type Props = {
  sheets: CsvSheetOption[];
  initialLabel?: string;
  initialSourceId?: string | null;
  onClose: () => void;
  onApply: (next: { label: string; sourceId: string }) => void;
};

export function StorymapCsvChipDialog({
  sheets,
  initialLabel,
  initialSourceId,
  onClose,
  onApply,
}: Props) {
  const [sourceId, setSourceId] = useState(
    initialSourceId || sheets[0]?.id || "",
  );
  const [label, setLabel] = useState(
    initialLabel || sheets[0]?.title || "Download CSV",
  );

  const options = useMemo(
    () =>
      sheets.map((t) => ({
        id: t.id,
        title: t.title || "Untitled sheet",
      })),
    [sheets],
  );

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-zinc-900/40 p-4"
      role="presentation"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="storymap-csv-chip-title"
        className="w-full max-w-md overflow-hidden rounded-xl border border-teal-200/60 bg-white shadow-2xl"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-teal-100 bg-gradient-to-r from-teal-50 to-white px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <File className="size-4 text-teal-800" strokeWidth={1.75} />
            <h2
              id="storymap-csv-chip-title"
              className="truncate text-sm font-semibold text-zinc-900"
            >
              CSV File
            </h2>
          </div>
          <button
            type="button"
            className="rounded-md p-1 text-zinc-500 hover:bg-teal-50"
            onClick={onClose}
            aria-label="Close"
          >
            <X className="size-4" />
          </button>
        </div>
        <div className="space-y-3 px-4 py-3">
          <p className="text-[11px] leading-snug text-zinc-500">
            Inserts a download chip in the text. Readers get a CSV of the
            selected map layer sheet — the same rows as the open attribute
            table.
          </p>
          {options.length ? (
            <>
              <label className="block text-[10px] font-semibold tracking-wide text-zinc-500 uppercase">
                Sheet
                <select
                  className="mt-1 w-full rounded-md border border-zinc-200 bg-white px-2 py-1.5 text-[12px] text-zinc-800 outline-none"
                  value={sourceId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setSourceId(id);
                    const t = sheets.find((x) => x.id === id);
                    const prev = sheets.find((x) => x.id === sourceId);
                    if (t && (!label || label === prev?.title)) {
                      setLabel(t.title || "Download CSV");
                    }
                  }}
                >
                  {options.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.title}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-[10px] font-semibold tracking-wide text-zinc-500 uppercase">
                Button text
                <input
                  className="mt-1 w-full rounded-md border border-zinc-200 px-2 py-1.5 text-[12px] text-zinc-800 outline-none"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                />
              </label>
            </>
          ) : (
            <p className="rounded-md border border-amber-100 bg-amber-50 px-3 py-2 text-[12px] text-amber-900">
              No map-layer sheets yet. Turn a layer on on the Map (the same
              sheet as the attribute table), then come back.
            </p>
          )}
        </div>
        <div className="flex justify-end gap-2 border-t border-zinc-100 px-4 py-3">
          <button
            type="button"
            className="rounded-md px-3 py-1.5 text-[12px] text-zinc-600 hover:bg-zinc-50"
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!sourceId || !options.length}
            className="rounded-md bg-teal-700 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-teal-800 disabled:opacity-40"
            onClick={() => {
              if (!sourceId) return;
              onApply({
                label: label.trim() || "Download CSV",
                sourceId,
              });
            }}
          >
            Insert
          </button>
        </div>
      </div>
    </div>
  );
}
