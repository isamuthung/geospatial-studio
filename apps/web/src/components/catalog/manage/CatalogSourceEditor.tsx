"use client";

import {
  Check,
  CircleHelp,
  FolderPlus,
  Loader2,
  Upload,
  X,
} from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";

import { readApiDetail } from "@/lib/api-detail";
import { csvXyDegreeWarning } from "@/lib/csv-points";
import { RasterLegendEditor } from "@/components/workspace/RasterLegendEditor";
import { CATALOG_EDITOR_TABS } from "@/lib/catalog-editor-tabs";
import {
  assignCatalogSourcesToFolder,
  catalogFolderPathLabel,
  fetchCatalogFolders,
  unassignCatalogSources,
  type CatalogFolder,
} from "@/lib/catalog-folders";
import type { CatalogField, CatalogSource } from "@/lib/catalog-types";
import {
  catalogCoverageKind,
  catalogIngestEditorDetail,
  catalogIngestErrorMessage,
  catalogIngestPercent,
  catalogSourceSizeLabel,
  formatDataSize,
} from "@/lib/catalog-types";
import {
  ADVANCED_COLLECTION_METHODS,
  ADVANCED_EXTENTS,
  ARTIFACT_CONTENT_KINDS,
  CATALOG_AREA_CLS,
  CATALOG_BTN_ACCENT,
  CATALOG_BTN_GHOST,
  CATALOG_GROUP_SUGGESTIONS,
  CATALOG_INPUT_CLS,
  CATALOG_SOURCE_TYPES,
  collectionMethodForAccessMode,
  isSourceIngested,
  isSpatialSourceType,
  layerServiceUrlError,
  portalFiletypeForAccessMode,
  type CatalogEditorTab,
  type CatalogFileKind,
  type CatalogFormState,
} from "@/lib/catalog-form";
import { readIngestPrep } from "@/lib/catalog-intelligence";
import {
  detectionFromInspect,
  detectSpatialLink,
  type SpatialLinkDetection,
} from "@/lib/spatial-link";
import {
  isRasterPreparedUpload,
  portalLabelForKind,
  prepareSpatialUpload,
  SPATIAL_ADMIN_UPLOAD_MAX_BYTES,
  SPATIAL_UPLOAD_MAX_BYTES,
  spatialUploadAccept,
  spatialUploadLimitLabel,
} from "@/lib/spatial-upload";

type InspectPayload = {
  source: CatalogSource;
  fields: CatalogField[];
  columns: string[];
  rows: Record<string, unknown>[];
  rowLimit: number;
  truncated: boolean;
  geometryTypes: Record<string, number>;
};

export type CatalogSourceEditorVariant = "admin" | "private" | "pending";

function optionsWithCurrent(
  options: readonly string[],
  current: string,
): string[] {
  const trimmed = current.trim();
  if (trimmed && !options.includes(trimmed)) {
    return [trimmed, ...options];
  }
  return [...options];
}

function LabelWithInfo({
  label,
  help,
}: {
  label: ReactNode;
  help: string;
}) {
  return (
    <span className="inline-flex items-center gap-1">
      {label}
      <span
        title={help}
        aria-label={help}
        className="inline-flex cursor-help text-zinc-400"
      >
        <CircleHelp className="size-3.5" />
      </span>
    </span>
  );
}

/** Stage 1 paste — Details only. Field dictionaries live on the Fields tab. */
function AiMetadataField({
  form,
  onPatch,
}: {
  form: CatalogFormState;
  onPatch: <K extends keyof CatalogFormState>(
    key: K,
    value: CatalogFormState[K],
  ) => void;
}) {
  return (
    <Field
      label={
        <LabelWithInfo
          label="Metadata AI"
          help="Provide metadata details and AI will help organize title, description, publisher, and coverage. Column dictionaries belong on the Fields tab."
        />
      }
      className="sm:col-span-2"
    >
      <textarea
        className={CATALOG_AREA_CLS}
        rows={3}
        value={form.metadataNotes}
        onChange={(e) => onPatch("metadataNotes", e.target.value)}
        placeholder="Provide Metadata Details And AI Will Help Organize It."
      />
    </Field>
  );
}

