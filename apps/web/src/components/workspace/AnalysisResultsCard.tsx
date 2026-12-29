"use client";

import { useId, useLayoutEffect, useState } from "react";
import { Sparkles } from "lucide-react";

import type { AnalysisResultsBlock } from "@/lib/workspace-board";
import { boardCardZIndex } from "@/lib/workspace-board";
import { BOARD_BLOCK_SELECTED } from "@/lib/board-viewport";

/** Default Match Within Distance colors (map symbology + Venn strokes). */
export const MATCH_ANALYSIS_COLORS = {
  onlyA: { fill: "#e11d48", stroke: "#be123c" }, // cool rose (map)
  onlyB: { fill: "#3b82f6", stroke: "#2563eb" }, // mid blue
  matched: { fill: "#8b5cf6", stroke: "#7c3aed" }, // mid purple — intersection
} as const;

/** Softer Just A fill for the Venn only (map stays stronger). */
const VENN_ONLY_A = { fill: "#fb7185", stroke: "#f43f5e" } as const;
/** Lighter matched purple for the Venn only (map stays stronger). */
const VENN_MATCHED = { fill: "#a78bfa", stroke: "#8b5cf6" } as const;

type Props = {
  block: AnalysisResultsBlock;
  selected?: boolean;
  /**
   * When true, omit the local selection ring — parent draws one outline
   * around the map + results unit.
   */
  suppressSelectionRing?: boolean;
  /**
   * Flush against the analysis map’s right edge inside a shared couple shell
   * (one container: shared border, height, collision box).
   */
  attachedToMap?: boolean;
  onSelect: (e: { shiftKey: boolean }) => void;
  onOpenSheets: () => void;
  onOpenTable?: (layerId: string) => void;
};

function formatCount(value: number): string {
  return Number.isFinite(value) ? value.toLocaleString() : "0";
}

function keptLabel(block: AnalysisResultsBlock): string {
  const run = block.run;
  if (!run) return formatCount(block.stats.matched);
  if (!run.matchedComplete) {
    const floor = run.matchedCount ?? 1000;
    return `${formatCount(floor)}+`;
  }
  if (run.matchedCount == null) return "—";
  return formatCount(run.matchedCount);
}

