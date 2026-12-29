"use client";

import { Pencil, Trash2 } from "lucide-react";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { CatalogConfirmDialog } from "@/components/catalog/manage/CatalogConfirmDialog";
import {
  samePrivateIngestJob,
  type PrivateIngestJobStatus,
} from "@/components/catalog/AddSourceFlow";

const AddSourceFlow = dynamic(
  () =>
    import("@/components/catalog/AddSourceFlow").then((m) => m.AddSourceFlow),
  { ssr: false },
);
import {
  CatalogAddToFolderMenu,
  CatalogFolderBar,
  FOLDER_ICON_BTN_DANGER,
} from "@/components/catalog/CatalogFolderBar";
import { CatalogListToolbar } from "@/components/catalog/CatalogListToolbar";
import { HomeTableSpinner } from "@/components/home/HomeChrome";
import { PrivateIngestStatusStrip } from "@/components/catalog/PrivateIngestStatusStrip";
import { LiveBadge } from "@/components/catalog/LiveBadge";
import { LiveRefreshCaption } from "@/components/catalog/LiveRefreshCaption";
import {
  DIMENSION_STYLES,
  isOnboardingDimension,
  ONBOARDING_DIMENSIONS,
} from "@/components/onboarding/dimensions";
import {
  SourceInspectPopup,
  type PublicInspect,
} from "@/components/onboarding/SourceInspectPopup";
import { catalogCitationLine, isLiveSource, isSpatialSourceType } from "@/lib/catalog-form";
import {
  DEFAULT_CATALOG_LIST_FILTERS,
  matchesCatalogListFilters,
  sliceCatalogListPage,
  sortCatalogSources,
  type CatalogListFilters,
  type CatalogSortId,
} from "@/lib/catalog-intelligence";
import {
  CATALOG_LIST_KEYS,
  invalidateCatalogList,
  loadCatalogList,
  replaceCatalogList,
} from "@/lib/catalog-list-cache";
import {
  catalogFieldCount,
  catalogSourceSizeLabel,
  catalogFeatureMeasureLabel,
  catalogIngestIsStopping,
  catalogIngestProgressLabel,
  catalogIsIngestedLayer,
  catalogTypeLabel,
  titleCaseIngestMessage,
  type CatalogSource,
} from "@/lib/catalog-types";
import { useCatalogList } from "@/lib/use-catalog-list";
import {
  assignCatalogSourcesToFolder,
  catalogFolderPathLabel,
  fetchCatalogFolders,
  sourceInCatalogFolder,
  unassignCatalogSources,
  type CatalogFolder,
} from "@/lib/catalog-folders";
import { formatDate } from "@/lib/projects";
import { readApiDetail } from "@/lib/api-detail";
import { applyListSelection } from "@/lib/range-selection";

type Scope = "public" | "private";

function toPublicInspectFromPrivate(
  payload: {
    source?: CatalogSource;
    fields?: {
      name: string;
      alias: string;
      type: string;
      description?: string;
    }[];
  },
): PublicInspect | null {
  const source = payload.source;
  if (!source) return null;
  const doc = (source.document || {}) as Record<string, unknown>;
  return {
    id: source.id,
    layerId: source.layerId,
    displayTitle: source.displayTitle,
    originalTitle: source.originalTitle,
    description: source.description,
    dimension: source.dimension,
    publisher:
      typeof doc.publisher === "string" ? doc.publisher : null,
    webPage: typeof doc.webPage === "string" ? doc.webPage : null,
    fields: Array.isArray(payload.fields)
      ? payload.fields.map((f) => ({
          name: f.name,
          alias: f.alias,
          type: f.type,
          description: f.description || "",
        }))
      : [],
    studyBoundary: Boolean(source.studyBoundary),
    accessKind: source.accessKind || "file",
    featureCount: source.featureCount,
    apiServiceUrl: source.apiServiceUrl,
    dateDownloaded:
      typeof doc.dateDownloaded === "string" ? doc.dateDownloaded : null,
    dataLastUpdated:
      typeof doc.dataLastUpdated === "string" ? doc.dataLastUpdated : null,
  };
}

