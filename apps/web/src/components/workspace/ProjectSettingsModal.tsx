"use client";

import { useEffect, useState, type ReactNode } from "react";

import {
  ANALYSIS_CRS_HELPER,
  ANALYSIS_CRS_OPTIONS,
  analysisCrsLabel,
} from "@/lib/analysis-crs";
import { BASEMAP_PICKER_OPTIONS, normalizeBasemapId } from "@/lib/basemap-tiles";
import type { Project } from "@/lib/projects";
import {
  normalizeDesignPageSizePref,
  normalizeNumberDateFormat,
  type DesignPageSizePref,
  type NumberDateFormat,
} from "@/lib/project-format";
import { titleCaseWords } from "@/lib/title-case";
import type { WorkspaceSnapshot } from "@/lib/workspace-board";

type SettingsTab = "workspace" | "map" | "group";

type GroupPolicy = {
  allowAddTabs?: boolean;
  allowAddLayers?: boolean;
  allowAddMapBlocks?: boolean;
  allowAddSources?: boolean;
};

export type ProjectCollabAcl = {
  group_id?: string | null;
  group_role?: string | null;
  policy?: GroupPolicy;
};

const SETTINGS_DEFAULTS: Partial<WorkspaceSnapshot> = {
  chromeDensity: "compact",
  measurementSystem: "imperial",
  defaultBasemap: "positron",
  defaultDesignPageSize: "follow",
  numberDateFormat: "us",
  coordinateDisplay: "decimal",
  symbologyOpensSplit: true,
  zoomOnFeatureClick: true,
  featureClickZoomNudge: 1.5,
  designZoomStepped: true,
  docsShowWordCount: true,
  spellCheckEnabled: true,
  showAutomationHints: false,
  useFieldAlias: true,
  mapTabOpensSplit: true,
  designTabOpensBoardFull: true,
  analysisSheetsOpensBoardFull: true,
  sourceAiBundlePdfs: false,
  searchAiTestSampleMode: "percent",
  searchAiTestSamplePercent: 3,
  searchAiTestSampleCount: 10,
  researchEffort: "standard",
  locateProvider: "places_then_nominatim",
};

const TAB_RESET: Record<SettingsTab, (keyof WorkspaceSnapshot)[]> = {
  workspace: [
    "measurementSystem",
    "chromeDensity",
    "symbologyOpensSplit",
    "zoomOnFeatureClick",
    "featureClickZoomNudge",
    "designZoomStepped",
    "docsShowWordCount",
    "spellCheckEnabled",
    "showAutomationHints",
    "useFieldAlias",
    "mapTabOpensSplit",
    "designTabOpensBoardFull",
    "analysisSheetsOpensBoardFull",
    "sourceAiBundlePdfs",
    "searchAiTestSampleMode",
    "searchAiTestSamplePercent",
    "searchAiTestSampleCount",
    "researchEffort",
    "locateProvider",
  ],
  map: [
    "defaultBasemap",
    "defaultDesignPageSize",
    "numberDateFormat",
  ],
  group: [],
};