/** Two-circle Venn with Only A / Matched / Only B counts. */
export function MatchVennDiagram({
  titleA,
  titleB,
  onlyA,
  matched,
  onlyB,
}: {
  titleA: string;
  titleB: string;
  onlyA: number;
  matched: number;
  onlyB: number;
}) {
  const uid = useId().replace(/:/g, "");
  const clipA = `match-venn-a-${uid}`;
  // Closer centers → larger purple overlap (was 128 / 192).
  const cxA = 136;
  const cxB = 184;
  const cy = 68;
  const r = 52;
  const midX = (cxA + cxB) / 2;

  return (
    <div className="flex h-full w-full flex-col items-center justify-center">
      <svg
        viewBox="72 10 176 116"
        className="mx-auto h-auto w-[92%] max-w-[148px] overflow-hidden"
        aria-hidden
      >
        <defs>
          <clipPath id={clipA}>
            <circle cx={cxA} cy={cy} r={r} />
          </clipPath>
        </defs>
        <circle
          cx={cxA}
          cy={cy}
          r={r}
          fill={VENN_ONLY_A.fill}
          fillOpacity="0.32"
          stroke="none"
        />
        <circle
          cx={cxB}
          cy={cy}
          r={r}
          fill={MATCH_ANALYSIS_COLORS.onlyB.fill}
          fillOpacity="0.28"
          stroke="none"
        />
        <circle
          cx={cxB}
          cy={cy}
          r={r}
          fill={VENN_MATCHED.fill}
          fillOpacity="0.38"
          stroke="none"
          clipPath={`url(#${clipA})`}
        />
        <circle
          cx={cxB}
          cy={cy}
          r={r}
          fill="none"
          stroke={MATCH_ANALYSIS_COLORS.onlyB.stroke}
          strokeWidth="1.5"
        />
        <circle
          cx={cxA}
          cy={cy}
          r={r}
          fill="none"
          stroke={VENN_ONLY_A.stroke}
          strokeWidth="1.5"
        />
        <text
          x={cxA - 26}
          y="69"
          textAnchor="middle"
          className="fill-zinc-900"
          style={{ fontSize: 16, fontWeight: 700 }}
        >
          {onlyA}
        </text>
        <text
          x={midX}
          y="69"
          textAnchor="middle"
          className="fill-zinc-900"
          style={{ fontSize: 16, fontWeight: 700 }}
        >
          {matched}
        </text>
        <text
          x={cxB + 26}
          y="69"
          textAnchor="middle"
          className="fill-zinc-900"
          style={{ fontSize: 16, fontWeight: 700 }}
        >
          {onlyB}
        </text>
        <text
          x={cxA - 26}
          y="87"
          textAnchor="middle"
          className="fill-zinc-900"
          style={{ fontSize: 8.5, fontWeight: 600 }}
        >
          Just A
        </text>
        <text
          x={midX}
          y="87"
          textAnchor="middle"
          className="fill-zinc-900"
          style={{ fontSize: 8.5, fontWeight: 600 }}
        >
          Matched
        </text>
        <text
          x={cxB + 26}
          y="87"
          textAnchor="middle"
          className="fill-zinc-900"
          style={{ fontSize: 8.5, fontWeight: 600 }}
        >
          Just B
        </text>
      </svg>
      <div className="mt-1.5 flex flex-col gap-1 px-0.5 text-[8px] leading-snug text-black">
        <div className="flex min-w-0 items-start gap-1" title={titleA}>
          <span
            className="mt-[0.35em] size-1.5 shrink-0 rounded-full"
            style={{ background: VENN_ONLY_A.fill }}
            aria-hidden
          />
          <span className="min-w-0 break-words">{titleA}</span>
        </div>
        <div className="flex min-w-0 items-start gap-1" title={titleB}>
          <span
            className="mt-[0.35em] size-1.5 shrink-0 rounded-full"
            style={{ background: MATCH_ANALYSIS_COLORS.onlyB.fill }}
            aria-hidden
          />
          <span className="min-w-0 break-words">{titleB}</span>
        </div>
      </div>
    </div>
  );
}

