"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Check,
  Copy,
  Download,
  Loader2,
  Lock,
  MapPinned,
  Play,
  Search,
  X,
} from "lucide-react";

import { InfoTip } from "@/components/ui/InfoTip";
import { DesignConfirmDialog } from "@/components/workspace/design/DesignConfirmDialog";
import { automationProductLabel } from "@/lib/design-document";
import { isDrawnBoundaryType } from "@/lib/study-area-shapes";
import {
  ensureStudyAreaSheetPreviews,
  isStudyAreaSheetVariable,
  sheetCellPreviewValue,
  slugifyWorkflowVariableKey,
  syncSheetRowsToStudyAreas,
  touchWorkflow,
  addCustomStudyArea,
  type WorkflowDefinition,
  type WorkflowExportFormat,
  type WorkflowExportResolution,
  type WorkflowPackaging,
  type WorkflowSheetRow,
  type WorkflowStudyArea,
} from "@/lib/workflow";
import { DERIVED_AGG_OPTIONS } from "@/lib/workflow-derived";
import { geometryFromStudyAreaDisplay } from "@/lib/workflow-materialize";
import { FILE_NAME_PRESETS } from "@/lib/workflow-export";
import {
  downloadWorkflowSummaryCsv,
  planWorkflowSummary,
} from "@/lib/workflow-chart-summary";
import { listWorkflowPublishableMaps } from "@/lib/workflow-publish-collection";
import { FileNamePatternEditor } from "@/components/workspace/workflow/FileNamePatternEditor";
import { APP_LIMITS } from "@/lib/app-limits";
import { validateWorkflow } from "@/lib/workflow-validate";

type CountyOption = { name: string; fips?: string | null };

import type { WorkflowPreviewSession } from "@/lib/workflow-prepare";

type Props = {
  workflow: WorkflowDefinition;
  projectId: string;
  projectName: string;
  /** Total counties available in the dataset. */
  countyDatasetCount?: number;
  counties: CountyOption[];
  countiesLoading?: boolean;
  sheetDirty: boolean;
  running: boolean;
  runMessage?: string | null;
  runLog?: string[];
  showRemindBanner: boolean;
  onDismissRemind: () => void;
  onChange: (next: WorkflowDefinition) => void;
  onSheetDirtyChange: (dirty: boolean) => void;
  onClose: () => void;
  onValidateAndRun: () => void;
  onExportPrepared?: () => void;
  /** Frame only — publish prepared map embeds as a Collection. */
  onPublishCollection?: () => void;
  publishingCollection?: boolean;
  previewSession?: WorkflowPreviewSession | null;
  onPreviewRow?: (rowId: string) => void;
  /** Project boundary mode — county vs drawn shapes. */
  boundaryType?: string | null;
  /** Project study area display geom (for duplicating drawn boundaries). */
  projectStudyAreaDisplay?: Record<string, unknown> | null;
  onRemoveVariable?: (variableId: string) => void;
  /** Presentation Design slides for Template Slide picker. */
  presentationSlides?: { id: string; title: string; isWorkflowTemplate?: boolean }[];
  /** Keep filmstrip TEMPLATE marks in sync with Export range / checklist. */
  onSyncTemplateMarks?: (slideIds: string[]) => void;
};

type SectionId = "scope" | "sheet" | "validate" | "export";

const NAV: { id: SectionId; label: string }[] = [
  { id: "scope", label: "Study Area" },
  { id: "sheet", label: "Sheet" },
  { id: "validate", label: "Validate" },
  { id: "export", label: "Export" },
];

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function formatSeconds(total: number): string {
  if (total < 60) return `~${total}s`;
  const m = Math.floor(total / 60);
  const s = total % 60;
  return s ? `~${m}m ${s}s` : `~${m}m`;
}

