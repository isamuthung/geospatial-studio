"use client";

import type { PrivateIngestJobStatus } from "@/components/catalog/AddSourceFlow";
import { titleCaseIngestMessage } from "@/lib/catalog-types";

type Notice = {
  kind: "success" | "error";
  text: string;
};

type Props = {
  job: PrivateIngestJobStatus | null;
  notice?: Notice | null;
  waitingCount?: number;
  onDismissNotice?: () => void;
  onDismissJobError?: () => void;
  onRefresh?: () => void;
  refreshing?: boolean;
  /** Replaces the heartbeat clock after Refresh. */
  refreshNote?: string | null;
};

/**
 * Single Private Catalog status strip: percent + last updated, or a notice.
 */
export function PrivateIngestStatusStrip({
  job,
  notice = null,
  waitingCount = 0,
  onDismissNotice,
  onDismissJobError,
  onRefresh,
  refreshing = false,
  refreshNote = null,
}: Props) {
  if (job?.active) {
    const stopping = Boolean(job.stopping);
    const percent =
      typeof job.percent === "number" ? `${Math.round(job.percent)}%` : null;
    const cue = refreshNote
      ? [percent, refreshNote].filter(Boolean).join(" · ")
      : job.label ||
        (stopping ? "Stopping" : percent || "Ingesting");
    return (
      <div className="mb-2 flex items-center gap-2 rounded-md border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-xs text-sky-950">
        <span className="inline-block size-3 shrink-0 animate-spin rounded-full border-2 border-sky-300 border-t-sky-700" />
        <p className="min-w-0 flex-1 truncate font-medium tabular-nums">
          {cue}
        </p>
        <div className="flex shrink-0 items-center gap-1">
          {onRefresh ? (
            <button
              type="button"
              className="rounded border border-sky-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-sky-900 hover:bg-sky-100 disabled:opacity-40"
              disabled={stopping || refreshing}
              onClick={() => onRefresh()}
            >
              {refreshing ? "Checking" : "Refresh"}
            </button>
          ) : null}
          <button
            type="button"
            className="rounded border border-sky-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-sky-900 hover:bg-sky-100 disabled:opacity-40"
            disabled={stopping}
            onClick={() => job.cancel()}
          >
            {stopping ? "Stopping" : "Cancel"}
          </button>
          {waitingCount > 0 && job.stopAll ? (
            <button
              type="button"
              className="rounded border border-sky-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-sky-900 hover:bg-sky-100 disabled:opacity-40"
              disabled={stopping}
              onClick={() => job.stopAll?.()}
            >
              Stop Queue
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  if (job?.error) {
    return (
      <div className="mb-2 flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs text-red-800">
        <div className="min-w-0 flex-1">
          <p className="font-medium">
            Ingestion Failed
            {job.title ? ` · ${job.title}` : ""}
          </p>
          <p className="mt-0.5 text-[11px] leading-snug">
            {titleCaseIngestMessage(job.error)}
          </p>
        </div>
        <button
          type="button"
          className="shrink-0 text-red-600/80 hover:text-red-950"
          aria-label="Dismiss Error"
          onClick={() => onDismissJobError?.()}
        >
          ×
        </button>
      </div>
    );
  }

  if (waitingCount > 0 && !job?.error) {
    return (
      <div className="mb-2 flex items-center gap-2 rounded-md border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-xs text-sky-950">
        <span className="inline-block size-3 shrink-0 rounded-full border-2 border-sky-300" />
        <p className="min-w-0 flex-1 font-medium">
          {waitingCount}{" "}
          {waitingCount === 1
            ? "Source Waiting to Ingest"
            : "Sources Waiting to Ingest"}
        </p>
      </div>
    );
  }

  if (notice) {
    const ok = notice.kind === "success";
    return (
      <div
        className={`mb-2 flex items-start gap-2 rounded-md border px-2.5 py-1.5 text-[11px] ${
          ok
            ? "border-emerald-200 bg-emerald-50 text-emerald-900"
            : "border-red-200 bg-red-50 text-red-800"
        }`}
      >
        <p className="min-w-0 flex-1">{titleCaseIngestMessage(notice.text)}</p>
        <button
          type="button"
          className={`shrink-0 ${
            ok
              ? "text-emerald-700/80 hover:text-emerald-950"
              : "text-red-600/80 hover:text-red-950"
          }`}
          aria-label="Dismiss"
          onClick={() => onDismissNotice?.()}
        >
          ×
        </button>
      </div>
    );
  }

  return null;
}
