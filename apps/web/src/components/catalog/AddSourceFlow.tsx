"use client";

import { useEffect, useRef, useState } from "react";

import { CatalogSourceEditor } from "@/components/catalog/manage/CatalogSourceEditor";
import {
  catalogIngestErrorMessage,
  catalogIngestIsStopping,
  catalogIngestPercent,
  catalogIngestProgressLabel,
  type CatalogSource,
} from "@/lib/catalog-types";
import {
  allocateCatalogLayerId,
  catalogFormFromSource,
  catalogFormToDocument,
  EMPTY_CATALOG_FORM,
  newCatalogForm,
  isSourceIngested,
  isSpatialSourceType,
  layerServiceUrlError,
  spatialLinkIngestBlock,
  type CatalogEditorTab,
  type CatalogFormState,
} from "@/lib/catalog-form";
import {
  bindCatalogIngestAbort,
  requestPrivateIngestCancel,
  unbindCatalogIngestAbort,
} from "@/lib/catalog-ingest-abort";
import { assignCatalogSourcesToFolder } from "@/lib/catalog-folders";
import {
  API_CONNECTION_DROPPED,
  isBrowserConnectionDrop,
} from "@/lib/api-connection-error";
import { invalidateOnboardingBoundaryCatalog } from "@/lib/onboarding-boundary-catalog";

function formatApiDetail(detail: unknown, fallback: string): string {
  let text = "";
  if (typeof detail === "string" && detail.trim()) text = detail.trim();
  else if (detail && typeof detail === "object") {
    const d = detail as { message?: unknown; detail?: unknown };
    if (typeof d.message === "string" && d.message.trim()) text = d.message.trim();
    else if (typeof d.detail === "string" && d.detail.trim()) text = d.detail.trim();
  }
  if (!text) return fallback;
  if (isBrowserConnectionDrop(text) || isBrowserConnectionDrop(fallback)) {
    return API_CONNECTION_DROPPED;
  }
  return text;
}

export type AddSourceFlowMode = "private";

type Props = {
  open: boolean;
  mode: AddSourceFlowMode;
  /** Existing source (edit / pending review). */
  initialSource?: CatalogSource | null;
  /** Prefill group tags (e.g. Groups tab Add Source). */
  initialGroups?: string[];
  onClose: () => void;
  onDone: (source: CatalogSource, folderId?: string | null) => void;
  /** Fired as soon as the private source exists and ingest is about to start. */
  onIngestStarted?: (source: CatalogSource, folderId?: string | null) => void;
  /** Hand a multi-layer file to the queue so each layer can be renamed. */
  onSplitLayers?: (
    file: File,
    layers: { name: string }[],
    folderId?: string | null,
  ) => void;
  /** File the new layer into this folder list (same as Multiple Sources). */
  foldersUrl?: string;
  defaultFolderId?: string | null;
  /** Group add shares the source first, then files it. */
  deferFolderFile?: boolean;
  /** Override Save & Ingest (workspace Add Layer uses Upload). */
  ingestButtonLabel?: string;
  /** Refresh parent lists without closing (ingest/cancel while dismissed). */
  onChanged?: () => void;
  /** Page-level ingest status for Private Catalog strip (parent renders banner). */
  onJobStatus?: (status: PrivateIngestJobStatus | null) => void;
};

export type PrivateIngestJobStatus = {
  active: boolean;
  stopping?: boolean;
  label: string | null;
  percent: number | null;
  sourceId: string | null;
  title: string | null;
  /** Surfaced when the dialog is closed and ingest failed. */
  error: string | null;
  cancel: () => void;
  stopAll?: () => void;
  /** Clear a page-level ingest error (also clears flow error state). */
  dismissError?: () => void;
};