export function AnalysisResultsCard({
  block,
  selected,
  suppressSelectionRing,
  attachedToMap,
  onSelect,
  onOpenSheets,
  onOpenTable,
}: Props) {
  const needs = block.stats.needs_review || 0;
  const [matchMapH, setMatchMapH] = useState<number | null>(null);

  // Legacy absolute attach path only — couple shell stretches via flex.
  useLayoutEffect(() => {
    if (!attachedToMap || !block.mapBlockId) {
      const t = window.setTimeout(() => setMatchMapH(null), 0);
      return () => window.clearTimeout(t);
    }
    // Shell parent uses items-stretch; skip DOM height mirroring.
    if (
      typeof document !== "undefined" &&
      document.querySelector(
        `[data-board-couple="${CSS.escape(block.mapBlockId)}"]`,
      )
    ) {
      const t = window.setTimeout(() => setMatchMapH(null), 0);
      return () => window.clearTimeout(t);
    }
    const mapId = block.mapBlockId;
    let ro: ResizeObserver | null = null;
    const id = window.setTimeout(() => {
      const sync = () => {
        const mapEl = document.querySelector(
          `[data-board-block="${CSS.escape(mapId)}"]`,
        ) as HTMLElement | null;
        if (!mapEl) return;
        const next = Math.max(40, mapEl.offsetHeight || mapEl.clientHeight);
        setMatchMapH((prev) => (prev === next ? prev : next));
      };
      sync();
      const mapEl = document.querySelector(
        `[data-board-block="${CSS.escape(mapId)}"]`,
      );
      if (mapEl && typeof ResizeObserver !== "undefined") {
        ro = new ResizeObserver(sync);
        ro.observe(mapEl);
      }
    }, 0);
    return () => {
      window.clearTimeout(id);
      ro?.disconnect();
    };
  }, [attachedToMap, block.mapBlockId]);

  const showRing = Boolean(selected) && !suppressSelectionRing;
  const inCoupleShell = Boolean(attachedToMap);
  const run = block.run;
  const cardWidth = run ? 208 : 168;

  return (
    <div
      data-board-block={block.id}
      className={`flex flex-col overflow-hidden bg-white ${
        inCoupleShell
          ? "relative shrink-0 self-stretch rounded-none border-0 shadow-none"
          : `absolute rounded-lg border shadow-sm ${
              showRing ? BOARD_BLOCK_SELECTED : "border-zinc-200"
            }`
      }`}
      style={
        inCoupleShell
          ? { width: cardWidth }
          : {
              left: block.x,
              top: block.y,
              width: cardWidth,
              height: matchMapH ?? undefined,
              zIndex: boardCardZIndex(block.z, Boolean(selected)),
            }
      }
      onClick={(e) => {
        e.stopPropagation();
        onSelect(e);
      }}
    >
      <div className="flex min-h-0 flex-1 cursor-grab flex-col gap-1.5 overflow-auto p-1.5 active:cursor-grabbing">
        {run ? (
          <>
            <p className="truncate text-[9px] font-semibold text-zinc-800" title={block.title}>
              {block.title}
            </p>
            <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-1 gap-y-0.5 text-[8px] leading-snug text-zinc-700">
              <dt className="truncate" title={block.titleA}>{block.titleA}</dt>
              <dd className="tabular-nums">{formatCount(run.innerCount)}</dd>
              <dt className="truncate" title={block.titleB}>{block.titleB}</dt>
              <dd className="tabular-nums">{formatCount(run.boundaryCount)}</dd>
              <dt>{run.resultLabel || "Kept"}</dt>
              <dd className="tabular-nums font-semibold text-zinc-900">{keptLabel(block)}</dd>
            </dl>
            <p className="text-[8px] leading-snug text-zinc-800">{run.summary}</p>
            {run.detail ? (
              <p className="text-[8px] leading-snug text-zinc-500">{run.detail}</p>
            ) : null}
            {block.matchedLayerId ? (
              <button
                type="button"
                data-interactive
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenTable?.(block.matchedLayerId);
                }}
                className="mt-auto cursor-pointer rounded border border-zinc-200 bg-white px-1 py-1.5 text-[8px] font-semibold text-zinc-800 hover:border-zinc-300 hover:bg-zinc-50"
              >
                Attribute table
              </button>
            ) : (
              <p className="mt-auto text-[8px] font-medium text-zinc-500">
                {run.outcome === "summary"
                  ? "No new layer. This card is the record."
                  : "No layer was added."}
              </p>
            )}
          </>
        ) : (
          <>
            <div className="flex shrink-0 gap-1">
              <button
                type="button"
                data-interactive
                title={
                  needs > 0
                    ? `Open in Sheets — ${needs} need review · ${block.stats.matched} pairs`
                    : `Open in Sheets — ${block.stats.matched} pairs · Matched / ${block.titleA} / ${block.titleB}`
                }
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenSheets();
                }}
                className="flex min-w-0 flex-1 cursor-pointer items-center justify-center gap-0.5 rounded border border-zinc-200 bg-white px-1 py-1.5 text-center hover:border-zinc-300 hover:bg-zinc-50"
              >
                <Sparkles
                  className="size-2.5 shrink-0 text-zinc-500"
                  strokeWidth={1.75}
                />
                <span className="min-w-0 truncate text-[8px] font-semibold leading-tight text-zinc-800">
                  Open in Sheets
                </span>
              </button>
            </div>
            <div className="flex min-h-0 flex-1 items-center justify-center">
              <MatchVennDiagram
                titleA={block.titleA}
                titleB={block.titleB}
                onlyA={block.stats.only_a}
                matched={block.stats.matched}
                onlyB={block.stats.only_b}
              />
            </div>
          </>
        )}
      </div>
    </div>
  );
}
