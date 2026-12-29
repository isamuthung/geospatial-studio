"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { LayoutTemplate, Search, X } from "lucide-react";

import { InfoTip } from "@/components/ui/InfoTip";
import {
  DESIGN_PAGE_PRESETS,
  clampDesignPagePx,
  pxToSize,
  sizeToPx,
  type DesignDocument,
  type DesignFormat,
  type DesignPageSizeId,
  type DesignSizeUnit,
} from "@/lib/design-document";
import {
  STORYMAP_THEME_PICKER,
  type StorymapThemeId,
} from "@/lib/storymap-document";
import {
  listLibraryTemplates,
  type LibraryTemplate,
} from "@/lib/template-library";
import { TemplateLayoutPreview } from "@/components/home/TemplateLayoutPreview";
import { uniqueWorkspaceTabTitle } from "@/lib/workspace-board";

type Props = {
  open: boolean;
  onClose: () => void;
  onCreate: (
    format: DesignFormat,
    pageSizeId: DesignPageSizeId,
    name: string,
    dims?: {
      width?: number;
      height?: number;
      theme?: StorymapThemeId;
      templateLayout?: DesignDocument | null;
    },
  ) => void;
  /** When exporting from a Map block, show which map will be embedded */
  seedMapTitle?: string | null;
  measurementSystem?: "metric" | "imperial";
  defaultDocsPageSize?: "letter" | "a4";
  /** Kept for callers; Storymap defaults to Untitled Storymap, not the project name. */
  projectName?: string | null;
  /** Existing strip + library tab titles — defaults stay unique (Untitled Docs → Untitled Docs 2). */
  existingTabTitles?: string[];
};

const FORMAT_OPTIONS: {
  id: DesignFormat;
  label: string;
  deliverable: string;
  cluster: "layout" | "narrative";
}[] = [
  {
    id: "frame",
    label: "Frame",
    deliverable: "Export PDF or image",
    cluster: "layout",
  },
  {
    id: "presentation",
    label: "Presentation",
    deliverable: "Export PDF or image (not PPT)",
    cluster: "layout",
  },
  {
    id: "docs",
    label: "Docs",
    deliverable: "Export PDF or image (not .docx)",
    cluster: "narrative",
  },
  {
    id: "storymap",
    label: "Storymap",
    deliverable: "Publish browser experience",
    cluster: "narrative",
  },
];

function shortSizeLabel(id: DesignPageSizeId, label: string): string {
  if (id === "custom") return "Custom";
  const m = label.match(/·\s*(.+)$/);
  if (m) {
    const part = m[1]!;
    if (part.includes(":")) {
      const kind = label.toLowerCase().includes("portrait")
        ? "Portrait"
        : label.toLowerCase().includes("square")
          ? "Square"
          : "Landscape";
      return `${kind} ${part}`;
    }
    return part;
  }
  return label;
}

