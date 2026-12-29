"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  ChevronDown,
  Download,
  Eye,
  Loader2,
  Pencil,
  Presentation,
  X,
} from "lucide-react";
import dynamic from "next/dynamic";

import type { HomeDesignTarget } from "@/components/home/useHomeDesignFlow";
import { designFileExportFormats } from "@/lib/design-deliverables";
import type { DesignDocument } from "@/lib/design-document";
import {
  allWorkspaceMapBlocks,
  normalizeSnapshot,
  type WorkspaceSnapshot,
  type WorkspaceTab,
} from "@/lib/workspace-board";

const DesignWorkspaceTab = dynamic(
  () =>
    import("@/components/workspace/design/DesignWorkspaceTab").then(
      (m) => m.DesignWorkspaceTab,
    ),
  { ssr: false },
);

export function HomeDesignStage({
  target,
  onClose,
  onEdit,
}: {
  target: HomeDesignTarget | null;
  onClose: () => void;
  onEdit: (hrefArgs: {
    projectId: string;
    tabId: string;
    projectName: string;
    export?: "pdf" | "png" | "jpeg";
  }) => void;
}) {
  const [snapshot, setSnapshot] = useState<WorkspaceSnapshot | null>(null);
  const [tab, setTab] = useState<WorkspaceTab | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [exportMenu, setExportMenu] = useState(false);
  const [exportRequest, setExportRequest] = useState<{
    id: number;
    format: "pdf" | "png" | "jpeg";
  } | null>(null);
  const [presentRequest, setPresentRequest] = useState(0);
  const [livePresent, setLivePresent] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      if (!target) {
        setSnapshot(null);
        setTab(null);
        setError(null);
        setExportMenu(false);
        setExportRequest(null);
        setPresentRequest(0);
        setLivePresent(false);
        return;
      }
      void (async () => {
        try {
          const res = await fetch(`/api/projects/${target.projectId}/workspace`);
          const body = (await res.json().catch(() => ({}))) as {
            snapshot?: unknown;
            detail?: string;
          };
          if (!res.ok) {
            throw new Error(
              typeof body.detail === "string"
                ? body.detail
                : `Could not load ${target.title}`,
            );
          }
          const next = normalizeSnapshot(body.snapshot);
          const found = [...next.tabs, ...(next.libraryTabs || [])].find(
            (row) => row.id === target.tabId,
          );
          if (!found || found.type !== "design" || !found.design) {
            throw new Error(
              `"${target.title}" is no longer in this project.`,
            );
          }
          if (cancelled) return;
          setSnapshot(next);
          setTab(found);
          setError(null);
        } catch (cause) {
          if (cancelled) return;
          setError(
            cause instanceof Error ? cause.message : "Could not load design",
          );
        }
      })();
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [target]);

  useEffect(() => {
    if (!target) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const mode = target.mode;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && mode !== "present") {
        e.preventDefault();
        onClose();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [target, onClose]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2800);
    return () => window.clearTimeout(t);
  }, [toast]);

  const doc = tab?.design as DesignDocument | undefined;
  const fileFormats = doc ? designFileExportFormats(doc.format) : [];
  const presenting = target?.mode === "present" || livePresent;
  const embedMaps = useMemo(
    () => (snapshot ? allWorkspaceMapBlocks(snapshot) : []),
    [snapshot],
  );
  const embedAssets = useMemo(
    () => (snapshot ? snapshot.tabs.flatMap((t) => t.otherBlocks || []) : []),
    [snapshot],
  );

  if (!target || typeof document === "undefined") return null;

  const title = doc
    ? doc.format === "storymap" && doc.storymap?.title
      ? doc.storymap.title
      : tab?.title || target.title
    : target.title;

  return createPortal(
    <>
      <div
        className={
          presenting
            ? "fixed inset-0 z-[180] bg-black"
            : "fixed inset-0 z-[180] flex flex-col bg-zinc-950/40 pt-12"
        }
        role="dialog"
        aria-modal="true"
        aria-label={presenting ? `Present ${title}` : `Preview ${title}`}
      >
        {presenting ? null : (
          <button
            type="button"
            className="absolute inset-0 cursor-default"
            aria-label="Close preview"
            onClick={onClose}
          />
        )}
        <div
          className={
            presenting
              ? "relative h-full min-h-0 w-full"
              : "relative z-[1] m-3 flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-[0_24px_60px_-28px_rgba(15,23,42,0.45)]"
          }
        >
          {error ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
              <p className="text-sm text-zinc-700">{error}</p>
              <button
                type="button"
                onClick={onClose}
                className="rounded-md border border-zinc-200 px-3 py-1.5 text-[12px] font-medium text-zinc-700 hover:bg-zinc-50"
              >
                Back
              </button>
            </div>
          ) : !doc || !tab ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8">
              <Loader2
                className="size-5 animate-spin text-zinc-600"
                strokeWidth={2}
                aria-hidden
              />
              <p className="text-sm font-medium text-zinc-800">
                {presenting ? "Opening presentation…" : "Opening preview…"}
              </p>
            </div>
          ) : (
            <div className="h-full min-h-0 flex-1">
              <DesignWorkspaceTab
                document={doc}
                projectName={target.projectName}
                tabId={tab.id}
                tabTitle={tab.title}
                projectId={target.projectId}
                previewOnly
                initialPresent={presenting}
                onPreviewExit={onClose}
                exportRequest={exportRequest}
                presentRequest={presentRequest}
                dynamicCtx={{
                  projectName: target.projectName,
                  credits: "© OpenFreeMap · © OpenStreetMap",
                }}
                embedMaps={embedMaps}
                embedAssets={embedAssets}
                onChange={() => {}}
                onToast={(msg) => setToast(msg)}
              />
            </div>
          )}
        </div>
      </div>
      <div
        className={`fixed inset-x-0 top-0 z-[500] flex items-center gap-2 px-3 py-2 ${
          presenting
            ? "bg-black/55 text-white"
            : "border-b border-zinc-200/80 bg-white/95 text-zinc-800 backdrop-blur-sm"
        }`}
      >
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
            presenting
              ? "bg-white/15 text-white"
              : "bg-zinc-100 text-zinc-600"
          }`}
        >
          {presenting ? (
            <Presentation className="size-3" />
          ) : (
            <Eye className="size-3" />
          )}
          {presenting ? "Present" : "Preview"}
        </span>
        <p className="min-w-0 flex-1 truncate text-[13px] font-semibold">
          {title}
        </p>
        {doc?.format === "presentation" && target.mode === "preview" ? (
          <button
            type="button"
            className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-zinc-800 hover:bg-zinc-50"
            onClick={() => {
              setLivePresent(true);
              setPresentRequest((n) => n + 1);
            }}
          >
            <Presentation className="size-3.5" />
            Present
          </button>
        ) : null}
        {fileFormats.length ? (
          <div className="relative">
            <button
              type="button"
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[11px] font-medium ${
                presenting
                  ? "border border-white/30 bg-white/10 text-white hover:bg-white/20"
                  : "border border-zinc-200 bg-white text-zinc-800 hover:bg-zinc-50"
              }`}
              onClick={() => setExportMenu((v) => !v)}
            >
              <Download className="size-3.5" />
              Download
              <ChevronDown className="size-3" />
            </button>
            {exportMenu ? (
              <div className="absolute right-0 top-full z-10 mt-1 min-w-[140px] rounded-md border border-zinc-200 bg-white py-1 text-zinc-800 shadow-lg">
                {fileFormats.map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    className="block w-full px-3 py-1.5 text-left text-[11px] font-medium hover:bg-zinc-50"
                    onClick={() => {
                      setExportMenu(false);
                      setExportRequest({
                        id: Date.now(),
                        format: fmt,
                      });
                    }}
                  >
                    {fmt.toUpperCase()}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : doc?.format === "storymap" ? (
          <span
            className={`text-[10px] ${presenting ? "text-white/70" : "text-zinc-500"}`}
          >
            Publish from the editor
          </span>
        ) : null}
        <button
          type="button"
          className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[11px] font-medium ${
            presenting
              ? "border border-white bg-white text-zinc-900 hover:bg-zinc-100"
              : "border border-zinc-900 bg-zinc-900 text-white hover:bg-zinc-800"
          }`}
          onClick={() =>
            onEdit({
              projectId: target.projectId,
              tabId: target.tabId,
              projectName: target.projectName,
            })
          }
        >
          <Pencil className="size-3.5" />
          {doc?.format === "docs"
            ? "Edit this Doc"
            : doc?.format === "presentation"
              ? "Edit this Presentation"
              : doc?.format === "storymap"
                ? "Edit this Storymap"
                : doc?.format === "frame"
                  ? "Edit this Frame"
                  : "Edit in Workspace"}
        </button>
        <button
          type="button"
          className={`inline-flex size-8 items-center justify-center rounded-md ${
            presenting
              ? "text-white/80 hover:bg-white/15 hover:text-white"
              : "text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800"
          }`}
          aria-label="Close"
          onClick={onClose}
        >
          <X className="size-4" />
        </button>
      </div>
      {toast ? (
        <div className="fixed bottom-4 left-1/2 z-[500] -translate-x-1/2 rounded-full bg-zinc-900 px-3 py-1.5 text-[11px] font-medium text-white shadow-lg">
          {toast}
        </div>
      ) : null}
    </>,
    document.body,
  );
}
