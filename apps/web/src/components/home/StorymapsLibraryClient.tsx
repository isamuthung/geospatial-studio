"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ExternalLink, Eye, Loader2, MapIcon, Pencil } from "lucide-react";

import { EmptyState } from "@/components/home/HomeChrome";
import type { ExportsStorymapTab } from "@/lib/exports-library-nav";
import { exportKindTone } from "@/lib/export-kind-tones";

type UnpublishedRow = {
  projectId: string;
  projectName: string;
  tabId: string;
  tabTitle: string;
  title: string;
  slug: string;
  updatedAt?: string | null;
  published: boolean;
};

type PublishedRow = {
  slug: string;
  title: string;
  visibility: string;
  publishedAt: string;
  projectId?: string | null;
  projectName?: string | null;
};

type Library = {
  drafts: UnpublishedRow[];
  published: PublishedRow[];
};

export function StorymapsLibraryClient({
  tab,
  onPreview,
  onEdit,
}: {
  tab: ExportsStorymapTab;
  onPreview?: (row: UnpublishedRow) => void;
  onEdit?: (row: UnpublishedRow) => void;
}) {
  const [data, setData] = useState<Library | null>(null);
  const [error, setError] = useState<string | null>(null);
  const isUnpublished = tab === "unpublished";

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/storymaps/library");
        const body = await res.json().catch(() => null);
        if (!res.ok) {
          if (!cancelled) {
            setData({ drafts: [], published: [] });
            setError(
              typeof body?.detail === "string"
                ? body.detail
                : "Could not load Storymaps",
            );
          }
          return;
        }
        if (!cancelled) {
          setData({
            drafts: Array.isArray(body?.drafts) ? body.drafts : [],
            published: Array.isArray(body?.published) ? body.published : [],
          });
          setError(null);
        }
      } catch {
        if (!cancelled) {
          setData({ drafts: [], published: [] });
          setError("Could not load Storymaps");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (data === null) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-20 text-center">
        <Loader2
          className="size-6 animate-spin text-[var(--accent)]"
          strokeWidth={1.75}
        />
        <div className="text-sm font-medium text-zinc-800">
          Loading Storymaps…
        </div>
      </div>
    );
  }

  const rows = isUnpublished ? data.drafts : data.published;

  if (error) {
    return (
      <p className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
        {error}
      </p>
    );
  }

  if (!rows.length) {
    return (
      <EmptyState
        title={
          isUnpublished
            ? "No unpublished Storymaps — create a Design · Storymap in a project"
            : "No published Storymaps yet — open a Storymap and click Publish"
        }
        actionLabel="Open Projects"
        actionHref="/home"
      />
    );
  }

  return (
    <div className="no-scrollbar space-y-2 overflow-y-auto">
      <p className="px-0.5 text-[11px] leading-relaxed text-zinc-500">
        {isUnpublished
          ? "Unpublished Storymaps are Design tabs in your projects. Work is saved automatically — open any time to continue. Publish hosts a shareable page at /s/{slug}; you can unpublish later from the editor."
          : "Published Storymaps are live at /s/{slug}. Open the project to edit; republish to refresh the hosted page."}
      </p>
      <ul className="divide-y divide-zinc-100 rounded-lg border border-zinc-200 bg-white">
        {isUnpublished
          ? data.drafts.map((r) => (
              <li
                key={`${r.projectId}:${r.tabId}`}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
              >
                <div className="flex min-w-0 items-start gap-2.5">
                  <span
                    className={`mt-0.5 flex size-7 shrink-0 items-center justify-center rounded border ${exportKindTone("storymap").well}`}
                  >
                    <MapIcon className="size-3.5" strokeWidth={1.75} />
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-[13px] font-medium text-zinc-900">
                      {r.title}
                    </div>
                    <p className="truncate text-[11px] text-zinc-400">
                      {r.projectName}
                      {r.tabTitle ? ` · ${r.tabTitle}` : ""}
                      {r.updatedAt
                        ? ` · Updated ${new Date(r.updatedAt).toLocaleDateString()}`
                        : ""}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onPreview?.(r)}
                    className="inline-flex items-center gap-1 rounded-md border border-zinc-200 px-2 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50"
                  >
                    <Eye className="size-3" />
                    Preview
                  </button>
                  <button
                    type="button"
                    onClick={() => onEdit?.(r)}
                    className="inline-flex items-center gap-1 rounded-md border border-zinc-900 bg-zinc-900 px-2 py-1 text-[11px] font-medium text-white hover:bg-zinc-800"
                  >
                    <Pencil className="size-3" />
                    Edit
                  </button>
                </div>
              </li>
            ))
          : data.published.map((r) => (
              <li
                key={r.slug}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
              >
                <div className="flex min-w-0 items-start gap-2.5">
                  <span
                    className={`mt-0.5 flex size-7 shrink-0 items-center justify-center rounded border ${exportKindTone("storymap").well}`}
                  >
                    <MapIcon className="size-3.5" strokeWidth={1.75} />
                  </span>
                  <div className="min-w-0">
                    <Link
                      href={`/s/${r.slug}`}
                      className="truncate text-[13px] font-medium text-zinc-900 hover:underline"
                    >
                      {r.title}
                    </Link>
                    <p className="truncate text-[11px] text-zinc-400">
                      {r.visibility}
                      {r.projectName ? ` · ${r.projectName}` : ""}
                      {` · ${new Date(r.publishedAt).toLocaleDateString()}`}
                      {` · /s/${r.slug}`}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <Link
                    href={`/s/${r.slug}`}
                    className="rounded-md border border-zinc-200 px-2 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50"
                  >
                    View
                  </Link>
                  {r.projectId ? (
                    <Link
                      href={`/project/${r.projectId}`}
                      className="inline-flex items-center gap-1 rounded-md border border-zinc-200 px-2 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50"
                    >
                      <ExternalLink className="size-3" />
                      Open
                    </Link>
                  ) : null}
                </div>
              </li>
            ))}
      </ul>
    </div>
  );
}
