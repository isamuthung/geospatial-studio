"use client";

import { useEffect, useMemo, useState } from "react";
import { GitBranch, Lock, Loader2 } from "lucide-react";

import {
  WorkflowScopeFloating,
  DEFAULT_WORKFLOW_SCOPE_GEOM,
} from "@/components/workspace/workflow/WorkflowScopeFloating";
import type { DesignBlock, DesignDocument } from "@/lib/design-document";
import { automationProductLabel } from "@/lib/design-document";
import { stripWorkflowSpansByKeys } from "@/lib/design-variables";
import type { Project } from "@/lib/projects";
import { saveStaticTemplate } from "@/lib/static-templates";
import {
  createWorkflowDefinition,
  ensureStudyAreaSheetPreviews,
  newWorkflowVarId,
  projectStudyAreaEntry,
  syncSheetRowsToStudyAreas,
  touchWorkflow,
  type WorkflowDefinition,
  type WorkflowVariableDef,
} from "@/lib/workflow";
import { upsertWorkflowLibraryEntry } from "@/lib/workflow-library";
import {
  buildWorkflowLayerKeyAliases,
  type WorkflowRunStatePayload,
} from "@/lib/workflow-run";
import { snapshotWorkflowRecipe } from "@/lib/workflow-recipe";
import {
  prepareWorkflowInstances,
  type WorkflowPreviewSession,
} from "@/lib/workflow-prepare";
import { expandPresentationWorkflowDeck } from "@/lib/workflow-expand-presentation";
import { exportPreparedWorkflowSession } from "@/lib/workflow-export-prepared";
import {
  cacheWorkflowFramePackage,
  publishWorkflowMapsAsCollection,
} from "@/lib/workflow-publish-collection";
import { scrubDesignDocumentForTemplate } from "@/lib/design-template-scrub";
import { isDrawnBoundaryType } from "@/lib/study-area-shapes";
import type {
  FloatingPaneGeometry,
  WorkspaceSnapshot,
} from "@/lib/workspace-board";

type CountyOpt = { name: string; fips?: string | null };

type Props = {
  project: Project;
  snapshot: WorkspaceSnapshot;
  updateSnapshot: (
    fn: (s: WorkspaceSnapshot) => WorkspaceSnapshot,
    opts?: { history?: boolean },
  ) => void;
  toast: (msg: string) => void;
  /** Commit row overrides into Design and wait for React layout. */
  stageCaptureOverride: (
    state: Omit<WorkflowRunStatePayload, "requestId">,
  ) => Promise<void>;
  getExportCanvas: () => HTMLElement | null;
  clearCaptureOverride: () => void;
  /** Ensure the template Design tab is active before capture. */
  ensureDesignTab: (designTabId: string) => Promise<void>;
  showRemindBanner?: boolean;
  onDismissRemindBanner?: () => void;
  /** Hide Scope UI on other tabs without closing the Workflow. */
  visible?: boolean;
  /** Remeasure dock when workspace split/fullscreen changes. */
  layoutKey?: string | number;
  previewSession: WorkflowPreviewSession | null;
  onPreviewSessionChange: (session: WorkflowPreviewSession | null) => void;
  onPreviewRow: (rowId: string) => Promise<void>;
  /** True while Prepare or Export is in flight — lock Design edit chrome. */
  onWorkflowBusyChange?: (busy: boolean) => void;
  /** Group peer already holding Scripts on this Presentation. */
};