export function samePrivateIngestJob(
  a: PrivateIngestJobStatus | null | undefined,
  b: PrivateIngestJobStatus | null | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.active === b.active &&
    Boolean(a.stopping) === Boolean(b.stopping) &&
    a.label === b.label &&
    a.percent === b.percent &&
    a.sourceId === b.sourceId &&
    a.title === b.title &&
    a.error === b.error
  );
}

/**
 * Shared Add Source flow. The pane is CatalogSourceEditor.
 * Used by Private Catalog, Group Catalog, workspace Add Layer, and onboarding.
 * Admin Public Catalog mounts CatalogSourceEditor directly with the same tabs.
 * Close dismisses the pane; the job keeps running. Cancel Job stops it.
 */
export function AddSourceFlow({
  open,
  mode,
  initialSource = null,
  initialGroups = [],
  onClose,
  onDone,
  onIngestStarted,
  onSplitLayers,
  ingestButtonLabel,
  onChanged,
  onJobStatus,
  foldersUrl,
  defaultFolderId = null,
  deferFolderFile = false,
}: Props) {
  const [editing, setEditing] = useState<CatalogSource | null>(null);
  const [tab, setTab] = useState<CatalogEditorTab>("details");
  const [form, setForm] = useState<CatalogFormState>(EMPTY_CATALOG_FORM);
  const [geoPackage, setGeoPackage] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [requestMessage, setRequestMessage] = useState("");
  const announcedRef = useRef<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ingestAbortRef = useRef<AbortController | null>(null);
  const ingestSourceIdRef = useRef<string | null>(null);
  /** True while this flow instance owns the page-level ingest strip. */
  const ownsJobStripRef = useRef(false);
  const queued = editing?.ingestStatus === "queued";
  const jobActive = (busy || editing?.ingestStatus === "ingesting") && !queued;
  const cancelJobRef = useRef<() => void>(() => {});
  const onJobStatusRef = useRef(onJobStatus);
  onJobStatusRef.current = onJobStatus;
  const folderIdRef = useRef<string | null>(defaultFolderId);

  useEffect(() => {
    if (!open) return;
    folderIdRef.current = defaultFolderId;
  }, [open, defaultFolderId]);

  function flash(msg: string, ms = 2400) {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => {
      setToast(null);
      toastTimer.current = null;
    }, ms);
  }

  useEffect(() => {
    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const midJob =
      busy ||
      editing?.ingestStatus === "ingesting" ||
      editing?.ingestStatus === "queued";
    if (midJob) return;
    const groups = initialGroups
      .map((g) => g.trim().toLowerCase())
      .filter(Boolean);
    queueMicrotask(() => {
      setError(null);
      setBusyLabel(null);
      setGeoPackage(null);
      setRequestMessage("");
      if (initialSource) {
        setEditing(initialSource);
        setForm(catalogFormFromSource(initialSource));
        setTab("details");
      } else {
        setEditing(null);
        setForm(
          newCatalogForm({
            status: "published",
            validated: false,
            studyBoundary: false,
            accessMode: "api",
            fileKind: "",
            groups,
          }),
        );
        setTab("details");
      }
    });
    // initialGroups compared by value; initialSource by id to avoid edit reopen loops.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- open edge + stable keys
  }, [
    open,
    initialSource?.id,
    mode,
    initialGroups.join("\u0001"),
  ]);

  // Poll private catalog while a job runs so the Working banner + progress bar update.
  useEffect(() => {
    if (mode !== "private") return;
    if (
      !busy &&
      editing?.ingestStatus !== "ingesting" &&
      editing?.ingestStatus !== "queued"
    ) {
      return;
    }
    const sourceId = editing?.id || ingestSourceIdRef.current;
    if (!sourceId) return;
    let cancelled = false;
    const tick = async () => {
      const res = await fetch("/api/catalog/private");
      if (!res.ok || cancelled) return;
      const data = (await res.json()) as CatalogSource[];
      if (!Array.isArray(data) || cancelled) return;
      const current = data.find((item) => item.id === sourceId);
      if (!current) return;
      setEditing(current);
      const label = catalogIngestProgressLabel(current);
      if (label) setBusyLabel(label);
      if (isSourceIngested(current)) {
        setForm((prev) => {
          const next = catalogFormFromSource(current);
          return {
            ...next,
            fields: prev.fields.length ? prev.fields : next.fields,
            csvColumns: prev.csvColumns,
            csvLatField: prev.csvLatField,
            csvLonField: prev.csvLonField,
            fileKind: prev.fileKind,
            coverageKind: prev.coverageKind,
            accessMode: prev.accessMode,
          };
        });
        const key = `${current.id}:done`;
        if (announcedRef.current !== key) {
          announcedRef.current = key;
          setBusy(false);
          setBusyLabel(null);
          ingestSourceIdRef.current = null;
          flash("Ingest Finished");
          invalidateOnboardingBoundaryCatalog();
          onChanged?.();
        }
      } else if (current.ingestStatus === "error") {
        const key = `${current.id}:error`;
        if (announcedRef.current !== key) {
          announcedRef.current = key;
          setBusy(false);
          setBusyLabel(null);
          ingestSourceIdRef.current = null;
          setError(
            catalogIngestErrorMessage(current) || "Ingest Failed",
          );
          onChanged?.();
        }
      }
    };
    void tick();
    const id = window.setInterval(() => void tick(), 1500);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [mode, busy, editing?.id, editing?.ingestStatus]);

  function patch<K extends keyof CatalogFormState>(
    key: K,
    value: CatalogFormState[K],
  ) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function ingestApiFor(source: CatalogSource, signal?: AbortSignal) {
    try {
      const res = await fetch(`/api/catalog/private/${source.id}/ingest/api`, {
        method: "POST",
        signal,
      });
      const data = await res.json().catch(() => ({}));
      if (signal?.aborted) return null;
      if (!res.ok) {
        setError(formatApiDetail(data.detail, "API Ingest Failed"));
        return null;
      }
      return data as CatalogSource;
    } catch {
      if (signal?.aborted) return null;
      setError(formatApiDetail("fetch failed", "API Ingest Failed"));
      return null;
    }
  }

  async function ingestGeopackageFor(
    source: CatalogSource,
    file: File,
    signal?: AbortSignal,
  ) {
    const payload = new FormData();
    payload.set("file", file);
    if (file.name.toLowerCase().endsWith(".csv")) {
      if (form.csvLatField.trim()) {
        payload.set("lat_field", form.csvLatField.trim());
      }
      if (form.csvLonField.trim()) {
        payload.set("lon_field", form.csvLonField.trim());
      }
    }
    try {
      const res = await fetch(
        `/api/catalog/private/${source.id}/ingest/geopackage`,
        { method: "POST", body: payload, signal },
      );
      const data = await res.json().catch(() => ({}));
      if (signal?.aborted) return null;
      if (!res.ok) {
        setError(formatApiDetail(data.detail, "Spatial File Ingest Failed"));
        return null;
      }
      setGeoPackage(null);
      return data as CatalogSource;
    } catch {
      if (signal?.aborted) return null;
      setError(formatApiDetail("fetch failed", "Spatial File Ingest Failed"));
      return null;
    }
  }

  async function syncEditingFromServer(
    sourceId: string,
  ): Promise<CatalogSource | null> {
    const res = await fetch("/api/catalog/private");
    if (!res.ok) return null;
    const data = (await res.json()) as CatalogSource[];
    if (!Array.isArray(data)) return null;
    const current = data.find((item) => item.id === sourceId) || null;
    if (current) setEditing(current);
    return current;
  }

  /** After proxy drop: keep Working UI if server is still ingesting. */
  async function settleIngestClient(
    sourceId: string,
    controller: AbortController,
  ) {
    if (controller.signal.aborted) {
      if (ingestAbortRef.current === controller) ingestAbortRef.current = null;
      unbindCatalogIngestAbort(sourceId, controller);
      return;
    }
    const current = await syncEditingFromServer(sourceId);
    onChanged?.();
    if (current?.ingestStatus === "ingesting") {
      setBusy(true);
      setBusyLabel(
        catalogIngestProgressLabel(current) ||
          "Connection lost — ingest may still be running on the server…",
      );
      ingestSourceIdRef.current = sourceId;
      return;
    }
    setBusy(false);
    setBusyLabel(null);
    if (ingestAbortRef.current === controller) ingestAbortRef.current = null;
    if (ingestSourceIdRef.current === sourceId) ingestSourceIdRef.current = null;
    unbindCatalogIngestAbort(sourceId, controller);
  }

  async function cancelActiveIngest() {
    const id = ingestSourceIdRef.current || editing?.id || null;
    ingestAbortRef.current?.abort();
    ingestAbortRef.current = null;
    if (id) unbindCatalogIngestAbort(id);
    setBusy(true);
    setBusyLabel(
      "Stopping Ingest And Clearing This Layer. Large Files Can Take A Minute To Unwind.",
    );
    setError(null);
    if (id) {
      try {
        await requestPrivateIngestCancel(id);
      } catch {
        /* list poll / strip keep Stopping until the worker finishes */
      }
      onChanged?.();
    }
    ingestSourceIdRef.current = null;
    setBusy(false);
    setBusyLabel(null);
  }

  cancelJobRef.current = () => {
    void cancelActiveIngest();
  };

  const jobStopping = Boolean(
    busyLabel?.toLowerCase().includes("stopping") ||
      (editing && catalogIngestIsStopping(editing)),
  );

  useEffect(() => {
    if (!onJobStatusRef.current) return;
    let next: PrivateIngestJobStatus | null | undefined;
    if (jobActive) {
      ownsJobStripRef.current = true;
      next = {
        active: true,
        stopping: jobStopping,
        label:
          (editing && catalogIngestProgressLabel(editing)) ||
          (jobStopping ? "Stopping" : busyLabel) ||
          "Ingesting",
        percent: editing ? catalogIngestPercent(editing) : null,
        sourceId: editing?.id || ingestSourceIdRef.current,
        title: editing?.displayTitle || null,
        error: null,
        cancel: () => cancelJobRef.current(),
      };
    } else if (editing?.ingestStatus === "queued") {
      // This upload is waiting. Leave the strip on the job that is actually running.
      ownsJobStripRef.current = false;
    } else if (ownsJobStripRef.current && error && !open) {
      // Keep a dismissable error on the page strip when the dialog is closed.
      next = {
        active: false,
        label: null,
        percent: null,
        sourceId: editing?.id || ingestSourceIdRef.current,
        title: editing?.displayTitle || null,
        error,
        cancel: () => {},
        dismissError: () => {
          setError(null);
          ownsJobStripRef.current = false;
          onJobStatusRef.current?.(null);
        },
      };
    } else if (ownsJobStripRef.current) {
      ownsJobStripRef.current = false;
      next = null;
    }
    if (next === undefined) return;
    const id = window.setTimeout(() => {
      onJobStatusRef.current?.(next ?? null);
    }, 0);
    return () => window.clearTimeout(id);
  }, [
    jobActive,
    jobStopping,
    busyLabel,
    editing?.id,
    editing?.displayTitle,
    editing?.ingestProgress?.percent,
    editing?.ingestProgress?.updatedAt,
    editing?.ingestStatus,
    error,
    open,
  ]);

  async function saveMetadataAndClose() {
    const title = form.displayTitle.trim();
    if (!editing) {
      onClose();
      return;
    }
    if (!title) {
      setError("Add A Title");
      return;
    }
    const saved = await persistPrivateDocument(editing.id);
    if (!saved) return;
    onChanged?.();
    onClose();
  }

  async function persistPrivateDocument(
    sourceId: string,
    signal?: AbortSignal,
  ): Promise<CatalogSource | null> {
    const body = catalogFormToDocument(form, editing?.document);
    const res = await fetch(`/api/catalog/private/${sourceId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(formatApiDetail(data.detail, "Save Failed"));
      return null;
    }
    return data as CatalogSource;
  }

  async function runFieldsAi() {
    if (!editing?.id) return;
    const dictionary = form.fieldDictionary;
    setBusy(true);
    setBusyLabel("Running AI Fields…");
    setError(null);
    const saved = await persistPrivateDocument(editing.id);
    if (!saved) {
      setBusy(false);
      setBusyLabel(null);
      return;
    }
    const res = await fetch(`/api/catalog/private/${saved.id}/ai/run-fields`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fieldDictionary: dictionary }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    setBusyLabel(null);
    if (!res.ok) {
      setError(formatApiDetail(data.detail, "AI Fields Failed"));
      return;
    }
    const next = data as CatalogSource;
    setEditing(next);
    setForm((prev) => {
      const mapped = catalogFormFromSource(next);
      return {
        ...mapped,
        fieldDictionary: dictionary || mapped.fieldDictionary,
        fields: mapped.fields.length ? mapped.fields : prev.fields,
      };
    });
    setTab("fields");
    flash("AI Fields applied");
    onChanged?.();
  }

  async function savePrivate(allowDuplicate = false) {
    const controller = new AbortController();
    ingestAbortRef.current = controller;
    setBusy(true);
    setBusyLabel("Saving source…");
    setError(null);
    const body = catalogFormToDocument(form, editing?.document);
    if (!body.displayTitle) {
      const fromNotes = form.metadataNotes.trim().split("\n")[0]?.trim() || "";
      if (fromNotes) {
        body.displayTitle = fromNotes.slice(0, 160);
        patch("displayTitle", body.displayTitle);
      } else {
        setError("Add A Title");
        setBusy(false);
        setBusyLabel(null);
        return;
      }
    }
    if (!body.layerId) {
      body.layerId = allocateCatalogLayerId("PRIV");
      patch("layerId", body.layerId);
    }
    const spatial = isSpatialSourceType(form.sourceType);
    if (spatial && form.accessMode === "api") {
      const linkError = layerServiceUrlError(form.apiServiceUrl);
      const liveLink = spatialLinkIngestBlock(form.apiServiceUrl);
      if (linkError || liveLink) {
        setError(linkError || liveLink);
        setBusy(false);
        setBusyLabel(null);
        return;
      }
    }
    if (
      spatial &&
      form.accessMode !== "api" &&
      !isSourceIngested(editing) &&
      !geoPackage
    ) {
      setError("Drop A File Or Paste A Link");
      setBusy(false);
      setBusyLabel(null);
      return;
    }
    if (
      spatial &&
      form.fileKind === "csv" &&
      (!form.csvLatField.trim() || !form.csvLonField.trim())
    ) {
      setError("Choose Latitude And Longitude Columns");
      setBusy(false);
      setBusyLabel(null);
      return;
    }
    if (!spatial && !form.webPage.trim() && !form.sourceDoc.trim()) {
      setError("Add A Source URL Or Document Link For Non-Spatial Sources.");
      setBusy(false);
      setBusyLabel(null);
      return;
    }

    const needsIngest = spatial && !isSourceIngested(editing);
    const payload = {
      ...body,
      ...(allowDuplicate ? { allowDuplicate: true } : {}),
      ...(editing
        ? {
            requestPublic: false,
            message: requestMessage || undefined,
          }
        : {
            autoIngest: false,
            requestPublic: false,
          }),
    };
    try {
      const res = editing
        ? await fetch(`/api/catalog/private/${editing.id}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
            signal: controller.signal,
          })
        : await fetch("/api/catalog/private", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
            signal: controller.signal,
          });
      const data = await res.json().catch(() => ({}));
      if (controller.signal.aborted) return;
      if (
        res.status === 409 &&
        data?.detail &&
        typeof data.detail === "object" &&
        data.detail.code === "DUPLICATE_SOURCE" &&
        !allowDuplicate
      ) {
        setBusy(false);
        setBusyLabel(null);
        const msg =
          typeof data.detail.message === "string"
            ? data.detail.message
            : "A similar source already exists.";
        if (window.confirm(`${msg}\n\nSave anyway?`)) {
          await savePrivate(true);
        }
        return;
      }
      if (!res.ok) {
        setBusy(false);
        setBusyLabel(null);
        setError(formatApiDetail(data.detail, "Save Failed"));
        return;
      }

      let saved = data as CatalogSource;
      ingestSourceIdRef.current = saved.id;
      bindCatalogIngestAbort(saved.id, controller);
      const folderId = folderIdRef.current;
      if (!deferFolderFile && foldersUrl && folderId) {
        try {
          await assignCatalogSourcesToFolder(foldersUrl, folderId, [saved.id]);
          saved = { ...saved, folderId };
        } catch (err) {
          setError(
            err instanceof Error ? err.message : "Could Not Add To Folder",
          );
        }
      }
      setEditing(saved);
      setForm((prev) => {
        const next = catalogFormFromSource(saved);
        return {
          ...next,
          fields: prev.fields.length ? prev.fields : next.fields,
        };
      });

      if (needsIngest) {
        onIngestStarted?.(saved, folderId);
        const notes = form.metadataNotes.trim();
        if (notes) {
          setBusyLabel("Filling catalog metadata…");
          const metaRes = await fetch(
            `/api/catalog/private/${saved.id}/ai/run-metadata`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ metadataNotes: notes }),
              signal: controller.signal,
            },
          );
          const metaData = await metaRes.json().catch(() => ({}));
          if (controller.signal.aborted) return;
          if (metaRes.ok) {
            saved = metaData as CatalogSource;
            setEditing(saved);
            setForm((prev) => {
              const next = catalogFormFromSource(saved);
              return {
                ...next,
                fields: prev.fields.length ? prev.fields : next.fields,
                metadataNotes: notes,
              };
            });
          }
        }
        setBusyLabel(`Starting ingest for ${saved.displayTitle}…`);
        flash("Ingesting…");
        try {
          let ingested: CatalogSource | null = null;
          if (form.accessMode === "api" && saved.apiServiceUrl) {
            ingested = await ingestApiFor(saved, controller.signal);
          } else if (geoPackage) {
            ingested = await ingestGeopackageFor(
              saved,
              geoPackage,
              controller.signal,
            );
          } else {
            setError("Provide An API URL Or Upload A Spatial File To Ingest.");
          }
          if (controller.signal.aborted) return;
          if (ingested) {
            saved = ingested;
            setEditing(ingested);
            setForm((prev) => {
              const next = catalogFormFromSource(ingested);
              return {
                ...next,
                fields: prev.fields.length ? prev.fields : next.fields,
                // Keep lat/lon picks across ingest refresh.
                csvColumns: prev.csvColumns,
                csvLatField: prev.csvLatField,
                csvLonField: prev.csvLonField,
                fileKind: prev.fileKind,
                coverageKind: prev.coverageKind,
                accessMode: prev.accessMode,
              };
            });
            if (ingested.ingestStatus === "ingested") {
              flash("Ingest Finished");
            }
            invalidateOnboardingBoundaryCatalog();
            onChanged?.();
          }
        } finally {
          await settleIngestClient(saved.id, controller);
          if (!controller.signal.aborted && onIngestStarted) onDone(saved, folderId);
        }
        return;
      }

      setBusy(false);
      setBusyLabel(null);
      ingestAbortRef.current = null;
      ingestSourceIdRef.current = null;
      flash("Saved");
      invalidateOnboardingBoundaryCatalog();
      onDone(saved, folderId);
    } catch {
      if (controller.signal.aborted) return;
      const id = ingestSourceIdRef.current;
      setError(formatApiDetail("fetch failed", "Save Failed"));
      if (id) {
        await settleIngestClient(id, controller);
      } else {
        setBusy(false);
        setBusyLabel(null);
      }
    }
  }

  async function onUpload(file: File | null) {
    if (!file) {
      setGeoPackage(null);
      return;
    }
    setGeoPackage(file);
    setError(null);
  }

  async function ingestApi() {
    if (!editing) {
      setError("Save The Source First, Then Pull From API.");
      return;
    }
    const controller = new AbortController();
    ingestAbortRef.current = controller;
    ingestSourceIdRef.current = editing.id;
    bindCatalogIngestAbort(editing.id, controller);
    setBusy(true);
    setBusyLabel(`Starting ingest for ${editing.displayTitle}…`);
    setError(null);
    try {
      const next = await ingestApiFor(editing, controller.signal);
      if (controller.signal.aborted) return;
      if (next) {
        setEditing(next);
        setForm((prev) => {
          const mapped = catalogFormFromSource(next);
          return {
            ...mapped,
            fields: prev.fields.length ? prev.fields : mapped.fields,
          };
        });
        flash(
          `Ingested · ${next.featureCount?.toLocaleString?.() ?? "0"} features`,
        );
        onChanged?.();
      }
    } finally {
      await settleIngestClient(editing.id, controller);
    }
  }

  if (!open && jobActive && !onJobStatus) {
    return (
      <div className="pointer-events-none fixed inset-x-0 top-16 z-[60] flex justify-center px-3">
        <div className="pointer-events-auto flex max-w-lg items-center gap-2 rounded-md border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-xs text-sky-950 shadow-lg">
          <span className="inline-block size-3 shrink-0 animate-spin rounded-full border-2 border-sky-300 border-t-sky-700" />
          <p className="min-w-0 flex-1 truncate font-medium tabular-nums">
            {(editing && catalogIngestProgressLabel(editing)) ||
              busyLabel ||
              "Ingesting"}
          </p>
          <button
            type="button"
            className="shrink-0 rounded border border-sky-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-sky-900 hover:bg-sky-100"
            onClick={() => void cancelActiveIngest()}
          >
            Cancel
          </button>
        </div>
      </div>
    );
  }

  if (!open) return null;

  return (
    <CatalogSourceEditor
      variant={"private"}
      editing={editing}
      form={form}
      tab={tab}
      busy={busy}
      busyLabel={busyLabel}
      error={error}
      toast={toast}
      uploadFileName={geoPackage?.name || null}
      uploadBytes={geoPackage?.size ?? null}
      inspectPath={
        editing
          ? `/api/catalog/private/${editing.id}/inspect`
          : undefined
      }
      requestMessage={requestMessage}
      onRequestMessageChange={setRequestMessage}
      onTab={setTab}
      onPatch={patch}
      onSetForm={setForm}
      onClose={() => void saveMetadataAndClose()}
      ingestButtonLabel={ingestButtonLabel}
      foldersUrl={foldersUrl}
      defaultFolderId={defaultFolderId}
      fileIntoFolder={!deferFolderFile}
      onFolderIdChange={(folderId) => {
        folderIdRef.current = folderId;
      }}
      onSave={() => void savePrivate()}
      onIngestApi={() => void ingestApi()}
      onUpload={(f) => void onUpload(f)}
      onUploadError={(msg) => setError(msg)}
      onSplitLayers={onSplitLayers}
      onCancelIngest={
        mode === "private" ? () => void cancelActiveIngest() : undefined
      }
      onClearPageError={() => setError(null)}
      onRunFieldsAi={
        mode === "private" ? () => void runFieldsAi() : undefined
      }
    />
  );
}
