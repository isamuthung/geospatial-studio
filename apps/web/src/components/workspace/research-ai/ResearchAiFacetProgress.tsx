"use client";

import type { ResearchFacetProgress } from "@/lib/research-ai/web-collect";
import { titleCaseHeading } from "@/lib/title-case";

function pipClass(status: ResearchFacetProgress["status"]) {
  if (status === "done") {
    return "bg-[var(--accent)]";
  }
  if (status === "error") {
    return "bg-zinc-300";
  }
  if (status === "pending") {
    return "bg-[var(--accent)]/35";
  }
  return "bg-[var(--accent)]";
}

/** Compact live research plan — small solid pips, no halo. */
export function ResearchAiFacetProgress({
  facets,
}: {
  facets: ResearchFacetProgress[];
  statusLabel?: string;
}) {
  if (!facets.length) return null;
  return (
    <div className="research-ai-assistant-enter rounded-lg border border-zinc-200 bg-zinc-50/80 px-2 py-1.5">
      <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
        Research questions
      </div>
      <ol className="flex flex-col gap-1">
        {facets.map((f) => {
          return (
            <li key={f.id} className="flex min-w-0 items-center gap-2">
              <span
                className="inline-flex size-2.5 shrink-0 items-center justify-center overflow-hidden"
                aria-hidden
              >
                <span
                  className={`block size-1 rounded-full shadow-none ${pipClass(f.status)}`}
                />
              </span>
              <span className="min-w-0 flex-1 truncate text-[11px] text-zinc-800">
                {titleCaseHeading(f.query)}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
