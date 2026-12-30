"use client";

/** On-map legend overlays for the live map view (bivariate matrix or class list). */

import { ChevronLeft, ChevronRight } from "lucide-react";
import type { PointerEvent, WheelEvent } from "react";
import { SizeLegendRows } from "@/components/map/SizeLegendRows";
import type { SizeLegendRow } from "@/lib/point-size-by-value";

export type MapLegendPager = {
  index: number;
  total: number;
  layerTitle?: string;
  onPrev: () => void;
  onNext: () => void;
};

const LEGEND_BOX =
  "pointer-events-auto absolute bottom-[3.25rem] left-2 z-10 rounded-md border border-zinc-200/90 bg-white/95 shadow-md";

function trapMapGestures(e: WheelEvent | PointerEvent) {
  e.stopPropagation();
}

function LegendPagerBar({ pager }: { pager: MapLegendPager }) {
  if (pager.total <= 1) return null;
  return (
    <div className="pointer-events-auto mb-1.5 flex items-center gap-0.5">
      <button
        type="button"
        title="Previous legend"
        aria-label="Previous legend"
        onClick={(e) => {
          e.stopPropagation();
          pager.onPrev();
        }}
        className="flex size-5 shrink-0 items-center justify-center rounded text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-800"
      >
        <ChevronLeft className="size-3.5" strokeWidth={2} />
      </button>
      <div className="min-w-0 flex-1 truncate text-center text-[8px] font-medium text-zinc-500">
        <span className="tabular-nums">
          {pager.index + 1}/{pager.total}
        </span>
        {pager.layerTitle ? (
          <span className="text-zinc-400"> · {pager.layerTitle}</span>
        ) : null}
      </div>
      <button
        type="button"
        title="Next legend"
        aria-label="Next legend"
        onClick={(e) => {
          e.stopPropagation();
          pager.onNext();
        }}
        className="flex size-5 shrink-0 items-center justify-center rounded text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-800"
      >
        <ChevronRight className="size-3.5" strokeWidth={2} />
      </button>
    </div>
  );
}

export function BivariateMapLegend({
  fieldX,
  fieldY,
  classesX,
  classesY,
  colors,
  title,
  visible,
  pager,
  className,
}: {
  fieldX: string;
  fieldY: string;
  classesX: number;
  classesY: number;
  colors: string[];
  title?: string;
  visible: boolean;
  pager?: MapLegendPager | null;
  className?: string;
}) {
  if (!visible) return null;
  const cell = 14;
  const label = title?.trim() || "";

  return (
    <div
      className={`${LEGEND_BOX} max-w-[min(220px,calc(100%-1rem))] p-2 ${className || ""}`}
      onWheel={trapMapGestures}
      onPointerDown={trapMapGestures}
    >
      {pager ? <LegendPagerBar pager={pager} /> : null}
      {label ? (
        <p
          className="mb-1.5 truncate text-[9px] font-semibold text-zinc-700"
          title={label}
        >
          {label}
        </p>
      ) : null}
      <div className="flex items-stretch gap-1.5">
        <div
          className="flex w-3.5 shrink-0 flex-col items-center justify-between py-0.5"
          title={`${fieldY} increases upward`}
        >
          <span className="text-[8px] leading-none text-zinc-400" aria-hidden>
            ↑
          </span>
          <span
            className="max-h-[44px] overflow-hidden text-[7px] leading-tight text-zinc-500"
            style={{
              writingMode: "vertical-rl",
              textOrientation: "mixed",
              transform: "rotate(180deg)",
            }}
          >
            {shortField(fieldY, 14)}
          </span>
        </div>
        <div className="min-w-0">
          <div
            className="grid gap-px"
            style={{
              gridTemplateColumns: `repeat(${classesX}, ${cell}px)`,
              gridTemplateRows: `repeat(${classesY}, ${cell}px)`,
            }}
          >
            {Array.from({ length: classesY }, (_, yi) =>
              Array.from({ length: classesX }, (_, xi) => {
                const y = classesY - 1 - yi;
                const idx = y * classesX + xi;
                return (
                  <div
                    key={`${xi}-${yi}`}
                    style={{
                      width: cell,
                      height: cell,
                      background: colors[idx] || "#ccc",
                    }}
                  />
                );
              }),
            )}
          </div>
          <div
            className="mt-1 flex items-center gap-1 text-[7px] text-zinc-500"
            title={`${fieldX} increases right`}
          >
            <span className="shrink-0">Low</span>
            <span className="min-w-0 flex-1 truncate text-center text-zinc-400">
              {shortField(fieldX, 16)}
            </span>
            <span className="shrink-0" aria-hidden>
              →
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

export function ClassListMapLegend({
  title,
  items,
  sizes,
  sizesTitle,
  visible,
  pager,
  className,
}: {
  title?: string;
  items: { color: string; label: string }[];
  sizes?: SizeLegendRow[];
  sizesTitle?: string;
  visible: boolean;
  pager?: MapLegendPager | null;
  className?: string;
}) {
  if (!visible || !items.length) return null;
  return (
    <div
      className={`${LEGEND_BOX} max-w-[min(200px,calc(100%-1rem))] px-2 py-1.5 ${className || ""}`}
      onWheel={trapMapGestures}
      onPointerDown={trapMapGestures}
    >
      {pager ? <LegendPagerBar pager={pager} /> : null}
      {title ? (
        <p
          className="mb-1 truncate text-[9px] font-semibold text-zinc-700"
          title={title}
        >
          {title}
        </p>
      ) : null}
      <div
        className={`no-scrollbar overflow-y-auto overscroll-contain ${sizes ? "max-h-80" : "max-h-44"}`}
      >
      <ul className="space-y-0.5">
        {items.map((it, i) => (
          <li key={`${it.label}-${i}`} className="flex items-center gap-1.5">
            <span
              className="size-2.5 shrink-0 rounded-sm ring-1 ring-zinc-200/80"
              style={{ background: it.color }}
            />
            <span className="min-w-0 truncate text-[9px] text-zinc-600">
              {it.label}
            </span>
          </li>
        ))}
      </ul>
      <SizeLegendRows title={sizesTitle} rows={sizes} fontSize={9} />
      </div>
    </div>
  );
}

function shortField(name: string, max = 14): string {
  const t = (name || "").trim();
  if (!t) return "—";
  if (t.length <= max) return t;
  return `${t.slice(0, Math.max(1, max - 1))}…`;
}
