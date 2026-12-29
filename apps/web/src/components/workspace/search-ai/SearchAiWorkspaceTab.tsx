"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownAZ,
  ArrowUpAZ,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileJson,
  FileSpreadsheet,
  FolderOpen,
  Layers,
  Loader2,
  Pause,
  Play,
  Search,
  Upload,
  X,
} from "lucide-react";

import type { ProjectLayer } from "@/lib/projects";
import { apiDetailMessage } from "@/lib/api-detail";
import { rankFieldsForDisplay } from "@/lib/field-priority";
import {
  getProjectUploadBlob,
  listProjectUploads,
  looksLikeExcelFile,
  parseCsvGrid,
  parseTabularFile,
  saveProjectUpload,
  tabularRecordsToCsv,
  tableFromGrid,
  TABULAR_UPLOAD_ACCEPT,
} from "@/lib/project-uploads";
import type { LibraryFolder } from "@/lib/library-folders";
import {
  applySearchAiRowFilter,
  buildRowQuery,
  emptySearchAiRowFilter,
  emptySearchAiSession,
  parseLooseListText,
  sampleSearchAiRowsForTest,
  sampleSearchAiIndices,
  searchAiRowKey,
  attachSearchAiRowIndices,
  resolveSearchAiResultIndex,
  SEARCH_AI_FILTER_OPS,
  SEARCH_AI_LOAD_CAP,
  SEARCH_AI_ROW_CAP,
  SEARCH_AI_DOMAIN_PRESETS,
  SEARCH_AI_GENERIC_QUESTION_TEMPLATES,
  SEARCH_AI_WWTP_QUESTION_TEMPLATES,
  emptySearchAiResearchQuestion,
  validateSearchAiResearchQuestions,
  warnSearchAiResearchQuestions,
  suggestFieldMap,
  validateSearchAiInput,
  type SearchAiConfidenceTier,
  type SearchAiFilterOp,
  type SearchAiResearchQuestion,
  type SearchAiRowResult,
  type SearchAiSession,
  type SearchAiTestSampleOptions,
  type SearchAiResearchEffort,
} from "@/lib/search-ai";
import type { DocsAiLibraryEntry } from "@/lib/docs-ai";
import { DOCS_AI_BUNDLE_EXTRACT_VERSION } from "@/lib/docs-ai";
import type { ProjectMapBlockTarget } from "@/lib/workspace-board";

type Props = {
  projectId: string;
  session: SearchAiSession;
  onChange: (next: SearchAiSession) => void;
  projectLayers: ProjectLayer[];
  /** Map blocks across all project tabs for Export as Layer. */
  mapTargets?: ProjectMapBlockTarget[];
  libraryFolders: LibraryFolder[];
  onLibraryFoldersChange: (next: LibraryFolder[]) => void;
  onOpenSpreadsheet: (uploadFileId: string, filename: string) => void;
  onCommitBundle?: (entry: DocsAiLibraryEntry) => void;
  /** Open one library bundle in a Bundles tab (folder-filtered when possible). */
  onOpenLibraryBundle?: (entryId: string) => void;
  /** Open a Bundles tab listing every library entry in this folder. */
  onOpenLibraryFolder?: (
    folderId: string,
    opts?: {
      focusEntryId?: string | null;
      /** Merge into library and show (same snapshot as open). */
      seedEntries?: DocsAiLibraryEntry[];
    },
  ) => void;
  /** Batch-commit General Search bundles (preferred over one-by-one). */
  onCommitBundles?: (entries: DocsAiLibraryEntry[]) => void;
  /**
   * Clear prior Search AI job chrome (Bundles/Answers tabs, job folders, library
   * entries) while keeping Dataset AI seed data on the Search AI tab.
   */
  onClearSearchAiJobs?: () => void;
  onToast?: (msg: string) => void;
  onProjectLayersRefresh?: () => void;
  /** Attach exported project layer onto a chosen map block (or create one). */
  onAttachLayerToMap?: (
    layer: ProjectLayer,
    mapBlockId: string | null,
  ) => void;
  /** Project Settings → Workspace: how Test samples entries. */
  testSample?: SearchAiTestSampleOptions;
};

type RunPayload = {
  id: string;
  status: string;
  rowCount: number;
  doneCount: number;
  errorMessage?: string | null;
  config?: Record<string, unknown> | null;
  geocodeDiag?: {
    version?: string;
    placesKeyPresent?: boolean;
    placesProbeOk?: boolean;
    placesProbeError?: string | null;
    placesHttp?: number | null;
  } | null;
  rows: SearchAiRowResult[];
};

const TIER_ORDER: SearchAiConfidenceTier[] = [
  "high",
  "medium",
  "low",
  "unresolved",
];

function formatCount(n: number): string {
  return n.toLocaleString();
}

