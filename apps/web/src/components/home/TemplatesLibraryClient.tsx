"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { FolderPlus, Loader2, Search } from "lucide-react";

import { ComingSoon, EmptyState, HomeTableSpinner } from "@/components/home/HomeChrome";
import { TemplateLayoutPreview } from "@/components/home/TemplateLayoutPreview";
import type { DesignFormat } from "@/lib/design-document";
import { exportKindTone } from "@/lib/export-kind-tones";
import {
  libraryFormatLabel,
  listLibraryTemplates,
  type LibraryTemplate,
  type LibraryTemplateScope,
} from "@/lib/template-library";
import { startDesignOnlyProjectFromTemplate } from "@/lib/template-start";

export type TemplatesSection =
  | "frame"
  | "docs"
  | "presentation"
  | "storymap";

type Props = {
  scope: LibraryTemplateScope;
  section: TemplatesSection;
};

export function TemplatesLibraryClient({ scope, section }: Props) {
  if (scope === "groups") {
    return (
      <ComingSoon
        title="Templates · Groups"
        blurb="Shared group layout skeletons are coming later."
      />
    );
  }

  return (
    <TemplatesLayoutsPanel scope={scope} format={section as DesignFormat} />
  );
}

function TemplatesLayoutsPanel({
  scope,
  format,
}: {
  scope: Exclude<LibraryTemplateScope, "groups">;
  format: DesignFormat;
}) {
  const [q, setQ] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [readyKey, setReadyKey] = useState("");
  const hydrateKey = `${scope}:${format}`;
  const hydrated = readyKey === hydrateKey;

  useEffect(() => {
    let cancelled = false;
    let later = 0;
    void import("@/lib/static-templates").then(({ hydrateStaticTemplatesFromServer }) =>
      hydrateStaticTemplatesFromServer().then(() => {
        if (cancelled) return;
        later = window.setTimeout(() => {
          if (cancelled) return;
          setTick((n) => n + 1);
          setSelectedId(null);
          setQ("");
          setReadyKey(hydrateKey);
        }, 0);
      }),
    );
    return () => {
      cancelled = true;
      window.clearTimeout(later);
    };
  }, [scope, format, hydrateKey]);

  const items = useMemo(() => {
    void tick;
    return listLibraryTemplates({ scope, format });
  }, [scope, format, tick]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return items;
    return items.filter(
      (t) =>
        t.name.toLowerCase().includes(needle) ||
        t.description.toLowerCase().includes(needle),
    );
  }, [items, q]);

  const selected =
    filtered.find((t) => t.id === selectedId) || filtered[0] || null;

  useEffect(() => {
    if (selected && selectedId !== selected.id) {
      const id = window.setTimeout(() => setSelectedId(selected.id), 0);
      return () => window.clearTimeout(id);
    }
  }, [selected, selectedId]);

  if (!hydrated) {
    return <HomeTableSpinner />;
  }

  if (!items.length) {
    return (
      <EmptyState
        title={
          scope === "public"
            ? `No ${libraryFormatLabel(format)} Templates Yet`
            : `No Private ${libraryFormatLabel(format)} Templates — Save As Template From Design`
        }
      />
    );
  }

  return (
    <div className="flex min-h-[420px] overflow-hidden rounded-lg border border-zinc-200 bg-white">
      <aside className="flex w-[260px] shrink-0 flex-col border-r border-zinc-100">
        <div className="border-b border-zinc-100 p-3">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-zinc-400" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={`Search ${libraryFormatLabel(format).toLowerCase()}…`}
              className="w-full rounded-md border border-zinc-200 py-1.5 pr-2 pl-8 text-[11px] outline-none focus:border-zinc-400"
            />
          </div>
        </div>
        <div className="no-scrollbar min-h-0 flex-1 space-y-0.5 overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <p className="px-2 py-8 text-center text-[11px] text-zinc-400">
              No matches
            </p>
          ) : (
            filtered.map((t) => (
              <TemplateListRow
                key={t.id}
                template={t}
                active={selected?.id === t.id}
                onSelect={() => setSelectedId(t.id)}
              />
            ))
          )}
        </div>
      </aside>

      <div className="no-scrollbar min-w-0 flex-1 overflow-y-auto bg-[#fafbfc] p-6">
        {selected ? (
          <TemplateDetail template={selected} />
        ) : (
          <p className="py-16 text-center text-xs text-zinc-400">
            Select a template
          </p>
        )}
      </div>
    </div>
  );
}

