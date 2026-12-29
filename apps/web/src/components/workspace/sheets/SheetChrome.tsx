"use client";

import { maxOf, minOf } from "@/lib/array-stats";
import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";

export type SheetColumnWidthMode = "content" | "header" | "wide";

export type SheetSelectionStatKey =
  | "sum"
  | "avg"
  | "min"
  | "max"
  | "count"
  | "countNumbers";

export type SheetSelectionStats = {
  sum: number | null;
  avg: number | null;
  min: number | null;
  max: number | null;
  count: number;
  countNumbers: number;
};

const SELECTION_STAT_ORDER: SheetSelectionStatKey[] = [
  "sum",
  "avg",
  "min",
  "max",
  "count",
  "countNumbers",
];

const SELECTION_STAT_LABEL: Record<SheetSelectionStatKey, string> = {
  sum: "Sum",
  avg: "Avg",
  min: "Min",
  max: "Max",
  count: "Count",
  countNumbers: "Count Numbers",
};

/** Finished number: 12, 12., .5, -1,234.50, 1e-3. Incomplete "1e" stays text. */
export function parseSheetTypedNumber(raw: string): number | null {
  const t = String(raw ?? "")
    .trim()
    .replace(/,/g, "");
  if (!t) return null;
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** Commit a typed cell. Keep punctuation while editing; parse only when done. */
export function parseSheetTypedCellValue(
  raw: string,
): string | number | boolean {
  const trimmed = String(raw ?? "").trim();
  if (/^true$/i.test(trimmed)) return true;
  if (/^false$/i.test(trimmed)) return false;
  const n = parseSheetTypedNumber(raw);
  return n != null ? n : raw;
}

function parseSheetStatNumber(raw: string): number | null {
  return parseSheetTypedNumber(raw);
}

function formatSheetStatNumber(n: number | null): string {
  if (n == null || !Number.isFinite(n)) return "—";
  if (Number.isInteger(n)) return String(n);
  const abs = Math.abs(n);
  const digits = abs >= 1000 ? 2 : abs >= 1 ? 4 : 6;
  return String(Number(n.toFixed(digits)));
}

export function summarizeSheetSelectionValues(
  texts: string[],
): SheetSelectionStats | null {
  let count = 0;
  const nums: number[] = [];
  for (const text of texts) {
    const t = String(text || "").trim();
    if (!t) continue;
    count += 1;
    const n = parseSheetStatNumber(t);
    if (n != null) nums.push(n);
  }
  if (!count) return null;
  const sum = nums.length ? nums.reduce((a, b) => a + b, 0) : null;
  return {
    sum,
    avg: nums.length && sum != null ? sum / nums.length : null,
    min: nums.length ? minOf(nums) : null,
    max: nums.length ? maxOf(nums) : null,
    count,
    countNumbers: nums.length,
  };
}

export function SheetSelectionStatsChip({
  stats,
}: {
  stats: SheetSelectionStats;
}) {
  const [open, setOpen] = useState(false);
  const [pref, setPref] = useState<SheetSelectionStatKey>("sum");
  const rootRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target;
      if (t instanceof Node && rootRef.current?.contains(t)) return;
      setOpen(false);
    };
    window.addEventListener("pointerdown", onDown, true);
    return () => window.removeEventListener("pointerdown", onDown, true);
  }, [open]);
  const shown: SheetSelectionStatKey =
    (pref === "sum" || pref === "avg" || pref === "min" || pref === "max") &&
    stats.countNumbers === 0
      ? "count"
      : pref;
  const value =
    shown === "count"
      ? stats.count
      : shown === "countNumbers"
        ? stats.countNumbers
        : stats[shown];
  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        type="button"
        title="Stats"
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        className="inline-flex h-5 items-center gap-1 rounded-full bg-[#e6f4ea] px-2 text-[10px] font-medium text-[#137333] hover:bg-[#d4edda]"
      >
        <span>
          {SELECTION_STAT_LABEL[shown]}: {formatSheetStatNumber(value)}
        </span>
        <ChevronDown className="size-2.5 shrink-0" strokeWidth={2.5} />
      </button>
      {open ? (
        <div className="absolute right-0 bottom-full z-50 mb-1 min-w-[9.5rem] rounded border border-zinc-200 bg-white py-1 shadow-lg">
          {SELECTION_STAT_ORDER.map((key) => {
            const n =
              key === "count"
                ? stats.count
                : key === "countNumbers"
                  ? stats.countNumbers
                  : stats[key];
            const active = key === shown;
            return (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setPref(key);
                  setOpen(false);
                }}
                className={`flex w-full items-center justify-between gap-4 px-2.5 py-1 text-left text-[11px] ${
                  active
                    ? "bg-zinc-100 text-zinc-900"
                    : "text-zinc-700 hover:bg-zinc-100"
                }`}
              >
                <span>{SELECTION_STAT_LABEL[key]}:</span>
                <span className="tabular-nums">{formatSheetStatNumber(n)}</span>
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

export const SHEET_CORNER_W = 28;
export const SHEET_SHEET_ZOOM_DEFAULT = 100;
export const SHEET_SHEET_ZOOM_MIN = 50;
export const SHEET_SHEET_ZOOM_MAX = 200;
export const SHEET_SHEET_ZOOM_STEP = 10;
export const SHEET_SHEET_ZOOM_PRESETS = [
  50, 75, 85, 100, 125, 150, 200,
] as const;

export function clampSheetZoom(n: number): number {
  return Math.min(
    SHEET_SHEET_ZOOM_MAX,
    Math.max(SHEET_SHEET_ZOOM_MIN, Math.round(n)),
  );
}

export const SHEET_COLUMN_WIDTH_MODE_LABEL: Record<
  SheetColumnWidthMode,
  string
> = {
  content: "Full content widths",
  header: "Fit to field names",
  wide: "Equal wide columns",
};