export function CatalogSourceEditor({
  editing,
  form,
  tab,
  busy,
  busyLabel = null,
  error,
  toast = null,
  uploadFileName = null,
  uploadBytes = null,
  variant = "admin",
  inspectPath,
  requestMessage = "",
  onRequestMessageChange,
  onTab,
  onPatch,
  onSetForm,
  onClose,
  onSave,
  onApprove,
  onReject,
  onIngestApi,
  onUpload,
  onUploadError,
  onSplitLayers,
  onDismissError,
  onClearPageError,
  onCancelIngest,
  onRunFieldsAi,
  ingestButtonLabel,
  foldersUrl,
  defaultFolderId = null,
  onFolderIdChange,
  fileIntoFolder = true,
}: {
  editing: CatalogSource | null;
  form: CatalogFormState;
  tab: CatalogEditorTab;
  busy: boolean;
  busyLabel?: string | null;
  error: string | null;
  toast?: string | null;
  uploadFileName?: string | null;
  uploadBytes?: number | null;
  variant?: CatalogSourceEditorVariant;
  /** Override inspect API (default admin). */
  inspectPath?: string;
  requestPublic?: boolean;
  onRequestPublicChange?: (v: boolean) => void;
  requestMessage?: string;
  onRequestMessageChange?: (v: string) => void;
  onTab: (t: CatalogEditorTab) => void;
  onPatch: <K extends keyof CatalogFormState>(
    key: K,
    value: CatalogFormState[K],
  ) => void;
  onSetForm: (
    updater: (prev: CatalogFormState) => CatalogFormState,
  ) => void;
  onClose: () => void;
  onSave: () => void;
  onApprove?: () => void;
  onReject?: () => void;
  onIngestApi: () => void;
  onUpload: (file: File | null) => void;
  /** Surface prepare/upload failures (e.g. unsupported type). */
  onUploadError?: (message: string) => void;
  /** A File Geodatabase or GeoPackage with several spatial layers. */
  onSplitLayers?: (
    file: File,
    layers: { name: string }[],
    folderId?: string | null,
  ) => void;
  /** Clear persisted ingest error on the source (status → empty/ready). */
  onDismissError?: () => void;
  /** Clear transient page/editor error banner only. */
  onClearPageError?: () => void;
  onCancelIngest?: () => void;
  /** Re-run Stage 2 AI aliases & descriptions only (admin + private). */
  onRunFieldsAi?: () => void;
  /** Override the first-time ingest button (workspace Add Layer uses Upload). */
  ingestButtonLabel?: string;
  /** Same folder list the batch queue uses. Omit to hide the control. */
  foldersUrl?: string;
  defaultFolderId?: string | null;
  onFolderIdChange?: (folderId: string | null) => void;
  /** File the source as soon as it exists. Group add files after the share instead. */
  fileIntoFolder?: boolean;
}) {
  const titleId = useId();
  const [inspect, setInspect] = useState<InspectPayload | null>(null);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [inspectBusy, setInspectBusy] = useState(false);
  const [catalogFolders, setCatalogFolders] = useState<CatalogFolder[]>([]);
  const [chosenFolderId, setChosenFolderId] = useState<string | null>(() =>
    editing?.id ? editing.folderId || null : defaultFolderId || null,
  );
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [folderError, setFolderError] = useState<string | null>(null);
  const newFolderInputRef = useRef<HTMLInputElement>(null);
  const folderTouchedRef = useRef(false);
  const ingested = isSourceIngested(editing);
  const spatial = isSpatialSourceType(form.sourceType);
  const ingestActive = Boolean(
    editing &&
      (editing.ingestStatus === "ingesting" ||
        readIngestPrep(editing).queueStatus === "queued" ||
        readIngestPrep(editing).queueStatus === "running"),
  );
  const [intakeBusy, setIntakeBusy] = useState(false);
  const canStartIngest = Boolean(spatial && !ingested && !ingestActive);

  useEffect(() => {
    if (!foldersUrl) return;
    let cancelled = false;
    const id = window.setTimeout(() => {
      void fetchCatalogFolders(foldersUrl).then((next) => {
        if (!cancelled) setCatalogFolders(next);
      });
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
  }, [foldersUrl]);

  useEffect(() => {
    const id = window.setTimeout(() => onFolderIdChange?.(chosenFolderId), 0);
    return () => window.clearTimeout(id);
  }, [chosenFolderId, onFolderIdChange]);

  useEffect(() => {
    if (!newFolderOpen) return;
    const id = window.setTimeout(() => newFolderInputRef.current?.focus(), 0);
    return () => window.clearTimeout(id);
  }, [newFolderOpen]);

  useEffect(() => {
    if (folderTouchedRef.current) return;
    const next = editing?.id ? editing.folderId || null : defaultFolderId || null;
    const id = window.setTimeout(() => setChosenFolderId(next), 0);
    return () => window.clearTimeout(id);
  }, [editing?.id, editing?.folderId, defaultFolderId]);

  function chooseFolder(folderId: string | null) {
    folderTouchedRef.current = true;
    setChosenFolderId(folderId);
    setFolderError(null);
    onFolderIdChange?.(folderId);
    const sourceId = editing?.id;
    if (!fileIntoFolder || !foldersUrl || !sourceId || sourceId.startsWith("local-")) {
      return;
    }
    void (async () => {
      try {
        if (folderId) {
          await assignCatalogSourcesToFolder(foldersUrl, folderId, [sourceId]);
        } else {
          await unassignCatalogSources(`${foldersUrl}/unassign`, [sourceId]);
        }
      } catch (err) {
        setFolderError(
          err instanceof Error ? err.message : "Could Not Add To Folder",
        );
      }
    })();
  }

  async function createFolderNamed(name: string) {
    const trimmed = name.trim();
    if (!trimmed || !foldersUrl) return;
    setCreatingFolder(true);
    setFolderError(null);
    try {
      const res = await fetch(foldersUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmed, parentId: null }),
      });
      const created = (await res.json().catch(() => null)) as CatalogFolder | null;
      if (!res.ok || !created?.id) {
        setFolderError(readApiDetail(created, "Could Not Create That Folder"));
        const next = await fetchCatalogFolders(foldersUrl);
        setCatalogFolders(next);
        return;
      }
      setCatalogFolders((prev) =>
        prev.some((folder) => folder.id === created.id) ? prev : [...prev, created],
      );
      chooseFolder(created.id);
      setNewFolderName("");
      setNewFolderOpen(false);
    } finally {
      setCreatingFolder(false);
    }
  }

  const folderChoices = catalogFolders
    .filter((folder) => !folder.archivedAt)
    .map((folder) => ({
      id: folder.id,
      label: catalogFolderPathLabel(catalogFolders, folder.id) || folder.name,
    }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const showUploadButton = Boolean(variant === "admin" && canStartIngest);
  /** Lock only while this pane is saving — ingest continues in the background. */
  const jobLocked = Boolean(busy);
  const ingestingNow = editing?.ingestStatus === "ingesting";
  const stoppingNow =
    editing?.ingestProgress?.phase === "cancelling" ||
    Boolean(busyLabel && /stopping/i.test(busyLabel));
  const [nowMs, setNowMs] = useState(() => Date.now());
  const ingestPercent = editing ? catalogIngestPercent(editing) : null;
  const persistedError = editing ? catalogIngestErrorMessage(editing) : null;
  const showPersistedError =
    Boolean(editing && editing.ingestStatus === "error" && persistedError);
  /** One status message — persisted ingest error wins over transient page error. */
  const statusError = showPersistedError ? persistedError : error;
  const resolvedInspectPath =
    inspectPath ||
    (editing ? `/api/admin/catalog/${editing.id}/inspect` : null);

  const rasterEditor =
    form.coverageKind === "raster" ||
    form.fileKind === "geotiff" ||
    (editing ? catalogCoverageKind(editing) === "raster" : false);
  const tabs = CATALOG_EDITOR_TABS.map((tabItem) =>
    rasterEditor && tabItem.id === "fields"
      ? { ...tabItem, label: "Legend" }
      : tabItem,
  );

  const activeTab: CatalogEditorTab =
    (!spatial || !ingested) && tab !== "details" ? "details" : tab;

  function selectTab(next: CatalogEditorTab) {
    if (!spatial && next !== "details") return;
    if (spatial && !ingested && next !== "details") return;
    onTab(next);
  }

  function handlePrimarySave() {
    if (intakeBusy) return;
    if (canStartIngest) onSave();
    else onClose();
  }

  async function loadInspect() {
    if (!spatial || !editing || !resolvedInspectPath || !ingested) {
      setInspect(null);
      return;
    }
    setInspectBusy(true);
    setInspectError(null);
    const res = await fetch(`${resolvedInspectPath}?limit=200`);
    const body = await res.json().catch(() => ({}));
    setInspectBusy(false);
    if (!res.ok) {
      setInspectError(
        typeof body.detail === "string" ? body.detail : "Inspect Failed",
      );
      return;
    }
    const payload = body as InspectPayload;
    setInspect(payload);

    // Auto-sync discovered columns into form.fields when empty.
    if (payload.columns?.length) {
      onSetForm((prev) => {
        if (prev.fields.filter((f) => f.name.trim()).length > 0) return prev;
        return {
          ...prev,
          fields: payload.columns
            .filter((c) => c && c !== "__geometryType")
            .map((c) => ({
              name: c,
              alias: "",
              type: "string",
              description: "",
            })),
        };
      });
    }
  }

  useEffect(() => {
    if (!ingestingNow) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [ingestingNow]);

  useEffect(() => {
    if (!spatial || !ingested) {
      queueMicrotask(() => setInspect(null));
      return;
    }
    if (tab === "inspect" || tab === "fields") {
      queueMicrotask(() => void loadInspect());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload when tab/editing change
  }, [tab, editing?.id, ingested, spatial]);

  useEffect(() => {
    if ((!spatial || !ingested) && tab !== "details") onTab("details");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ingested, tab, spatial]);

  const primaryLabel = intakeBusy
    ? "Preparing…"
    : busy
    ? editing
      ? "Working…"
      : "Saving…"
    : canStartIngest
      ? ingestButtonLabel ||
        (variant === "private" ? "Save & Ingest" : "Ingest Now")
      : "Save";

  return createPortal(
    <div className="fixed inset-0 z-[410] flex items-center justify-center p-3 sm:p-6">
      <button
        type="button"
        aria-label="Close"
        className="absolute inset-0 bg-zinc-900/30 backdrop-blur-[1px]"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative flex h-[min(92vh,760px)] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-xl"
      >
        {toast &&
        !/^draft saved$/i.test(toast.trim()) &&
        !/^saved$/i.test(toast.trim()) ? (
          <div className="pointer-events-none absolute inset-x-0 top-3 z-20 flex justify-center px-4">
            <p
              role="status"
              className="rounded-md border border-zinc-200 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white shadow-lg"
            >
              {toast}
            </p>
          </div>
        ) : null}
        {ingestingNow || jobLocked ? (
          <div className="border-b border-sky-100 bg-sky-50 px-4 py-2 sm:px-5">
            <div className="flex items-center gap-2 text-[11px] font-medium text-sky-900">
              <Loader2 className="size-3.5 shrink-0 animate-spin" />
              <span className="min-w-0 flex-1 truncate tabular-nums leading-snug">
                {ingestingNow && editing
                  ? catalogIngestEditorDetail(editing, nowMs) ||
                    (ingestPercent != null
                      ? `${ingestPercent}%`
                      : "Ingesting")
                  : busyLabel || "Saving…"}
              </span>
              {(ingestingNow || stoppingNow) && onCancelIngest ? (
                <button
                  type="button"
                  className="shrink-0 rounded border border-sky-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-sky-900 hover:bg-sky-100 disabled:opacity-40"
                  disabled={stoppingNow}
                  onClick={onCancelIngest}
                >
                  {stoppingNow ? "Stopping" : "Cancel"}
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
        <header className="flex items-start justify-between gap-3 border-b border-zinc-100 px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <h2
              id={titleId}
              className="truncate text-base font-semibold text-zinc-950"
            >
              {editing?.displayTitle?.trim() ||
                (variant === "pending" ? "Request" : "Add Source")}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            title="Save title and metadata, then close"
            className="rounded-md border border-zinc-200 p-1.5 text-zinc-600 hover:bg-zinc-50"
            aria-label="Close"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </header>

        {statusError ? (
          <div className="border-b border-red-100 bg-red-50 px-4 py-2.5 sm:px-5">
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-semibold tracking-wide text-red-800 uppercase">
                  {showPersistedError
                    ? `Ingest Error${
                        editing?.lastIngestError?.code
                          ? ` · ${editing.lastIngestError.code}`
                          : ""
                      }`
                    : "Error"}
                </p>
                <p className="mt-0.5 text-xs leading-snug text-red-800">
                  {statusError}
                </p>
              </div>
              {showPersistedError && onDismissError ? (
                <button
                  type="button"
                  className="shrink-0 rounded border border-red-200 bg-white px-2 py-1 text-[10px] font-medium text-red-800 hover:bg-red-100"
                  onClick={onDismissError}
                >
                  Dismiss
                </button>
              ) : onClearPageError ? (
                <button
                  type="button"
                  className="shrink-0 text-red-600/80 hover:text-red-950"
                  aria-label="Dismiss error"
                  onClick={onClearPageError}
                >
                  ×
                </button>
              ) : null}
            </div>
          </div>
        ) : null}

        <div className="no-scrollbar flex shrink-0 gap-0 overflow-x-auto border-b border-zinc-200 px-2 sm:px-4">
          {tabs.map((t) => {
            const Icon = t.Icon;
            const locked =
              jobLocked ||
              (t.id !== "details" && (!spatial || !ingested));
            const spatialOnly = t.id !== "details" && !spatial;
            return (
              <button
                key={t.id}
                type="button"
                disabled={locked}
                title={
                  jobLocked
                    ? "Locked while ingest is running"
                    : spatialOnly
                      ? "Spatial-only — switch Source Type to Spatial"
                      : locked
                        ? "Ingest this spatial source first"
                        : undefined
                }
                onClick={() => selectTab(t.id)}
                className={`inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3.5 py-2.5 text-xs font-medium transition-colors ${
                  locked
                    ? "pointer-events-none border-transparent text-zinc-400 opacity-40"
                    : activeTab === t.id
                      ? "border-[var(--accent)] text-[var(--accent)]"
                      : "border-transparent text-zinc-500 hover:text-zinc-800"
                }`}
              >
                <Icon className="size-3.5" strokeWidth={1.75} aria-hidden />
                {t.label}
              </button>
            );
          })}
        </div>

        <div
          className={`no-scrollbar min-h-0 flex-1 overflow-y-auto px-4 py-2 sm:px-5 ${
            jobLocked ? "pointer-events-none select-none opacity-50" : ""
          }`}
          aria-disabled={jobLocked}
        >
          {activeTab === "details" ? (
            ingested ? (
              <DetailsTab
                form={form}
                variant={variant}
                sizeLabel={
                  editing ? catalogSourceSizeLabel(editing) : null
                }
                onPatch={onPatch}
              />
            ) : (
              <IntakeTab
                form={form}
                variant={variant}
                editing={editing}
                uploadFileName={uploadFileName}
                uploadBytes={uploadBytes}
                uploadMaxBytes={
                  variant === "admin"
                    ? SPATIAL_ADMIN_UPLOAD_MAX_BYTES
                    : SPATIAL_UPLOAD_MAX_BYTES
                }
                showUpload={!editing}
                onPatch={onPatch}
                onUpload={onUpload}
                onUploadError={onUploadError}
                onPreparingChange={setIntakeBusy}
                onSplitLayers={onSplitLayers}
                foldersUrl={foldersUrl}
                folderChoices={folderChoices}
                chosenFolderId={chosenFolderId}
                onChooseFolder={chooseFolder}
                newFolderOpen={newFolderOpen}
                newFolderName={newFolderName}
                creatingFolder={creatingFolder}
                folderError={folderError}
                newFolderInputRef={newFolderInputRef}
                onNewFolderOpen={() => setNewFolderOpen(true)}
                onNewFolderName={setNewFolderName}
                onNewFolderCancel={() => {
                  setNewFolderOpen(false);
                  setNewFolderName("");
                }}
                onCreateFolder={(name) => void createFolderNamed(name)}
              />
            )
          ) : null}

          {activeTab === "fields" ? (
            <FieldsTab
              editing={editing}
              form={form}
              busy={jobLocked}
              busyLabel={busyLabel}
              showRunAi={Boolean(onRunFieldsAi)}
              onPatch={onPatch}
              onSetForm={onSetForm}
              onRunFieldsAi={onRunFieldsAi}
            />
          ) : null}

          {activeTab === "advanced" ? (
            <DetailsTab
              form={form}
              variant={variant}
              sizeLabel={editing ? catalogSourceSizeLabel(editing) : null}
              onPatch={onPatch}
            />
          ) : null}

          {activeTab === "inspect" ? (
            <InspectTab
              editing={editing}
              ingested={ingested}
              inspect={inspect}
              error={inspectError}
              busy={inspectBusy}
              onReload={() => void loadInspect()}
              onIngestApi={onIngestApi}
            />
          ) : null}
        </div>

        <footer className="flex shrink-0 flex-col gap-2 border-t border-zinc-100 px-4 py-3 sm:px-5">
          {variant === "pending" ? (
            <div className="rounded-md border border-zinc-200 bg-zinc-50/80 px-3 py-2">
              <label className="block text-[10px] font-medium text-zinc-500">
                Admin Notes
                <input
                  className={`${CATALOG_INPUT_CLS} mt-1`}
                  placeholder="Optional notes for approve / reject…"
                  value={requestMessage}
                  onChange={(e) => onRequestMessageChange?.(e.target.value)}
                />
              </label>
            </div>
          ) : null}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              className="min-h-[1.25rem] max-w-[45%] truncate text-xs text-red-600"
              title={statusError || undefined}
            >
              {!showPersistedError && error ? error : null}
            </div>
            <div className="flex flex-wrap gap-2">
              {variant === "pending" ? (
                <>
                  <button
                    type="button"
                    className={CATALOG_BTN_GHOST}
                    disabled={jobLocked}
                    onClick={onReject}
                  >
                    Reject
                  </button>
                  <button
                    type="button"
                    className={CATALOG_BTN_ACCENT}
                    disabled={jobLocked}
                    onClick={onApprove || onSave}
                  >
                    {jobLocked ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : null}
                    Approve
                  </button>
                </>
              ) : (
                <>
                  {variant === "admin" ? (
                    <button
                      type="button"
                      className={`${CATALOG_BTN_ACCENT} disabled:cursor-not-allowed disabled:!bg-zinc-300 disabled:!text-zinc-600 disabled:shadow-none`}
                      disabled={busy || intakeBusy}
                      title={
                        intakeBusy
                          ? "Wait until the file has finished processing."
                          : showUploadButton
                          ? "Upload starts ingest when a file or link is ready. The title must be unique."
                          : "Save title and metadata, then close."
                      }
                      onClick={() => {
                        if (intakeBusy) return;
                        if (showUploadButton) onSave();
                        else onClose();
                      }}
                    >
                      {busy || intakeBusy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : null}
                      {intakeBusy ? "Preparing…" : showUploadButton ? "Upload" : "Save"}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className={`${CATALOG_BTN_ACCENT} disabled:cursor-not-allowed disabled:!bg-zinc-300 disabled:!text-zinc-600 disabled:shadow-none`}
                      disabled={jobLocked || intakeBusy}
                      title={
                        intakeBusy
                          ? "Wait until the file has finished processing."
                          : undefined
                      }
                      onClick={handlePrimarySave}
                    >
                      {jobLocked || intakeBusy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : null}
                      {primaryLabel}
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        </footer>
      </div>
    </div>,
    document.body,
  );
}

function Field({
  label,
  children,
  className = "",
  layout = "stack",
}: {
  label: ReactNode;
  children: ReactNode;
  className?: string;
  layout?: "stack" | "inline";
}) {
  if (layout === "inline") {
    return (
      <label
        className={`flex min-w-0 items-center gap-2 text-[11px] text-zinc-600 ${className}`}
      >
        <span className="w-[6.25rem] shrink-0 leading-tight">{label}</span>
        <div className="min-w-0 flex-1">{children}</div>
      </label>
    );
  }
  return (
    <label className={`block text-[11px] text-zinc-600 ${className}`}>
      {label}
      <div className="mt-1">{children}</div>
    </label>
  );
}

function GroupsPicker({
  groups,
  variant,
  onChange,
}: {
  groups: string[];
  variant: CatalogSourceEditorVariant;
  onChange: (next: string[]) => void;
}) {
  const [draft, setDraft] = useState("");
  const selected = new Set(groups.map((g) => g.toLowerCase()));
  const custom = groups.filter(
    (g) =>
      !CATALOG_GROUP_SUGGESTIONS.some((s) => s.toLowerCase() === g.toLowerCase()),
  );

  function toggle(name: string) {
    const key = name.toLowerCase();
    if (selected.has(key)) {
      onChange(groups.filter((g) => g.toLowerCase() !== key));
    } else {
      onChange([...groups, name]);
    }
  }

  function addCustom() {
    const next = draft.trim();
    if (!next) return;
    if (!selected.has(next.toLowerCase())) onChange([...groups, next]);
    setDraft("");
  }

  return (
    <div className="sm:col-span-2">
      <p className="text-[11px] text-zinc-600">Groups</p>
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        {CATALOG_GROUP_SUGGESTIONS.map((g) => {
          const on = selected.has(g.toLowerCase());
          return (
            <button
              key={g}
              type="button"
              onClick={() => toggle(g)}
              className={`rounded-md border px-2 py-1 text-[11px] font-medium capitalize transition-colors ${
                on
                  ? "border-zinc-900 bg-zinc-900 text-white"
                  : "border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300 hover:text-zinc-900"
              }`}
            >
              {g}
            </button>
          );
        })}
        {custom.map((g) => (
          <button
            key={g}
            type="button"
            onClick={() => toggle(g)}
            className="rounded-md border border-zinc-900 bg-zinc-900 px-2 py-1 text-[11px] font-medium text-white"
          >
            {g}
          </button>
        ))}
      </div>
      <div className="mt-2 flex gap-1.5">
        <input
          className={CATALOG_INPUT_CLS}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addCustom();
            }
          }}
          placeholder="Add group…"
        />
        <button
          type="button"
          className={CATALOG_BTN_GHOST}
          onClick={addCustom}
          disabled={!draft.trim()}
        >
          Add Group
        </button>
      </div>
      {variant === "private" ? (
        <p className="mt-1.5 text-[10px] leading-snug text-zinc-500">
          Private Labels On This Dataset. They Do Not Publish It.
        </p>
      ) : null}
    </div>
  );
}

function AdvancedSelect({
  label,
  value,
  options,
  onChange,
  allowCustom = true,
}: {
  label: string;
  value: string;
  options: readonly string[];
  onChange: (v: string) => void;
  allowCustom?: boolean;
}) {
  const opts = allowCustom ? optionsWithCurrent(options, value) : [...options];
  const selectValue =
    allowCustom || options.includes(value) ? value : "";
  return (
    <Field label={label}>
      <select
        className={CATALOG_INPUT_CLS}
        value={selectValue}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">—</option>
        {opts.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </Field>
  );
}

function uploadHelp(maxBytes: number): string {
  return `Drop GeoJSON, GeoPackage, Shapefile ZIP, a File Geodatabase (.gdb.zip or the .gdb folder), GeoTIFF, or a CSV of points. Raster files (GeoTIFF, CAL FIRE WUI FRAS GDBs) ingest as tiled coverage. A ZIP that also contains a .gdb folder (CAL FIRE / ESRI bundles) uses the geodatabase. Or paste an ArcGIS FeatureServer, MapServer, ImageServer, or vector-tile link, an ArcGIS item page, or a WMS, WMTS, or XYZ template. Only numbered feature layers are downloaded. An ImageServer photograph is saved as Image and drawn on the map. A class grid stays Raster. Files up to ${spatialUploadLimitLabel(maxBytes)}. Layers over 1,000,000 features are refused. Points, lines, and polygons are stored in WGS 84. The map draws them in Web Mercator. Heavy lines and polygons are simplified only when drawn or clipped. Points stay as stored.`;
}

function intakeCoverageLabel(
  form: CatalogFormState,
  link: SpatialLinkDetection | null,
): string | null {
  if (form.fileKind === "csv") return "CSV Points";
  if (form.coverageKind === "image" || link?.coverage === "image") return "Image";
  if (form.coverageKind === "raster" || form.fileKind === "geotiff") {
    return "Raster";
  }
  if (form.coverageKind === "vector") return "Vector";
  if (link?.ok) return link.label;
  if (form.accessMode === "api" && form.apiServiceUrl.trim()) return "Link";
  return null;
}

function IntakeTab({
  form,
  variant,
  editing,
  uploadFileName,
  uploadBytes,
  uploadMaxBytes,
  showUpload,
  onPatch,
  onUpload,
  onUploadError,
  onPreparingChange,
  onSplitLayers,
  foldersUrl,
  folderChoices = [],
  chosenFolderId = null,
  onChooseFolder,
  newFolderOpen = false,
  newFolderName = "",
  creatingFolder = false,
  folderError = null,
  newFolderInputRef,
  onNewFolderOpen,
  onNewFolderName,
  onNewFolderCancel,
  onCreateFolder,
}: {
  form: CatalogFormState;
  variant: CatalogSourceEditorVariant;
  editing: CatalogSource | null;
  uploadFileName: string | null;
  uploadBytes: number | null;
  uploadMaxBytes: number;
  showUpload: boolean;
  onPatch: <K extends keyof CatalogFormState>(
    key: K,
    value: CatalogFormState[K],
  ) => void;
  onUpload: (file: File | null) => void;
  onUploadError?: (message: string) => void;
  onPreparingChange?: (busy: boolean) => void;
  onSplitLayers?: (
    file: File,
    layers: { name: string }[],
    folderId?: string | null,
  ) => void;
  foldersUrl?: string;
  folderChoices?: { id: string; label: string }[];
  chosenFolderId?: string | null;
  onChooseFolder?: (folderId: string | null) => void;
  newFolderOpen?: boolean;
  newFolderName?: string;
  creatingFolder?: boolean;
  folderError?: string | null;
  newFolderInputRef?: RefObject<HTMLInputElement | null>;
  onNewFolderOpen?: () => void;
  onNewFolderName?: (name: string) => void;
  onNewFolderCancel?: () => void;
  onCreateFolder?: (name: string) => void;
}) {
  const [preparing, setPreparing] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [linkTouched, setLinkTouched] = useState(false);
  const [linkDetection, setLinkDetection] = useState<SpatialLinkDetection | null>(
    null,
  );
  const probeTimer = useRef(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const sizeLabel = editing
    ? catalogSourceSizeLabel(editing)
    : uploadBytes != null && uploadBytes > 0
      ? formatDataSize(uploadBytes)
      : null;
  const typeLabel = intakeCoverageLabel(form, linkDetection);
  useEffect(() => {
    return () => window.clearTimeout(probeTimer.current);
  }, []);
  const linkError =
    linkTouched && form.apiServiceUrl.trim()
      ? layerServiceUrlError(form.apiServiceUrl)
      : null;

  function setTitle(next: string) {
    const previous = form.displayTitle;
    onPatch("displayTitle", next);
    if (
      variant !== "admin" ||
      !form.originalTitle.trim() ||
      form.originalTitle === previous
    ) {
      onPatch("originalTitle", next);
    }
  }

  async function handleSpatialFiles(list: FileList | null) {
    if (!list || list.length === 0) {
      onUpload(null);
      onPatch("fileKind", "");
      onPatch("coverageKind", "");
      onPatch("csvColumns", []);
      onPatch("csvLatField", "");
      onPatch("csvLonField", "");
      return;
    }
    setPreparing(true);
    onPreparingChange?.(true);
    try {
      const prepared = await prepareSpatialUpload(list, uploadMaxBytes);
      if (!prepared) {
        onUpload(null);
        return;
      }
      const kind = (
        prepared.kind === "filegdb" ? "filegdb" : prepared.kind
      ) as CatalogFileKind;
      onPatch("accessMode", "file");
      onPatch("apiServiceUrl", "");
      onPatch("fileKind", kind);
      onPatch(
        "coverageKind",
        isRasterPreparedUpload(prepared) ? "raster" : "vector",
      );
      onPatch("portalFiletype", portalLabelForKind(prepared.kind));
      onPatch("collectionMethod", collectionMethodForAccessMode("file"));
      if (prepared.csv) {
        onPatch("csvColumns", prepared.csv.columns);
        onPatch("csvLatField", prepared.csv.suggestedLat || "");
        onPatch("csvLonField", prepared.csv.suggestedLon || "");
      } else {
        onPatch("csvColumns", []);
        onPatch("csvLatField", "");
        onPatch("csvLonField", "");
      }
      if (
        onSplitLayers &&
        (prepared.kind === "filegdb" || prepared.kind === "geopackage")
      ) {
        const { peekSpatialContainerLayers } = await import(
          "@/lib/spatial-container-layers"
        );
        const layers = await peekSpatialContainerLayers(prepared.file);
        if (layers.length > 1) {
          onSplitLayers(prepared.file, layers, chosenFolderId ?? null);
          onUpload(null);
          return;
        }
      }
      onUpload(prepared.file);
    } catch (err) {
      onUpload(null);
      onUploadError?.(
        err instanceof Error ? err.message : "Could Not Read That File",
      );
    } finally {
      setPreparing(false);
      onPreparingChange?.(false);
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-lg flex-col gap-4 py-1">
      {showUpload ? (
      <div className="flex items-start gap-2">
        <button
          type="button"
          disabled={preparing}
          onClick={() => fileInputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            void handleSpatialFiles(e.dataTransfer.files);
          }}
          className={`flex min-w-0 flex-1 flex-col items-center rounded-xl border border-dashed px-4 py-6 text-center ${
            dragOver
              ? "border-zinc-900 bg-zinc-50"
              : "border-zinc-300 bg-zinc-50/60"
          } ${preparing ? "opacity-60" : ""}`}
        >
          <Upload className="mb-2 h-5 w-5 text-zinc-500" />
          <p className="text-sm font-medium text-zinc-900">
            {preparing ? "Preparing File…" : "Drop A File"}
          </p>
          {uploadFileName ? (
            <p className="mt-2 truncate text-[11px] font-medium text-emerald-800">
              {uploadFileName}
            </p>
          ) : null}
          {typeLabel ? (
            <span className="mt-2 inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-950">
              {typeLabel}
            </span>
          ) : null}
        </button>
        <span className="mt-2 shrink-0">
          <LabelWithInfo label="" help={uploadHelp(uploadMaxBytes)} />
        </span>
        <input
          ref={fileInputRef}
          type="file"
          accept={spatialUploadAccept()}
          className="hidden"
          onChange={(e) => {
            void handleSpatialFiles(e.target.files);
            e.target.value = "";
          }}
        />
      </div>
      ) : null}

      {showUpload ? (
      <Field label="Paste Geospatial Layer Link">
        <input
          className={CATALOG_INPUT_CLS}
          value={form.apiServiceUrl}
          onChange={(e) => {
            const next = e.target.value;
            onPatch("apiServiceUrl", next);
            const local = detectSpatialLink(next);
            setLinkDetection(local.ok ? local : null);
            window.clearTimeout(probeTimer.current);
            if (!local.needsProbe) return;
            probeTimer.current = window.setTimeout(() => {
              void fetch("/api/catalog/links/inspect", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ url: next.trim() }),
              })
                .then((res) => res.json())
                .then((data: unknown) => {
                  const probed = detectionFromInspect(data);
                  if (probed) setLinkDetection(probed);
                })
                .catch(() => undefined);
            }, 450);
            if (next.trim()) {
              onPatch("accessMode", "api");
              onPatch("fileKind", "");
              onPatch("coverageKind", "");
              onPatch(
                "collectionMethod",
                collectionMethodForAccessMode("api"),
              );
              onPatch(
                "portalFiletype",
                portalFiletypeForAccessMode("api", ""),
              );
              onUpload(null);
            }
          }}
          aria-label="Paste Geospatial Layer Link"
          onBlur={() => setLinkTouched(true)}
        />
        {linkError ? (
          <p className="mt-1 text-[11px] text-red-700">{linkError}</p>
        ) : linkDetection?.message ? (
          <p
            className={`mt-1 text-[11px] leading-snug ${
              linkDetection.ingestable ? "text-emerald-800" : "text-zinc-600"
            }`}
          >
            {linkDetection.message}
          </p>
        ) : null}
      </Field>
      ) : null}

      {showUpload && form.fileKind === "csv" ? (
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="block text-[11px] text-zinc-600">
            Latitude Column
            <select
              className={`${CATALOG_INPUT_CLS} mt-1`}
              value={form.csvLatField}
              onChange={(e) => onPatch("csvLatField", e.target.value)}
            >
              <option value="">Select…</option>
              {form.csvColumns.map((col) => (
                <option key={`lat-${col}`} value={col}>
                  {col}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-[11px] text-zinc-600">
            Longitude Column
            <select
              className={`${CATALOG_INPUT_CLS} mt-1`}
              value={form.csvLonField}
              onChange={(e) => onPatch("csvLonField", e.target.value)}
            >
              <option value="">Select…</option>
              {form.csvColumns.map((col) => (
                <option key={`lon-${col}`} value={col}>
                  {col}
                </option>
              ))}
            </select>
          </label>
          {csvXyDegreeWarning(form.csvLatField, form.csvLonField) ? (
            <p className="sm:col-span-2 text-[11px] leading-snug text-amber-800">
              {csvXyDegreeWarning(form.csvLatField, form.csvLonField)}
            </p>
          ) : null}
        </div>
      ) : null}

      <Field label={variant === "admin" ? "Display Title *" : "Title *"}>
        <input
          required
          className={CATALOG_INPUT_CLS}
          value={form.displayTitle}
          onChange={(e) => setTitle(e.target.value)}
        />
      </Field>

      {foldersUrl ? (
        <Field label="Folder">
          <div className="flex flex-wrap items-center gap-1.5">
            <select
              className="h-8 min-w-0 flex-1 rounded-md bg-zinc-50 px-2 text-[12px] text-zinc-900 outline-none focus:bg-white focus:ring-1 focus:ring-[var(--accent-ring)]"
              value={chosenFolderId || ""}
              aria-label="Folder"
              onChange={(e) => onChooseFolder?.(e.target.value || null)}
            >
              <option value="">No Folder</option>
              {folderChoices.map((folder) => (
                <option key={folder.id} value={folder.id}>
                  {folder.label}
                </option>
              ))}
            </select>
            {newFolderOpen ? (
              <form
                className="inline-flex items-center gap-0.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  onCreateFolder?.(newFolderName);
                }}
              >
                <input
                  ref={newFolderInputRef}
                  className={`${CATALOG_INPUT_CLS} w-40`}
                  value={newFolderName}
                  disabled={creatingFolder}
                  placeholder="Folder Name"
                  aria-label="New Folder Name"
                  onChange={(e) => onNewFolderName?.(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") onNewFolderCancel?.();
                  }}
                />
                <button
                  type="submit"
                  className="inline-flex size-8 items-center justify-center rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800 disabled:opacity-40"
                  title="Save Folder"
                  aria-label="Save Folder"
                  disabled={creatingFolder || !newFolderName.trim()}
                >
                  {creatingFolder ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Check className="size-3.5" strokeWidth={2.5} />
                  )}
                </button>
              </form>
            ) : (
              <button
                type="button"
                className="inline-flex size-8 items-center justify-center rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800"
                title="New folder"
                aria-label="New folder"
                onClick={() => onNewFolderOpen?.()}
              >
                <FolderPlus className="size-3.5" />
              </button>
            )}
          </div>
          {folderError ? (
            <p className="mt-1 text-[11px] text-rose-700">{folderError}</p>
          ) : null}
        </Field>
      ) : null}

      {typeLabel || editing || sizeLabel ? (
        <div className="grid gap-2 sm:grid-cols-2">
          {typeLabel ? (
            <Field label="Type">
              <input
                readOnly
                className={CATALOG_INPUT_CLS}
                value={typeLabel}
              />
            </Field>
          ) : null}
          {editing || sizeLabel ? (
            <Field label="Size">
              <input
                readOnly
                className={CATALOG_INPUT_CLS}
                value={sizeLabel && sizeLabel !== "—" ? sizeLabel : "—"}
              />
            </Field>
          ) : null}
        </div>
      ) : null}

      <AiMetadataField form={form} onPatch={onPatch} />
    </div>
  );
}

function DetailsTab({
  form,
  variant,
  sizeLabel = null,
  onPatch,
}: {
  form: CatalogFormState;
  variant: CatalogSourceEditorVariant;
  sizeLabel?: string | null;
  onPatch: <K extends keyof CatalogFormState>(
    key: K,
    value: CatalogFormState[K],
  ) => void;
}) {
  const showDimension = variant === "admin";
  const showAdminControls = variant === "admin" || variant === "pending";
  const spatial = isSpatialSourceType(form.sourceType);

  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <Field label={variant === "admin" ? "Display Title *" : "Title *"}>
        <input
          required
          className={CATALOG_INPUT_CLS}
          value={form.displayTitle}
          onChange={(e) => onPatch("displayTitle", e.target.value)}
        />
      </Field>
      {sizeLabel ? (
        <Field label="Size">
          <input readOnly className={CATALOG_INPUT_CLS} value={sizeLabel} />
        </Field>
      ) : null}
      {variant === "admin" ? (
        <Field label="Original Title">
          <input
            className={CATALOG_INPUT_CLS}
            value={form.originalTitle}
            onChange={(e) => onPatch("originalTitle", e.target.value)}
          />
        </Field>
      ) : null}
      <Field label="Description" className="sm:col-span-2">
        <textarea
          className={CATALOG_AREA_CLS}
          rows={2}
          value={form.description}
          onChange={(e) => onPatch("description", e.target.value)}
        />
      </Field>
          {variant !== "admin" ? (
            <Field label="Source Type">
              <select
                className={CATALOG_INPUT_CLS}
                value={form.sourceType}
                onChange={(e) => {
                  const next = e.target.value;
                  onPatch("sourceType", next);
                  if (!isSpatialSourceType(next)) {
                    onPatch("studyBoundary", false);
                    onPatch("apiServiceUrl", "");
                    onPatch("accessMode", "file");
                    onPatch("fileKind", "");
                    onPatch("coverageKind", "");
                    onPatch(
                      "collectionMethod",
                      collectionMethodForAccessMode("file"),
                    );
                  }
                }}
              >
                {CATALOG_SOURCE_TYPES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </Field>
          ) : null}
          {showDimension ? (
            <Field label="Dimension">
              <select
                className={CATALOG_INPUT_CLS}
                value={form.dimension}
                onChange={(e) => onPatch("dimension", e.target.value)}
              >
                <option value="">—</option>
                <option value="energy">Energy</option>
                <option value="land">Land</option>
                <option value="environment">Environment</option>
                <option value="development">Development</option>
                <option value="economics">Economics</option>
              </select>
            </Field>
          ) : (
            <div />
          )}

          {spatial ? (
            <label className="sm:col-span-2 flex items-center gap-1.5 text-[11px] text-zinc-700">
              <input
                type="checkbox"
                checked={form.studyBoundary}
                onChange={(e) => onPatch("studyBoundary", e.target.checked)}
              />
              Study Boundary (onboarding boundary picker)
            </label>
          ) : null}

          <GroupsPicker
            groups={form.groups}
            variant={variant}
            onChange={(next) => onPatch("groups", next)}
          />


          {!spatial ? (
            <div className="sm:col-span-2 space-y-2 rounded-md border border-zinc-200 bg-zinc-50/60 p-2.5">
              <p className="text-[10px] font-medium tracking-wide text-zinc-400 uppercase">
                Artifact Metadata
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                <Field label="Content Kind">
                  <select
                    className={CATALOG_INPUT_CLS}
                    value={form.artifactContentKind}
                    onChange={(e) =>
                      onPatch("artifactContentKind", e.target.value)
                    }
                  >
                    <option value="">—</option>
                    {ARTIFACT_CONTENT_KINDS.map((k) => (
                      <option key={k.id} value={k.id}>
                        {k.label}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Jurisdiction">
                  <input
                    className={CATALOG_INPUT_CLS}
                    value={form.artifactJurisdiction}
                    onChange={(e) =>
                      onPatch("artifactJurisdiction", e.target.value)
                    }
                    placeholder="California · Federal · …"
                  />
                </Field>
                <Field label="Citation">
                  <input
                    className={CATALOG_INPUT_CLS}
                    value={form.artifactCitation}
                    onChange={(e) => onPatch("artifactCitation", e.target.value)}
                    placeholder="AB 123 · 14 CCR §…"
                  />
                </Field>
                <Field label="Effective Date">
                  <input
                    className={CATALOG_INPUT_CLS}
                    value={form.artifactEffectiveDate}
                    onChange={(e) =>
                      onPatch("artifactEffectiveDate", e.target.value)
                    }
                    placeholder="YYYY-MM-DD"
                  />
                </Field>
                <Field label="Published Date">
                  <input
                    className={CATALOG_INPUT_CLS}
                    value={form.artifactPublishedDate}
                    onChange={(e) =>
                      onPatch("artifactPublishedDate", e.target.value)
                    }
                    placeholder="YYYY-MM-DD"
                  />
                </Field>
                <Field label="Topics (Comma-Separated)" className="sm:col-span-2">
                  <input
                    className={CATALOG_INPUT_CLS}
                    value={form.artifactTopics}
                    onChange={(e) => onPatch("artifactTopics", e.target.value)}
                    placeholder="permitting, CEQA, transmission…"
                  />
                </Field>
                <Field label="Language">
                  <input
                    className={CATALOG_INPUT_CLS}
                    value={form.artifactLanguage}
                    onChange={(e) => onPatch("artifactLanguage", e.target.value)}
                    placeholder="en"
                  />
                </Field>
                <Field label="Summary" className="sm:col-span-2">
                  <textarea
                    className={CATALOG_AREA_CLS}
                    rows={2}
                    value={form.artifactSummary}
                    onChange={(e) => onPatch("artifactSummary", e.target.value)}
                    placeholder="Short abstract"
                  />
                </Field>
              </div>
            </div>
          ) : null}
          <AdvancedSelect
            label="Extent"
            value={form.extent}
            options={ADVANCED_EXTENTS}
            onChange={(v) => onPatch("extent", v)}
          />
          <AdvancedSelect
            label="Collection Method"
            value={form.collectionMethod}
            options={ADVANCED_COLLECTION_METHODS}
            onChange={(v) => onPatch("collectionMethod", v)}
            allowCustom={false}
          />
          <Field label="Data Product">
            <input
              className={CATALOG_INPUT_CLS}
              value={form.dataProduct}
              onChange={(e) => onPatch("dataProduct", e.target.value)}
            />
          </Field>
          <Field label="Data Last Updated">
            <input
              className={CATALOG_INPUT_CLS}
              value={form.dataLastUpdated}
              onChange={(e) => onPatch("dataLastUpdated", e.target.value)}
            />
          </Field>
          <Field label="Date Downloaded">
            <input
              className={CATALOG_INPUT_CLS}
              value={form.dateDownloaded}
              onChange={(e) => onPatch("dateDownloaded", e.target.value)}
            />
          </Field>
          <Field label="Publisher">
            <input
              className={CATALOG_INPUT_CLS}
              value={form.publisher}
              onChange={(e) => onPatch("publisher", e.target.value)}
            />
          </Field>
          <Field label="Dataset Version">
            <input
              className={CATALOG_INPUT_CLS}
              value={form.datasetVersion}
              onChange={(e) => onPatch("datasetVersion", e.target.value)}
              placeholder="LF 2025"
            />
          </Field>
          <Field label="License">
            <input
              className={CATALOG_INPUT_CLS}
              value={form.license}
              onChange={(e) => onPatch("license", e.target.value)}
            />
          </Field>
    </div>
  );
}

function FieldsTab({
  editing,
  form,
  busy,
  busyLabel = null,
  showRunAi = false,
  onPatch,
  onSetForm,
  onRunFieldsAi,
}: {
  editing: CatalogSource | null;
  form: CatalogFormState;
  busy?: boolean;
  busyLabel?: string | null;
  showRunAi?: boolean;
  onPatch: <K extends keyof CatalogFormState>(
    key: K,
    value: CatalogFormState[K],
  ) => void;
  onSetForm: (
    updater: (prev: CatalogFormState) => CatalogFormState,
  ) => void;
  onRunFieldsAi?: () => void;
}) {
  const raster =
    form.coverageKind === "raster" ||
    form.fileKind === "geotiff" ||
    (editing ? catalogCoverageKind(editing) === "raster" : false);
  if (raster) {
    return editing?.id ? (
      <RasterLegendEditor sourceId={editing.id} allowKindEdit />
    ) : (
      <p className="text-xs text-zinc-500">
        Ingest the raster to read its class table. Names are taken from the file.
      </p>
    );
  }

  function updateField(idx: number, patch: Partial<CatalogField>) {
    onSetForm((prev) => {
      const next = [...prev.fields];
      const cur = next[idx];
      if (!cur) return prev;
      next[idx] = { ...cur, ...patch };
      return { ...prev, fields: next };
    });
  }

  return (
    <div className="space-y-3">
      <p className="text-[11px] text-zinc-500">
        Review aliases after ingest. Paste a field dictionary, then Run AI Fields
        anytime — same service as first-time fill.
      </p>
      <div className="space-y-2 rounded-lg border border-zinc-200 bg-zinc-50/80 p-3">
        <Field
          label={
            <LabelWithInfo
              label="AI Fields"
              help="Paste column / field descriptions from the data dictionary. Run AI Fields uses this box (or title/description if empty) and applies aliases after you confirm."
            />
          }
        >
          <textarea
            className={CATALOG_AREA_CLS}
            rows={4}
            value={form.fieldDictionary}
            disabled={busy}
            onChange={(e) => onPatch("fieldDictionary", e.target.value)}
            placeholder="Paste column / field descriptions from the data dictionary…"
          />
        </Field>
        {showRunAi ? (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className={CATALOG_BTN_ACCENT}
              disabled={busy || !onRunFieldsAi}
              onClick={() => {
                if (!onRunFieldsAi) return;
                const ok = window.confirm(
                  "Apply aliases and descriptions from the AI Fields box? Existing aliases may be replaced. Features are not re-ingested.",
                );
                if (ok) onRunFieldsAi();
              }}
              title="Re-run Stage 2 AI for aliases and descriptions only"
            >
              {busy && busyLabel?.toLowerCase().includes("field")
                ? busyLabel
                : "Run AI Fields"}
            </button>
            <span className="text-[10px] text-zinc-500">
              Uses the text in the box · aliases & descriptions only
            </span>
          </div>
        ) : null}
      </div>
      <div className="rounded border border-zinc-100 bg-zinc-50/60 p-2.5">
        <label className="block text-[10px] font-medium text-zinc-500">
          Main Field
          <span className="ml-1 font-normal text-zinc-400">
            (Map Selection Title)
          </span>
        </label>
        <select
          className={`${CATALOG_INPUT_CLS} mt-1`}
          value={form.displayField}
          onChange={(e) => onPatch("displayField", e.target.value)}
        >
          <option value="">Auto</option>
          {form.fields
            .filter((f) => f.name.trim())
            .map((f) => (
              <option key={f.name} value={f.name}>
                {f.alias?.trim() ? `${f.alias} (${f.name})` : f.name}
              </option>
            ))}
        </select>
      </div>

      {form.fields.length === 0 ? (
        <p className="text-xs text-zinc-400">
          No Fields Yet — They Appear After Ingest When Inspect Loads Columns.
        </p>
      ) : (
        <div className="space-y-1.5">
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_72px_minmax(0,1.2fr)] gap-1.5 text-[10px] font-medium text-zinc-400">
            <span>Name</span>
            <span>Alias</span>
            <span>Type</span>
            <span>Description</span>
          </div>
          {form.fields.map((f, idx) => (
            <div
              key={`${f.name}-${idx}`}
              className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_72px_minmax(0,1.2fr)] gap-1.5"
            >
              <input
                className={`${CATALOG_INPUT_CLS} bg-zinc-50 text-zinc-600`}
                value={f.name}
                readOnly
                title={f.name}
              />
              <input
                className={CATALOG_INPUT_CLS}
                placeholder="alias"
                value={f.alias}
                onChange={(e) => updateField(idx, { alias: e.target.value })}
              />
              <input
                className={`${CATALOG_INPUT_CLS} bg-zinc-50 text-[10px] text-zinc-500`}
                value={f.type || "string"}
                readOnly
              />
              <input
                className={CATALOG_INPUT_CLS}
                placeholder="description"
                value={f.description || ""}
                onChange={(e) =>
                  updateField(idx, { description: e.target.value })
                }
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function InspectTab({
  editing,
  ingested,
  inspect,
  error,
  busy,
  onReload,
  onIngestApi,
}: {
  editing: CatalogSource | null;
  ingested: boolean;
  inspect: InspectPayload | null;
  error: string | null;
  busy: boolean;
  onReload: () => void;
  onIngestApi: () => void;
}) {
  if (!editing || !ingested) {
    return (
      <p className="text-xs text-zinc-500">
        Ingest The Source To Inspect Attribute Rows.
      </p>
    );
  }

  const empty = !inspect || inspect.rows.length === 0;
  const columns = (inspect?.columns || []).filter((c) => c !== "__geometryType");

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-zinc-500">
          {inspect && catalogCoverageKind(inspect.source) === "raster"
            ? "Raster Coverage Stats"
            : "Sample Rows From Ingested Features"}
        </p>
        <button type="button" className={CATALOG_BTN_GHOST} onClick={onReload}>
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
          Reload
        </button>
      </div>
      {error ? <p className="text-xs text-red-600">{error}</p> : null}

      {inspect ? (
        <div className="flex flex-wrap gap-3 rounded-md border border-zinc-100 bg-zinc-50 px-3 py-2 text-[11px] text-zinc-600">
          <span>
            {catalogCoverageKind(inspect.source) === "raster"
              ? "Coverage: Raster"
              : `Features: ${inspect.source.featureCount.toLocaleString()}`}
          </span>
          <span>Rows Shown: {inspect.rows.length}</span>
          {inspect.truncated ? <span>Truncated</span> : null}
          {inspect.source.bbox ? (
            <span>
              BBox: [
              {inspect.source.bbox.map((n) => n.toFixed(2)).join(", ")}]
            </span>
          ) : null}
        </div>
      ) : null}

      {empty ? (
        <div className="rounded-lg border border-dashed border-zinc-300 px-4 py-8 text-center">
          <p className="text-sm text-zinc-600">No Features Yet</p>
          {editing.accessKind === "api" ? (
            <button
              type="button"
              className={`${CATALOG_BTN_ACCENT} mt-3`}
              onClick={onIngestApi}
            >
              Pull From API
            </button>
          ) : null}
        </div>
      ) : (
        <div className="no-scrollbar overflow-auto rounded-md border border-zinc-200">
          <table className="w-full min-w-[480px] text-left text-[11px]">
            <thead className="sticky top-0 bg-zinc-50 text-zinc-500">
              <tr>
                {columns.map((c) => (
                  <th
                    key={c}
                    className="whitespace-nowrap px-2 py-1.5 font-medium"
                  >
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {inspect!.rows.slice(0, 100).map((row, i) => (
                <tr key={i} className="border-t border-zinc-100">
                  {columns.map((c) => (
                    <td
                      key={c}
                      className="max-w-[160px] truncate whitespace-nowrap px-2 py-1 text-zinc-700"
                      title={String(row[c] ?? "")}
                    >
                      {row[c] === null || row[c] === undefined
                        ? ""
                        : String(row[c])}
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
