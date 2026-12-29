"use client";

import { Table2 } from "lucide-react";

import { formatAnalysisCompletedAt } from "@/lib/analysis-run";
import type { AnalysisPanel } from "@/lib/workspace-board";

function formatCount(value: number): string {
  return Number.isFinite(value) ? value.toLocaleString() : "0";
}

function matchedCount(panel: AnalysisPanel, layerCount: number | null): number | null {
  if (typeof layerCount === "number" && layerCount >= 0) return layerCount;
  const count = panel.run?.matchedCount;
  if (count == null) return panel.status === "running" ? null : 0;
  return count;
}

/**
 * Side of an analysis block. One fixed column: how many features went in,
 * and how many of those were kept.
 */
export function AnalysisBlockSide({
  panel,
  layerCount = null,
  runPercent = null,
  onOpenTable,
}: {
  panel: AnalysisPanel;
  /** Stored rows on the result layer. This is the exact leftover count. */
  layerCount?: number | null;
  /** Set while the run is still open. The layer is not on the block yet. */
  runPercent?: number | null;
  onOpenTable: (layerId: string) => void;
}) {
  const run = panel.run ?? {
    outcome: "empty" as const,
    innerCount: 0,
    boundaryCount: 0,
    matchedCount: null,
    matchedComplete: true,
    summary: "",
    detail: "",
  };
  const kept = matchedCount(panel, layerCount);
  const inner = Math.max(0, run.innerCount || 0);
  const running = panel.status === "running" || runPercent != null;
  const percent = Math.max(0, Math.min(100, runPercent ?? 0));
  const share =
    inner > 0 && kept != null
      ? Math.max(kept > 0 ? 3 : 0, Math.min(100, (kept / inner) * 100))
      : 0;
  const tableReady = Boolean(panel.resultLayerId);

  return (
    <div className="flex h-full w-[240px] shrink-0 flex-col border-l border-zinc-200 bg-white px-3.5 py-3.5">
      <div className="min-h-0 flex-1">
        {running ? (
          <>
            <p className="text-[13px] text-zinc-500">Processing</p>
            <p className="mt-1 text-[22px] font-semibold tabular-nums tracking-tight text-zinc-900">
              {percent}%
            </p>
            <div className="mt-3.5 h-2 overflow-hidden rounded-full bg-zinc-100" aria-hidden>
              <div
                className="h-full rounded-full bg-zinc-900"
                style={{ width: `${percent}%` }}
              />
            </div>
          </>
        ) : (
          <>
            {panel.completedAt ? (
              <p className="text-[12px] leading-snug text-zinc-500">
                {formatAnalysisCompletedAt(panel.completedAt)}
              </p>
            ) : null}
            <p className="mt-3 line-clamp-2 text-[13px] leading-snug text-zinc-500" title={panel.titleA}>
              {panel.titleA}
            </p>
            <p className="mt-0.5 text-[22px] font-semibold tabular-nums tracking-tight text-zinc-900">
              {formatCount(inner)}
            </p>
            <div className="mt-3.5 h-2 overflow-hidden rounded-full bg-zinc-100" aria-hidden>
              <div
                className="h-full rounded-full bg-zinc-900"
                style={{ width: `${share}%` }}
              />
            </div>
            <p className="mt-2.5 text-[22px] font-semibold tabular-nums tracking-tight text-zinc-900">
              {formatCount(kept ?? 0)}
            </p>
            <p className="text-[13px] text-zinc-500">matched</p>
          </>
        )}
      </div>
      <button
        type="button"
        data-interactive
        disabled={!tableReady}
        onClick={(event) => {
          event.stopPropagation();
          if (!tableReady) return;
          onOpenTable(panel.resultLayerId);
        }}
        className={`mt-3 inline-flex h-9 items-center gap-2 self-start rounded-md border border-zinc-200 bg-white px-3 text-[13px] font-medium text-zinc-900 ${
          tableReady
            ? "cursor-pointer hover:bg-zinc-50"
            : "pointer-events-none opacity-40"
        }`}
      >
        <Table2 className="size-4" strokeWidth={1.75} />
        Attribute Table
      </button>
    </div>
  );
}
