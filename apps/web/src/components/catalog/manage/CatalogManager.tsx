"use client";

import {
  Info,
  Loader2,
  Plus,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import {
  CatalogBulkAdd,
  CatalogQueueButton,
  previewSplitSeed,
  type BulkQueueSeed,
  type BulkSourceDraft,
} from "@/components/catalog/manage/CatalogBulkAdd";
import { CatalogConfirmDialog } from "@/components/catalog/manage/CatalogConfirmDialog";
import { CatalogIngestHelp } from "@/components/catalog/manage/CatalogIngestHelp";
import {
  CatalogRowPopout,
  type CatalogRowAction,
} from "@/components/catalog/manage/CatalogRowPopout";
import { CatalogSourceEditor } from "@/components/catalog/manage/CatalogSourceEditor";
import {
  API_CONNECTION_DROPPED,
  isBrowserConnectionDrop,
} from "@/lib/api-connection-error";
import { SPATIAL_ADMIN_UPLOAD_MAX_BYTES } from "@/lib/spatial-upload";
import {
  CatalogAddToFolderMenu,
  CatalogFolderBar,
  FOLDER_ICON_BTN_DANGER,
} from "@/components/catalog/CatalogFolderBar";
import { CatalogListToolbar } from "@/components/catalog/CatalogListToolbar";
import { HomeTableSpinner } from "@/components/home/HomeChrome";
import { invalidateOnboardingBoundaryCatalog } from "@/lib/onboarding-boundary-catalog";
import { LiveBadge } from "@/components/catalog/LiveBadge";
import {
  catalogFieldCount,
  catalogIngestErrorMessage,
  catalogIngestPercent,
  catalogIngestProgressLabel,
  catalogQueueIsLocked,
  CATALOG_QUEUE_LOCK_HINT,
  catalogSourceSizeLabel,
  catalogCoverageKind,
  catalogFeatureMeasureLabel,
  catalogIsIngestedLayer,
  catalogSuccessfulPayloadHashes,
  catalogSuccessfulTitles,
  formatDataSize,
  type CatalogSource,
} from "@/lib/catalog-types";
import {
  allocateCatalogLayerId,
  CATALOG_BTN_ACCENT_COMPACT,
  CATALOG_BTN_ICON,
  catalogFormFromSource,
  catalogFormToDocument,
  EMPTY_CATALOG_FORM,
  mergeIngestPrepForSave,
  newCatalogForm,
  isLiveSource,
  isSourceIngested,
  isSpatialSourceType,
  layerServiceUrlError,
  spatialLinkIngestBlock,
  type CatalogEditorTab,
  type CatalogFormState,
  updateDueChip,
} from "@/lib/catalog-form";
import {
  DEFAULT_CATALOG_LIST_FILTERS,
  matchesCatalogAdminFilters,
  readIngestPrep,
  sliceCatalogListPage,
  sortCatalogSources,
  type CatalogAdminFilters,
  type CatalogListFilters,
  type CatalogSortId,
} from "@/lib/catalog-intelligence";
import {
  CATALOG_LIST_KEYS,
  forgetCancelledIfAbsent,
  invalidateCatalogList,
  markCatalogSourceCancelled,
  withoutCancelledCatalogSources,
} from "@/lib/catalog-list-cache";
import {
  assignCatalogSourcesByFolder,
  assignCatalogSourcesToFolder,
  catalogFolderPathLabel,
  fetchCatalogFolders,
  sourceInCatalogFolder,
  unassignCatalogSources,
  type CatalogFolder,
} from "@/lib/catalog-folders";
import { formatDate } from "@/lib/projects";
import { applyListSelection } from "@/lib/range-selection";
import { readApiDetail } from "@/lib/api-detail";

export type { CatalogField, CatalogSource } from "@/lib/catalog-types";

function formatApiDetail(detail: unknown, fallback: string): string {
  let text = "";
  if (typeof detail === "string" && detail.trim()) text = detail.trim();
  else if (detail && typeof detail === "object") {
    const d = detail as { message?: unknown; detail?: unknown };
    if (typeof d.message === "string" && d.message.trim()) text = d.message.trim();
    else if (typeof d.detail === "string" && d.detail.trim()) text = d.detail.trim();
  }
  if (!text) return fallback;
  if (isBrowserConnectionDrop(text)) return API_CONNECTION_DROPPED;
  return text;
}

function formFingerprint(form: CatalogFormState): string {
  return JSON.stringify(catalogFormToDocument(form));
}

function mergeLocalDrafts(
  prev: CatalogSource[],
  server: CatalogSource[],
): CatalogSource[] {
  forgetCancelledIfAbsent(server.map((item) => item.id));
  const live = withoutCancelledCatalogSources(server);
  const serverLayerIds = new Set(live.map((item) => item.layerId));
  const locals = prev.filter(
    (item) => item.id.startsWith("local-") && !serverLayerIds.has(item.layerId),
  );
  return locals.length ? [...locals, ...live] : live;
}

type FilterTab = "all" | "ready" | "not-loaded";

const FILTERS: { id: FilterTab; label: string }[] = [
  { id: "all", label: "All" },
  { id: "ready", label: "Ready" },
  { id: "not-loaded", label: "Not Loaded" },
];

export function CatalogManager({ initial }: { initial: CatalogSource[] }) {
  const router = useRouter();
  const [items, setItems] = useState(initial);
  const [open, setOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [queueMounted, setQueueMounted] = useState(false);
  const [queueSeed, setQueueSeed] = useState<BulkQueueSeed | null>(null);
  const [queueLive, setQueueLive] = useState(false);
  const [editing, setEditing] = useState<CatalogSource | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const selectAnchorRef = useRef<string | null>(null);
  const [folders, setFolders] = useState<CatalogFolder[]>([]);
  const [foldersReady, setFoldersReady] = useState(false);
  const [folderId, setFolderId] = useState("all");
  const [folderBusyId, setFolderBusyId] = useState<string | null>(null);
  const [tab, setTab] = useState<CatalogEditorTab>("details");
  const [form, setForm] = useState<CatalogFormState>(EMPTY_CATALOG_FORM);
  const [geoPackage, setGeoPackage] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const ingestAbortRef = useRef<AbortController | null>(null);
  const ingestSourceIdRef = useRef<string | null>(null);
  const [filter, setFilter] = useState<FilterTab>("all");
  const [listFilters, setListFilters] = useState<CatalogListFilters>(
    DEFAULT_CATALOG_LIST_FILTERS,
  );
  const [sort, setSort] = useState<CatalogSortId>("updated");
  const [page, setPage] = useState(0);
  const [helpOpen, setHelpOpen] = useState(false);
  const [popout, setPopout] = useState<{
    source: CatalogSource;
    rect: DOMRect;
  } | null>(null);
  const [deleteTargets, setDeleteTargets] = useState<CatalogSource[]>([]);
  const [deleting, setDeleting] = useState(false);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tableScrollRef = useRef<HTMLDivElement>(null);
  const formRef = useRef(form);
  const editingRef = useRef(editing);
  const itemsRef = useRef(items);
  const savedFingerprintRef = useRef("");
  const autoTitleRef = useRef("");
  const singleFolderRef = useRef<string | null>(null);
  const ingestWatchRef = useRef<Map<string, string>>(new Map());
  const ingestWatchReadyRef = useRef(false);

  useEffect(() => {
    formRef.current = form;
    editingRef.current = editing;
    itemsRef.current = items;
  }, [form, editing, items]);

  function flash(msg: string, ms = 2200) {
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

  // Poll while any source is ingesting (or this tab is mid-request) so the
  // grid / Working banner can show ArcGIS page progress.
  const ingestingKey = items
    .filter((item) => item.ingestStatus === "ingesting")
    .map((item) => item.id)
    .join(",");
  const queuedKey = items
    .filter((item) => readIngestPrep(item).queueStatus === "queued")
    .map((item) => item.id)
    .sort()
    .join(",");
  useEffect(() => {
    if (!ingestWatchReadyRef.current) {
      for (const item of itemsRef.current) {
        ingestWatchRef.current.set(item.id, item.ingestStatus);
      }
      ingestWatchReadyRef.current = true;
    }
    if (!busy && !ingestingKey && !queuedKey) {
      const idle = window.setTimeout(() => setBusyLabel(null), 0);
      return () => window.clearTimeout(idle);
    }
    let cancelled = false;
    const tick = async () => {
      const res = await fetch("/api/admin/catalog");
      if (!res.ok || cancelled) return;
      const data = (await res.json()) as CatalogSource[];
      if (!Array.isArray(data) || cancelled) return;
      setItems((prev) => mergeLocalDrafts(prev, data));
      for (const item of data) {
        const previous = ingestWatchRef.current.get(item.id);
        if (
          previous === "ingesting" &&
          catalogIsIngestedLayer(item)
        ) {
          flash(`Ready · ${item.displayTitle}`);
          invalidateCatalogList(CATALOG_LIST_KEYS.public);
        }
        if (previous === "ingesting" && item.ingestStatus === "error") {
          flash(
            `Ingest Failed · ${item.displayTitle}. The next upload will continue.`,
            4500,
          );
        }
        ingestWatchRef.current.set(item.id, item.ingestStatus);
      }
      const editingId = editing?.id;
      if (editingId) {
        const current = data.find((item) => item.id === editingId);
        if (current) {
          setEditing(current);
          const label = catalogIngestProgressLabel(current);
          if (label) setBusyLabel(label);
        }
      } else {
        const active = data.find((item) => item.ingestStatus === "ingesting");
        if (active) {
          const label = catalogIngestProgressLabel(active);
          setBusyLabel(
            label
              ? `${active.displayTitle}: ${label}`
              : `Ingesting ${active.displayTitle}…`,
          );
        }
      }
    };
    void tick();
    const id = window.setInterval(() => void tick(), 1500);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [busy, ingestingKey, queuedKey, editing?.id]);

  useEffect(() => {
    if (!queuedKey || ingestingKey) return;
    const timer = window.setTimeout(() => {
      void (async () => {
        await fetch("/api/admin/catalog/queue/kick", { method: "POST" });
        const res = await fetch("/api/admin/catalog");
        if (!res.ok) return;
        const data = (await res.json()) as CatalogSource[];
        if (!Array.isArray(data)) return;
        setItems((prev) => mergeLocalDrafts(prev, data));
      })();
    }, 400);
    return () => window.clearTimeout(timer);
  }, [queuedKey, ingestingKey]);

  const adminFilters = useMemo<CatalogAdminFilters>(
    () => ({
      ribbon: filter,
      ...listFilters,
    }),
    [filter, listFilters],
  );

  const filtered = useMemo(() => {
    const matched = items.filter(
      (i) =>
        sourceInCatalogFolder(i, folderId, folders) &&
        matchesCatalogAdminFilters(i, adminFilters),
    );
    return sortCatalogSources(matched, sort);
  }, [items, adminFilters, sort, folderId, folders]);

  const paged = useMemo(
    () => sliceCatalogListPage(filtered, page),
    [filtered, page],
  );

  useEffect(() => {
    queueMicrotask(() =>
      setItems((prev) => mergeLocalDrafts(prev, initial)),
    );
  }, [initial]);

  async function refresh() {
    invalidateOnboardingBoundaryCatalog();
    const res = await fetch("/api/admin/catalog");
    if (!res.ok) {
      router.refresh();
      return;
    }
    const next = (await res.json()) as CatalogSource[];
    setItems((prev) => mergeLocalDrafts(prev, next));
    setEditing((cur) => {
      if (!cur) return cur;
      return next.find((i) => i.id === cur.id) || cur;
    });
    router.refresh();
  }

  useEffect(() => {
    let cancelled = false;
    const id = window.setTimeout(() => {
      void fetchCatalogFolders("/api/admin/catalog/folders")
        .then((next) => {
          if (!cancelled) setFolders(next);
        })
        .catch(() => {
          if (!cancelled) setFolders([]);
        })
        .finally(() => {
          if (!cancelled) setFoldersReady(true);
        });
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
  }, []);

  async function reloadFolders() {
    setFolders(await fetchCatalogFolders("/api/admin/catalog/folders"));
  }

  async function createFolder(name: string, parentId: string | null) {
    setFolderBusyId("create");
    try {
      const res = await fetch("/api/admin/catalog/folders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, parentId }),
      });
      const created = (await res.json().catch(() => null)) as { id?: string; detail?: unknown } | null;
      if (!res.ok || !created?.id) {
        setError(readApiDetail(created, "Could Not Create Folder"));
        await reloadFolders();
        return;
      }
      await reloadFolders();
      if (created?.id) {
        setFolderId(created.id);
        setPage(0);
      }
    } finally {
      setFolderBusyId(null);
    }
  }

  async function renameFolder(id: string, name: string) {
    setFolderBusyId(id);
    try {
      const res = await fetch(`/api/admin/catalog/folders/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(readApiDetail(data, "Could Not Rename Folder"));
      }
      await reloadFolders();
    } finally {
      setFolderBusyId(null);
    }
  }

  async function dissolveFolder(id: string) {
    setFolderBusyId(id);
    try {
      await fetch(`/api/admin/catalog/folders/${id}`, { method: "DELETE" });
      await reloadFolders();
      await refresh();
      if (folderId === id) setFolderId("all");
    } finally {
      setFolderBusyId(null);
    }
  }

  async function archiveFolder(id: string) {
    setFolderBusyId(id);
    try {
      await fetch(`/api/admin/catalog/folders/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ archived: true }),
      });
      await reloadFolders();
      if (folderId === id) setFolderId("all");
    } finally {
      setFolderBusyId(null);
    }
  }

  async function assignToFolder(targetId: string) {
    const ids = [...selected];
    if (!ids.length) return;
    setFolderBusyId(targetId);
    setError(null);
    try {
      await assignCatalogSourcesToFolder(
        "/api/admin/catalog/folders",
        targetId,
        ids,
      );
      await reloadFolders();
      await refresh();
      setSelected(new Set());
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could Not Add To Folder",
      );
    } finally {
      setFolderBusyId(null);
    }
  }

  async function unassignFromFolder() {
    const ids = [...selected];
    if (!ids.length) return;
    setError(null);
    try {
      await unassignCatalogSources("/api/admin/catalog/folders/unassign", ids);
      await reloadFolders();
      await refresh();
      setSelected(new Set());
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could Not Remove From Folder",
      );
    }
  }

  async function createAndAssign(name: string) {
    const res = await fetch("/api/admin/catalog/folders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, parentId: null }),
    });
    const created = (await res.json().catch(() => null)) as CatalogFolder | null;
    if (!res.ok || !created?.id) {
      setError(readApiDetail(created, "Could Not Create Folder"));
      await reloadFolders();
      return;
    }
    await assignToFolder(created.id);
  }

  const addLocked = catalogQueueIsLocked(items);

  function openCreate() {
    if (addLocked) return;
    const draft = newCatalogForm();
    setEditing(null);
    setForm(draft);
    setTab("details");
    setError(null);
    setGeoPackage(null);
    setPopout(null);
    setBulkOpen(false);
    setOpen(true);
    autoTitleRef.current = "";
    savedFingerprintRef.current = formFingerprint(draft);
    singleFolderRef.current = folderId === "all" ? null : folderId;
  }

  function openBulkCreate() {
    setOpen(false);
    setPopout(null);
    setError(null);
    setQueueMounted(true);
    setBulkOpen(true);
  }

  function openEdit(s: CatalogSource, editorTab: CatalogEditorTab = "details") {
    const next = catalogFormFromSource(s);
    setEditing(s);
    setForm(next);
    setTab(editorTab);
    setError(null);
    setGeoPackage(null);
    setPopout(null);
    setOpen(true);
    autoTitleRef.current = next.displayTitle.trim();
    savedFingerprintRef.current = formFingerprint(next);
    singleFolderRef.current = s.folderId || null;
  }

  function patch<K extends keyof CatalogFormState>(
    key: K,
    value: CatalogFormState[K],
  ) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function save(
    allowDuplicate = false,
    opts?: {
      skipIngest?: boolean;
      keepBusy?: boolean;
      background?: boolean;
      skipStage?: boolean;
    },
  ): Promise<CatalogSource | null> {
    const background = Boolean(opts?.background);
    if (!background) setBusy(true);
    setError(null);
    const doc = catalogFormToDocument(form, editing?.document);
    const body = {
      ...doc,
      ingestPrep: mergeIngestPrepForSave(form, editing?.document),
      ...(allowDuplicate ? { allowDuplicate: true } : {}),
    };
    if (!body.displayTitle) {
      const fromNotes = form.metadataNotes.trim().split("\n")[0]?.trim() || "";
      if (fromNotes) {
        body.displayTitle = fromNotes.slice(0, 160);
        patch("displayTitle", body.displayTitle);
      } else {
        setError("Add A Title");
        if (!background) setBusy(false);
        return null;
      }
    }
    if (!body.layerId) {
      body.layerId = allocateCatalogLayerId("LAY");
      patch("layerId", body.layerId);
    }
    const spatial = isSpatialSourceType(form.sourceType);
    if (spatial && form.accessMode === "api") {
      const linkError = layerServiceUrlError(form.apiServiceUrl);
      const liveLink = spatialLinkIngestBlock(form.apiServiceUrl);
      if (linkError || liveLink) {
        setError(linkError || liveLink);
        if (!background) setBusy(false);
        return null;
      }
    }
    const skipIngest = Boolean(opts?.skipIngest);
    const keepBusy = Boolean(opts?.keepBusy);
    if (
      spatial &&
      form.accessMode !== "api" &&
      !isSourceIngested(editing) &&
      !geoPackage &&
      !skipIngest
    ) {
      setError("Drop A File Or Paste A Link");
      if (!background) setBusy(false);
      return null;
    }
    if (!spatial && !form.webPage.trim() && !form.sourceDoc.trim()) {
      setError("Add A Source URL Or Document Link For Non-Spatial Sources.");
      if (!background) setBusy(false);
      return null;
    }
    const needsIngest = spatial && !isSourceIngested(editing) && !skipIngest;
    const res = editing
      ? await fetch(`/api/admin/catalog/${editing.id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        })
      : await fetch("/api/admin/catalog", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
    const data = await res.json().catch(() => ({}));
    if (
      res.status === 409 &&
      data?.detail &&
      typeof data.detail === "object" &&
      data.detail.code === "DUPLICATE_SOURCE" &&
      !allowDuplicate
    ) {
      if (!background) setBusy(false);
      const msg =
        typeof data.detail.message === "string"
          ? data.detail.message
          : "A similar source already exists.";
      if (window.confirm(`${msg}\n\nSave anyway?`)) {
        return await save(true, opts);
      }
      return null;
    }
    if (!res.ok) {
      if (!background) setBusy(false);
      setError(formatApiDetail(data.detail, "Save Failed"));
      return null;
    }
    // FIELD SAFETY: rehydrate from server — aliases come back as stored.
    let saved = data as CatalogSource;
    const nextFolder = singleFolderRef.current;
    const currentFolder = saved.folderId || null;
    if (nextFolder !== currentFolder) {
      try {
        if (nextFolder) {
          await assignCatalogSourcesToFolder(
            "/api/admin/catalog/folders",
            nextFolder,
            [saved.id],
          );
          saved = { ...saved, folderId: nextFolder };
        } else if (currentFolder) {
          await unassignCatalogSources("/api/admin/catalog/folders/unassign", [
            saved.id,
          ]);
          saved = { ...saved, folderId: null };
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could Not Add To Folder");
      }
    }
    const stillOnSource = () => {
      const openId = editingRef.current?.id;
      return (
        !openId || openId === saved.id || openId.startsWith("local-")
      );
    };
    if (stillOnSource()) {
      setEditing(saved);
      setForm((prev) => {
        const next = catalogFormFromSource(saved);
        return {
          ...next,
          fields: prev.fields.length ? prev.fields : next.fields,
          metadataNotes: prev.metadataNotes || next.metadataNotes,
          fieldDictionary: prev.fieldDictionary || next.fieldDictionary,
          fileKind: prev.fileKind || next.fileKind,
          coverageKind: prev.coverageKind || next.coverageKind,
        };
      });
    }

    // Stage spatial file for queue / Ingest now (survives until pipeline runs).
    const stagedSource =
      geoPackage && skipIngest && !opts?.skipStage
        ? await stagePendingUpload(saved, geoPackage)
        : null;
    const ready = stagedSource || saved;

    await refresh();

    if (needsIngest) {
      flash("Ingesting…");
      setBusy(true);
      setBusyLabel("Ingesting…");
      try {
        if (form.accessMode === "api" && ready.apiServiceUrl) {
          await ingestApiFor(ready);
          flash("Ingested · Review Field Aliases");
        } else if (geoPackage) {
          await ingestGeopackageFor(ready, geoPackage);
          flash("Spatial File Ingested · Review Field Aliases");
        } else {
          setError("Provide An API URL Or Upload A Spatial File To Ingest.");
        }
        setTab("details");
      } finally {
        if (!background && !keepBusy) {
          setBusy(false);
          setBusyLabel(null);
        }
      }
      return ready;
    }

    if (!background && !keepBusy) {
      setBusy(false);
    }
    return ready;
  }

  async function stagePendingUpload(
    source: CatalogSource,
    file: File,
    csv?: { lat?: string; lon?: string; gdbLayer?: string },
  ): Promise<CatalogSource | null> {
    const payload = new FormData();
    payload.set("file", file);
    if (csv?.lat) payload.set("lat_field", csv.lat);
    if (csv?.lon) payload.set("lon_field", csv.lon);
    if (csv?.gdbLayer) payload.set("gdb_layer", csv.gdbLayer);
    const res = await fetch(
      `/api/admin/catalog/${source.id}/ingest-prep/upload`,
      { method: "POST", body: payload },
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(formatApiDetail(data.detail, "Could Not Stage Upload"));
      return null;
    }
    const next = data as CatalogSource;
    if (
      editingRef.current &&
      (editingRef.current.id === source.id ||
        editingRef.current.id === next.id)
    ) {
      setEditing(next);
      setForm((prev) => {
        const mapped = catalogFormFromSource(next);
        return {
          ...prev,
          ...mapped,
          fields: prev.fields.length ? prev.fields : mapped.fields,
          csvColumns: mapped.csvColumns.length
            ? mapped.csvColumns
            : prev.csvColumns,
          csvLatField: mapped.csvLatField || prev.csvLatField,
          csvLonField: mapped.csvLonField || prev.csvLonField,
        };
      });
    }
    return next;
  }

  async function enqueueOrStart(
    sourceId: string,
    title: string,
    opts?: { silent?: boolean },
  ) {
    const res = await fetch(`/api/admin/catalog/${sourceId}/ingest-prep/run`, {
      method: "POST",
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(formatApiDetail(data.detail, "Could Not Start Ingest"));
      return false;
    }
    const started = data as CatalogSource;
    if (!opts?.silent) {
      setEditing((cur) => (cur?.id === started.id ? started : cur));
      const queuedNow = readIngestPrep(started).queueStatus === "queued";
      flash(
        queuedNow
          ? `${started.displayTitle || title} will ingest in the background`
          : `Ingesting ${started.displayTitle || title}`,
      );
    }
    await refresh();
    return true;
  }

  async function ingestBulkRows(rows: BulkSourceDraft[]) {
    setBusy(true);
    setBusyLabel("Queuing Sources…");
    setError(null);
    let queued = 0;
    const filed: { sourceId: string; title: string; folderId?: string | null }[] = [];
    const failed: { title: string; detail: string }[] = [];
    try {
      for (const row of rows) {
        const title = row.title.trim();
        const draft = newCatalogForm({
          displayTitle: title,
          originalTitle: title,
          layerId: allocateCatalogLayerId("LAY"),
          accessMode: row.file ? "file" : "api",
          apiServiceUrl: row.file ? "" : row.url.trim(),
          csvLatField: row.csvLatField || "",
          csvLonField: row.csvLonField || "",
          fileKind:
            row.kind === "geotiff" || row.coverageKind === "raster"
              ? "geotiff"
              : "",
        });
        const body = {
          ...catalogFormToDocument(draft),
          allowDuplicate: true,
        };
        const res = await fetch("/api/admin/catalog", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          const detail = formatApiDetail(data.detail, `Could Not Save "${title}"`);
          setError(detail);
          failed.push({ title, detail });
          continue;
        }
        const created = data as CatalogSource;
        const staged = row.file
          ? await stagePendingUpload(created, row.file, {
              lat: row.csvLatField,
              lon: row.csvLonField,
              gdbLayer: row.gdbLayer,
            })
          : created;
        if (!staged) continue;
        const started = await enqueueOrStart(staged.id, title, { silent: true });
        if (!started) continue;
        queued += 1;
        filed.push({
          sourceId: created.id,
          title,
          folderId: row.folderId,
        });
      }
      try {
        await assignCatalogSourcesByFolder("/api/admin/catalog/folders", filed);
      } catch {
        /* Sources are already queued; folder filing is best-effort. */
      }
      if (queued > 0) {
        setFilter("all");
        setPage(0);
        if (queued === rows.length) {
          setError(null);
          flash(
            queued === 1
              ? "Ingesting 1 Source in the Background"
              : `Ingesting ${queued} sources in the background`,
          );
        } else {
          flash(
            `${queued} started in the background. ${rows.length - queued} skipped.`,
          );
        }
      }
      await refresh();
      return {
        created: filed.map((item) => ({ id: item.sourceId, title: item.title })),
        failed,
      };
    } finally {
      setBusy(false);
      setBusyLabel(null);
    }
  }

  function titleAlreadyUsed(title: string, selfId?: string | null): boolean {
    const key = title.trim().toLowerCase();
    if (!key) return false;
    return itemsRef.current.some(
      (item) =>
        item.id !== selfId &&
        !item.id.startsWith("local-") &&
        item.displayTitle.trim().toLowerCase() === key,
    );
  }

  async function commitEditor() {
    const currentForm = formRef.current;
    const title = currentForm.displayTitle.trim();
    if (!title) {
      setError("Add A Unique Title");
      return;
    }
    const current = editingRef.current;
    if (titleAlreadyUsed(title, current?.id)) {
      setError("That Title Is Already In The Catalog");
      return;
    }
    if (
      geoPackage &&
      currentForm.fileKind === "csv" &&
      (!currentForm.csvLatField.trim() || !currentForm.csvLonField.trim())
    ) {
      setError("Choose Latitude And Longitude Columns");
      return;
    }
    const prep = current ? readIngestPrep(current) : null;
    const ingesting = current?.ingestStatus === "ingesting";
    const queued =
      prep?.queueStatus === "queued" || prep?.queueStatus === "running";
    const ingested = isSourceIngested(current);
    const spatial = isSpatialSourceType(currentForm.sourceType);
    const hasFile = Boolean(geoPackage);
    const linkError =
      spatial && currentForm.accessMode === "api" && currentForm.apiServiceUrl.trim()
        ? layerServiceUrlError(currentForm.apiServiceUrl)
        : null;
    const hasLink = Boolean(
      spatial &&
        currentForm.accessMode === "api" &&
        currentForm.apiServiceUrl.trim() &&
        !linkError,
    );
    if (linkError && !hasFile) {
      setError(linkError);
      return;
    }
    if (!ingesting && !queued && spatial && !ingested && (hasFile || hasLink)) {
      const saved = await save(false, { skipIngest: true, skipStage: true });
      if (!saved) return;
      const staged =
        hasFile && geoPackage
          ? await stagePendingUpload(saved, geoPackage)
          : saved;
      if (!staged) return;
      const started = await enqueueOrStart(
        staged.id,
        staged.displayTitle || title,
        { silent: true },
      );
      if (!started) return;
      const row: CatalogSource = {
        ...staged,
        status: "published",
        ingestStatus: "ingesting",
      };
      setItems((prev) => [row, ...prev.filter((item) => item.id !== row.id)]);
      setEditing(row);
      savedFingerprintRef.current = formFingerprint(currentForm);
      setGeoPackage(null);
      setFilter("all");
      setPage(0);
      setBusy(false);
      setBusyLabel(null);
      leaveEditor();
      return;
    }
    setError("Drop A File Or Paste A Link");
  }

  function leaveEditor() {
    if (
      itemsRef.current.some(
        (item) =>
          item.ingestStatus === "ingesting" ||
          readIngestPrep(item).queueStatus === "queued",
      )
    ) {
      setFilter("all");
      setPage(0);
    }
    setOpen(false);
  }

  function saveMetadataAndClose() {
    const currentForm = formRef.current;
    const title = currentForm.displayTitle.trim();
    const current = editingRef.current;
    const dirty = formFingerprint(currentForm) !== savedFingerprintRef.current;
    const emptyNew =
      !current &&
      !title &&
      !geoPackage &&
      !currentForm.metadataNotes.trim() &&
      !currentForm.apiServiceUrl.trim();
    leaveEditor();
    setGeoPackage(null);
    setBusy(false);
    setBusyLabel(null);
    if (emptyNew) return;
    if (!title) {
      setError("Add A Unique Title");
      return;
    }
    if (titleAlreadyUsed(title, current?.id)) {
      setError("That Title Is Already In The Catalog");
      return;
    }
    if (dirty || !current) {
      void save(false, {
        skipIngest: true,
        skipStage: true,
        background: true,
      });
    }
  }

  async function runFieldsAi() {
    if (!editing?.id) return;
    const dictionary = form.fieldDictionary;
    setBusy(true);
    setBusyLabel("Running AI Fields…");
    setError(null);
    // Persist dictionary text first so re-runs use the latest paste.
    const saved = await save(false, { skipIngest: true, keepBusy: true });
    if (!saved) {
      setBusy(false);
      setBusyLabel(null);
      return;
    }
    const res = await fetch(`/api/admin/catalog/${saved.id}/ai/run-fields`, {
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
    await refresh();
  }

  async function ingestGeopackageFor(source: CatalogSource, file: File) {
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
        `/api/admin/catalog/${source.id}/ingest/geopackage`,
        { method: "POST", body: payload },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const latest = await fetchCatalogSource(source.id);
        if (latest && catalogIsIngestedLayer(latest)) {
          flash(
            catalogCoverageKind(latest) === "raster"
              ? "Ingest finished (raster coverage) — connection dropped before the UI got the reply."
              : `Ingest finished (${latest.featureCount.toLocaleString()} features) — connection dropped before the UI got the reply.`,
          );
          setEditing(latest);
          setGeoPackage(null);
          return;
        }
        if (latest?.ingestStatus === "ingesting") {
          setError(
            "Connection to the API dropped while ingest was still running. " +
              "Watch the Ingesting banner — Cancel only if it stays stuck with 0 features.",
          );
          return;
        }
        setError(formatApiDetail(data.detail, "Spatial File Ingest Failed"));
        return;
      }
      setEditing(data as CatalogSource);
      setGeoPackage(null);
      await refresh();
    } catch (err) {
      const latest = await fetchCatalogSource(source.id);
      if (latest && catalogIsIngestedLayer(latest)) {
        flash(
          catalogCoverageKind(latest) === "raster"
            ? "Ingest finished (raster coverage) — connection dropped before the UI got the reply."
            : `Ingest finished (${latest.featureCount.toLocaleString()} features) — connection dropped before the UI got the reply.`,
        );
        setEditing(latest);
        setGeoPackage(null);
        return;
      }
      if (latest?.ingestStatus === "ingesting") {
        setError(
          "Connection to the API dropped while ingest was still running. " +
            "Watch the Ingesting banner — Cancel only if it stays stuck with 0 features.",
        );
        return;
      }
      setError(
        formatApiDetail(
          err instanceof Error ? err.message : null,
          "Spatial File Ingest Failed",
        ),
      );
    }
  }

  async function fetchCatalogSource(
    id: string,
  ): Promise<CatalogSource | null> {
    const res = await fetch("/api/admin/catalog");
    if (!res.ok) return null;
    const data = (await res.json()) as CatalogSource[];
    if (!Array.isArray(data)) return null;
    setItems((prev) => mergeLocalDrafts(prev, data));
    return data.find((item) => item.id === id) || null;
  }

  function selectRow(
    id: string,
    mods: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean },
  ) {
    const orderedIds = filtered.map((item) => item.id);
    setSelected((prev) => {
      const next = applyListSelection(
        orderedIds,
        prev,
        id,
        mods,
        selectAnchorRef.current,
      );
      selectAnchorRef.current = next.anchorId;
      return next.selected;
    });
  }

  function toggleSelectAllFiltered() {
    const ids = paged.items.map((i) => i.id);
    const allSelected = ids.every((id) => selected.has(id));
    if (allSelected) {
      setSelected((prev) => {
        const next = new Set(prev);
        ids.forEach((id) => next.delete(id));
        return next;
      });
    } else {
      setSelected((prev) => {
        const next = new Set(prev);
        ids.forEach((id) => next.add(id));
        return next;
      });
    }
  }

  function requestRemove(source: CatalogSource) {
    setPopout(null);
    setError(null);
    setDeleteTargets([source]);
  }

  function requestRemoveSelected() {
    const rows = items.filter((item) => selected.has(item.id));
    if (!rows.length) return;
    setPopout(null);
    setError(null);
    setDeleteTargets(rows);
  }

  async function confirmRemove() {
    const targets = deleteTargets;
    if (!targets.length || deleting) return;
    setDeleting(true);
    setError(null);
    const removed: string[] = [];
    try {
      for (const target of targets) {
        const res = await fetch(`/api/admin/catalog/${target.id}`, {
          method: "DELETE",
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          setError(
            formatApiDetail(
              data.detail,
              `Could Not Delete "${target.displayTitle || "Source"}"`,
            ),
          );
          break;
        }
        removed.push(target.id);
      }
      if (removed.length) {
        setItems((prev) => prev.filter((item) => !removed.includes(item.id)));
        setSelected((prev) => {
          const next = new Set(prev);
          removed.forEach((id) => next.delete(id));
          return next;
        });
        if (editing && removed.includes(editing.id)) {
          setOpen(false);
          setEditing(null);
        }
      }
      if (removed.length === targets.length) {
        setDeleteTargets([]);
        flash(
          removed.length === 1
            ? `Deleted "${targets[0]?.displayTitle || "Source"}"`
            : `Deleted ${removed.length} sources`,
        );
      }
      await refresh();
    } catch {
      setError("Could Not Delete — network error.");
    } finally {
      setDeleting(false);
    }
  }

  async function cancelActiveIngest(sourceId?: string | null) {
    const id =
      sourceId ||
      ingestSourceIdRef.current ||
      items.find((item) => item.ingestStatus === "ingesting")?.id ||
      null;
    ingestAbortRef.current?.abort();
    ingestAbortRef.current = null;
    ingestSourceIdRef.current = null;
    const removeIds = id
      ? [id]
      : items
          .filter((item) => item.ingestStatus === "ingesting")
          .map((item) => item.id);
    if (removeIds.length) {
      for (const rid of removeIds) {
        markCatalogSourceCancelled(rid);
        ingestWatchRef.current.delete(rid);
      }
      setItems((prev) => prev.filter((item) => !removeIds.includes(item.id)));
    }
    if (editing && removeIds.includes(editing.id)) {
      setOpen(false);
      setEditing(null);
    }
    setBusy(false);
    setBusyLabel(null);
    setError(null);
    if (id) {
      void fetch(`/api/admin/catalog/${id}/ingest/cancel`, {
        method: "POST",
      }).catch(() => undefined);
    }
  }

  async function ingestApiFor(source: CatalogSource) {
    const controller = new AbortController();
    ingestAbortRef.current = controller;
    ingestSourceIdRef.current = source.id;
    setBusy(true);
    setBusyLabel(`Starting ingest for ${source.displayTitle}…`);
    setError(null);
    try {
      const res = await fetch(`/api/admin/catalog/${source.id}/ingest/api`, {
        method: "POST",
        signal: controller.signal,
      });
      const data = await res.json().catch(() => ({}));
      if (controller.signal.aborted) {
        return;
      }
      if (!res.ok) {
        setError(formatApiDetail(data.detail, "API Ingest Failed"));
        await refresh();
        return;
      }
      const saved = data as CatalogSource;
      if (saved.ingestStatus === "empty" && (saved.featureCount || 0) === 0) {
        // Cancel path returned an empty source.
        await refresh();
        return;
      }
      if (editing?.id === source.id) {
        setEditing(saved);
        setForm((prev) => {
          const next = catalogFormFromSource(saved);
          return {
            ...next,
            fields: prev.fields.length ? prev.fields : next.fields,
          };
        });
      }
      flash(
        `Ingested ${source.displayTitle || "Source"} · ${saved.featureCount?.toLocaleString?.() ?? "0"} features`,
      );
      await refresh();
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      setError("API Ingest Failed");
      await refresh();
    } finally {
      if (ingestAbortRef.current === controller) {
        ingestAbortRef.current = null;
      }
      if (ingestSourceIdRef.current === source.id) {
        ingestSourceIdRef.current = null;
      }
      setBusy(false);
      setBusyLabel(null);
    }
  }

  async function ingestApi() {
    if (!editing) {
      setError("Save The Source First, Then Pull From API.");
      return;
    }
    await ingestApiFor(editing);
  }

  async function onUpload(file: File | null) {
    if (!file) {
      setGeoPackage(null);
      return;
    }
    setGeoPackage(file);
    setError(null);
    const nextTitle = file.name.trim();
    setForm((prev) => {
      const current = prev.displayTitle.trim();
      const previousAuto = autoTitleRef.current;
      if (current && current !== previousAuto) return prev;
      autoTitleRef.current = nextTitle;
      return {
        ...prev,
        displayTitle: nextTitle,
        originalTitle:
          !prev.originalTitle.trim() || prev.originalTitle === previousAuto
            ? nextTitle
            : prev.originalTitle,
      };
    });
  }

  async function dismissSourceError(source: CatalogSource) {
    setError(null);
    const res = await fetch(`/api/admin/catalog/${source.id}/dismiss-error`, {
      method: "POST",
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(formatApiDetail(data.detail, "Could Not Dismiss Error"));
      return;
    }
    const next = data as CatalogSource;
    setItems((prev) => prev.map((i) => (i.id === next.id ? next : i)));
    if (editing?.id === next.id) setEditing(next);
    if (popout?.source.id === next.id) {
      setPopout((p) => (p ? { ...p, source: next } : null));
    }
  }

  async function onRowAction(action: CatalogRowAction) {
    if (!popout) return;
    const s = popout.source;
    switch (action) {
      case "details":
        openEdit(s, "details");
        break;
      case "remove":
        requestRemove(s);
        break;
    }
  }

  if (!foldersReady) {
    return (
      <div className="flex h-full min-h-0 flex-col">
        <HomeTableSpinner />
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Ribbon */}
      <div className="mb-2 flex flex-wrap items-start justify-between gap-2 border-b border-zinc-200 pb-2">
        <div>
          <p className="text-[12px] text-zinc-500">
            Data you can add to any project. New sources are ready to use once
            they finish loading.
          </p>
          {ingestingKey || queuedKey ? (
            <p className="mt-1.5 flex items-center gap-1.5 text-[12px] font-medium text-sky-800">
              <Loader2 className="size-3.5 shrink-0 animate-spin" />
              <span className="tabular-nums">
                {(() => {
                  const active = items.find(
                    (item) => item.ingestStatus === "ingesting",
                  );
                  const percent = active ? catalogIngestPercent(active) : null;
                  const n =
                    items.filter((item) => item.ingestStatus === "ingesting")
                      .length +
                    items.filter(
                      (item) =>
                        readIngestPrep(item).queueStatus === "queued",
                    ).length;
                  if (percent != null) {
                    return n > 1 ? `${percent}% · ${n} sources` : `${percent}%`;
                  }
                  return n > 1 ? `Ingesting · ${n} Sources` : "Ingesting…";
                })()}
              </span>
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <CatalogQueueButton
            visible={queueLive || addLocked}
            running={
              items.filter(
                (item) =>
                  item.ingestStatus === "ingesting" ||
                  item.ingestStatus === "queued",
              ).length
            }
            onClick={openBulkCreate}
          />
          <div className="inline-flex overflow-hidden rounded-md">
            <button
              type="button"
              onClick={openCreate}
              disabled={addLocked}
              className={`${CATALOG_BTN_ACCENT_COMPACT} !rounded-none !rounded-l-md disabled:cursor-not-allowed disabled:opacity-45`}
              title={addLocked ? CATALOG_QUEUE_LOCK_HINT : "Add One Source"}
            >
              <Plus className="h-3.5 w-3.5" />
              Single Source
            </button>
            <button
              type="button"
              onClick={openBulkCreate}
              disabled={addLocked}
              className={`${CATALOG_BTN_ACCENT_COMPACT} !rounded-none !rounded-r-md border-l border-white/25 disabled:cursor-not-allowed disabled:opacity-45`}
              title={addLocked ? CATALOG_QUEUE_LOCK_HINT : "Add Several Files or Links"}
            >
              Multiple Sources
            </button>
          </div>
          <button
            type="button"
            className={CATALOG_BTN_ICON}
            title="How Adding Data Works"
            aria-label="How Adding Data Works"
            onClick={() => setHelpOpen(true)}
          >
            <Info className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <CatalogListToolbar
        filters={listFilters}
        sort={sort}
        totalCount={items.length}
        filteredCount={filtered.length}
        onChange={setListFilters}
        onSortChange={setSort}
        onClear={() => setListFilters(DEFAULT_CATALOG_LIST_FILTERS)}
        page={paged.page}
        onPageChange={setPage}
        showDimensionFilter
        statusValue={filter}
        statusOptions={FILTERS}
        onStatusChange={(id) => {
          setFilter(id as FilterTab);
          setPage(0);
        }}
      />

      <div className="mb-2">
        <CatalogFolderBar
          folders={folders}
          totalCount={items.length}
          activeId={folderId}
          canManage
          busyId={folderBusyId}
          selectionActions={
            selected.size > 0 ? (
              <>
                <CatalogAddToFolderMenu
                  folders={folders}
                  selectedCount={selected.size}
                  disabled={busy || deleting || folderBusyId != null}
                  onAssign={assignToFolder}
                  onUnassign={unassignFromFolder}
                  onCreateAndAssign={createAndAssign}
                />
                <button
                  type="button"
                  title={
                    selected.size > 1 ? `Delete (${selected.size})` : "Delete"
                  }
                  aria-label={
                    selected.size > 1 ? `Delete (${selected.size})` : "Delete"
                  }
                  onClick={requestRemoveSelected}
                  className={FOLDER_ICON_BTN_DANGER}
                >
                  <Trash2 className="size-3.5" strokeWidth={1.75} />
                </button>
              </>
            ) : null
          }
          onSelect={(id) => {
            setFolderId(id);
            setPage(0);
          }}
          onCreate={createFolder}
          onRename={renameFolder}
          onDissolve={dissolveFolder}
          onArchive={archiveFolder}
        />
      </div>

      {toast && !open ? (
        <div className="pointer-events-none fixed top-16 left-1/2 z-[60] -translate-x-1/2 px-3">
          <p
            className={
              toast.toLowerCase().includes("stop") ||
              toast.toLowerCase().includes("cancel") ||
              toast.toLowerCase().includes("reset")
                ? "rounded-md border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-950 shadow-lg"
                : "rounded-md border border-zinc-200 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white shadow-lg"
            }
          >
            {toast}
          </p>
        </div>
      ) : null}
      {error && !open ? (
        <div className="mb-2 flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs text-red-700">
          <p className="min-w-0 flex-1">{error}</p>
          <button
            type="button"
            className="shrink-0 text-red-600/80 hover:text-red-950"
            aria-label="Dismiss error"
            onClick={() => setError(null)}
          >
            ×
          </button>
        </div>
      ) : null}

      {items.length === 0 ? (
        <div className="rounded-lg border border-dashed border-zinc-300 bg-white px-6 py-10 text-center text-sm text-zinc-500">
          No Sources Yet. Click{" "}
          <button
            type="button"
            className="font-medium text-[var(--accent)] hover:underline"
            onClick={openCreate}
          >
            Add Source
          </button>{" "}
          To Register A Catalog Layer.
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-hidden rounded-lg border border-zinc-200 bg-white">
          <div
            ref={tableScrollRef}
            onScroll={() => setPopout((cur) => (cur ? null : cur))}
            className="no-scrollbar h-full overflow-auto [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&::-webkit-scrollbar]:h-0 [&::-webkit-scrollbar]:w-0"
          >
            <table className="w-max min-w-full border-separate border-spacing-0 text-left text-xs">
              <thead className="text-zinc-500">
                <tr>
                  <th className="sticky top-0 left-0 z-30 w-10 min-w-10 border-b border-zinc-200 bg-zinc-50 px-2 py-2 text-center font-medium">
                    <input
                      type="checkbox"
                      className="mx-auto block"
                      checked={
                        paged.items.length > 0 &&
                        paged.items.every((i) => selected.has(i.id))
                      }
                      onChange={toggleSelectAllFiltered}
                      aria-label="Select All Filtered"
                    />
                  </th>
                  <th className="sticky top-0 z-20 min-w-[22rem] border-b border-zinc-200 bg-zinc-50 px-3 py-2 font-medium">
                    Source
                  </th>
                  <th className="sticky top-0 z-20 min-w-[10rem] border-b border-zinc-200 bg-zinc-50 px-3 py-2 font-medium whitespace-nowrap">
                    Folder
                  </th>
                  <th className="sticky top-0 z-20 min-w-[5.5rem] border-b border-zinc-200 bg-zinc-50 px-3 py-2 font-medium whitespace-nowrap">
                    Size
                  </th>
                  <th className="sticky top-0 z-20 min-w-[6rem] border-b border-zinc-200 bg-zinc-50 px-3 py-2 font-medium whitespace-nowrap">
                    Access
                  </th>
                  <th className="sticky top-0 z-20 min-w-[6rem] border-b border-zinc-200 bg-zinc-50 px-3 py-2 font-medium whitespace-nowrap">
                    Status
                  </th>
                  <th className="sticky top-0 z-20 min-w-[6rem] border-b border-zinc-200 bg-zinc-50 px-3 py-2 font-medium whitespace-nowrap">
                    Features
                  </th>
                  <th className="sticky top-0 z-20 min-w-[5rem] border-b border-zinc-200 bg-zinc-50 px-3 py-2 font-medium whitespace-nowrap">
                    Fields
                  </th>
                  <th className="sticky top-0 z-20 min-w-[7rem] border-b border-zinc-200 bg-zinc-50 px-3 py-2 font-medium whitespace-nowrap">
                    Updated
                  </th>
                </tr>
              </thead>
              <tbody>
                {paged.items.map((item) => {
                  const live = isLiveSource(item);
                  const due = updateDueChip(item);
                  const fieldsN = catalogFieldCount(item);
                  const picked = selected.has(item.id);
                  return (
                    <tr
                      key={item.id}
                      className={`group cursor-pointer border-b border-zinc-100 last:border-0 hover:bg-zinc-100 ${
                        picked ? "bg-zinc-50" : "bg-white"
                      }`}
                      onClick={(e) => {
                        const target = e.target as HTMLElement;
                        if (target.closest("input[type=checkbox]")) return;
                        if (e.shiftKey || e.ctrlKey || e.metaKey) {
                          selectRow(item.id, e);
                          return;
                        }
                        setPopout({
                          source: item,
                          rect: new DOMRect(e.clientX, e.clientY, 0, 0),
                        });
                      }}
                    >
                      <td
                        className={`sticky left-0 z-10 w-10 min-w-10 px-2 py-2.5 text-center group-hover:bg-zinc-100 ${
                          picked ? "bg-zinc-50" : "bg-white"
                        }`}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          className="mx-auto block"
                          checked={selected.has(item.id)}
                          onChange={() => {}}
                          onClick={(e) => {
                            e.stopPropagation();
                            selectRow(item.id, e);
                          }}
                          aria-label={`Select ${item.displayTitle || "Source"}`}
                        />
                      </td>
                      <td className="max-w-[28rem] px-3 py-2.5">
                        <p
                          className="truncate font-medium text-zinc-900"
                          title={item.displayTitle}
                        >
                          {item.displayTitle}
                        </p>
                        {live || due ? (
                          <p className="mt-0.5 flex flex-nowrap items-center gap-1 overflow-hidden text-[10px] text-zinc-400">
                            {live ? <LiveBadge /> : null}
                            {due ? (
                              <span className="shrink-0 rounded bg-amber-50 px-1 text-amber-800">
                                {due}
                              </span>
                            ) : null}
                          </p>
                        ) : null}
                      </td>
                      <td
                        className="max-w-[14rem] whitespace-nowrap px-3 py-2.5 text-zinc-600"
                        title={
                          catalogFolderPathLabel(folders, item.folderId || null) ||
                          "No Folder"
                        }
                      >
                        <span className="block truncate">
                          {catalogFolderPathLabel(folders, item.folderId || null) ||
                            "No Folder"}
                        </span>
                      </td>
                      <td
                        className="whitespace-nowrap px-3 py-2.5 tabular-nums text-zinc-700"
                        title={
                          typeof item.storageBytes === "number" &&
                          item.storageBytes > 0
                            ? `Stored · ${formatDataSize(item.storageBytes)}`
                            : typeof item.estimatedBytes === "number" &&
                                item.estimatedBytes > 0
                              ? `Estimated before ingest · ${formatDataSize(item.estimatedBytes)}`
                              : undefined
                        }
                      >
                        {catalogSourceSizeLabel(item)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-zinc-600">
                        {item.accessKind === "api" ? "API" : "File"}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-zinc-700">
                        {(() => {
                          const errMsg = catalogIngestErrorMessage(item);
                          const isErr = item.ingestStatus === "error";
                          const prep = readIngestPrep(item);
                          const running =
                            item.ingestStatus === "ingesting" ||
                            prep.queueStatus === "running";
                          const queued = prep.queueStatus === "queued";
                          const percent = catalogIngestPercent(item);
                          const label = running
                            ? percent != null
                              ? `${percent}%`
                              : "Ingesting…"
                            : queued
                              ? "Waiting"
                              : catalogIsIngestedLayer(item)
                                ? "Ready"
                                : isErr || prep.queueStatus === "error"
                                  ? "Error"
                                  : "—";
                          return (
                            <span
                              title={
                                (isErr || prep.queueStatus === "error") &&
                                (errMsg || prep.lastError?.message)
                                  ? errMsg || prep.lastError?.message
                                  : undefined
                              }
                              className={
                                running || queued
                                  ? "inline-flex items-center gap-1 font-medium text-sky-700"
                                  : catalogIsIngestedLayer(item)
                                    ? "font-medium text-emerald-700"
                                    : isErr || prep.queueStatus === "error"
                                      ? "cursor-help font-medium text-red-700 underline decoration-red-300 decoration-dotted underline-offset-2"
                                      : ""
                              }
                            >
                              {running || queued ? (
                                <Loader2 className="size-3 shrink-0 animate-spin" />
                              ) : null}
                              {label}
                            </span>
                          );
                        })()}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 tabular-nums text-zinc-700">
                        {catalogFeatureMeasureLabel(item)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 tabular-nums text-zinc-700">
                        {fieldsN > 0 ? fieldsN.toLocaleString() : "—"}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-zinc-500">
                        {formatDate(item.updatedAt)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {popout ? (
        <CatalogRowPopout
          source={popout.source}
          anchorRect={popout.rect}
          busy={busy}
          onClose={() => setPopout(null)}
          onAction={(a) => void onRowAction(a)}
        />
      ) : null}

      {queueMounted ? (
        <CatalogBulkAdd
          open={bulkOpen}
          busy={busy}
          error={error}
          existingTitles={catalogSuccessfulTitles(items)}
          existingPayloadHashes={catalogSuccessfulPayloadHashes(items)}
          foldersUrl="/api/admin/catalog/folders"
          defaultFolderId={folderId === "all" ? null : folderId}
          progressSources={items}
          uploadMaxBytes={SPATIAL_ADMIN_UPLOAD_MAX_BYTES}
          seed={queueSeed}
          onSessionChange={(session) => setQueueLive(session.active)}
          onClose={() => {
            setBulkOpen(false);
          }}
          onIngest={(rows) => ingestBulkRows(rows)}
          onClearError={() => setError(null)}
        />
      ) : null}

      {open ? (
        <CatalogSourceEditor
          editing={editing}
          form={form}
          tab={tab}
          busy={busy}
          busyLabel={busyLabel}
          error={error}
          toast={toast}
          uploadFileName={geoPackage?.name || null}
          uploadBytes={geoPackage?.size ?? null}
          onTab={setTab}
          onPatch={patch}
          onSetForm={setForm}
          onClose={() => {
            void saveMetadataAndClose();
          }}
          onSave={() => void commitEditor()}
          onRunFieldsAi={() => void runFieldsAi()}
          onIngestApi={() => void ingestApi()}
          onUpload={(f) => void onUpload(f)}
          onUploadError={(msg) => setError(msg)}
          onSplitLayers={(file, layers, pickedFolderId) => {
            setQueueSeed(
              previewSplitSeed(
                file,
                layers,
                pickedFolderId ?? (folderId === "all" ? null : folderId),
              ),
            );
            setOpen(false);
            setQueueMounted(true);
            setBulkOpen(true);
          }}
          foldersUrl="/api/admin/catalog/folders"
          defaultFolderId={folderId === "all" ? null : folderId}
          onFolderIdChange={(id) => {
            singleFolderRef.current = id;
          }}
          onCancelIngest={() => void cancelActiveIngest(editing?.id)}
          onDismissError={() => {
            const source = editing;
            setError(null);
            setBusy(false);
            setBusyLabel(null);
            leaveEditor();
            if (source) void dismissSourceError(source);
          }}
          onClearPageError={() => setError(null)}
        />
      ) : null}

      {helpOpen ? (
        <CatalogIngestHelp onClose={() => setHelpOpen(false)} />
      ) : null}

      <CatalogConfirmDialog
        open={deleteTargets.length > 0}
        title={
          deleteTargets.length > 1
            ? `Delete ${deleteTargets.length} Catalog Sources?`
            : "Delete This Catalog Source?"
        }
        message={
          deleteTargets.length > 1
            ? `${deleteTargets.length} sources will be removed from the catalog, including any ingested features. This cannot be undone.`
            : deleteTargets[0]
              ? `"${deleteTargets[0].displayTitle}" will be removed from the catalog, including any ingested features. This cannot be undone.`
              : undefined
        }
        confirmLabel="Delete"
        busy={deleting}
        busyLabel="Deleting…"
        onConfirm={() => void confirmRemove()}
        onCancel={() => {
          if (!deleting) setDeleteTargets([]);
        }}
      />

    </div>
  );
}
