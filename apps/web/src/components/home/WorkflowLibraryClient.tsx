"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  Download,
  ExternalLink,
  GitBranch,
  Loader2,
  MapPinned,
  Trash2,
} from "lucide-react";

import { HomeTableSpinner } from "@/components/home/HomeChrome";
import { OpeningProjectOverlay } from "@/components/home/OpeningProjectOverlay";
import { useHomeOpeningLock } from "@/components/home/useHomeOpeningLock";
import {
  hydrateWorkflowLibraryFromServer,
  listWorkflowLibrary,
  pruneWorkflowLibraryOrphans,
  removeWorkflowFromLibrary,
  versionsForWorkflow,
  type WorkflowFileVersion,
  type WorkflowLibraryEntry,
} from "@/lib/workflow-library";
import {
  downloadCachedSummaryCsv,
  getWorkflowFramePackageCache,
  publishCachedWorkflowMapsAsCollection,
  type WorkflowFramePackageCache,
} from "@/lib/workflow-publish-collection";

export function WorkflowLibraryClient() {
  const router = useRouter();
  const openLock = useHomeOpeningLock();
  const [entries, setEntries] = useState<WorkflowLibraryEntry[]>([]);
  const [versionsByWorkflow, setVersionsByWorkflow] = useState<
    Record<string, WorkflowFileVersion[]>
  >({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      await hydrateWorkflowLibraryFromServer();
      try {
        const [activeRes, archivedRes, libraryRes] = await Promise.all([
          fetch("/api/projects"),
          fetch("/api/projects?archived=true"),
          fetch("/api/workflows/library", { cache: "no-store" }),
        ]);
        if (activeRes.ok && archivedRes.ok && libraryRes.ok) {
          const ids = new Set<string>();
          for (const res of [activeRes, archivedRes]) {
            const data = (await res.json()) as { id: string }[];
            if (Array.isArray(data)) {
              for (const p of data) {
                if (p?.id) ids.add(p.id);
              }
            }
          }
          const libraryRows = (await libraryRes.json()) as {
            workflowId?: string;
          }[];
          const personalIds = new Set<string>();
          if (Array.isArray(libraryRows)) {
            for (const row of libraryRows) {
              if (row?.workflowId) personalIds.add(row.workflowId);
            }
          }
          if (!cancelled) {
            setEntries(
              pruneWorkflowLibraryOrphans(ids, personalIds).filter(
                (entry) => entry.format !== "storymap",
              ),
            );
            const filesRes = await fetch("/api/exports/library?type=file");
            if (filesRes.ok) {
              const filesBody = (await filesRes.json()) as {
                files?: {
                  id: string;
                  filename: string;
                  createdAt?: string;
                  metadata?: Record<string, unknown>;
                }[];
              };
              const files = Array.isArray(filesBody.files) ? filesBody.files : [];
              const byId: Record<string, WorkflowFileVersion[]> = {};
              for (const entry of pruneWorkflowLibraryOrphans(ids, personalIds)) {
                byId[entry.workflowId] = versionsForWorkflow(
                  files,
                  entry.workflowId,
                );
              }
              setVersionsByWorkflow(byId);
            }
            setLoading(false);
            return;
          }
        }
      } catch {
        /* fall through */
      }
      if (!cancelled) {
        setEntries(
          listWorkflowLibrary().filter((entry) => entry.format !== "storymap"),
        );
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (loading) {
    return <HomeTableSpinner />;
  }

  if (!entries.length) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-20 text-center">
        <GitBranch className="size-8 text-zinc-300" strokeWidth={1.5} />
        <div className="text-sm font-medium text-zinc-800">No Workflows Yet</div>
        <p className="max-w-sm text-[12px] text-zinc-500">
          Open a project, open a Design tab, and choose Workflow in its
          toolbar to repeat that design for other study areas.
        </p>
      </div>
    );
  }

  function packageFor(entry: WorkflowLibraryEntry): WorkflowFramePackageCache | null {
    if (entry.format !== "frame") return null;
    return getWorkflowFramePackageCache(entry.workflowId);
  }

  async function onSummaryCsv(entry: WorkflowLibraryEntry) {
    const cache = packageFor(entry);
    if (!cache?.summaryCsv) {
      setNote(
        "Prepare & Preview this Frame Workflow in the project first, then Summary CSV will be available here.",
      );
      return;
    }
    const ok = downloadCachedSummaryCsv(cache);
    setNote(ok ? `Downloaded summary for “${entry.name}”.` : "CSV download failed.");
  }

  async function onPublishCollection(entry: WorkflowLibraryEntry) {
    const cache = packageFor(entry);
    if (!cache?.mapItems?.length) {
      setNote(
        cache?.mapCount === 0
          ? "This Frame recipe has no map embeds — add a map to the Design, Prepare again, then publish."
          : "Prepare & Preview this Frame Workflow in the project first (with map embeds), then Publish maps here.",
      );
      return;
    }
    if (
      !window.confirm(
        `Publish ${cache.mapItems.length} map(s) from “${entry.name}” as a Collection?`,
      )
    ) {
      return;
    }
    setBusyId(entry.workflowId);
    setNote(null);
    try {
      const result = await publishCachedWorkflowMapsAsCollection(cache);
      setNote(
        `Published ${result.mapCount} map(s) → “${result.title}”. Manage under Home → Exports → Collections.`,
      );
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Publish Collection failed.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="no-scrollbar space-y-2 overflow-y-auto p-4">
      <OpeningProjectOverlay
        name={openLock.name}
        onCancel={openLock.clear}
      />
      {note ? (
        <p className="rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-[11px] text-zinc-600">
          {note}
        </p>
      ) : null}
      {entries.map((e) => {
        const cache = packageFor(e);
        const frame = e.format === "frame";
        const busy = busyId === e.workflowId;
        const versions = versionsByWorkflow[e.workflowId] || [];
        return (
          <div
            key={e.workflowId}
            className="space-y-2 rounded-lg border border-zinc-200 bg-white px-3 py-2.5"
          >
          <div className="flex flex-wrap items-center gap-2">
            <GitBranch
              className="size-4 shrink-0 text-[var(--accent)]"
              strokeWidth={1.75}
            />
            <div className="min-w-0 flex-1 basis-40">
              <div className="truncate text-[13px] font-medium text-zinc-900">
                {e.name}
              </div>
              <div className="truncate text-[11px] text-zinc-500">
                {e.projectName} · {formatLabel(e.format)} · {titleStatus(e.status)}
                {e.lastRunAt
                  ? ` · Last Run ${titleStatus(e.lastRunStatus || "")}`
                  : ""}
                {cache?.preparedAt
                  ? ` · Package ready`
                  : frame
                    ? ""
                    : ""}
              </div>
            </div>
            <StatusChip status={e.lastRunStatus || e.status} />
            <button
              type="button"
              disabled={openLock.locked}
              onClick={() => {
                if (openLock.locked) return;
                openLock.start(e.projectName, e.projectId);
                router.push(
                  `/project/${e.projectId}?workflow=${e.workflowId}`,
                );
              }}
              className="inline-flex items-center gap-1 rounded-md border border-zinc-200 px-2 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-40"
              title="Open In Project"
            >
              <ExternalLink className="size-3" />
              Open
            </button>
            {frame ? (
              <>
                <button
                  type="button"
                  disabled={busy}
                  className="inline-flex items-center gap-1 rounded-md border border-zinc-200 px-2 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-40"
                  title={
                    cache?.summaryCsv
                      ? "Download last prepared summary CSV"
                      : "Prepare & Preview in project first"
                  }
                  onClick={() => void onSummaryCsv(e)}
                >
                  <Download className="size-3" />
                  CSV
                </button>
                <button
                  type="button"
                  disabled={busy}
                  className="inline-flex items-center gap-1 rounded-md border border-zinc-200 px-2 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-40"
                  title={
                    cache?.mapItems?.length
                      ? `Publish ${cache.mapItems.length} map(s) as a Collection`
                      : "Prepare & Preview in project first (Frame with map embeds)"
                  }
                  onClick={() => void onPublishCollection(e)}
                >
                  {busy ? (
                    <Loader2 className="size-3 animate-spin" />
                  ) : (
                    <MapPinned className="size-3" />
                  )}
                  Publish maps
                </button>
              </>
            ) : null}
            <button
              type="button"
              className="inline-flex items-center gap-1 rounded-md border border-zinc-200 px-2 py-1 text-[11px] text-zinc-500 hover:bg-red-50 hover:text-red-600"
              title="Remove From Library"
              onClick={() => {
                if (
                  !window.confirm(
                    "Remove this Workflow from your library? It will not reappear unless you Create Workflow again from the project.",
                  )
                )
                  return;
                removeWorkflowFromLibrary(e.workflowId);
                setEntries(listWorkflowLibrary());
              }}
            >
              <Trash2 className="size-3" />
            </button>
          </div>
            {frame && versions.length ? (
              <ul className="space-y-1 border-t border-zinc-100 pt-2">
                {versions.slice(0, 8).map((version) => (
                  <li
                    key={version.id}
                    className="flex items-center justify-between gap-2 text-[11px] text-zinc-600"
                  >
                    <span className="min-w-0 truncate">
                      {version.filename}
                      {version.createdAt
                        ? ` · ${new Date(version.createdAt).toLocaleString()}`
                        : ""}
                    </span>
                    <a
                      href={`/api/exports/files/${version.id}/download`}
                      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-zinc-200 px-1.5 py-0.5 font-medium text-zinc-700 hover:bg-zinc-50"
                    >
                      <Download className="size-3" />
                      ZIP
                    </a>
                  </li>
                ))}
              </ul>
            ) : frame ? (
              <p className="border-t border-zinc-100 pt-2 text-[11px] text-zinc-400">
                Export a ZIP from the project to keep a redownloadable version
                here.
              </p>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function formatLabel(format: string) {
  if (format === "docs") return "Docs";
  if (format === "presentation") return "Presentation";
  return "Frame";
}

function titleStatus(s: string) {
  if (!s) return "—";
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function StatusChip({ status }: { status: string }) {
  const s = (status || "").toLowerCase();
  const cls =
    s === "succeeded" || s === "ready"
      ? "bg-emerald-50 text-emerald-700"
      : s === "failed"
        ? "bg-red-50 text-red-700"
        : s === "running" || s === "queued"
          ? "bg-amber-50 text-amber-800"
          : "bg-zinc-100 text-zinc-600";
  return (
    <span
      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${cls}`}
    >
      {titleStatus(status || "draft")}
    </span>
  );
}
