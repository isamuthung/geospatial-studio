"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";

import {
  peekDesignRevisions,
  prefetchDesignRevisions,
  type DesignRevisionRow,
} from "@/lib/design-revisions";

function formatWhen(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function dotColor(label: string): string {
  const palette = ["#2563eb", "#7c3aed", "#db2777", "#059669", "#d97706"];
  let n = 0;
  for (let i = 0; i < label.length; i += 1) n += label.charCodeAt(i);
  return palette[n % palette.length]!;
}

export function DesignHistoryPanel({
  projectId,
  tabId,
  canRestore,
  onPreview,
  onRestore,
  onToast,
  onClose,
}: {
  projectId: string;
  tabId: string;
  canRestore: boolean;
  onPreview: (document: Record<string, unknown> | null) => void;
  onRestore: (document: Record<string, unknown>) => void;
  onToast: (msg: string) => void;
  onClose?: () => void;
}) {
  const cached = peekDesignRevisions(projectId, tabId);
  const [rows, setRows] = useState<DesignRevisionRow[]>(() => cached ?? []);
  const [listReady, setListReady] = useState(() => cached !== undefined);
  const [selectedId, setSelectedId] = useState<string>("current");
  const [busy, setBusy] = useState(false);
  const [canRestoreFlag, setCanRestoreFlag] = useState(canRestore);
  const onPreviewRef = useRef(onPreview);
  useEffect(() => {
    onPreviewRef.current = onPreview;
  }, [onPreview]);

  useEffect(() => {
    const primed = peekDesignRevisions(projectId, tabId);
    let cancelled = false;
    const id = window.setTimeout(() => {
      if (primed) {
        setRows(primed);
        setListReady(true);
        const first = primed[0];
        if (first?.canRestore != null) {
          setCanRestoreFlag(Boolean(first.canRestore));
        }
      }
      void prefetchDesignRevisions(projectId, tabId).then((data) => {
        if (cancelled || data === undefined) return;
        setRows(data);
        setListReady(true);
        const first = data[0];
        if (first?.canRestore != null) setCanRestoreFlag(Boolean(first.canRestore));
      });
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
      onPreviewRef.current(null);
    };
  }, [projectId, tabId]);

  async function selectVersion(revId: string) {
    setSelectedId(revId);
    if (revId === "current") {
      onPreview(null);
      return;
    }
    try {
      const res = await fetch(
        `/api/projects/${projectId}/tabs/${encodeURIComponent(tabId)}/revisions/${revId}`,
        { credentials: "same-origin" },
      );
      if (!res.ok) return;
      const data = (await res.json()) as { document?: Record<string, unknown> };
      if (data.document) onPreview(data.document);
    } catch {
      /* keep current canvas */
    }
  }

  async function restoreSelected() {
    if (!canRestoreFlag || selectedId === "current") return;
    setBusy(true);
    try {
      const res = await fetch(
        `/api/projects/${projectId}/tabs/${encodeURIComponent(tabId)}/revisions/${selectedId}/restore`,
        { method: "POST", credentials: "same-origin" },
      );
      if (!res.ok) {
        onToast(
          canRestoreFlag
            ? "Could not restore that version."
            : "Only a Group Admin can restore.",
        );
        return;
      }
      const data = (await res.json()) as {
        snapshot?: {
          tabs?: {
            id: string;
            design?: Record<string, unknown>;
            cleanAi?: Record<string, unknown>;
          }[];
        };
      };
      const tab = (data.snapshot?.tabs || []).find((row) => row.id === tabId);
      if (tab?.design) onRestore(tab.design);
      else if (tab?.cleanAi) {
        onRestore({ format: "sheets", cleanAi: tab.cleanAi });
      }
      onPreview(null);
      setSelectedId("current");
      onToast("Restored This Version.");
    } catch {
      onToast("Could not restore that version.");
    } finally {
      setBusy(false);
    }
  }

  const selected = rows.find((row) => row.id === selectedId);

  const rowClass = (active: boolean) =>
    `w-full rounded-lg border px-2.5 py-1.5 text-left ${
      active
        ? "border-[var(--accent)] bg-white"
        : "border-transparent hover:bg-white/80"
    }`;

  return (
    <div className="flex h-full min-h-0 w-[280px] shrink-0 flex-col border-l border-zinc-200 bg-[#f8f9fb]">
      <div className="flex items-center justify-between gap-2 border-b border-zinc-200/80 px-3 py-2">
        <p className="text-[13px] font-semibold text-zinc-800">
          Version History
        </p>
        {onClose ? (
          <button
            type="button"
            title="Close History"
            aria-label="Close History"
            onClick={onClose}
            className="inline-flex size-6 shrink-0 items-center justify-center rounded text-zinc-400 hover:bg-zinc-200/70 hover:text-zinc-700"
          >
            <X className="size-3.5" strokeWidth={1.75} />
          </button>
        ) : null}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-1.5">
        <ol className="flex flex-col gap-0.5">
          <li>
            <button
              type="button"
              onClick={() => void selectVersion("current")}
              className={rowClass(selectedId === "current")}
            >
              <p className="text-[12px] font-medium text-zinc-800">
                Current Version
              </p>
            </button>
          </li>
          {rows.length === 0 ? (
            listReady ? (
            <li className="px-2.5 py-1.5 text-[12px] text-zinc-500">
              No checkpoints yet. Keep editing — versions save about every 30
              seconds after a save.
            </li>
            ) : null
          ) : (
            rows.map((row) => {
              const name = row.displayName || "Someone";
              const active = selectedId === row.id;
              return (
                <li key={row.id}>
                  <button
                    type="button"
                    onClick={() => void selectVersion(row.id)}
                    className={rowClass(active)}
                  >
                    <p className="text-[12px] font-medium text-zinc-800">
                      {formatWhen(row.createdAt)}
                    </p>
                    <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-zinc-600">
                      <span
                        className="inline-block size-1.5 shrink-0 rounded-full"
                        style={{ background: dotColor(name) }}
                      />
                      {name}
                    </p>
                  </button>
                </li>
              );
            })
          )}
        </ol>
      </div>
      {canRestoreFlag && selectedId !== "current" && selected ? (
        <div className="border-t border-zinc-200 bg-white px-3 py-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => void restoreSelected()}
            className="w-full rounded-md bg-[var(--accent)] px-3 py-1.5 text-[12px] font-medium text-white disabled:opacity-50"
          >
            {busy ? "Restoring…" : "Restore This Version"}
          </button>
        </div>
      ) : null}
    </div>
  );
}