/** Floating Scope pane body — Study Area / Sheet / Validate / Export for one Workflow. */
export function WorkflowScopePane(props: Props) {
  const {
    workflow,
    projectId,
    projectName,
    countyDatasetCount,
    counties,
    countiesLoading,
    sheetDirty,
    running,
    runMessage,
    runLog,
    showRemindBanner,
    onDismissRemind,
    onChange,
    onSheetDirtyChange,
    onValidateAndRun,
    onExportPrepared,
    onPublishCollection,
    publishingCollection,
    previewSession,
    onPreviewRow,
    boundaryType,
    projectStudyAreaDisplay,
    onRemoveVariable,
    presentationSlides = [],
    onSyncTemplateMarks,
  } = props;

  const isPresentationExpand =
    workflow.template.format === "presentation" &&
    workflow.exportSettings.presentationExpandDeck !== false;
  const isPresentationWorkflow = workflow.template.format === "presentation";

  const [section, setSection] = useState<SectionId>(() =>
    workflow.scope.variables.length > 0 ? "sheet" : "scope",
  );
  const [localRows, setLocalRows] = useState<WorkflowSheetRow[]>(
    workflow.sheet.rows,
  );
  const [confirmRunOpen, setConfirmRunOpen] = useState(false);
  const [confirmExportOpen, setConfirmExportOpen] = useState(false);
  const [summaryCsvNote] = useState<string | null>(null);
  const [packageNote, setPackageNote] = useState<string | null>(null);
  const [confirmPublishOpen, setConfirmPublishOpen] = useState(false);
  const [logsCopied, setLogsCopied] = useState(false);

  const isFrameWorkflow = workflow.template.format === "frame";
  const publishableMaps =
    isFrameWorkflow && previewSession?.phase === "ready"
      ? listWorkflowPublishableMaps(previewSession)
      : [];
  const canPublishCollection = publishableMaps.length > 0;

  useEffect(() => {
    if (sheetDirty) return;
    queueMicrotask(() => setLocalRows(workflow.sheet.rows));
  }, [workflow.sheet.rows, sheetDirty]);

  // Keep Study Area Name columns filled as a live preview of each iteration.
  useEffect(() => {
    const next = ensureStudyAreaSheetPreviews(workflow);
    const sameVars =
      next.scope.variables.length === workflow.scope.variables.length &&
      next.scope.variables.every((v, i) => {
        const cur = workflow.scope.variables[i]!;
        return (
          v.id === cur.id &&
          v.metadataField === cur.metadataField &&
          v.key === cur.key
        );
      });
    const sameRows =
      next.sheet.rows.length === workflow.sheet.rows.length &&
      next.sheet.rows.every((r, i) => {
        const cur = workflow.sheet.rows[i]!;
        if (r.id !== cur.id || r.studyAreaKey !== cur.studyAreaKey) return false;
        return JSON.stringify(r.values) === JSON.stringify(cur.values);
      });
    if (sameVars && sameRows) return;
    if (sheetDirty) {
      // Don't clobber unsaved cell edits — only upgrade variable metadata so previews resolve.
      if (!sameVars) {
        onChange({
          ...workflow,
          scope: { ...workflow.scope, variables: next.scope.variables },
        });
      }
      return;
    }
    onChange(next);
    queueMicrotask(() => setLocalRows(next.sheet.rows));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- heal when scope/sheet shape changes
  }, [
    workflow.id,
    workflow.scope.variables,
    workflow.scope.studyAreas,
    workflow.sheet.rows,
    sheetDirty,
  ]);

  const validation = useMemo(
    () => validateWorkflow(workflow),
    [workflow],
  );

  function updateCell(rowId: string, variableId: string, value: string) {
    setLocalRows((rows) =>
      rows.map((r) =>
        r.id === rowId
          ? { ...r, values: { ...r.values, [variableId]: value } }
          : r,
      ),
    );
    if (!sheetDirty) onSheetDirtyChange(true);
  }

  function saveSheet() {
    onChange(
      touchWorkflow({
        ...workflow,
        sheet: { ...workflow.sheet, rows: localRows },
      }),
    );
    onSheetDirtyChange(false);
  }

  function cancelSheetEdits() {
    setLocalRows(workflow.sheet.rows);
    onSheetDirtyChange(false);
  }

  const runDisabled =
    running ||
    publishingCollection ||
    !validation.ok ||
    sheetDirty;
  const runHint = running
    ? null
    : sheetDirty
      ? "Save Sheet changes before running."
      : !validation.ok
        ? "Resolve validation issues before running."
        : null;

  const autoLabels = automationProductLabel(workflow.template.format);

  return (
    <div
      data-project-id={projectId}
      className="flex h-full min-h-0 flex-col bg-white text-[11px] text-zinc-800"
    >
      {/* Title lives in the outer Scope chrome (dock / float header). */}

      {showRemindBanner ? (
        <div
          className={`mx-3 mt-2 mb-2 shrink-0 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 ${
            running ? "pointer-events-none opacity-45 saturate-50" : ""
          }`}
        >
          <div className="flex items-center gap-1">
            <p className="text-[10px] font-semibold text-amber-900">
              Please Highlight {autoLabels.variable}s
            </p>
            <InfoTip
              wide
              label="Highlighting help"
              text={`Select text in your Design template, then confirm it in the panel that appears to turn it into a Sheet column. Maps and embeds are captured automatically — no highlighting needed for those.`}
            />
          </div>
          <button
            type="button"
            onClick={onDismissRemind}
            className="mt-1.5 cursor-pointer rounded-md bg-amber-900/90 px-2 py-1 text-[9.5px] font-medium text-white hover:bg-amber-900"
          >
            Got It
          </button>
        </div>
      ) : null}

      {/* Nav — fixed 4-column underline tabs (stable selection highlight) */}
      <div
        role="tablist"
        aria-label="Scope Sections"
        className={`grid shrink-0 grid-cols-4 border-b border-zinc-200 ${
          running ? "pointer-events-none opacity-45 saturate-50" : ""
        }`}
      >
        {NAV.map((n) => {
          const active = section === n.id;
          return (
            <button
              key={n.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSection(n.id)}
              disabled={running}
              className={`cursor-pointer border-b-2 px-1 py-2 text-center text-[10px] font-semibold transition-colors disabled:cursor-not-allowed ${
                active
                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "border-transparent text-zinc-500 hover:bg-zinc-50 hover:text-zinc-800"
              }`}
            >
              {n.label}
            </button>
          );
        })}
      </div>

      {/* Body — includes run log / preview so docked panes can scroll to the end */}
      <div
        className={`no-scrollbar min-h-0 flex-1 space-y-2.5 overflow-y-auto overscroll-contain px-3 py-2.5 ${
          running ? "pointer-events-none select-none opacity-45 saturate-50" : ""
        }`}
        aria-busy={running}
      >
        {section === "scope" ? (
          <StudyAreaSection
            workflow={workflow}
            countyDatasetCount={countyDatasetCount}
            counties={counties}
            countiesLoading={countiesLoading}
            boundaryType={boundaryType}
            projectStudyAreaDisplay={projectStudyAreaDisplay}
            onChange={onChange}
          />
        ) : null}
        {section === "sheet" ? (
          <SheetSection
            workflow={workflow}
            localRows={localRows}
            sheetDirty={sheetDirty}
            projectName={projectName}
            onCellChange={updateCell}
            onSave={saveSheet}
            onCancel={cancelSheetEdits}
            onJumpToScope={() => setSection("scope")}
            onRemoveVariable={onRemoveVariable}
          />
        ) : null}
        {section === "export" ? (
          <ExportSection
            workflow={workflow}
            onChange={onChange}
            presentationSlides={presentationSlides}
            onSyncTemplateMarks={onSyncTemplateMarks}
          />
        ) : null}
        {section === "validate" ? (
          <ValidateSection validation={validation} />
        ) : null}

        {running ? (
          <div className="flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[10px] font-medium text-amber-800">
            <Loader2 className="size-3.5 shrink-0 animate-spin" />
            <span className="min-w-0 flex-1 truncate">
              {runMessage || "Processing…"}
            </span>
          </div>
        ) : null}

        {runLog && runLog.length > 0 ? (
          <div className="relative rounded-lg bg-zinc-950/95">
            <button
              type="button"
              title={logsCopied ? "Copied" : "Copy logs"}
              aria-label={logsCopied ? "Copied" : "Copy logs"}
              onClick={() => {
                void navigator.clipboard
                  .writeText(runLog.join("\n"))
                  .then(() => {
                    setLogsCopied(true);
                    window.setTimeout(() => setLogsCopied(false), 1600);
                  })
                  .catch(() => undefined);
              }}
              className="absolute top-1 right-1 z-[1] inline-flex cursor-pointer items-center justify-center rounded-md border border-zinc-700/80 bg-zinc-900/90 p-1 text-zinc-300 hover:bg-zinc-800 hover:text-white"
            >
              {logsCopied ? (
                <Check className="size-3" strokeWidth={2.25} />
              ) : (
                <Copy className="size-3" strokeWidth={2} />
              )}
            </button>
            <div className="no-scrollbar max-h-36 overflow-y-auto px-2 py-1.5 pr-8 font-mono text-[9.5px] leading-relaxed text-zinc-300">
              {runLog.map((line, i) => (
                <p
                  key={i}
                  className={
                    line.trim().startsWith("✗")
                      ? "text-red-400"
                      : line.includes("WARNING") || line.trim().startsWith("⚠")
                        ? "text-amber-300"
                        : ""
                  }
                >
                  {line}
                </p>
              ))}
            </div>
          </div>
        ) : null}

        {previewSession?.phase === "ready" ? (
          <div className="space-y-1.5 rounded-lg border border-[var(--accent)]/25 bg-[var(--accent-soft)]/40 p-2">
            <div className="flex items-center justify-between gap-1">
              <div className="flex min-w-0 items-center gap-1">
                <p className="text-[10px] font-semibold text-[var(--accent)]">
                  Ready · {workflow.sheet.rows.length}{" "}
                  {workflow.sheet.rows.length === 1 ? "area" : "areas"}
                </p>
                <InfoTip
                  wide
                  label="Preview deliverables"
                  text="Each study area is ready. Click one to see it on the layout before you export."
                />
              </div>
            </div>
            <ul className="no-scrollbar max-h-24 space-y-0.5 overflow-y-auto">
              {workflow.sheet.rows.map((row) => {
                const inst = previewSession.instances[row.id];
                const sa = workflow.scope.studyAreas.find(
                  (s) => s.key === row.studyAreaKey,
                );
                const label = inst?.countyName || sa?.label || row.studyAreaKey;
                const active = previewSession.activeRowId === row.id;
                const failed = inst?.status === "failed";
                return (
                  <li key={row.id}>
                    <button
                      type="button"
                      disabled={running || failed || publishingCollection}
                      onClick={() => onPreviewRow?.(row.id)}
                      className={`flex w-full cursor-pointer items-center justify-between rounded px-1.5 py-0.5 text-left text-[10px] ${
                        active
                          ? "bg-white font-semibold text-[var(--accent)] shadow-sm"
                          : "text-zinc-700 hover:bg-white/70"
                      } disabled:cursor-not-allowed disabled:opacity-40`}
                    >
                      <span className="truncate">{label}</span>
                      {failed ? (
                        <span className="text-red-500">Failed</span>
                      ) : active ? (
                        <Check className="size-3 shrink-0" />
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
            <div className="grid grid-cols-2 gap-1">
              <button
                type="button"
                disabled={running || publishingCollection}
                onClick={() => {
                  const plan = planWorkflowSummary(previewSession);
                  const result = downloadWorkflowSummaryCsv(
                    previewSession,
                    `workflow-summary-${workflow.name || "export"}.csv`.replace(
                      /[^\w.\-]+/g,
                      "_",
                    ),
                  );
                  if (!result.rows) {
                    setPackageNote(
                      plan.sections.length
                        ? "No summary rows — re-prepare and try again."
                        : "Nothing to summarize for this recipe.",
                    );
                    return;
                  }
                  setPackageNote(
                    `CSV · ${result.rows} row(s)`,
                  );
                }}
                className="flex cursor-pointer items-center justify-center gap-1 rounded-md border border-[var(--accent)]/30 bg-white px-1.5 py-1 text-[9.5px] font-medium text-[var(--accent)] hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-40"
                title="Download adaptive summary CSV"
              >
                <Download className="size-3 shrink-0" strokeWidth={2} />
                <span className="truncate">Summary CSV</span>
              </button>
              {isFrameWorkflow ? (
                <button
                  type="button"
                  disabled={
                    running ||
                    publishingCollection ||
                    !canPublishCollection ||
                    !onPublishCollection
                  }
                  onClick={() => setConfirmPublishOpen(true)}
                  className="flex cursor-pointer items-center justify-center gap-1 rounded-md border border-[var(--accent)]/30 bg-white px-1.5 py-1 text-[9.5px] font-medium text-[var(--accent)] hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-40"
                  title={
                    canPublishCollection
                      ? `Publish ${publishableMaps.length} map(s) as a Collection`
                      : "Add a map embed to the Frame recipe to enable this"
                  }
                >
                  {publishingCollection ? (
                    <Loader2 className="size-3 shrink-0 animate-spin" />
                  ) : (
                    <MapPinned className="size-3 shrink-0" strokeWidth={2} />
                  )}
                  <span className="truncate">
                    {canPublishCollection
                      ? `Publish ${publishableMaps.length} maps`
                      : "Publish maps"}
                  </span>
                </button>
              ) : (
                <div className="flex items-center justify-center px-1 text-[9px] text-zinc-400">
                  <InfoTip
                    align="right"
                    wide
                    label="Summary CSV"
                    text="Adapts to this recipe: correlation → charts → tables → map layers → markers → warnings."
                  />
                </div>
              )}
            </div>
            {isFrameWorkflow && canPublishCollection ? (
              <p className="text-[9px] leading-snug text-zinc-500">
                Publishes each prepared map as a Published Map and groups them
                into a Collection (Home → Exports).
              </p>
            ) : null}
            {packageNote || summaryCsvNote ? (
              <p className="text-[9px] leading-snug text-zinc-500">
                {packageNote || summaryCsvNote}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Sticky primary action — stays reachable while the body scrolls */}
      <div className="flex shrink-0 items-center gap-1.5 border-t border-zinc-100 px-3 py-2">
        <button
          type="button"
          disabled={runDisabled}
          title={runHint ?? undefined}
          onClick={() =>
            previewSession?.phase === "ready"
              ? setConfirmExportOpen(true)
              : setConfirmRunOpen(true)
          }
          className="flex min-w-0 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40"
          style={{ background: "var(--accent-gradient)" }}
        >
          {running ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <Play className="size-3.5" strokeWidth={2} />
          )}
          {running
            ? "Running…"
            : previewSession?.phase === "ready"
              ? isPresentationExpand
                ? "Insert Into Deck"
                : "Download ZIP"
              : "Prepare & Preview"}
        </button>
        {runHint ? (
          <InfoTip align="right" label="Why run is disabled" text={runHint} />
        ) : null}
      </div>

      <DesignConfirmDialog
        open={confirmRunOpen}
        title={
          isPresentationWorkflow
            ? "Prepare Slidedeck Study Areas?"
            : "Prepare All Study Areas?"
        }
        message={
          isPresentationWorkflow
            ? "Make a preview for every study area, so its slides can be added to this presentation. Check the previews before you add them."
            : "Make a preview for every study area. You can check each one before you export. This may take a minute."
        }
        confirmLabel="Prepare & Preview"
        cancelLabel="Cancel"
        danger={false}
        onConfirm={() => {
          setConfirmRunOpen(false);
          onValidateAndRun();
        }}
        onCancel={() => setConfirmRunOpen(false)}
      />
      <DesignConfirmDialog
        open={confirmExportOpen}
        title={
          isPresentationExpand
            ? "Insert Into Slidedeck?"
            : "Download Workflow ZIP?"
        }
        message={
          isPresentationExpand
            ? "Copy Template Slides into this Presentation for every prepared study area. Generated slides stay editable in the same deck — this is not a separate Frame ZIP export."
            : "Download one file for every prepared study area, in a ZIP."
        }
        confirmLabel={isPresentationExpand ? "Insert Into Deck" : "Download ZIP"}
        cancelLabel="Cancel"
        danger={false}
        onConfirm={() => {
          setConfirmExportOpen(false);
          onExportPrepared?.();
        }}
        onCancel={() => setConfirmExportOpen(false)}
      />
      <DesignConfirmDialog
        open={confirmPublishOpen}
        title="Publish Maps as Collection?"
        message={`Publish ${publishableMaps.length} prepared map${publishableMaps.length === 1 ? "" : "s"} as Published Maps and group them into one Collection. Manage it later under Home → Exports → Collections.`}
        confirmLabel="Publish Collection"
        cancelLabel="Cancel"
        danger={false}
        onConfirm={() => {
          setConfirmPublishOpen(false);
          setPackageNote(null);
          onPublishCollection?.();
        }}
        onCancel={() => setConfirmPublishOpen(false)}
      />
    </div>
  );
}

function StudyAreaSection({
  workflow,
  countyDatasetCount,
  counties,
  countiesLoading,
  boundaryType,
  projectStudyAreaDisplay,
  onChange,
}: {
  workflow: WorkflowDefinition;
  countyDatasetCount?: number;
  counties: CountyOption[];
  countiesLoading?: boolean;
  boundaryType?: string | null;
  projectStudyAreaDisplay?: Record<string, unknown> | null;
  onChange: (next: WorkflowDefinition) => void;
}) {
  const [query, setQuery] = useState("");
  const studyAreas = workflow.scope.studyAreas;
  /** Dataset-backed project boundary (county / catalog) — not freehand drawn. */
  const isDatasetProject = !isDrawnBoundaryType(boundaryType);
  const regionNoun = boundaryType === "catalog" ? "regions" : "counties";
  const projectArea = studyAreas.find((s) => s.kind === "project");
  const customAreas = studyAreas.filter((s) => s.kind === "custom");
  const countyKeys = new Set(
    studyAreas.filter((s) => s.kind === "county").map((s) => s.key),
  );
  const totalInDataset = countyDatasetCount ?? counties.length;

  // Project study area is locked above — never list it as an addable county.
  const projectLabel = projectArea?.label?.trim().toLowerCase() || "";
  const projectLabelKey = projectLabel.replace(/\s+county$/, "");
  const addableCounties = counties.filter((c) => {
    if (!projectLabel) return true;
    const name = c.name.trim().toLowerCase();
    return name !== projectLabel && name.replace(/\s+county$/, "") !== projectLabelKey;
  });

  function commit(nextAreas: WorkflowStudyArea[]) {
    onChange(
      syncSheetRowsToStudyAreas({
        ...workflow,
        scope: { ...workflow.scope, studyAreas: nextAreas },
      }),
    );
  }

  function toggle(county: CountyOption) {
    const key = slugifyWorkflowVariableKey(county.name);
    if (countyKeys.has(key)) {
      commit(studyAreas.filter((s) => s.key !== key));
    } else {
      commit([
        ...studyAreas,
        {
          key,
          label: county.name,
          kind: "county",
          boundaryId: county.fips || undefined,
        },
      ]);
    }
  }

  function selectAll() {
    const existing = new Set(studyAreas.map((s) => s.key));
    const additions: WorkflowStudyArea[] = addableCounties
      .filter((c) => !existing.has(slugifyWorkflowVariableKey(c.name)))
      .map((c) => ({
        key: slugifyWorkflowVariableKey(c.name),
        label: c.name,
        kind: "county" as const,
        boundaryId: c.fips || undefined,
      }));
    if (additions.length) commit([...studyAreas, ...additions]);
  }

  function unselectAll() {
    commit(studyAreas.filter((s) => s.kind !== "county"));
  }

  function removeCustom(key: string) {
    commit(studyAreas.filter((s) => s.key !== key));
  }

  function duplicateProjectBoundary() {
    const geom = geometryFromStudyAreaDisplay(projectStudyAreaDisplay);
    if (!geom) return;
    const n = customAreas.length + 1;
    onChange(
      touchWorkflow(
        addCustomStudyArea(workflow, `Boundary ${n}`, geom),
      ),
    );
  }

  const filtered = addableCounties.filter(
    (c) =>
      !query.trim() || c.name.toLowerCase().includes(query.trim().toLowerCase()),
  );

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1">
          <h3 className="text-[11px] font-semibold text-zinc-900">
            Study Areas
          </h3>
          <InfoTip
            wide
            label="Study areas help"
            text={
              isDatasetProject
                ? `Your project study area is always included. Add more ${regionNoun} from the boundary dataset below.`
                : "Your drawn project boundary is the template. Duplicate it or add counties for batch runs."
            }
          />
        </div>
        <span className="shrink-0 text-[10px] tabular-nums text-zinc-400">
          {studyAreas.length} selected · {totalInDataset} in dataset
        </span>
      </div>

      {projectArea ? (
        <div className="flex w-fit items-center gap-1.5 rounded-full border border-[var(--accent)]/30 bg-[var(--accent-soft)] px-2.5 py-1 text-[10px] font-medium text-[var(--accent)]">
          <Lock className="size-3 shrink-0" strokeWidth={2} />
          {projectArea.label}
          {!isDatasetProject ? (
            <span className="text-[9px] font-normal opacity-80">· drawn</span>
          ) : null}
        </div>
      ) : null}

      {!isDatasetProject ? (
        <div className="space-y-1.5 rounded-lg border border-zinc-200 bg-zinc-50/80 p-2">
          <div className="flex items-center gap-1">
            <p className="text-[10px] font-semibold text-zinc-800">
              Drawn boundaries
            </p>
            <InfoTip
              wide
              label="Drawn boundaries"
              text="Each boundary stores its geometry for deterministic replay at prepare time — same symbology, charts, and map blocks as the template."
            />
          </div>
          {customAreas.length ? (
            <ul className="space-y-0.5">
              {customAreas.map((a) => (
                <li
                  key={a.key}
                  className="flex items-center justify-between rounded border border-zinc-200 bg-white px-2 py-1 text-[10px]"
                >
                  <span className="truncate">{a.label}</span>
                  <button
                    type="button"
                    onClick={() => removeCustom(a.key)}
                    className="cursor-pointer text-[9px] text-red-600 hover:underline"
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <button
            type="button"
            disabled={!geometryFromStudyAreaDisplay(projectStudyAreaDisplay)}
            onClick={duplicateProjectBoundary}
            className="cursor-pointer rounded-md border border-zinc-200 bg-white px-2 py-1 text-[10px] font-medium text-zinc-700 hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Duplicate project boundary
          </button>
        </div>
      ) : null}

      {isDatasetProject ? (
      <>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={selectAll}
          className="cursor-pointer rounded-md border border-zinc-200 bg-white px-2 py-1 text-[10px] font-medium text-zinc-700 hover:bg-zinc-50"
        >
          Select All ({addableCounties.length})
        </button>
        <button
          type="button"
          onClick={unselectAll}
          className="cursor-pointer rounded-md border border-zinc-200 bg-white px-2 py-1 text-[10px] font-medium text-zinc-700 hover:bg-zinc-50"
        >
          Unselect All
        </button>
      </div>

      <div className="relative">
        <Search
          className="pointer-events-none absolute top-1/2 left-2 size-3 -translate-y-1/2 text-zinc-400"
          strokeWidth={2}
        />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={`Search ${regionNoun} to add…`}
          className="w-full rounded-lg border border-zinc-200 bg-white py-1.5 pr-2 pl-7 text-[11px] outline-none focus:border-zinc-400"
        />
      </div>

      <div className="no-scrollbar max-h-52 space-y-0.5 overflow-y-auto rounded-lg border border-zinc-100 p-1">
        {countiesLoading ? (
          <p className="px-2 py-3 text-center text-[10px] text-zinc-400">
            Loading counties…
          </p>
        ) : filtered.length === 0 ? (
          <p className="px-2 py-3 text-center text-[10px] text-zinc-400">
            No matches
          </p>
        ) : (
          filtered.map((c) => {
            const key = slugifyWorkflowVariableKey(c.name);
            const checked = countyKeys.has(key);
            return (
              <label
                key={c.fips || c.name}
                className="flex cursor-pointer items-center gap-1.5 rounded px-1.5 py-1 hover:bg-zinc-50"
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggle(c)}
                  className="size-3 cursor-pointer accent-[var(--accent)]"
                />
                <span className="min-w-0 flex-1 truncate text-[11px] text-zinc-700">
                  {c.name}
                </span>
              </label>
            );
          })
        )}
      </div>
      </>
      ) : (
        <>
          <p className="text-[10px] font-semibold text-zinc-800">
            Optional — add counties
          </p>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={selectAll}
              className="cursor-pointer rounded-md border border-zinc-200 bg-white px-2 py-1 text-[10px] font-medium text-zinc-700 hover:bg-zinc-50"
            >
              Select All ({addableCounties.length})
            </button>
            <button
              type="button"
              onClick={unselectAll}
              className="cursor-pointer rounded-md border border-zinc-200 bg-white px-2 py-1 text-[10px] font-medium text-zinc-700 hover:bg-zinc-50"
            >
              Unselect All
            </button>
          </div>
          <div className="no-scrollbar max-h-40 space-y-0.5 overflow-y-auto rounded-lg border border-zinc-100 p-1">
            {filtered.map((c) => {
              const key = slugifyWorkflowVariableKey(c.name);
              const checked = countyKeys.has(key);
              return (
                <label
                  key={c.fips || c.name}
                  className="flex cursor-pointer items-center gap-1.5 rounded px-1.5 py-1 hover:bg-zinc-50"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggle(c)}
                    className="size-3 cursor-pointer accent-[var(--accent)]"
                  />
                  <span className="min-w-0 flex-1 truncate text-[11px] text-zinc-700">
                    {c.name}
                  </span>
                </label>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

function SheetSection({
  workflow,
  localRows,
  sheetDirty,
  projectName,
  onCellChange,
  onSave,
  onCancel,
  onJumpToScope,
  onRemoveVariable,
}: {
  workflow: WorkflowDefinition;
  localRows: WorkflowSheetRow[];
  sheetDirty: boolean;
  projectName: string;
  onCellChange: (rowId: string, variableId: string, value: string) => void;
  onSave: () => void;
  onCancel: () => void;
  onJumpToScope: () => void;
  onRemoveVariable?: (variableId: string) => void;
}) {
  const variables = workflow.scope.variables;
  const visibleRecipeParams = workflow.analytical.recipeParams.filter(
    (p) => p.sheetVisible !== false,
  );
  const studyAreaLabel = (key: string) =>
    workflow.scope.studyAreas.find((s) => s.key === key)?.label || key;

  function isStudyAreaPrefill(v: (typeof variables)[number]) {
    return isStudyAreaSheetVariable(v);
  }

  function aggLabel(v: (typeof variables)[number]): string | undefined {
    if (!v.derivedConfig) return undefined;
    return DERIVED_AGG_OPTIONS.find((o) => o.id === v.derivedConfig!.aggregation)
      ?.label;
  }

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1">
          <h3 className="text-[11px] font-semibold text-zinc-900">Sheet</h3>
          <InfoTip
            wide
            label="Sheet help"
            text="One row per study area. Manual columns are editable here; metadata and derived columns fill automatically from the project and clipped data."
          />
        </div>
        <span className="shrink-0 text-[10px] tabular-nums text-zinc-400">
          {localRows.length}/{APP_LIMITS.workflowRows} rows
        </span>
      </div>

      {sheetDirty ? (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--accent)]/30 bg-[var(--accent-soft)] px-2.5 py-1.5">
          <span className="text-[10px] font-medium text-[var(--accent)]">
            Unsaved Sheet Changes
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onCancel}
              className="cursor-pointer rounded-md px-2 py-1 text-[10px] font-medium text-zinc-600 hover:bg-white/70"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={onSave}
              className="cursor-pointer rounded-md px-2.5 py-1 text-[10px] font-semibold text-white"
              style={{ background: "var(--accent-gradient)" }}
            >
              Save
            </button>
          </div>
        </div>
      ) : null}

      {!variables.length ? (
        <p className="rounded-lg border border-dashed border-zinc-200 bg-zinc-50/60 px-2.5 py-2 text-[10px] leading-snug text-zinc-400">
          Tip: In a Design template, highlight text and choose Variable on the
          style bar to add editable columns here.
        </p>
      ) : null}

      {localRows.length === 0 ? (
        <div className="rounded-lg border border-dashed border-zinc-200 bg-zinc-50/60 px-2.5 py-4 text-center">
          <p className="text-[10px] text-zinc-400">
            No rows — add study areas to populate the Sheet.
          </p>
          <button
            type="button"
            onClick={onJumpToScope}
            className="mt-1.5 cursor-pointer text-[10px] font-medium text-[var(--accent)] hover:underline"
          >
            Go to Study Area
          </button>
        </div>
      ) : (
        <div className="no-scrollbar overflow-x-auto rounded-lg border border-zinc-100">
          <table className="w-full border-collapse text-[10px]">
            <thead>
              <tr className="bg-zinc-50/80">
                <th className="sticky left-0 z-10 whitespace-nowrap border-b border-zinc-100 bg-zinc-50/80 px-2 py-1.5 text-left font-semibold text-zinc-500">
                  Study Area
                </th>
                {variables.map((v) => (
                  <th
                    key={v.id}
                    className="whitespace-nowrap border-b border-zinc-100 px-2 py-1.5 text-left font-semibold text-zinc-500"
                  >
                    <span className="inline-flex items-center gap-1">
                      {v.label}
                      {isStudyAreaPrefill(v) ? (
                        <span
                          title="Prefills from each study area name — editable per row"
                          className="rounded bg-sky-100 px-1 py-0.5 text-[8px] font-medium text-sky-700"
                        >
                          Area
                        </span>
                      ) : null}
                      {v.source === "derived" ? (
                        <span
                          title={
                            aggLabel(v) ? `Derived · ${aggLabel(v)}` : "Derived"
                          }
                          className="rounded bg-[var(--accent-soft)] px-1 py-0.5 text-[8px] font-medium text-[var(--accent)]"
                        >
                          Derived
                        </span>
                      ) : null}
                      {onRemoveVariable ? (
                        <button
                          type="button"
                          title="Remove variable (also clears canvas highlight)"
                          onClick={() => onRemoveVariable(v.id)}
                          className="ml-0.5 inline-flex size-4 cursor-pointer items-center justify-center rounded text-zinc-400 hover:bg-zinc-200/80 hover:text-zinc-700"
                        >
                          <X className="size-2.5" strokeWidth={2} />
                        </button>
                      ) : null}
                    </span>
                  </th>
                ))}
                {visibleRecipeParams.map((p) => (
                  <th
                    key={p.id}
                    className="whitespace-nowrap border-b border-zinc-100 px-2 py-1.5 text-left font-medium text-zinc-400"
                  >
                    {p.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {localRows.map((row) => (
                <tr key={row.id} className="border-b border-zinc-50 last:border-0">
                  <td className="sticky left-0 z-10 whitespace-nowrap bg-white px-2 py-1.5 font-medium text-zinc-700">
                    {studyAreaLabel(row.studyAreaKey)}
                  </td>
                  {variables.map((v) => {
                    const raw = row.values[v.id] || "";
                    const preview = sheetCellPreviewValue(
                      v,
                      row,
                      workflow.scope.studyAreas,
                      { projectName },
                    );
                    if (v.source === "manual" || isStudyAreaPrefill(v)) {
                      return (
                        <td key={v.id} className="px-1 py-1">
                          <input
                            value={preview}
                            onChange={(e) =>
                              onCellChange(row.id, v.id, e.target.value)
                            }
                            placeholder={
                              isStudyAreaPrefill(v)
                                ? studyAreaLabel(row.studyAreaKey)
                                : undefined
                            }
                            className="w-28 rounded border border-transparent bg-zinc-50/70 px-1.5 py-1 text-[10px] outline-none focus:border-zinc-300 focus:bg-white"
                          />
                        </td>
                      );
                    }
                    if (v.source === "metadata") {
                      return (
                        <td
                          key={v.id}
                          className="whitespace-nowrap px-2 py-1.5 text-zinc-400"
                        >
                          {preview || "—"}
                        </td>
                      );
                    }
                    return (
                      <td
                        key={v.id}
                        className="whitespace-nowrap px-2 py-1.5 text-zinc-400 italic"
                      >
                        {raw || "(fills at run)"}
                      </td>
                    );
                  })}
                  {visibleRecipeParams.map((p) => (
                    <td
                      key={p.id}
                      className="whitespace-nowrap px-2 py-1.5 text-zinc-400"
                    >
                      {String(p.value ?? "—")}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function ExportSection({
  workflow,
  onChange,
  presentationSlides = [],
  onSyncTemplateMarks,
}: {
  workflow: WorkflowDefinition;
  onChange: (next: WorkflowDefinition) => void;
  presentationSlides?: { id: string; title: string; isWorkflowTemplate?: boolean }[];
  onSyncTemplateMarks?: (slideIds: string[]) => void;
}) {
  const settings = workflow.exportSettings;
  const isPresentation = workflow.template.format === "presentation";
  const expandDeck = settings.presentationExpandDeck !== false && isPresentation;
  const isPresetPattern = FILE_NAME_PRESETS.some(
    (p) => p.id === settings.fileNamePattern,
  );
  const [namingMode, setNamingMode] = useState<"preset" | "custom">(
    isPresetPattern ? "preset" : "custom",
  );

  function update(patch: Partial<WorkflowDefinition["exportSettings"]>) {
    onChange(
      touchWorkflow({
        ...workflow,
        exportSettings: { ...settings, ...patch },
      }),
    );
  }

  function commitTemplateIds(ids: string[]) {
    update({ templateSlideIds: ids });
    onSyncTemplateMarks?.(ids);
  }

  const selectedTemplateIds =
    settings.templateSlideIds?.length
      ? settings.templateSlideIds
      : presentationSlides
          .filter((s) => s.isWorkflowTemplate)
          .map((s) => s.id);
  const templateCount = selectedTemplateIds.length || (presentationSlides[0] ? 1 : 0);
  const rowCount = workflow.sheet.rows.length;
  const expandPreview = templateCount * rowCount;

  const selectedIndices = presentationSlides
    .map((s, i) => (selectedTemplateIds.includes(s.id) ? i + 1 : -1))
    .filter((n) => n > 0);
  const rangeFromDefault =
    selectedIndices.length > 0
      ? Math.min(...selectedIndices)
      : presentationSlides.length
        ? 1
        : 1;
  const rangeToDefault =
    selectedIndices.length > 0
      ? Math.max(...selectedIndices)
      : presentationSlides.length
        ? 1
        : 1;
  const [rangeFrom, setRangeFrom] = useState(rangeFromDefault);
  const [rangeTo, setRangeTo] = useState(rangeToDefault);

  useEffect(() => {
    const id = window.setTimeout(() => {
      setRangeFrom(rangeFromDefault);
      setRangeTo(rangeToDefault);
    }, 0);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sync when selection / slide list changes
  }, [settings.templateSlideIds?.join(","), presentationSlides.length]);

  function applySlideRange(from: number, to: number) {
    if (!presentationSlides.length) return;
    const lo = Math.max(1, Math.min(from, to));
    const hi = Math.min(
      presentationSlides.length,
      Math.max(from, to),
    );
    const ids = presentationSlides.slice(lo - 1, hi).map((s) => s.id);
    setRangeFrom(lo);
    setRangeTo(hi);
    commitTemplateIds(ids);
  }

  return (
    <div className="space-y-3">
      {isPresentation ? (
        <div className="space-y-2 rounded-lg border border-[var(--accent)]/25 bg-[var(--accent-soft)]/40 px-2.5 py-2">
          <p className="text-[9px] font-semibold tracking-wide text-[var(--accent)] uppercase">
            Slidedeck output
          </p>
          <p className="text-[10px] leading-snug text-zinc-600">
            Presentation Workflow inserts into this deck — it does not package
            separate Frame-style files unless you switch to ZIP mode.
          </p>
          <ChipGroup
            label="Mode"
            value={expandDeck ? "expand" : "zip"}
            onChange={(v) =>
              update({ presentationExpandDeck: v === "expand" })
            }
            options={[
              { id: "expand", label: "Insert Into Deck" },
              { id: "zip", label: "Separate PDFs (ZIP)" },
            ]}
          />
          {expandDeck ? (
            <>
              <p className="text-[10px] leading-snug text-zinc-600">
                Choose which Template Slides to copy per study area. Default is
                slide 1; set a range (e.g. 1–2 or 4–6) before Prepare. Filmstrip
                shows a TEMPLATE badge on selected slides.
              </p>
              {presentationSlides.length ? (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-end gap-2">
                    <label className="flex flex-col gap-0.5">
                      <span className="text-[9px] font-semibold tracking-wide text-zinc-400 uppercase">
                        From slide
                      </span>
                      <select
                        value={rangeFrom}
                        onChange={(e) => {
                          const from = Number(e.target.value) || 1;
                          setRangeFrom(from);
                          applySlideRange(from, rangeTo);
                        }}
                        className="rounded-md border border-zinc-200 bg-white px-1.5 py-1 text-[11px] text-zinc-800 outline-none focus:border-[var(--accent)]"
                      >
                        {presentationSlides.map((_, i) => (
                          <option key={i} value={i + 1}>
                            {i + 1}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="flex flex-col gap-0.5">
                      <span className="text-[9px] font-semibold tracking-wide text-zinc-400 uppercase">
                        To slide
                      </span>
                      <select
                        value={rangeTo}
                        onChange={(e) => {
                          const to = Number(e.target.value) || 1;
                          setRangeTo(to);
                          applySlideRange(rangeFrom, to);
                        }}
                        className="rounded-md border border-zinc-200 bg-white px-1.5 py-1 text-[11px] text-zinc-800 outline-none focus:border-[var(--accent)]"
                      >
                        {presentationSlides.map((_, i) => (
                          <option key={i} value={i + 1}>
                            {i + 1}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button
                      type="button"
                      onClick={() => applySlideRange(1, 1)}
                      className="cursor-pointer rounded-md border border-zinc-200 bg-white px-2 py-1 text-[10px] font-medium text-zinc-600 hover:bg-zinc-50"
                    >
                      First only
                    </button>
                  </div>
                  <div className="max-h-36 space-y-1 overflow-y-auto rounded-md border border-zinc-200 bg-white p-1.5">
                    {presentationSlides.map((s, i) => {
                      const checked =
                        selectedTemplateIds.includes(s.id) ||
                        (!settings.templateSlideIds?.length &&
                          !presentationSlides.some((x) => x.isWorkflowTemplate) &&
                          i === 0);
                      return (
                        <label
                          key={s.id}
                          className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 hover:bg-zinc-50"
                        >
                          <input
                            type="checkbox"
                            className="size-3 accent-[var(--accent)]"
                            checked={checked}
                            onChange={(e) => {
                              const base =
                                settings.templateSlideIds?.length
                                  ? [...settings.templateSlideIds]
                                  : presentationSlides
                                      .filter((x) => x.isWorkflowTemplate)
                                      .map((x) => x.id);
                              const next = new Set(
                                base.length
                                  ? base
                                  : presentationSlides[0]
                                    ? [presentationSlides[0].id]
                                    : [],
                              );
                              if (e.target.checked) next.add(s.id);
                              else next.delete(s.id);
                              const ids = presentationSlides
                                .filter((slide) => next.has(slide.id))
                                .map((slide) => slide.id);
                              commitTemplateIds(ids);
                            }}
                          />
                          <span className="min-w-0 flex-1 truncate text-[10.5px] text-zinc-800">
                            {i + 1}. {s.title || "Untitled"}
                          </span>
                          {checked ? (
                            <span className="shrink-0 text-[7px] font-semibold tracking-wide text-[var(--accent)] uppercase">
                              TEMPLATE
                            </span>
                          ) : null}
                        </label>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <p className="text-[10px] text-amber-800">
                  Open the Presentation tab so Template Slides can be configured.
                </p>
              )}
              <p className="text-[10px] font-medium text-zinc-700">
                {templateCount} template slide{templateCount === 1 ? "" : "s"} ×{" "}
                {rowCount} study area{rowCount === 1 ? "" : "s"} ={" "}
                <span className="text-[var(--accent)]">
                  {expandPreview} slide{expandPreview === 1 ? "" : "s"} inserted
                  into the deck
                </span>
              </p>
            </>
          ) : null}
        </div>
      ) : null}

      {!expandDeck ? (
        <>
      <ChipGroup
        label="Format"
        value={settings.format}
        onChange={(v) => update({ format: v as WorkflowExportFormat })}
        options={[
          { id: "pdf", label: "PDF" },
          { id: "png", label: "PNG" },
          { id: "jpeg", label: "JPEG" },
        ]}
      />
      <ChipGroup
        label="Resolution"
        value={settings.resolution}
        onChange={(v) => update({ resolution: v as WorkflowExportResolution })}
        options={[
          { id: "standard", label: "Standard" },
          { id: "high", label: "High" },
          { id: "print", label: "Print" },
        ]}
      />
      <ChipGroup
        label="Packaging"
        value={settings.packaging}
        onChange={(v) => update({ packaging: v as WorkflowPackaging })}
        options={[
          { id: "zip", label: "ZIP" },
          { id: "individual", label: "Individual" },
        ]}
      />

      {settings.packaging === "zip" ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-zinc-200 bg-zinc-50/60 px-2 py-1.5">
          <span className="text-[9px] font-semibold tracking-wide text-zinc-400 uppercase">
            ZIP
          </span>
          <label className="flex cursor-pointer items-center gap-1">
            <input
              type="checkbox"
              checked={settings.includeSummaryCsv !== false}
              onChange={(e) => update({ includeSummaryCsv: e.target.checked })}
              className="size-3 cursor-pointer accent-[var(--accent)]"
            />
            <span className="text-[10px] text-zinc-700">Summary CSV</span>
          </label>
          <label className="flex cursor-pointer items-center gap-1">
            <input
              type="checkbox"
              checked={settings.includeManifest === true}
              onChange={(e) => update({ includeManifest: e.target.checked })}
              className="size-3 cursor-pointer accent-[var(--accent)]"
            />
            <span className="text-[10px] text-zinc-700">Manifest</span>
          </label>
        </div>
      ) : null}
        </>
      ) : null}

      {!expandDeck ? (
      <>
      <div>
        <div className="mb-1 flex items-center gap-1">
          <span className="text-[10px] font-medium text-zinc-500">
            File Naming
          </span>
          <InfoTip
            text="Use presets or build a custom name. Drag or click County / Map / Project / Row chips into the field and type any plain text around them. Spaces and capitalization are kept in the exported name."
            label="File naming tokens"
          />
        </div>
        <select
          value={
            namingMode === "custom"
              ? "custom"
              : settings.fileNamePattern || "{county} - {map}"
          }
          onChange={(e) => {
            if (e.target.value === "custom") {
              setNamingMode("custom");
              if (
                !settings.fileNamePattern ||
                FILE_NAME_PRESETS.some((p) => p.id === settings.fileNamePattern)
              ) {
                update({
                  fileNamePattern:
                    settings.fileNamePattern || "{county} - {map}",
                });
              }
            } else {
              setNamingMode("preset");
              update({ fileNamePattern: e.target.value });
            }
          }}
          className="w-full cursor-pointer rounded-lg border border-zinc-200 bg-white px-2 py-1.5 text-[10px] outline-none focus:border-zinc-400"
        >
          {FILE_NAME_PRESETS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
          <option value="custom">Custom…</option>
        </select>
        {namingMode === "custom" ? (
          <div className="mt-1.5">
            <FileNamePatternEditor
              value={settings.fileNamePattern || ""}
              onChange={(fileNamePattern) => update({ fileNamePattern })}
              placeholder="{county} - {map}"
            />
          </div>
        ) : null}
      </div>
      </>
      ) : null}
    </div>
  );
}

function ValidateSection({
  validation,
}: {
  validation: ReturnType<typeof validateWorkflow>;
}) {
  return (
    <div className="space-y-2.5">
      <div className="rounded-lg border border-zinc-200 bg-zinc-50/60 p-2.5">
        <div className="flex items-center gap-1">
          <p className="text-[9px] font-semibold tracking-wide text-zinc-400 uppercase">
            Estimate
          </p>
          <InfoTip
            wide
            label="Clip freshness"
            text="Re-run Spatial Tools clips if study areas changed since this Workflow's Analytical steps were captured — Sheet values and maps reflect the clip in place at run time."
          />
        </div>
        <dl className="mt-1 grid grid-cols-2 gap-x-3 gap-y-1 text-[10px]">
          <dt className="text-zinc-500">Iterations</dt>
          <dd className="text-right font-medium text-zinc-800">
            {validation.estimate.iterations}
          </dd>
          <dt className="text-zinc-500">Approx Time</dt>
          <dd className="text-right font-medium text-zinc-800">
            {formatSeconds(validation.estimate.secondsApprox)}
          </dd>
          <dt className="text-zinc-500">Format</dt>
          <dd className="text-right font-medium text-zinc-800">
            {validation.estimate.format}
          </dd>
          <dt className="text-zinc-500">Packaging</dt>
          <dd className="text-right font-medium text-zinc-800">
            {validation.estimate.packaging}
          </dd>
        </dl>
      </div>

      {validation.issues.length > 0 ? (
        <div className="space-y-1.5">
          {validation.issues.map((issue, i) => (
            <div
              key={`${issue.code}-${i}`}
              className={`rounded-lg border px-2.5 py-1.5 text-[10px] leading-snug ${
                issue.severity === "error"
                  ? "border-red-200 bg-red-50 text-red-700"
                  : "border-amber-200 bg-amber-50 text-amber-800"
              }`}
            >
              {issue.message}
            </div>
          ))}
        </div>
      ) : null}

      {validation.ok ? (
        <div className="flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[10px] font-medium text-emerald-700">
          <Check className="size-3.5" strokeWidth={2} />
          Ready to run
        </div>
      ) : null}
    </div>
  );
}

function ChipGroup<T extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: { id: T; label: string }[];
}) {
  const cols =
    options.length <= 2
      ? "grid-cols-2"
      : options.length === 3
        ? "grid-cols-3"
        : "grid-cols-2";

  return (
    <div>
      <p className="mb-1.5 text-[10px] font-medium text-zinc-500">{label}</p>
      <div className={`grid ${cols} gap-1.5`} role="radiogroup" aria-label={label}>
        {options.map((o) => {
          const selected = value === o.id;
          return (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => onChange(o.id)}
              className={`cursor-pointer rounded-md border px-2 py-1.5 text-center text-[10px] font-semibold transition-colors ${
                selected
                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] ring-1 ring-[var(--accent-ring)]"
                  : "border-zinc-200 bg-white text-zinc-700 hover:border-zinc-300 hover:bg-zinc-50"
              }`}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
