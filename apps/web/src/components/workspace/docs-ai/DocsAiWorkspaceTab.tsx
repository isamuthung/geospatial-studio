"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  BookOpen,
  BookMarked,
  ExternalLink,
  FileText,
  FileUp,
  Info,
  Loader2,
  PanelLeftClose,
  PanelLeftOpen,
  ImageOff,
  ImageIcon,
  Highlighter,
  Quote,
  Trash2,
  X,
  Search,
  ChevronUp,
  ChevronDown,
  Pencil,
} from "lucide-react";

import { DocsAiBundleReader } from "@/components/workspace/docs-ai/DocsAiBundleReader";
import type { BundleLinkWebpageAction } from "@/components/workspace/docs-ai/BundleLinkPopup";
import { DocsAiSourceCard } from "@/components/workspace/docs-ai/DocsAiSourceCard";
import { DesignConfirmDialog } from "@/components/workspace/design/DesignConfirmDialog";
import { CitationFolderPicker } from "@/components/workspace/design/CitationFolderPicker";
import {
  SourcesModeToggle,
  contentPaneToSourcesMode,
  type SourcesRightMode,
} from "@/components/workspace/bundles/SourcesModeToggle";
import type { LibraryFolder } from "@/lib/library-folders";
import type { DesignCitation } from "@/lib/design-document";
import {
  addManualUrl,
  addUploadToSelected,
  applyRerollCandidates,
  candidatesFromTraverseApi,
  isDocumentKind,
  libraryEntriesFromBundles,
  docsAiBundleIsUsable,
  mergeCandidates,
  mergeTraverseApiLeads,
  moveSelectedToCandidates,
  readStageSources,
  removeFromCandidates,
  removeFromSelected,
  replaceTraverseCandidates,
  rerollFrontierUrls,
  resetCandidatesOnly,
  resetSelectedOnly,
  selectSourceResult,
  selectedHasUrl,
  normalizeDocsAiInputUrl,
  sessionHasBundles,
  sourceHasBundle,
  sourceOpenUrl,
  sourceUsesNativePdfViewer,
  emptyDocsAiUniqueness,
  findSourceByUrl,
  findReadyBundleByUrl,
  focusReadyBundleByUrl,
  looksLikePdfUrl,
  normalizeDocsAiBundle,
  bundleHasFigures,
  bundleHasInlineLinks,
  collectDocsAiBundleFindHits,
  DOCS_AI_BUNDLE_EXTRACT_VERSION,
  sourcesNeedingBundleRefresh,
  sortDocsAiSelected,
  type DocsAiBundle,
  type DocsAiBundleFindHit,
  type DocsAiLibraryEntry,
  type DocsAiSession,
  type DocsAiSource,
} from "@/lib/docs-ai";
import {
  saveProjectUpload,
  getProjectUploadBlob,
  UPLOAD_ACCEPT,
} from "@/lib/project-uploads";

const PdfDocumentViewer = dynamic(
  () =>
    import("@/components/workspace/PdfDocumentViewer").then(
      (m) => m.PdfDocumentViewer,
    ),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full items-center justify-center gap-2 text-[12px] text-zinc-500">
        <Loader2 className="size-4 animate-spin" strokeWidth={1.75} />
        Opening PDF…
      </div>
    ),
  },
);

export type DocsAiCitePayload = {
  quote: string;
  title: string;
  url?: string | null;
  uploadFileId?: string;
  filename?: string;
  page?: number;
  bundleId?: string;
  sourceId?: string;
  blockIndex?: number;
  kind?: "quote" | "media";
  mediaUrl?: string | null;
  mediaCaption?: string | null;
  mediaUploadId?: string | null;
  folderId?: string | null;
  /** Skip the global toast (Research AI ribbon shows Citation Saved). */
  quiet?: boolean;
};

type Props = {
  projectId: string;
  session: DocsAiSession;
  /** Prefer functional updates so rapid Open/Add patches do not clobber each other. */
  onChange: (
    next: DocsAiSession | ((prev: DocsAiSession) => DocsAiSession),
  ) => void;
  /** Persist completed Bundles on the project snapshot (survives Reset Hunt). */
  onCommitLibrary?: (entries: DocsAiLibraryEntry[]) => void;
  /** Wipe Contents library Bundles (used when clearing stale extracts). */
  onClearLibrary?: () => void;
  /** Project setting: text-extract PDFs when Bundling (default false). */
  sourceAiBundlePdfs?: boolean;
  onToast?: (msg: string) => void;
  onCite?: (payload: DocsAiCitePayload) => void;
  /**
   * Library-folder sessions: open a Source link (PDF/webpage) in a new Bundles
   * tab instead of adding it to this folder’s sidebar.
   */
  onOpenSatelliteBundle?: (opts: { url: string; title?: string }) => void;
  /** Linked Design tab citations (badge count on Open Citations). */
  citations?: DesignCitation[];
  /** Open the standalone Citations workspace tab. */
  onOpenDesignCitations?: () => void;
  /**
   * Embed Manual Collect inside Bundles Drive (no full-tab takeover).
   * Bundles button uses onExitToLibrary; denser layout.
   */
  embedded?: boolean;
  /** When embedded, leave Collect / reader → folder Bundle list. */
  onExitToLibrary?: () => void;
  /** When embedded, leave Bundle reader → Collect. */
  onBackToCollect?: () => void;
  folders?: LibraryFolder[];
  citationDestFolderId?: string | null;
  onCitationDestFolderIdChange?: (id: string | null) => void;
};

