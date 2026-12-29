"use client";

import {
  Check,
  CircleAlert,
  FolderPlus,
  GripVertical,
  Link2,
  ListTodo,
  Loader2,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

import {
  CATALOG_AREA_CLS,
  CATALOG_BTN_ACCENT,
  CATALOG_BTN_GHOST,
  CATALOG_INPUT_CLS,
} from "@/lib/catalog-form";
import { detectSpatialLink } from "@/lib/spatial-link";
import {
  catalogFolderPathLabel,
  fetchCatalogFolders,
  type CatalogFolder,
} from "@/lib/catalog-folders";
import {
  hashApiUrl,
  hashFileBytes,
  layerPayloadDigest,
} from "@/lib/catalog-payload-hash";
import {
  peekSpatialContainerLayers,
  type SpatialContainerLayer,
} from "@/lib/spatial-container-layers";
import { readApiDetail } from "@/lib/api-detail";
import { applyListSelection } from "@/lib/range-selection";
import {
  catalogIngestCueParts,
  catalogIngestErrorMessage,
  catalogIngestIsStopping,
  catalogSourceSizeLabel,
  catalogCoverageKind,
  catalogTypeLabel,
  formatDataSize,
  type CatalogSource,
} from "@/lib/catalog-types";
import {
  detectSpatialFileKind,
  prepareSpatialUploads,
  SPATIAL_UPLOAD_MAX_BYTES,
  splitSpatialUploadGroups,
  spatialUploadAccept,
  type SpatialCoverageKind,
  type SpatialFileKind,
} from "@/lib/spatial-upload";

export type BulkSourceDraft = {
  id: string;
  title: string;
  file: File | null;
  fileLabel: string;
  url: string;
  kind?: SpatialFileKind | "api";
  coverageKind?: SpatialCoverageKind | "image";
  bytes?: number;
  csvLatField?: string;
  csvLonField?: string;
  valid?: boolean;
  validError?: string;
  /** True while this row is still being peeked or hashed. */
  checking?: boolean;
  payloadHash?: string;
  /** Named layer inside a File Geodatabase or GeoPackage. */
  gdbLayer?: string;
  folderId?: string | null;
  sourceId?: string;
};

export type BulkQueueSeed = {
  id: string;
  rows: BulkSourceDraft[];
};

const FOLDER_SELECT_CLS =
  "h-7 min-w-0 max-w-full rounded-md bg-zinc-50 px-1.5 text-[11px] text-zinc-900 outline-none focus:bg-white focus:ring-1 focus:ring-[var(--accent-ring)]";

const ICON_BTN =
  "inline-flex size-8 items-center justify-center rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800 disabled:opacity-40";

const TEXT_BTN =
  "inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-medium text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 disabled:opacity-40";

const TABLE_SCROLL_CLS =
  "min-h-0 flex-1 overflow-auto [scrollbar-width:thin]";

export type BulkIngestResult = {
  created?: { id: string; title?: string }[];
  failed?: { title: string; detail: string }[];
};

export function CatalogQueueButton({
  visible,
  running = 0,
  onClick,
}: {
  visible: boolean;
  running?: number;
  onClick: () => void;
}) {
  if (!visible) return null;
  return (
    <button
      type="button"
      onClick={onClick}
      title="Queue"
      aria-label="Open queue"
      className="relative inline-flex size-8 items-center justify-center rounded-md text-zinc-600 hover:bg-zinc-100"
    >
      <ListTodo className="h-3.5 w-3.5" strokeWidth={1.75} />
      {running > 0 ? (
        <span className="absolute -top-0.5 -right-0.5 min-w-3.5 rounded-full bg-sky-600 px-1 text-center text-[9px] font-semibold text-white">
          {running}
        </span>
      ) : null}
    </button>
  );
}

function newDraft(partial?: Partial<BulkSourceDraft>): BulkSourceDraft {
  return {
    id:
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `row-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    title: "",
    file: null,
    fileLabel: "",
    url: "",
    folderId: null,
    ...partial,
  };
}

function newSeedId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `seed-${Date.now()}`;
}

/** Queue rows for a multi-layer file, before the payload hash finishes. */
export function previewSplitSeed(
  file: File,
  layers: SpatialContainerLayer[],
  folderId?: string | null,
): BulkQueueSeed {
  const kind = detectSpatialFileKind(file.name) || undefined;
  return {
    id: newSeedId(),
    rows: layers.map((layer) =>
      newDraft({
        title: splitLayerTitle(file.name, layer.name),
        file,
        fileLabel: file.name,
        kind,
        coverageKind: "vector",
        gdbLayer: layer.name,
        bytes: file.size,
        checking: true,
        valid: true,
        folderId: folderId ?? null,
      }),
    ),
  };
}

export async function seedForSplitLayers(
  file: File,
  layers: SpatialContainerLayer[],
  folderId?: string | null,
): Promise<BulkQueueSeed> {
  return {
    id: newSeedId(),
    rows: await draftsForSplitLayers(file, layers, folderId),
  };
}

export async function draftsForSplitLayers(
  file: File,
  layers: SpatialContainerLayer[],
  folderId?: string | null,
): Promise<BulkSourceDraft[]> {
  const digest = await hashFileBytes(file);
  const kind = detectSpatialFileKind(file.name) || undefined;
  const rows: BulkSourceDraft[] = [];
  for (const layer of layers) {
    rows.push(
      newDraft({
        title: splitLayerTitle(file.name, layer.name),
        file,
        fileLabel: file.name,
        kind,
        coverageKind: "vector",
        gdbLayer: layer.name,
        bytes: file.size,
        valid: true,
        payloadHash: await layerPayloadDigest(digest, layer.name),
        folderId: folderId ?? null,
      }),
    );
  }
  return rows;
}

function titleFromFileName(name: string): string {
  return (
    name
      .replace(/\.(gdb\.zip|zip|gpkg|geojson|json|csv)$/i, "")
      .replace(/[_-]+/g, " ")
      .trim() || name
  );
}

function splitLayerTitle(fileName: string, layerName: string): string {
  const fileTitle = titleFromFileName(fileName);
  const layerTitle = layerName.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
  if (!layerTitle || layerTitle.toLowerCase() === fileTitle.toLowerCase()) {
    return fileTitle;
  }
  return `${fileTitle} — ${layerTitle}`;
}

function titleFromLink(url: string): string {
  try {
    const parts = new URL(url).pathname.split("/").filter(Boolean);
    return parts.slice(-2).join("/") || url;
  } catch {
    return url;
  }
}

function linkTypeLabel(url: string): string {
  const found = detectSpatialLink(url);
  return found.ok ? found.label : "Link";
}

function draftFromLink(url: string): BulkSourceDraft {
  const found = detectSpatialLink(url);
  const err = found.ok
    ? found.ingestable
      ? null
      : found.message
    : found.message;
  return newDraft({
    title: titleFromLink(url),
    url,
    kind: "api",
    coverageKind:
      found.coverage === "raster"
        ? "raster"
        : found.coverage === "image"
          ? "image"
          : undefined,
    valid: err === null,
    validError: err || undefined,
  });
}

function draftSize(row: BulkSourceDraft): number {
  if (typeof row.bytes === "number" && row.bytes >= 0) return row.bytes;
  if (row.file) return row.file.size;
  return Number.MAX_SAFE_INTEGER;
}

export function sortBulkDraftsBySize(rows: BulkSourceDraft[]): BulkSourceDraft[] {
  return [...rows].sort((a, b) => {
    const delta = draftSize(a) - draftSize(b);
    if (delta !== 0) return delta;
    return a.title.localeCompare(b.title);
  });
}

function ingestPrepField(
  source: CatalogSource | null | undefined,
  key: "pendingUploadName" | "pendingUploadBytes",
): unknown {
  const prep = source?.document?.ingestPrep;
  if (!prep || typeof prep !== "object" || Array.isArray(prep)) return undefined;
  return (prep as Record<string, unknown>)[key];
}

function isRasterDraft(row: BulkSourceDraft, live?: CatalogSource | null): boolean {
  if (row.kind === "geotiff" || row.coverageKind === "raster") return true;
  if (live && catalogCoverageKind(live) === "raster") return true;
  const err = row.validError || (live ? catalogIngestErrorMessage(live) : "");
  return Boolean(err && err.includes("Raster Catalog Ingest Is Not Live"));
}

function typeHint(row: BulkSourceDraft, live?: CatalogSource | null): string {
  const label = typeLabel(row, live);
  if (label === "Vector") {
    return "Vector — points, lines, or polygons. The shape shows after ingest.";
  }
  if (label === "Raster") {
    return "Raster — a grid. Not points, lines, or polygons.";
  }
  if (label === "Image") {
    return "Image — a georeferenced picture. It draws on the map and can fade.";
  }
  return label;
}

function typeLabel(row: BulkSourceDraft, live?: CatalogSource | null): string {
  if (row.checking && !row.kind) return "—";
  if (live && catalogCoverageKind(live) === "image") return "Image";
  if (isRasterDraft(row, live)) return "Raster";
  if (row.coverageKind === "image") return "Image";
  if (live) {
    const fromLive = catalogTypeLabel(live);
    if (fromLive && fromLive !== "—") return fromLive;
  }
  if (row.kind === "api" || live?.accessKind === "api" || (!row.file && row.url.trim())) {
    if (row.url.trim() || live?.apiServiceUrl) {
      return linkTypeLabel(row.url || live?.apiServiceUrl || "");
    }
  }
  if (row.kind === "csv") return "CSV Points";
  if (row.kind === "geotiff") return "Raster";
  return "Vector";
}

function queueSizeLabel(row: BulkSourceDraft, live?: CatalogSource | null): string {
  // Layers inside one FileGDB or GeoPackage share that file. There is no
  // separate byte size per layer, so the shared total is not shown on each row.
  if (row.gdbLayer) return "—";
  if (live) {
    const fromSource = catalogSourceSizeLabel(live);
    if (fromSource !== "—") return fromSource;
  }
  const pending = ingestPrepField(live, "pendingUploadBytes");
  const bytes =
    row.file?.size ??
    (typeof row.bytes === "number" ? row.bytes : null) ??
    (typeof pending === "number" ? pending : null);
  if (bytes != null && bytes > 0 && bytes < Number.MAX_SAFE_INTEGER) {
    return formatDataSize(bytes);
  }
  return "—";
}

function rowIsReady(row: BulkSourceDraft): boolean {
  if (row.checking) return false;
  if (row.sourceId) return true;
  if (!row.title.trim()) return false;
  if (row.valid === false) return false;
  if (row.file) return true;
  const found = detectSpatialLink(row.url);
  return found.ok && found.ingestable;
}

function yieldToUi(): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, 0);
  });
}

function groupBytes(group: File[]): number {
  return group.reduce((sum, file) => sum + file.size, 0);
}

function draftWhileChecking(
  group: File[],
  folderId: string | null,
): BulkSourceDraft {
  const name = group.length === 1 ? group[0]!.name : "File Geodatabase";
  return newDraft({
    title: titleFromFileName(name),
    file: null,
    fileLabel: name,
    url: "",
    bytes: groupBytes(group),
    folderId,
    checking: true,
  });
}

function rowIsPending(row: BulkSourceDraft): boolean {
  return !row.sourceId && rowIsReady(row);
}

function draftFromSource(source: CatalogSource): BulkSourceDraft {
  const err = catalogIngestErrorMessage(source);
  const pendingName = String(ingestPrepField(source, "pendingUploadName") || "");
  const pendingBytes = ingestPrepField(source, "pendingUploadBytes");
  const fileLabel = pendingName || source.displayTitle;
  const kind =
    source.accessKind === "api"
      ? "api"
      : detectSpatialFileKind(fileLabel) || undefined;
  return newDraft({
    title: source.displayTitle,
    file: null,
    fileLabel,
    url: source.apiServiceUrl || "",
    kind,
    coverageKind: catalogCoverageKind(source),
    bytes:
      (typeof pendingBytes === "number" ? pendingBytes : undefined) ??
      source.storageBytes ??
      source.estimatedBytes ??
      undefined,
    valid: source.ingestStatus !== "error",
    validError: err || undefined,
    folderId: source.folderId || null,
    sourceId: source.id,
  });
}

function progressByTitlePreferActive(
  sources: CatalogSource[],
): Map<string, CatalogSource> {
  const rank = (source: CatalogSource) => {
    if (source.ingestStatus === "ingesting") return 4;
    if (source.ingestStatus === "queued") return 3;
    if (source.ingestStatus === "error") return 2;
    if (source.ingestStatus === "ingested") return 1;
    return 0;
  };
  const ordered = [...sources].sort((a, b) => rank(a) - rank(b));
  const byTitle = new Map<string, CatalogSource>();
  for (const source of ordered) {
    const title = source.displayTitle.trim().toLowerCase();
    if (title) byTitle.set(title, source);
  }
  return byTitle;
}

function sourceForRow(
  row: BulkSourceDraft,
  byId: Map<string, CatalogSource>,
  byTitle: Map<string, CatalogSource>,
): CatalogSource | null {
  if (row.sourceId && byId.has(row.sourceId)) {
    return byId.get(row.sourceId) || null;
  }
  const title = row.title.trim().toLowerCase();
  return title ? byTitle.get(title) || null : null;
}

function liveIngestSources(sources: CatalogSource[]): CatalogSource[] {
  return sources.filter((source) => {
    const status = source.ingestStatus;
    return (
      status === "ingesting" ||
      status === "queued" ||
      catalogIngestIsStopping(source)
    );
  });
}

function liveFolderOptions(folders: CatalogFolder[]) {
  return folders
    .filter((folder) => !folder.archivedAt)
    .map((folder) => ({
      id: folder.id,
      label: catalogFolderPathLabel(folders, folder.id) || folder.name,
    }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

export function CatalogBulkAdd({
  busy,
  error,
  existingTitles,
  existingPayloadHashes = [],
  foldersUrl,
  defaultFolderId = null,
  open = true,
  progressSources = [],
  uploadMaxBytes = SPATIAL_UPLOAD_MAX_BYTES,
  onClose,
  onIngest,
  onClearError,
  onSessionChange,
  onRefreshSource,
  refreshingSourceId = null,
  refreshNotes = {},
  seed = null,
  zClass = "z-[70]",
}: {
  busy: boolean;
  error: string | null;
  existingTitles: string[];
  existingPayloadHashes?: string[];
  foldersUrl?: string;
  defaultFolderId?: string | null;
  open?: boolean;
  progressSources?: CatalogSource[];
  /** Admin Catalog passes the 3 GiB ceiling. Other surfaces stay at 1 GiB. */
  uploadMaxBytes?: number;
  onClose: () => void;
  onIngest: (rows: BulkSourceDraft[]) => void | Promise<BulkIngestResult | void>;
  onClearError?: () => void;
  onSessionChange?: (session: { active: boolean }) => void;
  onRefreshSource?: (sourceId: string) => void;
  refreshingSourceId?: string | null;
  refreshNotes?: Record<string, string>;
  /** Rows from a single-source file that held several layers. */
  seed?: BulkQueueSeed | null;
  zClass?: string;
}) {
  const titleId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const changeInputRef = useRef<HTMLInputElement>(null);
  const changeRowIdRef = useRef<string | null>(null);
  const dragIdRef = useRef<string | null>(null);
  const selectAnchorRef = useRef<string | null>(null);
  const newFolderInputRef = useRef<HTMLInputElement>(null);
  const selectAllRef = useRef<HTMLInputElement>(null);
  const startingFolder =
    defaultFolderId && defaultFolderId !== "all" ? defaultFolderId : null;
  const [rows, setRows] = useState<BulkSourceDraft[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [folders, setFolders] = useState<CatalogFolder[]>([]);
  const [queueFolderId, setQueueFolderId] = useState<string | null>(
    startingFolder,
  );
  const [linkDraft, setLinkDraft] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [prepareCue, setPrepareCue] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const appliedSeedRef = useRef<string | null>(null);
  const [editingUrlId, setEditingUrlId] = useState<string | null>(null);
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [workCue, setWorkCue] = useState<string | null>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!seed || appliedSeedRef.current === seed.id) return;
    const seedId = seed.id;
    const nextRows = seed.rows;
    let cancelled = false;
    const handle = window.setTimeout(() => {
      if (cancelled) return;
      appliedSeedRef.current = seedId;
      setRows(nextRows);
      setSelectedIds(new Set(nextRows.map((row) => row.id)));
      setLocalError(null);
      const needsHash = nextRows.filter(
        (row) => row.checking && row.file && row.gdbLayer,
      );
      if (!needsHash.length) return;
      void (async () => {
        try {
          const byFile = new Map<File, string>();
          for (const row of needsHash) {
            if (!row.file || byFile.has(row.file)) continue;
            byFile.set(row.file, await hashFileBytes(row.file));
          }
          if (cancelled) return;
          const hashed = new Map<string, Partial<BulkSourceDraft>>();
          for (const row of needsHash) {
            const digest = row.file ? byFile.get(row.file) : undefined;
            hashed.set(row.id, {
              checking: false,
              valid: Boolean(digest),
              payloadHash:
                digest && row.gdbLayer
                  ? await layerPayloadDigest(digest, row.gdbLayer)
                  : undefined,
              validError: digest ? undefined : "Could Not Read That File",
            });
          }
          if (cancelled) return;
          setRows((prev) =>
            prev.map((row) => {
              const patch = hashed.get(row.id);
              return patch ? { ...row, ...patch } : row;
            }),
          );
        } catch (err) {
          if (cancelled) return;
          const detail =
            err instanceof Error ? err.message : "Could Not Read That File";
          const pending = new Set(needsHash.map((row) => row.id));
          setRows((prev) =>
            prev.map((row) =>
              pending.has(row.id)
                ? { ...row, checking: false, valid: false, validError: detail }
                : row,
            ),
          );
        }
      })();
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(handle);
    };
  }, [seed]);

  const statusError = localError || error;
  const folderChoices = liveFolderOptions(folders);
  const allSelected = rows.length > 0 && selectedIds.size === rows.length;
  const someSelected = selectedIds.size > 0 && !allSelected;
  const progressById = new Map(progressSources.map((source) => [source.id, source]));
  const progressByTitle = progressByTitlePreferActive(progressSources);
  const pendingRows = rows.filter(rowIsPending);
  const sessionActive = rows.length > 0;
  const stoppingLive = progressSources.some(catalogIngestIsStopping);
  const ingestingLive = progressSources.some(
    (source) => source.ingestStatus === "ingesting",
  );
  const queuedLive = progressSources.some(
    (source) => source.ingestStatus === "queued",
  );
  const queueActive = ingestingLive || queuedLive || stoppingLive;
  const watchMode = busy || queueActive;
  const hadQueueRef = useRef(false);
  const visibleRows =
    watchMode && !busy
      ? rows.filter((row) => {
          const live = sourceForRow(row, progressById, progressByTitle);
          return Boolean(row.sourceId || live);
        })
      : rows;
  const liveCue = watchMode ? null : workCue;

  useEffect(() => {
    if (!watchMode) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [watchMode]);

  useEffect(() => {
    if (!foldersUrl) return;
    let cancelled = false;
    const id = window.setTimeout(() => {
      void fetchCatalogFolders(foldersUrl).then((next) => {
        if (!cancelled) setFolders(next);
      });
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
  }, [foldersUrl]);

  useEffect(() => {
    if (!newFolderOpen) return;
    const id = window.setTimeout(() => newFolderInputRef.current?.focus(), 0);
    return () => window.clearTimeout(id);
  }, [newFolderOpen]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      if (selectAllRef.current) {
        selectAllRef.current.indeterminate = someSelected;
      }
    }, 0);
    return () => window.clearTimeout(id);
  }, [someSelected]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      onSessionChange?.({ active: sessionActive });
    }, 0);
    return () => window.clearTimeout(id);
  }, [sessionActive, onSessionChange]);

  const rowsRef = useRef(rows);
  useEffect(() => {
    rowsRef.current = rows;
  }, [rows]);

  function closePane() {
    setWorkCue(null);
    onClose();
  }

  useEffect(() => {
    if (queueActive || busy) {
      hadQueueRef.current = true;
      return;
    }
    if (!hadQueueRef.current) return;
    hadQueueRef.current = false;
    const current = rowsRef.current;
    const failed = current.some((row) => {
      if (row.validError) return true;
      if (!row.sourceId) return false;
      const live = sourceForRow(row, progressById, progressByTitle);
      return !live || live.ingestStatus === "error";
    });
    if (failed) {
      const failId = window.setTimeout(() => {
        setWorkCue(null);
        setRows((prev) =>
          prev.map((row) => {
            if (row.validError) return row;
            if (!row.sourceId) return row;
            const live = sourceForRow(row, progressById, progressByTitle);
            if (live && live.ingestStatus !== "error") return row;
            const detail =
              (live && catalogIngestErrorMessage(live)) ||
              (isRasterDraft(row, live)
                ? "Ingest Failed. This Raster Could Not Be Opened."
                : "Ingest Failed. This File Did Not Load Vector Features.");
            return {
              ...row,
              valid: false,
              validError: detail,
              sourceId: undefined,
            };
          }),
        );
      }, 0);
      return () => window.clearTimeout(failId);
    }
    const id = window.setTimeout(() => {
      setRows([]);
      setSelectedIds(new Set());
      setLocalError(null);
      setLinkDraft("");
      setWorkCue(null);
      if (open) onClose();
    }, 800);
    return () => window.clearTimeout(id);
  }, [open, queueActive, busy, onClose, progressSources]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closePane();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    const live = liveIngestSources(progressSources);
    if (!live.length) return;
    const id = window.setTimeout(() => {
      setRows((prev) => {
        const haveIds = new Set(
          prev.map((row) => row.sourceId).filter((value): value is string => Boolean(value)),
        );
        const haveTitles = new Set(
          prev.map((row) => row.title.trim().toLowerCase()).filter(Boolean),
        );
        const extra = live.filter((source) => {
          if (haveIds.has(source.id)) return false;
          return !haveTitles.has(source.displayTitle.trim().toLowerCase());
        });
        if (!extra.length) return prev;
        return [...prev, ...extra.map(draftFromSource)];
      });
    }, 0);
    return () => window.clearTimeout(id);
  }, [open, progressSources]);

  function applyFolder(ids: Set<string> | string[], folderId: string | null) {
    const wanted = ids instanceof Set ? ids : new Set(ids);
    setQueueFolderId(folderId);
    setRows((prev) =>
      prev.map((row) => (wanted.has(row.id) ? { ...row, folderId } : row)),
    );
  }

  async function createFolderNamed(name: string): Promise<string | null> {
    const trimmed = name.trim();
    if (!trimmed || !foldersUrl) return null;
    setCreatingFolder(true);
    try {
      const res = await fetch(foldersUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmed, parentId: null }),
      });
      const created = (await res.json().catch(() => null)) as CatalogFolder | null;
      if (!res.ok || !created?.id) {
        setLocalError(readApiDetail(created, "Could Not Create That Folder"));
        if (foldersUrl) {
          const next = await fetchCatalogFolders(foldersUrl);
          setFolders(next);
        }
        return null;
      }
      setFolders((prev) =>
        prev.some((folder) => folder.id === created.id)
          ? prev
          : [...prev, created],
      );
      return created.id;
    } finally {
      setCreatingFolder(false);
    }
  }

  async function submitNewFolder() {
    const id = await createFolderNamed(newFolderName);
    if (!id) return;
    const targets =
      selectedIds.size > 0 ? selectedIds : new Set(rows.map((row) => row.id));
    applyFolder(targets, id);
    setNewFolderName("");
    setNewFolderOpen(false);
  }

  async function addFiles(list: FileList | File[] | null) {
    if (watchMode) return;
    if (!list || list.length === 0) return;
    const groups = splitSpatialUploadGroups(Array.from(list)).sort((a, b) => {
      const delta = groupBytes(a) - groupBytes(b);
      if (delta !== 0) return delta;
      return (a[0]?.name || "").localeCompare(b[0]?.name || "");
    });
    if (!groups.length) {
      setLocalError("Drop GeoJSON, GeoPackage, Shapefile ZIP, FileGDB, Or CSV");
      return;
    }
    const drafts = groups.map((group) => draftWhileChecking(group, queueFolderId));
    const seen = new Set(
      [...existingPayloadHashes, ...rows.map((row) => row.payloadHash || "")].filter(
        Boolean,
      ),
    );
    setPreparing(true);
    setPrepareCue(`Checking 1 Of ${groups.length}`);
    setLocalError(null);
    onClearError?.();
    setRows((prev) => sortBulkDraftsBySize([...prev, ...drafts]));
    setSelectedIds((prev) => {
      const selected = new Set(prev);
      for (const row of drafts) selected.add(row.id);
      return selected;
    });
    const failures: string[] = [];
    try {
      await yieldToUi();
      for (let index = 0; index < groups.length; index += 1) {
        const group = groups[index]!;
        const draft = drafts[index]!;
        setPrepareCue(`Checking ${index + 1} Of ${groups.length}`);
        try {
          const { uploads, failed } = await prepareSpatialUploads(
            group,
            uploadMaxBytes,
            { deepCoverage: false },
          );
          const upload = uploads[0];
          const fail = failed[0];
          if (!upload) {
            const detail = fail?.detail || "Could Not Validate That File";
            failures.push(detail);
            patchRow(draft.id, {
              title: titleFromFileName(fail?.name || draft.title),
              file: fail?.file || null,
              fileLabel: fail?.name || draft.fileLabel,
              kind: fail?.file
                ? detectSpatialFileKind(fail.file.name) || undefined
                : undefined,
              bytes: fail?.file?.size ?? draft.bytes,
              checking: false,
              valid: false,
              validError: detail,
            });
            continue;
          }
          patchRow(draft.id, {
            file: upload.file,
            fileLabel: upload.label,
            kind: upload.kind,
            coverageKind: upload.coverageKind,
            bytes: upload.file.size,
            csvLatField: upload.csv?.suggestedLat || "",
            csvLonField: upload.csv?.suggestedLon || "",
          });
          await yieldToUi();
          const digest = await hashFileBytes(upload.file);
          const layers =
            upload.kind === "filegdb" || upload.kind === "geopackage"
              ? await peekSpatialContainerLayers(upload.file)
              : [];
          if (layers.length > 1) {
            const expanded = await draftsForSplitLayers(
              upload.file,
              layers,
              draft.folderId,
            );
            let blocked = 0;
            const kept = expanded.map((row) => {
              const duplicate = seen.has(row.payloadHash || "");
              if (duplicate) {
                blocked += 1;
                return {
                  ...row,
                  id: row.id,
                  valid: false,
                  validError: "That Layer Is Already In This Catalog",
                };
              }
              if (row.payloadHash) seen.add(row.payloadHash);
              return row;
            });
            if (kept.length) kept[0] = { ...kept[0], id: draft.id };
            setRows((prev) =>
              sortBulkDraftsBySize([
                ...prev.filter((row) => row.id !== draft.id),
                ...kept,
              ]),
            );
            setSelectedIds((prev) => {
              const selected = new Set(prev);
              for (const row of kept) selected.add(row.id);
              return selected;
            });
            if (blocked) {
              failures.push(
                blocked === 1
                  ? "One Layer Is Already In This Catalog"
                  : `${blocked} Layers Are Already In This Catalog`,
              );
            }
            continue;
          }
          const duplicate = seen.has(digest);
          if (!duplicate) seen.add(digest);
          if (duplicate) failures.push("That File Is Already In This Catalog");
          setRows((prev) =>
            prev.map((row) => {
              if (row.id !== draft.id) return row;
              return {
                ...row,
                file: upload.file,
                fileLabel: upload.label,
                kind: upload.kind,
                coverageKind: upload.coverageKind,
                bytes: upload.file.size,
                csvLatField: upload.csv?.suggestedLat || "",
                csvLonField: upload.csv?.suggestedLon || "",
                payloadHash: digest,
                checking: false,
                valid: !duplicate,
                validError: duplicate
                  ? "That File Is Already In This Catalog"
                  : undefined,
              };
            }),
          );
        } catch (err) {
          const detail =
            err instanceof Error ? err.message : "Could Not Read That File";
          failures.push(detail);
          patchRow(draft.id, {
            checking: false,
            valid: false,
            validError: detail,
          });
        }
      }
      if (failures.length) {
        setLocalError(
          failures.length === 1
            ? failures[0] || "One File Could Not Be Validated"
            : `${failures.length} Files Could Not Be Validated`,
        );
      }
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : "Could Not Read Those Files",
      );
    } finally {
      setPreparing(false);
      setPrepareCue(null);
    }
  }

  async function addLinks() {
    if (watchMode) return;
    const lines = linkDraft
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    if (!lines.length) {
      setLocalError("Paste A Layer Link First");
      return;
    }
    const seen = new Set(
      [...existingPayloadHashes, ...rows.map((row) => row.payloadHash || "")].filter(
        Boolean,
      ),
    );
    const next: BulkSourceDraft[] = [];
    for (const line of lines) {
      const draft = { ...draftFromLink(line), folderId: queueFolderId };
      if (draft.valid === false) {
        next.push(draft);
        continue;
      }
      try {
        const digest = await hashApiUrl(line);
        if (seen.has(digest)) {
          next.push({
            ...draft,
            payloadHash: digest,
            valid: false,
            validError: "That Layer Link Is Already In This Catalog",
          });
          continue;
        }
        seen.add(digest);
        next.push({ ...draft, payloadHash: digest });
      } catch {
        next.push({
          ...draft,
          valid: false,
          validError: "That Link Could Not Be Validated",
        });
      }
    }
    const invalid = next.filter((row) => row.valid === false);
    setRows((prev) => sortBulkDraftsBySize([...prev, ...next]));
    setSelectedIds((prev) => {
      const selected = new Set(prev);
      for (const row of next) selected.add(row.id);
      return selected;
    });
    setLinkDraft("");
    if (invalid.length) {
      setLocalError(
        invalid.length === 1
          ? invalid[0]?.validError || "That Link Could Not Be Validated"
          : `${invalid.length} Links Could Not Be Validated`,
      );
      return;
    }
    setLocalError(null);
    onClearError?.();
  }

  function patchRow(id: string, patch: Partial<BulkSourceDraft>) {
    setRows((prev) =>
      prev.map((row) => (row.id === id ? { ...row, ...patch } : row)),
    );
  }

  function removeRow(id: string) {
    setRows((prev) => prev.filter((row) => row.id !== id));
    setSelectedIds((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }

  function removeSelected() {
    if (selectedIds.size === 0) return;
    setRows((prev) => prev.filter((row) => !selectedIds.has(row.id)));
    setSelectedIds(new Set());
  }

  function toggleSelected(
    id: string,
    mods: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean },
  ) {
    const orderedIds = visibleRows.map((row) => row.id);
    setSelectedIds((prev) => {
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

  function toggleSelectAll() {
    if (allSelected) {
      setSelectedIds(new Set());
      return;
    }
    setSelectedIds(new Set(rows.map((row) => row.id)));
  }

  function moveRow(fromId: string, toId: string) {
    if (fromId === toId) return;
    setRows((prev) => {
      const from = prev.findIndex((row) => row.id === fromId);
      const to = prev.findIndex((row) => row.id === toId);
      if (from < 0 || to < 0) return prev;
      const next = [...prev];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item);
      return next;
    });
  }

  async function replaceRowFile(id: string, list: FileList | null) {
    if (!list || list.length === 0) return;
    setPreparing(true);
    setLocalError(null);
    try {
      const { uploads, failed } = await prepareSpatialUploads(list, uploadMaxBytes);
      const upload = uploads[0];
      if (!upload) {
        const fail = failed[0];
        patchRow(id, {
          title: titleFromFileName(fail?.name || "source"),
          file: fail?.file || null,
          fileLabel: fail?.name || "",
          url: "",
          kind: fail?.file
            ? detectSpatialFileKind(fail.file.name) || undefined
            : undefined,
          bytes: fail?.file?.size,
          csvLatField: "",
          csvLonField: "",
          valid: false,
          validError:
            fail?.detail ||
            "Drop GeoJSON, GeoPackage, Shapefile ZIP, FileGDB, Or CSV",
        });
        setLocalError(fail?.detail || "Could Not Validate That File");
        return;
      }
      const digest = await hashFileBytes(upload.file);
      const duplicate =
        existingPayloadHashes.includes(digest) ||
        rows.some((row) => row.id !== id && row.payloadHash === digest);
      patchRow(id, {
        title: titleFromFileName(upload.file.name),
        file: upload.file,
        fileLabel: upload.label,
        url: "",
        kind: upload.kind,
        coverageKind: upload.coverageKind,
        bytes: upload.file.size,
        csvLatField: upload.csv?.suggestedLat || "",
        csvLonField: upload.csv?.suggestedLon || "",
        payloadHash: digest,
        valid: !duplicate,
        validError: duplicate
          ? "That File Is Already In This Catalog"
          : undefined,
      });
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : "Could Not Read That File",
      );
    } finally {
      setPreparing(false);
    }
  }

  async function handleIngest() {
    if (watchMode) return;
    const pending = rows.filter(rowIsPending);
    if (!pending.length) {
      setLocalError("Drop Files Or Paste Links First");
      return;
    }
    const titles = new Set<string>();
    const taken = new Set(existingTitles.map((t) => t.trim().toLowerCase()));
    for (const row of pending) {
      const title = row.title.trim();
      if (!title) {
        setLocalError("Every Source Needs A Title");
        return;
      }
      const key = title.toLowerCase();
      if (titles.has(key) || taken.has(key)) {
        setLocalError(`That Title Is Already Used: ${title}`);
        return;
      }
      titles.add(key);
      if (!rowIsReady(row)) {
        setLocalError(
          row.validError
            ? `${title}: ${row.validError}`
            : `“${title}” Is Not Validated`,
        );
        return;
      }
    }
    setLocalError(null);
    if (pending.some((row) => (row.bytes || 0) >= 10 * 1024 * 1024)) {
      setWorkCue(
        "Those Files Are Large. Ingest Can Take Several Minutes. Watch Percent Here or on the Catalog Strip — Don't Start or Cancel Extra Jobs Unless One Is Stuck.",
      );
    }
    const result = await Promise.resolve(onIngest(pending));
    if (!result) return;
    const created = result.created || [];
    const failed = result.failed || [];
    if (failed.length && created.length === 0) {
      setWorkCue(null);
    }
    if (created.length > 0) {
      setRows((prev) =>
        prev.map((row) => {
          const title = row.title.trim().toLowerCase();
          const hit = created.find(
            (item) => (item.title || "").trim().toLowerCase() === title,
          );
          if (hit) return { ...row, sourceId: hit.id };
          return row;
        }),
      );
      closePane();
      return;
    }
    setRows((prev) =>
      prev.map((row) => {
        const title = row.title.trim().toLowerCase();
        const hit = created.find(
          (item) => (item.title || "").trim().toLowerCase() === title,
        );
        if (hit) return { ...row, sourceId: hit.id };
        const miss = failed.find(
          (item) => item.title.trim().toLowerCase() === title,
        );
        if (miss) {
          return { ...row, valid: false, validError: miss.detail };
        }
        return row;
      }),
    );
  }

  if (!open) return null;

  return createPortal(
    <div className={`fixed inset-0 ${zClass} flex items-center justify-center p-3 sm:p-5`}>
      <button
        type="button"
        aria-label="Close"
        className="absolute inset-0 bg-zinc-900/30 backdrop-blur-[1px]"
        onClick={closePane}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative flex h-[min(88vh,640px)] w-[min(96vw,64rem)] flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-xl"
      >
        <header className="flex items-center justify-between gap-3 border-b border-zinc-100 px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <h2
              id={titleId}
              className="truncate text-base font-semibold text-zinc-950"
            >
              {watchMode ? "Ingest Running" : "Queue"}
            </h2>
          </div>
          <button
            type="button"
            onClick={closePane}
            className={ICON_BTN}
            aria-label="Close"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </header>

        {statusError ? (
          <div className="border-b border-red-100 bg-red-50 px-4 py-2 sm:px-5">
            <p className="text-xs text-red-800">{statusError}</p>
          </div>
        ) : liveCue ? (
          <div className="border-b border-sky-100 bg-sky-50 px-4 py-2 sm:px-5">
            <p className="text-xs text-sky-950">{liveCue}</p>
          </div>
        ) : null}

        <div className="flex min-h-0 flex-1 flex-col px-4 py-3 sm:px-5">
          {watchMode ? null : (
          <div
            className={
              rows.length > 0
                ? "flex shrink-0 flex-col items-start gap-2"
                : "flex shrink-0 flex-col items-center gap-2"
            }
          >
            {rows.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  className={TEXT_BTN}
                  disabled={preparing || busy}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload className="size-3.5" />
                  {preparing ? prepareCue || "Checking…" : "Add Files"}
                </button>
                {linkOpen ? null : (
                  <button
                    type="button"
                    className={TEXT_BTN}
                    disabled={busy || preparing}
                    onClick={() => setLinkOpen(true)}
                  >
                    <Link2 className="size-3.5" />
                    Add Layer Link
                  </button>
                )}
              </div>
            ) : (
            <button
              type="button"
              disabled={preparing || busy}
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                void addFiles(e.dataTransfer.files);
              }}
              className={`flex min-h-[5.5rem] w-full max-w-sm flex-col items-center justify-center rounded-xl border border-dashed px-4 py-4 text-center ${
                dragOver
                  ? "border-zinc-900 bg-zinc-50"
                  : "border-zinc-300 bg-zinc-50/60"
              } ${preparing || busy ? "opacity-60" : ""}`}
            >
              <Upload className="mb-2 h-5 w-5 text-zinc-500" />
              <p className="text-sm font-medium text-zinc-900">
                {preparing ? prepareCue || "Checking…" : "Drop Files"}
              </p>
            </button>
            )}
            {linkOpen ? (
              <div className="w-full max-w-sm rounded-xl bg-zinc-50/70 px-3 py-3">
                <label className="block text-[11px] font-medium text-zinc-600">
                  <span className="inline-flex items-center gap-1">
                    <Link2 className="size-3.5 text-zinc-400" />
                    Add Layer Link
                  </span>
                  <textarea
                    className={`${CATALOG_AREA_CLS} mt-1 h-12 border-zinc-200`}
                    value={linkDraft}
                    disabled={busy}
                    onChange={(e) => setLinkDraft(e.target.value)}
                  />
                </label>
                <div className="mt-2 flex items-center gap-2">
                  <button
                    type="button"
                    className={TEXT_BTN}
                    disabled={busy || !linkDraft.trim()}
                    onClick={() => void addLinks()}
                  >
                    Add To Queue
                  </button>
                  <button
                    type="button"
                    className={TEXT_BTN}
                    disabled={busy}
                    onClick={() => {
                      setLinkOpen(false);
                      setLinkDraft("");
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : rows.length > 0 ? null : (
              <button
                type="button"
                className={TEXT_BTN}
                disabled={busy}
                onClick={() => setLinkOpen(true)}
              >
                <Link2 className="size-3.5" />
                Add Layer Link
              </button>
            )}
          </div>
          )}
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept={spatialUploadAccept()}
            className="hidden"
            onChange={(e) => {
              void addFiles(e.target.files);
              e.target.value = "";
            }}
          />
          <input
            ref={changeInputRef}
            type="file"
            accept={spatialUploadAccept()}
            className="hidden"
            onChange={(e) => {
              const id = changeRowIdRef.current;
              if (id) void replaceRowFile(id, e.target.files);
              changeRowIdRef.current = null;
              e.target.value = "";
            }}
          />

          <div className="mt-3 flex min-h-0 flex-1 flex-col overflow-hidden">
            {visibleRows.length === 0 ? (
              <p className="px-3 py-8 text-center text-[11px] text-zinc-500">
                {watchMode
                  ? "No Active Ingest Jobs."
                  : "Drop Files To Add Sources."}
              </p>
            ) : (
              <>
                {watchMode ? null : (
                <div className="flex shrink-0 flex-wrap items-center gap-1.5 px-1 py-1.5">
                  <label className="inline-flex items-center gap-2 text-[11px] font-medium text-zinc-700">
                    <input
                      ref={selectAllRef}
                      type="checkbox"
                      checked={allSelected}
                      onChange={toggleSelectAll}
                      aria-label="Select all sources"
                    />
                    {selectedIds.size === 0
                      ? `${rows.length} In Queue`
                      : `${selectedIds.size} Selected`}
                  </label>
                  {foldersUrl ? (
                    <>
                      <select
                        className={`${FOLDER_SELECT_CLS} w-56 shrink-0`}
                        value={queueFolderId || ""}
                        disabled={busy || selectedIds.size === 0}
                        aria-label="Folder For Selected Sources"
                        onChange={(e) => {
                          const value = e.target.value;
                          applyFolder(selectedIds, value || null);
                        }}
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
                            void submitNewFolder();
                          }}
                        >
                          <input
                            ref={newFolderInputRef}
                            className={`${CATALOG_INPUT_CLS} w-40`}
                            value={newFolderName}
                            disabled={creatingFolder || busy}
                            placeholder="Folder Name"
                            aria-label="New Folder Name"
                            onChange={(e) => setNewFolderName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Escape") {
                                setNewFolderOpen(false);
                                setNewFolderName("");
                              }
                            }}
                          />
                          <button
                            type="submit"
                            className={ICON_BTN}
                            title="Save Folder"
                            aria-label="Save Folder"
                            disabled={
                              creatingFolder || busy || !newFolderName.trim()
                            }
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
                          className={ICON_BTN}
                          title="New folder"
                          aria-label="New folder"
                          disabled={busy}
                          onClick={() => setNewFolderOpen(true)}
                        >
                          <FolderPlus className="size-3.5" />
                        </button>
                      )}
                    </>
                  ) : null}
                  <button
                    type="button"
                    className={`${ICON_BTN} ml-auto text-rose-600 hover:text-rose-800`}
                    title="Remove from queue"
                    aria-label="Remove selected from queue"
                    disabled={busy || selectedIds.size === 0}
                    onClick={removeSelected}
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
                )}
                <div className={TABLE_SCROLL_CLS}>
                  <table className="w-full min-w-[44rem] table-fixed text-left text-[11px]">
                    <colgroup>
                      {watchMode ? null : (
                        <>
                          <col className="w-8" />
                          <col className="w-8" />
                        </>
                      )}
                      <col />
                      <col className="w-[4.25rem]" />
                      <col className="w-[14rem]" />
                      <col className="w-16" />
                      <col className="w-[8.5rem]" />
                      {watchMode ? null : <col className="w-10" />}
                    </colgroup>
                    <thead className="sticky top-0 bg-white text-zinc-500">
                      <tr>
                        {watchMode ? null : (
                          <>
                            <th className="px-2 py-2 font-medium">
                              <span className="sr-only">Select</span>
                            </th>
                            <th className="px-2 py-2 font-medium">
                              <span className="sr-only">Reorder</span>
                            </th>
                          </>
                        )}
                        <th className="px-2 py-2 font-medium">Title</th>
                        <th className="overflow-hidden whitespace-nowrap px-2 py-2 font-medium">
                          Type
                        </th>
                        <th className="overflow-hidden whitespace-nowrap px-2 py-2 font-medium">
                          Folder
                        </th>
                        <th className="overflow-hidden whitespace-nowrap px-2 py-2 text-right font-medium">
                          Size
                        </th>
                        <th className="overflow-hidden whitespace-nowrap px-2 py-2 text-right font-medium">
                          Status
                        </th>
                        {watchMode ? null : (
                          <th className="overflow-hidden whitespace-nowrap px-2 py-2 font-medium">
                            <span className="sr-only">Actions</span>
                          </th>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {visibleRows.map((row) => {
                        const ready = rowIsReady(row);
                        const live = sourceForRow(
                          row,
                          progressById,
                          progressByTitle,
                        );
                        const ingesting = live?.ingestStatus === "ingesting";
                        const queued = live?.ingestStatus === "queued";
                        const ingested = live?.ingestStatus === "ingested";
                        const ingestError =
                          live?.ingestStatus === "error"
                            ? catalogIngestErrorMessage(live)
                            : null;
                        const cue = live
                          ? catalogIngestCueParts(live, nowMs)
                          : { percent: null, updated: null };
                        const folderValue = folderChoices.some(
                          (folder) => folder.id === row.folderId,
                        )
                          ? row.folderId || ""
                          : "";
                        const locked = Boolean(row.sourceId) || busy || watchMode;
                        const sizeLabel = queueSizeLabel(row, live);
                        const folderLabel =
                          catalogFolderPathLabel(
                            folders,
                            live?.folderId || row.folderId || null,
                          ) || "No Folder";
                        return (
                          <tr
                            key={row.id}
                            draggable={!busy && !watchMode}
                            onDragStart={() => {
                              if (watchMode) return;
                              dragIdRef.current = row.id;
                            }}
                            onDragOver={(e) => {
                              if (watchMode) return;
                              e.preventDefault();
                            }}
                            onDrop={(e) => {
                              e.preventDefault();
                              if (watchMode) return;
                              const from = dragIdRef.current;
                              dragIdRef.current = null;
                              if (from) moveRow(from, row.id);
                            }}
                            className="border-t border-zinc-100 bg-white"
                          >
                            {watchMode ? null : (
                              <>
                                <td className="px-2 py-2 align-middle">
                                  <input
                                    type="checkbox"
                                    className="block"
                                    checked={selectedIds.has(row.id)}
                                    onChange={() => {}}
                                    onClick={(e) => toggleSelected(row.id, e)}
                                    aria-label={`Select ${row.title || "source"}`}
                                  />
                                </td>
                                <td className="px-1 py-2 align-middle text-zinc-400">
                                  <button
                                    type="button"
                                    className="inline-flex size-7 cursor-grab items-center justify-center rounded-md hover:bg-zinc-50 active:cursor-grabbing"
                                    title="Reorder"
                                    aria-label={`Reorder ${row.title || "source"}`}
                                    disabled={busy}
                                  >
                                    <GripVertical className="size-3.5" />
                                  </button>
                                </td>
                              </>
                            )}
                            <td className="overflow-hidden px-2 py-2 align-middle">
                              {watchMode ? (
                                <p className="truncate font-medium text-zinc-800" title={row.title}>
                                  {row.title || "Untitled"}
                                </p>
                              ) : (
                                <>
                                  <input
                                    className={`${CATALOG_INPUT_CLS} min-w-0`}
                                    value={row.title}
                                    disabled={locked}
                                    aria-label="Title"
                                    onChange={(e) =>
                                      patchRow(row.id, { title: e.target.value })
                                    }
                                  />
                                  {editingUrlId === row.id && !row.file ? (
                                    <input
                                      className={`${CATALOG_INPUT_CLS} mt-1 min-w-0`}
                                      value={row.url}
                                      disabled={busy}
                                      aria-label="Layer Link"
                                      onChange={(e) => {
                                        const url = e.target.value;
                                        const found = detectSpatialLink(url);
                                        const err = !url.trim()
                                          ? "Paste A Layer Link"
                                          : found.ok
                                            ? found.ingestable
                                              ? null
                                              : found.message
                                            : found.message;
                                        patchRow(row.id, {
                                          url,
                                          kind: "api",
                                          coverageKind:
                                            found.coverage === "raster"
                                              ? "raster"
                                              : undefined,
                                          valid: err === null,
                                          validError: err || undefined,
                                        });
                                      }}
                                      onBlur={() => setEditingUrlId(null)}
                                    />
                                  ) : null}
                                  {row.validError && !row.sourceId ? (
                                    <p className="mt-1 truncate text-[10px] leading-snug text-rose-700" title={row.validError}>
                                      {row.validError}
                                    </p>
                                  ) : null}
                                </>
                              )}
                            </td>
                            <td className="overflow-hidden px-2 py-2 align-middle text-zinc-700">
                              <p className="truncate font-medium" title={typeHint(row, live)}>
                                {typeLabel(row, live)}
                              </p>
                            </td>
                            <td className="overflow-hidden px-2 py-2 align-middle">
                              {watchMode ? (
                                <span className="block truncate text-zinc-600" title={folderLabel}>
                                  {folderLabel}
                                </span>
                              ) : foldersUrl ? (
                                <select
                                  className={`${FOLDER_SELECT_CLS} w-full`}
                                  value={folderValue}
                                  disabled={locked}
                                  aria-label={`Folder for ${row.title || "source"}`}
                                  onChange={(e) => {
                                    const value = e.target.value || null;
                                    patchRow(row.id, { folderId: value });
                                    if (selectedIds.has(row.id) && selectedIds.size > 1) {
                                      applyFolder(selectedIds, value);
                                    } else {
                                      setQueueFolderId(value);
                                    }
                                  }}
                                >
                                  <option value="">No Folder</option>
                                  {folderChoices.map((folder) => (
                                    <option key={folder.id} value={folder.id}>
                                      {folder.label}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <span className="text-zinc-400">—</span>
                              )}
                            </td>
                            <td className="overflow-hidden whitespace-nowrap px-2 py-2 text-right align-middle font-medium tabular-nums text-zinc-700">
                              {sizeLabel}
                            </td>
                            <td className="overflow-hidden px-2 py-2 text-right align-middle">
                              {ingesting ? (
                                <div
                                  className="ml-auto min-w-0"
                                  title={[cue.percent, cue.updated]
                                    .filter(Boolean)
                                    .join(" · ")}
                                >
                                  <p className="truncate font-medium tabular-nums text-sky-800">
                                    {cue.percent || "Ingesting"}
                                  </p>
                                  {row.sourceId && refreshNotes[row.sourceId] ? (
                                    <p className="truncate text-[10px] text-zinc-500">
                                      {refreshNotes[row.sourceId]}
                                    </p>
                                  ) : cue.updated ? (
                                    <p className="truncate text-[10px] text-zinc-500">
                                      {cue.updated}
                                    </p>
                                  ) : null}
                                  {onRefreshSource && row.sourceId ? (
                                    <button
                                      type="button"
                                      className="mt-1 rounded border border-sky-300 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-sky-900 hover:bg-sky-100 disabled:opacity-40"
                                      disabled={refreshingSourceId === row.sourceId}
                                      onClick={() => onRefreshSource(row.sourceId!)}
                                    >
                                      {refreshingSourceId === row.sourceId
                                        ? "Checking"
                                        : "Refresh"}
                                    </button>
                                  ) : null}
                                </div>
                              ) : queued ||
                                (watchMode && !ingested && !ingestError && !row.checking) ? (
                                <div className="ml-auto min-w-0">
                                  <p className="truncate text-[10px] text-zinc-500">
                                    {row.sourceId && refreshNotes[row.sourceId]
                                      ? refreshNotes[row.sourceId]
                                      : "Waiting"}
                                  </p>
                                  {onRefreshSource && row.sourceId ? (
                                    <button
                                      type="button"
                                      className="mt-1 rounded border border-sky-300 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-sky-900 hover:bg-sky-100 disabled:opacity-40"
                                      disabled={refreshingSourceId === row.sourceId}
                                      onClick={() => onRefreshSource(row.sourceId!)}
                                    >
                                      {refreshingSourceId === row.sourceId
                                        ? "Checking"
                                        : "Refresh"}
                                    </button>
                                  ) : null}
                                </div>
                              ) : row.checking ? (
                                <p className="truncate text-[10px] text-zinc-500">
                                  Checking
                                </p>
                              ) : ingested ? (
                                watchMode ? (
                                  <p className="truncate text-[10px] text-emerald-700">Ready</p>
                                ) : (
                                  <Check
                                    className="ml-auto size-3.5 text-emerald-600"
                                    strokeWidth={2.5}
                                    aria-label="Ready"
                                  />
                                )
                              ) : ingestError || row.validError ? (
                                <span
                                  className="inline-flex max-w-full items-center justify-end gap-1 text-rose-600"
                                  title={ingestError || row.validError}
                                >
                                  <CircleAlert className="size-3.5 shrink-0" />
                                  {watchMode ? (
                                    <span className="truncate text-[10px]">
                                      {ingestError || row.validError}
                                    </span>
                                  ) : null}
                                </span>
                              ) : ready ? (
                                <Check
                                  className="ml-auto size-3.5 text-emerald-600"
                                  strokeWidth={2.5}
                                  aria-label="Validated"
                                />
                              ) : (
                                <span className="text-zinc-300" aria-label="Needs a title or file">
                                  —
                                </span>
                              )}
                            </td>
                            {watchMode ? null : (
                              <td className="overflow-hidden whitespace-nowrap px-2 py-2 align-middle">
                                <div className="flex justify-end">
                                  <button
                                    type="button"
                                    className={`${ICON_BTN} text-rose-600 hover:text-rose-800`}
                                    title="Remove from Queue"
                                    aria-label={`Remove ${row.title || "source"}`}
                                    disabled={busy}
                                    onClick={() => removeRow(row.id)}
                                  >
                                    <Trash2 className="size-3.5" />
                                  </button>
                                </div>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>

        <footer className="flex shrink-0 items-center justify-between gap-2 border-t border-zinc-100 px-4 py-3 sm:px-5">
          <p className="text-[11px] text-zinc-500">
            {watchMode
              ? "Close Anytime — Ingest Keeps Running"
              : preparing && prepareCue
                ? prepareCue
                : rows.length === 0
                ? "No Sources Yet"
                : pendingRows.length
                  ? `${pendingRows.length} Ready To Ingest · Smallest First`
                  : `${rows.length} In Queue`}
          </p>
          {watchMode ? (
            <button type="button" className={CATALOG_BTN_GHOST} onClick={closePane}>
              Close
            </button>
          ) : (
            <button
              type="button"
              className={CATALOG_BTN_ACCENT}
              disabled={
                busy ||
                preparing ||
                ingestingLive ||
                stoppingLive ||
                pendingRows.length === 0 ||
                !pendingRows.every(rowIsReady)
              }
              onClick={() => void handleIngest()}
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              {busy ? "Queuing…" : "Ingest All"}
            </button>
          )}
        </footer>
      </div>
    </div>,
    document.body,
  );
}
