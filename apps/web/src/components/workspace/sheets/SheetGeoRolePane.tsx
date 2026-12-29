"use client";

import { X } from "lucide-react";

import type { SheetGeoDraft, SheetGeoMode, SheetGeoReport } from "@/lib/sheet-geo-role";

export type SheetGeoColumnOption = {
  id: string;
  letter: string;
  label: string;
};

type Props = {
  columns: SheetGeoColumnOption[];
  draft: SheetGeoDraft;
  report: SheetGeoReport;
  onDraft: (next: SheetGeoDraft) => void;
  onContinue: () => void;
  onShowCells: () => void;
  onClear: () => void;
  canClear: boolean;
  onClose: () => void;
};

const MODES: { id: SheetGeoMode; label: string }[] = [
  { id: "coordinates", label: "Coordinates" },
  { id: "address", label: "Address" },
  { id: "geometry", label: "Geometry" },
];

function ColumnPick({
  label,
  value,
  columns,
  onChange,
}: {
  label: string;
  value: string;
  columns: SheetGeoColumnOption[];
  onChange: (id: string) => void;
}) {
  const current = columns.find((column) => column.id === value);
  return (
    <label className="flex items-center gap-2">
      <span className="w-16 shrink-0 text-[10px] font-semibold text-zinc-500">
        {label}
      </span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-6 min-w-0 flex-1 rounded border border-zinc-200 bg-white px-1.5 text-[11px] text-zinc-800"
      >
        <option value="">Choose a column</option>
        {columns.map((column) => (
          <option key={column.id} value={column.id}>
            {column.letter} · {column.label}
          </option>
        ))}
      </select>
      {current ? (
        <span className="w-6 shrink-0 text-right text-[10px] font-semibold tabular-nums text-zinc-400">
          {current.letter}
        </span>
      ) : (
        <span className="w-6 shrink-0" />
      )}
    </label>
  );
}

export function SheetGeoRolePane({
  columns,
  draft,
  report,
  onDraft,
  onContinue,
  onShowCells,
  onClear,
  canClear,
  onClose,
}: Props) {
  const placed = columns.filter((column) => {
    if (draft.mode === "coordinates") {
      return column.id === draft.latId || column.id === draft.lonId;
    }
    if (draft.mode === "address") return column.id === draft.addressId;
    return column.id === draft.geometryId;
  });

  return (
    <div
      data-sheet-geo-pane=""
      role="dialog"
      aria-label="Geospatial data"
      className="absolute top-2 right-2 z-40 w-[280px] rounded-md border border-zinc-200 bg-white p-2.5 shadow-lg"
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="text-[12px] font-semibold text-zinc-900">Geospatial data</p>
        <button
          type="button"
          aria-label="Close"
          onClick={onClose}
          className="inline-flex size-5 items-center justify-center rounded text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
        >
          <X className="size-3.5" strokeWidth={1.75} />
        </button>
      </div>
      <div className="mb-2 flex gap-1">
        {MODES.map((mode) => (
          <button
            key={mode.id}
            type="button"
            aria-pressed={draft.mode === mode.id}
            onClick={() => onDraft({ ...draft, mode: mode.id })}
            className={`h-6 flex-1 rounded px-1 text-[10px] font-semibold ${
              draft.mode === mode.id
                ? "bg-zinc-900 text-white"
                : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200"
            }`}
          >
            {mode.label}
          </button>
        ))}
      </div>
      <div className="flex flex-col gap-1.5">
        {draft.mode === "coordinates" ? (
          <>
            <ColumnPick
              label="Latitude"
              value={draft.latId}
              columns={columns}
              onChange={(latId) => onDraft({ ...draft, latId })}
            />
            <ColumnPick
              label="Longitude"
              value={draft.lonId}
              columns={columns}
              onChange={(lonId) => onDraft({ ...draft, lonId })}
            />
          </>
        ) : null}
        {draft.mode === "address" ? (
          <ColumnPick
            label="Address"
            value={draft.addressId}
            columns={columns}
            onChange={(addressId) => onDraft({ ...draft, addressId })}
          />
        ) : null}
        {draft.mode === "geometry" ? (
          <ColumnPick
            label="Geometry"
            value={draft.geometryId}
            columns={columns}
            onChange={(geometryId) => onDraft({ ...draft, geometryId })}
          />
        ) : null}
      </div>
      <p className="mt-2 text-[10px] leading-snug text-zinc-500">
        {placed.length
          ? `Now ${placed.map((column) => `${column.letter} (${column.label})`).join(" and ")}. These columns stay on the far right, and the letters update when a column is added.`
          : "Choose the columns. They move to the far right, and the letters update when a column is added."}
      </p>
      {report.swapped ? (
        <p className="mt-1.5 text-[10px] font-semibold leading-snug text-amber-800">
          These look swapped. Latitude should be within −90 to 90.
        </p>
      ) : null}
      {report.ready && report.checkedCells === 0 ? (
        <p className="mt-1.5 text-[10px] leading-snug text-amber-800">
          No values to check in these columns yet.
        </p>
      ) : null}
      {report.ready && report.checkedCells > 0 && report.issues.length === 0 ? (
        <p className="mt-1.5 text-[10px] leading-snug text-zinc-600">
          {report.validCells.toLocaleString("en-US")} cells look valid.
        </p>
      ) : null}
      {report.issues.length > 0 ? (
        <ul className="mt-1.5 max-h-28 overflow-auto rounded border border-amber-100 bg-amber-50/80">
          {report.issues.map((issue) => (
            <li
              key={`${issue.rowId}:${issue.fieldId}:${issue.detail}`}
              className="border-b border-amber-100 px-1.5 py-1 text-[10px] leading-snug text-amber-950 last:border-0"
            >
              <span className="font-semibold tabular-nums">
                {issue.letter}
                {issue.rowNumber}
              </span>{" "}
              {issue.detail}
            </li>
          ))}
          {report.hiddenIssues > 0 ? (
            <li className="px-1.5 py-1 text-[10px] text-amber-800">
              {report.hiddenIssues.toLocaleString("en-US")} more
            </li>
          ) : null}
        </ul>
      ) : null}
      <div className="mt-2 flex gap-1">
        <button
          type="button"
          disabled={!report.ready}
          onClick={onContinue}
          className="h-6 flex-1 rounded bg-[var(--accent)] text-[10px] font-semibold text-white disabled:opacity-40"
        >
          Continue anyway
        </button>
        <button
          type="button"
          disabled={!report.issues.length}
          onClick={onShowCells}
          className="h-6 flex-1 rounded border border-zinc-200 text-[10px] font-semibold text-zinc-700 hover:bg-zinc-50 disabled:opacity-40"
        >
          Show cells
        </button>
      </div>
      {canClear ? (
        <button
          type="button"
          onClick={onClear}
          className="mt-1.5 h-6 w-full rounded text-[10px] font-semibold text-zinc-500 hover:bg-zinc-50 hover:text-zinc-800"
        >
          Clear geospatial role
        </button>
      ) : null}
    </div>
  );
}