function TemplateListRow({
  template,
  active,
  onSelect,
}: {
  template: LibraryTemplate;
  active: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={`w-full cursor-pointer rounded-md px-2.5 py-2 text-left ${
        active ? "bg-zinc-100" : "hover:bg-zinc-50"
      }`}
    >
      <span className="block truncate text-[12px] font-medium text-zinc-900">
        {template.name}
      </span>
      <span className="mt-0.5 flex items-center gap-1.5 text-[10px] text-zinc-400">
        <span className="truncate">
          {template.source === "seed" ? "Platform" : template.owner}
        </span>
        <span
          className={`inline-flex shrink-0 items-center rounded-full px-1.5 py-0.5 text-[9px] font-semibold ring-1 ${exportKindTone(template.format).chip}`}
        >
          {libraryFormatLabel(template.format)}
        </span>
      </span>
    </button>
  );
}

function TemplateDetail({ template }: { template: LibraryTemplate }) {
  const router = useRouter();
  const [busy, setBusy] = useState<"new" | "existing" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [projects, setProjects] = useState<
    { id: string; name: string }[] | null
  >(null);
  const [pickerOpen, setPickerOpen] = useState(false);

  async function onNewProject() {
    if (!template.layout) {
      setError("This template has no layout yet.");
      return;
    }
    setBusy("new");
    setError(null);
    try {
      const result = await startDesignOnlyProjectFromTemplate({
        templateName: template.name,
        layout: template.layout,
      });
      router.push(result.path);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not start project");
      setBusy(null);
    }
  }

  async function openExistingPicker() {
    setPickerOpen(true);
    setError(null);
    if (projects) return;
    try {
      const res = await fetch("/api/projects");
      const data = (await res.json().catch(() => [])) as {
        id: string;
        name: string;
      }[];
      setProjects(Array.isArray(data) ? data : []);
    } catch {
      setProjects([]);
      setError("Could not load projects");
    }
  }

  function onAddToExisting(projectId: string) {
    setBusy("existing");
    router.push(
      `/project/${projectId}?applyTemplate=${encodeURIComponent(template.id)}`,
    );
  }

  return (
    <div className="mx-auto w-full max-w-lg">
      <TemplateLayoutPreview
        layout={template.layout}
        className="mb-4 min-h-[180px]"
      />
      <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
        <p className="flex flex-wrap items-center gap-1.5 text-[10px] font-medium tracking-wide text-zinc-400 uppercase">
          <span
            className={`inline-flex items-center rounded-full px-2 py-0.5 text-[9px] font-semibold normal-case tracking-normal ring-1 ${exportKindTone(template.format).chip}`}
          >
            {libraryFormatLabel(template.format)}
          </span>
          {template.source === "seed" ? "Platform" : "Saved"}
        </p>
        <h2 className="mt-1 text-[16px] font-semibold text-zinc-900">
          {template.name}
        </h2>
        {template.description ? (
          <p className="mt-1.5 text-[12px] leading-relaxed text-zinc-500">
            {template.description}
          </p>
        ) : null}

        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            disabled={Boolean(busy) || !template.layout}
            onClick={() => void onNewProject()}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-[12px] font-semibold text-white disabled:opacity-40"
            style={{ background: "var(--accent-gradient)" }}
          >
            {busy === "new" ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <FolderPlus className="size-3.5" />
            )}
            New project
          </button>
          <button
            type="button"
            disabled={Boolean(busy) || !template.layout}
            onClick={() => void openExistingPicker()}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-[12px] font-medium text-zinc-800 hover:bg-zinc-50 disabled:opacity-40"
          >
            {busy === "existing" ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : null}
            Add to existing project
          </button>
        </div>

        {pickerOpen ? (
          <div className="mt-3 max-h-40 overflow-y-auto rounded-lg border border-zinc-200 bg-zinc-50 p-2">
            {projects === null ? (
              <p className="px-2 py-3 text-center text-[11px] text-zinc-400">
                Loading projects…
              </p>
            ) : projects.length === 0 ? (
              <p className="px-2 py-3 text-center text-[11px] text-zinc-400">
                No projects yet — use New project instead.
              </p>
            ) : (
              projects.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() => onAddToExisting(p.id)}
                  className="flex w-full cursor-pointer rounded-md px-2 py-1.5 text-left text-[11px] text-zinc-800 hover:bg-white"
                >
                  {p.name}
                </button>
              ))
            )}
          </div>
        ) : null}

        {error ? (
          <p className="mt-2 text-[11px] text-red-600">{error}</p>
        ) : null}

        <p className="mt-4 text-[10px] leading-relaxed text-zinc-400">
          Static templates open Design-first (no Map onboarding). Fill maps and
          charts later from Shared Exports or this project&apos;s board.
        </p>
      </div>
    </div>
  );
}