function inspectFromCatalogRow(source: CatalogSource): PublicInspect {
  return toPublicInspectFromPrivate({ source, fields: [] }) as PublicInspect;
}

/** Home → Catalog Public / Private: one-line scrollable table + inspect pane. */
export function HomeCatalogPanel({
  scope,
  presetItems = null,
  onJobStatus,
  onNotice,
  refreshKey = 0,
  hideIngestStrip = false,
  emptyLabel,
  selectionMode,
  onListChanged,
}: {
  scope: Scope;
  /** Skip the public/private fetch and show these rows (group ACL). */
  presetItems?: CatalogSource[] | null;
  onJobStatus?: (status: PrivateIngestJobStatus | null) => void;
  /** Page-level success/error notice (Private Catalog strip). */
  onNotice?: (text: string | null) => void;
  refreshKey?: number;
  /** When true, parent page owns the ingest status strip. */
  hideIngestStrip?: boolean;
  /** Override the empty-list copy (Groups). */
  emptyLabel?: string;
  selectionMode?: "private" | "none";
  onListChanged?: () => void;
}) {
  const listKey =
    scope === "public" ? CATALOG_LIST_KEYS.public : CATALOG_LIST_KEYS.private;
  const listUrl =
    scope === "public" ? "/api/catalog/public" : "/api/catalog/private";
  const cached = useCatalogList<CatalogSource>(
    listKey,
    presetItems ? null : listUrl,
    refreshKey,
  );
  const items = presetItems || cached.data;
  const loading = presetItems ? false : cached.loading;
  const router = useRouter();
  const searchParams = useSearchParams();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [ingestJob, setIngestJob] = useState<PrivateIngestJobStatus | null>(
    null,
  );
  const [listFilters, setListFilters] = useState<CatalogListFilters>(
    DEFAULT_CATALOG_LIST_FILTERS,
  );
  const [sort, setSort] = useState<CatalogSortId>("updated");
  const [page, setPage] = useState(0);
  const [inspect, setInspect] = useState<PublicInspect | null>(null);
  const [inspectSource, setInspectSource] = useState<CatalogSource | null>(
    null,
  );
  const [editSource, setEditSource] = useState<CatalogSource | null>(null);
  const [deleteTargets, setDeleteTargets] = useState<CatalogSource[]>([]);
  const [deleting, setDeleting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const selectAnchorRef = useRef<string | null>(null);
  const [folders, setFolders] = useState<CatalogFolder[]>([]);
  const [foldersReady, setFoldersReady] = useState(false);
  const [folderId, setFolderId] = useState(
    () => searchParams.get("folder") || "all",
  );
  const [folderBusyId, setFolderBusyId] = useState<string | null>(null);
  const [viewerId, setViewerId] = useState<string | null>(null);
  const inspectReqRef = useRef(0);
  const resolvedSelection =
    scope === "public" ? "none" : (selectionMode ?? "private");
  const canSelect =
    resolvedSelection === "private";
  const canManageFolders =
    (scope === "private" && resolvedSelection === "private");
  const showDimensionFilter = scope === "public";
  const foldersUrl =
    scope === "public" ? "/api/catalog/folders/public" : "/api/catalog/folders";
  const unassignUrl = "/api/catalog/folders/unassign";

  const listError = presetItems ? null : cached.error;
  const shownError =
    error ||
    (listError &&
    /catalog is busy/i.test(listError)
      ? null
      : listError);

  function refresh() {
    if (presetItems) {
      onListChanged?.();
      return;
    }
    invalidateCatalogList(listKey);
    void loadCatalogList<CatalogSource>(listKey, listUrl, { force: true }).catch(
      () => undefined,
    );
  }

  const ingestWatching = items.some(
    (row) => row.ingestStatus === "ingesting" || row.ingestStatus === "queued",
  );
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (scope !== "private" || !ingestWatching || hideIngestStrip) return;
    const poll = window.setInterval(() => refresh(), 2500);
    return () => window.clearInterval(poll);
  }, [scope, ingestWatching, hideIngestStrip]);

  useEffect(() => {
    if (!ingestWatching) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [ingestWatching]);

  useEffect(() => {
    let cancelled = false;
    const id = window.setTimeout(() => {
      if (!foldersUrl) {
        setFolders([]);
        setFoldersReady(true);
        return;
      }
      setFoldersReady(false);
      void fetchCatalogFolders(foldersUrl)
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
  }, [foldersUrl, refreshKey]);

  useEffect(() => {
    const known =
      folderId === "all" || folders.some((folder) => folder.id === folderId);
    if (known || folders.length === 0) return;
    const id = window.setTimeout(() => setFolderId("all"), 0);
    return () => window.clearTimeout(id);
  }, [folderId, folders]);

  function selectFolder(next: string) {
    setFolderId(next);
    setPage(0);
    const params = new URLSearchParams(searchParams.toString());
    if (next === "all") params.delete("folder");
    else params.set("folder", next);
    const qs = params.toString();
    router.replace(qs ? `/home/catalog?${qs}` : "/home/catalog", {
      scroll: false,
    });
  }

  async function reloadFolders() {
    const next = await fetchCatalogFolders(foldersUrl);
    setFolders(next);
  }

  async function createFolder(name: string, parentId: string | null) {
    setFolderBusyId("create");
    try {
      const res = await fetch(foldersUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, parentId }),
      });
      const created = (await res.json().catch(() => null)) as CatalogFolder | null;
      if (!res.ok || !created?.id) {
        setError(readApiDetail(created, "Could Not Create Folder"));
        await reloadFolders();
        return;
      }
      await reloadFolders();
      if (created?.id) selectFolder(created.id);
    } finally {
      setFolderBusyId(null);
    }
  }

  async function renameFolder(id: string, name: string) {
    setFolderBusyId(id);
    try {
      const res = await fetch(`${foldersUrl}/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) setError(readApiDetail(data, "Could Not Rename Folder"));
      await reloadFolders();
    } finally {
      setFolderBusyId(null);
    }
  }

  async function dissolveFolder(id: string) {
    setFolderBusyId(id);
    try {
      await fetch(`${foldersUrl}/${id}`, { method: "DELETE" });
      await reloadFolders();
      refresh();
      if (folderId === id) selectFolder("all");
    } finally {
      setFolderBusyId(null);
    }
  }

  async function archiveFolder(id: string) {
    setFolderBusyId(id);
    try {
      await fetch(`${foldersUrl}/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ archived: true }),
      });
      await reloadFolders();
      if (folderId === id) selectFolder("all");
    } finally {
      setFolderBusyId(null);
    }
  }

  async function assignToFolder(targetId: string) {
    const ids = [...selected];
    if (!ids.length || !foldersUrl) return;
    setFolderBusyId(targetId);
    setError(null);
    try {
      await assignCatalogSourcesToFolder(foldersUrl, targetId, ids);
      await reloadFolders();
      refresh();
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
      await unassignCatalogSources(unassignUrl, ids);
      await reloadFolders();
      refresh();
      setSelected(new Set());
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could Not Remove From Folder",
      );
    }
  }

  async function createAndAssign(name: string) {
    if (!foldersUrl) return;
    const res = await fetch(foldersUrl, {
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

  useEffect(() => {
    if (!canSelect) return;
    let cancelled = false;
    const id = window.setTimeout(() => {
      void (async () => {
        try {
          const meRes = await fetch("/api/auth/me");
          const me = (await meRes.json().catch(() => ({}))) as {
            user?: { id?: string };
          };
          if (cancelled) return;
          setViewerId(me.user?.id || null);
        } catch {
          /* selection stays disabled until identity loads */
        }
      })();
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
  }, [canSelect]);

  function canDeleteSource(source: CatalogSource): boolean {
    if (!viewerId || !canSelect || scope === "public") return false;
    const visibility = (source.visibility || "").toLowerCase();
    if (visibility === "public") return false;
    return source.createdBy === viewerId;
  }

  function toggleSelectPage() {
    const ids = paged.items.filter(canDeleteSource).map((item) => item.id);
    const allOn = ids.length > 0 && ids.every((id) => selected.has(id));
    setSelected((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (allOn) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  }

  const reportJobStatus = useCallback(
    (status: PrivateIngestJobStatus | null) => {
      if (status?.active) {
        setBanner((prev) => (prev == null ? prev : null));
        onNotice?.(null);
      }
      setIngestJob((prev) => (samePrivateIngestJob(prev, status) ? prev : status));
      onJobStatus?.(status);
    },
    [onNotice, onJobStatus],
  );

  function showSuccess(text: string) {
    if (hideIngestStrip && onNotice) {
      onNotice(text);
      setBanner(null);
      return;
    }
    setBanner(text);
  }

  const filtered = useMemo(() => {
    const matched = items.filter((item) => {
      if (item.ingestStatus === "error") return false;
      if (
        item.ingestStatus !== "ingesting" &&
        item.ingestStatus !== "queued" &&
        !catalogIsIngestedLayer(item)
      ) {
        return false;
      }
      if (!sourceInCatalogFolder(item, folderId, folders)) return false;
      return matchesCatalogListFilters(
        item,
        showDimensionFilter
          ? listFilters
          : { ...listFilters, dimension: "all" },
      );
    });
    return sortCatalogSources(matched, sort);
  }, [items, listFilters, sort, folderId, folders, showDimensionFilter]);

  const paged = sliceCatalogListPage(filtered, page);

  function selectRow(
    id: string,
    mods: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean },
  ) {
    const orderedIds = filtered
      .filter((item) => canDeleteSource(item))
      .map((item) => item.id);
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

  async function openDetails(source: CatalogSource) {
    if (busy || deleting) return;
    setError(null);
    if (
      scope === "private" &&
      (source.ingestStatus === "ingesting" || source.ingestStatus === "queued")
    ) {
      setEditSource(source);
      return;
    }
    const req = inspectReqRef.current + 1;
    inspectReqRef.current = req;
    setInspectSource(source);
    setInspect(inspectFromCatalogRow(source));
    setBusy(true);
    const url =
      scope === "public"
        ? `/api/catalog/sources/${source.id}/inspect`
        : `/api/catalog/private/${source.id}/inspect?limit=200`;
    try {
      const res = await fetch(url);
      const data = await res.json().catch(() => ({}));
      if (req !== inspectReqRef.current) return;
      if (!res.ok) {
        setError(
          typeof data.detail === "string"
            ? data.detail
            : "Could Not Load Details",
        );
        return;
      }
      if (scope === "public") {
        setInspect(data as PublicInspect);
        return;
      }
      const mapped = toPublicInspectFromPrivate(
        data as {
          source?: CatalogSource;
          fields?: {
            name: string;
            alias: string;
            type: string;
            description?: string;
          }[];
        },
      );
      if (mapped) setInspect(mapped);
    } finally {
      if (req === inspectReqRef.current) setBusy(false);
    }
  }

  async function confirmRemove() {
    const targets = deleteTargets;
    if (!targets.length || deleting) return;
    const ids = targets.map((item) => item.id);
    setDeleting(true);
    setError(null);
    try {
      const res =
        ids.length === 1
            ? await fetch(`/api/catalog/private/${ids[0]}`, { method: "DELETE" })
            : await fetch("/api/catalog/private/delete", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ sourceIds: ids }),
              });
      const data = await res.json().catch(() => ({}));
      if (!res.ok && res.status !== 204) {
        setError(
          typeof data.detail === "string"
            ? data.detail
            : `Could Not Delete Those Sources (${res.status})`,
        );
        return;
      }
      const failed = Array.isArray(data.failed) ? data.failed : [];
      const removed =
        res.status === 204
          ? ids
          : Array.isArray(data.deleted)
            ? (data.deleted as string[])
            : ids;
      const removedSet = new Set(removed);
      if (!presetItems) {
        replaceCatalogList(
          listKey,
          items.filter((item) => !removedSet.has(item.id)),
        );
      }
      if (inspectSource && removedSet.has(inspectSource.id)) {
        setInspect(null);
        setInspectSource(null);
      }
      if (editSource && removedSet.has(editSource.id)) setEditSource(null);
      setSelected((prev) => {
        const next = new Set(prev);
        for (const id of removed) next.delete(id);
        return next;
      });
      setDeleteTargets([]);
      showSuccess(
        removed.length === 1
          ? `Deleted "${targets[0]?.displayTitle || "Source"}".`
          : `Deleted ${removed.length} sources.`,
      );
      if (failed.length) {
        setError(`${failed.length} could not be deleted.`);
      }
      refresh();
    } catch {
      setError("Could Not Delete — network error.");
    } finally {
      setDeleting(false);
    }
  }

  const scrollCls =
    "no-scrollbar overflow-x-auto [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&::-webkit-scrollbar]:h-0 [&::-webkit-scrollbar]:w-0";

  if (loading || !foldersReady) {
    return <HomeTableSpinner />;
  }

  return (
    <div>
      <CatalogListToolbar
        filters={listFilters}
        sort={sort}
        totalCount={items.length}
        filteredCount={filtered.length}
        loading={loading}
        showDimensionFilter={showDimensionFilter}
        onChange={setListFilters}
        onSortChange={setSort}
        onClear={() => setListFilters(DEFAULT_CATALOG_LIST_FILTERS)}
        page={paged.page}
        onPageChange={setPage}
      />
      <CatalogFolderBar
        folders={folders}
        totalCount={items.length}
        activeId={folderId}
        canManage={canManageFolders}
        busyId={folderBusyId}
        selectionActions={
          canSelect && selected.size > 0 ? (
            <>
              {canManageFolders ? (
                <CatalogAddToFolderMenu
                  folders={folders}
                  selectedCount={selected.size}
                  disabled={deleting || folderBusyId != null}
                  onAssign={assignToFolder}
                  onUnassign={unassignFromFolder}
                  onCreateAndAssign={createAndAssign}
                />
              ) : null}
              <button
                type="button"
                title={
                  selected.size > 1 ? `Delete (${selected.size})` : "Delete"
                }
                aria-label={
                  selected.size > 1 ? `Delete (${selected.size})` : "Delete"
                }
                className={FOLDER_ICON_BTN_DANGER}
                disabled={deleting}
                onClick={() => {
                  const rows = items.filter(
                    (item) => selected.has(item.id) && canDeleteSource(item),
                  );
                  if (rows.length) setDeleteTargets(rows);
                }}
              >
                <Trash2 className="size-3.5" strokeWidth={1.75} />
              </button>
            </>
          ) : null
        }
        onSelect={selectFolder}
        onCreate={canManageFolders ? createFolder : undefined}
        onRename={canManageFolders ? renameFolder : undefined}
        onDissolve={canManageFolders ? dissolveFolder : undefined}
        onArchive={canManageFolders ? archiveFolder : undefined}
      />
      {!hideIngestStrip && scope === "private" ? (
        <PrivateIngestStatusStrip
          job={ingestJob}
          notice={banner ? { kind: "success", text: banner } : null}
          onDismissNotice={() => setBanner(null)}
          onDismissJobError={() => {
            ingestJob?.dismissError?.();
            setIngestJob(null);
          }}
        />
      ) : null}

      {shownError ? (
        <div className="mb-2 flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs text-red-700">
          <p className="min-w-0 flex-1">{titleCaseIngestMessage(shownError)}</p>
          <button
            type="button"
            className="shrink-0 text-red-600/80 hover:text-red-950"
            aria-label="Dismiss Error"
            onClick={() => setError(null)}
          >
            ×
          </button>
        </div>
      ) : null}

      {items.length === 0 ? (
        <div className="rounded-lg border border-dashed border-zinc-300 bg-white px-4 py-10 text-center text-xs text-zinc-400">
          {emptyLabel ||
            (scope === "private"
              ? "No Private Sources Yet"
              : "No Published Public Sources Yet")}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-lg border border-dashed border-zinc-300 bg-white px-4 py-10 text-center text-xs text-zinc-400">
          No Sources Match These Filters
        </div>
      ) : (
        <div className="relative overflow-hidden rounded-lg border border-zinc-200 bg-white">
          {busy || deleting ? (
            <div
              className="absolute inset-0 z-10 cursor-wait bg-white/55"
              aria-hidden
            />
          ) : null}
          <div className={scrollCls}>
            <table className="w-max min-w-full border-separate border-spacing-0 text-left text-xs">
              <thead className="border-b border-zinc-200 bg-zinc-50/80 text-zinc-500">
                <tr>
                  {canSelect ? (
                    <th className="w-10 min-w-10 px-2 py-2 text-center font-medium">
                      <input
                        type="checkbox"
                        className="mx-auto block"
                        checked={
                          paged.items.some(canDeleteSource) &&
                          paged.items
                            .filter(canDeleteSource)
                            .every((item) => selected.has(item.id))
                        }
                        onChange={toggleSelectPage}
                        aria-label="Select sources you can delete"
                      />
                    </th>
                  ) : null}
                  <th className="min-w-[20rem] px-3 py-2 font-medium">Source</th>
                  <th className="min-w-[5.5rem] whitespace-nowrap px-3 py-2 font-medium">
                    Size
                  </th>
                  <th className="min-w-[5.5rem] whitespace-nowrap px-3 py-2 font-medium">
                    Features
                  </th>
                  <th className="min-w-[5rem] whitespace-nowrap px-3 py-2 font-medium">
                    Fields
                  </th>
                  {showDimensionFilter ? (
                    <th className="min-w-[6rem] whitespace-nowrap px-3 py-2 font-medium">
                      Dimension
                    </th>
                  ) : null}
                  <th className="min-w-[6.5rem] whitespace-nowrap px-3 py-2 font-medium">
                    Type
                  </th>
                  <th className="min-w-[10rem] whitespace-nowrap px-3 py-2 font-medium">
                    Folder
                  </th>
                  <th className="min-w-[7rem] whitespace-nowrap px-3 py-2 font-medium">
                    Updated
                  </th>
                </tr>
              </thead>
              <tbody>
                {paged.items.map((s) => {
                  const spatial = isSpatialSourceType(s.sourceType);
                  const ready = catalogIsIngestedLayer(s);
                  const boundary = Boolean(s.studyBoundary);
                  const desc = (s.description || "").trim();
                  const dimLabel = showDimensionFilter
                    ? isOnboardingDimension(s.dimension)
                      ? ONBOARDING_DIMENSIONS.find((d) => d.id === s.dimension)
                          ?.label || s.dimension
                      : s.dimension?.trim() || ""
                    : "";
                  const owned = canDeleteSource(s);
                  const picked = selected.has(s.id);
                  const ingestingRow =
                    s.ingestStatus === "ingesting" ||
                    s.ingestStatus === "queued" ||
                    catalogIngestIsStopping(s);
                  const ingestCue = ingestingRow
                    ? catalogIngestProgressLabel(s, nowMs) ||
                      (s.ingestStatus === "queued" ? "Waiting" : "Ingesting")
                    : null;
                  return (
                    <tr
                      key={s.id}
                      className={`cursor-pointer border-b border-zinc-100 last:border-0 hover:bg-zinc-50 ${
                        picked ? "bg-zinc-50" : ""
                      }`}
                      onClick={(e) => {
                        const target = e.target as HTMLElement;
                        if (target.closest("input[type=checkbox]")) return;
                        if ((e.shiftKey || e.ctrlKey || e.metaKey) && owned) {
                          selectRow(s.id, e);
                          return;
                        }
                        if (busy || deleting) return;
                        void openDetails(s);
                      }}
                    >
                      {canSelect ? (
                        <td
                          className="w-10 min-w-10 px-2 py-2.5 text-center"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {owned ? (
                            <input
                              type="checkbox"
                              className="mx-auto block"
                              checked={picked}
                              onChange={() => {}}
                              onClick={(e) => {
                                e.stopPropagation();
                                selectRow(s.id, e);
                              }}
                              aria-label={`Select ${s.displayTitle || "Source"}`}
                            />
                          ) : null}
                        </td>
                      ) : null}
                      <td className="max-w-[22rem] px-3 py-2.5">
                        <div className="min-w-0">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span className="truncate font-medium text-zinc-900">
                              {s.displayTitle}
                            </span>
                            {isLiveSource(s) ? <LiveBadge /> : null}
                            {isLiveSource(s) ? (
                              <LiveRefreshCaption at={s.lastRefreshedAt} />
                            ) : null}
                            {boundary ? (
                              <span className="shrink-0 rounded border border-zinc-200 bg-white px-1 py-0.5 text-[9px] font-medium tracking-wide text-zinc-600 uppercase">
                                Boundary
                              </span>
                            ) : null}
                          </div>
                          {catalogCitationLine(s.document) ? (
                            <p className="mt-0.5 truncate text-[11px] text-zinc-500">
                              {catalogCitationLine(s.document)}
                            </p>
                          ) : null}
                          <p
                            className={`mt-0.5 line-clamp-1 text-[11px] ${
                              ingestCue ? "font-medium tabular-nums text-sky-700" : "text-zinc-500"
                            }`}
                          >
                            {ingestCue || desc || "No Description"}
                          </p>
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-zinc-600">
                        {catalogSourceSizeLabel(s)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-zinc-600">
                        {spatial && ready ? catalogFeatureMeasureLabel(s) : "—"}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-zinc-600">
                        {catalogFieldCount(s) || "—"}
                      </td>
                      {showDimensionFilter ? (
                        <td className="whitespace-nowrap px-3 py-2.5">
                          {dimLabel && isOnboardingDimension(s.dimension) ? (
                            <span
                              className={`rounded-full border px-1.5 py-0.5 text-[9px] font-medium ${
                                DIMENSION_STYLES[s.dimension].chip
                              }`}
                            >
                              {dimLabel}
                            </span>
                          ) : dimLabel ? (
                            <span className="text-zinc-600">{dimLabel}</span>
                          ) : (
                            <span className="text-zinc-400">—</span>
                          )}
                        </td>
                      ) : null}
                      <td className="whitespace-nowrap px-3 py-2.5 text-zinc-700">
                        {catalogTypeLabel(s)}
                      </td>
                      <td
                        className="max-w-[14rem] whitespace-nowrap px-3 py-2.5 text-zinc-600"
                        title={
                          catalogFolderPathLabel(folders, s.folderId || null) ||
                          "No Folder"
                        }
                      >
                        <span className="block truncate">
                          {catalogFolderPathLabel(folders, s.folderId || null) ||
                            "No Folder"}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-zinc-500">
                        {formatDate(s.updatedAt)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {inspect ? (
        <SourceInspectPopup
          key={inspect.id}
          data={inspect}
          busy={busy}
          onClose={() => {
            setInspect(null);
            setInspectSource(null);
          }}
          footer={
            scope === "private" && inspectSource ? (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 px-2.5 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50"
                  disabled={deleting}
                  onClick={() => {
                    setEditSource(inspectSource);
                    setInspect(null);
                    setInspectSource(null);
                  }}
                >
                  <Pencil className="size-3.5" />
                  Edit
                </button>
                <button
                  type="button"
                  className="inline-flex items-center gap-1.5 rounded-md border border-red-200 px-2.5 py-1 text-[11px] font-medium text-red-700 hover:bg-red-50"
                  disabled={deleting}
                  onClick={() => {
                    setDeleteTargets([inspectSource]);
                  }}
                >
                  <Trash2 className="size-3.5" />
                  Remove
                </button>
              </div>
            ) : null
          }
        />
      ) : null}

      {scope === "private" ? (
        <AddSourceFlow
          open={Boolean(editSource)}
          mode="private"
          initialSource={editSource}
          foldersUrl="/api/catalog/folders"
          onClose={() => setEditSource(null)}
          onChanged={() => void refresh()}
          onJobStatus={reportJobStatus}
          onDone={() => {
            setBanner("Source updated.");
            setEditSource(null);
            void refresh();
          }}
        />
      ) : null}

      <CatalogConfirmDialog
        open={deleteTargets.length > 0}
        title={
          deleteTargets.length > 1
            ? `Delete ${deleteTargets.length} Sources?`
            : "Delete This Source?"
        }
        message={
          deleteTargets.length > 1
            ? "These sources and their data will be deleted. Projects that already use them keep their own copy. This cannot be undone."
            : deleteTargets[0]
              ? `"${deleteTargets[0].displayTitle}" and its data will be deleted. Projects that already use it keep their own copy. This cannot be undone.`
              : undefined
        }
        confirmLabel="Delete"
        busy={deleting}
        busyLabel="Removing…"
        onConfirm={() => void confirmRemove()}
        onCancel={() => {
          if (!deleting) setDeleteTargets([]);
        }}
      />
    </div>
  );
}
