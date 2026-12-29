"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Folder,
  Highlighter,
  ImageIcon,
  Link2,
  PanelTop,
  Quote,
  Search,
  LayoutGrid,
  List,
  Loader2,
  Trash2,
  Unlink2,
  X,
} from "lucide-react";

import { DesignConfirmDialog } from "@/components/workspace/design/DesignConfirmDialog";
import { CitationMediaThumb } from "@/components/workspace/design/CitationMediaThumb";
import {
  DesignInspectorShell,
  type DesignInspectorMode,
} from "@/components/workspace/design/DesignInspectorShell";
import type {
  CitationUseMode,
  DesignCitation,
  CitationStyleId,
} from "@/lib/design-document";
import {
  citationMatchesFolderView,
  LIBRARY_CITATION_IDS_MIME,
  type CitationsFolderViewId,
  type LibraryFolder,
} from "@/lib/library-folders";
import { CitationFolderPicker } from "@/components/workspace/design/CitationFolderPicker";
import {
  CITATION_STYLES,
  citationHasMedia,
  citationHasOpenableSource,
  citationMatchesQuery,
  citationPageLabel,
  citationQuoteFaceText,
  citationStyleMeta,
  citationStylePreview,
  formatCitationEntry,
  formatInTextCitation,
  formatSpatialDatasetCitation,
  groupCitationsBySourceRecentFirst,
  citationIdsSharingSources,
  sortCitationsForStyle,
  sortCitationsOldestFirst,
} from "@/lib/design-citations";
import { storymapCitationIndex } from "@/lib/storymap-document";
import {
  applyTreeClickSelection,
  clickModifiers,
} from "@/lib/tree-multi-select";

export type CitationsPaneSurface = "docs" | "canvas";

export type { CitationUseMode };
export type CitationsPaneSection = "library" | "add" | "style" | "page";
export type CitationsControlsSection = "add" | "style";

const PANE_NAV_BASE: { id: CitationsPaneSection; label: string }[] = [
  { id: "library", label: "Citations" },
  { id: "style", label: "Style" },
];

function HighlightRibbonButton({
  on,
  onToggle,
  compact = false,
  iconOnly = false,
}: {
  on: boolean;
  onToggle: () => void;
  compact?: boolean;
  iconOnly?: boolean;
}) {
  return (
    <button
      type="button"
      title={on ? "Hide connected in-text highlights" : "Highlight connected in-text citations"}
      aria-label={on ? "Highlight on" : "Highlight"}
      aria-pressed={on}
      onClick={onToggle}
      className={`inline-flex shrink-0 cursor-pointer items-center justify-center rounded-md border font-semibold ${
        iconOnly
          ? compact
            ? "size-7"
            : "size-8"
          : compact
            ? "h-7 gap-1 px-1.5 text-[10.5px]"
            : "h-8 gap-1 px-2 text-[11px]"
      } ${
        on
          ? "border-amber-300 bg-amber-50 text-amber-900"
          : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 hover:text-zinc-950"
      }`}
    >
      <Highlighter
        className={compact ? "size-3.5" : "size-4"}
        strokeWidth={1.75}
      />
      {iconOnly ? null : "Highlight"}
    </button>
  );
}

