"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  ArrowDownToLine,
  ArrowRightFromLine,
  Braces,
  CaseLower,
  CaseSensitive,
  CaseUpper,
  FileSpreadsheet,
  GitMerge,
  Hexagon,
  Landmark,
  Layers,
  Map as MapIcon,
  MapPin,
  Replace,
  Ruler,
  Table2,
  TextInitial,
  X,
  type LucideIcon,
} from "lucide-react";

import { FloatingPaneWindow } from "@/components/workspace/FloatingPaneWindow";
import {
  SHEET_FORMULA_CATEGORIES,
  SHEET_FORMULAS,
} from "@/lib/sheet-formulas/catalog";
import type { SheetFormulaCategory } from "@/lib/sheet-formulas/types";
import {
  SheetStatDashboard,
  type SheetInsightModel,
} from "@/components/workspace/sheets/SheetInsightPanes";
import { SheetVizGallery } from "@/components/workspace/sheets/SheetVizGallery";
import type { SheetJobIcon } from "@/lib/sheet-analysis";
import type { SheetVisualAsset } from "@/lib/sheet-visual-assets";
import type { FloatingPaneGeometry } from "@/lib/workspace-board";
import {
  SheetJobConfig,
  sheetJobNeedsConfig,
  type SheetJobConfigContext,
  type SheetJobDraft,
} from "@/components/workspace/sheets/SheetsJobConfig";

export type SheetJobPaneId =
  | "clean"
  | "research"
  | "locate"
  | "operations"
  | "toolbox"
  | "statistics"
  | "visualize"
  | "help";

export type SheetJobItem = {
  id: string;
  group: string;
  label: string;
  blurb: string;
  valid: boolean;
  reason: string;
  /** All rows vs the current row selection. */
  scoped?: boolean;
  /** Click runs the job immediately and leaves the pane. */
  instant?: boolean;
  icon?: SheetJobIcon;
};

const JOB_ICONS: Record<SheetJobIcon, LucideIcon> = {
  pin: MapPin,
  polygon: Hexagon,
  city: Landmark,
  area: Ruler,
  replace: Replace,
  "title-case": CaseSensitive,
  lower: CaseLower,
  upper: CaseUpper,
  sentence: TextInitial,
  pull: ArrowDownToLine,
  map: MapIcon,
  table: Table2,
  match: GitMerge,
  derive: Layers,
  "move-row": ArrowRightFromLine,
};

export type SheetHelpChapter = {
  id: string;
  title: string;
  body: string;
};

export const SHEET_JOB_PANE_GEOM: FloatingPaneGeometry = {
  x: 220,
  y: 96,
  w: 560,
  h: 400,
};

export const SHEET_CLEAN_PANE_GEOM: FloatingPaneGeometry = {
  x: 220,
  y: 96,
  w: 268,
  h: 360,
};

export const SHEET_HELP_CHAPTERS: SheetHelpChapter[] = [
  {
    id: "panes",
    title: "Job panes",
    body: "Clean, Toolbox, Statistics, Visualize, and Help each open a pane you can drag. It stays where you leave it. The line under the title is the selection: a column, several columns, a row, or cells such as B2 or B2:D8. In Toolbox, pick a job, set it up under the list, then Apply. Apply runs when those settings are valid.",
  },
  {
    id: "lock",
    title: "Locked sheets",
    body: "Attribute tables open view-only (light grey). Lock and Locked sit on the right of the ribbon, next to Saved view. Click Lock to freeze the sheet as it is. Hold Locked for 1 second — the control fills left to right — to edit again. Header rows keep the filter icon. Lat/lon and geometry columns stay locked after the sheet unlocks — hold the lock on that header for 1 second to edit the location.",
  },
  {
    id: "grid",
    title: "Selecting cells",
    body: "A B C is the letter rail (click to select a column). Click a cell to select it. Drag to select a range. Click # or Ctrl+A for the whole sheet. Double-click to edit. Right-click for cut, copy, paste, insert, and delete. Ctrl+C and Ctrl+V copy the selected cells. A CSV or spreadsheet paste lands in cells, and rows below the first 100 stay saved. One sheet holds 1,000,000 cells. Role → Header needs one whole row, and only one header per sheet. Role → Geospatial Data needs whole columns and opens a pane to name latitude, longitude, address, or geometry.",
  },
  {
    id: "clean",
    title: "Clean",
    body: "Find & Replace closes this pane and opens the card in the upper right. Capitalize rewrites a text column. A numeric column is marked numbers, and those options stay off.",
  },
  {
    id: "toolbox",
    title: "Toolbox: columns",
    body: "Find Coordinates reads a name column and adds Latitude, Longitude, and Address. Within Polygon copies a field from the polygon that contains each row. Within City adds one City column. Pull from dataset copies a column from a layer, Map features adds one row per feature, From table looks up a file or layer, and Match fields joins two sources. Area, length, and perimeter are under Calculate. To look up another sheet, use a formula: =VLOOKUP(A2, 'Other'!A:A, 'Other'!C:C).",
  },
  {
    id: "charts",
    title: "Statistics and Visualize",
    body: "Statistics lists the figures that fit, with a chart beside them when the selection can support one. Visualize draws each chart from the selected columns. Choosing one widens the pane: data options on the left, appearance on the right.",
  },
  {
    id: "upload",
    title: "Upload and export",
    body: "Export opens a menu for GeoJSON, CSV, and Move to Map.",
  },
];