function isFormatPlaceholderName(
  name: string,
  projectName: string | null | undefined,
): boolean {
  const n = name.trim();
  if (!n) return true;
  const bases = [
    ...FORMAT_OPTIONS.map((f) => f.label),
    ...FORMAT_OPTIONS.map((f) => `Untitled ${f.label}`),
    ...(projectName?.trim() ? [`${projectName.trim()} Storymap`] : []),
  ];
  for (const base of bases) {
    if (n === base) return true;
    if (new RegExp(`^${escapeRegExp(base)} \\d+$`).test(n)) return true;
  }
  return false;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Compact create dialog — fixed size; format switch does not resize. */
export function NewDesignDialog({
  open,
  onClose,
  onCreate,
  seedMapTitle,
  measurementSystem = "imperial",
  defaultDocsPageSize = "letter",
  projectName,
  existingTabTitles = [],
}: Props) {
  const defaultUnit: DesignSizeUnit =
    measurementSystem === "metric" ? "cm" : "in";
  const [format, setFormat] = useState<DesignFormat>("frame");
  const [name, setName] = useState("Untitled Frame");
  const [pageSizeId, setPageSizeId] = useState<DesignPageSizeId>("portrait-3-4");
  const [storymapTheme, setStorymapTheme] =
    useState<StorymapThemeId>("glacier");
  const [templateOpen, setTemplateOpen] = useState(false);
  const [customUnit, setCustomUnit] = useState<DesignSizeUnit>(defaultUnit);
  const [customW, setCustomW] = useState(() => pxToSize(900, defaultUnit));
  const [customH, setCustomH] = useState(() => pxToSize(600, defaultUnit));
  const titlesAtOpenRef = useRef<string[]>([]);

  const formatDefaultName = (fmt: DesignFormat, titles: string[]) => {
    const label = FORMAT_OPTIONS.find((f) => f.id === fmt)?.label || "Design";
    return uniqueWorkspaceTabTitle(`Untitled ${label}`, titles);
  };

  const presets = useMemo(() => {
    const forFormat = DESIGN_PAGE_PRESETS.filter(
      (p) => p.format === format || (format === "docs" && p.format === "any" && (p.id === "letter" || p.id === "a4")),
    );
    if (format === "frame") {
      const custom = DESIGN_PAGE_PRESETS.find((p) => p.id === "custom");
      return custom ? [...forFormat, custom] : forFormat;
    }
    return forFormat;
  }, [format]);

  const selectedPreset =
    presets.find((p) => p.id === pageSizeId) ||
    presets[0] ||
    DESIGN_PAGE_PRESETS.find((p) => p.format === format) ||
    DESIGN_PAGE_PRESETS[0]!;

  const customWidthPx = clampDesignPagePx(sizeToPx(customW, customUnit));
  const customHeightPx = clampDesignPagePx(sizeToPx(customH, customUnit));

  useEffect(() => {
    if (!open) return;
    const id = window.setTimeout(() => {
      titlesAtOpenRef.current = existingTabTitles;
      setFormat("frame");
      setName(formatDefaultName("frame", existingTabTitles));
      setPageSizeId("portrait-3-4");
      setStorymapTheme("glacier");
      setTemplateOpen(false);
      const u: DesignSizeUnit = measurementSystem === "metric" ? "cm" : "in";
      setCustomUnit(u);
      setCustomW(pxToSize(900, u));
      setCustomH(pxToSize(600, u));
    }, 0);
    return () => window.clearTimeout(id);
    // Capture titles once when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- existingTabTitles read only on open
  }, [open, measurementSystem, projectName]);

  useEffect(() => {
    if (!open) return;
    const next = DESIGN_PAGE_PRESETS.filter(
      (p) =>
        p.format === format ||
        (format === "docs" &&
          p.format === "any" &&
          (p.id === "letter" || p.id === "a4")),
    );
    const first =
      format === "docs"
        ? defaultDocsPageSize
        : next[0]?.id || "portrait-3-4";
    const id = window.setTimeout(() => {
      setPageSizeId(first);
      setName((prev) => {
        if (!isFormatPlaceholderName(prev, projectName)) return prev;
        return formatDefaultName(format, titlesAtOpenRef.current);
      });
    }, 0);
    return () => window.clearTimeout(id);
  }, [format, projectName, open, defaultDocsPageSize]);

  if (!open) return null;

  const formatLabel =
    FORMAT_OPTIONS.find((f) => f.id === format)?.label || "Design";

  function createBlank() {
    const title = name.trim() || `Untitled ${formatLabel}`;
    if (format === "frame" && pageSizeId === "custom") {
      onCreate(format, "custom", title, {
        width: customWidthPx,
        height: customHeightPx,
      });
    } else if (format === "storymap") {
      onCreate(format, pageSizeId, title, { theme: storymapTheme });
    } else if (format === "presentation") {
      onCreate(format, "pres-16-9", title);
    } else {
      onCreate(format, pageSizeId, title);
    }
  }

  function applyTemplate(t: LibraryTemplate) {
    setFormat(t.format);
    setPageSizeId((t.pageSizeId as DesignPageSizeId) || "letter");
    setName(t.name);
    setTemplateOpen(false);
    onCreate(t.format, (t.pageSizeId as DesignPageSizeId) || "letter", t.name, {
      templateLayout: t.layout || null,
    });
  }

  const sizePresets = presets.filter(
    (p) => p.id !== "custom" && p.id !== "standard-4-3",
  );
  const hasCustom = format === "frame";
  const showPageSizes = format !== "storymap" && format !== "presentation";

  function switchUnit(next: DesignSizeUnit) {
    if (next === customUnit) return;
    const wPx = sizeToPx(customW, customUnit);
    const hPx = sizeToPx(customH, customUnit);
    setCustomUnit(next);
    setCustomW(pxToSize(wPx, next));
    setCustomH(pxToSize(hPx, next));
  }

  return (
    <>
      <div className="fixed inset-0 z-[360] flex items-center justify-center bg-black/30 p-8 sm:p-10 backdrop-blur-[2px]">
        <div
          className="flex w-full max-w-[520px] flex-col overflow-hidden rounded-xl border border-zinc-200/80 bg-white shadow-2xl"
          style={{ height: "min(520px, calc(100vh - 5rem))" }}
        >
          {/* Upper ribbon */}
          <div className="flex shrink-0 items-center justify-between border-b border-zinc-100 px-4 py-2.5">
            <div className="flex min-w-0 items-center gap-1.5 pr-3">
              <h2 className="text-[14px] font-semibold tracking-tight text-zinc-900">
                New Design
              </h2>
              {seedMapTitle ? (
                <InfoTip
                  text={`Exporting ${seedMapTitle} — pick format & size.`}
                  label="Export context"
                />
              ) : null}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="shrink-0 rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
              aria-label="Close"
            >
              <X className="size-3.5" strokeWidth={1.75} />
            </button>
          </div>

          {/* Body — extra side white space */}
          <div className="no-scrollbar flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-10 pt-3 pb-2">
            <label className="block shrink-0">
              <span className="text-[10px] font-medium text-zinc-500">
                Design Name
              </span>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-200 px-2.5 py-1.5 text-[12px] text-zinc-900 outline-none focus:border-zinc-400"
                placeholder={`Untitled ${formatLabel}`}
              />
            </label>

            <div className="shrink-0">
              <p className="mb-1 text-center text-[10px] font-medium text-zinc-500">
                Design Option
              </p>
              <div className="space-y-1.5">
                <div className="grid grid-cols-2 gap-1.5">
                  {FORMAT_OPTIONS.filter((f) => f.cluster === "layout").map(
                    ({ id, label, deliverable }) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setFormat(id)}
                        title={deliverable}
                        className={`cursor-pointer rounded-lg border px-1 py-2 text-[11px] font-medium ${
                          format === id
                            ? "border-zinc-900 bg-zinc-900 text-white"
                            : "border-zinc-200 bg-white text-zinc-800 hover:bg-zinc-50"
                        }`}
                      >
                        {label}
                      </button>
                    ),
                  )}
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {FORMAT_OPTIONS.filter((f) => f.cluster === "narrative").map(
                    ({ id, label, deliverable }) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setFormat(id)}
                        title={`${deliverable} · Shared Exports (no Workflow)`}
                        className={`cursor-pointer rounded-lg border px-1 py-2 text-[11px] font-medium ${
                          format === id
                            ? "border-zinc-900 bg-zinc-900 text-white"
                            : "border-zinc-200 bg-white text-zinc-800 hover:bg-zinc-50"
                        }`}
                      >
                        {label}
                      </button>
                    ),
                  )}
                </div>
                <p className="text-center text-[9.5px] leading-snug text-zinc-400">
                  Frame & Presentation · Workflow · Docs & Storymap · Shared
                  Exports
                </p>
              </div>
            </div>

            {/* Fixed-height area so Frame/Docs/Storymap don't resize the dialog */}
            <div className="flex min-h-0 flex-1 flex-col">
              <p className="mb-1 shrink-0 text-center text-[10px] font-medium text-zinc-500">
                {showPageSizes
                  ? "Page Size"
                  : format === "presentation"
                    ? "Slide Size"
                    : "Color Palette"}
              </p>
              {format === "presentation" ? (
                <p className="rounded-lg border border-zinc-100 bg-zinc-50/80 px-3 py-6 text-center text-[12px] text-zinc-600">
                  Slides are 16:9.
                </p>
              ) : showPageSizes ? (
                <>
                  <div className="grid min-h-[120px] grid-cols-3 content-start gap-1.5">
                    {sizePresets.map((p) => {
                      const active = p.id === selectedPreset.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setPageSizeId(p.id)}
                          title={`${p.width}×${p.height}px`}
                          className={`cursor-pointer rounded-lg border px-1.5 py-2 text-center ${
                            active
                              ? "border-zinc-900 ring-1 ring-zinc-900"
                              : "border-zinc-200 hover:border-zinc-300"
                          }`}
                        >
                          <span className="block text-[11px] font-semibold leading-tight text-zinc-900">
                            {shortSizeLabel(p.id, p.label)}
                          </span>
                        </button>
                      );
                    })}
                    {hasCustom ? (
                      <button
                        type="button"
                        onClick={() => setPageSizeId("custom")}
                        className={`cursor-pointer rounded-lg border px-1.5 py-2 text-[11px] font-semibold ${
                          selectedPreset.id === "custom"
                            ? "border-zinc-900 text-zinc-900 ring-1 ring-zinc-900"
                            : "border-zinc-200 text-zinc-900 hover:border-zinc-300"
                        }`}
                      >
                        Custom
                      </button>
                    ) : null}
                  </div>

                  {selectedPreset.id === "custom" && hasCustom ? (
                    <div className="mt-2 shrink-0 space-y-1.5 rounded-lg border border-zinc-100 bg-zinc-50/70 p-2">
                      <div className="flex items-center justify-center gap-1">
                        {(["px", "in", "cm"] as const).map((u) => (
                          <button
                            key={u}
                            type="button"
                            onClick={() => switchUnit(u)}
                            className={`cursor-pointer rounded px-2 py-0.5 text-[10px] font-medium ${
                              customUnit === u
                                ? "bg-zinc-900 text-white"
                                : "bg-white text-zinc-600 hover:bg-zinc-100"
                            }`}
                          >
                            {u}
                          </button>
                        ))}
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <label className="block">
                          <span className="text-[9px] font-medium text-zinc-500">
                            Width
                          </span>
                          <input
                            type="number"
                            min={customUnit === "px" ? 120 : 0.5}
                            step={customUnit === "px" ? 1 : 0.01}
                            value={customW}
                            onChange={(e) =>
                              setCustomW(Number(e.target.value) || 0)
                            }
                            className="no-spin mt-0.5 w-full rounded border border-zinc-200 bg-white px-2 py-1 text-[11px] outline-none focus:border-zinc-400"
                          />
                        </label>
                        <label className="block">
                          <span className="text-[9px] font-medium text-zinc-500">
                            Height
                          </span>
                          <input
                            type="number"
                            min={customUnit === "px" ? 120 : 0.5}
                            step={customUnit === "px" ? 1 : 0.01}
                            value={customH}
                            onChange={(e) =>
                              setCustomH(Number(e.target.value) || 0)
                            }
                            className="no-spin mt-0.5 w-full rounded border border-zinc-200 bg-white px-2 py-1 text-[11px] outline-none focus:border-zinc-400"
                          />
                        </label>
                      </div>
                    </div>
                  ) : null}
                </>
              ) : (
                <div className="grid min-h-0 grid-cols-3 content-stretch gap-1.5">
                  {STORYMAP_THEME_PICKER.map((t) => {
                    const active = storymapTheme === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setStorymapTheme(t.id)}
                        title={`${t.label} — change later in Style`}
                        className={`flex cursor-pointer flex-col rounded-lg border p-1.5 text-left ${
                          active
                            ? "border-zinc-900 ring-1 ring-zinc-900"
                            : "border-zinc-200 hover:border-zinc-300"
                        }`}
                      >
                        <span
                          className="mb-1 block h-8 w-full rounded-sm ring-1 ring-black/10"
                          style={{
                            background: `linear-gradient(145deg, ${t.coverPanel} 0%, ${t.accent} 48%, ${t.bg} 48%, ${t.bg} 100%)`,
                          }}
                          aria-hidden
                        />
                        <span
                          className="truncate text-center text-[10px] font-semibold text-zinc-900"
                          style={{ fontFamily: t.displayFont }}
                        >
                          {t.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Bottom ribbon */}
          <div className="flex shrink-0 items-center justify-between gap-2 border-t border-zinc-100 px-4 py-2.5">
            <button
              type="button"
              onClick={() => setTemplateOpen(true)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-zinc-800 hover:bg-zinc-50"
              title={`${formatLabel} templates`}
            >
              <LayoutTemplate className="size-3.5" strokeWidth={1.75} />
              Template
            </button>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onClose}
                className="cursor-pointer rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-zinc-800 hover:bg-zinc-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={createBlank}
                className="cursor-pointer rounded-lg bg-zinc-900 px-3 py-1.5 text-[11px] font-medium text-white hover:bg-zinc-800"
              >
                Select Blank
              </button>
            </div>
          </div>
        </div>
      </div>

      {templateOpen ? (
        <TemplatePickerModal
          format={format}
          onClose={() => setTemplateOpen(false)}
          onUse={applyTemplate}
          onSelectBlank={() => {
            setTemplateOpen(false);
            createBlank();
          }}
          onCancel={() => setTemplateOpen(false)}
        />
      ) : null}
    </>
  );
}

function TemplatePickerModal({
  format,
  onClose,
  onUse,
  onSelectBlank,
  onCancel,
}: {
  format: DesignFormat;
  onClose: () => void;
  onUse: (t: LibraryTemplate) => void;
  onSelectBlank: () => void;
  onCancel: () => void;
}) {
  const [scope, setScope] = useState<"public" | "private">("public");
  const [q, setQ] = useState("");
  const [tick, setTick] = useState(0);
  const formatLabel =
    FORMAT_OPTIONS.find((f) => f.id === format)?.label || "Design";

  useEffect(() => {
    void import("@/lib/static-templates").then(({ hydrateStaticTemplatesFromServer }) =>
      hydrateStaticTemplatesFromServer().then(() => setTick((n) => n + 1)),
    );
  }, [scope, format]);

  const catalog = useMemo(() => {
    void tick;
    return listLibraryTemplates({ scope, format });
  }, [scope, format, tick]);

  const filtered = catalog.filter(
    (t) => !q.trim() || t.name.toLowerCase().includes(q.toLowerCase()),
  );
  const [selectedId, setSelectedId] = useState(filtered[0]?.id || "");
  const selected = catalog.find((t) => t.id === selectedId) || filtered[0];

  useEffect(() => {
    const id = window.setTimeout(() => {
      if (filtered.length && !filtered.some((t) => t.id === selectedId)) {
        setSelectedId(filtered[0]!.id);
      }
      if (!filtered.length) setSelectedId("");
    }, 0);
    return () => window.clearTimeout(id);
  }, [scope, q, format, selectedId, filtered]);

  return (
    <div className="fixed inset-0 z-[370] flex items-center justify-center bg-black/35 p-4 backdrop-blur-[2px]">
      <div className="flex max-h-[min(560px,90vh)] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-100 px-4 py-2.5">
          <h3 className="text-[13px] font-semibold text-zinc-900">
            Use Template · {formatLabel}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
          >
            <X className="size-4" />
          </button>
        </div>
        <div className="flex min-h-0 flex-1">
          <aside className="flex w-52 shrink-0 flex-col border-r border-zinc-100">
            <div className="flex gap-1 border-b border-zinc-100 p-2">
              {(["public", "private"] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setScope(s)}
                  className={`flex-1 rounded px-2 py-1 text-[10px] font-medium capitalize ${
                    scope === s
                      ? "bg-zinc-900 text-white"
                      : "text-zinc-600 hover:bg-zinc-50"
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
            <div className="border-b border-zinc-100 p-2">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-2 size-3 -translate-y-1/2 text-zinc-400" />
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Search…"
                  className="w-full rounded border border-zinc-200 py-1 pr-2 pl-7 text-[10px] outline-none"
                />
              </div>
            </div>
            <div className="no-scrollbar flex-1 overflow-y-auto p-1.5">
              {filtered.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSelectedId(t.id)}
                  className={`mb-0.5 w-full rounded px-2 py-1.5 text-left text-[11px] ${
                    selected?.id === t.id
                      ? "bg-zinc-100 font-medium text-zinc-900"
                      : "text-zinc-700 hover:bg-zinc-50"
                  }`}
                >
                  {t.name}
                </button>
              ))}
              {!filtered.length ? (
                <p className="px-2 py-6 text-center text-[10px] text-zinc-400">
                  No templates
                </p>
              ) : null}
            </div>
          </aside>
          <div className="no-scrollbar min-w-0 flex-1 overflow-y-auto p-4">
            {selected ? (
              <>
                <TemplateLayoutPreview
                  layout={selected.layout}
                  className="mb-3 min-h-[140px]"
                />
                <h4 className="text-[13px] font-semibold text-zinc-900">
                  {selected.name}
                </h4>
                <p className="mt-1 text-[11px] text-zinc-500">
                  {selected.description}
                </p>
              </>
            ) : (
              <p className="py-12 text-center text-[11px] text-zinc-400">
                Select a template
              </p>
            )}
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-zinc-100 px-4 py-2.5">
          <button
            type="button"
            onClick={onSelectBlank}
            className="rounded-md px-2.5 py-1.5 text-[11px] font-medium text-zinc-600 hover:bg-zinc-50"
          >
            Select Blank
          </button>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-md border border-zinc-200 px-2.5 py-1.5 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!selected?.layout}
              onClick={() => selected && onUse(selected)}
              className="rounded-md bg-zinc-900 px-3 py-1.5 text-[11px] font-semibold text-white disabled:opacity-40"
            >
              Use Template
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
