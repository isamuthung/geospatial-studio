"use client";

import { useState } from "react";
import { Plus, RotateCcw } from "lucide-react";

import { applyClampedMenuStyle } from "@/components/workspace/sheets/useAnchoredMenuPos";

import {
  SHEET_DEFAULT_COLOR_SWATCHES,
  addSheetCustomColor,
  loadSheetCustomColors,
  normalizeSheetHex,
} from "@/lib/sheet-color-swatches";

type Props = {
  mode: "fill" | "text";
  value?: string | null;
  top: number;
  left: number;
  onPick: (hex: string) => void;
  onReset: () => void;
};

function SwatchButton({
  name,
  hex,
  selected,
  onPick,
}: {
  name: string;
  hex: string;
  selected: boolean;
  onPick: (hex: string) => void;
}) {
  const light = hex === "#ffffff" || hex === "#e8e8ea";
  return (
    <button
      type="button"
      title={name}
      aria-label={name}
      aria-pressed={selected}
      onClick={() => onPick(hex)}
      className={`size-5 rounded-sm ${
        selected ? "ring-2 ring-violet-500 ring-offset-1" : ""
      }`}
      style={{
        backgroundColor: hex,
        boxShadow: light
          ? "inset 0 0 0 1px rgba(0,0,0,0.22)"
          : "inset 0 0 0 1px rgba(0,0,0,0.08)",
      }}
    />
  );
}

export function SheetColorPane({
  mode,
  value,
  top,
  left,
  onPick,
  onReset,
}: Props) {
  const [customOpen, setCustomOpen] = useState(false);
  const [customs, setCustoms] = useState(loadSheetCustomColors);
  const [draft, setDraft] = useState("#808080");
  const current = normalizeSheetHex(value);

  function pickCustom(hex: string) {
    const next = normalizeSheetHex(hex) || hex;
    setDraft(next);
    setCustoms(addSheetCustomColor(next));
    onPick(next);
  }

  return (
    <div
      data-sheet-color-pane=""
      role="dialog"
      aria-label={mode === "fill" ? "Fill color" : "Text color"}
      className="z-[80] w-[11.5rem] rounded border border-zinc-200 bg-white p-2 shadow-lg"
      ref={(el) => applyClampedMenuStyle(el, { top, left }, "left")}
      style={{ position: "fixed", top, left }}
    >
      <button
        type="button"
        onClick={onReset}
        className="flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left text-[11px] text-zinc-700 hover:bg-zinc-100"
      >
        <RotateCcw className="size-3 shrink-0 text-zinc-500" strokeWidth={1.75} />
        Reset
      </button>
      <div className="mt-1.5 grid grid-cols-5 justify-items-center gap-1.5 px-0.5">
        {SHEET_DEFAULT_COLOR_SWATCHES.map((swatch) => (
          <SwatchButton
            key={`${swatch.name}-${swatch.hex}`}
            name={swatch.name}
            hex={swatch.hex}
            selected={current === swatch.hex.toLowerCase()}
            onPick={onPick}
          />
        ))}
      </div>
      <button
        type="button"
        aria-expanded={customOpen}
        onClick={() => setCustomOpen((open) => !open)}
        className="mt-2 flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left text-[11px] text-zinc-700 hover:bg-zinc-100"
      >
        <Plus className="size-3 shrink-0 text-zinc-500" strokeWidth={1.75} />
        Custom
      </button>
      {customOpen ? (
        <div className="mt-1 flex items-center gap-1.5 px-1.5">
          <input
            type="color"
            aria-label="Custom color"
            value={draft}
            onChange={(e) => pickCustom(e.target.value)}
            className="h-6 w-7 cursor-pointer appearance-none rounded-sm border border-zinc-200 bg-transparent p-0 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-sm [&::-webkit-color-swatch]:border-none"
          />
          <span className="truncate text-[10px] tabular-nums text-zinc-500">
            {draft}
          </span>
        </div>
      ) : null}
      {customs.length ? (
        <div className="mt-1.5 grid grid-cols-5 justify-items-center gap-1.5 px-0.5">
          {customs.map((hex) => (
            <SwatchButton
              key={hex}
              name={hex}
              hex={hex}
              selected={current === hex}
              onPick={onPick}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}