/** Style chooser — name button; chevron reveals examples. */
export function CitationStylePicker({
  citationStyle,
  onChangeStyle,
}: {
  citationStyle: CitationStyleId;
  onChangeStyle: (style: CitationStyleId) => void;
}) {
  const [openIds, setOpenIds] = useState<Record<string, boolean>>({});
  return (
    <div className="flex flex-col gap-1.5" role="radiogroup" aria-label="Citation style">
      {CITATION_STYLES.map((s) => {
        const active = citationStyle === s.id;
        const preview = citationStylePreview(s.id);
        const open = Boolean(openIds[s.id]);
        return (
          <div
            key={s.id}
            className={`overflow-hidden rounded-md border ${
              active
                ? "border-[var(--accent)] bg-[var(--accent-soft)]"
                : "border-zinc-200 bg-white hover:border-zinc-300"
            }`}
          >
            <div className="flex items-stretch">
              <button
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => onChangeStyle(s.id)}
                className="min-w-0 flex-1 px-2.5 py-2 text-left"
              >
                <span
                  className={`block text-[13px] leading-tight font-semibold ${
                    active ? "text-[var(--accent)]" : "text-zinc-900"
                  }`}
                >
                  {s.label}
                </span>
              </button>
              <button
                type="button"
                title={open ? "Hide examples" : "Show examples"}
                aria-label={open ? `Hide ${s.label} examples` : `Show ${s.label} examples`}
                aria-expanded={open}
                onClick={() =>
                  setOpenIds((prev) => ({ ...prev, [s.id]: !prev[s.id] }))
                }
                className="inline-flex w-8 shrink-0 items-center justify-center text-zinc-500 hover:bg-zinc-50 hover:text-zinc-800"
              >
                {open ? (
                  <ChevronUp className="size-3.5" strokeWidth={1.75} />
                ) : (
                  <ChevronDown className="size-3.5" strokeWidth={1.75} />
                )}
              </button>
            </div>
            {open ? (
              <div className="space-y-1 border-t border-zinc-200/80 px-2.5 py-2 text-[11px] leading-snug text-zinc-900">
                <p>
                  <span className="font-medium">Example In-Text: </span>
                  {preview.inText}
                </p>
                <p>
                  <span className="font-medium">Example Reference: </span>
                  {preview.reference}
                </p>
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

type Props = {
  citations: DesignCitation[];
  citationStyle: CitationStyleId;
  onChangeCitations: (next: DesignCitation[]) => void;
  onChangeStyle: (style: CitationStyleId) => void;
  /** Project map layers — shown under Citations → Spatial layers filter. */
  spatialLayers?: Array<{
    id: string;
    title: string;
    citation?: string | null;
    citation_publisher?: string | null;
    citation_url?: string | null;
    citation_year?: string | null;
  }>;
  /** Docs: insert at caret. Optional; entry cards are copy-only in V1. */
  onInsertText?: (text: string) => void;
  /** Storymap / Docs: insert a cite, quote, or paraphrase use. */
  onInsertCitation?: (
    citation: DesignCitation,
    index1Based: number,
    mode?: CitationUseMode,
  ) => void;
  /** Storymap: insert the excerpt as a quotation plus in-text cite. */
  onInsertQuote?: (citation: DesignCitation, index1Based: number) => void;
  /** Storymap: amber-highlight every inserted quote, paraphrase, and mark. */
  highlightInserted?: boolean;
  onToggleHighlightInserted?: () => void;
  /**
   * Storymap: used library ids so IEEE [n] / insert index match Credits
   * (alphabetical), not the whole project library order.
   */
  usedCitationIds?: string[];
  /** Storymap: select this library card (thin accent outline) and scroll it. */
  focusCitationId?: string | null;
  focusCitationNonce?: number;
  /**
   * Storymap: an uncited range is highlighted — show Connect so the
   * typed in-text (e.g. `(EPA, 5)`) becomes the Credits jump link.
   */
  connectableSelection?: boolean;
  /** Storymap: this library id is the connected mark under the caret. */
  connectedCitationId?: string | null;
  onDisconnectCitation?: (citation: DesignCitation) => void;
  /** Storymap: jump the canvas to the first use of this library id. */
  onRevealCitationUse?: (citationId: string) => void;
  /** Docs: insert media embed at caret. Optional; entry cards are copy-only in V1. */
  onInsertMedia?: (citation: DesignCitation, index1Based: number) => void;
  onClose: () => void;
  mode: DesignInspectorMode;
  onModeChange: (mode: DesignInspectorMode) => void;
  onToast: (msg: string) => void;
  /**
   * docs — auto-insert into the document (+ optional copy).
   * canvas — Frame / Presentation / Storymap: copy formatted text for text boxes.
   */
  surface?: CitationsPaneSurface;
  /** Open a standalone Citations workspace tab (from overlays). */
  onOpenInDesignTab?: () => void;
  /** Reopen the PDF upload, Source AI Bundle, or URL this citation came from. */
  onOpenCitationSource?: (citation: DesignCitation) => void;
  /** Docked panel width (Source AI / upload overlays use a wider pane). */
  dockWidthPx?: number;
  /** When false, hide pop-out and keep a docked pane only. */
  allowFloating?: boolean;
  /** Paint chrome first; load the library list on the next turn. */
  deferBody?: boolean;
  /** Full-page Citations tab (no inspector dock chrome). */
  variant?: "inspector" | "standalone" | "embedded";
  /**
   * Storymap Open Citations is the chrome SSOT (compact search, black tabs,
   * oldest-first, no Folder / Select All). Docs / Frame / Presentation
   * inspectors pass this so the writing matches.
   */
  libraryChrome?: "default" | "storymap";
  /** Pass-through to DesignInspectorShell — push shifts Docs left. */
  shellLayout?: "overlay" | "push";
  /** Inspector subtab (Citations / Style). Controlled when set. */
  section?: CitationsPaneSection;
  onSectionChange?: (section: CitationsPaneSection) => void;
  /** Standalone: library list (left tree lives in the tab). */
  standalonePanel?: "library" | "style";
  /** Hide Citations / Spatial layers chips (tree provides that). */
  hideKindToggle?: boolean;
  /** Controlled Citations vs Spatial layers. */
  libraryKind?: "quotes" | "spatial";
  onLibraryKindChange?: (kind: "quotes" | "spatial") => void;
  /** Folder filter for Open Citations (inspector / Storymap). */
  libraryFolders?: LibraryFolder[];
  viewFolderId?: CitationsFolderViewId;
  onViewFolderIdChange?: (id: CitationsFolderViewId) => void;
  /** Citations tab: create a subfolder of the folder being viewed. */
  onAddFolder?: () => void;
  /** Direct child folders of the current Citations folder (Drive tiles). */
  childFolders?: Array<{ id: string; name: string; count: number }>;
  onOpenChildFolder?: (id: string) => void;
  onChildFolderDrop?: (folderId: string, citationIds: string[]) => void;
};

export function DocsCitationsPane({
  citations,
  citationStyle,
  onChangeCitations,
  onChangeStyle,
  spatialLayers = [],
  onInsertCitation,
  onInsertQuote,
  highlightInserted = false,
  onToggleHighlightInserted,
  usedCitationIds,
  focusCitationId,
  focusCitationNonce = 0,
  connectableSelection = false,
  connectedCitationId = null,
  onDisconnectCitation,
  onRevealCitationUse,
  onInsertMedia,
  onClose,
  mode,
  onModeChange,
  onToast,
  onOpenInDesignTab,
  onOpenCitationSource,
  dockWidthPx,
  allowFloating = true,
  deferBody = false,
  variant = "inspector",
  libraryChrome = "default",
  shellLayout = "overlay",
  section: sectionProp,
  onSectionChange,
  standalonePanel = "library",
  hideKindToggle = false,
  libraryKind: libraryKindProp,
  onLibraryKindChange,
  libraryFolders = [],
  viewFolderId,
  onViewFolderIdChange,
  onAddFolder,
  childFolders = [],
  onOpenChildFolder,
  onChildFolderDrop,
}: Props) {
  const [sectionLocal, setSectionLocal] =
    useState<CitationsPaneSection>("library");
  const rawSection = sectionProp ?? sectionLocal;
  const section: "library" | "style" =
    rawSection === "style" ? "style" : "library";
  const setSection = (next: CitationsPaneSection) => {
    if (sectionProp === undefined) setSectionLocal(next);
    onSectionChange?.(next);
  };
  const [libraryQuery, setLibraryQuery] = useState("");
  const [libraryLayout, setLibraryLayout] = useState<"list" | "grid">(
    () => (variant === "standalone" ? "grid" : "list"),
  );
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [librarySelection, setLibrarySelection] = useState<Set<string>>(
    () => new Set(),
  );
  const [libraryAnchor, setLibraryAnchor] = useState<string | null>(null);
  const paneRootRef = useRef<HTMLDivElement | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<
    null | "selected" | "all" | { one: string; title: string }
  >(null);
  const [focusedCitationId, setFocusedCitationId] = useState<string | null>(
    null,
  );
  const [libraryKindLocal, setLibraryKindLocal] = useState<"quotes" | "spatial">(
    "quotes",
  );
  const libraryKind = libraryKindProp ?? libraryKindLocal;
  const setLibraryKind = (kind: "quotes" | "spatial") => {
    if (libraryKindProp === undefined) setLibraryKindLocal(kind);
    onLibraryKindChange?.(kind);
  };
  const openSourceViaCitationsTab =
    variant === "embedded" && Boolean(onOpenInDesignTab);
  const compactLibraryChrome =
    variant === "embedded" || libraryChrome === "storymap";

  const [bodyReady, setBodyReady] = useState(!deferBody);
  useEffect(() => {
    if (!deferBody) {
      const t = window.setTimeout(() => setBodyReady(true), 0);
      return () => window.clearTimeout(t);
    }
    const t = window.setTimeout(() => setBodyReady(true), 0);
    return () => window.clearTimeout(t);
  }, [deferBody]);

  const paneNavItems = PANE_NAV_BASE;

  const sorted = sortCitationsForStyle(citations, citationStyle);
  const usedIdSet = useMemo(
    () => citationIdsSharingSources(citations, usedCitationIds),
    [citations, usedCitationIds],
  );
  const scopedCitations = useMemo(() => {
    if (compactLibraryChrome) return citations;
    if (!onViewFolderIdChange || viewFolderId == null) return citations;
    return citations.filter((c) =>
      citationMatchesFolderView(c.folderId, viewFolderId, libraryFolders),
    );
  }, [compactLibraryChrome, citations, viewFolderId, libraryFolders, onViewFolderIdChange]);
  const groups = useMemo(() => {
    if (!bodyReady) return [];
    const ordered = sortCitationsForStyle(scopedCitations, citationStyle);
    const filtered = scopedCitations.filter((c) => {
      const n = usedCitationIds
        ? storymapCitationIndex(usedCitationIds, scopedCitations, c.id)
        : (() => {
            const i = ordered.findIndex((x) => x.id === c.id);
            return i >= 0 ? i + 1 : 1;
          })();
      return citationMatchesQuery(
        c,
        libraryQuery,
        formatCitationEntry(c, citationStyle, n),
        formatInTextCitation(c, citationStyle, n),
      );
    });
    return compactLibraryChrome
      ? [
          {
            key: "oldest",
            label: "",
            citations: sortCitationsOldestFirst(filtered),
          },
        ]
      : groupCitationsBySourceRecentFirst(filtered);
  }, [
    compactLibraryChrome,
    scopedCitations,
    libraryQuery,
    citationStyle,
    usedCitationIds,
    bodyReady,
  ]);

  useEffect(() => {
    if (!focusCitationId) return;
    const prepare = window.setTimeout(() => {
      setFocusedCitationId(focusCitationId);
      setLibrarySelection(new Set([focusCitationId]));
      setLibraryAnchor(focusCitationId);
      setSection("library");
      setLibraryQuery("");
      const hit = citations.find((c) => c.id === focusCitationId);
      if (
        hit &&
        onViewFolderIdChange &&
        viewFolderId != null &&
        viewFolderId !== "all" &&
        !citationMatchesFolderView(hit.folderId, viewFolderId, libraryFolders)
      ) {
        onViewFolderIdChange("all");
      }
    }, 0);
    const scroll = window.setTimeout(() => {
      const card = document.querySelector(
        `[data-citation-card="${CSS.escape(focusCitationId)}"]`,
      );
      const scroller = card?.closest("[data-citations-scroll]");
      if (card instanceof HTMLElement && scroller instanceof HTMLElement) {
        const cardRect = card.getBoundingClientRect();
        const scrollerRect = scroller.getBoundingClientRect();
        const delta =
          cardRect.top +
          cardRect.height / 2 -
          (scrollerRect.top + scroller.clientHeight * 0.35);
        scroller.scrollTo({
          top: Math.max(0, scroller.scrollTop + delta),
          behavior: "smooth",
        });
      } else if (card instanceof HTMLElement) {
        card.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }, 80);
    return () => {
      window.clearTimeout(prepare);
      window.clearTimeout(scroll);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusCitationId, focusCitationNonce]);

  function citationNumber(c: DesignCitation): number {
    if (usedCitationIds) {
      return storymapCitationIndex(usedCitationIds, citations, c.id);
    }
    const i = sorted.findIndex((x) => x.id === c.id);
    return i >= 0 ? i + 1 : 1;
  }

  async function copyText(text: string, label = "Copied") {
    const t = (text || "").trim();
    if (!t) return;
    try {
      await navigator.clipboard.writeText(t);
      onToast(label);
    } catch {
      onToast("Couldn’t copy — select and copy manually");
    }
  }

  function remove(id: string) {
    onChangeCitations(citations.filter((c) => c.id !== id));
    setLibrarySelection((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }

  function removeIds(ids: string[]) {
    if (!ids.length) return;
    const drop = new Set(ids);
    onChangeCitations(citations.filter((c) => !drop.has(c.id)));
    setLibrarySelection(new Set());
  }

  const visibleCitationIds = useMemo(
    () => groups.flatMap((g) => g.citations.map((c) => c.id)),
    [groups],
  );
  const allVisibleSelected =
    visibleCitationIds.length > 0 &&
    visibleCitationIds.every((id) => librarySelection.has(id));

  function selectAllVisible() {
    setLibrarySelection(new Set(visibleCitationIds));
    setLibraryAnchor(visibleCitationIds[0] || null);
  }

  function deselectAll() {
    setLibrarySelection(new Set());
    setLibraryAnchor(null);
  }

  const visibleChildFolders = useMemo(() => {
    const q = libraryQuery.trim().toLowerCase();
    if (!q) return childFolders;
    return childFolders.filter((f) => f.name.toLowerCase().includes(q));
  }, [childFolders, libraryQuery]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "a") return;
      const target = e.target;
      if (target instanceof HTMLElement) {
        const tag = target.tagName;
        if (
          tag === "INPUT" ||
          tag === "TEXTAREA" ||
          tag === "SELECT" ||
          target.isContentEditable
        ) {
          return;
        }
      }
      const root = paneRootRef.current;
      if (!root) return;
      const node = target instanceof Node ? target : null;
      const tabRoot = root.closest("[data-citations-library-tab]");
      const inTab =
        tabRoot instanceof HTMLElement &&
        ((node && tabRoot.contains(node)) ||
          (document.activeElement instanceof Node &&
            tabRoot.contains(document.activeElement)));
      const inPane =
        (node && root.contains(node)) ||
        document.activeElement === root ||
        (document.activeElement instanceof Node &&
          root.contains(document.activeElement));
      if (variant === "standalone") {
        if (!inTab && !inPane) return;
      } else if (!inPane) {
        return;
      }
      if (libraryKind === "spatial") return;
      e.preventDefault();
      selectAllVisible();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [variant, libraryKind, visibleCitationIds]);

  const ribbonBtn =
    "inline-flex h-8 shrink-0 items-center gap-1 rounded-md px-2 text-[11px] font-semibold text-zinc-700 hover:bg-zinc-100 hover:text-zinc-950 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-zinc-700";
  const ribbonBtnOn =
    "inline-flex h-8 shrink-0 items-center gap-1 rounded-md bg-[var(--accent-soft)] px-2 text-[11px] font-semibold text-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-[var(--accent-soft)]";
  const libraryEmpty =
    libraryKind === "spatial"
      ? spatialLayers.length === 0
      : scopedCitations.length === 0;
  const showKindToggle = !hideKindToggle && variant === "standalone";
  const folderViewPicker =
    !compactLibraryChrome &&
    onViewFolderIdChange &&
    viewFolderId != null ? (
      <CitationFolderPicker
        mode="view"
        compact
        folders={libraryFolders}
        value={viewFolderId}
        onChange={onViewFolderIdChange}
        buttonLabel="Folder"
      />
    ) : null;

  const librarySearch = (
    <div
      className={`relative shrink-0 ${
        variant === "standalone" ? "w-48" : "min-w-0 flex-1"
      }`}
    >
      <Search
        className={`pointer-events-none absolute top-1/2 -translate-y-1/2 text-zinc-400 ${
          compactLibraryChrome
            ? "left-1.5 size-3.5"
            : "left-2 size-4"
        }`}
        strokeWidth={1.75}
      />
      <input
        value={libraryQuery}
        onChange={(e) => setLibraryQuery(e.target.value)}
        placeholder="Search Citations..."
        className={`w-full rounded-md border border-zinc-200 bg-white py-0 outline-none focus:border-zinc-400 ${
          compactLibraryChrome
            ? "h-7 pr-1.5 pl-6 text-[11px]"
            : "h-8 pr-2 pl-8 text-[13px]"
        }`}
      />
    </div>
  );

  const layoutToggle =
    variant === "standalone" ? (
      <div className="inline-flex shrink-0 items-center rounded-md border border-zinc-200 p-0.5">
        <button
          type="button"
          title="List view"
          onClick={() => setLibraryLayout("list")}
          className={`inline-flex size-7 items-center justify-center rounded ${
            libraryLayout === "list"
              ? "bg-zinc-100 text-zinc-900"
              : "text-zinc-500 hover:text-zinc-800"
          }`}
        >
          <List className="size-4" strokeWidth={2} />
        </button>
        <button
          type="button"
          title="Grid view"
          onClick={() => setLibraryLayout("grid")}
          className={`inline-flex size-7 items-center justify-center rounded ${
            libraryLayout === "grid"
              ? "bg-zinc-100 text-zinc-900"
              : "text-zinc-500 hover:text-zinc-800"
          }`}
        >
          <LayoutGrid className="size-4" strokeWidth={2} />
        </button>
      </div>
    ) : null;

  const libraryRibbonTools = (
    <>
      {!compactLibraryChrome && libraryKind !== "spatial" ? (
        <>
          {variant === "standalone" && onAddFolder ? (
            <button
              type="button"
              title="Add a subfolder in this folder"
              onClick={onAddFolder}
              className={ribbonBtn}
            >
              <Folder className="size-4" strokeWidth={2} />
              Add Folder
            </button>
          ) : null}
          {variant !== "standalone" ? (
            <button
              type="button"
              title={allVisibleSelected ? "Deselect all" : "Select all"}
              disabled={libraryEmpty}
              onClick={() => {
                if (allVisibleSelected) deselectAll();
                else selectAllVisible();
              }}
              className={allVisibleSelected ? ribbonBtnOn : ribbonBtn}
            >
              <CheckSquare className="size-4" strokeWidth={2} />
              {allVisibleSelected ? "Deselect All" : "Select All"}
            </button>
          ) : null}
          {allVisibleSelected ? (
            <button
              type="button"
              title="Delete all selected citations"
              onClick={() => setDeleteConfirm("selected")}
              className={`${ribbonBtn} text-red-700 hover:text-red-800`}
            >
              <Trash2 className="size-4" strokeWidth={2} />
              Delete All
            </button>
          ) : null}
        </>
      ) : null}
      {folderViewPicker}
      {variant === "standalone" ? <div className="min-w-0 flex-1" /> : null}
      {librarySearch}
      {layoutToggle}
      {onToggleHighlightInserted ? (
        <HighlightRibbonButton
          on={highlightInserted}
          onToggle={onToggleHighlightInserted}
          compact={compactLibraryChrome}
          iconOnly={compactLibraryChrome}
        />
      ) : compactLibraryChrome ? null : (
        <span className="shrink-0 px-1.5 text-[11px] font-semibold tracking-wide tabular-nums text-zinc-400 uppercase">
          {librarySelection.size
            ? `${librarySelection.size} selected`
            : `${scopedCitations.length} citation${scopedCitations.length === 1 ? "" : "s"}`}
        </span>
      )}
    </>
  );

  const libraryActionRibbon = compactLibraryChrome ? (
    <div className="w-full shrink-0 border-b border-zinc-200">
      <div className="flex w-full items-center gap-0.5 px-1 py-1">
        {libraryRibbonTools}
      </div>
    </div>
  ) : (
    <div className="flex h-11 w-full shrink-0 items-center gap-1 border-b border-zinc-200 px-1.5">
      {libraryRibbonTools}
    </div>
  );

  function indexOf(c: DesignCitation): number {
    return citationNumber(c);
  }

  const stylePanel = (
    <CitationStylePicker
      citationStyle={citationStyle}
      onChangeStyle={onChangeStyle}
    />
  );

  const spatialRows = useMemo(() => {
    const q = libraryQuery.trim().toLowerCase();
    return spatialLayers.filter((layer) => {
      if (!q) return true;
      const hay = [
        layer.title,
        layer.citation,
        layer.citation_publisher,
        layer.citation_url,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [spatialLayers, libraryQuery]);

  const cardGrid = variant === "standalone" && libraryLayout === "grid";
  const cardListClass = cardGrid
    ? "grid grid-cols-3 content-start items-stretch gap-2"
    : "flex min-w-0 flex-col gap-1.5";
  // 5 × 12px × leading-snug (1.375) — collapsed passage / cropped media share this box.
  const collapsedFaceClass = "h-[82.5px]";

  const libraryPanel = (
    <div
      ref={paneRootRef}
      tabIndex={-1}
      className="flex min-w-0 flex-col gap-2 outline-none"
    >
      {showKindToggle ? (
      <div className="flex gap-1">
        {(
          [
            ["quotes", "Citations", citations.length],
            ["spatial", "Spatial layers", spatialLayers.length],
          ] as const
        ).map(([id, label, count]) => {
          const on = libraryKind === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setLibraryKind(id)}
              className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                on
                  ? "border-zinc-800 bg-zinc-900 text-white"
                  : "border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300"
              }`}
            >
              {label} ({count})
            </button>
          );
        })}
      </div>
      ) : null}
      {libraryKind === "spatial" ? (
        <div className={cardListClass}>
          {!spatialLayers.length ? (
            <p className="px-2 py-8 text-center text-[12px] text-zinc-400">
              No Spatial Layers Yet...
            </p>
          ) : !spatialRows.length ? (
            <p className="px-2 py-8 text-center text-[12px] text-zinc-400">
              No spatial layers match “{libraryQuery.trim()}”.
            </p>
          ) : (
            spatialRows.map((layer) => {
              const entryText = formatSpatialDatasetCitation(
                {
                  title: layer.title,
                  authors: layer.citation_publisher,
                  year: layer.citation_year,
                  url: layer.citation_url,
                  publisher: layer.citation_publisher,
                  curatedCitation: layer.citation,
                  accessedAt: new Date().toISOString(),
                },
                citationStyle,
              );
              return (
                <div
                  key={layer.id}
                  className="rounded-md border border-zinc-200 bg-white p-2 shadow-sm"
                >
                  <div className="truncate text-[12px] font-medium text-zinc-900">
                    {layer.title}
                  </div>
                  <div className="mt-0.5 text-[10px] text-zinc-500">
                    Spatial layer · {citationStyleMeta(citationStyle).label}
                  </div>
                  <p className="mt-1.5 text-[11px] leading-snug text-zinc-600">
                    {entryText}
                  </p>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    <button
                      type="button"
                      className="inline-flex items-center gap-0.5 rounded border border-zinc-200 px-1.5 py-0.5 text-[10px] font-medium text-zinc-700 hover:bg-zinc-50"
                      onClick={() => void copyText(entryText, "Reference copied")}
                    >
                      <Copy className="size-3" strokeWidth={1.75} />
                      Reference
                    </button>
                    {layer.citation_url ? (
                      <a
                        href={layer.citation_url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-0.5 rounded border border-zinc-200 px-1.5 py-0.5 text-[10px] font-medium text-zinc-700 hover:bg-zinc-50"
                      >
                        <ExternalLink className="size-3" strokeWidth={1.75} />
                        Landing Page
                      </a>
                    ) : null}
                  </div>
                </div>
              );
            })
          )}
        </div>
      ) : (
        <>
      {!scopedCitations.length && !visibleChildFolders.length ? (
        <p className="px-2 py-8 text-center text-[12px] text-zinc-400">
          {citations.length && viewFolderId && viewFolderId !== "all"
            ? "No Citations In This Folder."
            : "No Citations Yet..."}
          {compactLibraryChrome && !citations.length ? (
            <span className="mt-1 block text-[11px]">
              Cite A Passage In Research Tab Or Sources View.
            </span>
          ) : null}
        </p>
      ) : !groups.length && !visibleChildFolders.length ? (
        <p className="px-2 py-8 text-center text-[12px] text-zinc-400">
          No Citations Match “{libraryQuery.trim()}”.
        </p>
      ) : (
        <div className={cardListClass}>
            {visibleChildFolders.map((folder) => (
              <button
                key={`folder-${folder.id}`}
                type="button"
                onClick={() => onOpenChildFolder?.(folder.id)}
                onDragOver={(e) => {
                  if (!onChildFolderDrop) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                }}
                onDrop={(e) => {
                  if (!onChildFolderDrop) return;
                  e.preventDefault();
                  const raw =
                    e.dataTransfer.getData(LIBRARY_CITATION_IDS_MIME) || "";
                  onChildFolderDrop(folder.id, raw.split(",").filter(Boolean));
                }}
                className={`flex min-w-0 items-center gap-2 rounded-md border border-zinc-200 bg-zinc-50/80 p-2 text-left shadow-sm hover:border-zinc-300 hover:bg-zinc-50 ${
                  cardGrid ? "h-full" : ""
                }`}
              >
                <Folder
                  className="size-4 shrink-0 text-zinc-600"
                  fill="currentColor"
                  strokeWidth={0}
                />
                <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-zinc-900">
                  {folder.name}
                </span>
                <span className="shrink-0 text-[9px] tabular-nums text-zinc-400">
                  {folder.count}
                </span>
              </button>
            ))}
            {groups.flatMap((group) => group.citations).map((c) => {
              const n = indexOf(c);
              const isMedia = citationHasMedia(c);
              const inText = formatInTextCitation(c, citationStyle, n);
              const entryText = formatCitationEntry(c, citationStyle, n);
              const expanded = Boolean(expandedIds[c.id]);
              const quoteBody = citationQuoteFaceText(c);
              const passageText = quoteBody;
              const dragText =
                (isMedia
                  ? (c.mediaCaption || quoteBody || c.title || "").trim()
                  : quoteBody) || entryText.replace(/[“”"]/g, "");
              const canDrag = isMedia ? true : Boolean(dragText);
              const isUsed = usedIdSet.has(c.id);
              const isDisconnectTarget =
                Boolean(connectedCitationId) && connectedCitationId === c.id;
              return (
                <div
                  key={c.id}
                  data-citation-card={c.id}
                  draggable={canDrag}
                  onMouseDown={(e) => {
                    if (e.shiftKey) e.preventDefault();
                  }}
                  title={
                    canDrag
                      ? isMedia
                        ? "Drag onto the canvas to place as an image"
                        : "Drag onto the document to insert quote + citation"
                      : undefined
                  }
                  className={`flex min-w-0 flex-col rounded-md border p-2 shadow-sm ${
                    expanded ? "overflow-visible" : "overflow-hidden"
                  } ${cardGrid ? "h-full" : ""} ${
                    canDrag ? "cursor-grab active:cursor-grabbing" : ""
                  } ${
                    focusedCitationId === c.id
                      ? "border-zinc-900 bg-zinc-100"
                      : librarySelection.has(c.id)
                        ? "border-zinc-200 bg-zinc-100"
                        : "border-zinc-200 bg-white"
                  }`}
                  onClick={(e) => {
                    const hit = e.target as HTMLElement | null;
                    if (hit?.closest("button, a, input, textarea")) return;
                    const { additive, range } = clickModifiers(e);
                    if (additive || range) {
                      e.preventDefault();
                      const next = applyTreeClickSelection(
                        visibleCitationIds,
                        librarySelection,
                        c.id,
                        {
                          additive,
                          range,
                          anchor: libraryAnchor,
                        },
                      );
                      setLibrarySelection(next.ids);
                      setLibraryAnchor(next.anchor);
                      setFocusedCitationId(c.id);
                      return;
                    }
                    setLibrarySelection(new Set([c.id]));
                    setLibraryAnchor(c.id);
                    setFocusedCitationId(c.id);
                    if (isUsed) onRevealCitationUse?.(c.id);
                  }}
                  onDragStart={(e) => {
                    const hit = e.target as HTMLElement | null;
                    if (hit?.closest("button, a, input, textarea")) {
                      e.preventDefault();
                      return;
                    }
                    if (!canDrag) {
                      e.preventDefault();
                      return;
                    }
                    const ids =
                      librarySelection.has(c.id) && librarySelection.size > 1
                        ? [...librarySelection]
                        : [c.id];
                    e.dataTransfer.setData(
                      "text/plain",
                      dragText || c.title || "Figure",
                    );
                    e.dataTransfer.setData(
                      "application/x-si-citation-quote",
                      dragText || "",
                    );
                    e.dataTransfer.setData(
                      LIBRARY_CITATION_IDS_MIME,
                      ids.join(","),
                    );
                    if (isMedia) {
                      e.dataTransfer.setData(
                        "application/x-si-citation-media",
                        c.id,
                      );
                    }
                    e.dataTransfer.effectAllowed = "copyMove";
                  }}
                >
                  {isMedia ? (
                    <CitationMediaThumb
                      citation={c}
                      className={`relative overflow-hidden rounded border border-zinc-100 bg-zinc-50 ${
                        expanded ? "h-52" : collapsedFaceClass
                      }`}
                      imgClassName="absolute inset-0 h-full w-full object-cover object-center"
                    />
                  ) : (
                    <p
                      className={`min-w-0 overflow-hidden text-[12px] leading-snug font-normal break-words ${
                        passageText ? "text-zinc-800" : "text-zinc-400"
                      } ${
                        expanded
                          ? "whitespace-pre-wrap"
                          : `${collapsedFaceClass} line-clamp-5`
                      }`}
                      title={passageText || undefined}
                    >
                      {passageText || "No passage"}
                    </p>
                  )}
                  {expanded ? (
                    <div className="mt-1.5 min-w-0 space-y-1 border-t border-zinc-100 pt-1.5">
                      {isMedia && passageText ? (
                        <p className="min-w-0 text-[12px] leading-snug font-normal text-zinc-800 break-words whitespace-pre-wrap">
                          {passageText}
                        </p>
                      ) : null}
                      <p className="min-w-0 text-[10px] leading-snug font-medium text-zinc-800 break-words whitespace-pre-wrap">
                        {c.title || "Untitled"}
                      </p>
                      <p className="min-w-0 text-[9.5px] leading-snug break-words whitespace-pre-wrap text-zinc-600">
                        <span className="font-medium text-zinc-500">
                          In-Text:{" "}
                        </span>
                        {inText || "—"}
                      </p>
                      <p className="min-w-0 text-[9.5px] leading-snug break-words whitespace-pre-wrap text-zinc-600">
                        <span className="font-medium text-zinc-500">
                          Reference:{" "}
                        </span>
                        {entryText || "—"}
                      </p>
                      {c.url ? (
                        <p className="min-w-0 text-[9.5px] leading-snug break-all text-zinc-600">
                          <span className="font-medium text-zinc-500">
                            URL:{" "}
                          </span>
                          {c.url}
                        </p>
                      ) : null}
                      {openSourceViaCitationsTab ||
                      (citationHasOpenableSource(c) && onOpenCitationSource) ? (
                        <button
                          type="button"
                          className="text-[10px] font-medium text-zinc-600 underline-offset-2 hover:underline"
                          onClick={() => {
                            if (openSourceViaCitationsTab) {
                              onOpenInDesignTab?.();
                              return;
                            }
                            onOpenCitationSource?.(c);
                          }}
                        >
                          Open source
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                  <div className="mt-auto flex min-w-0 flex-nowrap items-center gap-0.5 pt-1.5">
                    {isMedia && onInsertMedia ? (
                      <button
                        type="button"
                        title="Insert as a Storymap image with caption and Credits link"
                        className="inline-flex shrink-0 items-center gap-0.5 rounded border border-zinc-200 px-1.5 py-0.5 text-[10px] font-medium text-zinc-700 hover:bg-zinc-50"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => onInsertMedia(c, n)}
                      >
                        <ImageIcon className="size-3" strokeWidth={1.75} />
                        Insert
                      </button>
                    ) : null}
                    {isDisconnectTarget && onDisconnectCitation ? (
                      <button
                        type="button"
                        title="Disconnect this in-text citation from this source"
                        className="inline-flex shrink-0 items-center gap-0.5 rounded border border-zinc-900 bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium text-zinc-900 hover:bg-zinc-200"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => onDisconnectCitation(c)}
                      >
                        <Unlink2 className="size-3" strokeWidth={1.75} />
                        Disconnect
                      </button>
                    ) : null}
                    {!isDisconnectTarget &&
                    connectableSelection &&
                    onInsertCitation ? (
                      <button
                        type="button"
                        title="Connect the highlighted in-text citation to this source"
                        className={`inline-flex shrink-0 items-center gap-0.5 rounded border px-1.5 py-0.5 text-[10px] font-medium ${
                          compactLibraryChrome
                            ? "border-zinc-900 bg-zinc-100 text-zinc-900 hover:bg-zinc-200"
                            : "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] hover:bg-[var(--accent-soft)]"
                        }`}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => onInsertCitation(c, n, "paraphrase")}
                      >
                        <Link2 className="size-3" strokeWidth={1.75} />
                        Connect
                      </button>
                    ) : null}
                    {!isMedia &&
                    !isDisconnectTarget &&
                    !connectableSelection &&
                    onInsertCitation ? (
                      <button
                        type="button"
                        title="Insert a generated in-text mark at the caret"
                        className="inline-flex shrink-0 items-center gap-0.5 rounded border border-zinc-200 px-1.5 py-0.5 text-[10px] font-medium text-zinc-700 hover:bg-zinc-50"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => onInsertCitation(c, n, "cite")}
                      >
                        <Quote className="size-3" strokeWidth={1.75} />
                        Cite
                      </button>
                    ) : null}
                    {!connectableSelection && !isDisconnectTarget ? (
                    <button
                      type="button"
                      disabled={!passageText && !onInsertQuote && !onInsertCitation}
                      title={
                        onInsertCitation || onInsertQuote
                          ? "Insert the excerpt in quotation marks with an in-text cite"
                          : "Copy quote"
                      }
                      className="inline-flex shrink-0 items-center gap-0.5 rounded border border-zinc-200 px-1.5 py-0.5 text-[10px] font-medium text-zinc-700 hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-40"
                      onMouseDown={
                        onInsertCitation || onInsertQuote
                          ? (e) => e.preventDefault()
                          : undefined
                      }
                      onClick={() => {
                        if (onInsertCitation) {
                          onInsertCitation(c, n, "quote");
                          return;
                        }
                        if (onInsertQuote) {
                          onInsertQuote(c, n);
                          return;
                        }
                        void copyText(passageText, "Quote copied");
                      }}
                    >
                      <Copy className="size-3" strokeWidth={1.75} />
                      Quote
                    </button>
                    ) : null}
                    {!connectableSelection && !isDisconnectTarget ? (
                    <button
                      type="button"
                      title="Copy the bibliography line (Credits / References)"
                      className="inline-flex shrink-0 items-center gap-0.5 rounded border border-zinc-200 px-1.5 py-0.5 text-[10px] font-medium text-zinc-700 hover:bg-zinc-50"
                      onClick={() =>
                        void copyText(entryText, "Reference copied")
                      }
                    >
                      <Copy className="size-3" strokeWidth={1.75} />
                      Reference
                    </button>
                    ) : null}
                    <button
                      type="button"
                      title="Delete"
                      aria-label="Delete citation"
                      className="inline-flex size-6 shrink-0 items-center justify-center rounded border border-zinc-200 text-zinc-700 hover:bg-red-50 hover:text-red-700"
                      onClick={() =>
                        setDeleteConfirm({
                          one: c.id,
                          title: c.title || "citation",
                        })
                      }
                    >
                      <Trash2 className="size-3" strokeWidth={1.75} />
                    </button>
                    <button
                      type="button"
                      title={expanded ? "Show less" : "Show more"}
                      aria-label={expanded ? "Show less" : "Show more"}
                      aria-expanded={expanded}
                      className="ml-auto inline-flex size-6 shrink-0 items-center justify-center rounded text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800"
                      onClick={() =>
                        setExpandedIds((prev) => ({
                          ...prev,
                          [c.id]: !prev[c.id],
                        }))
                      }
                    >
                      {expanded ? (
                        <ChevronUp className="size-3.5" strokeWidth={1.75} />
                      ) : (
                        <ChevronDown className="size-3.5" strokeWidth={1.75} />
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
        </div>
      )}
        </>
      )}
    </div>
  );

  const paneNav = (
    <div
      role="tablist"
      aria-label="Citations sections"
      className="grid min-w-0 flex-1 grid-cols-2"
    >
      {paneNavItems.map((n) => {
        const active = section === n.id;
        return (
          <button
            key={n.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => setSection(n.id)}
            className={`cursor-pointer border-b-2 px-1 text-center font-semibold transition-colors ${
              compactLibraryChrome
                ? "h-7 py-0 text-[10.5px]"
                : "py-2.5 text-[12px]"
            } ${
              active
                ? compactLibraryChrome
                  ? "border-zinc-900 bg-zinc-100 text-zinc-900"
                  : "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                : "border-transparent text-zinc-500 hover:bg-zinc-50 hover:text-zinc-800"
            }`}
          >
            {n.label}
          </button>
        );
      })}
    </div>
  );

  const paneSectionBody =
    section === "library" ? libraryPanel : stylePanel;

  const deleteOne =
    deleteConfirm && typeof deleteConfirm === "object"
      ? deleteConfirm
      : null;
  const deleteDialog = (
    <DesignConfirmDialog
      open={deleteConfirm != null}
      title={
        deleteConfirm === "all"
          ? "Delete all citations?"
          : deleteConfirm === "selected"
            ? "Delete selected citations?"
            : `Delete “${deleteOne?.title || "citation"}”?`
      }
      message={
        deleteConfirm === "all"
          ? `Remove all ${citations.length} citations from this project library. This cannot be undone.`
          : deleteConfirm === "selected"
            ? `Remove ${librarySelection.size} selected citation${librarySelection.size === 1 ? "" : "s"} from the project library.`
            : "Remove this citation from the project library."
      }
      confirmLabel={
        deleteConfirm === "all"
          ? "Delete all"
          : deleteConfirm === "selected"
            ? "Delete selected"
            : "Delete"
      }
      danger
      onCancel={() => setDeleteConfirm(null)}
      onConfirm={() => {
        if (deleteConfirm === "all") {
          removeIds(citations.map((c) => c.id));
          onToast("All citations deleted");
        } else if (deleteConfirm === "selected") {
          removeIds([...librarySelection]);
          onToast("Selected citations deleted");
        } else if (deleteOne) {
          remove(deleteOne.one);
          onToast("Citation deleted");
        }
        setDeleteConfirm(null);
      }}
    />
  );

  if (variant === "embedded") {
    return (
      <div className="flex h-full min-h-0 flex-col bg-white text-[12px] text-zinc-700">
        <div
          className="flex h-7 shrink-0 items-stretch border-b border-zinc-200"
        >
          {paneNav}
          <div className="flex shrink-0 items-center gap-0.5 px-0.5">
            <button
              type="button"
              className="inline-flex size-6 items-center justify-center rounded text-zinc-400 hover:bg-zinc-100 hover:text-zinc-800"
              title="Close pane"
              aria-label="Close"
              onClick={onClose}
            >
              <X className="size-3.5" />
            </button>
          </div>
        </div>
        {section === "library" ? libraryActionRibbon : null}
        <div
          data-citations-scroll
          className="no-scrollbar min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain px-3 py-2.5"
        >
          {paneSectionBody}
        </div>
        {deleteDialog}
      </div>
    );
  }

  if (variant === "standalone") {
    return (
      <div className="flex h-full min-h-0 flex-col bg-white text-[12px] text-zinc-700">
        {standalonePanel === "library" ? libraryActionRibbon : null}
        <div
          data-citations-scroll
          className="no-scrollbar min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain p-3 pt-2"
        >
          {standalonePanel === "style" ? stylePanel : libraryPanel}
        </div>
        {deleteDialog}
      </div>
    );
  }

  return (
    <>
    <DesignInspectorShell
      title="Citations"
      mode={mode}
      onModeChange={onModeChange}
      onClose={onClose}
      hideBack
      dockWidthPx={dockWidthPx}
      allowFloating={allowFloating}
      layout={shellLayout}
      titleContent={paneNav}
      stickyBelowHeader={
        section === "library" ? libraryActionRibbon : null
      }
      titleActions={
        onOpenInDesignTab ? (
          <button
            type="button"
            title="Open Citations tab"
            className="inline-flex size-6 cursor-pointer items-center justify-center rounded text-zinc-400 hover:bg-zinc-100 hover:text-zinc-800"
            onClick={onOpenInDesignTab}
          >
            <PanelTop className="size-3.5" strokeWidth={1.75} />
          </button>
        ) : null
      }
    >
      {bodyReady ? (
        paneSectionBody
      ) : (
        <div className="flex min-h-[220px] items-center justify-center">
          <Loader2
            className="size-5 animate-spin text-zinc-400"
            strokeWidth={1.75}
            aria-label="Loading citations"
          />
        </div>
      )}
    </DesignInspectorShell>
    {deleteDialog}
    </>
  );
}