export function DocsAiWorkspaceTab({
  projectId,
  session,
  onChange,
  onCommitLibrary,
  onClearLibrary,
  sourceAiBundlePdfs = false,
  onToast,
  onCite,
  onOpenSatelliteBundle,
  citations = [],
  onOpenDesignCitations,
  embedded = false,
  onExitToLibrary,
  onBackToCollect,
  folders = [],
  citationDestFolderId = null,
  onCitationDestFolderIdChange,
}: Props) {
  const [huntUrl, setHuntUrl] = useState("");
  const [traversing, setTraversing] = useState(false);
  const [bundlingIds, setBundlingIds] = useState<Set<string>>(() => new Set());
  const bundlingIdsRef = useRef<Set<string>>(new Set());
  const [rerolling, setRerolling] = useState(false);
  const [resetSelectedOpen, setResetSelectedOpen] = useState(false);
  const [duplicateSelectedOpen, setDuplicateSelectedOpen] = useState(false);
  const [hideMedia, setHideMedia] = useState(false);
  const [highlightNumbers, setHighlightNumbers] = useState(false);
  const [citeSel, setCiteSel] = useState<{
    quote: string;
    page?: number;
  } | null>(null);
  const [citeCue, setCiteCue] = useState<string | null>(null);
  const citeCueTimer = useRef<number | null>(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(!embedded);
  const [bundleSearch, setBundleSearch] = useState("");
  /** Keyboard cursor in Bundles list — independent of which Bundle is open. */
  const [bundleKbNav, setBundleKbNav] = useState<
    | { mode: "off" }
    | { mode: "list" }
    | { mode: "item"; id: string }
  >({ mode: "off" });
  /** Stage 2 Find — searches across all Bundles (not browser Find). */
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState("");
  const [findHits, setFindHits] = useState<DocsAiBundleFindHit[]>([]);
  const [findIndex, setFindIndex] = useState(-1);
  const [findReveal, setFindReveal] = useState<{
    query: string;
    occurrence: number;
    token: number;
  } | null>(null);
  const findInputRef = useRef<HTMLInputElement>(null);
  const findQueryRef = useRef("");
  const findIndexRef = useRef(-1);
  const findDebounceRef = useRef<number | null>(null);
  const [renamingBundleId, setRenamingBundleId] = useState<string | null>(null);
  const [renameBundleDraft, setRenameBundleDraft] = useState("");
  const renameBundleInputRef = useRef<HTMLInputElement>(null);
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [linkBundling, setLinkBundling] = useState(false);
  const stalePurgeRef = useRef(false);

  const [checkedCandidates, setCheckedCandidates] = useState<Set<string>>(
    () => new Set(),
  );
  const [checkedSelected, setCheckedSelected] = useState<Set<string>>(
    () => new Set(),
  );
  const dragIdRef = useRef<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const infoRef = useRef<HTMLDivElement>(null);

  const active = useMemo(() => {
    const sources = readStageSources(session);
    const id = session.activeSourceId || sources[0]?.id || null;
    return sources.find((s) => s.id === id) || null;
  }, [session]);

  const hasBundles = sessionHasBundles(session);
  const readSources = useMemo(() => readStageSources(session), [session]);
  const filteredReadSources = useMemo(() => {
    const q = bundleSearch.trim().toLowerCase();
    if (!q) return readSources;
    return readSources.filter((s) => {
      const title = (s.title || "").toLowerCase();
      const url = (s.finalUrl || s.pageUrl || "").toLowerCase();
      const bun = session.bundlesBySourceId[s.id];
      const bunTitle = (bun?.title || "").toLowerCase();
      return title.includes(q) || url.includes(q) || bunTitle.includes(q);
    });
  }, [readSources, bundleSearch, session.bundlesBySourceId]);

  const filteredBundleIds = useMemo(
    () => filteredReadSources.map((s) => s.id),
    [filteredReadSources],
  );
  const filteredBundleIdsRef = useRef(filteredBundleIds);
  filteredBundleIdsRef.current = filteredBundleIds;
  const bundleKbNavRef = useRef(bundleKbNav);
  bundleKbNavRef.current = bundleKbNav;
  const sidebarOpenRef = useRef(sidebarOpen);
  sidebarOpenRef.current = sidebarOpen;
  const sessionRefForKb = useRef(session);
  sessionRefForKb.current = session;
  const hideMediaRef = useRef(hideMedia);
  hideMediaRef.current = hideMedia;
  const findOpenRef = useRef(findOpen);
  findOpenRef.current = findOpen;
  const showPdfViewerRef = useRef(false);
  findQueryRef.current = findQuery;
  findIndexRef.current = findIndex;
  const runFindRef = useRef<(query: string, direction: -1 | 0 | 1) => void>(
    () => {},
  );

  // Leave keyboard nav when leaving Stage 2.
  useEffect(() => {
    if (session.stage !== "read") setBundleKbNav({ mode: "off" });
  }, [session.stage]);

  // Keep highlight valid against the filtered Bundles list.
  useEffect(() => {
    if (bundleKbNav.mode !== "item") return;
    if (!filteredBundleIds.includes(bundleKbNav.id)) {
      setBundleKbNav(
        filteredBundleIds.length ? { mode: "list" } : { mode: "off" },
      );
    }
  }, [filteredBundleIds, bundleKbNav]);

  // Scroll keyboard-focused Bundles row into view.
  useEffect(() => {
    if (bundleKbNav.mode !== "item" || !sidebarOpen || session.stage !== "read")
      return;
    const el = document.querySelector(
      `[data-docs-ai-bundle-row="${CSS.escape(bundleKbNav.id)}"]`,
    );
    if (el instanceof HTMLElement) {
      el.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [bundleKbNav, sidebarOpen, session.stage]);

  // Keep the focused Bundles row visible after Open Bundle / Add as Bundle.
  useEffect(() => {
    const id = active?.id;
    if (!id || !sidebarOpen || session.stage !== "read") return;
    const el = document.querySelector(
      `[data-docs-ai-bundle-row="${CSS.escape(id)}"]`,
    );
    if (el instanceof HTMLElement) {
      el.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [active?.id, sidebarOpen, session.stage, readSources.length]);

  const activeBundle: DocsAiBundle | null = active
    ? session.bundlesBySourceId[active.id] || null
    : null;

  const remotePdfUrl =
    active && sourceUsesNativePdfViewer(active, sourceAiBundlePdfs)
      ? (active.finalUrl || active.pageUrl || "").trim()
      : "";
  const remotePdfProxySrc =
    remotePdfUrl && /^https?:\/\//i.test(remotePdfUrl) && !active?.uploadFileId
      ? `/api/docs-ai/pdf?url=${encodeURIComponent(remotePdfUrl)}`
      : null;
  const showPdfViewer =
    session.stage === "read" &&
    Boolean(active) &&
    sourceUsesNativePdfViewer(active!, sourceAiBundlePdfs);
  showPdfViewerRef.current = showPdfViewer;

  useEffect(() => {
    if (!showPdfViewer) return;
    const t = window.setTimeout(() => {
      setFindOpen(false);
      setFindReveal(null);
    }, 0);
    return () => window.clearTimeout(t);
  }, [showPdfViewer]);

  const patch = useCallback(
    (fn: (s: DocsAiSession) => DocsAiSession) => {
      onChange(fn);
    },
    [onChange],
  );

  function flashCiteCue(msg: string) {
    if (citeCueTimer.current) window.clearTimeout(citeCueTimer.current);
    setCiteCue(msg);
    citeCueTimer.current = window.setTimeout(() => setCiteCue(null), 1600);
  }

  function setEmbeddedMode(mode: SourcesRightMode) {
    if (mode === "sources") {
      onExitToLibrary?.();
      return;
    }
    patch((s) => ({ ...s, contentPane: "read", stage: "read" }));
  }

  function citeHighlight() {
    if (!onCite || !active) return;
    const quote = (citeSel?.quote || "").trim();
    if (quote.length < 2) {
      flashCiteCue("Highlight text to cite");
      return;
    }
    onCite({
      quote,
      page: citeSel?.page,
      title: active.title,
      url: active.finalUrl || active.pageUrl || undefined,
      uploadFileId: active.uploadFileId || undefined,
      filename: active.uploadFilename || undefined,
      sourceId: active.id,
      folderId: citationDestFolderId,
      quiet: true,
    });
    setCiteSel(null);
    flashCiteCue("Citation Saved");
  }

  async function citePdfScreenshot(blob: Blob, page: number) {
    const source = active;
    if (!onCite || !source) return;
    try {
      const file = new File(
        [blob],
        `${(source.title || "source").slice(0, 40)}-p${page}.png`,
        { type: "image/png" },
      );
      const entry = await saveProjectUpload({
        projectId,
        file,
      });
      onCite({
        quote: `Figure (p. ${page})`,
        page,
        title: source.title,
        url: source.finalUrl || source.pageUrl || undefined,
        uploadFileId: source.uploadFileId || undefined,
        filename: source.uploadFilename || undefined,
        sourceId: source.id,
        kind: "media",
        mediaUploadId: entry.id,
        mediaCaption: `Screenshot from p. ${page}`,
        folderId: citationDestFolderId,
        quiet: true,
      });
      flashCiteCue(embedded ? "Citation Saved" : "Citation Added");
    } catch (err) {
      onToast?.(
        err instanceof Error ? err.message : "Could not save screenshot",
      );
    }
  }

  // Tab / Shift+Tab opens the next / previous Bundle (skips pending).
  useEffect(() => {
    if (session.stage !== "read") return;

    function isTypingTarget(t: EventTarget | null): boolean {
      if (!(t instanceof HTMLElement)) return false;
      const tag = t.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
      if (t.isContentEditable) return true;
      return Boolean(t.closest("[contenteditable='true']"));
    }

    function openableIds(): string[] {
      const sess = sessionRefForKb.current;
      return filteredBundleIdsRef.current.filter(
        (id) => sess.bundlesBySourceId[id]?.status !== "pending",
      );
    }

    function openBundle(id: string) {
      setBundleKbNav({ mode: "item", id });
      patch((sess) => {
        if (sess.bundlesBySourceId[id]?.status === "pending") return sess;
        return { ...sess, activeSourceId: id };
      });
    }

    function onKeyDown(e: KeyboardEvent) {
      if (resetSelectedOpen || duplicateSelectedOpen) return;
      if (e.key !== "Tab") return;

      const target = e.target;
      const inBundleSearch =
        target instanceof HTMLElement &&
        Boolean(target.closest("[data-docs-ai-bundle-search]"));

      if (isTypingTarget(target) && !inBundleSearch) return;

      const ids = openableIds();
      if (!ids.length) {
        if (!sidebarOpenRef.current) {
          e.preventDefault();
          setSidebarOpen(true);
        }
        return;
      }

      e.preventDefault();
      if (inBundleSearch && target instanceof HTMLElement) {
        target.blur();
      }
      if (!sidebarOpenRef.current) {
        setSidebarOpen(true);
      }

      const shift = e.shiftKey;
      const activeId = sessionRefForKb.current.activeSourceId;
      const nav = bundleKbNavRef.current;
      const cursor =
        (nav.mode === "item" && ids.includes(nav.id) ? nav.id : null) ||
        (activeId && ids.includes(activeId) ? activeId : null);

      if (!cursor) {
        openBundle(shift ? ids[ids.length - 1]! : ids[0]!);
        return;
      }

      const i = ids.indexOf(cursor);
      const next = shift
        ? ids[(i - 1 + ids.length) % ids.length]!
        : ids[(i + 1) % ids.length]!;
      openBundle(next);
    }

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [
    session.stage,
    resetSelectedOpen,
    duplicateSelectedOpen,
    patch,
  ]);

  // Ctrl/Cmd+F — Find in the open Bundle (not browser Find, not the library).
  useEffect(() => {
    if (session.stage !== "read") {
      setFindOpen(false);
      setFindReveal(null);
      return;
    }

    function rebuildHits(query: string): DocsAiBundleFindHit[] {
      const sess = sessionRefForKb.current;
      return collectDocsAiBundleFindHits({
        sources: readStageSources(sess),
        bundlesBySourceId: sess.bundlesBySourceId || {},
        query,
        includeFigures: !hideMediaRef.current,
        sourceId: sess.activeSourceId,
      });
    }

    function goToHit(hits: DocsAiBundleFindHit[], index: number) {
      if (!hits.length) {
        findIndexRef.current = -1;
        setFindIndex(-1);
        setFindReveal(null);
        window.getSelection()?.removeAllRanges();
        return;
      }
      const i = ((index % hits.length) + hits.length) % hits.length;
      const hit = hits[i]!;
      findIndexRef.current = i;
      setFindIndex(i);
      setFindReveal({
        query: findQueryRef.current,
        occurrence: hit.occurrence,
        token: Date.now(),
      });
    }

    function runFind(query: string, direction: -1 | 0 | 1) {
      const q = query.trim();
      findQueryRef.current = query;
      if (!q) {
        setFindHits([]);
        findIndexRef.current = -1;
        setFindIndex(-1);
        setFindReveal(null);
        window.getSelection()?.removeAllRanges();
        return;
      }
      const hits = rebuildHits(q);
      setFindHits(hits);
      if (!hits.length) {
        findIndexRef.current = -1;
        setFindIndex(-1);
        setFindReveal(null);
        window.getSelection()?.removeAllRanges();
        return;
      }
      if (direction === 0) {
        goToHit(hits, 0);
        return;
      }
      const cur = findIndexRef.current;
      goToHit(hits, (cur < 0 ? 0 : cur) + direction);
    }

    runFindRef.current = runFind;

    function onKeyDown(e: KeyboardEvent) {
      if (resetSelectedOpen || duplicateSelectedOpen) return;
      const key = e.key.toLowerCase();
      const mod = e.ctrlKey || e.metaKey;

      if (key === "escape" && findOpenRef.current) {
        e.preventDefault();
        e.stopPropagation();
        setFindOpen(false);
        setFindReveal(null);
        window.getSelection()?.removeAllRanges();
        return;
      }

      if (!mod) return;
      if (key !== "f" && key !== "g") return;

      const target = e.target;
      if (target instanceof HTMLElement) {
        const tag = target.tagName;
        const inFind =
          Boolean(target.closest("[data-docs-ai-find-bar]")) ||
          target === findInputRef.current;
        const editing =
          tag === "INPUT" ||
          tag === "TEXTAREA" ||
          tag === "SELECT" ||
          target.isContentEditable;
        if (editing && !inFind) return;
      }

      if (key === "f") {
        if (showPdfViewerRef.current) return;
        e.preventDefault();
        e.stopPropagation();
        setFindOpen(true);
        queueMicrotask(() => {
          findInputRef.current?.focus();
          findInputRef.current?.select();
        });
        if (findQueryRef.current.trim()) {
          runFind(findQueryRef.current, 0);
        }
        return;
      }

      if (key === "g" && findOpenRef.current) {
        e.preventDefault();
        e.stopPropagation();
        runFind(findQueryRef.current, e.shiftKey ? -1 : 1);
      }
    }

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [
    session.stage,
    resetSelectedOpen,
    duplicateSelectedOpen,
    patch,
  ]);

  // After Find jumps to a match, re-issue reveal once the reader is on that source.
  useEffect(() => {
    if (session.stage !== "read" || !findOpen) return;
    const hit = findHits[findIndex];
    if (!hit || !active || hit.sourceId !== active.id) return;
    setFindReveal({
      query: findQueryRef.current,
      occurrence: hit.occurrence,
      token: Date.now(),
    });
    // Only when the open Bundle catches up to the current hit.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- findHits/index read from latest render with active
  }, [session.stage, findOpen, active?.id, findIndex]);

  // One-shot: drop stale Bundles (pre-v9 / no links) so the reader never shows
  // extract v0 ghosts. User presses Bundle for a fresh extract — no auto-bundle on add.
  // Skip library-hydrated sessions (`lib-*` ids from Search AI / Open Bundles).
  useEffect(() => {
    if (stalePurgeRef.current) return;
    const bundles = session.bundlesBySourceId || {};
    const ids = Object.keys(bundles);
    const fromLibrary =
      session.selected.some((s) => s.id.startsWith("lib-")) ||
      ids.some((id) => id.startsWith("lib-"));
    if (fromLibrary) {
      stalePurgeRef.current = true;
      return;
    }
    if (!ids.length && !session.selected.length) return;
    const staleIds = ids.filter((id) => {
      const b = bundles[id];
      if (!b) return true;
      if ((b.extractVersion ?? 0) < DOCS_AI_BUNDLE_EXTRACT_VERSION) return true;
      if (
        b.status === "ready" &&
        b.pageUrl &&
        !bundleHasInlineLinks(b) &&
        !bundleHasFigures(b)
      ) {
        return true;
      }
      return false;
    });
    const needing = sourcesNeedingBundleRefresh(session);
    if (!staleIds.length && !needing.length) {
      stalePurgeRef.current = true;
      return;
    }
    stalePurgeRef.current = true;
    const drop = new Set([...staleIds, ...needing.map((s) => s.id)]);
    patch((s) => {
      const nextBundles: Record<string, DocsAiBundle> = {};
      for (const [id, bun] of Object.entries(s.bundlesBySourceId || {})) {
        if (!drop.has(id)) nextBundles[id] = bun;
      }
      return {
        ...s,
        bundlesBySourceId: nextBundles,
        uniqueness: emptyDocsAiUniqueness(),
        stage: s.stage === "read" && !Object.keys(nextBundles).length ? "hunt" : s.stage,
        bundlingProgress: null,
      };
    });
    // Embedded Drive keeps the project library; do not wipe all folders.
    if (!embedded) onClearLibrary?.();
    onToast?.(
      "Cleared stale Bundles — press Bundle for blue links & media (extract v9)",
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.selected.length, Object.keys(session.bundlesBySourceId || {}).length]);

  useEffect(() => {
    if (!infoOpen) return;
    function onDoc(e: MouseEvent) {
      if (!infoRef.current?.contains(e.target as Node)) {
        setInfoOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setInfoOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [infoOpen]);

  async function runTraverse() {
    const seed = huntUrl.trim();
    if (!seed) {
      onToast?.("Paste a seed URL to Traverse");
      return;
    }
    setTraversing(true);
    try {
      const res = await fetch("/api/docs-ai/traverse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ seedUrl: seed }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        onToast?.(
          typeof data.detail === "string"
            ? data.detail
            : "Traverse failed",
        );
        return;
      }
      const items = Array.isArray(data.candidates) ? data.candidates : [];
      const mapped = candidatesFromTraverseApi(
        items.map(
          (c: {
            url: string;
            finalUrl?: string;
            title: string;
            kind: string;
            score: number;
            chrome?: boolean;
            hub?: boolean;
          }) => ({
            url: c.url,
            finalUrl: c.finalUrl,
            title: c.title,
            kind:
              c.kind === "pdf" || c.kind === "document" ? c.kind : "webpage",
            score: c.score,
            chrome: c.chrome,
            hub: c.hub,
          }),
        ),
      );
      let addedCount = 0;
      patch((s) => {
        const next = replaceTraverseCandidates(s, mapped);
        addedCount = next.candidates.length;
        const hist = [seed, ...s.seedHistory.filter((u) => u !== seed)].slice(
          0,
          20,
        );
        return { ...next, seedHistory: hist };
      });
      onToast?.(
        addedCount
          ? `Traverse: ${addedCount} candidates (body-richness ranked)`
          : mapped.length
            ? "No new candidates — all matches are already in Selected"
            : data.emptyReason === "no-links" && data.seedKind === "pdf"
              ? "No hyperlinks in this PDF"
              : data.emptyReason === "no-links"
                ? "No links on this page"
                : "No new candidates from this seed",
      );
    } catch (e) {
      onToast?.(e instanceof Error ? e.message : "Traverse failed");
    } finally {
      setTraversing(false);
    }
  }

  async function runReroll() {
    const frontier = rerollFrontierUrls(session);
    if (!frontier.length) {
      onToast?.(
        session.selected.some((s) => !isDocumentKind(s.kind))
          ? "Already Re-Rolled from Selected — no new pages to expand"
          : "Select at least one webpage to Re-Roll (PDFs can’t be expanded yet)",
      );
      return;
    }
    // Restart Candidates from newly expanded Selected pages only.
    patch((s) => ({ ...s, candidates: [] }));
    setRerolling(true);
    try {
      const seeds = frontier.slice(0, 12);
      const settled = await Promise.all(
        seeds.map(async (seedUrl) => {
          try {
            const res = await fetch("/api/docs-ai/traverse", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ seedUrl }),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
              return {
                seedUrl,
                ok: false as const,
                candidates: [] as Array<{
                  url: string;
                  finalUrl?: string;
                  title: string;
                  kind: string;
                  score: number;
                  chrome?: boolean;
                  hub?: boolean;
                }>,
              };
            }
            const items = Array.isArray(data.candidates) ? data.candidates : [];
            return {
              seedUrl,
              ok: true as const,
              candidates: items as Array<{
                url: string;
                finalUrl?: string;
                title: string;
                kind: string;
                score: number;
                chrome?: boolean;
                hub?: boolean;
              }>,
            };
          } catch {
            return {
              seedUrl,
              ok: false as const,
              candidates: [] as Array<{
                url: string;
                finalUrl?: string;
                title: string;
                kind: string;
                score: number;
                chrome?: boolean;
                hub?: boolean;
              }>,
            };
          }
        }),
      );

      const seedsOk = settled.filter((r) => r.ok).map((r) => r.seedUrl);
      if (!seedsOk.length) {
        onToast?.("Re-Roll failed — could not Traverse Selected pages");
        return;
      }

      const mergedRows = mergeTraverseApiLeads(
        settled.flatMap((r) =>
          r.candidates.map((c) => ({
            url: c.url,
            finalUrl: c.finalUrl,
            title: c.title,
            kind: (c.kind === "pdf" || c.kind === "document"
              ? c.kind
              : "webpage") as "webpage" | "pdf" | "document",
            score: c.score,
            chrome: c.chrome,
            hub: c.hub,
          })),
        ),
      );
      const mapped = candidatesFromTraverseApi(mergedRows);
      patch((s) => applyRerollCandidates(s, mapped, seedsOk));
      onToast?.(
        mapped.length
          ? `Re-Roll found ${mapped.length} candidate${mapped.length === 1 ? "" : "s"} from Selected`
          : "Re-Roll found no new candidates from Selected",
      );
    } catch (e) {
      onToast?.(e instanceof Error ? e.message : "Re-Roll failed");
    } finally {
      setRerolling(false);
    }
  }

  async function bundleSources(
    items: DocsAiSource[],
    baseSession: DocsAiSession,
    opts?: {
      activeSourceId?: string;
      toastMessage?: string;
      /** Keep the current reader visible; show pending rows in the Bundles sidebar. */
      subtle?: boolean;
      /**
       * Stay on Collect (hunt): pending cue on Selected cards, commit to library,
       * do not full-screen Bundling or jump to reader.
       */
      inline?: boolean;
    },
  ): Promise<boolean> {
    if (!items.length) return false;
    const bundlePdfs = sourceAiBundlePdfs;
    const inline = Boolean(opts?.inline);
    const subtle = Boolean(opts?.subtle) || inline;
    const pendingById: Record<string, DocsAiBundle> = {};
    if (subtle) {
      for (const item of items) {
        pendingById[item.id] = {
          id: `pending-${item.id}`,
          sourceId: item.id,
          title: item.title || "Bundling…",
          pageUrl: item.finalUrl || item.pageUrl || null,
          blocks: [],
          media: [],
          status: "pending",
        };
      }
    }
    if (!inline) setSidebarOpen(true);
    patch((s) => {
      const selectedById = new Map(s.selected.map((x) => [x.id, x]));
      for (const item of baseSession.selected) {
        if (!selectedById.has(item.id)) selectedById.set(item.id, item);
      }
      for (const item of items) {
        if (!selectedById.has(item.id)) selectedById.set(item.id, item);
      }
      return {
        ...s,
        selected: sortDocsAiSelected([...selectedById.values()]),
        bundlePdfs,
        stage: inline
          ? "hunt"
          : subtle
            ? s.stage === "hunt"
              ? "read"
              : s.stage
            : "bundling",
        bundlingProgress: subtle
          ? null
          : {
              done: 0,
              total: items.length,
              currentTitle: items[0]?.title,
            },
        bundlesBySourceId: subtle
          ? { ...s.bundlesBySourceId, ...pendingById }
          : s.bundlesBySourceId,
        activeSourceId: subtle
          ? s.activeSourceId || baseSession.activeSourceId
          : s.activeSourceId,
      };
    });
    try {
      const res = await fetch("/api/docs-ai/bundle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bundlePdfs,
          uniqueness: {
            chromeTexts: [],
            linkSetHashes: [],
            mediaKeys: [],
          },
          items: items.map((s) => ({
            sourceId: s.id,
            kind: s.kind,
            title: s.title,
            pageUrl: s.finalUrl || s.pageUrl || null,
            uploadFileId: s.uploadFileId || null,
          })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        onToast?.(
          typeof data.detail === "string" ? data.detail : "Bundling failed",
        );
        patch((s) => {
          const nextBundles = { ...s.bundlesBySourceId };
          if (subtle) {
            for (const item of items) {
              nextBundles[item.id] = {
                id: `err-${item.id}`,
                sourceId: item.id,
                title: item.title || "Bundle failed",
                pageUrl: item.finalUrl || item.pageUrl || null,
                blocks: [],
                media: [],
                status: "error",
                error:
                  typeof data.detail === "string"
                    ? data.detail
                    : "Bundling failed",
              };
            }
          }
          return {
            ...s,
            stage: inline
              ? "hunt"
              : subtle
                ? "read"
                : baseSession.stage === "read"
                  ? "read"
                  : "hunt",
            bundlingProgress: null,
            bundlesBySourceId: nextBundles,
          };
        });
        return false;
      }
      const bundles = Array.isArray(data.bundles) ? data.bundles : [];
      const freshById: Record<string, DocsAiBundle> = {};
      for (const b of bundles) {
        if (b && b.sourceId) {
          const normalized = normalizeDocsAiBundle(b, String(b.sourceId));
          freshById[b.sourceId] = normalized || (b as DocsAiBundle);
        }
      }
      const uniq = data.uniqueness || {};
      const readyList = Object.values(freshById);
      onCommitLibrary?.(
        libraryEntriesFromBundles(readyList, baseSession.sourceDocsTabId),
      );
      const activeId =
        opts?.activeSourceId || items[0]?.id || baseSession.activeSourceId;
      if (!inline) setSidebarOpen(true);
      let droppedUnusable = 0;
      patch((s) => {
        const selectedById = new Map(s.selected.map((x) => [x.id, x]));
        for (const item of baseSession.selected) {
          if (!selectedById.has(item.id)) selectedById.set(item.id, item);
        }
        for (const item of items) {
          if (!selectedById.has(item.id)) selectedById.set(item.id, item);
        }
        const nextBundles = {
          ...s.bundlesBySourceId,
          ...freshById,
        };
        const usableSelected = sortDocsAiSelected(
          [...selectedById.values()].filter((item) => {
            const bun = nextBundles[item.id];
            if (!bun) return true;
            return docsAiBundleIsUsable(bun, {
              isPdf:
                item.kind === "pdf" ||
                looksLikePdfUrl(item.finalUrl || item.pageUrl || bun.pageUrl),
            });
          }),
        );
        droppedUnusable = selectedById.size - usableSelected.length;
        const preferId = inline ? s.activeSourceId : activeId;
        const nextActive = usableSelected.some((x) => x.id === preferId)
          ? preferId
          : usableSelected[0]?.id || null;
        return {
          ...s,
          selected: usableSelected,
          stage: inline ? "hunt" : "read",
          bundlingProgress: null,
          bundlesBySourceId: nextBundles,
          activeSourceId: nextActive,
          uniqueness: {
            chromeTexts: Array.isArray(uniq.chromeTexts)
              ? uniq.chromeTexts.map(String)
              : s.uniqueness.chromeTexts,
            linkSetHashes: Array.isArray(uniq.linkSetHashes)
              ? uniq.linkSetHashes.map(String)
              : s.uniqueness.linkSetHashes,
            mediaKeys: Array.isArray(uniq.mediaKeys)
              ? uniq.mediaKeys.map(String)
              : s.uniqueness.mediaKeys,
          },
        };
      });
      if (droppedUnusable > 0) {
        onToast?.(
          droppedUnusable === 1
            ? "Removed a source that could not be opened"
            : `Removed ${droppedUnusable} sources that could not be opened`,
        );
      }
      if (opts?.toastMessage) onToast?.(opts.toastMessage);
      const firstReady = Object.values(freshById).find(
        (b) => b?.status === "ready",
      );
      if (
        firstReady?.pageUrl &&
        !bundleHasInlineLinks(firstReady) &&
        !bundleHasFigures(firstReady)
      ) {
        onToast?.(
          "Warning: Bundle has no links or media — refresh extract if needed",
        );
      }
      return true;
    } catch (e) {
      onToast?.(e instanceof Error ? e.message : "Bundling failed");
      patch((s) => ({
        ...s,
        stage: inline
          ? "hunt"
          : subtle
            ? "read"
            : baseSession.stage === "read"
              ? "read"
              : "hunt",
        bundlingProgress: null,
      }));
      return false;
    }
  }

  async function autoBundleItems(
    items: DocsAiSource[],
    working: DocsAiSession,
  ) {
    const fresh = items.filter(
      (i) =>
        !sourceHasBundle(working, i.id) && !bundlingIdsRef.current.has(i.id),
    );
    if (!fresh.length) return;
    for (const i of fresh) bundlingIdsRef.current.add(i.id);
    setBundlingIds(new Set(bundlingIdsRef.current));
    try {
      let nextWorking = working;
      const selectedIds = new Set(nextWorking.selected.map((s) => s.id));
      const missing = fresh.filter((i) => !selectedIds.has(i.id));
      if (missing.length) {
        nextWorking = {
          ...nextWorking,
          selected: sortDocsAiSelected([
            ...nextWorking.selected,
            ...missing,
          ]),
        };
      }
      await bundleSources(fresh, nextWorking, {
        inline: true,
        toastMessage:
          fresh.length === 1 ? "Bundled" : `Bundled ${fresh.length}`,
      });
    } finally {
      for (const i of fresh) bundlingIdsRef.current.delete(i.id);
      setBundlingIds(new Set(bundlingIdsRef.current));
    }
  }

  function openBundledSource(sourceId: string) {
    patch((s) => ({
      ...s,
      stage: "read",
      contentPane: "read",
      activeSourceId: sourceId,
      bundlingProgress: null,
    }));
  }

  const bundleLinkFromReader = useCallback(
    async (url: string) => {
      const trimmed = url.trim();
      if (!trimmed) return;
      const librarySession =
        session.selected.some((s) => s.id.startsWith("lib-")) ||
        Object.keys(session.bundlesBySourceId || {}).some((id) =>
          id.startsWith("lib-"),
        );
      // Folder cores stay fixed — open sublinks in a new Bundles tab.
      if (librarySession && onOpenSatelliteBundle) {
        const readyNow = findReadyBundleByUrl(session, trimmed);
        if (readyNow) {
          setSidebarOpen(true);
          const alreadyActive = session.activeSourceId === readyNow.sourceId;
          patch((s) => focusReadyBundleByUrl(s, trimmed) || s);
          onToast?.(
            alreadyActive ? "Already viewing this Bundle" : "Opened Bundle",
          );
          return;
        }
        onOpenSatelliteBundle({
          url: trimmed,
          title: trimmed.split("/").pop()?.split("?")[0] || "Source",
        });
        onToast?.("Opened in a new Sources tab");
        return;
      }
      const readyNow = findReadyBundleByUrl(session, trimmed);
      if (readyNow) {
        setSidebarOpen(true);
        const alreadyActive = session.activeSourceId === readyNow.sourceId;
        // Functional patch so we focus the map-key id on the latest snapshot.
        patch((s) => focusReadyBundleByUrl(s, trimmed) || s);
        onToast?.(
          alreadyActive ? "Already viewing this Bundle" : "Opened Bundle",
        );
        return;
      }
      setLinkBundling(true);
      setSidebarOpen(true);
      try {
        let working = session;
        let src = findSourceByUrl(working, trimmed);
        if (!src) {
          working = addManualUrl(working, trimmed);
          src = findSourceByUrl(working, trimmed);
        }
        if (!src) {
          onToast?.("Could not add that URL as a Bundle");
          return;
        }
        if (!working.selected.some((s) => s.id === src!.id)) {
          working = {
            ...working,
            selected: sortDocsAiSelected([...working.selected, src]),
          };
        }
        // Seed Selected into the latest snapshot before the async Bundle call.
        patch((s) => {
          const selectedById = new Map(s.selected.map((x) => [x.id, x]));
          for (const item of working.selected) {
            if (!selectedById.has(item.id)) selectedById.set(item.id, item);
          }
          return {
            ...s,
            selected: sortDocsAiSelected([...selectedById.values()]),
            stage: "read",
            activeSourceId: s.activeSourceId || working.activeSourceId,
          };
        });
        await bundleSources([src], working, {
          activeSourceId: src.id,
          toastMessage: "Added as Bundle",
          subtle: true,
        });
      } finally {
        setLinkBundling(false);
      }
    },
    [
      session,
      onToast,
      patch,
      sourceAiBundlePdfs,
      onCommitLibrary,
      onOpenSatelliteBundle,
    ],
  );

  const resolveWebpageLinkAction = useCallback(
    (url: string): BundleLinkWebpageAction => {
      const trimmed = (url || "").trim();
      if (!trimmed) return "add-bundle";
      // Ready Bundle for this exact URL → Open; otherwise always Add As Bundle
      // (including same-site pages). Never hide the action — same-document
      // Open still focuses / toasts "Already viewing".
      return findReadyBundleByUrl(session, trimmed) ? "open-bundle" : "add-bundle";
    },
    [session],
  );

  async function loadPdfBlob(source: DocsAiSource): Promise<Blob> {
    if (source.uploadFileId) {
      const blob = await getProjectUploadBlob(source.uploadFileId);
      if (!blob) {
        throw new Error("PDF is no longer available — upload again");
      }
      return blob;
    }
    const url = (source.finalUrl || source.pageUrl || "").trim();
    if (!url || !/^https?:\/\//i.test(url)) {
      throw new Error("No PDF URL available for this source");
    }
    const res = await fetch(
      `/api/docs-ai/pdf?url=${encodeURIComponent(url)}`,
    );
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(
        typeof data.detail === "string" ? data.detail : "Could not load PDF",
      );
    }
    return res.blob();
  }

  function beginRenameBundle(sourceId: string, currentTitle: string) {
    setRenamingBundleId(sourceId);
    setRenameBundleDraft(currentTitle);
    queueMicrotask(() => {
      renameBundleInputRef.current?.focus();
      renameBundleInputRef.current?.select();
    });
  }

  function cancelRenameBundle() {
    setRenamingBundleId(null);
    setRenameBundleDraft("");
  }

  function commitRenameBundle() {
    const sourceId = renamingBundleId;
    if (!sourceId) return;
    const title = renameBundleDraft.trim();
    if (!title) {
      onToast?.("Enter a Bundle name");
      queueMicrotask(() => renameBundleInputRef.current?.focus());
      return;
    }
    let libraryEntry: DocsAiLibraryEntry | null = null;
    patch((sess) => {
      const bun = sess.bundlesBySourceId[sourceId];
      const nextBundles = { ...sess.bundlesBySourceId };
      if (bun) {
        const updated = { ...bun, title };
        nextBundles[sourceId] = updated;
        if (bun.status === "ready") {
          libraryEntry = {
            id: bun.id,
            title,
            pageUrl: bun.pageUrl,
            sourceDocsTabId: sess.sourceDocsTabId,
            createdAt: new Date().toISOString(),
            bundle: updated,
          };
        }
      }
      return {
        ...sess,
        selected: sess.selected.map((x) =>
          x.id === sourceId ? { ...x, title } : x,
        ),
        candidates: sess.candidates.map((x) =>
          x.id === sourceId ? { ...x, title } : x,
        ),
        bundlesBySourceId: nextBundles,
      };
    });
    if (libraryEntry) onCommitLibrary?.([libraryEntry]);
    setRenamingBundleId(null);
    setRenameBundleDraft("");
  }

  async function ensurePdfBlob(source: DocsAiSource) {
    setPdfLoading(true);
    setPdfError(null);
    try {
      if (pdfBlobUrl) {
        URL.revokeObjectURL(pdfBlobUrl);
        setPdfBlobUrl(null);
      }
      const blob = await loadPdfBlob(source);
      setPdfBlobUrl(URL.createObjectURL(blob));
    } catch (e) {
      setPdfError(e instanceof Error ? e.message : "Could not open PDF");
      onToast?.(e instanceof Error ? e.message : "Could not open PDF");
    } finally {
      setPdfLoading(false);
    }
  }

  useEffect(() => {
    // Uploads need a blob URL; remote PDFs load via same-origin proxy in the viewer.
    if (showPdfViewer && active?.uploadFileId) {
      void ensurePdfBlob(active);
    } else if (pdfBlobUrl) {
      URL.revokeObjectURL(pdfBlobUrl);
      setPdfBlobUrl(null);
      setPdfError(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showPdfViewer, active?.id, active?.uploadFileId]);

  function runAddUrl() {
    const raw = huntUrl.trim();
    if (!raw) {
      onToast?.("Paste a URL to Add");
      return;
    }
    const normalized = normalizeDocsAiInputUrl(raw);
    if (!normalized) {
      onToast?.("Invalid URL");
      return;
    }
    if (selectedHasUrl(session, normalized)) {
      setDuplicateSelectedOpen(true);
      return;
    }
    const next = addManualUrl(session, raw);
    patch(() => next);
    setHuntUrl("");
    const added = next.selected.find(
      (s) => !session.selected.some((x) => x.id === s.id),
    );
    if (added) void autoBundleItems([added], next);
  }

  function promoteCandidateToSelected(id: string) {
    const preview = selectSourceResult(session, id);
    if (preview.outcome === "missing") return;
    if (preview.outcome === "duplicate") {
      setDuplicateSelectedOpen(true);
      return;
    }
    patch(() => preview.session);
    const src = preview.session.selected.find((s) => s.id === id);
    if (src) void autoBundleItems([src], preview.session);
  }

  function openExternal(src: DocsAiSource) {
    const u = sourceOpenUrl(src);
    if (!u) {
      onToast?.("No URL to open for this source");
      return;
    }
    window.open(u, "_blank", "noopener,noreferrer");
  }

  function onDropTo(column: "candidates" | "selected") {
    const id = dragIdRef.current;
    if (!id) return;
    if (column === "selected") {
      promoteCandidateToSelected(id);
    } else {
      patch((s) => moveSelectedToCandidates(s, id));
    }
    dragIdRef.current = null;
  }

  async function onUploadFiles(files: FileList | null) {
    if (!files?.length) return;
    let working = session;
    const added: DocsAiSource[] = [];
    for (const file of Array.from(files)) {
      try {
        const entry = await saveProjectUpload({
          projectId,
          file,
        });
        if (entry.kind !== "pdf") {
          onToast?.("Source AI accepts PDF uploads in this phase");
          continue;
        }
        working = addUploadToSelected(working, {
          uploadFileId: entry.id,
          filename: entry.filename,
          kind: "pdf",
        });
        const last = working.selected[working.selected.length - 1];
        if (last) added.push(last);
      } catch (e) {
        onToast?.(e instanceof Error ? e.message : "Upload failed");
      }
    }
    if (added.length) {
      patch(() => working);
      void autoBundleItems(added, working);
    }
  }

  if (session.stage === "bundling") {
    const p = session.bundlingProgress;
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 bg-[#f7f7f5] text-zinc-700">
        <Loader2 className="size-8 animate-spin text-[var(--accent)]" />
        <div className="text-[14px] font-semibold">Bundling…</div>
        <div className="text-[12px] text-zinc-500">
          {p
            ? `Processing ${p.done}/${p.total}${p.currentTitle ? ` · ${p.currentTitle}` : ""}`
            : "Building clean extracts"}
        </div>
      </div>
    );
  }

  if (session.stage === "read") {
    const stageRibbonBtn =
      "inline-flex h-8 items-center gap-1 rounded-full border border-zinc-200 bg-white px-2.5 text-[12px] font-medium text-zinc-700 shadow-sm hover:border-zinc-300 hover:bg-zinc-50";
    const stageIconBtn =
      "inline-flex size-8 shrink-0 items-center justify-center rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800 disabled:cursor-not-allowed disabled:opacity-40";
    const destPicker =
      embedded && onCite && onCitationDestFolderIdChange ? (
        <CitationFolderPicker
          mode="dest"
          compact
          folders={folders}
          value={citationDestFolderId}
          onChange={onCitationDestFolderIdChange}
        />
      ) : null;
    const pdfViewerSrc = active?.uploadFileId
      ? pdfBlobUrl
      : remotePdfProxySrc;
    const pdfWaitingUpload =
      Boolean(active?.uploadFileId) &&
      (pdfLoading || !pdfBlobUrl) &&
      !pdfError;

    function goBackToHunt() {
      if (embedded && onBackToCollect) {
        onBackToCollect();
        return;
      }
      if (embedded && onExitToLibrary) {
        onExitToLibrary();
        return;
      }
      patch((s) => ({
        ...s,
        stage: "hunt",
        contentPane: "hunt",
        bundlingProgress: null,
      }));
    }

    return (
      <div className="flex h-full min-h-0 flex-col bg-white">
        <div className="relative flex h-11 shrink-0 items-center gap-1.5 border-b border-zinc-200 bg-white px-2">
          {!sidebarOpen && !embedded ? (
            <button
              type="button"
              className={`relative z-10 ${stageIconBtn}`}
              onClick={() => setSidebarOpen(true)}
              title="Show sources"
            >
              <PanelLeftOpen className="size-4" strokeWidth={1.75} />
            </button>
          ) : null}
          {embedded ? (
            <SourcesModeToggle
              value={contentPaneToSourcesMode(session.contentPane)}
              onChange={setEmbeddedMode}
            />
          ) : (
            <button
              type="button"
              className="relative z-10 inline-flex h-8 shrink-0 items-center gap-1 rounded-md px-2 text-[12px] font-semibold text-[var(--accent)] hover:bg-[var(--accent-soft)]/70"
              onClick={goBackToHunt}
            >
              <ArrowLeft className="size-4" strokeWidth={1.75} />
              Back to Hunt
            </button>
          )}
          <div className="min-w-0 flex-1" />
          {citeCue ? (
            <span className="relative z-10 shrink-0 text-[12px] font-semibold text-[var(--accent)]">
              {citeCue}
            </span>
          ) : null}
          {embedded && onCite && (citeSel?.quote || "").trim().length >= 2 ? (
            <button
              type="button"
              title="Cite highlighted text"
              onMouseDown={(e) => e.preventDefault()}
              onClick={citeHighlight}
              className="relative z-10 inline-flex h-7 shrink-0 items-center gap-0.5 rounded px-1.5 text-[11px] font-semibold text-[var(--accent)] hover:bg-[var(--accent-soft)]"
            >
              <Quote className="size-3.5" fill="currentColor" strokeWidth={0} />
              Cite
            </button>
          ) : null}
          {!showPdfViewer ? destPicker : null}
          {active && !showPdfViewer ? (
            <>
              <button
                type="button"
                className={`relative z-10 ${stageIconBtn} ${
                  highlightNumbers
                    ? "bg-amber-100 text-amber-950 ring-1 ring-amber-300/80"
                    : ""
                }`}
                title={
                  highlightNumbers
                    ? "Turn off number highlighting"
                    : "Highlight numbers"
                }
                onClick={() => setHighlightNumbers((v) => !v)}
              >
                <Highlighter className="size-4" strokeWidth={1.75} />
              </button>
              <button
                type="button"
                className={`relative z-10 ${stageIconBtn}`}
                title={
                  hideMedia ? "Show media in Bundle" : "Hide media"
                }
                onClick={() => setHideMedia((v) => !v)}
              >
                {hideMedia ? (
                  <ImageIcon className="size-4" strokeWidth={1.75} />
                ) : (
                  <ImageOff className="size-4" strokeWidth={1.75} />
                )}
              </button>
            </>
          ) : null}
          {active ? (
            <div className="relative z-10 flex shrink-0 items-center gap-0.5">
              {showPdfViewer && onCite ? (
                <div
                  id="docs-ai-pdf-screenshot-slot"
                  className="flex size-8 shrink-0 items-center justify-center"
                />
              ) : null}
              <button
                type="button"
                className={stageIconBtn}
                title={
                  citations.length
                    ? `Open Citations (${citations.length})`
                    : "Open Citations"
                }
                disabled={!onOpenDesignCitations}
                onClick={() => onOpenDesignCitations?.()}
              >
                <BookMarked className="size-4" strokeWidth={1.75} />
              </button>
              {sourceOpenUrl(active) ? (
                <button
                  type="button"
                  className={stageIconBtn}
                  onClick={() => openExternal(active)}
                  title="Open source in a browser tab"
                >
                  <ExternalLink className="size-4" strokeWidth={1.75} />
                </button>
              ) : null}
            </div>
          ) : null}
          {showPdfViewer ? (
            <div
              id="docs-ai-pdf-toolbar-slot"
              className="pointer-events-none absolute inset-0 z-[1] flex items-center justify-center"
            />
          ) : null}
        </div>
        <div className="relative flex min-h-0 flex-1">
          {sidebarOpen && !embedded ? (
            <aside className="flex w-72 shrink-0 flex-col border-r border-zinc-200 bg-zinc-50">
              <div className="flex h-8 shrink-0 items-center gap-1 border-b border-zinc-200 px-1.5">
                <button
                  type="button"
                  className={stageIconBtn}
                  onClick={() => setSidebarOpen(false)}
                  title="Hide sources"
                >
                  <PanelLeftClose className="size-3.5" strokeWidth={1.75} />
                </button>
                <span className="text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
                  Sources
                  <span className="ml-1 font-normal tabular-nums text-zinc-400">
                    ({readSources.length})
                  </span>
                </span>
              </div>
              <div className="shrink-0 border-b border-zinc-200 px-1.5 py-1.5">
                <input
                  type="search"
                  data-docs-ai-bundle-search
                  value={bundleSearch}
                  onChange={(e) => setBundleSearch(e.target.value)}
                  placeholder="Search Sources…"
                  className="w-full rounded-md border border-zinc-200 bg-white px-2 py-1 text-[11px] outline-none placeholder:text-zinc-400 focus:border-[var(--accent)]"
                />
              </div>
              <div
                data-docs-ai-bundle-list
                className="docs-ai-scroll min-h-0 flex-1 space-y-1.5 overflow-auto p-2"
              >
                {!filteredReadSources.length ? (
                  <div className="rounded-md border border-dashed border-zinc-300 bg-white/70 px-2.5 py-4 text-center text-[11px] text-zinc-500">
                    {bundleSearch.trim()
                      ? "No sources match that search"
                      : "No sources yet"}
                  </div>
                ) : null}
                {filteredReadSources.map((s) => {
                  const bun = session.bundlesBySourceId[s.id];
                  const activeRow = active?.id === s.id;
                  const kbHighlight =
                    bundleKbNav.mode === "item" && bundleKbNav.id === s.id;
                  const doc = sourceUsesNativePdfViewer(s, sourceAiBundlePdfs);
                  const pending = bun?.status === "pending";
                  const failed = bun?.status === "error";
                  return (
                    <div
                      key={s.id}
                      data-docs-ai-bundle-row={s.id}
                      className={`group/row flex gap-1 rounded-md border transition-colors ${
                        pending
                          ? "border-dashed border-[var(--accent)]/50 bg-[var(--accent-soft)]/40 ring-1 ring-[var(--accent)]/20"
                          : failed
                            ? "border-red-300 bg-red-50/80"
                            : activeRow
                              ? doc
                                ? "border-amber-400/80 bg-amber-50 ring-1 ring-amber-300/40"
                                : "border-[var(--accent)]/40 bg-[var(--accent-soft)]"
                              : doc
                                ? "border-amber-200/90 bg-amber-50/70 hover:border-amber-300"
                                : "border-zinc-200/80 bg-white hover:border-zinc-300"
                      } ${
                        kbHighlight
                          ? "outline outline-2 outline-offset-1 outline-[var(--accent)]"
                          : ""
                      }`}
                    >
                      {renamingBundleId === s.id ? (
                        <div className="flex min-w-0 flex-1 items-center px-2 py-1.5">
                          <input
                            ref={renameBundleInputRef}
                            value={renameBundleDraft}
                            onChange={(e) =>
                              setRenameBundleDraft(e.target.value)
                            }
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                commitRenameBundle();
                              } else if (e.key === "Escape") {
                                e.preventDefault();
                                cancelRenameBundle();
                              }
                            }}
                            onBlur={() => commitRenameBundle()}
                            className="w-full rounded border border-[var(--accent)]/50 bg-white px-1.5 py-1 text-[11px] font-medium text-zinc-900 outline-none"
                            aria-label="Rename Bundle"
                          />
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => {
                            setBundleKbNav({ mode: "item", id: s.id });
                            patch((sess) => ({
                              ...sess,
                              activeSourceId: s.id,
                            }));
                          }}
                          className="min-w-0 flex-1 px-2.5 py-2 text-left disabled:cursor-wait"
                        >
                          <div className="mb-0.5 flex items-center gap-1">
                            {pending ? (
                              <Loader2
                                className="size-3 shrink-0 animate-spin text-[var(--accent)]"
                                strokeWidth={1.75}
                              />
                            ) : null}
                            {doc ? (
                              <>
                                <FileText
                                  className="size-3 shrink-0 text-amber-700"
                                  strokeWidth={1.75}
                                />
                                <span className="rounded bg-amber-100 px-1 py-px text-[9px] font-semibold uppercase tracking-wide text-amber-800">
                                  PDF
                                </span>
                              </>
                            ) : null}
                          </div>
                          <div className="line-clamp-3 text-[11px] font-medium leading-snug text-zinc-900">
                            {bun?.title || s.title}
                          </div>
                          <div className="mt-0.5 truncate text-[9.5px] text-zinc-500">
                            {pending
                              ? "Bundling…"
                              : failed
                                ? bun?.error || "Bundle failed"
                                : doc
                                  ? "Native PDF viewer"
                                  : bun?.status || "bundle"}
                          </div>
                        </button>
                      )}
                      {renamingBundleId === s.id ? null : (
                        <div className="flex shrink-0 items-center gap-0.5 self-start py-1.5 pr-1">
                          <button
                            type="button"
                            title="Rename Bundle"
                            disabled={pending}
                            className="inline-flex h-6 w-6 items-center justify-center rounded-full text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800 disabled:cursor-not-allowed disabled:opacity-30"
                            onClick={(e) => {
                              e.stopPropagation();
                              beginRenameBundle(s.id, bun?.title || s.title);
                            }}
                          >
                            <Pencil className="size-3.5" strokeWidth={1.75} />
                          </button>
                          <button
                            type="button"
                            title="Open Source"
                            disabled={!sourceOpenUrl(s)}
                            className="inline-flex h-6 w-6 items-center justify-center rounded-full text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800 disabled:cursor-not-allowed disabled:opacity-30"
                            onClick={(e) => {
                              e.stopPropagation();
                              openExternal(s);
                            }}
                          >
                            <ExternalLink
                              className="size-3.5"
                              strokeWidth={1.75}
                            />
                          </button>
                          <button
                            type="button"
                            title="Remove from Bundles"
                            className="inline-flex h-6 w-6 items-center justify-center rounded-full text-zinc-500 hover:bg-red-50 hover:text-red-600"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (renamingBundleId === s.id) {
                                cancelRenameBundle();
                              }
                              patch((sess) => {
                                const { [s.id]: _gone, ...rest } =
                                  sess.bundlesBySourceId;
                                void _gone;
                                const nextSelected = sess.selected.filter(
                                  (x) => x.id !== s.id,
                                );
                                const nextSources = readStageSources({
                                  ...sess,
                                  selected: nextSelected,
                                  bundlesBySourceId: rest,
                                });
                                return {
                                  ...sess,
                                  selected: nextSelected,
                                  bundlesBySourceId: rest,
                                  activeSourceId:
                                    sess.activeSourceId === s.id
                                      ? nextSources[0]?.id || null
                                      : sess.activeSourceId,
                                };
                              });
                            }}
                          >
                            <Trash2 className="size-3.5" strokeWidth={1.75} />
                          </button>
                        </div>
                      )}
                      {renamingBundleId === s.id ? (
                        <button
                          type="button"
                          title="Cancel rename"
                          className="m-1 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-zinc-500 hover:bg-zinc-100"
                          onMouseDown={(e) => {
                            // Avoid input blur committing before cancel.
                            e.preventDefault();
                            e.stopPropagation();
                            cancelRenameBundle();
                          }}
                        >
                          <X className="size-3.5" strokeWidth={1.75} />
                        </button>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </aside>
          ) : null}
          <div className="relative min-h-0 min-w-0 flex-1">
            {findOpen ? (
              <div
                data-docs-ai-find-bar
                role="search"
                className="absolute top-2 right-3 z-40 flex max-w-[min(100%-1rem,28rem)] items-center gap-1 rounded-md border border-zinc-200 bg-white p-1 shadow-lg"
              >
                <Search
                  className="ml-1 size-3.5 shrink-0 text-zinc-400"
                  strokeWidth={1.75}
                />
                <input
                  ref={findInputRef}
                  value={findQuery}
                  onChange={(event) => {
                    const value = event.target.value;
                    setFindQuery(value);
                    findQueryRef.current = value;
                    if (findDebounceRef.current != null) {
                      window.clearTimeout(findDebounceRef.current);
                    }
                    findDebounceRef.current = window.setTimeout(() => {
                      findDebounceRef.current = null;
                      runFindRef.current(value, 0);
                    }, 140);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      runFindRef.current(
                        findQuery,
                        event.shiftKey ? -1 : 1,
                      );
                    } else if (event.key === "Escape") {
                      event.preventDefault();
                      setFindOpen(false);
                      setFindReveal(null);
                      window.getSelection()?.removeAllRanges();
                    }
                  }}
                  placeholder="Find in this Bundle"
                  aria-label="Find text in this Bundle"
                  className="min-w-0 flex-1 border-0 bg-transparent px-1 py-1 text-[11px] text-zinc-800 outline-none"
                />
                <span
                  className="shrink-0 text-center text-[9.5px] text-zinc-400"
                  aria-live="polite"
                  title={
                    findHits[findIndex]?.sourceTitle
                      ? `In “${findHits[findIndex]!.sourceTitle}”`
                      : undefined
                  }
                >
                  {findQuery.trim()
                    ? findHits.length
                      ? `${findIndex + 1}/${findHits.length}`
                      : "0/0"
                    : ""}
                </span>
                <button
                  type="button"
                  title="Previous match (Shift+Enter)"
                  aria-label="Previous match"
                  className="rounded p-1 text-zinc-500 hover:bg-zinc-100"
                  onClick={() => runFindRef.current(findQuery, -1)}
                >
                  <ChevronUp className="size-3.5" strokeWidth={1.75} />
                </button>
                <button
                  type="button"
                  title="Next match (Enter)"
                  aria-label="Next match"
                  className="rounded p-1 text-zinc-500 hover:bg-zinc-100"
                  onClick={() => runFindRef.current(findQuery, 1)}
                >
                  <ChevronDown className="size-3.5" strokeWidth={1.75} />
                </button>
                <button
                  type="button"
                  title="Close find"
                  aria-label="Close find"
                  className="rounded p-1 text-zinc-500 hover:bg-zinc-100"
                  onClick={() => {
                    setFindOpen(false);
                    setFindReveal(null);
                    window.getSelection()?.removeAllRanges();
                  }}
                >
                  <X className="size-3.5" strokeWidth={1.75} />
                </button>
              </div>
            ) : null}
            {!active ? (
              <div className="flex h-full items-center justify-center text-[12px] text-zinc-500">
                No bundles left — go back to Hunt.
              </div>
            ) : showPdfViewer ? (
              pdfError ? (
                <div className="flex h-full flex-col items-center justify-center gap-3 bg-[#e4e6ea] p-6 text-center">
                  <div className="max-w-sm rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-[12px] text-amber-900">
                    {pdfError}
                  </div>
                  {sourceOpenUrl(active) ? (
                    <button
                      type="button"
                      className={stageRibbonBtn}
                      onClick={() => openExternal(active)}
                    >
                      <ExternalLink className="size-3.5" strokeWidth={1.75} />
                      Open Source in browser
                    </button>
                  ) : null}
                </div>
              ) : pdfWaitingUpload || !pdfViewerSrc ? (
                <div className="flex h-full items-center justify-center gap-2 bg-[#e4e6ea] text-[12px] text-zinc-500">
                  <Loader2 className="size-4 animate-spin" />
                  Opening PDF…
                </div>
              ) : (
                <PdfDocumentViewer
                  src={pdfViewerSrc}
                  title={active.title}
                  variant="source-ai"
                  toolbarPortalId="docs-ai-pdf-toolbar-slot"
                  screenshotPortalId="docs-ai-pdf-screenshot-slot"
                  findHotkeysEnabled={showPdfViewer}
                  citeUi={embedded ? "host" : "popup"}
                  onSelectionChange={
                    embedded
                      ? (sel) =>
                          setCiteSel(sel ? { quote: sel.quote, page: sel.page } : null)
                      : undefined
                  }
                  onCiteQuote={
                    onCite
                      ? ({ quote, page }) =>
                          onCite({
                            quote,
                            page,
                            title: active.title,
                            uploadFileId: active.uploadFileId || undefined,
                            filename: active.uploadFilename || undefined,
                            url: active.finalUrl || active.pageUrl || undefined,
                            sourceId: active.id,
                            folderId: citationDestFolderId,
                            quiet: embedded,
                          })
                      : undefined
                  }
                  onCapturePage={
                    onCite
                      ? ({ blob, page }) => {
                          void citePdfScreenshot(blob, page);
                        }
                      : undefined
                  }
                  trailing={embedded ? destPicker : undefined}
                />
              )
            ) : activeBundle ? (
              <DocsAiBundleReader
                key={
                  activeBundle.sourceId ||
                  activeBundle.id ||
                  activeBundle.pageUrl ||
                  "bundle"
                }
                bundle={activeBundle}
                hideMedia={hideMedia}
                highlightNumbers={highlightNumbers}
                findReveal={
                  findReveal &&
                  findHits[findIndex]?.sourceId ===
                    (activeBundle.sourceId || active?.id)
                    ? findReveal
                    : null
                }
                citeUi={embedded ? "host" : "popup"}
                onSelectionChange={
                  embedded
                    ? (sel) => setCiteSel(sel ? { quote: sel.quote } : null)
                    : undefined
                }
                onCite={
                  onCite
                    ? (p) =>
                        onCite({
                          quote: p.quote,
                          title: p.title,
                          url: p.url,
                          bundleId: p.bundleId,
                          sourceId: p.sourceId,
                          blockIndex: p.blockIndex,
                          kind: p.kind,
                          mediaUrl: p.mediaUrl,
                          mediaCaption: p.mediaCaption,
                          folderId: citationDestFolderId,
                          quiet: embedded,
                        })
                    : undefined
                }
                onAddLinkAsBundle={bundleLinkFromReader}
                resolveWebpageLinkAction={resolveWebpageLinkAction}
                linkBundleBusy={linkBundling}
              />
            ) : (
              <div className="flex h-full items-center justify-center text-[12px] text-zinc-500">
                No bundle for this source.
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Stage 1 — Collect: Candidates | Selected + column ribbons
  /** Flat compact: icon + label always visible (no hover-expand). */
  const ribbonCompactBtn =
    "inline-flex h-8 shrink-0 items-center gap-1 rounded-md px-2 text-[11px] font-medium text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 disabled:cursor-not-allowed disabled:opacity-40";
  const accentNavBtn =
    "inline-flex h-8 shrink-0 items-center gap-1 rounded-md px-2 text-[12px] font-semibold text-[var(--accent)] hover:bg-[var(--accent-soft)]/70 disabled:cursor-not-allowed disabled:opacity-40";

  function toggleChecked(
    set: (updater: (prev: Set<string>) => Set<string>) => void,
    id: string,
    next: boolean,
  ) {
    set((prev) => {
      const out = new Set(prev);
      if (next) out.add(id);
      else out.delete(id);
      return out;
    });
  }

  function selectCheckedCandidates() {
    const ids = [...checkedCandidates];
    if (!ids.length) return;
    let preview = session;
    let sawDuplicate = false;
    const newlyAdded: DocsAiSource[] = [];
    for (const id of ids) {
      const result = selectSourceResult(preview, id);
      if (result.outcome === "duplicate") sawDuplicate = true;
      if (result.outcome === "moved") {
        const src = result.session.selected.find((s) => s.id === id);
        if (src) newlyAdded.push(src);
      }
      preview = result.session;
    }
    patch(() => preview);
    setCheckedCandidates(new Set());
    if (sawDuplicate) setDuplicateSelectedOpen(true);
    if (newlyAdded.length) void autoBundleItems(newlyAdded, preview);
  }

  function removeCheckedCandidates() {
    const ids = [...checkedCandidates];
    if (!ids.length) return;
    patch((s) => {
      let next = s;
      for (const id of ids) next = removeFromCandidates(next, id);
      return next;
    });
    setCheckedCandidates(new Set());
  }

  function removeCheckedSelected() {
    const ids = [...checkedSelected];
    if (!ids.length) return;
    patch((s) => {
      let next = s;
      for (const id of ids) next = removeFromSelected(next, id);
      return next;
    });
    setCheckedSelected(new Set());
  }

  return (
    <div
      className={`flex h-full min-h-0 flex-col ${
        embedded ? "bg-white" : "bg-[#f3f4f6]"
      }`}
    >
      <DesignConfirmDialog
        open={duplicateSelectedOpen}
        title="Already in Selected"
        message="That web page / link is already in the staged Selected area."
        confirmLabel="OK"
        hideCancel
        danger={false}
        onConfirm={() => setDuplicateSelectedOpen(false)}
        onCancel={() => setDuplicateSelectedOpen(false)}
      />
      <DesignConfirmDialog
        open={resetSelectedOpen}
        title="Clear Selected sources?"
        message="This clears the right-side selection so you can hunt again. Completed Bundles stay available via Go to Sources (and Contents)."
        confirmLabel="Clear"
        cancelLabel="Cancel"
        danger
        onConfirm={() => {
          setResetSelectedOpen(false);
          setCheckedSelected(new Set());
          patch((s) => resetSelectedOnly(s));
          onToast?.("Selected cleared — sources kept");
        }}
        onCancel={() => setResetSelectedOpen(false)}
      />
      <input
        ref={fileRef}
        type="file"
        accept={UPLOAD_ACCEPT}
        multiple
        className="hidden"
        onChange={(e) => {
          void onUploadFiles(e.target.files);
          e.target.value = "";
        }}
      />
      <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
      <section
        className="flex min-h-0 min-w-0 flex-col overflow-hidden border-r border-zinc-200 bg-zinc-50/80"
        onDragOver={(e) => e.preventDefault()}
        onDrop={() => onDropTo("candidates")}
      >
        <div
          className={`flex shrink-0 items-center gap-1 bg-white px-2 ${
            embedded
              ? "h-11 border-b border-zinc-200"
              : "flex-wrap border-b border-zinc-200 py-1.5"
          }`}
        >
          {embedded ? (
            <SourcesModeToggle
              value={contentPaneToSourcesMode(session.contentPane)}
              onChange={setEmbeddedMode}
            />
          ) : null}
          <input
            value={huntUrl}
            onChange={(e) => setHuntUrl(e.target.value)}
            placeholder=""
            aria-label="URL"
            className="min-w-0 flex-1 basis-[8rem] rounded-md border border-zinc-200 bg-white px-2 py-1 text-[12px] outline-none focus:border-[var(--accent)]"
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                runAddUrl();
              }
            }}
          />
          <button
            type="button"
            title="Add URL to Selected"
            className={ribbonCompactBtn}
            onClick={runAddUrl}
          >
            Add
          </button>
        </div>
        <div
          className={`flex h-8 shrink-0 items-center gap-1.5 px-2.5 ${
            embedded ? "bg-zinc-50/90" : "border-b border-zinc-200"
          }`}
        >
          <div className="text-[11px] font-semibold text-zinc-700">
            Candidates
            <span className="ml-1 text-[9px] font-normal tabular-nums text-zinc-400">
              {session.candidates.length}
            </span>
          </div>
          {checkedCandidates.size > 0 ? (
            <div className="flex items-center gap-1 text-[10px]">
              <button
                type="button"
                className="px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent)] hover:underline"
                onClick={selectCheckedCandidates}
              >
                Add ({checkedCandidates.size})
              </button>
              <button
                type="button"
                className="px-1.5 py-0.5 text-[10px] text-zinc-600 hover:text-red-700"
                onClick={removeCheckedCandidates}
              >
                Remove
              </button>
            </div>
          ) : null}
          <button
            type="button"
            title="Clear Candidates"
            className="ml-auto inline-flex h-6 shrink-0 items-center rounded-md px-1.5 text-[10px] font-medium text-zinc-500 hover:bg-red-50 hover:text-red-700"
            onClick={() => {
              setHuntUrl("");
              patch((s) => resetCandidatesOnly(s));
              onToast?.("Candidates cleared");
            }}
          >
            Clear
          </button>
          <div ref={infoRef} className="relative">
            <button
              type="button"
              title="About Sources"
              aria-expanded={infoOpen}
              aria-label="About Sources"
              className={`inline-flex h-7 w-7 items-center justify-center rounded-md text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 ${infoOpen ? "bg-zinc-100 text-zinc-700" : ""}`}
              onClick={() => setInfoOpen((o) => !o)}
            >
              <Info className="size-3.5" strokeWidth={1.75} />
            </button>
            {infoOpen ? (
              <div
                role="dialog"
                aria-label="About Sources"
                className="absolute top-full right-0 z-30 mt-1.5 w-[min(18.5rem,calc(100vw-2rem))] rounded-lg border border-zinc-200 bg-white p-3 shadow-lg"
              >
                <div className="mb-1.5 flex items-start justify-between gap-2">
                  <div className="text-[12px] font-semibold text-zinc-900">
                    Sources Library
                  </div>
                  <button
                    type="button"
                    className="rounded p-0.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
                    aria-label="Close"
                    onClick={() => setInfoOpen(false)}
                  >
                    <X className="size-3.5" strokeWidth={1.75} />
                  </button>
                </div>
                <p className="text-[11px] leading-snug text-zinc-600">
                  Drive-style library for this project. Upload files or paste a
                  URL, then Bundle readable text. Web search lives on the
                  Research tab — Sources does not call Exa, Tavily, or the LLM.
                </p>
                <ol className="mt-2 space-y-1.5 text-[11px] leading-snug text-zinc-600">
                  <li>
                    <span className="font-semibold text-zinc-800">1. Add</span>{" "}
                    — Paste a URL or Upload a PDF / spreadsheet / image.
                  </li>
                  <li>
                    <span className="font-semibold text-zinc-800">2. Select</span>{" "}
                    — Move Candidates into Selected.
                  </li>
                  <li>
                    <span className="font-semibold text-zinc-800">3. Bundle</span>{" "}
                    — Extract readable text into this folder (first-party fetch,
                    not a paid search API).
                  </li>
                </ol>
              </div>
            ) : null}
          </div>
        </div>
        <div className="docs-ai-scroll min-h-0 flex-1 space-y-1.5 overflow-auto p-2">
          {!session.candidates.length ? null : (
            session.candidates.map((c) => (
              <DocsAiSourceCard
                key={c.id}
                source={c}
                column="candidates"
                draggable
                bundled={sourceHasBundle(session, c.id)}
                checked={checkedCandidates.has(c.id)}
                onCheckedChange={(next) =>
                  toggleChecked(setCheckedCandidates, c.id, next)
                }
                onDragStart={() => {
                  dragIdRef.current = c.id;
                }}
                onSelect={() => promoteCandidateToSelected(c.id)}
                onOpenExternal={() => openExternal(c)}
              />
            ))
          )}
        </div>
      </section>

      <section
        className="flex min-h-0 min-w-0 flex-col overflow-hidden bg-white"
        onDragOver={(e) => e.preventDefault()}
        onDrop={() => onDropTo("selected")}
      >
        <div
          className={`flex shrink-0 items-center justify-end gap-1 bg-white px-2 ${
            embedded
              ? "h-11 border-b border-zinc-200"
              : "flex-wrap border-b border-zinc-200 py-1.5"
          }`}
        >
          <button
            type="button"
            title="Upload PDF"
            className={ribbonCompactBtn}
            onClick={() => fileRef.current?.click()}
          >
            <FileUp className="size-4 shrink-0" strokeWidth={1.75} />
            Upload
          </button>
          <button
            type="button"
            title={embedded ? "Back to source list" : "Go to Sources"}
            className={accentNavBtn}
            onClick={() => {
              if (embedded && onExitToLibrary) {
                onExitToLibrary();
                return;
              }
              patch((s) => ({
                ...s,
                stage: "read",
                bundlingProgress: null,
                activeSourceId:
                  s.activeSourceId ||
                  readStageSources(s)[0]?.id ||
                  null,
              }));
            }}
          >
            <BookOpen className="size-3.5 shrink-0" strokeWidth={1.75} />
            Sources
          </button>
        </div>
        <div
          className={`flex h-8 shrink-0 items-center gap-0.5 px-2.5 ${
            embedded ? "bg-zinc-50/90" : "border-b border-zinc-200"
          }`}
        >
          <div className="mr-auto flex min-w-0 items-center gap-1.5 pr-2">
            <span className="text-[11px] font-semibold text-zinc-700">
              Selected
            </span>
            <span className="text-[9px] font-normal tabular-nums text-zinc-400">
              {session.selected.length}
            </span>
            {checkedSelected.size > 0 ? (
              <button
                type="button"
                className="px-1.5 py-0.5 text-[10px] text-zinc-600 hover:text-red-700"
                onClick={removeCheckedSelected}
              >
                Remove ({checkedSelected.size})
              </button>
            ) : null}
          </div>
          <button
            type="button"
            disabled={!session.selected.length || rerolling || traversing}
            title="Clear Selected — Bundles stay in the folder list"
            className="inline-flex h-6 shrink-0 items-center rounded-md px-1.5 text-[10px] font-medium text-zinc-500 hover:bg-red-50 hover:text-red-700 disabled:cursor-not-allowed disabled:opacity-40"
            onClick={() => setResetSelectedOpen(true)}
          >
            Clear
          </button>
        </div>
        <div className="docs-ai-scroll min-h-0 flex-1 space-y-1.5 overflow-auto p-2">
          {!session.selected.length ? null : (
            session.selected.map((c) => (
              <DocsAiSourceCard
                key={c.id}
                source={c}
                column="selected"
                draggable
                bundling={
                  bundlingIds.has(c.id) ||
                  session.bundlesBySourceId?.[c.id]?.status === "pending"
                }
                bundled={
                  session.bundlesBySourceId?.[c.id]?.status === "ready" ||
                  session.bundlesBySourceId?.[c.id]?.status === "skipped"
                }
                onOpenBundle={
                  session.bundlesBySourceId?.[c.id]?.status === "ready"
                    ? () => openBundledSource(c.id)
                    : undefined
                }
                checked={checkedSelected.has(c.id)}
                onCheckedChange={(next) =>
                  toggleChecked(setCheckedSelected, c.id, next)
                }
                onDragStart={() => {
                  dragIdRef.current = c.id;
                }}
                onOpenExternal={() => openExternal(c)}
              />
            ))
          )}
        </div>
      </section>
      </div>
    </div>
  );
}
