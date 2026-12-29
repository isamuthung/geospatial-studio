"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  DIMENSION_STYLES,
  isOnboardingDimension,
} from "@/components/onboarding/dimensions";
import {
  InfoIcon,
  MapFoldIcon,
} from "@/components/onboarding/OnboardingChrome";
import {
  SourceInspectPopup,
  type PublicInspect,
} from "@/components/onboarding/SourceInspectPopup";
import { CatalogFolderBar } from "@/components/catalog/CatalogFolderBar";
import { CatalogListToolbar } from "@/components/catalog/CatalogListToolbar";
import { LiveBadge } from "@/components/catalog/LiveBadge";
import { LiveRefreshCaption } from "@/components/catalog/LiveRefreshCaption";
import { StudyBoundaryIcon } from "@/components/catalog/StudyBoundaryIcon";
import type { CatalogSource } from "@/lib/catalog-types";
import {
  catalogIsIngestedLayer,
  catalogSourceSizeLabel,
  catalogTypeLabel,
  linkedPublicCatalogSourceId,
} from "@/lib/catalog-types";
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
  fetchCatalogFolders,
  sourceInCatalogFolder,
  type CatalogFolder,
} from "@/lib/catalog-folders";

export type CatalogScope = "public" | "private";

type Props = {
  selectedIds: Set<string>;
  onToggle: (id: string) => void;
  /** Catalog source UUIDs already on the project — shown with “In project”, not selectable. */
  excludeSourceIds?: Set<string>;
  /** Catalog layer codes (LAY-*) already on the project — same treatment. */
  excludeLayerIds?: Set<string>;
  sourcesById?: Map<string, CatalogSource>;
  /** null = unlimited */
  layersCap?: number | null;
  /** Page (onboarding) vs compact pane (workspace). */
  variant?: "page" | "pane";
  /** When true, only ready sources can be newly selected. */
  requireReady?: boolean;
  showHeader?: boolean;
  showSelectedTray?: boolean;
  showCapBadge?: boolean;
  onUpload?: () => void;
  onBulkUpload?: () => void;
  /** Disable Single / Multiple Source while a catalog ingest queue is running. */
  uploadLocked?: boolean;
  uploadLockedHint?: string;
  /** Label on rows already in the project. */
  excludeLabel?: string;
  /** Compact rows: click / Ctrl / Shift, with no checkbox. */
  clickSelect?: boolean;
  /** Each click adds that layer. Click it again to remove it. */
  clickAdds?: boolean;
  /** Currently selected catalog rows, for callers that paint before the save returns. */
  onSelectedSources?: (sources: CatalogSource[]) => void;
  /** Bump to refetch (e.g. after adding a private source). */
  refreshKey?: number;
  className?: string;
};

const CATALOG_SCOPES: CatalogScope[] = ["public", "private"];
const SCOPE_LABELS: Record<CatalogScope, string> = {
  public: "Library",
  private: "From Projects",
};