/** Scope pane + Create/Open/Run orchestration for Workflows. */
export function WorkflowWorkspaceController({
  project,
  snapshot,
  updateSnapshot,
  toast,
  stageCaptureOverride,
  getExportCanvas,
  clearCaptureOverride,
  ensureDesignTab,
  showRemindBanner = false,
  onDismissRemindBanner,
  visible = true,
  layoutKey,
  previewSession,
  onPreviewSessionChange,
  onPreviewRow,
  onWorkflowBusyChange,
}: Props) {
  void stageCaptureOverride;
  const [geometry, setGeometry] = useState<FloatingPaneGeometry>(
    DEFAULT_WORKFLOW_SCOPE_GEOM,
  );
  const [sheetDirty, setSheetDirty] = useState(false);
  const [running, setRunning] = useState(false);
  const [publishingCollection, setPublishingCollection] = useState(false);
  const [runMessage, setRunMessage] = useState<string | null>(null);
  const [runLog, setRunLog] = useState<string[]>([]);
  const [counties, setCounties] = useState<CountyOpt[]>([]);
  const [countiesLoading, setCountiesLoading] = useState(false);

  useEffect(() => {
    onWorkflowBusyChange?.(running);
    return () => onWorkflowBusyChange?.(false);
  }, [running, onWorkflowBusyChange]);

  const activeId = snapshot.activeWorkflowId || null;
  const workflow = useMemo(
    () => (snapshot.workflows || []).find((w) => w.id === activeId) || null,
    [snapshot.workflows, activeId],
  );
  const autoLabels = automationProductLabel(
    workflow?.template.format || "frame",
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const wf = params.get("workflow");
    if (!wf) return;
    const def = (snapshot.workflows || []).find((w) => w.id === wf);
    if (!def) return;
    const tabId = def.template.designTabId;
    updateSnapshot((s) => ({
      ...s,
      activeWorkflowId: wf,
      activeTabId:
        tabId && s.tabs.some((t) => t.id === tabId) ? tabId : s.activeTabId,
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id]);

  useEffect(() => {
    if (!activeId) return;
    let cancelled = false;

    const btype = (project.boundary_type || "").toLowerCase();
    const sourceId =
      project.boundary_source_id ||
      (typeof project.onboarding?.boundarySourceId === "string"
        ? project.onboarding.boundarySourceId
        : null);
    const countyHint = (project.county_name || "").trim().toLowerCase();

    async function mapRegions(res: Response): Promise<CountyOpt[]> {
      if (!res.ok) return [];
      const data = (await res.json()) as {
        name: string;
        fips?: string | null;
        countyNum?: string | null;
      }[];
      if (!Array.isArray(data)) return [];
      return data.map((r) => ({
        name: r.name,
        fips: r.fips || r.countyNum || null,
      }));
    }

    async function fetchRegions(sid: string): Promise<CountyOpt[]> {
      const res = await fetch(
        `/api/catalog/sources/${encodeURIComponent(sid)}/boundary-regions`,
      );
      return mapRegions(res);
    }

    async function fetchCountiesFallback(): Promise<CountyOpt[]> {
      const res = await fetch("/api/catalog/counties");
      return mapRegions(res);
    }

    /** Legacy catalog projects may lack onboarding.boundarySourceId. */
    async function resolveLegacyCatalogSourceId(): Promise<string | null> {
      const [pubRes, privRes] = await Promise.all([
        fetch("/api/catalog/sources?studyBoundary=true"),
        fetch("/api/catalog/private"),
      ]);
      const pub = pubRes.ok ? ((await pubRes.json()) as unknown) : [];
      const priv = privRes.ok ? ((await privRes.json()) as unknown) : [];
      type Src = {
        id: string;
        layerId?: string;
        displayTitle?: string;
        studyBoundary?: boolean;
        ingestStatus?: string;
        featureCount?: number;
      };
      const list = [...(Array.isArray(pub) ? pub : []), ...(Array.isArray(priv) ? priv : [])] as Src[];
      const ready = list.filter(
        (s) =>
          s.studyBoundary &&
          s.ingestStatus === "ingested" &&
          (s.featureCount || 0) > 0,
      );
      // Prefer county-like titles; never require a fixed layerId.
      const byTitle = ready.find((s) =>
        /count(y|ies)/i.test(s.displayTitle || ""),
      );
      if (byTitle) return byTitle.id;
      if (!countyHint) return ready[0]?.id || null;
      for (const s of ready) {
        const regions = await fetchRegions(s.id);
        if (
          regions.some((r) => {
            const n = r.name.trim().toLowerCase();
            return (
              n === countyHint ||
              n.replace(/\s+county$/, "") ===
                countyHint.replace(/\s+county$/, "")
            );
          })
        ) {
          return s.id;
        }
      }
      return ready[0]?.id || null;
    }

    void (async () => {
      // Defer setState out of the synchronous effect body (react-hooks/set-state-in-effect).
      await Promise.resolve();
      if (cancelled) return;
      setCountiesLoading(true);
      try {
        let list: CountyOpt[] = [];
        if (isDrawnBoundaryType(btype)) {
          list = [];
        } else if (btype === "catalog") {
          let sid = sourceId;
          if (!sid) sid = await resolveLegacyCatalogSourceId();
          if (sid) list = await fetchRegions(sid);
          if (!list.length) list = await fetchCountiesFallback();
        } else {
          // county (or unknown dataset-backed) → CA counties list
          list = await fetchCountiesFallback();
        }
        if (!cancelled) setCounties(list);
      } catch {
        if (!cancelled) setCounties([]);
      } finally {
        if (!cancelled) setCountiesLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    activeId,
    project.boundary_type,
    project.boundary_source_id,
    project.county_name,
    project.onboarding,
  ]);

  function patchWorkflow(next: WorkflowDefinition) {
    updateSnapshot((s) => ({
      ...s,
      workflows: (s.workflows || []).map((w) =>
        w.id === next.id ? next : w,
      ),
    }));
  }

  // Presentation Scripts were historically named "{project} Workflow" — rename once.
  useEffect(() => {
    if (!workflow) return;
    if (workflow.template.format !== "presentation") return;
    const name = (workflow.name || "").trim();
    if (!/ Workflow$/i.test(name)) return;
    const nextName = name.replace(/ Workflow$/i, " Script");
    if (nextName === name) return;
    patchWorkflow(touchWorkflow({ ...workflow, name: nextName }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workflow?.id, workflow?.template.format, workflow?.name]);

  // Presentation: default Template Slides to slide 1 when unset (required before Prepare).
  useEffect(() => {
    if (!workflow || workflow.template.format !== "presentation") return;
    if (workflow.exportSettings.presentationExpandDeck === false) return;
    if (workflow.exportSettings.templateSlideIds?.length) return;
    const designTabId = workflow.template.designTabId;
    const slides =
      snapshot.tabs.find((t) => t.id === designTabId)?.design?.slides || [];
    const marked = slides.filter((s) => s.isWorkflowTemplate).map((s) => s.id);
    const ids = marked.length
      ? marked
      : slides[0]
        ? [slides[0].id]
        : [];
    if (!ids.length) return;
    const healed = touchWorkflow({
      ...workflow,
      exportSettings: {
        ...workflow.exportSettings,
        templateSlideIds: ids,
      },
    });
    const idSet = new Set(ids);
    updateSnapshot((s) => ({
      ...s,
      workflows: (s.workflows || []).map((w) =>
        w.id === healed.id ? healed : w,
      ),
      tabs: s.tabs.map((t) => {
        if (t.id !== designTabId || !t.design?.slides) return t;
        return {
          ...t,
          design: {
            ...t.design,
            slides: t.design.slides.map((slide) => ({
              ...slide,
              isWorkflowTemplate: idSet.has(slide.id),
            })),
          },
        };
      }),
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- heal once when ids missing
  }, [workflow?.id, workflow?.exportSettings.templateSlideIds?.length]);

  function closeScope() {
    updateSnapshot((s) => ({ ...s, activeWorkflowId: null }));
    setSheetDirty(false);
    onPreviewSessionChange(null);
    clearCaptureOverride();
  }

  async function onPrepareWorkflow() {
    if (!workflow || sheetDirty || running) return;
    const templateStudyAreaKey =
      workflow.scope.studyAreas.find((s) => s.kind === "project")?.key ||
      workflow.scope.studyAreas[0]?.key ||
      null;
    const recipe =
      snapshotWorkflowRecipe({
        snapshot,
        designTabId: workflow.template.designTabId || "",
        mapTabId: workflow.analytical.mapTabId,
        templateStudyAreaKey,
      }) || workflow.template.recipeSnapshot;
    if (recipe) {
      patchWorkflow({
        ...workflow,
        template: { ...workflow.template, recipeSnapshot: recipe },
        analytical: {
          ...workflow.analytical,
          blockRefs: recipe.blockRefs,
          symbologyByLayerKey: recipe.symbologyByLayerKey,
          conditionsByBlockId: recipe.conditionsByBlockId,
          conditionTargetsByBlockId: recipe.conditionTargetsByBlockId,
        },
      });
    }
    if (!recipe) {
      toast("Could Not Snapshot Workflow Recipe");
      return;
    }

    setRunning(true);
    setRunLog([]);
    setRunMessage("Processing…");
    onPreviewSessionChange(null);
    clearCaptureOverride();

    const designTabId = workflow.template.designTabId;
    if (designTabId) await ensureDesignTab(designTabId);

    const { projectLayerIds, layerKeyAliases } = buildWorkflowLayerKeyAliases(
      project.layers || [],
    );

    try {
      const session = await prepareWorkflowInstances({
        def: workflow,
        recipe,
        projectId: project.id,
        projectName: project.name,
        projectLayerIds,
        layerKeyAliases,
        dynamicCtx: {
          projectName: project.name,
          description: project.description,
          createdAt: project.created_at,
          updatedAt: project.updated_at,
          countyName: project.county_name,
          boundaryType: project.boundary_type,
          mode: project.mode,
          credits: "© OpenFreeMap · © OpenStreetMap",
        },
        onProgress: (_message, log) => {
          setRunMessage("Processing…");
          setRunLog(log);
        },
      });
      onPreviewSessionChange(session);
      if (workflow.template.format === "frame") {
        cacheWorkflowFramePackage({
          session,
          workflowName: workflow.name,
          projectId: project.id,
          projectName: project.name,
        });
      }
      if (session.activeRowId) await onPreviewRow(session.activeRowId);
      const warnCounties = Object.values(session.instances).filter(
        (inst) => (inst.materializeMeta?.layerWarnings?.length || 0) > 0,
      ).length;
      if (warnCounties) {
        toast(
          `${autoLabels.product} Prepared — ${warnCounties} count${warnCounties === 1 ? "y" : "ies"} missing map layer(s) (see prepare log)`,
        );
      } else {
        toast(`${autoLabels.product} Prepared — Preview Each Area`);
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : "Prepare Failed");
    } finally {
      setRunning(false);
      setRunMessage(null);
    }
  }

  async function onExportPrepared() {
    if (!workflow || !previewSession || running) return;

    const isPresentationExpand =
      workflow.template.format === "presentation" &&
      workflow.exportSettings.presentationExpandDeck !== false;

    if (isPresentationExpand) {
      setRunning(true);
      setRunLog([]);
      setRunMessage("Expanding Into Deck…");
      try {
        const designTabId = workflow.template.designTabId;
        if (!designTabId) throw new Error("Missing Design tab");
        await ensureDesignTab(designTabId);
        const templateTab = snapshot.tabs.find((t) => t.id === designTabId);
        const liveDoc = templateTab?.design;
        if (!liveDoc || liveDoc.format !== "presentation") {
          throw new Error("Presentation Design not found");
        }
        const instances = workflow.sheet.rows
          .map((r) => previewSession.instances[r.id])
          .filter(Boolean) as import("@/lib/workflow-instance").WorkflowRowInstance[];
        const result = expandPresentationWorkflowDeck({
          doc: liveDoc,
          instances,
          templateSlideIds: workflow.exportSettings.templateSlideIds,
          clearGenerated: true,
        });
        updateSnapshot((s) => ({
          ...s,
          tabs: s.tabs.map((t) =>
            t.id === designTabId && t.design
              ? { ...t, design: result.doc }
              : t,
          ),
        }));
        clearCaptureOverride();
        onPreviewSessionChange(null);
        closeScope();
        toast(
          `Expanded ${result.insertedCount} Slide${result.insertedCount === 1 ? "" : "s"} · ${result.rowCount} Study Area${result.rowCount === 1 ? "" : "s"}`,
        );
      } catch (e) {
        toast(e instanceof Error ? e.message : "Expand Failed");
      } finally {
        setRunning(false);
        setRunMessage(null);
      }
      return;
    }

    setRunning(true);
    setRunLog([]);
    setRunMessage("Exporting…");
    onPreviewSessionChange({ ...previewSession, phase: "exporting" });

    const templateTab = snapshot.tabs.find(
      (t) => t.id === workflow.template.designTabId,
    );
    const designTabId = workflow.template.designTabId;
    if (designTabId) await ensureDesignTab(designTabId);

    try {
      const { run } = await exportPreparedWorkflowSession(
        workflow,
        previewSession,
        {
          projectId: project.id,
          projectName: project.name,
          mapTitle: templateTab?.title || "Design",
          applyRow: async (inst) => {
            await onPreviewRow(inst.rowId);
            const canvas = getExportCanvas();
            if (!canvas) {
              throw new Error("[data-design-export-canvas] not found");
            }
            return canvas;
          },
          restorePrimary: () => {
            clearCaptureOverride();
            return Promise.resolve();
          },
          onProgress: () => {
            setRunMessage("Exporting…");
          },
          onDefinitionUpdate: (def) => patchWorkflow(def),
        },
      );
      if (run.status === "succeeded") {
        toast("Workflow Export Complete — Summary CSV & Publish Maps still available");
        onPreviewSessionChange({ ...previewSession, phase: "ready" });
      } else {
        toast(run.log[run.log.length - 1] || "Export Finished With Errors");
        setRunLog([...run.log]);
        onPreviewSessionChange({ ...previewSession, phase: "ready" });
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : "Export Failed");
    } finally {
      setRunning(false);
      setRunMessage(null);
      clearCaptureOverride();
    }
  }

  async function onPublishCollection() {
    if (!workflow || !previewSession || running || publishingCollection) return;
    if (workflow.template.format !== "frame") {
      toast("Publish Maps as Collection is available for Frame Workflows only");
      return;
    }
    setPublishingCollection(true);
    setRunMessage("Publishing maps…");
    try {
      const result = await publishWorkflowMapsAsCollection({
        session: previewSession,
        workflowName: workflow.name,
        projectId: project.id,
        projectName: project.name,
        onProgress: (msg) => setRunMessage(msg),
      });
      toast(
        `Published ${result.mapCount} map${result.mapCount === 1 ? "" : "s"} → Collection “${result.title}” (Home → Exports)`,
      );
    } catch (e) {
      toast(e instanceof Error ? e.message : "Publish Collection Failed");
    } finally {
      setPublishingCollection(false);
      setRunMessage(null);
    }
  }

  async function onValidateAndRun(fromPrepared = false) {
    if (fromPrepared) {
      await onExportPrepared();
      return;
    }
    await onPrepareWorkflow();
  }

  if (!workflow || !activeId) {
    return running ? (
      <div className="pointer-events-none absolute bottom-3 left-3 z-40 inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-800 shadow">
        <Lock className="size-3" />
        <Loader2 className="size-3 animate-spin" />
        {runMessage || "Processing…"}
      </div>
    ) : null;
  }

  return (
    <>
      <WorkflowScopeFloating
        open={visible}
        geometry={geometry}
        onGeometryChange={setGeometry}
        layoutKey={layoutKey}
        workflow={workflow}
        projectId={project.id}
        projectName={project.name}
        countyDatasetCount={counties.length}
        counties={counties}
        countiesLoading={countiesLoading}
        sheetDirty={sheetDirty}
        running={running}
        runMessage={runMessage}
        runLog={runLog}
        showRemindBanner={showRemindBanner}
        onDismissRemind={() => onDismissRemindBanner?.()}
        onChange={(next) => patchWorkflow(touchWorkflow(next))}
        onSheetDirtyChange={setSheetDirty}
        onClose={closeScope}
        onValidateAndRun={() => onValidateAndRun(false)}
        onExportPrepared={() => onExportPrepared()}
        onPublishCollection={() => onPublishCollection()}
        publishingCollection={publishingCollection}
        previewSession={previewSession}
        onPreviewRow={onPreviewRow}
        boundaryType={project.boundary_type}
        projectStudyAreaDisplay={
          (project.study_area_display as Record<string, unknown> | null) ||
          (project.study_area as Record<string, unknown> | null)
        }
        presentationSlides={(
          snapshot.tabs.find((t) => t.id === workflow.template.designTabId)
            ?.design?.slides || []
        ).map((s) => ({
          id: s.id,
          title: s.title,
          isWorkflowTemplate: s.isWorkflowTemplate,
        }))}
        onSyncTemplateMarks={(slideIds) => {
          const designTabId = workflow.template.designTabId;
          if (!designTabId) return;
          const idSet = new Set(slideIds);
          updateSnapshot((s) => ({
            ...s,
            tabs: s.tabs.map((t) => {
              if (t.id !== designTabId || !t.design?.slides) return t;
              return {
                ...t,
                design: {
                  ...t.design,
                  slides: t.design.slides.map((slide) => ({
                    ...slide,
                    isWorkflowTemplate: idSet.has(slide.id),
                  })),
                },
              };
            }),
          }));
        }}
        onRemoveVariable={(variableId) => {
          if (!workflow) return;
          const { definition, removedKey } = removeVariableFromWorkflow(
            workflow,
            variableId,
          );
          updateSnapshot((s) => {
            let tabs = s.tabs;
            if (removedKey) {
              const designTabId = definition.template.designTabId;
              tabs = s.tabs.map((t) => {
                if (!t.design) return t;
                if (designTabId && t.id !== designTabId) return t;
                if (
                  t.design.workflowTemplate?.workflowId &&
                  t.design.workflowTemplate.workflowId !== definition.id
                ) {
                  return t;
                }
                return {
                  ...t,
                  design: stripWorkflowKeyFromDesignDoc(t.design, removedKey),
                };
              });
            }
            return {
              ...s,
              workflows: (s.workflows || []).map((w) =>
                w.id === definition.id ? definition : w,
              ),
              tabs,
            };
          });
          setSheetDirty(false);
          toast(`${autoLabels.variable} Removed`);
        }}
      />
      {/* Status lives in Scope footer while Scope is open — avoid a second badge. */}
      {running && !visible ? (
        <div className="pointer-events-none absolute bottom-3 left-3 z-40 inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-800 shadow">
          <Lock className="size-3" />
          <Loader2 className="size-3 animate-spin" />
          {runMessage || "Processing…"}
        </div>
      ) : null}
    </>
  );
}

export function createWorkflowFromDesign(opts: {
  project: Project;
  designTabId: string;
  format: DesignDocument["format"];
  mapTabId?: string | null;
  snapshot: WorkspaceSnapshot;
  symbologyByLayerKey?: WorkflowDefinition["analytical"]["symbologyByLayerKey"];
  conditionsByBlockId?: WorkflowDefinition["analytical"]["conditionsByBlockId"];
  conditionTargetsByBlockId?: WorkflowDefinition["analytical"]["conditionTargetsByBlockId"];
}): {
  definition: WorkflowDefinition;
  binding: { workflowId: string; locked: boolean };
} {
  if (opts.format === "storymap") {
    throw new Error(
      "Storymaps are publish-only and cannot be turned into Workflows.",
    );
  }
  const study = projectStudyAreaEntry({
    countyName: opts.project.county_name,
    projectId: opts.project.id,
    boundaryType: opts.project.boundary_type,
  });
  const recipeSnapshot =
    snapshotWorkflowRecipe({
      snapshot: opts.snapshot,
      designTabId: opts.designTabId,
      mapTabId: opts.mapTabId,
      templateStudyAreaKey: study.key,
    }) || null;

  const nameSuffix = opts.format === "presentation" ? "Script" : "Workflow";
  const definition = createWorkflowDefinition({
    projectId: opts.project.id,
    name: `${opts.project.name} ${nameSuffix}`,
    format: opts.format,
    designTabId: opts.designTabId,
    mapTabId: opts.mapTabId,
    studyArea: study,
    symbologyByLayerKey:
      recipeSnapshot?.symbologyByLayerKey || opts.symbologyByLayerKey,
    conditionsByBlockId:
      recipeSnapshot?.conditionsByBlockId || opts.conditionsByBlockId,
    conditionTargetsByBlockId:
      recipeSnapshot?.conditionTargetsByBlockId ||
      opts.conditionTargetsByBlockId,
    blockRefs: recipeSnapshot?.blockRefs,
  });
  if (recipeSnapshot) {
    definition.template.recipeSnapshot = recipeSnapshot;
  }
  if (opts.format === "presentation") {
    const design =
      opts.snapshot.tabs.find((t) => t.id === opts.designTabId)?.design || null;
    const firstSlideId = design?.slides?.[0]?.id;
    if (firstSlideId) {
      definition.exportSettings.templateSlideIds = [firstSlideId];
    }
  }
  return {
    definition,
    binding: { workflowId: definition.id, locked: false },
  };
}

export function addVariableToWorkflow(
  def: WorkflowDefinition,
  variable: Omit<WorkflowVariableDef, "id"> & { id?: string },
  opts?: { prefillStudyArea?: boolean },
): WorkflowDefinition {
  const id = variable.id || newWorkflowVarId();
  const nextVar: WorkflowVariableDef = { ...variable, id };
  let next = {
    ...def,
    scope: {
      ...def.scope,
      variables: [...def.scope.variables.filter((v) => v.key !== nextVar.key), nextVar],
    },
  };
  next = syncSheetRowsToStudyAreas(next);
  const shouldPrefill =
    opts?.prefillStudyArea ||
    nextVar.metadataField === "study-area" ||
    nextVar.metadataField === "county";
  if (shouldPrefill) {
    // Force metadata so Sheet previews resolve even if caller omitted it.
    if (!nextVar.metadataField) {
      nextVar.metadataField = "study-area";
      next = {
        ...next,
        scope: {
          ...next.scope,
          variables: next.scope.variables.map((v) =>
            v.id === id ? { ...v, metadataField: "study-area" } : v,
          ),
        },
      };
    }
    next = {
      ...next,
      sheet: {
        ...next.sheet,
        rows: next.sheet.rows.map((r) => {
          const sa = next.scope.studyAreas.find((s) => s.key === r.studyAreaKey);
          return {
            ...r,
            values: {
              ...r.values,
              [id]: sa?.label || r.values[id] || "",
            },
          };
        }),
      },
    };
  }
  return touchWorkflow(ensureStudyAreaSheetPreviews(next));
}

export function removeVariableFromWorkflow(
  def: WorkflowDefinition,
  variableId: string,
): { definition: WorkflowDefinition; removedKey: string | null } {
  const removed = def.scope.variables.find((v) => v.id === variableId);
  if (!removed) return { definition: def, removedKey: null };
  const nextVars = def.scope.variables.filter((v) => v.id !== variableId);
  const nextRows = def.sheet.rows.map((r) => {
    const values = { ...r.values };
    delete values[variableId];
    return { ...r, values };
  });
  return {
    definition: touchWorkflow({
      ...def,
      scope: { ...def.scope, variables: nextVars },
      sheet: { ...def.sheet, rows: nextRows },
    }),
    removedKey: removed.key,
  };
}

function stripWorkflowKeyFromDesignDoc(
  doc: DesignDocument,
  key: string,
): DesignDocument {
  const mapBlocks = (blocks: DesignBlock[]): DesignBlock[] =>
    blocks.map((b) => {
      if (b.type !== "text") return b;
      return {
        ...b,
        spans: stripWorkflowSpansByKeys(b.content, b.spans, [key]),
      };
    });
  const next: DesignDocument = {
    ...doc,
    blocks: mapBlocks(doc.blocks || []),
  };
  if (doc.slides?.length) {
    next.slides = doc.slides.map((s) => ({
      ...s,
      blocks: mapBlocks(s.blocks || []),
    }));
  }
  return next;
}

export function persistWorkflowToLibrary(
  def: WorkflowDefinition,
  project: Project,
) {
  upsertWorkflowLibraryEntry({
    workflowId: def.id,
    projectId: project.id,
    projectName: project.name,
    name: def.name,
    format: def.template.format,
    status: def.status,
    updatedAt: def.updatedAt,
  }, { revive: true });
}

export function saveDesignAsStaticTemplate(opts: {
  project: Project;
  doc: DesignDocument;
  name: string;
  description: string;
  ownerUserId?: string;
}) {
  return saveStaticTemplate({
    name: opts.name,
    description: opts.description,
    format: opts.doc.format,
    layout: scrubDesignDocumentForTemplate(opts.doc),
    ownerUserId: opts.ownerUserId,
    projectId: opts.project.id,
  });
}

export { GitBranch };