function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function csvEscape(v: string): string {
  if (/[",\n\r]/.test(v)) return `"${v.replace(/"/g, '""')}"`;
  return v;
}

function acceptedExportRows(rows: SearchAiRowResult[]): SearchAiRowResult[] {
  // Export every row that has coordinates; confidence stays on the feature as `tier`.
  return rows.filter(
    (r) =>
      r.chosen &&
      typeof r.chosen.lat === "number" &&
      typeof r.chosen.lng === "number",
  );
}

function allExportRows(rows: SearchAiRowResult[]): SearchAiRowResult[] {
  return rows;
}

function exportBaseName(session: SearchAiSession): string {
  return (
    session.uploadFilename?.replace(/\.(csv|xlsx|xls)$/i, "") ||
    "Search AI Points"
  );
}

/** Build a Bundles entry from General Search evidence when the API omitted bundle. */
function bundleFromGeneralSearchEvidence(
  r: SearchAiRowResult,
  title: string,
): DocsAiLibraryEntry["bundle"] | null {
  const ev =
    r.evidence && typeof r.evidence === "object"
      ? (r.evidence as Record<string, unknown>)
      : {};
  const existing =
    ev.bundle && typeof ev.bundle === "object"
      ? (ev.bundle as DocsAiLibraryEntry["bundle"])
      : null;
  const answer =
    typeof ev.answer === "string" ? ev.answer.trim() : "";
  const hitsRaw = Array.isArray(ev.hits) ? ev.hits : [];
  const fromCandidates = (r.candidates || []).map((c) => ({
    title: c.label || c.url || "",
    url: c.url || "",
    snippet: c.snippet || "",
  }));
  const hits =
    hitsRaw.length > 0
      ? hitsRaw
          .filter((h): h is Record<string, unknown> => !!h && typeof h === "object")
          .map((h) => ({
            title: String(h.title || h.url || ""),
            url: String(h.url || ""),
            snippet: String(h.snippet || ""),
          }))
      : fromCandidates;
  const sourceItems: string[] = [];
  const sourceSegments: Array<Array<{ text: string; href?: string }>> = [];
  const references: Array<{ label: string; url: string }> = [];
  for (const h of hits) {
    if (!h.url) continue;
    const label = (h.title || h.url).trim() || h.url;
    sourceItems.push(label);
    sourceSegments.push([{ text: label, href: h.url }]);
    references.push({ label, url: h.url });
  }
  // Prefer server-built intelligence bundle (Answers / Key pages / ranked Sources).
  const existingBlocks = Array.isArray(existing?.blocks) ? existing.blocks : [];
  const hasRichExisting =
    existingBlocks.length >= 2 &&
    existingBlocks.some(
      (b) =>
        b &&
        typeof b === "object" &&
        (b.type === "heading" || b.type === "list" || b.type === "paragraph"),
    );
  if (hasRichExisting && existing) {
    const id = String(existing.id || r.detailBundleId || `sai-gs-${r.index}`);
    return {
      ...existing,
      id,
      sourceId: id,
      title: title.slice(0, 200),
      status: "ready",
      extractVersion: Math.max(
        Number(existing.extractVersion) || 0,
        DOCS_AI_BUNDLE_EXTRACT_VERSION,
      ),
    };
  }
  // Prefer rebuilding Summary + linked Sources so Bundles reader keeps them
  // (plain-text source paragraphs are purged as "stale extracts").
  const blocks: DocsAiLibraryEntry["bundle"]["blocks"] = [];
  const summaryText =
    answer ||
    (typeof existing?.blocks?.[0]?.text === "string" &&
    existing.blocks[0].type === "paragraph"
      ? existing.blocks[0].text
      : "") ||
    hits
      .map((h) => h.snippet)
      .filter(Boolean)
      .join(" ")
      .trim();
  if (summaryText) {
    blocks.push({ type: "heading", level: 2, text: "Summary" });
    blocks.push({
      type: "paragraph",
      text:
        summaryText.length > 1200
          ? `${summaryText.slice(0, 1200)}…`
          : summaryText,
    });
  }
  if (sourceItems.length) {
    blocks.push({ type: "heading", level: 2, text: "Sources" });
    blocks.push({
      type: "list",
      items: sourceItems,
      itemSegments: sourceSegments,
    });
  } else if (existing && Array.isArray(existing.blocks) && existing.blocks.length) {
    // Keep prior blocks when we have no hit URLs to rebuild from.
    for (const b of existing.blocks) blocks.push(b);
  }
  if (!blocks.length && !existing) return null;
  if (!blocks.length && existing) return existing;
  const id = String(existing?.id || r.detailBundleId || `sai-gs-${r.index}`);
  return {
    ...(existing || { extractVersion: DOCS_AI_BUNDLE_EXTRACT_VERSION }),
    id,
    sourceId: id,
    title: title.slice(0, 200),
    pageUrl:
      hits.find((h) => h.url)?.url ||
      existing?.pageUrl ||
      references[0]?.url ||
      null,
    status: "ready",
    blocks,
    references: references.length
      ? references
      : existing?.references || [],
    extractVersion: Math.max(
      Number(existing?.extractVersion) || 0,
      DOCS_AI_BUNDLE_EXTRACT_VERSION,
    ),
  };
}

/** Build library entries from a completed General Search run payload. */
function libraryEntriesFromGeneralSearchRun(
  payload: { rows?: SearchAiRowResult[] } | null | undefined,
  folderId: string,
  fieldMap: SearchAiSession["fieldMap"],
): DocsAiLibraryEntry[] {
  if (!payload?.rows?.length || !folderId) return [];
  const out: DocsAiLibraryEntry[] = [];
  const nameKey = fieldMap.displayName || fieldMap.name;
  for (const r of payload.rows) {
    const provisionalTitle =
      (nameKey && String((r.source || {})[nameKey] || "").trim()) ||
      r.query ||
      "Bundle";
    const bundle = bundleFromGeneralSearchEvidence(r, provisionalTitle);
    if (!bundle) continue;
    const title = provisionalTitle || String(bundle.title || r.query || "Bundle");
    const id = String(bundle.id || r.detailBundleId || `sai-gs-${r.index}`);
    out.push({
      id,
      title,
      pageUrl: bundle.pageUrl || null,
      bundle: {
        ...bundle,
        id,
        sourceId: String(bundle.sourceId || id),
        title,
        status: "ready",
        blocks: Array.isArray(bundle.blocks) ? bundle.blocks : [],
      },
      createdAt: new Date().toISOString(),
      folderId,
    });
  }
  return out;
}

export function SearchAiWorkspaceTab({
  projectId,
  session,
  onChange,
  projectLayers,
  mapTargets = [],
  libraryFolders,
  onLibraryFoldersChange,
  onOpenSpreadsheet,
  onCommitBundle,
  onCommitBundles,
  onOpenLibraryBundle,
  onOpenLibraryFolder,
  onClearSearchAiJobs,
  onToast,
  onProjectLayersRefresh,
  onAttachLayerToMap,
  testSample,
}: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [paste, setPaste] = useState("");
  const [busy, setBusy] = useState(false);
  const [run, setRun] = useState<RunPayload | null>(null);
  const sessionRef = useRef(session);
  // Sync from props in an effect so optimistic startRun updates are not
  // wiped by setBusy/setRun re-renders that still see the stale session prop.
  useEffect(() => {
    sessionRef.current = session;
  }, [session]);
  const [tierFilter, setTierFilter] = useState<SearchAiConfidenceTier | "all">(
    "all",
  );
  const [querySort, setQuerySort] = useState<"asc" | "desc" | null>(null);
  /** Multi-select for Run Selected (Dataset AI–style row highlight). */
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(
    () => new Set(),
  );
  const lastClickedIndexRef = useRef<number | null>(null);
  const pollGenRef = useRef(0);
  const openingResultsRef = useRef(false);
  /** Set true only when this mount starts Test/All — never for remount reattach. */
  const autoOpenJobResultsRef = useRef(false);
  useEffect(() => {
    const t = window.setTimeout(() => {
      setSelectedKeys(new Set());
      lastClickedIndexRef.current = null;
    }, 0);
    return () => window.clearTimeout(t);
  }, [session.uploadFileId]);
  const [newFolderName, setNewFolderName] = useState("");
  const [fieldMenuOpen, setFieldMenuOpen] = useState(false);
  const [valueMenuOpen, setValueMenuOpen] = useState(false);
  const [valueQuery, setValueQuery] = useState("");
  const [exportOpen, setExportOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  type PaneSection = "dataset" | "filter" | "fields" | "library" | "configure";
  const [openSections, setOpenSections] = useState<Record<PaneSection, boolean>>(
    {
      dataset: true,
      filter: false,
      fields: false,
      library: false,
      configure: false,
    },
  );
  function toggleSection(section: PaneSection) {
    setOpenSections((s) => ({ ...s, [section]: !s[section] }));
  }
  const ribbonRef = useRef<HTMLDivElement>(null);
  const [exportMapBlockId, setExportMapBlockId] = useState<string>("");
  /** Full parsed table (not persisted on snapshot — rehydrated from upload / preview). */
  const [loadedRows, setLoadedRows] = useState<Record<string, string>[]>(() => {
    const expected = Math.min(
      session.sourceRowCount || 0,
      SEARCH_AI_ROW_CAP,
    );
    if (
      expected > 0 &&
      session.previewRows.length >= expected &&
      session.previewRows.length > 0
    ) {
      return session.previewRows.slice(0, SEARCH_AI_LOAD_CAP);
    }
    return [];
  });
  const [rowsHydrating, setRowsHydrating] = useState(false);
  /** Raw grid so Header Row changes can re-slice columns without re-upload. */
  const [rawGrid, setRawGrid] = useState<string[][]>([]);
  const fieldMenuRef = useRef<HTMLDivElement>(null);
  const valueMenuRef = useRef<HTMLDivElement>(null);
  const valueInputRef = useRef<HTMLInputElement>(null);
  const incompleteCacheToastRef = useRef(false);

  useEffect(() => {
    if (!exportMapBlockId && mapTargets[0]) {
      const id = window.setTimeout(
        () => setExportMapBlockId(mapTargets[0]!.mapBlockId),
        0,
      );
      return () => window.clearTimeout(id);
    } else if (
      exportMapBlockId &&
      mapTargets.length > 0 &&
      !mapTargets.some((t) => t.mapBlockId === exportMapBlockId)
    ) {
      const id = window.setTimeout(
        () => setExportMapBlockId(mapTargets[0]!.mapBlockId),
        0,
      );
      return () => window.clearTimeout(id);
    }
  }, [mapTargets, exportMapBlockId]);

  const patch = useCallback(
    (partial: Partial<SearchAiSession>) => {
      const next = { ...sessionRef.current, ...partial };
      sessionRef.current = next;
      onChange(next);
    },
    [onChange],
  );

  const filteredAll = useMemo(
    () => applySearchAiRowFilter(loadedRows, session.rowFilter),
    [loadedRows, session.rowFilter],
  );

  const runRows = useMemo(() => {
    if (loadedRows.length) {
      return filteredAll.slice(0, SEARCH_AI_ROW_CAP);
    }
    return session.previewRows.slice(0, SEARCH_AI_ROW_CAP);
  }, [loadedRows.length, filteredAll, session.previewRows]);

  const filterActive = Boolean(
    session.rowFilter.column?.trim() && session.rowFilter.value.trim(),
  );

  function applyFilterToSession(
    nextFilter: SearchAiSession["rowFilter"],
    rows: Record<string, string>[] = loadedRows,
  ) {
    const filtered = applySearchAiRowFilter(rows, nextFilter).slice(
      0,
      SEARCH_AI_ROW_CAP,
    );
    onChange({
      ...session,
      rowFilter: nextFilter,
      previewRows: filtered,
      sourceRowCount: rows.length || session.sourceRowCount,
    });
  }

  function rebuildFromGrid(
    grid: string[][],
    headerRow: number,
    rowFilter: SearchAiSession["rowFilter"],
  ) {
    const parsed = tableFromGrid(grid, headerRow);
    const capped = parsed.rows.slice(0, SEARCH_AI_LOAD_CAP);
    setLoadedRows(capped);
    const fieldMap = suggestFieldMap(parsed.columns);
    const nextFilter = { ...rowFilter };
    if (!nextFilter.column && fieldMap.state) {
      nextFilter.column = fieldMap.state;
    }
    const filtered = applySearchAiRowFilter(capped, nextFilter).slice(
      0,
      SEARCH_AI_ROW_CAP,
    );
    return {
      columns: parsed.columns,
      capped,
      fieldMap,
      nextFilter,
      filtered,
    };
  }

  const filterValueOptions = useMemo(() => {
    const col = session.rowFilter.column?.trim();
    if (!col || !loadedRows.length) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const row of loadedRows) {
      const raw = String(row[col] ?? "").trim();
      if (!raw || seen.has(raw)) continue;
      seen.add(raw);
      out.push(raw);
      if (out.length >= 500) break;
    }
    out.sort((a, b) => {
      const na = Number(a);
      const nb = Number(b);
      if (
        Number.isFinite(na) &&
        Number.isFinite(nb) &&
        a.trim() !== "" &&
        b.trim() !== ""
      ) {
        return na - nb;
      }
      return a.localeCompare(b, undefined, { sensitivity: "base" });
    });
    return out;
  }, [loadedRows, session.rowFilter.column]);

  async function packageFieldsWithAi(
    columns: string[],
    samples: Record<string, string>[],
    fallback: ReturnType<typeof suggestFieldMap>,
  ): Promise<{
    fieldMap: SearchAiSession["fieldMap"];
    queryColumns: string[];
  }> {
    const fallbackCols = [
      fallback.name,
      fallback.address,
      fallback.city,
      fallback.state,
    ].filter((c): c is string => Boolean(c));
    try {
      const res = await fetch(
        `/api/projects/${projectId}/search-ai/suggest-fields`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            columns,
            samples: samples.slice(0, 3),
          }),
        },
      );
      const data = (await res.json().catch(() => null)) as {
        fieldMap?: SearchAiSession["fieldMap"];
        queryColumns?: string[];
      } | null;
      if (!res.ok || !data?.fieldMap) {
        return { fieldMap: fallback, queryColumns: fallbackCols };
      }
      return {
        fieldMap: { ...fallback, ...data.fieldMap },
        queryColumns: Array.isArray(data.queryColumns)
          ? data.queryColumns.filter((c) => columns.includes(c))
          : fallbackCols,
      };
    } catch {
      return { fieldMap: fallback, queryColumns: fallbackCols };
    }
  }

  const filteredValueOptions = useMemo(() => {
    const q = valueQuery.trim().toLowerCase();
    if (!q) return filterValueOptions;
    return filterValueOptions.filter((v) => v.toLowerCase().includes(q));
  }, [filterValueOptions, valueQuery]);

  useEffect(() => {
    if (!valueMenuOpen) return;
    const id = window.setTimeout(
      () => setValueQuery(session.rowFilter.value || ""),
      0,
    );
    queueMicrotask(() => valueInputRef.current?.focus());
    // Only when the menu opens — don't refocus on each keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    return () => window.clearTimeout(id);
  }, [valueMenuOpen]);

  useEffect(() => {
    if (!fieldMenuOpen && !valueMenuOpen) return;
    function onPointerDown(e: MouseEvent) {
      const t = e.target as Node;
      if (fieldMenuRef.current?.contains(t)) return;
      if (valueMenuRef.current?.contains(t)) return;
      setFieldMenuOpen(false);
      setValueMenuOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [fieldMenuOpen, valueMenuOpen]);

  useEffect(() => {
    if (loadedRows.length) return;
    const expected = Math.min(session.sourceRowCount || 0, SEARCH_AI_ROW_CAP);
    const previewComplete =
      expected > 0 && session.previewRows.length >= expected;

    // Snapshot already has the full (capped) table — use it without IDB.
    if (previewComplete) {
      const id = window.setTimeout(() => {
        setLoadedRows(session.previewRows.slice(0, SEARCH_AI_LOAD_CAP));
      }, 0);
      return () => window.clearTimeout(id);
    }

    let cancelled = false;
    void (async () => {
      let fileId = session.uploadFileId;
      // Dataset AI used to seed filename-only (no uploadFileId). Recover by name.
      if (!fileId && session.uploadFilename) {
        const match = listProjectUploads(projectId).find(
          (e) =>
            e.filename === session.uploadFilename ||
            e.filename.replace(/\.[^.]+$/, "") ===
              session.uploadFilename!.replace(/\.[^.]+$/, ""),
        );
        if (match) fileId = match.id;
      }
      if (!fileId) {
        if (
          expected > session.previewRows.length &&
          !incompleteCacheToastRef.current
        ) {
          incompleteCacheToastRef.current = true;
          onToast?.(
            `Only ${session.previewRows.length} of ${expected} entries are cached. Re-upload the file or Export → Search AI from Dataset AI again.`,
          );
        }
        return;
      }
      const hydrateTimer = window.setTimeout(() => setRowsHydrating(true), 0);
      try {
        const blob = await getProjectUploadBlob(fileId);
        if (!blob || cancelled) return;
        const filename = session.uploadFilename || "data.csv";
        const file = new File([blob], filename, {
          type: blob.type || "text/csv",
        });
        const parsed = await parseTabularFile(file, {
          headerRow: session.headerRow || 1,
        });
        if (cancelled || !parsed.rows.length) return;
        const capped = parsed.rows.slice(0, SEARCH_AI_LOAD_CAP);
        setRawGrid(parsed.grid);
        setLoadedRows(capped);
        const filtered = applySearchAiRowFilter(capped, session.rowFilter).slice(
          0,
          SEARCH_AI_ROW_CAP,
        );
        const cur = sessionRef.current;
        patch({
          columns: parsed.columns.length ? parsed.columns : cur.columns,
          previewRows: filtered,
          sourceRowCount: capped.length,
          uploadFileId: fileId,
          // Keep fieldMap / method / runId / folder — do not re-suggest on reload.
        });
      } catch {
        if (!incompleteCacheToastRef.current) {
          incompleteCacheToastRef.current = true;
          onToast?.(
            "Could not reload the full spreadsheet — re-upload the file to restore all entries.",
          );
        }
      } finally {
        window.clearTimeout(hydrateTimer);
        if (!cancelled) {
          window.setTimeout(() => setRowsHydrating(false), 0);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.uploadFileId, session.uploadFilename, loadedRows.length]);

  const inputError = useMemo(() => {
    const probe: SearchAiSession = {
      ...session,
      previewRows: runRows,
      sourceRowCount: loadedRows.length || session.sourceRowCount,
    };
    return session.stage === "input" && !loadedRows.length
      ? null
      : validateSearchAiInput(probe);
  }, [session, runRows, loadedRows.length]);

  function commitDataset(
    columns: string[],
    rows: Record<string, string>[],
    opts: {
      uploadFileId: string | null;
      uploadFilename: string;
      grid?: string[][];
      headerRow?: number;
      inputMode?: SearchAiSession["inputMode"];
      rowFilter?: SearchAiSession["rowFilter"];
    },
  ) {
    if (opts.grid) setRawGrid(opts.grid);
    const capped = rows.slice(0, SEARCH_AI_LOAD_CAP);
    setLoadedRows(capped);
    const fieldMap = suggestFieldMap(columns);
    const rowFilter = opts.rowFilter || emptySearchAiRowFilter();
    if (!rowFilter.column && fieldMap.state) {
      rowFilter.column = fieldMap.state;
    }
    const filtered = applySearchAiRowFilter(capped, rowFilter).slice(
      0,
      SEARCH_AI_ROW_CAP,
    );
    const queryColumns = [
      fieldMap.name,
      fieldMap.address,
      fieldMap.city,
      fieldMap.state,
    ].filter((c): c is string => Boolean(c));
    patch({
      stage: "configure",
      inputMode: opts.inputMode || session.inputMode,
      uploadFileId: opts.uploadFileId,
      uploadFilename: opts.uploadFilename,
      columns,
      previewRows: filtered,
      sourceRowCount: capped.length,
      headerRow: opts.headerRow ?? session.headerRow ?? 1,
      fieldMap,
      queryColumns,
      rowFilter,
      lastError: null,
      runId: null,
      runStatus: "idle",
    });
    setRun(null);
    void packageFieldsWithAi(columns, capped, fieldMap).then((pkg) => {
      const nextFilter = { ...rowFilter };
      if (!nextFilter.column && pkg.fieldMap.state) {
        nextFilter.column = pkg.fieldMap.state;
      }
      const nextFiltered = applySearchAiRowFilter(capped, nextFilter).slice(
        0,
        SEARCH_AI_ROW_CAP,
      );
      onChange({
        ...session,
        stage: "configure",
        inputMode: opts.inputMode || session.inputMode,
        uploadFileId: opts.uploadFileId,
        uploadFilename: opts.uploadFilename,
        columns,
        previewRows: nextFiltered,
        sourceRowCount: capped.length,
        headerRow: opts.headerRow ?? session.headerRow ?? 1,
        fieldMap: pkg.fieldMap,
        queryColumns: pkg.queryColumns,
        rowFilter: nextFilter,
        lastError: null,
        runId: null,
        runStatus: "idle",
      });
    });
  }

  async function ingestCsvFile(file: File) {
    setBusy(true);
    try {
      const parsed = await parseTabularFile(file, {
        headerRow: session.headerRow || 1,
      });
      if (!parsed.columns.length || !parsed.rows.length) {
        onToast?.("Spreadsheet looks empty");
        return;
      }
      const csvFile = new File([parsed.csvText], parsed.storeFilename, {
        type: "text/csv",
      });
      const entry = await saveProjectUpload({
        projectId,
        file: csvFile,
      });
      commitDataset(parsed.columns, parsed.rows, {
        uploadFileId: entry.id,
        uploadFilename: file.name || entry.filename,
        grid: parsed.grid,
        headerRow: session.headerRow || 1,
        inputMode: "file",
      });
      const n = Math.min(parsed.rows.length, SEARCH_AI_LOAD_CAP);
      const excelNote = looksLikeExcelFile(file)
        ? " (first sheet → CSV)"
        : "";
      onToast?.(
        n < parsed.rows.length
          ? `Loaded first ${formatCount(n)} of ${formatCount(parsed.rows.length)} rows from ${file.name}${excelNote}`
          : `Loaded ${formatCount(n)} rows from ${file.name}${excelNote}`,
      );
    } catch (e) {
      onToast?.(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setBusy(false);
    }
  }

  function ingestPaste() {
    const text = paste.trim();
    if (!text) {
      onToast?.("Paste a CSV or a list of names first");
      return;
    }
    const looksCsv = text.includes(",") && text.includes("\n");
    const headerRow = session.headerRow || 1;
    let columns: string[];
    let rows: Record<string, string>[];
    let grid: string[][] | undefined;
    if (looksCsv) {
      grid = parseCsvGrid(text);
      const parsed = tableFromGrid(grid, headerRow);
      columns = parsed.columns;
      rows = parsed.rows;
    } else {
      const parsed = parseLooseListText(text);
      columns = parsed.columns;
      rows = parsed.rows;
    }
    if (!columns.length || !rows.length) {
      onToast?.("Could not parse pasted text");
      return;
    }
    commitDataset(columns, rows, {
      uploadFileId: null,
      uploadFilename: "pasted-list.csv",
      grid,
      headerRow,
      inputMode: "text",
    });
    onToast?.(
      `Parsed ${formatCount(Math.min(rows.length, SEARCH_AI_LOAD_CAP))} rows`,
    );
  }

  function onHeaderRowChange(nextHeader: number) {
    const headerRow = Math.max(1, Math.floor(nextHeader) || 1);
    if (rawGrid.length) {
      const built = rebuildFromGrid(rawGrid, headerRow, session.rowFilter);
      patch({
        headerRow,
        columns: built.columns,
        previewRows: built.filtered,
        sourceRowCount: built.capped.length,
        fieldMap: built.fieldMap,
        rowFilter: built.nextFilter,
        runId: null,
        runStatus: "idle",
      });
      setRun(null);
      return;
    }
    patch({ headerRow });
  }

  async function startRun(mode: "full" | "test" | "selected" = "full") {
    let indicesForRun: number[] = [];
    if (mode === "test") {
      indicesForRun = sampleSearchAiIndices(runRows.length, testSample);
    } else if (mode === "selected") {
      indicesForRun = runRows
        .map((_, i) => i)
        .filter((i) => selectedKeys.has(searchAiRowKey(i)));
    } else {
      indicesForRun = runRows.map((_, i) => i);
    }
    const rowsForRun = attachSearchAiRowIndices(
      indicesForRun.map((i) => runRows[i]!),
      indicesForRun,
    );
    const probe: SearchAiSession = {
      ...session,
      previewRows: rowsForRun,
      sourceRowCount: loadedRows.length || session.sourceRowCount,
    };
    const err = validateSearchAiInput(probe);
    if (err) {
      onToast?.(err);
      return;
    }
    if (!rowsForRun.length) {
      onToast?.(
        mode === "selected"
          ? "Select one or more entries in the table first"
          : "No rows to run after the filter",
      );
      return;
    }
    if (session.method === "general_search" && session.researchQuestions.length) {
      const qErr = validateSearchAiResearchQuestions(session.researchQuestions);
      if (qErr) {
        onToast?.(qErr);
        return;
      }
      const soft = warnSearchAiResearchQuestions(session.researchQuestions);
      if (soft) onToast?.(soft);
    }
    setExportMenuOpen(false);

    const actionLabel =
      mode === "test" ? "Run Test" : mode === "selected" ? "Run Selected" : "Run All";
    const hadPriorJob =
      Boolean(session.runId || run?.id) ||
      session.runStatus === "completed" ||
      session.runStatus === "paused" ||
      session.runStatus === "error" ||
      session.runStatus === "running" ||
      session.runStatus === "pending";
    if (hadPriorJob) {
      const ok = window.confirm(
        `${actionLabel} will start a new job. Previous Bundles stay in their own folder.\n\nContinue?`,
      );
      if (!ok) return;
      setRun(null);
    }

    // New Bundles folder per job so results stay job-specific.
    let detailFolderId = session.detailFolderId;
    let jobFolderName: string | null = session.jobFolderName;
    let jobLabel: string | null = null;
    if (session.method === "general_search") {
      const base = session.uploadFilename
        ? session.uploadFilename.replace(/\.[^.]+$/, "")
        : "Search AI";
      const stamp = new Date().toLocaleString(undefined, {
        dateStyle: "short",
        timeStyle: "short",
      });
      const jobTag =
        mode === "test" ? "Test" : mode === "selected" ? "Selected" : "All";
      jobLabel = `${jobTag} · ${stamp}`;
      jobFolderName = `Bundles · ${base} · ${jobLabel}`;
      detailFolderId = createDetailFolder(jobFolderName, { skipPatch: true });
    }
    // Only Test / All auto-open Bundles + Answers once when the job completes.
    autoOpenJobResultsRef.current =
      session.method === "general_search" &&
      (mode === "test" || mode === "full");

    const n = rowsForRun.length;
    setBusy(true);
    setRun({
      id: "",
      status: "running",
      rowCount: n,
      doneCount: 0,
      rows: [],
    });
    // Keep full previewRows for the table — never shrink to the job subset.
    const fullPreview = runRows.slice(0, SEARCH_AI_ROW_CAP);
    const nextSession: SearchAiSession = {
      ...session,
      stage: "review",
      runStatus: "running",
      runId: null,
      lastError: null,
      previewRows: fullPreview,
      sourceRowCount: loadedRows.length || session.sourceRowCount,
      detailFolderId: detailFolderId ?? session.detailFolderId,
      jobFolderName: jobFolderName ?? session.jobFolderName,
      jobLabel,
      lastRunMode: mode,
      jobResultsOpenedRunId: null,
    };
    sessionRef.current = nextSession;
    patch({
      stage: "review",
      runStatus: "running",
      runId: null,
      lastError: null,
      previewRows: fullPreview,
      sourceRowCount: loadedRows.length || session.sourceRowCount,
      detailFolderId: detailFolderId ?? session.detailFolderId,
      jobFolderName: jobFolderName ?? session.jobFolderName,
      jobLabel,
      lastRunMode: mode,
      jobResultsOpenedRunId: null,
    });
    try {
      const res = await fetch(`/api/projects/${projectId}/search-ai/runs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rows: rowsForRun,
          config: {
            fieldMap: session.fieldMap,
            queryColumns: session.queryColumns,
            requireInStudyArea: session.requireInStudyArea,
            joinLayerId: session.joinLayerId,
            method: session.method || "find_coordinates",
            goal: session.goal,
            rowFilter: session.rowFilter,
            testSample: mode === "test",
            selectedOnly: mode === "selected",
            intelligencePipeline:
              session.intelligencePipeline === "legacy" ? "legacy" : "v1",
            researchQuestions: session.researchQuestions || [],
            domainContext: (session.domainContext || "").trim(),
            researchEffort:
              session.researchEffort === "quick" ||
              session.researchEffort === "deep"
                ? session.researchEffort
                : "standard",
          },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setRun(null);
        patch({ stage: "configure", runStatus: "idle", runId: null });
        onToast?.(
          res.status === 410
            ? "Use Research."
            : apiDetailMessage(data.detail, "Search AI run failed"),
        );
        return;
      }
      const runId = String(data.id || "");
      patch({ runId, runStatus: "running" });
      onToast?.(
        mode === "test"
          ? `Test run · ${formatCount(n)} of ${formatCount(runRows.length)} entries…`
          : mode === "selected"
            ? `Running ${formatCount(n)} selected ${
                n === 1 ? "entry" : "entries"
              }…`
            : `Search AI running on ${formatCount(n)} ${
                n === 1 ? "entry" : "entries"
              }…`,
      );
      await pollRun(runId);
    } finally {
      setBusy(false);
    }
  }

  async function pauseRun() {
    const runId = session.runId || run?.id;
    if (!runId) {
      onToast?.("Nothing to pause yet");
      return;
    }
    try {
      const res = await fetch(
        `/api/projects/${projectId}/search-ai/runs/${runId}/pause`,
        { method: "POST" },
      );
      const data = (await res.json().catch(() => null)) as
        | (RunPayload & { detail?: string })
        | null;
      if (!res.ok || !data?.id) {
        const detail =
          typeof data?.detail === "string"
            ? data.detail
            : data && typeof data === "object" && "detail" in data
              ? JSON.stringify((data as { detail: unknown }).detail)
              : null;
        onToast?.(
          detail
            ? `Could not pause — ${detail}`
            : `Could not pause (${res.status})`,
        );
        return;
      }
      setRun(data);
      patch({
        runStatus: "paused",
        stage: "review",
        runId: String(data.id),
      });
      onToast?.("Paused — resume anytime");
    } catch {
      onToast?.("Could not pause");
    }
  }

  async function resumeRun() {
    const runId = session.runId || run?.id;
    if (!runId) return;
    setBusy(true);
    patch({ runStatus: "running" });
    try {
      const res = await fetch(
        `/api/projects/${projectId}/search-ai/runs/${runId}/resume`,
        { method: "POST" },
      );
      const data = (await res.json().catch(() => null)) as RunPayload | null;
      if (!res.ok || !data) {
        patch({ runStatus: "paused" });
        onToast?.("Could not resume");
        return;
      }
      setRun(data);
      patch({ runStatus: "running", runId: String(data.id) });
      onToast?.("Resumed");
      await pollRun(String(data.id));
    } finally {
      setBusy(false);
    }
  }

  function resetRun() {
    setExportMenuOpen(false);
    setRun(null);
    autoOpenJobResultsRef.current = false;
    pollGenRef.current += 1;
    onClearSearchAiJobs?.();
    patch({
      runId: null,
      runStatus: "idle",
      stage: "configure",
      lastError: null,
      detailFolderId: null,
      jobFolderName: null,
      jobLabel: null,
      lastRunMode: null,
      jobResultsOpenedRunId: null,
    });
    onToast?.("Search AI jobs cleared — Dataset AI seed kept; ready to run again");
  }

  async function openAnswersSpreadsheet(payload: RunPayload) {
    const questions = (sessionRef.current.researchQuestions || []).filter(
      (q) => String(q.text || "").trim(),
    );
    if (!questions.length) return;

    // One row per facility; per question: answer column + citation column.
    const rows = payload.rows || [];
    if (!rows.length) return;

    const fieldMap = sessionRef.current.fieldMap;
    const nameKey = fieldMap.displayName || fieldMap.name;
    const columns = [
      "Entry",
      ...questions.flatMap((q) => [q.text, `${q.text} · Citation`]),
    ];
    const tableRows: Record<string, string>[] = rows.map((r) => {
      const src = r.source || {};
      const entry =
        (nameKey && String(src[nameKey] || "").trim()) ||
        r.query ||
        `Row ${r.index + 1}`;
      const ev =
        r.evidence && typeof r.evidence === "object"
          ? (r.evidence as Record<string, unknown>)
          : {};
      const answers = Array.isArray(ev.answers)
        ? (ev.answers as Array<Record<string, unknown>>)
        : [];
      const byQ = new Map(
        answers.map((a) => [String(a.questionId || ""), a] as const),
      );
      const byText = new Map(
        answers.map((a) => [String(a.text || "").trim(), a] as const),
      );
      const rec: Record<string, string> = { Entry: entry };
      for (const q of questions) {
        const a = byQ.get(q.id) || byText.get(q.text);
        const status = String(a?.status || "");
        const ans = String(a?.answer || "").trim();
        const citeCol = `${q.text} · Citation`;
        if (status === "answered" && ans) {
          rec[q.text] = ans;
        } else if (status === "not_applicable") {
          rec[q.text] = "N/A";
        } else if (status === "unsupported") {
          rec[q.text] = "Unsupported";
        } else if (status === "unknown" || r.tier === "unresolved") {
          rec[q.text] = "Unknown";
        } else if (status) {
          rec[q.text] = status;
        } else if (
          r.evidence &&
          typeof r.evidence === "object" &&
          String((r.evidence as { pipeline?: string }).pipeline || "") !== "v1"
        ) {
          rec[q.text] = "";
        } else {
          rec[q.text] = "Unknown";
        }
        const cites = Array.isArray(a?.citations)
          ? (a!.citations as Array<Record<string, unknown>>)
          : [];
        rec[citeCol] = cites
          .map((c) => {
            if (!c || typeof c !== "object") return "";
            const url = String(c.url || "").trim();
            const label = String(c.label || "").trim();
            if (url && label && label !== url) return `${label} — ${url}`;
            return url || label;
          })
          .filter(Boolean)
          .join(" | ");
        if (!rec[citeCol] && rec[q.text] === "Unknown") {
          rec[citeCol] = "";
        }
      }
      return rec;
    });

    try {
      const csv = tabularRecordsToCsv(columns, tableRows);
      const base =
        (sessionRef.current.uploadFilename || "Search AI")
          .replace(/\.[^.]+$/, "")
          .trim() || "Search AI";
      const label =
        sessionRef.current.jobLabel ||
        (payload.id ? String(payload.id).slice(0, 8) : "job");
      const filename = `Answers · ${base} · ${label}.csv`;
      const file = new File([csv], filename, { type: "text/csv" });
      const entry = await saveProjectUpload({
        projectId,
        file,
      });
      onOpenSpreadsheet(entry.id, filename);
      onToast?.(
        `Opened answers table (${tableRows.length} rows · ${questions.length} questions)`,
      );
    } catch (err) {
      onToast?.(
        err instanceof Error
          ? `Could not open answers table: ${err.message}`
          : "Could not open answers table",
      );
    }
  }

  async function finishGeneralSearchRun(payload: RunPayload) {
    const runId = String(payload.id || "");
    // Always commit bundles into the job folder (library), even without auto-open.
    const n = commitGeneralSearchBundles(payload);

    const alreadyOpened =
      !runId ||
      sessionRef.current.jobResultsOpenedRunId === runId ||
      openingResultsRef.current;
    const shouldAutoOpen =
      autoOpenJobResultsRef.current &&
      !alreadyOpened &&
      (sessionRef.current.lastRunMode === "test" ||
        sessionRef.current.lastRunMode === "full");

    if (!shouldAutoOpen) {
      if (n > 0 && !sessionRef.current.jobResultsOpenedRunId) {
        // Mark so remount never auto-opens this historic complete either.
        if (runId) patch({ jobResultsOpenedRunId: runId });
      }
      return;
    }

    openingResultsRef.current = true;
    autoOpenJobResultsRef.current = false;
    if (runId) {
      patch({ jobResultsOpenedRunId: runId });
      sessionRef.current = {
        ...sessionRef.current,
        jobResultsOpenedRunId: runId,
      };
    }
    try {
      const folderId = sessionRef.current.detailFolderId;
      if (folderId && onOpenLibraryFolder && n > 0) {
        const seedEntries = libraryEntriesFromGeneralSearchRun(
          payload,
          folderId,
          sessionRef.current.fieldMap,
        );
        onOpenLibraryFolder(folderId, { seedEntries });
      } else if (n === 0) {
        onToast?.(
          "Job finished but no bundles yet — check unresolved rows / TAVILY_API_KEY",
        );
      }
      const hasQuestions =
        (sessionRef.current.researchQuestions || []).filter((q) =>
          String(q.text || "").trim(),
        ).length > 0;
      if (hasQuestions) {
        await openAnswersSpreadsheet(payload);
      }
      // Detect stale API worker still writing legacy summaries without answers.
      const pipelines = (payload.rows || []).map((r) => {
        const ev =
          r.evidence && typeof r.evidence === "object"
            ? (r.evidence as Record<string, unknown>)
            : {};
        return String(ev.pipeline || "");
      });
      const anyV1 = pipelines.some((p) => p === "v1");
      const answeredCount = (payload.rows || []).reduce((n, r) => {
        const ev =
          r.evidence && typeof r.evidence === "object"
            ? (r.evidence as Record<string, unknown>)
            : {};
        const answers = Array.isArray(ev.answers) ? ev.answers : [];
        return (
          n +
          answers.filter(
            (a) =>
              a &&
              typeof a === "object" &&
              String((a as { status?: string }).status || "") === "answered",
          ).length
        );
      }, 0);
      if (hasQuestions && !anyV1) {
        onToast?.(
          "This run used the old Search path (Summary only) — restart the API and re-run with Standard pipeline so Answers fill the table",
        );
      } else if (hasQuestions && anyV1 && answeredCount === 0) {
        onToast?.(
          "Pipeline ran but no question answered from sources (answers stay Unknown — try more specific questions or check extracts)",
        );
      } else {
        onToast?.(
          n > 0
            ? `Search AI finished · ${n} bundles · opened Bundles${
                hasQuestions ? " + Answers table" : ""
              }`
            : "Search AI finished",
        );
      }
    } finally {
      window.setTimeout(() => {
        openingResultsRef.current = false;
      }, 2000);
    }
  }

  async function pollRun(runId: string) {
    const gen = ++pollGenRef.current;
    // ~45 min at 1.5s — v1 intelligence can take ~30–75s per row on Test samples.
    const maxTicks = 1800;
    let lastDone = -1;
    let stagnant = 0;
    for (let i = 0; i < maxTicks; i++) {
      if (pollGenRef.current !== gen) return;
      try {
        const res = await fetch(
          `/api/projects/${projectId}/search-ai/runs/${runId}`,
        );
        const data = (await res.json().catch(() => null)) as RunPayload | null;
        if (pollGenRef.current !== gen) return;
        if (!res.ok || !data) {
          await new Promise((r) => setTimeout(r, 1500));
          continue;
        }
        setRun(data);
        const done = typeof data.doneCount === "number" ? data.doneCount : 0;
        if (done !== lastDone) {
          lastDone = done;
          stagnant = 0;
        } else if (data.status === "running" || data.status === "pending") {
          stagnant += 1;
        }
        // If the worker dies mid-run (reload), done stops moving — soft timeout 4 min stagnant.
        if (
          stagnant >= 160 &&
          (data.status === "running" || data.status === "pending")
        ) {
          onToast?.(
            `Search AI seems stuck at ${done}/${data.rowCount || "?"} — try Resume or re-run. Worker may have restarted.`,
          );
          patch({ runStatus: "paused", stage: "review", runId });
          return;
        }
        if (data.status === "paused") {
          patch({ runStatus: "paused", stage: "review", runId });
          return;
        }
        if (data.status === "completed" || data.status === "error") {
          patch({
            runStatus: data.status === "error" ? "error" : "completed",
            stage: "review",
            runId,
          });
          if (data.status === "error") {
            onToast?.(data.errorMessage || "Search AI failed");
          } else if (sessionRef.current.method === "general_search") {
            await finishGeneralSearchRun(data);
          } else {
            onToast?.("Search AI Finished");
          }
          return;
        }
        if (data.status === "pending" || data.status === "running") {
          patch({ runStatus: data.status });
        }
      } catch {
        /* network blip — keep polling */
      }
      await new Promise((r) => setTimeout(r, 1500));
    }
    if (pollGenRef.current === gen) {
      onToast?.(
        "Search AI poll timed out — open this tab later or click Resume if paused",
      );
    }
  }

  useEffect(() => {
    // Re-attach to in-flight or finished runs after remount / reload.
    // Only start a poll when we lack local run state (avoid duplicate pollers).
    if (
      session.runId &&
      !run &&
      (session.stage === "review" ||
        session.runStatus === "running" ||
        session.runStatus === "pending" ||
        session.runStatus === "paused" ||
        session.runStatus === "completed")
    ) {
      void pollRun(session.runId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.runId]);

  // If the server finished but session still says running, clear the spinner.
  useEffect(() => {
    if (
      run &&
      (run.status === "completed" || run.status === "error") &&
      (session.runStatus === "running" || session.runStatus === "pending")
    ) {
      patch({
        runStatus: run.status === "error" ? "error" : "completed",
        stage: "review",
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run?.status, session.runStatus]);

  async function exportAsLayer() {
    if (!session.runId) return;
    setBusy(true);
    try {
      const res = await fetch(
        `/api/projects/${projectId}/search-ai/runs/${session.runId}/export`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: exportBaseName(session),
            minTier: "all",
          }),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        onToast?.(
          typeof data.detail === "string" ? data.detail : "Export failed",
        );
        return;
      }
      const layer = data.layer as ProjectLayer | undefined;
      if (!layer?.id) {
        onToast?.("Export succeeded but layer payload was missing");
        return;
      }
      onProjectLayersRefresh?.();
      onAttachLayerToMap?.(layer, exportMapBlockId || null);
      setExportOpen(false);
    } finally {
      setBusy(false);
    }
  }

  function exportAsGeoJson() {
    const rows = acceptedExportRows(run?.rows || []);
    if (!rows.length) {
      onToast?.("No rows with coordinates to export");
      return;
    }
    const features = rows.map((r) => {
      const source = { ...(r.source || {}) } as Record<string, unknown>;
      // Prefer identity-like columns via shared ranking (no dataset hardcodes).
      const rankedKeys = rankFieldsForDisplay(Object.keys(source), {
        rows: [source],
      });
      const ordered: Record<string, unknown> = {};
      const used = new Set<string>();
      for (const key of rankedKeys) {
        if (key in source && !used.has(key)) {
          ordered[key] = source[key];
          used.add(key);
        }
      }
      for (const [key, val] of Object.entries(source)) {
        if (!used.has(key)) {
          ordered[key] = val;
          used.add(key);
        }
      }
      return {
        type: "Feature" as const,
        geometry: {
          type: "Point" as const,
          coordinates: [r.chosen!.lng, r.chosen!.lat],
        },
        properties: {
          ...ordered,
          Latitude: r.chosen!.lat,
          Longitude: r.chosen!.lng,
          Address: r.chosen!.label || ordered.Address || "",
          __search_ai_tier: r.tier,
          __search_ai_query: r.query,
          __search_ai_provider: r.chosen!.provider,
          __search_ai_label: r.chosen!.label,
        },
      };
    });
    const fc = {
      type: "FeatureCollection" as const,
      features,
    };
    downloadBlob(
      `${exportBaseName(session)}.geojson`,
      new Blob([JSON.stringify(fc, null, 2)], {
        type: "application/geo+json",
      }),
    );
    onToast?.(`Downloaded ${rows.length} features as GeoJSON`);
    setExportOpen(false);
  }

  function exportAsCsv() {
    const rows = allExportRows(run?.rows || []);
    if (!rows.length) {
      onToast?.("No rows to export");
      return;
    }
    const sourceKeys = new Set<string>();
    for (const r of rows) {
      for (const k of Object.keys(r.source || {})) sourceKeys.add(k);
    }
    const questionMeta: { id: string; text: string }[] = [];
    const seenQ = new Set<string>();
    for (const r of rows) {
      const ev =
        r.evidence && typeof r.evidence === "object"
          ? (r.evidence as Record<string, unknown>)
          : {};
      const answers = Array.isArray(ev.answers) ? ev.answers : [];
      for (const a of answers) {
        if (!a || typeof a !== "object") continue;
        const id = String((a as { questionId?: string }).questionId || "").trim();
        const text = String((a as { text?: string }).text || "").trim();
        if (!id || seenQ.has(id)) continue;
        seenQ.add(id);
        questionMeta.push({ id, text: text || id });
      }
    }
    for (const q of session.researchQuestions || []) {
      if (!seenQ.has(q.id)) {
        seenQ.add(q.id);
        questionMeta.push({ id: q.id, text: q.text || q.id });
      }
    }
    const qCols = questionMeta.flatMap((q) => [
      `Q: ${q.text}`,
      `Q: ${q.text} citations`,
    ]);
    const cols = [
      ...Array.from(sourceKeys),
      "Latitude",
      "Longitude",
      "Address",
      "Tier",
      "Provider",
      "Query",
      "Pipeline",
      "Coverage",
      ...qCols,
    ];
    const lines = [cols.map(csvEscape).join(",")];
    for (const r of rows) {
      const ev =
        r.evidence && typeof r.evidence === "object"
          ? (r.evidence as Record<string, unknown>)
          : {};
      const answers = Array.isArray(ev.answers)
        ? (ev.answers as Array<Record<string, unknown>>)
        : [];
      const byQ = new Map(
        answers.map((a) => [String(a.questionId || ""), a] as const),
      );
      const vals = cols.map((c) => {
        if (c === "Latitude")
          return r.chosen && typeof r.chosen.lat === "number"
            ? String(r.chosen.lat)
            : "";
        if (c === "Longitude")
          return r.chosen && typeof r.chosen.lng === "number"
            ? String(r.chosen.lng)
            : "";
        if (c === "Address") return csvEscape(r.chosen?.label || "");
        if (c === "Tier") return csvEscape(r.tier);
        if (c === "Provider") return csvEscape(r.chosen?.provider || "");
        if (c === "Query") return csvEscape(r.query || "");
        if (c === "Pipeline")
          return csvEscape(String(ev.pipeline || ""));
        if (c === "Coverage")
          return csvEscape(String(ev.coverage || ""));
        if (c.startsWith("Q: ") && c.endsWith(" citations")) {
          const label = c.slice(3, -" citations".length);
          const meta = questionMeta.find((q) => q.text === label);
          const a = meta ? byQ.get(meta.id) : undefined;
          const cites = Array.isArray(a?.citations) ? a!.citations : [];
          const urls = cites
            .map((x) =>
              x && typeof x === "object"
                ? String((x as { url?: string }).url || "")
                : "",
            )
            .filter(Boolean)
            .join("; ");
          return csvEscape(urls);
        }
        if (c.startsWith("Q: ")) {
          const label = c.slice(3);
          const meta = questionMeta.find((q) => q.text === label);
          const a = meta ? byQ.get(meta.id) : undefined;
          if (!a) return "";
          const status = String(a.status || "");
          const ans = String(a.answer || "").trim();
          if (status === "answered" && ans) return csvEscape(ans);
          return csvEscape(status || "");
        }
        return csvEscape(String((r.source || {})[c] ?? ""));
      });
      lines.push(vals.join(","));
    }
    downloadBlob(
      `${exportBaseName(session)}.csv`,
      new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" }),
    );
    onToast?.(`Downloaded ${rows.length} rows as CSV`);
    setExportOpen(false);
  }

  function openExportPane() {
    if (!exportMapBlockId && mapTargets[0]) {
      setExportMapBlockId(mapTargets[0].mapBlockId);
    }
    setExportOpen(true);
  }

  async function detailRow(rowIndex: number) {
    if (!session.runId) return;
    setBusy(true);
    try {
      const res = await fetch(
        `/api/projects/${projectId}/search-ai/runs/${session.runId}/detail`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            rowIndex,
            folderId: session.detailFolderId,
          }),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        onToast?.(
          typeof data.detail === "string" ? data.detail : "Detail failed",
        );
        return;
      }
      const bundle = data.bundle;
      if (bundle && onCommitBundle) {
        const nameKey = session.fieldMap.displayName || session.fieldMap.name;
        const src = run?.rows.find((r) => r.index === rowIndex)?.source || {};
        const title =
          (nameKey && String(src[nameKey] || "").trim()) ||
          bundle.title ||
          "Search AI Bundle";
        onCommitBundle({
          id: String(bundle.id || `sai-${rowIndex}`),
          title,
          pageUrl: bundle.pageUrl || null,
          bundle,
          createdAt: new Date().toISOString(),
          folderId: session.detailFolderId,
        });
        onToast?.(`Bundle saved: ${title}`);
      }
    } finally {
      setBusy(false);
    }
  }

  function commitGeneralSearchBundles(payload: RunPayload): number {
    if (!onCommitBundles && !onCommitBundle) return 0;
    let folderId = sessionRef.current.detailFolderId;
    const preferredName =
      sessionRef.current.jobFolderName ||
      (sessionRef.current.uploadFilename
        ? `Bundles · ${sessionRef.current.uploadFilename.replace(/\.[^.]+$/, "")}`
        : "Bundles · Search AI");
    // Never invent a second folder for the same job — parent libraryFolders can
    // lag one render behind createDetailFolder at startRun.
    if (folderId) {
      if (!libraryFolders.some((f) => f.id === folderId)) {
        onLibraryFoldersChange([
          ...libraryFolders,
          { id: folderId, name: preferredName },
        ]);
      }
    } else {
      folderId = createDetailFolder(preferredName, { skipPatch: true });
      patch({
        detailFolderId: folderId,
        jobFolderName: preferredName,
      });
      sessionRef.current = {
        ...sessionRef.current,
        detailFolderId: folderId,
        jobFolderName: preferredName,
      };
    }
    const entries = libraryEntriesFromGeneralSearchRun(
      payload,
      folderId,
      sessionRef.current.fieldMap,
    );
    if (!entries.length) return 0;
    if (onCommitBundles) {
      onCommitBundles(entries);
    } else {
      for (const entry of entries) onCommitBundle?.(entry);
    }
    return entries.length;
  }

  function createDetailFolder(
    preferredName?: string,
    opts?: { skipPatch?: boolean },
  ): string {
    const name =
      (preferredName || "").trim() ||
      `Search AI · ${new Date().toLocaleDateString()}`;
    const id =
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `folder-${Date.now()}`;
    onLibraryFoldersChange([...libraryFolders, { id, name }]);
    if (!opts?.skipPatch) {
      patch({ detailFolderId: id });
    }
    return id;
  }

  function ensureDetailFolder(
    preferredName?: string,
    opts?: { skipPatch?: boolean },
  ): string | null {
    const existing =
      sessionRef.current.detailFolderId || session.detailFolderId;
    if (existing && libraryFolders.some((f) => f.id === existing)) {
      return existing;
    }
    return createDetailFolder(preferredName, opts);
  }

  const resultsByIndex = useMemo(() => {
    const map = new Map<number, SearchAiRowResult>();
    for (const r of run?.rows || []) {
      map.set(resolveSearchAiResultIndex(r), r);
    }
    return map;
  }, [run]);

  /** Full entry list for the table (never just the last job subset). */
  const tableRows = useMemo(() => {
    type Row = {
      key: string;
      index: number;
      source: Record<string, string>;
      query: string;
      result: SearchAiRowResult | null;
    };
    let rows: Row[] = runRows.map((source, index) => {
      const key = searchAiRowKey(index);
      return {
        key,
        index,
        source,
        query: buildRowQuery(source, session.fieldMap),
        result: resultsByIndex.get(index) || null,
      };
    });
    if (tierFilter !== "all") {
      rows = rows.filter(
        (r) => r.result != null && r.result.tier === tierFilter,
      );
    }
    if (querySort) {
      rows = rows.slice().sort((a, b) => {
        const cmp = a.query.localeCompare(b.query, undefined, {
          sensitivity: "base",
        });
        return querySort === "asc" ? cmp : -cmp;
      });
    }
    return rows;
  }, [runRows, resultsByIndex, session.fieldMap, tierFilter, querySort]);

  function toggleRowSelect(index: number, shiftKey: boolean) {
    if (index < 0 || index >= runRows.length) return;
    const key = searchAiRowKey(index);
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (shiftKey && lastClickedIndexRef.current != null) {
        const a = Math.min(lastClickedIndexRef.current, index);
        const b = Math.max(lastClickedIndexRef.current, index);
        for (let i = a; i <= b; i++) {
          next.add(searchAiRowKey(i));
        }
      } else if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
    lastClickedIndexRef.current = index;
  }

  function selectAllVisible() {
    setSelectedKeys(new Set(tableRows.map((r) => r.key)));
  }

  function clearSelection() {
    setSelectedKeys(new Set());
    lastClickedIndexRef.current = null;
  }

  const tierStats = useMemo(() => {
    const counts: Record<SearchAiConfidenceTier, number> = {
      high: 0,
      medium: 0,
      low: 0,
      unresolved: 0,
    };
    for (const r of run?.rows || []) {
      if (r.tier in counts) counts[r.tier] += 1;
    }
    return counts;
  }, [run]);

  const isWorking =
    busy ||
    session.runStatus === "running" ||
    session.runStatus === "pending" ||
    run?.status === "running" ||
    run?.status === "pending";

  const isPaused =
    session.runStatus === "paused" || run?.status === "paused";

  const showReview =
    Boolean(session.runId) ||
    Boolean(run) ||
    session.runStatus === "running" ||
    session.runStatus === "pending" ||
    session.runStatus === "paused" ||
    session.runStatus === "completed" ||
    session.stage === "review";

  const canExport =
    Boolean(session.runId) &&
    (run?.status === "completed" || session.runStatus === "completed");

  const isGeneralSearch = session.method === "general_search";
  const testSampleCount = sampleSearchAiRowsForTest(
    runRows,
    testSample,
  ).length;
  const testSampleTitle =
    testSample?.mode === "absolute"
      ? `Test on ${formatCount(testSampleCount)} ${
          testSampleCount === 1 ? "entry" : "entries"
        }`
      : `Test on ${formatCount(testSampleCount)} of ${formatCount(runRows.length)} ${
          runRows.length === 1 ? "entry" : "entries"
        }`;

  async function openBundlesFolder() {
    if (!onOpenLibraryFolder) return;
    let folderId =
      sessionRef.current.detailFolderId || session.detailFolderId;
    if (!folderId || !libraryFolders.some((f) => f.id === folderId)) {
      folderId = ensureDetailFolder(
        session.uploadFilename
          ? `Bundles · ${session.uploadFilename.replace(/\.[^.]+$/, "")}`
          : undefined,
      );
    }
    if (!folderId) {
      onToast?.("Could not create a library folder");
      return;
    }
    if (folderId !== sessionRef.current.detailFolderId) {
      patch({ detailFolderId: folderId });
    }
    // Prefer live run rows; after remount, re-fetch completed run so we can seed.
    let payload: RunPayload | null = run;
    if (
      (!payload?.rows?.length) &&
      (session.runId || sessionRef.current.runId)
    ) {
      const runId = session.runId || sessionRef.current.runId!;
      try {
        const res = await fetch(
          `/api/projects/${projectId}/search-ai/runs/${runId}`,
        );
        const data = (await res.json().catch(() => null)) as RunPayload | null;
        if (res.ok && data?.rows?.length) {
          payload = data;
          setRun(data);
        }
      } catch {
        /* keep whatever we have */
      }
    }
    const seedEntries = libraryEntriesFromGeneralSearchRun(
      payload,
      folderId,
      sessionRef.current.fieldMap,
    );
    if (!seedEntries.length) {
      onToast?.(
        "No bundles to open — rows need Summary/Sources (check TAVILY_API_KEY if all unresolved)",
      );
    }
    onOpenLibraryFolder(folderId, { seedEntries });
  }

  const clippedLayers = (projectLayers || []).filter(
    (l) => l.status === "clipped" || l.status === "ready",
  );

  useEffect(() => {
    if (!exportMenuOpen) return;
    function onPointerDown(e: MouseEvent) {
      const root = ribbonRef.current;
      if (root && !root.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [exportMenuOpen]);

  const ribbonBtn =
    "inline-flex h-6 items-center gap-0.5 rounded border border-zinc-200 bg-white px-1.5 text-[9px] font-semibold text-zinc-700 hover:bg-zinc-50 disabled:opacity-40";
  const ribbonBtnAccent =
    "inline-flex h-6 items-center gap-0.5 rounded border border-[var(--accent)] bg-[var(--accent-soft)] px-1.5 text-[9px] font-semibold text-[var(--accent)]";

  const totalLoaded = loadedRows.length || session.sourceRowCount;
  const matchCount = loadedRows.length ? filteredAll.length : session.previewRows.length;
  const willRun = runRows.length;
  const capped = filterActive
    ? filteredAll.length > SEARCH_AI_ROW_CAP
    : totalLoaded > SEARCH_AI_ROW_CAP;

  return (
    <div className="flex h-full min-h-0 bg-white text-zinc-900">
      <aside className="flex w-[320px] shrink-0 flex-col border-r border-zinc-200 bg-zinc-50">
        <div className="flex h-8 shrink-0 items-center border-b border-zinc-200 bg-white px-3">
          <span className="text-[9px] font-semibold text-zinc-700">
            Configuration
          </span>
        </div>
        <div className="no-scrollbar min-h-0 flex-1 space-y-0.5 overflow-y-auto p-2">
          <div>
            <button
              type="button"
              onClick={() => toggleSection("dataset")}
              className="flex w-full items-center gap-1 rounded px-2 py-1.5 text-left hover:bg-white"
            >
              {openSections.dataset ? (
                <ChevronDown className="size-3 shrink-0 text-zinc-400" />
              ) : (
                <ChevronRight className="size-3 shrink-0 text-zinc-400" />
              )}
              <span className="text-[10px] font-semibold tracking-wide text-zinc-500 uppercase">
                Dataset
              </span>
            </button>
            {openSections.dataset ? (
              <div className="space-y-1.5 px-2 pb-2 pt-0.5">
                <div className="flex rounded-md border border-zinc-200 bg-white/80 p-0.5">
                  <button
                    type="button"
                    onClick={() => patch({ inputMode: "file" })}
                    className={`flex-1 rounded px-2 py-1 text-[11px] font-medium ${
                      session.inputMode !== "text"
                        ? "bg-white text-zinc-900 shadow-sm"
                        : "text-zinc-500 hover:text-zinc-700"
                    }`}
                  >
                    File Upload
                  </button>
                  <button
                    type="button"
                    onClick={() => patch({ inputMode: "text" })}
                    className={`flex-1 rounded px-2 py-1 text-[11px] font-medium ${
                      session.inputMode === "text"
                        ? "bg-white text-zinc-900 shadow-sm"
                        : "text-zinc-500 hover:text-zinc-700"
                    }`}
                  >
                    Text Input
                  </button>
                </div>
                <input
                  ref={fileRef}
                  type="file"
                  accept={TABULAR_UPLOAD_ACCEPT}
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void ingestCsvFile(f);
                    e.target.value = "";
                  }}
                />
                {session.inputMode !== "text" ? (
                  <div className="flex items-center gap-1.5">
                    <div className="flex min-w-0 flex-1 overflow-hidden rounded-md border border-zinc-200 bg-white">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => fileRef.current?.click()}
                        title={
                          session.uploadFilename
                            ? "Replace file"
                            : "Open CSV / Excel"
                        }
                        className="inline-flex shrink-0 items-center justify-center border-r border-zinc-200 px-2 py-2 text-zinc-600 hover:bg-zinc-50 disabled:opacity-50"
                      >
                        <Upload className="size-3.5" strokeWidth={1.75} />
                        <span className="sr-only">
                          {session.uploadFilename
                            ? "Replace file"
                            : "Open CSV / Excel"}
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          if (session.uploadFileId) {
                            onOpenSpreadsheet(
                              session.uploadFileId,
                              session.uploadFilename || "data.csv",
                            );
                            return;
                          }
                          fileRef.current?.click();
                        }}
                        title={
                          session.uploadFileId
                            ? "Open spreadsheet (switches to existing tab if open)"
                            : "Open CSV / Excel"
                        }
                        className="inline-flex min-w-0 flex-1 items-center px-2.5 py-2 text-left text-[11px] font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
                      >
                        <span className="min-w-0 truncate">
                          {session.uploadFilename || "Open CSV / Excel"}
                        </span>
                      </button>
                    </div>
                    <button
                      type="button"
                      disabled={!session.uploadFileId}
                      onClick={() => {
                        if (!session.uploadFileId) return;
                        onOpenSpreadsheet(
                          session.uploadFileId,
                          session.uploadFilename || "data.csv",
                        );
                      }}
                      title={
                        session.uploadFileId
                          ? "Open Spreadsheet"
                          : "Upload a file to open it as a spreadsheet"
                      }
                      className={`inline-flex shrink-0 rounded p-1 ${
                        session.uploadFileId
                          ? "text-zinc-500 hover:bg-zinc-100 hover:text-zinc-700"
                          : "cursor-not-allowed text-zinc-300 opacity-40 blur-[0.5px]"
                      }`}
                    >
                      <FileSpreadsheet
                        className="size-3.5"
                        strokeWidth={1.75}
                        aria-hidden
                      />
                      <span className="sr-only">Open Spreadsheet</span>
                    </button>
                  </div>
                ) : (
                  <>
                    <textarea
                      value={paste}
                      onChange={(e) => setPaste(e.target.value)}
                      placeholder="Paste CSV or names (one per line)…"
                      className="h-28 w-full resize-none rounded-md border border-zinc-200 px-2 py-1.5 text-[11px] outline-none focus:border-zinc-300"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={ingestPaste}
                      className="w-full rounded-md border border-zinc-200 px-2 py-1.5 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50"
                    >
                      Parse Paste
                    </button>
                  </>
                )}
              </div>
            ) : null}
          </div>

          {session.columns.length ? (
            <div>
              <button
                type="button"
                onClick={() => toggleSection("filter")}
                className="flex w-full items-center gap-1 rounded px-2 py-1.5 text-left hover:bg-white"
              >
                {openSections.filter ? (
                  <ChevronDown className="size-3 shrink-0 text-zinc-400" />
                ) : (
                  <ChevronRight className="size-3 shrink-0 text-zinc-400" />
                )}
                <span className="text-[10px] font-semibold tracking-wide text-zinc-500 uppercase">
                  Filter Before Run
                </span>
                <span className="ml-auto text-[10px] tabular-nums text-zinc-400">
                  {formatCount(willRun)}
                </span>
              </button>
              {openSections.filter ? (
                <div className="space-y-1.5 px-2 pb-2 pt-0.5">
                  <div className="relative" ref={fieldMenuRef}>
                    <button
                      type="button"
                      onClick={() => {
                        setValueMenuOpen(false);
                        setFieldMenuOpen((o) => !o);
                      }}
                      className="flex h-8 w-full items-center justify-between gap-2 rounded border border-zinc-200 bg-white px-2 text-left text-[11px] text-zinc-800"
                    >
                      <span
                        className={`min-w-0 truncate ${
                          session.rowFilter.column
                            ? "text-zinc-800"
                            : "text-zinc-400"
                        }`}
                      >
                        {session.rowFilter.column || "Field…"}
                      </span>
                      <span className="shrink-0 text-zinc-400">▾</span>
                    </button>
                    {fieldMenuOpen ? (
                      <ul className="absolute left-0 right-0 z-30 mt-1 max-h-48 overflow-auto rounded-md border border-zinc-200 bg-white py-1 shadow-md">
                        {session.rowFilter.column ? (
                          <li>
                            <button
                              type="button"
                              className="w-full px-2.5 py-1.5 text-left text-[11px] text-zinc-500 hover:bg-zinc-50"
                              onClick={() => {
                                applyFilterToSession({
                                  ...session.rowFilter,
                                  column: null,
                                  value: "",
                                });
                                setFieldMenuOpen(false);
                              }}
                            >
                              Clear field
                            </button>
                          </li>
                        ) : null}
                        {session.columns.map((c) => (
                          <li key={c}>
                            <button
                              type="button"
                              className={`w-full px-2.5 py-1.5 text-left text-[11px] hover:bg-zinc-50 ${
                                session.rowFilter.column === c
                                  ? "bg-zinc-100 font-medium text-zinc-900"
                                  : "text-zinc-800"
                              }`}
                              onClick={() => {
                                applyFilterToSession({
                                  ...session.rowFilter,
                                  column: c,
                                  value: "",
                                });
                                setFieldMenuOpen(false);
                              }}
                            >
                              <span className="block break-words whitespace-normal">
                                {c}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-1">
                    <select
                      value={session.rowFilter.op || "eq"}
                      onChange={(e) =>
                        applyFilterToSession({
                          ...session.rowFilter,
                          op: e.target.value as SearchAiFilterOp,
                        })
                      }
                      className="h-8 shrink-0 rounded border border-zinc-200 bg-white px-1.5 text-[11px]"
                    >
                      {SEARCH_AI_FILTER_OPS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                    <div
                      className="relative min-w-0 flex-1"
                      ref={valueMenuRef}
                    >
                      <div
                        className={`flex h-8 items-center gap-1 rounded border border-zinc-200 bg-white px-1.5 ${
                          !session.rowFilter.column ? "opacity-50" : ""
                        }`}
                      >
                        <input
                          ref={valueInputRef}
                          value={
                            valueMenuOpen
                              ? valueQuery
                              : session.rowFilter.value
                          }
                          disabled={!session.rowFilter.column}
                          placeholder="Value…"
                          onFocus={() => {
                            if (!session.rowFilter.column) return;
                            setFieldMenuOpen(false);
                            setValueMenuOpen(true);
                            setValueQuery(session.rowFilter.value || "");
                          }}
                          onChange={(e) => {
                            const next = e.target.value;
                            setValueQuery(next);
                            setValueMenuOpen(true);
                            applyFilterToSession({
                              ...session.rowFilter,
                              value: next,
                            });
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Escape") {
                              setValueMenuOpen(false);
                              valueInputRef.current?.blur();
                            } else if (
                              e.key === "Enter" &&
                              filteredValueOptions.length === 1
                            ) {
                              e.preventDefault();
                              applyFilterToSession({
                                ...session.rowFilter,
                                value: filteredValueOptions[0]!,
                              });
                              setValueQuery(filteredValueOptions[0]!);
                              setValueMenuOpen(false);
                            }
                          }}
                          className="min-w-0 flex-1 bg-transparent text-[11px] outline-none placeholder:text-zinc-400 disabled:cursor-not-allowed"
                        />
                        <button
                          type="button"
                          disabled={!session.rowFilter.column}
                          tabIndex={-1}
                          onClick={() => {
                            if (!session.rowFilter.column) return;
                            setFieldMenuOpen(false);
                            setValueMenuOpen((o) => !o);
                          }}
                          className="shrink-0 px-0.5 text-zinc-400 hover:text-zinc-600 disabled:opacity-50"
                          aria-label="Show values"
                        >
                          ▾
                        </button>
                      </div>
                      {valueMenuOpen && session.rowFilter.column ? (
                        <ul className="absolute left-0 right-0 z-30 mt-1 max-h-48 overflow-auto rounded-md border border-zinc-200 bg-white py-1 shadow-md">
                          {session.rowFilter.value ? (
                            <li>
                              <button
                                type="button"
                                className="w-full px-2.5 py-1.5 text-left text-[11px] text-zinc-500 hover:bg-zinc-50"
                                onClick={() => {
                                  applyFilterToSession({
                                    ...session.rowFilter,
                                    value: "",
                                  });
                                  setValueQuery("");
                                  setValueMenuOpen(false);
                                }}
                              >
                                Clear value
                              </button>
                            </li>
                          ) : null}
                          {filteredValueOptions.length === 0 ? (
                            <li className="px-2.5 py-1.5 text-[11px] text-zinc-400">
                              {filterValueOptions.length === 0
                                ? "No values in this field"
                                : "No matches"}
                            </li>
                          ) : (
                            filteredValueOptions.map((v) => (
                              <li key={v}>
                                <button
                                  type="button"
                                  className={`w-full px-2.5 py-1.5 text-left text-[11px] hover:bg-zinc-50 ${
                                    session.rowFilter.value === v
                                      ? "bg-zinc-100 font-medium text-zinc-900"
                                      : "text-zinc-800"
                                  }`}
                                  onClick={() => {
                                    const nextFilter = {
                                      ...session.rowFilter,
                                      value: v,
                                    };
                                    const filtered = applySearchAiRowFilter(
                                      loadedRows,
                                      nextFilter,
                                    ).slice(0, SEARCH_AI_ROW_CAP);
                                    onChange({
                                      ...session,
                                      rowFilter: nextFilter,
                                      previewRows: filtered,
                                      sourceRowCount:
                                        loadedRows.length ||
                                        session.sourceRowCount,
                                    });
                                    setValueQuery(v);
                                    setValueMenuOpen(false);
                                  }}
                                >
                                  <span className="block break-words whitespace-normal">
                                    {v}
                                  </span>
                                </button>
                              </li>
                            ))
                          )}
                        </ul>
                      ) : null}
                    </div>
                  </div>
                  <p className="text-[10px] tabular-nums text-zinc-500">
                    {formatCount(totalLoaded)} loaded
                    {filterActive
                      ? ` · ${formatCount(matchCount)} match`
                      : ""}
                    {capped
                      ? ` · run capped ${formatCount(SEARCH_AI_ROW_CAP)}`
                      : ""}
                  </p>
                </div>
              ) : null}
            </div>
          ) : null}

          {session.columns.length ? (
            <div>
              <button
                type="button"
                onClick={() => toggleSection("fields")}
                className="flex w-full items-center gap-1 rounded px-2 py-1.5 text-left hover:bg-white"
              >
                {openSections.fields ? (
                  <ChevronDown className="size-3 shrink-0 text-zinc-400" />
                ) : (
                  <ChevronRight className="size-3 shrink-0 text-zinc-400" />
                )}
                <span className="text-[10px] font-semibold tracking-wide text-zinc-500 uppercase">
                  Fields
                </span>
              </button>
              {openSections.fields ? (
                <div className="space-y-1 px-2 pb-2 pt-0.5">
                  <div className="flex items-center gap-2">
                    <span className="w-[5.5rem] shrink-0 text-[10px] font-medium text-zinc-600">
                      Header Row
                    </span>
                    <input
                      type="number"
                      min={1}
                      value={session.headerRow || 1}
                      onChange={(e) =>
                        onHeaderRowChange(Number(e.target.value) || 1)
                      }
                      className="h-6 min-w-0 flex-1 rounded border border-zinc-200 px-1.5 text-[11px]"
                    />
                  </div>
                  {(isGeneralSearch
                    ? ([
                        ["name", "Name *"],
                        ["city", "City"],
                        ["state", "State"],
                        ["displayName", "Label"],
                      ] as const)
                    : ([
                        ["name", "Name *"],
                        ["city", "City"],
                        ["state", "State"],
                        ["address", "Address"],
                        ["displayName", "Label"],
                      ] as const)
                  ).map(([key, label]) => (
                    <div key={key} className="flex items-center gap-2">
                      <span className="w-[5.5rem] shrink-0 truncate text-[10px] font-medium text-zinc-600">
                        {label}
                      </span>
                      <select
                        value={session.fieldMap[key] || ""}
                        onChange={(e) =>
                          patch({
                            fieldMap: {
                              ...session.fieldMap,
                              [key]: e.target.value || null,
                            },
                          })
                        }
                        className="h-6 min-w-0 flex-1 rounded border border-zinc-200 bg-white px-1 text-[11px]"
                      >
                        <option value="">—</option>
                        {session.columns.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          <div>
            <button
              type="button"
              onClick={() => toggleSection("library")}
              className="flex w-full items-center gap-1 rounded px-2 py-1.5 text-left hover:bg-white"
            >
              {openSections.library ? (
                <ChevronDown className="size-3 shrink-0 text-zinc-400" />
              ) : (
                <ChevronRight className="size-3 shrink-0 text-zinc-400" />
              )}
              <span className="text-[10px] font-semibold tracking-wide text-zinc-500 uppercase">
                Library Folder
              </span>
            </button>
            {openSections.library ? (
              <div className="space-y-1.5 px-2 pb-2 pt-0.5">
                <select
                  value={session.detailFolderId || ""}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v === "__new__") {
                      const base =
                        exportBaseName(session).replace(
                          /^Search AI Points$/i,
                          "",
                        ) || "Search AI";
                      createDetailFolder(`Bundles · ${base}`);
                      return;
                    }
                    patch({ detailFolderId: v || null });
                  }}
                  className="h-7 w-full rounded-md border border-zinc-200 bg-white px-2 text-[11px]"
                >
                  <option value="">None</option>
                  {libraryFolders.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                  <option value="__new__">+ New folder…</option>
                </select>
                <div className="flex items-center gap-1">
                  <input
                    value={newFolderName}
                    onChange={(e) => setNewFolderName(e.target.value)}
                    placeholder="New folder name"
                    className="h-7 min-w-0 flex-1 rounded border border-zinc-200 px-2 text-[11px]"
                  />
                  <button
                    type="button"
                    className="h-7 shrink-0 rounded border border-zinc-200 px-2 text-[10px] font-medium text-zinc-600 hover:bg-zinc-50"
                    onClick={() => {
                      const name = newFolderName.trim();
                      if (!name) return;
                      createDetailFolder(name);
                      setNewFolderName("");
                    }}
                  >
                    Add
                  </button>
                </div>
                <button
                  type="button"
                  disabled={!onOpenLibraryFolder}
                  title="Open Sources tab with this folder selected"
                  onClick={() => void openBundlesFolder()}
                  className="inline-flex h-7 w-full items-center justify-center gap-1.5 rounded-md border border-zinc-200 bg-white px-2 text-[10px] font-semibold text-zinc-700 hover:bg-zinc-50 disabled:opacity-40"
                >
                  <FolderOpen className="size-3.5" strokeWidth={1.75} />
                  Open Sources Folder
                </button>
              </div>
            ) : null}
          </div>

          <div>
            <button
              type="button"
              onClick={() => toggleSection("configure")}
              className="flex w-full items-center gap-1 rounded px-2 py-1.5 text-left hover:bg-white"
            >
              {openSections.configure ? (
                <ChevronDown className="size-3 shrink-0 text-zinc-400" />
              ) : (
                <ChevronRight className="size-3 shrink-0 text-zinc-400" />
              )}
              <span className="text-[10px] font-semibold tracking-wide text-zinc-500 uppercase">
                Configure
              </span>
              <span className="ml-auto truncate text-[10px] text-zinc-400">
                Locate
              </span>
            </button>
            {openSections.configure ? (
              <div className="space-y-2 px-2 pb-2 pt-0.5">
                <p className="rounded border border-zinc-100 bg-zinc-50 px-2 py-1.5 text-[10px] leading-snug text-zinc-600">
                  <span className="font-semibold text-zinc-800">Locate</span>{" "}
                  finds addresses / coordinates. Web research lives on{" "}
                  <span className="font-semibold">Research</span>. Sources is a
                  Drive-style library with no search APIs.
                  Locate may later fold into Dataset AI.
                </p>
                <label className="block text-[10px] font-medium text-zinc-600">
                  Method
                  <select
                    value="find_coordinates"
                    disabled
                    className="mt-0.5 block h-7 w-full rounded-md border border-zinc-200 bg-zinc-50 px-2 text-[11px] text-zinc-700"
                  >
                    <option value="find_coordinates">
                      Find Address / Coordinates
                    </option>
                  </select>
                </label>
                {true ? (
                  <>
                    <label className="block text-[10px] font-medium text-zinc-600">
                      Locate goal
                      <select
                        value={session.goal}
                        onChange={(e) =>
                          patch({
                            goal:
                              e.target.value === "coordinates+detail"
                                ? "coordinates+detail"
                                : "coordinates",
                          })
                        }
                        className="mt-0.5 block h-7 w-full rounded-md border border-zinc-200 bg-white px-2 text-[11px]"
                      >
                        <option value="coordinates">Coordinates only</option>
                        <option value="coordinates+detail">
                          Coordinates + Detailed Info
                        </option>
                      </select>
                    </label>
                    <label className="flex items-center gap-1.5 text-[11px] text-zinc-600">
                      <input
                        type="checkbox"
                        checked={session.requireInStudyArea}
                        onChange={(e) =>
                          patch({ requireInStudyArea: e.target.checked })
                        }
                      />
                      Require Inside Study Area
                    </label>
                    <label className="block text-[10px] font-medium text-zinc-600">
                      Join Project Layer
                      <select
                        value={session.joinLayerId || ""}
                        onChange={(e) =>
                          patch({ joinLayerId: e.target.value || null })
                        }
                        className="mt-0.5 block h-7 w-full rounded-md border border-zinc-200 bg-white px-2 text-[11px]"
                      >
                        <option value="">None</option>
                        {clippedLayers.map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.display_title}
                          </option>
                        ))}
                      </select>
                    </label>
                  </>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      </aside>


      <div className="flex min-w-0 flex-1 flex-col bg-[#fafbfc]">
        <div
          ref={ribbonRef}
          className="relative z-40 flex h-8 shrink-0 items-center gap-1 overflow-visible border-b border-zinc-200 bg-white px-1.5"
        >
          {showReview ? (
            <>
              <select
                value={tierFilter}
                aria-label="Filter Confidence"
                title="Filter Confidence"
                onChange={(e) => {
                  const v = e.target.value;
                  setTierFilter(
                    v === "all" ||
                      v === "high" ||
                      v === "medium" ||
                      v === "low" ||
                      v === "unresolved"
                      ? v
                      : "all",
                  );
                }}
                className="h-6 max-w-[8.5rem] rounded border border-zinc-200 bg-white px-1 text-[9px] text-zinc-800"
              >
                <option value="all">
                  All
                  {!isWorking
                    ? ` (${formatCount(
                        tierStats.high +
                          tierStats.medium +
                          tierStats.low +
                          tierStats.unresolved,
                      )})`
                    : ""}
                </option>
                {TIER_ORDER.map((t) => (
                  <option key={t} value={t}>
                    {t.charAt(0).toUpperCase() + t.slice(1)}
                    {!isWorking ? ` (${formatCount(tierStats[t])})` : ""}
                  </option>
                ))}
              </select>
              <button
                type="button"
                title="Sort A to Z"
                aria-label="Sort A to Z"
                aria-pressed={querySort === "asc"}
                onClick={() =>
                  setQuerySort((d) => (d === "asc" ? null : "asc"))
                }
                className={`inline-flex h-6 w-6 items-center justify-center rounded border ${
                  querySort === "asc"
                    ? "border-zinc-900 bg-zinc-900 text-white"
                    : "border-zinc-200 bg-white text-zinc-500 hover:bg-zinc-50 hover:text-zinc-800"
                }`}
              >
                <ArrowDownAZ className="size-3" strokeWidth={1.75} />
              </button>
              <button
                type="button"
                title="Sort Z to A"
                aria-label="Sort Z to A"
                aria-pressed={querySort === "desc"}
                onClick={() =>
                  setQuerySort((d) => (d === "desc" ? null : "desc"))
                }
                className={`inline-flex h-6 w-6 items-center justify-center rounded border ${
                  querySort === "desc"
                    ? "border-zinc-900 bg-zinc-900 text-white"
                    : "border-zinc-200 bg-white text-zinc-500 hover:bg-zinc-50 hover:text-zinc-800"
                }`}
              >
                <ArrowUpAZ className="size-3" strokeWidth={1.75} />
              </button>
              {isWorking || isPaused ? (
                <span className="inline-flex items-center gap-1 text-[9px] font-medium text-amber-800">
                  {isWorking ? (
                    <Loader2 className="size-2.5 animate-spin" />
                  ) : (
                    <Pause className="size-2.5" strokeWidth={2} />
                  )}
                  {isPaused ? "Paused" : "Working"} · {run?.doneCount ?? 0}/
                  {run?.rowCount ?? willRun}
                </span>
              ) : null}
            </>
          ) : null}
          {totalLoaded > 0 ? (
            <>
              <span
                className="max-w-[12rem] truncate text-[9px] font-semibold text-zinc-700"
                title={
                  rowsHydrating
                    ? "Loading entries…"
                    : filterActive
                      ? `${formatCount(willRun)} of ${formatCount(totalLoaded)} entries (filtered)`
                      : loadedRows.length > 0 &&
                          filteredAll.length > SEARCH_AI_ROW_CAP
                        ? `First ${formatCount(SEARCH_AI_ROW_CAP)} of ${formatCount(totalLoaded)} entries`
                        : !loadedRows.length &&
                            session.previewRows.length <
                              Math.min(
                                session.sourceRowCount || 0,
                                SEARCH_AI_ROW_CAP,
                              )
                          ? `Cached ${formatCount(session.previewRows.length)} of ${formatCount(session.sourceRowCount)} — re-upload to restore`
                          : `${formatCount(willRun)} entries`
                }
              >
                {rowsHydrating
                  ? "Loading…"
                  : `${formatCount(willRun)} ${
                      willRun === 1 ? "entry" : "entries"
                    }`}
              </span>
              {selectedKeys.size > 0 ? (
                <span className="text-[9px] font-medium text-[var(--accent)]">
                  {formatCount(selectedKeys.size)} sel
                </span>
              ) : null}
              <button
                type="button"
                disabled={rowsHydrating || tableRows.length < 1}
                title="Select all visible entries"
                onClick={() => selectAllVisible()}
                className={ribbonBtn}
              >
                Select all
              </button>
              {selectedKeys.size > 0 ? (
                <button
                  type="button"
                  title="Clear selection"
                  onClick={() => clearSelection()}
                  className={ribbonBtn}
                >
                  Clear
                </button>
              ) : null}
              {inputError ? (
                <span
                  className="max-w-[10rem] truncate text-[9px] font-medium text-amber-700"
                  title={inputError}
                >
                  {inputError}
                </span>
              ) : null}
            </>
          ) : null}
          <div className="relative ml-auto flex shrink-0 items-center gap-0.5">
            {isWorking ? (
              <button
                type="button"
                disabled={busy && !session.runId && !run?.id}
                onClick={() => void pauseRun()}
                className="inline-flex h-6 items-center gap-0.5 rounded border border-amber-300 bg-amber-50 px-1.5 text-[9px] font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-40"
              >
                <Pause className="size-2.5" strokeWidth={2} />
                Pause
              </button>
            ) : isPaused ? (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void resumeRun()}
                  className="inline-flex h-6 items-center gap-0.5 rounded border border-emerald-300 bg-emerald-50 px-1.5 text-[9px] font-semibold text-emerald-900 hover:bg-emerald-100 disabled:opacity-40"
                >
                  <Play className="size-2.5" strokeWidth={2} />
                  Resume
                </button>
                <button
                  type="button"
                  disabled={busy}
                  title="Clear this run and return to configuration"
                  onClick={() => resetRun()}
                  className={ribbonBtn}
                >
                  Reset
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={busy || Boolean(inputError) || willRun < 1}
                  title={testSampleTitle}
                  onClick={() => void startRun("test")}
                  className={ribbonBtn}
                >
                  Run Test
                </button>
                <button
                  type="button"
                  disabled={
                    busy ||
                    Boolean(inputError) ||
                    selectedKeys.size < 1
                  }
                  title={
                    selectedKeys.size
                      ? `Run ${formatCount(selectedKeys.size)} selected`
                      : "Select entries in the table first"
                  }
                  onClick={() => void startRun("selected")}
                  className={ribbonBtn}
                >
                  Run Selected
                  {selectedKeys.size > 0
                    ? ` (${formatCount(selectedKeys.size)})`
                    : ""}
                </button>
                <button
                  type="button"
                  disabled={busy || Boolean(inputError) || willRun < 1}
                  onClick={() => void startRun("full")}
                  className="inline-flex h-6 items-center gap-0.5 rounded bg-zinc-900 px-1.5 text-[9px] font-semibold text-white hover:bg-zinc-800 disabled:opacity-40"
                >
                  <Search className="size-2.5" strokeWidth={2} />
                  Run All
                </button>
              </>
            )}
            {isGeneralSearch && canExport ? (
              <button
                type="button"
                disabled={!onOpenLibraryFolder}
                title="Open Sources tab with this run’s folder"
                onClick={() => void openBundlesFolder()}
                className={ribbonBtn}
              >
                <BookOpen className="size-2.5" strokeWidth={1.75} />
                Open Sources
              </button>
            ) : null}
            <div className="relative">
              <button
                type="button"
                disabled={busy || !canExport}
                onClick={() => setExportMenuOpen((o) => !o)}
                className={
                  exportMenuOpen
                    ? `${ribbonBtnAccent} relative z-50 rounded-b-none border-b-transparent`
                    : ribbonBtn
                }
              >
                <Download className="size-2.5" strokeWidth={1.75} />
                Export
                <ChevronDown
                  className={`size-2.5 shrink-0 opacity-60 transition-transform ${
                    exportMenuOpen ? "rotate-180" : ""
                  }`}
                  strokeWidth={2}
                />
              </button>
              {exportMenuOpen ? (
                <div className="absolute top-full right-0 z-50 -mt-px min-w-[10rem] overflow-hidden rounded-b-md rounded-tl-md border border-[var(--accent)] border-t-zinc-200 bg-white py-1 shadow-lg">
                  <button
                    type="button"
                    onClick={() => {
                      setExportMenuOpen(false);
                      openExportPane();
                    }}
                    className="block w-full px-2.5 py-1.5 text-left text-[10px] font-semibold text-zinc-700 hover:bg-zinc-50"
                  >
                    Layer / files…
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setExportMenuOpen(false);
                      exportAsGeoJson();
                    }}
                    className="block w-full px-2.5 py-1.5 text-left text-[10px] font-semibold text-zinc-700 hover:bg-zinc-50"
                  >
                    GeoJSON
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setExportMenuOpen(false);
                      exportAsCsv();
                    }}
                    className="block w-full px-2.5 py-1.5 text-left text-[10px] font-semibold text-zinc-700 hover:bg-zinc-50"
                  >
                    CSV
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        </div>

        {exportOpen ? (
          <div
            className="fixed inset-0 z-[80] flex items-start justify-center bg-black/25 px-4 pt-[12vh]"
            onClick={() => setExportOpen(false)}
          >
            <div
              className="w-full max-w-md rounded-lg border border-zinc-200 bg-white shadow-xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-zinc-100 px-4 py-2.5">
                <h3 className="text-[13px] font-semibold text-zinc-900">
                  Export Results
                </h3>
                <button
                  type="button"
                  onClick={() => setExportOpen(false)}
                  className="rounded p-1 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800"
                  aria-label="Close"
                >
                  <X className="size-3.5" strokeWidth={2} />
                </button>
              </div>
              <div className="space-y-4 p-4 text-[11px]">
                <p className="text-zinc-500">
                  Exports every entry. Confidence tier is included on each row /
                  feature.
                </p>

                <div className="rounded-md border border-zinc-200 p-3">
                  <div className="mb-2 flex items-center gap-1.5 text-[12px] font-medium text-zinc-800">
                    <Layers className="size-3.5" strokeWidth={1.75} />
                    Export as Layer
                  </div>
                  <label className="block text-[10px] font-medium text-zinc-600">
                    Map block
                    <select
                      value={exportMapBlockId}
                      onChange={(e) => setExportMapBlockId(e.target.value)}
                      className="mt-0.5 block h-8 w-full rounded-md border border-zinc-200 bg-white px-2 text-[11px]"
                    >
                      {mapTargets.length === 0 ? (
                        <option value="">
                          Create new Map tab (none in project)
                        </option>
                      ) : (
                        mapTargets.map((t) => (
                          <option key={t.mapBlockId} value={t.mapBlockId}>
                            {t.label}
                          </option>
                        ))
                      )}
                    </select>
                  </label>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void exportAsLayer()}
                    className="mt-2 inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-md bg-zinc-900 px-3 text-[11px] font-semibold text-white hover:bg-zinc-800 disabled:opacity-40"
                  >
                    {busy ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Layers className="size-3.5" strokeWidth={1.75} />
                    )}
                    Add to Map
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => exportAsGeoJson()}
                    className="inline-flex h-9 items-center gap-2 rounded-md border border-zinc-200 bg-white px-3 text-left text-[11px] font-medium text-zinc-800 hover:bg-zinc-50 disabled:opacity-40"
                  >
                    <FileJson className="size-3.5 shrink-0" strokeWidth={1.75} />
                    Export as GeoJSON
                    <Download className="ml-auto size-3 text-zinc-400" />
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => exportAsCsv()}
                    className="inline-flex h-9 items-center gap-2 rounded-md border border-zinc-200 bg-white px-3 text-left text-[11px] font-medium text-zinc-800 hover:bg-zinc-50 disabled:opacity-40"
                  >
                    <FileSpreadsheet
                      className="size-3.5 shrink-0"
                      strokeWidth={1.75}
                    />
                    Export as CSV
                    <span className="ml-auto text-[10px] font-normal text-zinc-400">
                      {isGeneralSearch
                        ? "Summary / Sources"
                        : "Lat / Lng / Address"}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        ) : null}

        <div className="no-scrollbar min-h-0 flex-1 overflow-auto bg-white">
          {!totalLoaded ? (
            <div className="px-6 py-16 text-center text-[12px] text-zinc-500">
              Open a CSV or Excel workbook to begin.
            </div>
          ) : (
            <>
              {run?.geocodeDiag && !isWorking && !isPaused && !isGeneralSearch ? (
                <div
                  className={`border-b px-3 py-1.5 text-[10px] ${
                    run.geocodeDiag.placesProbeOk
                      ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                      : "border-red-200 bg-red-50 text-red-900"
                  }`}
                >
                  {run.geocodeDiag.placesProbeOk ? (
                    <p>
                      Places OK · {run.geocodeDiag.version || "geocoder"} · key
                      present
                    </p>
                  ) : (
                    <p>
                      Places failed on this server
                      {run.geocodeDiag.placesKeyPresent === false
                        ? " — GOOGLE_PLACES_API_KEY missing"
                        : run.geocodeDiag.placesProbeError
                          ? ` — ${run.geocodeDiag.placesProbeError}`
                          : " — probe returned no result"}
                      . Unresolved rows are expected until Places works.
                    </p>
                  )}
                </div>
              ) : null}
              {isWorking && !(run?.rows || []).length ? (
                <div className="flex items-center justify-center gap-2 px-4 py-8 text-[12px] text-zinc-500">
                  <Loader2 className="size-4 animate-spin" />
                  {isGeneralSearch
                    ? "Researching sources…"
                    : "Looking up facilities…"}
                </div>
              ) : null}
              <table className="w-full text-left text-[11px]">
                <thead className="sticky top-0 z-10 bg-zinc-50 text-zinc-500">
                  <tr>
                    <th className="px-2 py-2 font-medium">#</th>
                    <th className="px-2 py-2 font-medium">Query</th>
                    <th className="px-2 py-2 font-medium">Tier</th>
                    {isGeneralSearch ? (
                      <>
                        <th className="px-2 py-2 font-medium">Summary</th>
                        <th className="px-2 py-2 font-medium">Answers</th>
                        <th className="px-2 py-2 font-medium">Sources</th>
                      </>
                    ) : (
                      <>
                        <th className="px-2 py-2 font-medium">Address</th>
                        <th className="px-2 py-2 font-medium">Lat</th>
                        <th className="px-2 py-2 font-medium">Lng</th>
                      </>
                    )}
                    <th className="px-2 py-2 font-medium">Provider</th>
                    <th className="px-2 py-2 font-medium">Why</th>
                    <th className="px-2 py-2 font-medium" />
                  </tr>
                </thead>
                <tbody>
                  {tableRows.map((row, rowIndex) => {
                    const r = row.result;
                    const selected = selectedKeys.has(row.key);
                    const nextSelected =
                      rowIndex + 1 < tableRows.length &&
                      selectedKeys.has(tableRows[rowIndex + 1]!.key);
                    return (
                      <tr
                        key={row.key}
                        onClick={(e) =>
                          toggleRowSelect(row.index, e.shiftKey)
                        }
                        title="Click to select · Shift+click for range"
                        className={`cursor-pointer border-b border-zinc-100 ${
                          selected
                            ? "bg-[var(--accent-soft)]/40"
                            : "hover:bg-zinc-50"
                        }`}
                        style={
                          selected
                            ? {
                                boxShadow: [
                                  "inset 0 1px 0 0 var(--accent)",
                                  "inset 1px 0 0 0 var(--accent)",
                                  nextSelected
                                    ? null
                                    : "inset 0 -1px 0 0 var(--accent)",
                                  "inset -1px 0 0 0 var(--accent)",
                                ]
                                  .filter(Boolean)
                                  .join(", "),
                              }
                            : undefined
                        }
                      >
                        <td className="px-1.5 py-1.5">
                          <div className="flex items-center gap-0.5">
                            <span className="tabular-nums text-zinc-400">
                              {row.index + 1}
                            </span>
                            {(r?.query || row.query)?.trim() ? (
                              <button
                                type="button"
                                title="Copy query"
                                aria-label="Copy query"
                                className="inline-flex size-5 shrink-0 items-center justify-center rounded text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void navigator.clipboard
                                    ?.writeText(r?.query || row.query)
                                    .then(
                                      () => onToast?.("Copied"),
                                      () => onToast?.("Could not copy"),
                                    );
                                }}
                              >
                                <Copy className="size-3" strokeWidth={1.75} />
                              </button>
                            ) : null}
                          </div>
                        </td>
                        <td
                          className="max-w-[220px] truncate px-2 py-1.5 text-zinc-800"
                          title={r?.query || row.query || undefined}
                        >
                          {r?.query || row.query || "—"}
                        </td>
                        <td className="px-2 py-1.5 capitalize">
                          {r ? (
                            <span
                              className={
                                r.tier === "high"
                                  ? "text-emerald-700"
                                  : r.tier === "medium"
                                    ? "text-amber-700"
                                    : "text-zinc-500"
                              }
                            >
                              {r.tier}
                            </span>
                          ) : (
                            <span className="text-zinc-300">—</span>
                          )}
                        </td>
                        {isGeneralSearch ? (
                          <>
                            <td
                              className="max-w-[240px] truncate px-2 py-1.5 text-zinc-700"
                              title={
                                (typeof r?.evidence?.answer === "string"
                                  ? r.evidence.answer
                                  : null) ||
                                r?.chosen?.label ||
                                undefined
                              }
                            >
                              {(typeof r?.evidence?.answer === "string" &&
                              r.evidence.answer.trim()
                                ? r.evidence.answer
                                : null) ||
                                r?.chosen?.label ||
                                "—"}
                            </td>
                            <td className="px-2 py-1.5 tabular-nums text-zinc-600">
                              {(() => {
                                const answers = Array.isArray(
                                  r?.evidence?.answers,
                                )
                                  ? (r!.evidence!.answers as unknown[])
                                  : [];
                                if (!answers.length) {
                                  return session.researchQuestions?.length
                                    ? "0/" +
                                        session.researchQuestions.length
                                    : "—";
                                }
                                const ok = answers.filter(
                                  (a) =>
                                    a &&
                                    typeof a === "object" &&
                                    (a as { status?: string }).status ===
                                      "answered",
                                ).length;
                                return `${ok}/${answers.length}`;
                              })()}
                            </td>
                            <td className="max-w-[160px] truncate px-2 py-1.5 text-zinc-500">
                              {Array.isArray(r?.candidates) &&
                              r.candidates.length
                                ? `${r.candidates.length} link${
                                    r.candidates.length === 1 ? "" : "s"
                                  }`
                                : "—"}
                            </td>
                          </>
                        ) : (
                          <>
                            <td
                              className="max-w-[220px] truncate px-2 py-1.5 text-zinc-700"
                              title={r?.chosen?.label || undefined}
                            >
                              {r?.chosen?.label || "—"}
                            </td>
                            <td className="px-2 py-1.5 tabular-nums text-zinc-700">
                              {r?.chosen != null &&
                              typeof r.chosen.lat === "number" &&
                              Number.isFinite(r.chosen.lat)
                                ? r.chosen.lat.toFixed(5)
                                : "—"}
                            </td>
                            <td className="px-2 py-1.5 tabular-nums text-zinc-700">
                              {r?.chosen != null &&
                              typeof r.chosen.lng === "number" &&
                              Number.isFinite(r.chosen.lng)
                                ? r.chosen.lng.toFixed(5)
                                : "—"}
                            </td>
                          </>
                        )}
                        <td className="px-2 py-1.5 capitalize text-zinc-500">
                          {r?.chosen?.provider || "—"}
                        </td>
                        <td
                          className="max-w-[180px] truncate px-2 py-1.5 text-zinc-400"
                          title={
                            r?.unresolvedReason ||
                            (typeof r?.evidence?.unresolved_reason === "string"
                              ? r.evidence.unresolved_reason
                              : undefined) ||
                            (r?.evidence?.trace &&
                            typeof r.evidence.trace === "object"
                              ? `pipeline ${String(r.evidence.pipeline || "v1")} · effort ${String((r.evidence as { researchEffort?: string }).researchEffort || (r.evidence.trace as { effort?: string })?.effort || "—")} · sentences ${String((r.evidence.trace as { sentenceCount?: number }).sentenceCount ?? "—")} · tavily ${String((r.evidence.trace as { tavilyCalls?: number }).tavilyCalls ?? "—")} · extracts ${String((r.evidence.trace as { extracts?: number }).extracts ?? "—")}`
                              : undefined)
                          }
                        >
                          {r?.tier === "unresolved"
                            ? r.unresolvedReason ||
                              (typeof r.evidence?.unresolved_reason ===
                              "string"
                                ? r.evidence.unresolved_reason
                                : "—")
                            : r?.evidence?.trace &&
                                typeof r.evidence.trace === "object"
                              ? (() => {
                                  const tr = r.evidence.trace as {
                                    tavilyCalls?: number;
                                    extracts?: number;
                                    hops?: number;
                                    budgetHit?: boolean;
                                  };
                                  const cov =
                                    typeof r.evidence.coverage === "string"
                                      ? r.evidence.coverage
                                      : "";
                                  return `t${tr.tavilyCalls ?? 0}/e${tr.extracts ?? 0}/h${tr.hops ?? 0}${tr.budgetHit ? "!" : ""}${cov ? ` · ${cov}` : ""}`;
                                })()
                              : "—"}
                        </td>
                        <td
                          className="px-2 py-1.5"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {r &&
                          isGeneralSearch &&
                          r.detailBundleId &&
                          onOpenLibraryBundle ? (
                            <button
                              type="button"
                              title="Open Bundle"
                              onClick={() =>
                                onOpenLibraryBundle(String(r.detailBundleId))
                              }
                              className="text-zinc-400 hover:text-[var(--accent)]"
                            >
                              <BookOpen
                                className="size-3.5 text-teal-500"
                                strokeWidth={1.75}
                              />
                            </button>
                          ) : r &&
                            session.goal === "coordinates+detail" &&
                            session.method !== "general_search" &&
                            (r.tier === "high" || r.tier === "medium") ? (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void detailRow(r.index)}
                              className="text-[10px] font-medium text-[var(--accent)] hover:underline"
                            >
                              Detailed Info
                            </button>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export function resetSearchAiSession(): SearchAiSession {
  return emptySearchAiSession();
}