const PANE_TITLE: Record<SheetJobPaneId, string> = {
  clean: "Clean",
  research: "Research",
  locate: "Locate",
  operations: "Operations",
  toolbox: "Toolbox",
  statistics: "Statistics",
  visualize: "Visualize",
  help: "Help",
};

const optionBtn =
  "rounded border border-violet-200 bg-violet-50/80 px-2 py-1.5 text-left text-[12px] text-zinc-800 hover:border-violet-300 hover:bg-violet-50";
const optionBtnOn =
  "rounded border border-violet-500 bg-violet-100 px-2 py-1.5 text-left text-[12px] font-semibold text-zinc-900";
const optionBtnMuted =
  "rounded border border-zinc-200 bg-zinc-50 px-2 py-1.5 text-left text-[12px] text-zinc-400";

export function SheetsJobPane({
  pane,
  targetLabel,
  jobs,
  rowScopeReady,
  geometry,
  onGeometryChange,
  onApply,
  onClose,
  minW = 420,
  minH = 280,
  insight = null,
  jobConfig = null,
  applyBusy = false,
  initialJobId = null,
}: {
  pane: SheetJobPaneId;
  targetLabel: string;
  jobs: SheetJobItem[];
  rowScopeReady: boolean;
  geometry: FloatingPaneGeometry;
  onGeometryChange: (geometry: FloatingPaneGeometry) => void;
  onApply: (
    jobId: string,
    scope: "all" | "selected",
    draft?: SheetJobDraft | null,
  ) => void;
  onClose: () => void;
  minW?: number;
  minH?: number;
  insight?: SheetInsightModel | null;
  /** Research and Operations settings. Null on the other panes. */
  jobConfig?: SheetJobConfigContext | null;
  applyBusy?: boolean;
  /** Opens with this job already chosen. */
  initialJobId?: string | null;
}) {
  const [picked, setPicked] = useState<string | null>(initialJobId);
  const [scope, setScope] = useState<"all" | "selected">("all");
  const [query, setQuery] = useState("");
  const [jobDraft, setJobDraft] = useState<SheetJobDraft | null>(null);
  const [helpTab, setHelpTab] = useState<"guide" | "functions">("guide");
  const [fnCategory, setFnCategory] = useState<SheetFormulaCategory | "all">("all");
  const [areaUnit, setAreaUnit] = useState<"ft2" | "m2">("ft2");

  useEffect(() => {
    const id = window.setTimeout(() => {
      setPicked(initialJobId);
      setScope("all");
      setQuery("");
      setJobDraft(null);
      setHelpTab("guide");
      setFnCategory("all");
      setAreaUnit("ft2");
    }, 0);
    return () => window.clearTimeout(id);
  }, [pane, initialJobId]);

  const job = jobs.find((item) => item.id === picked) || null;
  const needsConfig = Boolean(job && sheetJobNeedsConfig(job.id));
  const scopeBlocked = Boolean(
    job?.scoped && scope === "selected" && !rowScopeReady,
  );
  const configBlocked = needsConfig && (!jobConfig || !jobDraft?.ready);
  const canApply =
    Boolean(job?.valid) && !scopeBlocked && !configBlocked && !applyBusy;
  const applyReason = !job
    ? ""
    : !job.valid
      ? job.reason
      : scopeBlocked
        ? "Select a row first."
        : needsConfig && jobDraft && !jobDraft.ready
          ? jobDraft.reason
          : job.blurb;

  const chapters = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return SHEET_HELP_CHAPTERS;
    return SHEET_HELP_CHAPTERS.filter(
      (chapter) =>
        chapter.title.toLowerCase().includes(q) ||
        chapter.body.toLowerCase().includes(q),
    );
  }, [query]);

  const functionGroups = useMemo(() => {
    const q = query.trim().toLowerCase();
    return SHEET_FORMULA_CATEGORIES.map((category) => ({
      ...category,
      items: SHEET_FORMULAS.filter((fn) => {
        if (fnCategory !== "all" && fn.category !== fnCategory) return false;
        if (fn.category !== category.id) return false;
        if (!q) return true;
        const alias = (fn.aliases || []).join(" ");
        return (
          fn.name.toLowerCase().includes(q) ||
          fn.signature.toLowerCase().includes(q) ||
          fn.hint.toLowerCase().includes(q) ||
          alias.toLowerCase().includes(q)
        );
      }),
    })).filter((category) => category.items.length > 0);
  }, [fnCategory, query]);

  const groups: { name: string; items: SheetJobItem[] }[] = [];
  for (const item of jobs) {
    const found = groups.find((group) => group.name === item.group);
    if (found) found.items.push(item);
    else groups.push({ name: item.group, items: [item] });
  }

  return (
    <FloatingPaneWindow
      paneId="sheet-job"
      title={PANE_TITLE[pane]}
      open
      geometry={geometry}
      onGeometryChange={onGeometryChange}
      onClose={onClose}
      minW={minW}
      minH={minH}
    >
      <div className="flex h-full min-h-0 flex-col" data-sheet-job-pane="">
        <p className="shrink-0 border-b border-zinc-100 bg-zinc-100 px-3 py-1.5 text-[11px] text-zinc-700">
          Working on{" "}
          <span className="font-semibold text-zinc-900">{targetLabel}</span>
        </p>
        {pane === "help" ? (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex gap-1 px-3 pt-2">
              {(
                [
                  ["guide", "Guide"],
                  ["functions", "Functions"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setHelpTab(id)}
                  className={
                    helpTab === id
                      ? "rounded-sm bg-zinc-200 px-2 py-0.5 text-[11px] font-medium text-zinc-900"
                      : "rounded-sm px-2 py-0.5 text-[11px] text-zinc-500 hover:bg-zinc-100"
                  }
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="px-3 pt-2">
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={helpTab === "functions" ? "Search functions" : "Search help"}
                aria-label={helpTab === "functions" ? "Search functions" : "Search help"}
                className="w-full rounded border border-zinc-200 px-2 py-1 text-[12px] text-zinc-800 outline-none focus:border-zinc-400"
              />
            </div>
            {helpTab === "functions" ? (
              <div className="flex gap-1 overflow-x-auto px-3 pt-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                <button
                  type="button"
                  onClick={() => setFnCategory("all")}
                  className={
                    fnCategory === "all"
                      ? "shrink-0 rounded-sm bg-zinc-200 px-1.5 py-0.5 text-[10px] font-medium text-zinc-900"
                      : "shrink-0 rounded-sm px-1.5 py-0.5 text-[10px] text-zinc-500 hover:bg-zinc-100"
                  }
                >
                  All
                </button>
                {SHEET_FORMULA_CATEGORIES.map((category) => (
                  <button
                    key={category.id}
                    type="button"
                    onClick={() => setFnCategory(category.id)}
                    className={
                      fnCategory === category.id
                        ? "shrink-0 rounded-sm bg-zinc-200 px-1.5 py-0.5 text-[10px] font-medium text-zinc-900"
                        : "shrink-0 rounded-sm px-1.5 py-0.5 text-[10px] text-zinc-500 hover:bg-zinc-100"
                    }
                  >
                    {category.label}
                  </button>
                ))}
              </div>
            ) : null}
            <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {helpTab === "guide" ? (
                chapters.length ? (
                  chapters.map((chapter) => (
                    <section key={chapter.id} className="mb-3">
                      <h3 className="text-[12px] font-semibold text-zinc-800">
                        {chapter.title}
                      </h3>
                      <p className="mt-1 text-[11px] leading-snug text-zinc-600">
                        {chapter.body}
                      </p>
                    </section>
                  ))
                ) : (
                  <p className="text-[11px] text-zinc-400">No matching topics.</p>
                )
              ) : functionGroups.length ? (
                <>
                  <p className="mb-2 text-[11px] leading-snug text-zinc-500">
                    Text counts as 0 in math. Dates are YYYY-MM-DD text. LOOKUP, FIRST, and JOIN still fill a column from another sheet.
                  </p>
                  {functionGroups.map((category) => (
                    <section key={category.id} className="mb-3">
                      <h3 className="text-[11px] font-semibold tracking-wide text-zinc-500 uppercase">
                        {category.label}
                      </h3>
                      {category.items.map((fn) => (
                        <div key={fn.name} className="mt-1.5">
                          <p className="font-mono text-[11px] font-semibold text-[#1e3a8a]">
                            {fn.name}
                            {fn.aliases?.length ? (
                              <span className="ml-1 font-sans text-[10px] font-normal text-zinc-400">
                                {fn.aliases.join(", ")}
                              </span>
                            ) : null}
                          </p>
                          <p className="font-mono text-[10px] text-zinc-500">{fn.signature}</p>
                          <p className="text-[11px] leading-snug text-zinc-600">{fn.hint}</p>
                        </div>
                      ))}
                    </section>
                  ))}
                </>
              ) : (
                <p className="text-[11px] text-zinc-400">No matching functions.</p>
              )}
            </div>
          </div>
        ) : pane === "statistics" && insight ? (
          <SheetStatDashboard model={insight} />
        ) : pane === "visualize" && insight ? (
          <SheetVizGallery
            model={insight}
            onExpanded={(open) =>
              onGeometryChange({
                ...geometry,
                w: open ? Math.max(geometry.w, 960) : 560,
                h: open ? Math.max(geometry.h, 540) : 400,
              })
            }
          />
        ) : (
          <>
            <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2 [scrollbar-width:thin]">
              <div
                className={pane === "clean" ? "flex flex-col gap-3" : "grid gap-4"}
                style={
                  pane === "clean"
                    ? undefined
                    : {
                        gridTemplateColumns: `repeat(${Math.max(groups.length, 1)}, minmax(0, 1fr))`,
                      }
                }
              >
                {groups.map((group) => {
                  const groupNote = group.items.find(
                    (item) => !item.instant && !item.valid,
                  )?.reason;
                  return (
                  <div key={group.name} className="min-w-0">
                    <p className="pb-1 text-[10px] font-semibold tracking-wide text-zinc-500 uppercase">
                      {group.name}
                    </p>
                    <div className="flex flex-col gap-1">
                      {group.items.map((item) => {
                        const muted = !item.valid && !item.instant;
                        const Icon = item.icon ? JOB_ICONS[item.icon] : null;
                        return (
                        <button
                          key={item.id}
                          type="button"
                          title={item.blurb || item.reason}
                          aria-disabled={muted}
                          onClick={() => {
                            if (item.instant) {
                              if (item.valid) onApply(item.id, scope, null);
                              else setPicked(item.id);
                              return;
                            }
                            if (item.id !== picked) setJobDraft(null);
                            setPicked(item.id);
                          }}
                          className={`inline-flex items-center gap-1.5 ${
                            muted
                              ? optionBtnMuted
                              : picked === item.id
                                ? optionBtnOn
                                : optionBtn
                          }`}
                        >
                          {Icon ? (
                            <Icon className="size-3.5 shrink-0" strokeWidth={1.75} />
                          ) : null}
                          {item.label}
                        </button>
                        );
                      })}
                    </div>
                    {pane === "clean" && groupNote ? (
                      <p className="mt-1 text-[11px] text-zinc-500">{groupNote}</p>
                    ) : null}
                  </div>
                  );
                })}
              </div>
              {job?.scoped ? (
                <div className="mt-3 flex gap-2">
                  {(
                    [
                      ["all", "All rows"],
                      ["selected", "Selected rows"],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setScope(id)}
                      className={scope === id ? optionBtnOn : optionBtn}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              ) : null}
              {job?.id === "square-footage" ? (
                <div className="mt-3 flex gap-2">
                  {(
                    [
                      ["ft2", "Square Footage (ft²)"],
                      ["m2", "Square Meters (m²)"],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setAreaUnit(id)}
                      className={areaUnit === id ? optionBtnOn : optionBtn}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              ) : null}
              {needsConfig && job && jobConfig ? (
                <div className="mt-3 border-t border-zinc-100 pt-3">
                  <SheetJobConfig
                    key={job.id}
                    jobId={job.id}
                    ctx={jobConfig}
                    onDraft={setJobDraft}
                  />
                </div>
              ) : null}
            </div>
            <div
              className={
                pane === "clean"
                  ? "flex shrink-0 items-center justify-end gap-2 px-3 pt-1 pb-2"
                  : "shrink-0 px-3 pt-1 pb-3"
              }
            >
              {applyReason ? (
                <p
                  className={
                    pane === "clean"
                      ? "mr-auto min-w-0 flex-1 truncate text-[11px] text-zinc-500"
                      : "mb-2 text-[11px] leading-snug text-zinc-500"
                  }
                >
                  {applyReason}
                </p>
              ) : null}
              <button
                type="button"
                disabled={!canApply}
                onClick={() =>
                  job &&
                  onApply(
                    job.id,
                    scope,
                    job.id === "square-footage"
                      ? {
                          ready: true,
                          reason: "",
                          payload: { jobId: "square-footage", unit: areaUnit },
                        }
                      : jobDraft,
                  )
                }
                className={
                  pane === "clean"
                    ? "shrink-0 rounded-md bg-zinc-900 px-3 py-1 text-[12px] font-medium text-white disabled:bg-zinc-100 disabled:text-zinc-400"
                    : "w-full rounded-md bg-zinc-900 py-2 text-[13px] font-medium text-white disabled:bg-zinc-100 disabled:text-zinc-400"
                }
              >
                {applyBusy ? "Applying…" : "Apply"}
              </button>
            </div>
          </>
        )}
      </div>
    </FloatingPaneWindow>
  );
}

export function SheetCenterPane({
  title,
  wide,
  onClose,
  children,
}: {
  title: string;
  wide?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    const id = window.setTimeout(() => setMounted(true), 0);
    return () => window.clearTimeout(id);
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector("[data-sheets-keep-alive='parked']")) return;
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  if (!mounted) return null;
  return createPortal(
    <div className="fixed inset-0 z-[400] flex items-center justify-center p-8">
      <button
        type="button"
        aria-label="Close"
        className="absolute inset-0 bg-zinc-900/10 backdrop-blur-[2px]"
        onClick={onClose}
      />
      <div
        data-sheet-center-pane=""
        className={`relative flex max-h-[min(34rem,calc(100dvh-4rem))] min-h-0 flex-col overflow-hidden rounded-lg border border-zinc-200 bg-white shadow-2xl ${
          wide
            ? "w-[min(52rem,calc(100vw-4rem))]"
            : "w-[min(28rem,calc(100vw-4rem))]"
        }`}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-zinc-100 px-4 py-2.5">
          <p className="min-w-0 flex-1 truncate text-[14px] font-semibold text-zinc-900">
            {title}
          </p>
          <button
            type="button"
            title="Close"
            aria-label="Close pane"
            onClick={onClose}
            className="inline-flex size-6 items-center justify-center rounded text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
          >
            <X className="size-3.5" strokeWidth={2} />
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

export function SheetVisualsPane({
  assets,
  designTabs,
  onOpen,
  onInsert,
  onClose,
}: {
  assets: SheetVisualAsset[];
  designTabs: { id: string; title: string }[];
  onOpen: (asset: SheetVisualAsset) => void;
  onInsert: (asset: SheetVisualAsset, designTabId: string) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [pickedId, setPickedId] = useState<string | null>(null);
  const shown = assets.filter((asset) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      asset.title.toLowerCase().includes(q) ||
      asset.kind.toLowerCase().includes(q) ||
      (asset.viz || "").toLowerCase().includes(q) ||
      asset.field.toLowerCase().includes(q)
    );
  });
  const picked = assets.find((asset) => asset.id === pickedId) || null;

  return (
    <SheetCenterPane title="Visuals" wide onClose={onClose}>
      <div className="px-4 pt-3">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search visuals"
          aria-label="Search visuals"
          className="w-full rounded border border-zinc-200 px-2 py-1.5 text-[13px] text-zinc-800 outline-none focus:border-zinc-400"
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {shown.length ? (
          <div className="grid grid-cols-3 gap-2">
            {shown.map((asset) => (
              <button
                key={asset.id}
                type="button"
                onClick={() => setPickedId(asset.id)}
                className={`rounded border px-2.5 py-2 text-left ${
                  pickedId === asset.id
                    ? "border-zinc-400 bg-zinc-100"
                    : "border-zinc-200 hover:bg-zinc-50"
                }`}
              >
                <span className="block truncate text-[12px] font-semibold text-zinc-900">
                  {asset.title}
                </span>
                <span className="mt-0.5 block truncate text-[10px] text-zinc-500">
                  {asset.kind === "stats"
                    ? asset.measure || "Statistic"
                    : asset.viz || asset.kind}
                  {asset.field ? ` · ${asset.field}` : ""}
                </span>
              </button>
            ))}
          </div>
        ) : (
          <p className="text-[12px] text-zinc-400">
            {assets.length ? "No matching visuals." : "No visuals yet."}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-zinc-100 px-4 py-3">
        <button
          type="button"
          disabled={!picked}
          onClick={() => picked && onOpen(picked)}
          className="rounded-md bg-zinc-900 px-3 py-1.5 text-[12px] font-medium text-white disabled:bg-zinc-100 disabled:text-zinc-400"
        >
          Open
        </button>
        {designTabs.length ? (
          designTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              disabled={!picked}
              onClick={() => picked && onInsert(picked, tab.id)}
              className="rounded-md border border-zinc-200 px-3 py-1.5 text-[12px] font-medium text-zinc-800 hover:bg-zinc-50 disabled:text-zinc-300"
            >
              Insert into {tab.title}
            </button>
          ))
        ) : (
          <p className="text-[11px] text-zinc-400">
            Open a Design tab to insert a visual there.
          </p>
        )}
      </div>
    </SheetCenterPane>
  );
}

export type SheetExportKind = "geojson" | "csv" | "movetomap";

const EXPORT_ICONS: Record<SheetExportKind, LucideIcon> = {
  geojson: Braces,
  csv: FileSpreadsheet,
  movetomap: MapPin,
};

export function SheetExportMenu({
  canExport,
  isGeospatial,
  canMoveToMap,
  onExport,
}: {
  canExport: boolean;
  /** Sheet is tied to geospatial data (coordinates/geometry). */
  isGeospatial: boolean;
  /** Sheet is backed by a real geospatial layer that can become a layer block. */
  canMoveToMap: boolean;
  onExport: (kind: SheetExportKind) => void;
}) {
  const downloads: {
    id: SheetExportKind;
    label: string;
    enabled: boolean;
    title: string;
  }[] = [
    {
      id: "geojson",
      label: "GeoJSON",
      // GeoJSON only makes sense for geospatial sheets.
      enabled: canExport && isGeospatial,
      title: !isGeospatial
        ? "Only geospatial sheets can export GeoJSON"
        : canExport
          ? "GeoJSON"
          : "Nothing to export yet",
    },
    {
      id: "csv",
      label: "CSV",
      enabled: canExport,
      title: canExport ? "CSV" : "Nothing to export yet",
    },
  ];
  const option = (
    item: (typeof downloads)[number],
  ) => {
    const Icon = EXPORT_ICONS[item.id];
    return (
      <button
        key={item.id}
        type="button"
        disabled={!item.enabled}
        title={item.title}
        onClick={() => onExport(item.id)}
        className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[12px] text-zinc-700 hover:bg-zinc-50 disabled:text-zinc-300"
      >
        <Icon className="size-3.5 shrink-0" strokeWidth={1.75} />
        {item.label}
      </button>
    );
  };

  return (
    <div
      data-sheet-export-menu=""
      className="absolute top-full right-0 z-50 mt-0.5 w-52 rounded border border-zinc-200 bg-white py-1 shadow-lg"
    >
      {downloads.map(option)}
      <div className="mx-2 my-1 border-t border-zinc-100" />
      {option({
        id: "movetomap",
        label: "Move to Map",
        enabled: canMoveToMap,
        title: canMoveToMap
          ? "Add a layer block. If this layer is already on the board, add a copy."
          : "Only geospatial layers can be moved to the map",
      })}
    </div>
  );
}