export function ProjectSettingsModal({
  project,
  snapshot,
  onPatch,
  onProjectChange,
  onToast,
  onClose,
}: {
  project: Project;
  snapshot: WorkspaceSnapshot;
  onPatch: (patch: Partial<WorkspaceSnapshot>) => void;
  onProjectChange: (p: Project) => void;
  onToast: (msg: string) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<SettingsTab>("workspace");
  const [analysisBusy, setAnalysisBusy] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [customEpsg, setCustomEpsg] = useState("");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const tabs: { id: SettingsTab; label: string }[] = [
    { id: "workspace", label: "Workspace" },
    { id: "map", label: "Map & Export" },
  ];

  const measurement =
    snapshot.measurementSystem === "metric" ? "metric" : "imperial";
  const chromeDensity =
    snapshot.chromeDensity === "standard" ? "standard" : "compact";
  const pagePref = normalizeDesignPageSizePref(snapshot.defaultDesignPageSize);
  const numberDate = normalizeNumberDateFormat(snapshot.numberDateFormat);
  const basemap = normalizeBasemapId(snapshot.defaultBasemap);

  function resetTab() {
    const keys = TAB_RESET[tab];
    if (!keys.length) return;
    const patch: Partial<WorkspaceSnapshot> = {};
    for (const k of keys) {
      (patch as Record<string, unknown>)[k] = SETTINGS_DEFAULTS[k];
    }
    onPatch(patch);
  }

  async function saveAnalysisSrid(srid: number) {
    setAnalysisBusy(true);
    setAnalysisError(null);
    try {
      const res = await fetch(`/api/projects/${project.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ analysis_srid: srid }),
      });
      const data = (await res.json().catch(() => ({}))) as Project & {
        detail?: string;
      };
      if (!res.ok) {
        setAnalysisError(
          typeof data.detail === "string"
            ? data.detail
            : "Could not update the analysis coordinate system",
        );
        return;
      }
      onProjectChange(data);
      setCustomEpsg("");
    } catch {
      setAnalysisError("Could not update the analysis coordinate system");
    } finally {
      setAnalysisBusy(false);
    }
  }


  return (
    <div
      className="fixed inset-0 z-[400] flex items-center justify-center bg-black/30 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-labelledby="project-settings-title"
        className="flex h-[min(680px,calc(100vh-2rem))] w-full max-w-4xl overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-2xl"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <aside className="w-[11rem] shrink-0 border-r border-zinc-100 bg-zinc-50/80 py-3">
          <p
            id="project-settings-title"
            className="px-3 pb-2 text-[13px] font-semibold text-zinc-500"
          >
            Project Settings
          </p>
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`block w-full border-l-2 px-3 py-2 text-left text-[13px] ${
                tab === t.id
                  ? "border-violet-600 bg-white font-medium text-violet-700"
                  : "border-transparent text-zinc-600 hover:bg-white/70"
              }`}
            >
              {t.label}
            </button>
          ))}
        </aside>
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-center justify-between gap-3 border-b border-zinc-100 px-4 py-3">
            <h2 className="min-w-0 truncate text-[15px] font-semibold text-zinc-900">
              {project.name}
            </h2>
            <button
              type="button"
              onClick={onClose}
              title="Close"
              className="shrink-0 rounded-md p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
            >
              ✕
            </button>
          </div>
          <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-4 py-3">
            {tab === "workspace" ? (
              <div className="space-y-3">
                <SettingsSection title="Study">
                  <SettingsRow wide label="Units">
                    <Segmented
                      value={measurement}
                      onChange={(v) =>
                        onPatch({ measurementSystem: v as "metric" | "imperial" })
                      }
                      options={[
                        ["imperial", "Imperial"],
                        ["metric", "Metric"],
                      ]}
                    />
                  </SettingsRow>
                  <div className="col-span-full space-y-1.5 py-1.5">
                    <label className="block text-[13px] font-medium text-zinc-800">
                      Coordinate system for analysis
                      <select
                        className="mt-1 w-full rounded-md border border-zinc-200 bg-white px-2 py-1.5 text-[12px] font-normal"
                        disabled={analysisBusy}
                        value={String(project.analysis_srid || 3310)}
                        onChange={(e) => {
                          const next = Number(e.target.value);
                          if (Number.isFinite(next)) void saveAnalysisSrid(next);
                        }}
                      >
                        {ANALYSIS_CRS_OPTIONS.map((row) => (
                          <option key={row.epsg} value={row.epsg}>
                            {row.epsg} · {row.name} ({row.units})
                          </option>
                        ))}
                        {project.analysis_srid &&
                        !ANALYSIS_CRS_OPTIONS.some(
                          (row) => row.epsg === project.analysis_srid,
                        ) ? (
                          <option value={project.analysis_srid}>
                            {analysisCrsLabel(project.analysis_srid)}
                          </option>
                        ) : null}
                      </select>
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        className="min-w-0 flex-1 rounded-md border border-zinc-200 px-2 py-1 text-[12px]"
                        inputMode="numeric"
                        placeholder="Advanced: custom EPSG code"
                        value={customEpsg}
                        disabled={analysisBusy}
                        onChange={(e) => setCustomEpsg(e.target.value)}
                      />
                      <button
                        type="button"
                        disabled={analysisBusy || !customEpsg.trim()}
                        className="rounded-md border border-zinc-200 px-2 text-[12px] text-zinc-700 disabled:opacity-40"
                        onClick={() => {
                          const next = Number(customEpsg.trim());
                          if (!Number.isFinite(next)) {
                            setAnalysisError("Enter an EPSG code, such as 3310.");
                            return;
                          }
                          void saveAnalysisSrid(next);
                        }}
                      >
                        Apply
                      </button>
                    </div>
                    <p className="text-[11px] leading-snug text-zinc-500">
                      {ANALYSIS_CRS_HELPER}
                    </p>
                    {analysisError ? (
                      <p className="text-[11px] leading-snug text-red-700">
                        {analysisError}
                      </p>
                    ) : null}
                  </div>
                </SettingsSection>

                <SettingsSection title="Layout">
                  <SettingsRow wide label="Tool Size">
                    <Segmented
                      value={chromeDensity}
                      onChange={(v) =>
                        onPatch({ chromeDensity: v as "compact" | "standard" })
                      }
                      options={[
                        ["compact", "Compact"],
                        ["standard", "Standard"],
                      ]}
                    />
                  </SettingsRow>
                  <ToggleRow
                    label="Split Map Tabs"
                    checked={snapshot.mapTabOpensSplit !== false}
                    onChange={(v) => onPatch({ mapTabOpensSplit: v })}
                  />
                  <ToggleRow
                    label="Fullscreen Design"
                    checked={snapshot.designTabOpensBoardFull !== false}
                    onChange={(v) => onPatch({ designTabOpensBoardFull: v })}
                  />
                  <ToggleRow
                    label="Fullscreen Analysis"
                    checked={snapshot.analysisSheetsOpensBoardFull !== false}
                    onChange={(v) => onPatch({ analysisSheetsOpensBoardFull: v })}
                  />
                  <ToggleRow
                    label="Split Symbology"
                    checked={snapshot.symbologyOpensSplit !== false}
                    onChange={(v) => onPatch({ symbologyOpensSplit: v })}
                  />
                </SettingsSection>

                <SettingsSection title="Map">
                  <ToggleRow
                    label="Zoom On Point Click"
                    checked={snapshot.zoomOnFeatureClick !== false}
                    onChange={(v) => onPatch({ zoomOnFeatureClick: v })}
                  />
                  {snapshot.zoomOnFeatureClick !== false ? (
                    <SettingsRow wide label="Point Zoom">
                      <Segmented
                        value={String(
                          snapshot.featureClickZoomNudge === 0.5 ||
                            snapshot.featureClickZoomNudge === 1 ||
                            snapshot.featureClickZoomNudge === 1.5 ||
                            snapshot.featureClickZoomNudge === 2.5 ||
                            snapshot.featureClickZoomNudge === 4
                            ? snapshot.featureClickZoomNudge
                            : 1.5,
                        )}
                        onChange={(v) =>
                          onPatch({
                            featureClickZoomNudge: Number(v) as
                              | 0.5
                              | 1
                              | 1.5
                              | 2.5
                              | 4,
                          })
                        }
                        options={[
                          ["0.5", "Subtle"],
                          ["1", "Slight"],
                          ["1.5", "Medium"],
                          ["2.5", "Strong"],
                          ["4", "Close"],
                        ]}
                      />
                    </SettingsRow>
                  ) : null}
                </SettingsSection>

                <SettingsSection title="Design">
                  <ToggleRow
                    label="Stepped Zoom"
                    checked={snapshot.designZoomStepped !== false}
                    onChange={(v) => onPatch({ designZoomStepped: v })}
                  />
                  <ToggleRow
                    label="Docs Word Count"
                    checked={snapshot.docsShowWordCount !== false}
                    onChange={(v) => onPatch({ docsShowWordCount: v })}
                  />
                  <ToggleRow
                    label="Spell Check"
                    checked={snapshot.spellCheckEnabled !== false}
                    onChange={(v) => onPatch({ spellCheckEnabled: v })}
                  />
                </SettingsSection>

                <SettingsSection title="Data">
                  <ToggleRow
                    label="Field Aliases"
                    checked={snapshot.useFieldAlias !== false}
                    onChange={(v) => onPatch({ useFieldAlias: v })}
                  />
                  <ToggleRow
                    label="Workflow Tips"
                    checked={snapshot.showAutomationHints === true}
                    onChange={(v) => onPatch({ showAutomationHints: v })}
                  />
                  <ToggleRow
                    label="Bundle Source PDFs"
                    checked={snapshot.sourceAiBundlePdfs === true}
                    onChange={(v) => onPatch({ sourceAiBundlePdfs: v })}
                  />
                </SettingsSection>
              </div>
            ) : null}

            {tab === "map" ? (
              <div className="space-y-1">
                <SettingsRow label="Default Basemap">
                  <Segmented
                    value={basemap}
                    onChange={(v) => onPatch({ defaultBasemap: v })}
                    options={BASEMAP_PICKER_OPTIONS.map(([id, label]) => [id, label])}
                  />
                </SettingsRow>
                <SettingsRow label="Default Page Size">
                  <Segmented
                    value={pagePref}
                    onChange={(v) =>
                      onPatch({
                        defaultDesignPageSize: v as DesignPageSizePref,
                      })
                    }
                    options={[
                      ["follow", "Follow Units"],
                      ["letter", "Letter"],
                      ["a4", "A4"],
                    ]}
                  />
                </SettingsRow>
                <SettingsRow label="Number And Date">
                  <Segmented
                    value={numberDate}
                    onChange={(v) =>
                      onPatch({ numberDateFormat: v as NumberDateFormat })
                    }
                    options={[
                      ["us", "US"],
                      ["eu", "EU"],
                      ["iso", "ISO"],
                    ]}
                  />
                </SettingsRow>
              </div>
            ) : null}
          </div>
          <div className="flex shrink-0 items-center justify-between border-t border-zinc-100 px-4 py-3">
            <button
              type="button"
              onClick={resetTab}
              className="text-[13px] text-zinc-600 hover:text-zinc-900"
            >
              Reset This Tab
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-md bg-zinc-900 px-3.5 py-1.5 text-[13px] font-medium text-white hover:bg-zinc-800"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function SettingsSection({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-lg border border-zinc-200 bg-zinc-50/80 px-3 py-2">
      <p className="mb-1 text-[12px] font-semibold text-zinc-700">{title}</p>
      {hint ? (
        <p className="mb-1 text-[11px] leading-relaxed text-zinc-500">{hint}</p>
      ) : null}
      <div className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">{children}</div>
    </section>
  );
}

function SettingsRow({
  label,
  hint,
  children,
  wide,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <div
      className={`flex items-center justify-between gap-4 py-1.5 ${
        wide ? "col-span-full" : ""
      }`}
    >
      <div className="min-w-0">
        <p className="text-[13px] font-medium text-zinc-800">{label}</p>
        {hint ? (
          <p className="mt-0.5 text-[11px] leading-snug text-zinc-500">{hint}</p>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </div>
  );
}

function ToggleRow({
  label,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label
      className={`flex items-center justify-between gap-3 py-1.5 ${
        disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"
      }`}
    >
      <span className="min-w-0 text-[13px] font-medium text-zinc-800">{label}</span>
      <span
        className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${
          checked ? "bg-violet-600" : "bg-zinc-300"
        }`}
      >
        <span
          className={`absolute top-0.5 size-4 rounded-full bg-white shadow transition-transform ${
            checked ? "translate-x-4" : "translate-x-0.5"
          }`}
        />
        <input
          type="checkbox"
          className="sr-only"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
        />
      </span>
    </label>
  );
}

function Segmented({
  value,
  onChange,
  options,
}: {
  value: string;
  onChange: (v: string) => void;
  options: readonly (readonly [string, string])[] | [string, string][];
}) {
  return (
    <div className="inline-flex max-w-[22rem] flex-wrap justify-end rounded-md border border-zinc-200 bg-zinc-50 p-0.5">
      {options.map(([id, label]) => (
        <button
          key={id}
          type="button"
          onClick={() => onChange(id)}
          className={`rounded px-2.5 py-1 text-[12px] font-medium ${
            value === id
              ? "bg-white text-zinc-900 shadow-sm"
              : "text-zinc-500 hover:text-zinc-800"
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