/** Shared catalog browser for onboarding + workspace Add Layer. */
export function CatalogLayerBrowser({
  selectedIds,
  onToggle,
  excludeSourceIds,
  excludeLayerIds,
  sourcesById,
  layersCap = null,
  variant = "page",
  requireReady = false,
  showHeader = true,
  showSelectedTray = true,
  showCapBadge = true,
  onUpload,
  onBulkUpload,
  uploadLocked = false,
  uploadLockedHint = "Ingest Is Running — Open Queue to Watch",
  excludeLabel = "In project",
  clickSelect = false,
  clickAdds = false,
  onSelectedSources,
  refreshKey = 0,
  className = "",
}: Props) {
  const allowedScopes = CATALOG_SCOPES;
  const [publicSources, setPublicSources] = useState<CatalogSource[]>([]);
  const [privateSources, setPrivateSources] = useState<CatalogSource[]>([]);
  const [publicFolders, setPublicFolders] = useState<CatalogFolder[]>([]);
  const [privateFolders, setPrivateFolders] = useState<CatalogFolder[]>([]);
  const [folderId, setFolderId] = useState("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [listFilters, setListFilters] = useState<CatalogListFilters>(
    DEFAULT_CATALOG_LIST_FILTERS,
  );
  const [sort, setSort] = useState<CatalogSortId>("title");
  const [page, setPage] = useState(0);
  const [inspect, setInspect] = useState<PublicInspect | null>(null);
  const [scope, setScope] = useState<CatalogScope>(allowedScopes[0]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [pubRes, privRes, pubFolders, privFolders] = await Promise.all([
      fetch("/api/catalog/sources", { cache: "no-store" }),
      fetch("/api/catalog/private", { cache: "no-store" }),
      fetchCatalogFolders("/api/catalog/folders/public"),
      fetchCatalogFolders("/api/catalog/folders"),
    ]);
    const pubData = await pubRes.json().catch(() => []);
    const privData = await privRes.json().catch(() => []);
    setLoading(false);
    if (!pubRes.ok) {
      setError("Could not load catalog sources.");
      return;
    }
    // Data picker: geospatial layers only — study boundaries live in Study Area step.
    const layerRows = (rows: CatalogSource[]) =>
      rows.filter(
        (s) => !s.studyBoundary && isSpatialSourceType(s.sourceType),
      );
    setPublicSources(layerRows(pubData as CatalogSource[]));
    if (privRes.ok && Array.isArray(privData)) {
      setPrivateSources(layerRows(privData as CatalogSource[]));
    } else {
      setPrivateSources([]);
    }
    setPublicFolders(pubFolders);
    setPrivateFolders(privFolders);
  }, []);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(id);
  }, [load, refreshKey]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      setFolderId("all");
      setListFilters((prev) => ({ ...prev, dimension: "all" }));
    }, 0);
    return () => window.clearTimeout(id);
  }, [scope]);

  const sources =
    scope === "private" ? privateSources : publicSources;
  const folders =
    scope === "private" ? privateFolders : publicFolders;

  const listBase = useMemo(() => sources, [sources]);
  const showDimensionFilter = scope === "public";

  const scopeRows = useMemo(() => {
    const filters = showDimensionFilter
      ? listFilters
      : { ...listFilters, dimension: "all" as const };
    return listBase.filter((s) => {
      if (requireReady) {
        const linked = linkedPublicCatalogSourceId(s);
        const pub = linked
          ? publicSources.find((row) => row.id === linked)
          : undefined;
        if (!catalogIsIngestedLayer(pub ?? s)) return false;
      }
      return matchesCatalogListFilters(s, filters);
    });
  }, [listBase, listFilters, showDimensionFilter, requireReady, publicSources]);

  const foldersForBar = useMemo(
    () =>
      folders.map((folder) => ({
        ...folder,
        layerCount: scopeRows.filter((source) =>
          sourceInCatalogFolder(source, folder.id, folders),
        ).length,
      })),
    [folders, scopeRows],
  );

  const filtered = useMemo(() => {
    const matched = scopeRows.filter((s) =>
      sourceInCatalogFolder(s, folderId, folders),
    );
    return sortCatalogSources(matched, sort);
  }, [scopeRows, sort, folderId, folders]);

  const paged = useMemo(
    () => sliceCatalogListPage(filtered, page),
    [filtered, page],
  );

  const selectedList = useMemo(() => {
    const all = [...publicSources, ...privateSources];
    return Array.from(selectedIds)
      .map(
        (id) =>
          sourcesById?.get(id) ||
          all.find(
            (s) => s.id === id || linkedPublicCatalogSourceId(s) === id,
          ),
      )
      .filter(Boolean) as CatalogSource[];
  }, [selectedIds, sourcesById, publicSources, privateSources]);

  useEffect(() => {
    onSelectedSources?.(selectedList);
  }, [selectedList, onSelectedSources]);

  const atCap = layersCap != null && selectedIds.size >= layersCap;
  const activeFolderName =
    folders.find((folder) => folder.id === folderId)?.name || "folder";
  const selectableReadyIds: string[] = [];
  for (const source of filtered) {
    const id = selectableCatalogSourceId(source);
    if (selectedIds.has(id) || selectedIds.has(source.id)) continue;
    if (isExcluded(source, excludeSourceIds, excludeLayerIds)) continue;
    if (requireReady) {
      const linked = linkedPublicCatalogSourceId(source);
      const pub = linked
        ? publicSources.find((row) => row.id === linked)
        : undefined;
      const readySource = pub ?? source;
      const ready = catalogIsIngestedLayer(readySource);
      if (!ready) continue;
    }
    selectableReadyIds.push(id);
  }
  const remainingSlots =
    layersCap == null
      ? selectableReadyIds.length
      : Math.max(0, layersCap - selectedIds.size);
  const selectAllCount = Math.min(selectableReadyIds.length, remainingSlots);

  function selectAllReady() {
    const ids = selectableReadyIds.slice(0, remainingSlots);
    for (const id of ids) onToggle(id);
  }

  const pickAnchorRef = useRef<string | null>(null);

  function applyPickedIds(next: Set<string>) {
    for (const id of selectedIds) {
      if (!next.has(id)) onToggle(id);
    }
    for (const id of next) {
      if (!selectedIds.has(id)) onToggle(id);
    }
  }

  function onTableRowClick(
    event: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean; preventDefault: () => void },
    row: CatalogPickRow,
  ) {
    if (!row.selectable) return;
    if (clickAdds) {
      event.preventDefault();
      const next = new Set(selectedIds);
      if (row.checked) next.delete(row.selectableId);
      else if (layersCap == null || next.size < layersCap) next.add(row.selectableId);
      applyPickedIds(next);
      pickAnchorRef.current = row.selectableId;
      return;
    }
    const order = filtered.map((source) =>
      describeCatalogPick(source, {
        selectedIds,
        excludeSourceIds,
        excludeLayerIds,
        publicSources,
        folders,
        requireReady,
        atCap,
        excludeLabel,
      }),
    );
    if (event.shiftKey) {
      event.preventDefault();
      const anchor = pickAnchorRef.current;
      const ids = order.map((item) => item.selectableId);
      const from = anchor ? ids.indexOf(anchor) : -1;
      const to = ids.indexOf(row.selectableId);
      if (from === -1 || to === -1) {
        applyPickedIds(new Set([row.selectableId]));
        pickAnchorRef.current = row.selectableId;
        return;
      }
      const start = Math.min(from, to);
      const end = Math.max(from, to);
      const range: string[] = [];
      for (let i = start; i <= end; i++) {
        if (order[i].selectable) range.push(order[i].selectableId);
      }
      const capped = layersCap == null ? range : range.slice(0, layersCap);
      applyPickedIds(new Set(capped));
      return;
    }
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      const next = new Set(selectedIds);
      if (row.checked) next.delete(row.selectableId);
      else if (layersCap == null || next.size < layersCap) next.add(row.selectableId);
      applyPickedIds(next);
      pickAnchorRef.current = row.selectableId;
      return;
    }
    if (selectedIds.size === 1 && row.checked) applyPickedIds(new Set());
    else applyPickedIds(new Set([row.selectableId]));
    pickAnchorRef.current = row.selectableId;
  }
  const capLabel =
    layersCap == null
      ? "Unlimited"
      : String(layersCap);

  async function openInspect(id: string) {
    const privateRow = privateSources.find((s) => s.id === id);
    if (privateRow) {
      const res = await fetch(
        `/api/catalog/private/${privateRow.id}/inspect?limit=200`,
      );
      const data = await res.json().catch(() => ({}));
      const fields = Array.isArray((data as { fields?: unknown }).fields)
        ? (
            data as {
              fields: {
                name: string;
                alias: string;
                type: string;
                description?: string;
              }[];
            }
          ).fields
        : inspectFieldsFromDocument(privateRow);
      const doc = (privateRow.document || {}) as Record<string, unknown>;
      setInspect({
        id: privateRow.id,
        layerId: privateRow.layerId,
        displayTitle: privateRow.displayTitle,
        originalTitle: privateRow.originalTitle,
        description: privateRow.description,
        dimension: privateRow.dimension,
        publisher: typeof doc.publisher === "string" ? doc.publisher : null,
        webPage: typeof doc.webPage === "string" ? doc.webPage : null,
        fields: fields.map((f) => ({
          name: f.name,
          alias: f.alias,
          type: f.type,
          description: f.description || "",
        })),
        studyBoundary: Boolean(privateRow.studyBoundary),
        accessKind: privateRow.accessKind || "file",
        featureCount: privateRow.featureCount,
        apiServiceUrl: privateRow.apiServiceUrl,
      });
      return;
    }
    const publicId = id;
    const res = await fetch(`/api/catalog/sources/${publicId}/inspect`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return;
    setInspect(data as PublicInspect);
  }

  const isPane = variant === "pane";

  return (
    <div
      className={`flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden ${
        isPane ? "px-2.5 py-2" : "mx-auto w-full max-w-5xl px-5 py-4"
      } ${className}`}
    >
      {showHeader ? (
        <h1
          className={`shrink-0 font-semibold tracking-tight text-zinc-950 ${
            isPane ? "text-sm" : "text-center text-xl"
          }`}
        >
          {isPane ? "Add Layer" : "Select Layers"}
        </h1>
      ) : null}

      {showCapBadge && layersCap != null ? (
        <div
          className={`mt-3 flex shrink-0 items-center gap-2.5 ${
            isPane ? "" : "justify-center"
          }`}
        >
          <span className="inline-flex items-center gap-2 rounded-full border border-zinc-200 bg-white px-3.5 py-1.5 text-sm font-medium text-zinc-700 shadow-sm">
            <MapFoldIcon className="size-4" />
            {selectedIds.size} / {capLabel}
          </span>
        </div>
      ) : null}

      {allowedScopes.length > 1 || onUpload || onBulkUpload ? (
        <div className="mt-2 flex shrink-0 flex-wrap items-center gap-1.5">
          {allowedScopes.length > 1 ? (
            <div className="flex rounded-md border border-zinc-200 bg-white p-0.5 text-[11px] font-medium">
              {allowedScopes.map((id) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    pickAnchorRef.current = null;
                    setScope(id);
                    setPage(0);
                  }}
                  className={`rounded px-2 py-1 ${
                    scope === id
                      ? "bg-zinc-900 text-white"
                      : "text-zinc-500 hover:text-zinc-800"
                  }`}
                >
                  {SCOPE_LABELS[id]}
                </button>
              ))}
            </div>
          ) : null}
          {onUpload || onBulkUpload ? (
            onBulkUpload && onUpload ? (
              <div className="ml-auto inline-flex overflow-hidden rounded-md">
                <button
                  type="button"
                  onClick={onUpload}
                  disabled={uploadLocked}
                  className="btn-accent !rounded-none !rounded-l-md disabled:cursor-not-allowed disabled:opacity-45"
                  title={uploadLocked ? uploadLockedHint : "Add One Source"}
                >
                  Single Source
                </button>
                <button
                  type="button"
                  onClick={onBulkUpload}
                  disabled={uploadLocked}
                  className="btn-accent !rounded-none !rounded-r-md border-l border-white/25 disabled:cursor-not-allowed disabled:opacity-45"
                  title={uploadLocked ? uploadLockedHint : "Add Several Files or Links"}
                >
                  Multiple Sources
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => (onUpload ?? onBulkUpload)?.()}
                disabled={uploadLocked}
                title={uploadLocked ? uploadLockedHint : "Upload or Register a New Source"}
                className="btn-accent ml-auto disabled:cursor-not-allowed disabled:opacity-45"
              >
                ↑ Upload
              </button>
            )
          ) : null}
        </div>
      ) : null}

      <div className="mt-2 shrink-0">
        <CatalogListToolbar
          filters={listFilters}
          sort={sort}
          totalCount={scopeRows.length}
          filteredCount={filtered.length}
          loading={loading}
          showDimensionFilter={showDimensionFilter}
          searchPlaceholder={
            scope === "private" ? "Search Layers From Projects" : "Search Library"
          }
          onChange={setListFilters}
          onSortChange={setSort}
          onClear={() => setListFilters(DEFAULT_CATALOG_LIST_FILTERS)}
          page={paged.page}
          onPageChange={setPage}
        />
        {loading ? (
          <div
            className="mt-2 flex items-center gap-1.5"
            aria-hidden
          >
            <span className="h-7 w-14 animate-pulse rounded-full bg-zinc-200" />
            <span className="h-7 w-40 animate-pulse rounded-full bg-zinc-200" />
          </div>
        ) : (
        <CatalogFolderBar
          folders={foldersForBar}
          totalCount={scopeRows.length}
          activeId={folderId}
          onGrey={!isPane}
          onSelect={(id) => {
            pickAnchorRef.current = null;
            setFolderId(id);
            setPage(0);
          }}
        />
        )}
        {selectAllCount > 0 && !loading ? (
          <div className="mt-1 flex justify-end">
            <button
              type="button"
              onClick={selectAllReady}
              className="text-[11px] font-medium text-zinc-600 hover:text-zinc-900"
            >
              {folderId === "all"
                ? `Select all (${selectAllCount})`
                : `Select all in ${activeFolderName} (${selectAllCount})`}
            </button>
          </div>
        ) : null}
      </div>

      {atCap ? (
        <p className="mt-2 shrink-0 text-center text-[11px] text-amber-800">
          A project holds up to {capLabel} layers. Deselect one to add another.
        </p>
      ) : null}
      {error ? (
        <p className="mt-2 shrink-0 text-center text-[11px] text-red-600">
          {error}
        </p>
      ) : null}

      <div
        className={`mt-2 min-h-0 flex-1 basis-0 overflow-hidden ${
          isPane
            ? ""
            : "flex flex-col rounded-xl bg-white shadow-sm ring-1 ring-zinc-200"
        }`}
      >
        {loading ? (
          <div
            className="flex flex-col gap-2.5 px-4 py-4"
            role="status"
            aria-label="Loading layers"
          >
            {[0, 1, 2, 3, 4].map((row) => (
              <div
                key={row}
                className="h-7 animate-pulse rounded-md bg-zinc-100"
                style={{ width: `${92 - row * 6}%` }}
              />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <EmptyBox
            title={
              scope === "private"
                ? "Layers you make or upload in a project appear here"
                : sources.length === 0
                  ? "The Library is empty. Add data in Home > Catalog."
                  : "Nothing matches these filters"
            }
          />
        ) : isPane ? (
          <ul className="no-scrollbar h-full space-y-1.5 overflow-y-auto overscroll-contain pr-0.5">
            {paged.items.map((s) => {
              const row = describeCatalogPick(s, {
                selectedIds,
                excludeSourceIds,
                excludeLayerIds,
                publicSources,
                folders,
                requireReady,
                atCap,
                excludeLabel,
              });
              const locked = clickSelect ? !row.selectable : row.disabled;
              return (
                <li key={s.id}>
                  <div
                    role={clickSelect ? undefined : "checkbox"}
                    aria-selected={clickSelect ? row.checked : undefined}
                    aria-checked={clickSelect ? undefined : row.checked}
                    aria-disabled={locked || undefined}
                    tabIndex={locked ? -1 : 0}
                    onMouseDown={(e) => {
                      if (clickSelect && e.shiftKey) e.preventDefault();
                    }}
                    onClick={(e) => {
                      if (clickSelect) onTableRowClick(e, row);
                      else if (!locked) onToggle(row.selectableId);
                    }}
                    onKeyDown={(e) => {
                      if (locked) return;
                      if (e.key !== "Enter" && e.key !== " ") return;
                      e.preventDefault();
                      if (clickSelect) onTableRowClick(e, row);
                      else onToggle(row.selectableId);
                    }}
                    className={`flex cursor-pointer items-center gap-2.5 rounded-lg border bg-white px-2.5 py-2 select-none ${
                      row.checked
                        ? clickSelect
                          ? "border-zinc-200 shadow-[inset_0_0_0_2px_#18181b]"
                          : "border-zinc-800 shadow-sm"
                        : row.alreadyInProject
                          ? "border-zinc-200 bg-zinc-50"
                          : "border-zinc-200 hover:border-zinc-300"
                    } ${locked ? "cursor-not-allowed opacity-50" : ""}`}
                  >
                    {clickSelect ? null : (
                      <input
                        type="checkbox"
                        className="pointer-events-none shrink-0"
                        checked={row.checked}
                        disabled={locked}
                        readOnly
                        tabIndex={-1}
                        aria-hidden
                      />
                    )}
                    <span className="shrink-0 text-zinc-500">
                      {s.studyBoundary ? (
                        <StudyBoundaryIcon className="size-4" />
                      ) : (
                        <MapFoldIcon className="size-4" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-zinc-950">
                        <span className="truncate">{s.displayTitle}</span>
                        {isLiveSource(s) ? <LiveBadge /> : null}
                        {isLiveSource(s) ? (
                          <LiveRefreshCaption at={s.lastRefreshedAt} />
                        ) : null}
                        {row.alreadyInProject ? (
                          <span className="shrink-0 rounded-full border border-zinc-200 bg-white px-1.5 py-px text-[9px] font-medium tracking-wide text-zinc-500 uppercase">
                            {excludeLabel}
                          </span>
                        ) : null}
                      </p>
                      {catalogCitationLine(s.document) ? (
                        <p className="mt-0.5 line-clamp-1 text-[11px] text-zinc-500">
                          {catalogCitationLine(s.document)}
                        </p>
                      ) : null}
                      <p className="mt-0.5 line-clamp-1 text-[11px] text-zinc-500">
                        {row.geomLabel}
                        {row.entriesLabel !== "—"
                          ? ` · ${row.entriesLabel} Entries`
                          : ""}
                        {row.sizeLabel !== "—" ? ` · ${row.sizeLabel}` : ""}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${ingestTone(row.ingestLabel)}`}
                      title={
                        row.ingestLabel === "In Project"
                          ? "Already staged on this project"
                          : row.ingestLabel === "Ready"
                            ? "Ingested geospatial layer"
                            : row.ingestLabel === "Ingesting"
                              ? "Ingest in progress"
                              : row.ingestLabel === "Error"
                                ? "Ingest failed"
                                : "Waiting for ingest"
                      }
                    >
                      {row.ingestLabel}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void openInspect(s.id);
                      }}
                      className="flex size-8 shrink-0 items-center justify-center self-center rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800"
                      aria-label={`Inspect ${s.displayTitle}`}
                      title="Layer details"
                    >
                      <InfoIcon className="size-5" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="min-h-0 flex-1 overflow-auto">
            <table className="w-full border-collapse text-left text-xs select-none">
              <thead className="sticky top-0 z-10 bg-zinc-50 text-[10px] font-medium tracking-wide text-zinc-500 uppercase">
                <tr className="border-b border-zinc-200">
                  <th className="px-3 py-2 font-medium">Layer</th>
                  <th className="px-2 py-2 font-medium">Folder</th>
                  <th className="px-2 py-2 font-medium">Type</th>
                  <th className="px-2 py-2 font-medium">Entries</th>
                  <th className="px-2 py-2 font-medium">Size</th>
                  <th className="px-2 py-2 font-medium">Status</th>
                  <th className="w-10 px-2 py-2" />
                </tr>
              </thead>
              <tbody>
                {paged.items.map((s) => {
                  const row = describeCatalogPick(s, {
                    selectedIds,
                    excludeSourceIds,
                    excludeLayerIds,
                    publicSources,
                    folders,
                    requireReady,
                    atCap,
                    excludeLabel,
                  });
                  return (
                    <tr
                      key={s.id}
                      aria-selected={row.checked}
                      aria-disabled={!row.selectable || undefined}
                      tabIndex={row.selectable ? 0 : -1}
                      onMouseDown={(e) => {
                        if (e.shiftKey) e.preventDefault();
                      }}
                      onClick={(e) => onTableRowClick(e, row)}
                      onKeyDown={(e) => {
                        if (e.key !== "Enter" && e.key !== " ") return;
                        e.preventDefault();
                        onTableRowClick(e, row);
                      }}
                      className={`cursor-pointer border-b border-zinc-100 last:border-b-0 ${
                        row.checked
                          ? "shadow-[inset_0_0_0_2px_#18181b]"
                          : row.alreadyInProject
                            ? "bg-zinc-50/70"
                            : "hover:bg-zinc-50"
                      } ${row.selectable ? "" : "cursor-not-allowed opacity-50"}`}
                    >
                      <td className="max-w-[16rem] px-3 py-2.5">
                        <span className="flex flex-wrap items-center gap-1.5 font-semibold text-zinc-950">
                          <span className="truncate">{s.displayTitle}</span>
                          {isLiveSource(s) ? <LiveBadge /> : null}
                          {isLiveSource(s) ? (
                            <LiveRefreshCaption at={s.lastRefreshedAt} />
                          ) : null}
                        </span>
                      </td>
                      <td className="px-2 py-2.5 text-zinc-600">{row.folderLabel}</td>
                      <td className="px-2 py-2.5 text-zinc-600">{row.geomLabel}</td>
                      <td className="px-2 py-2.5 tabular-nums text-zinc-600">
                        {row.entriesLabel}
                      </td>
                      <td className="px-2 py-2.5 text-zinc-600">{row.sizeLabel}</td>
                      <td className="px-2 py-2.5">
                        <span
                          className={`inline-flex rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${ingestTone(row.ingestLabel)}`}
                        >
                          {row.ingestLabel}
                        </span>
                      </td>
                      <td className="px-2 py-2.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void openInspect(s.id);
                          }}
                          className="flex size-7 items-center justify-center rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800"
                          aria-label={`Inspect ${s.displayTitle}`}
                          title="Layer details"
                        >
                          <InfoIcon className="size-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showSelectedTray ? (
        <div className="mt-2 shrink-0 rounded-lg border border-zinc-200 bg-white px-2.5 py-2">
          <div className="flex items-center justify-between text-[10px] font-medium tracking-wide text-zinc-400 uppercase">
            <span>Selected</span>
            <span>
              {layersCap == null
                ? selectedIds.size
                : `${selectedIds.size} / ${capLabel}`}
            </span>
          </div>
          {selectedList.length === 0 ? (
            <p className="mt-1 text-xs text-zinc-400">Nothing Selected Yet</p>
          ) : (
            <div className="no-scrollbar mt-1.5 flex max-h-16 flex-wrap gap-1 overflow-y-auto">
              {selectedList.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => onToggle(selectableCatalogSourceId(s))}
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                    showDimensionFilter && isOnboardingDimension(s.dimension)
                      ? DIMENSION_STYLES[s.dimension].chip
                      : "border-zinc-200 bg-zinc-100 text-zinc-700"
                  }`}
                >
                  {s.displayTitle}
                  <span aria-hidden>×</span>
                </button>
              ))}
            </div>
          )}
        </div>
      ) : null}

      {inspect ? (
        <SourceInspectPopup
          key={inspect.id}
          data={inspect}
          onClose={() => setInspect(null)}
        />
      ) : null}
    </div>
  );
}

function selectableCatalogSourceId(s: CatalogSource): string {
  return linkedPublicCatalogSourceId(s) || s.id;
}

function ingestTone(label: string): string {
  if (label === "Ready" || label === "In Project") {
    return "border-emerald-200 bg-emerald-50 text-emerald-800";
  }
  if (label === "Ingesting") return "border-sky-200 bg-sky-50 text-sky-800";
  if (label === "Error") return "border-rose-200 bg-rose-50 text-rose-800";
  return "border-zinc-200 bg-zinc-50 text-zinc-600";
}

type CatalogPickRow = ReturnType<typeof describeCatalogPick>;

function describeCatalogPick(
  s: CatalogSource,
  opts: {
    selectedIds: Set<string>;
    excludeSourceIds?: Set<string>;
    excludeLayerIds?: Set<string>;
    publicSources: CatalogSource[];
    folders: CatalogFolder[];
    requireReady: boolean;
    atCap: boolean;
    excludeLabel: string;
  },
) {
  const selectableId = selectableCatalogSourceId(s);
  const checked = opts.selectedIds.has(selectableId) || opts.selectedIds.has(s.id);
  const alreadyInProject = isExcluded(
    s,
    opts.excludeSourceIds,
    opts.excludeLayerIds,
  );
  const linked = linkedPublicCatalogSourceId(s);
  const pub = linked
    ? opts.publicSources.find((row) => row.id === linked)
    : undefined;
  const readySource = pub ?? s;
  const ready = catalogIsIngestedLayer(readySource);
  const blockedByReady = opts.requireReady && !ready && !checked;
  const disabled = alreadyInProject || (!checked && opts.atCap) || blockedByReady;
  const geom = catalogTypeLabel(s);
  const folderLabel = s.folderId
    ? opts.folders.find((folder) => folder.id === s.folderId)?.name || "Folder"
    : "Unfiled";
  const ingestLabel = alreadyInProject
    ? "In Project"
    : ready
      ? "Ready"
      : readySource.ingestStatus === "ingesting"
        ? "Ingesting"
        : readySource.ingestStatus === "error"
          ? "Error"
          : "Waiting";
  return {
    selectableId,
    checked,
    disabled,
    selectable: !alreadyInProject && !blockedByReady,
    alreadyInProject,
    geomLabel: geom !== "—" ? geom : "Source",
    sizeLabel: catalogSourceSizeLabel(readySource),
    folderLabel,
    entriesLabel:
      ready && s.featureCount ? s.featureCount.toLocaleString() : "—",
    ingestLabel,
  };
}

function inspectFieldsFromDocument(s: CatalogSource): {
  name: string;
  alias: string;
  type: string;
  description?: string;
}[] {
  const raw = s.document?.fields;
  if (!Array.isArray(raw)) return [];
  return raw
    .map((row) => {
      if (!row || typeof row !== "object" || Array.isArray(row)) return null;
      const rec = row as Record<string, unknown>;
      const name = String(rec.name || "").trim();
      if (!name) return null;
      return {
        name,
        alias: String(rec.alias || ""),
        type: String(rec.type || "string"),
        description: String(rec.description || ""),
      };
    })
    .filter(Boolean) as {
    name: string;
    alias: string;
    type: string;
    description?: string;
  }[];
}

function isExcluded(
  s: CatalogSource,
  excludeSourceIds?: Set<string>,
  excludeLayerIds?: Set<string>,
): boolean {
  if (excludeSourceIds?.has(s.id)) return true;
  const linked = linkedPublicCatalogSourceId(s);
  if (linked && excludeSourceIds?.has(linked)) return true;
  if (excludeLayerIds?.has(s.layerId)) return true;
  return false;
}

function EmptyBox({ title }: { title: string }) {
  return (
    <div className="flex h-full min-h-0 items-center justify-center rounded-lg border border-dashed border-zinc-300 bg-white">
      <p className="text-xs text-zinc-400">{title}</p>
    </div>
  );
}

