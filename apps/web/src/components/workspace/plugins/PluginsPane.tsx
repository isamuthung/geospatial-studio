"use client";

import { Loader2, Puzzle, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { InfoTip } from "@/components/workspace/plugins/InfoTip";
import { PluginConfigForm } from "@/components/workspace/plugins/PluginConfigForm";
import { PluginMark, pluginAccentStyle } from "@/components/workspace/plugins/PluginMark";
import {
  fetchPluginCatalog,
  pluginStatusLabel,
  type PluginCatalogItem,
} from "@/lib/plugins";

type Props = {
  open: boolean;
  projectId: string;
  projectLayerIds: string[];
  onClose: () => void;
};

export function PluginsPane({ open, projectId, projectLayerIds, onClose }: Props) {
  const [plugins, setPlugins] = useState<PluginCatalogItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setPhase("loading");
      setError(null);
      void fetchPluginCatalog()
        .then((rows) => {
          if (cancelled) return;
          setPlugins(rows);
          setPhase("ready");
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          setPlugins([]);
          setError(err instanceof Error ? err.message : "Could not load plug-ins");
          setPhase("error");
        });
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open]);

  const selected =
    plugins.find(
      (plugin) => plugin.id === selectedId && plugin.status === "connected" && plugin.manifest,
    ) ?? null;

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[400] flex items-center justify-center bg-zinc-900/25 p-6 backdrop-blur-[2px]"
      role="presentation"
      onPointerDown={(event) => {
        if (event.target !== event.currentTarget) return;
        onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Plug-Ins"
        className="plugin-pane flex h-[min(860px,92vh)] w-[min(1120px,calc(100vw-2rem))] min-w-0 flex-col overflow-hidden rounded-lg border border-[var(--pp-border)] shadow-xl"
        onPointerDown={(event) => event.stopPropagation()}
      >
        <header
          className={`flex h-11 shrink-0 items-center justify-between bg-[var(--pp-bg)] px-4 ${
            selected ? "" : "border-b border-[var(--pp-border)]"
          }`}
        >
          <div className="flex min-w-0 items-center gap-2">
            {selected ? (
              <PluginMark icon={selected.manifest?.icon} />
            ) : (
              <Puzzle className="size-4 shrink-0 text-[var(--pp-fg)]" strokeWidth={1.75} />
            )}
            {selected ? (
              <h2 className="flex min-w-0 items-center gap-1.5 text-sm font-semibold text-[var(--pp-fg)]">
                <button type="button" onClick={() => setSelectedId(null)} className="shrink-0 hover:underline">
                  Plug-Ins
                </button>
                <span aria-hidden="true" className="text-[var(--pp-muted)]">
                  ›
                </span>
                <span className="truncate font-medium">{selected.name}</span>
                {selected.description ? (
                  <InfoTip label={`${selected.name} details`}>{selected.description}</InfoTip>
                ) : null}
              </h2>
            ) : (
              <h2 className="truncate text-sm font-semibold text-[var(--pp-fg)]">Plug-Ins</h2>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex size-7 items-center justify-center rounded text-[var(--pp-muted)] hover:bg-[var(--pp-hover)]"
            aria-label="Close Plug-Ins"
          >
            <X className="size-4" strokeWidth={1.75} />
          </button>
        </header>
        <div className="flex min-h-0 flex-1 flex-col">
          {selected ? (
            <PluginConfigForm
              key={`${selected.id}:${open ? "open" : "closed"}`}
              projectId={projectId}
              projectLayerIds={projectLayerIds}
              plugin={selected}
            />
          ) : phase === "loading" ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 p-4 text-[13px] text-[var(--pp-muted)]">
              <Loader2 className="size-5 animate-spin" strokeWidth={1.75} />
              Loading Plug-Ins
            </div>
          ) : phase === "error" ? (
            <p className="p-4 text-[13px] text-[var(--pp-fg)]">{error}</p>
          ) : plugins.length === 0 ? (
            <p className="p-4 text-[13px] text-[var(--pp-muted)]">No Plug-Ins</p>
          ) : (
            <ul className="no-scrollbar grid min-h-0 flex-1 grid-cols-1 content-start items-stretch gap-3 overflow-y-auto p-4 sm:grid-cols-2">
              {plugins.map((plugin) => (
                <li key={plugin.id} className="h-full">
                  <button
                    type="button"
                    disabled={plugin.status !== "connected" || !plugin.manifest}
                    onClick={() => setSelectedId(plugin.id)}
                    title={plugin.description || undefined}
                    className="flex h-full min-h-[6.75rem] w-full flex-col rounded-md border border-[var(--pp-border)] bg-[var(--pp-card)] px-3 py-2 text-left enabled:hover:border-[var(--pp-fg)] disabled:cursor-default"
                    style={pluginAccentStyle(plugin.manifest?.icon)}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <PluginMark icon={plugin.manifest?.icon} className="text-[var(--pp-fg)]" />
                      <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-[var(--pp-fg)]">
                        {plugin.name}
                      </span>
                      <span className="shrink-0 rounded-full border border-[var(--pp-border)] bg-[var(--pp-bg)] px-2 py-0.5 text-[10px] font-medium text-[var(--pp-muted)]">
                        {pluginStatusLabel(plugin.status)}
                      </span>
                    </span>
                    <span className="mt-1 truncate text-[11px] text-[var(--pp-muted)]">
                      {plugin.slug}
                      {" · "}
                      {plugin.pluginVersion || "—"}
                    </span>
                    <span className="mt-1 line-clamp-2 min-h-10 text-[12px] leading-5 text-[var(--pp-muted)]">
                      {plugin.description || "\u00a0"}
                    </span>
                    {plugin.status === "not_connected" ? (
                      <span className="mt-1 text-[12px] text-[var(--pp-muted)]">
                        Connect it in{" "}
                        <Link
                          href="/home/plugins"
                          className="font-medium text-[var(--pp-fg)] underline underline-offset-2"
                        >
                          Home → Plug-Ins
                        </Link>
                      </span>
                    ) : plugin.status !== "connected" && plugin.statusMessage ? (
                      <span className="mt-1 line-clamp-2 text-[12px] text-[var(--pp-fg)]">
                        {plugin.statusMessage}
                      </span>
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
