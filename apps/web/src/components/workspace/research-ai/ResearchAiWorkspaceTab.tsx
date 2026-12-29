"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  BookOpen,
  ChevronDown,
  ExternalLink,
  FileText,
  Film,
  Folder,
  Image as ImageIcon,
  MessageSquarePlus,
  Mic,
  PanelLeft,
  PanelLeftClose,
  Star,
  Trash2,
} from "lucide-react";

import type {
  ResearchAiChat,
  ResearchAiSession,
  ResearchCandidate,
  ResearchChatCitation,
  ResearchChatMessage,
} from "@/lib/research-ai";
import {
  addResearchAiChat,
  deleteResearchAiChat,
  emptyResearchAiSession,
  getActiveResearchChat,
  patchActiveResearchChat,
  RESEARCH_AI_MAX_CHATS,
  RESEARCH_AI_SOURCES_PANE_MAX,
  inferBundleMediaKind,
  bundleMediaIconClass,
  researchLabelFromQuestion,
  stripSourceFromResearchMessages,
} from "@/lib/research-ai";
import type {
  ResearchFacetProgress,
  ResearchWebCollectPhase,
} from "@/lib/research-ai/web-collect";
import {
  collectDescendantFolderIds,
  ensureUntitledLibraryFolder,
  patchLibraryFolder,
  preferActiveLibraryRoots,
  resolveFolderInPreferredTree,
  libraryFolderRootId,
  libraryFolderChildren,
  LIBRARY_MAX_CHILD_DEPTH,
  type LibraryFolder,
} from "@/lib/library-folders";
import {
  bundleHasFigures,
  findDocsAiLibraryEntry,
  looksLikePdfUrl,
  cloneLibraryEntryToFolder,
  type DocsAiLibraryEntry,
} from "@/lib/docs-ai";
import type { DocsAiCitePayload } from "@/components/workspace/docs-ai/DocsAiWorkspaceTab";
import {
  askFocusedSource,
  briefStarterSources,
  candidateToDocsSource,
  docsSourcesToCandidates,
  FIND_MORE_CAP,
  researchBundleUrl,
  researchWebBundleSelected,
  researchWebDiscover,
  researchWebTraverseUrl,
  insertCandidatesAfterParent,
  rankDiscoveryEntries,
} from "@/lib/research-ai/web-collect";
import { ResearchAiBundlePreview } from "@/components/workspace/research-ai/ResearchAiBundlePreview";
import { ResearchAiChatColumn } from "@/components/workspace/research-ai/ResearchAiChatColumn";
import type { CardBusyKind, DeckBusy } from "@/components/workspace/research-ai/ResearchAiPickDeck";
import { ResearchAiChatPicker } from "./ResearchAiChatPicker";
import { startResearchSourceDrag } from "@/components/workspace/research-ai/ResearchAiSourcePacks";
import { DesignConfirmDialog } from "@/components/workspace/design/DesignConfirmDialog";
import { CitationFolderPicker } from "@/components/workspace/design/CitationFolderPicker";

function extractTraverseSeed(text: string): string | null {
  const t = (text || "").trim();
  const labeled = t.match(/^traverse(?:\s+this)?\s+(https?:\/\/\S+)/i);
  if (labeled) return labeled[1].replace(/[),.;]+$/, "");
  if (/^https?:\/\/\S+$/i.test(t)) return t.replace(/[),.;]+$/, "");
  return null;
}

function looksLikeIdentityChat(text: string): boolean {
  const q = text.trim().replace(/\s+/g, " ");
  if (!q || q.length > 80) return false;
  if (/\b(finance|upgrade|build|install|permit|operate)\b/i.test(q)) return false;
  return /\b(you|you're|you've|your|yours|ur)\b/i.test(q);
}

function looksLikeThanks(text: string): boolean {
  return /^(thanks|thank you|thx|ok|okay|got it|cool|nice|great|sounds good)[\s.!]*$/i.test(
    text.trim(),
  );
}

function friendlyAssistantError(err: unknown): string {
  const raw = err instanceof Error ? err.message : "Ask failed";
  const t = raw.trim();
  if (!t || /^not found$/i.test(t) || /failed \(404\)/i.test(t)) {
    return "I couldn't complete that turn. Try again, or paste a source URL in the composer.";
  }
  if (/no sources found|no credible sources/i.test(t)) {
    return "I searched but didn't find usable pages yet. Try rephrasing, or paste a URL and I'll read it.";
  }
  if (/web search is not wired/i.test(t)) {
    return "Web Search isn't available in this workspace right now.";
  }
  if (t.length > 280) {
    return "Something went wrong while researching. Try again in a moment.";
  }
  return t;
}

const IDENTITY_FALLBACK =
  "I'm Research AI in this Geospatial Intelligence workspace. I find credible web pages for your question so you can add them to this chat's Sources folder. Check a card to Bundle it, Traverse to follow links, or paste a URL. What do you want to look up?";

type ResearchAiPreviewView = {
  previewBundleId: string | null;
  previewPending: {
    title: string;
    url: string;
    kind?: string;
    candidateId: string;
    error?: string;
  } | null;
  previewCitation: ResearchChatCitation | null;
  previewPct: number;
  contextOpen: boolean;
};

/** Survive leaving Map / Storymap / Dataset AI with a Bundle or PDF still open. */
const researchAiPreviewByTab = new Map<string, ResearchAiPreviewView>();

function researchAiPreviewKey(
  tabId: string | undefined,
  projectId: string,
): string {
  return tabId || `project:${projectId}`;
}

type Props = {
  /** Workspace tab id — restore open Bundle/PDF preview across tab switches. */
  tabId?: string;
  projectId: string;
  session: ResearchAiSession;
  onChange: (
    next: ResearchAiSession | ((prev: ResearchAiSession) => ResearchAiSession),
  ) => void;
  folders: LibraryFolder[];
  library: DocsAiLibraryEntry[];
  /** Commit library mutations (Web Search Bundles selected pages). */
  onLibraryChange?: (
    next:
      | DocsAiLibraryEntry[]
      | ((prev: DocsAiLibraryEntry[]) => DocsAiLibraryEntry[]),
  ) => void;
  /** Commit folder mutations (chat-tied Web Search folder). */
  onFoldersChange?: (
    next: LibraryFolder[] | ((prev: LibraryFolder[]) => LibraryFolder[]),
  ) => void;
  onOpenBundlesLibrary?: () => void;
  onToast?: (msg: string) => void;
  /** Highlight in preview → project citations library (page / URL). */
  onCite?: (payload: DocsAiCitePayload) => void;
  /** Where new cites file (`null` = Unfiled). */
  citationDestFolderId?: string | null;
  onCitationDestFolderIdChange?: (id: string | null) => void;
  /** Delete chat + its Sources folder / citations (parent snapshot cascade). */
  onDeleteChatAndFolder?: (chatId: string) => void;
  defaultResearchEffort?: "quick" | "standard" | "deep";
};

function newMsgId(): string {
  return `rm-${Math.random().toString(16).slice(2, 10)}`;
}

function MediaIcon({
  kind,
  className,
}: {
  kind: string;
  className?: string;
}) {
  const size = (className || "size-3.5 shrink-0")
    .replace(/\btext-\S+/g, "")
    .trim();
  const color =
    kind === "pdf"
      ? bundleMediaIconClass("pdf")
      : kind === "webpage" || kind === "web" || !kind
        ? bundleMediaIconClass("webpage")
        : "text-zinc-600";
  const cn = `${size} ${color}`;
  if (kind === "image") return <ImageIcon className={cn} strokeWidth={1.75} />;
  if (kind === "video") return <Film className={cn} strokeWidth={1.75} />;
  if (kind === "audio") return <Mic className={cn} strokeWidth={1.75} />;
  if (kind === "text" || kind === "document" || kind === "pdf") {
    return <FileText className={cn} strokeWidth={1.75} />;
  }
  return <BookOpen className={cn} strokeWidth={1.75} />;
}

function expandScopeFolderIds(
  folders: LibraryFolder[],
  folderIds: string[],
): Set<string> {
  const out = new Set<string>();
  for (const id of folderIds) {
    for (const d of collectDescendantFolderIds(folders, id)) out.add(d);
  }
  return out;
}

function scopeFolderIds(scope: ResearchAiChat["scope"]): string[] {
  if (scope?.kind === "folders") return scope.folderIds;
  return [];
}

function scopeLabel(
  folders: LibraryFolder[],
  scope: ResearchAiChat["scope"],
): string | null {
  const ids = scopeFolderIds(scope);
  if (!ids.length) return null;
  if (ids.length === 1) {
    return folders.find((f) => f.id === ids[0])?.name || "1 folder";
  }
  return `${ids.length} folders`;
}

function ResizeHandle({
  onDrag,
}: {
  onDrag: (dx: number) => void;
}) {
  const dragging = useRef(false);
  const lastX = useRef(0);
  const onDragRef = useRef(onDrag);
  useEffect(() => {
    onDragRef.current = onDrag;
  }, [onDrag]);

  useEffect(() => {
    function onMove(e: MouseEvent) {
      if (!dragging.current) return;
      const dx = e.clientX - lastX.current;
      lastX.current = e.clientX;
      onDragRef.current(dx);
    }
    function onUp() {
      dragging.current = false;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    }
    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup", onUp);
    return () => {
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup", onUp);
    };
  }, []);

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      title="Drag to resize"
      onMouseDown={(e) => {
        e.preventDefault();
        dragging.current = true;
        lastX.current = e.clientX;
        document.body.style.cursor = "col-resize";
        document.body.style.userSelect = "none";
      }}
      className="z-20 w-[3px] shrink-0 cursor-col-resize bg-zinc-300 hover:bg-zinc-400 active:bg-zinc-500"
    />
  );
}

export function ResearchAiWorkspaceTab({
  tabId,
  projectId,
  session,
  onChange,
  folders,
  library,
  onLibraryChange,
  onFoldersChange,
  onOpenBundlesLibrary,
  onToast,
  onCite,
  citationDestFolderId = null,
  onDeleteChatAndFolder,
  defaultResearchEffort = "standard",
}: Props) {
  const viewKey = researchAiPreviewKey(tabId, projectId);
  const savedPreview = researchAiPreviewByTab.get(viewKey);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [deckBusy, setDeckBusy] = useState<{
    messageId: string;
    kind: NonNullable<DeckBusy>;
  } | null>(null);
  const [statusLabel, setStatusLabel] = useState<string | undefined>();
  const [facets, setFacets] = useState<ResearchFacetProgress[]>([]);
  const [contextOpen, setContextOpen] = useState(
    savedPreview?.contextOpen ?? true,
  );
  const [chatsOpen, setChatsOpen] = useState(false);
  const [pendingDeleteChatId, setPendingDeleteChatId] = useState<string | null>(
    null,
  );
  const [pendingDeleteSource, setPendingDeleteSource] =
    useState<DocsAiLibraryEntry | null>(null);
  const [previewBundleId, setPreviewBundleId] = useState<string | null>(
    savedPreview?.previewBundleId ?? null,
  );
  const [previewPending, setPreviewPending] = useState<{
    title: string;
    url: string;
    kind?: string;
    candidateId: string;
    error?: string;
  } | null>(savedPreview?.previewPending ?? null);
  const [previewCitation, setPreviewCitation] =
    useState<ResearchChatCitation | null>(
      savedPreview?.previewCitation ?? null,
    );
  const [cardBusy, setCardBusy] = useState<Record<string, CardBusyKind>>({});
  const cardBusyRef = useRef<Record<string, CardBusyKind>>({});
  const [animateMessageId, setAnimateMessageId] = useState<string | null>(null);
  const [enterUserId, setEnterUserId] = useState<string | null>(null);
  const [revealToken, setRevealToken] = useState(0);
  /** Percent of Chat|preview stage for Bundle preview (even 50/50). */
  const [previewPct, setPreviewPct] = useState(savedPreview?.previewPct ?? 50);
  const [sourceDestFolderId, setSourceDestFolderId] = useState<string | null>(
    null,
  );
  const stageRef = useRef<HTMLDivElement>(null);
  const sourcesScrollRef = useRef<HTMLDivElement>(null);
  const [scrollToSourceId, setScrollToSourceId] = useState<string | null>(null);
  /** Latest library/folders for ask after async Web Search merge (avoid stale closure). */
  const libraryRef = useRef(library);
  const foldersRef = useRef(folders);
  const autoTitleRef = useRef<string | null>(null);
  const activeChat = getActiveResearchChat(session);
  const messages = activeChat.messages || [];

  const folderIdsKey = folders.map((f) => f.id).join(",");

  useEffect(() => {
    researchAiPreviewByTab.set(viewKey, {
      previewBundleId,
      previewPending,
      previewCitation,
      previewPct,
      contextOpen,
    });
  }, [
    viewKey,
    previewBundleId,
    previewPending,
    previewCitation,
    previewPct,
    contextOpen,
  ]);

  const patchChat = useCallback(
    (
      p:
        | Partial<ResearchAiChat>
        | ((
            c: ResearchAiChat,
          ) => Partial<ResearchAiChat> | ResearchAiChat),
    ) => {
      onChange((prev) => {
        const base = prev || emptyResearchAiSession();
        return patchActiveResearchChat(base, (c) => {
          const next = typeof p === "function" ? p(c) : p;
          return { ...c, ...next, updatedAt: new Date().toISOString() };
        });
      });
    },
    [onChange],
  );

  useEffect(() => {
    const t = window.setTimeout(() => {
      const current = activeChat.chatFolderId;
      if (current && folders.some((f) => f.id === current)) return;
      if (!onFoldersChange) return;
      const ensured = ensureUntitledLibraryFolder(folders);
      if (ensured.folders !== folders) {
        onFoldersChange(ensured.folders);
        foldersRef.current = ensured.folders;
      }
      if (!ensured.folderId) return;
      patchChat({
        chatFolderId: ensured.folderId,
        scope: { kind: "folders", folderIds: [ensured.folderId] },
      });
    }, 0);
    return () => window.clearTimeout(t);
  }, [
    activeChat.id,
    activeChat.chatFolderId,
    folderIdsKey,
    folders,
    onFoldersChange,
    patchChat,
  ]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      libraryRef.current = library;
      foldersRef.current = folders;
    }, 0);
    return () => window.clearTimeout(t);
  }, [library, folders]);

  const roots = useMemo(
    () => preferActiveLibraryRoots(folders, library),
    [folders, library],
  );

  const rawSelectedIds = scopeFolderIds(activeChat.scope);
  const selectedIds = useMemo(
    () =>
      rawSelectedIds.map((id) =>
        resolveFolderInPreferredTree(folders, roots, id),
      ),
    [rawSelectedIds, folders, roots],
  );

  useEffect(() => {
    const dest = activeChat.chatFolderId;
    if (!dest || !folders.some((f) => f.id === dest)) return;
    const rootId = libraryFolderRootId(folders, dest);
    const raw =
      activeChat.scope?.kind === "folders" ? activeChat.scope.folderIds : [];
    if (raw.length === 1 && raw[0] === rootId) return;
    const t = window.setTimeout(() => {
      patchChat({
        scope: { kind: "folders", folderIds: [rootId] },
      });
    }, 0);
    return () => window.clearTimeout(t);
  }, [
    folders,
    activeChat.chatFolderId,
    activeChat.scope,
    patchChat,
  ]);

  const includedIds = useMemo(
    () => expandScopeFolderIds(folders, selectedIds),
    [folders, selectedIds],
  );

  /** Bundles currently grounding Ask — the only rows shown in Sources. */
  const activeSources = useMemo(() => {
    if (!selectedIds.length) return [] as DocsAiLibraryEntry[];
    return library
      .filter((e) => e.folderId && includedIds.has(e.folderId))
      .slice(0, RESEARCH_AI_SOURCES_PANE_MAX);
  }, [selectedIds, library, includedIds]);

  const relatedTotal = activeSources.length;
  const visibleSources = activeSources;
  const sourceIdsKey = activeSources.map((e) => e.id).join("|");
  const seenSourceIdsRef = useRef<Set<string>>(new Set());
  const lastSourcesChatIdRef = useRef<string | null>(null);
  const [enteringSourceIds, setEnteringSourceIds] = useState<Set<string>>(
    () => new Set(),
  );

  // Animate only sources that arrive while this chat is already showing —
  // reload / tab revisit / chat switch paints the current list statically.
  useEffect(() => {
    const chatId = activeChat.id;
    const ids = sourceIdsKey ? sourceIdsKey.split("|") : [];
    const timer = window.setTimeout(() => {
      if (lastSourcesChatIdRef.current !== chatId) {
        lastSourcesChatIdRef.current = chatId;
        seenSourceIdsRef.current = new Set(ids);
        setEnteringSourceIds(new Set());
        return;
      }
      const seen = seenSourceIdsRef.current;
      const live = new Set(ids);
      const fresh = ids.filter((id) => !seen.has(id));
      for (const id of [...seen]) {
        if (!live.has(id)) seen.delete(id);
      }
      for (const id of ids) seen.add(id);
      setEnteringSourceIds(new Set(fresh));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [activeChat.id, sourceIdsKey]);

  useEffect(() => {
    if (!scrollToSourceId) return;
    const id = scrollToSourceId;
    const t = window.setTimeout(() => {
      const root = sourcesScrollRef.current;
      if (!root) return;
      let found: HTMLElement | null = null;
      for (const el of root.querySelectorAll<HTMLElement>("[data-source-id]")) {
        if (el.getAttribute("data-source-id") === id) {
          found = el;
          break;
        }
      }
      if (!found) return;
      found.scrollIntoView({ block: "nearest", behavior: "smooth" });
      setScrollToSourceId(null);
    }, 0);
    return () => window.clearTimeout(t);
  }, [scrollToSourceId, sourceIdsKey, contextOpen]);

  const attachedName = scopeLabel(folders, {
    kind: "folders",
    folderIds: selectedIds,
  });
  const sourcesLabel = activeChat.focusedBundleId
    ? "1 source"
    : relatedTotal > 0
      ? `${relatedTotal} source${relatedTotal === 1 ? "" : "s"}`
      : "0 sources";

  function addFolderToScope(folderId: string) {
    const id = resolveFolderInPreferredTree(folders, roots, folderId);
    if (selectedIds.includes(id)) return;
    // From Bundles / Web Search both accumulate folders (Web Search also scopes the chat folder).
    const descendants = collectDescendantFolderIds(folders, id);
    const pruned = selectedIds.filter((x) => {
      if (descendants.has(x) && x !== id) return false;
      const otherDesc = collectDescendantFolderIds(folders, x);
      if (otherDesc.has(id)) return false;
      return true;
    });
    patchChat({ scope: { kind: "folders", folderIds: [...pruned, id] } });
  }

  /** Delete one Bundle from this chat’s Sources folder (not the whole folder). */
  function confirmDeleteSource() {
    const entry = pendingDeleteSource;
    setPendingDeleteSource(null);
    if (!entry) return;
    if (!onLibraryChange) {
      onToast?.("Cannot delete sources in this workspace");
      return;
    }
    const id = entry.id;
    onLibraryChange((prev) => prev.filter((e) => e.id !== id));
    libraryRef.current = libraryRef.current.filter((e) => e.id !== id);
    if (previewBundleId === id || previewPending?.url && urlKeyOf(previewPending.url) === urlKeyOf(entry.pageUrl || "")) {
      closePreview();
    }
    patchChat((chat) => ({
      focusedBundleId: chat.focusedBundleId === id ? null : chat.focusedBundleId,
      messages: stripSourceFromResearchMessages(chat.messages || [], id),
    }));
    onToast?.(`Deleted “${entry.title || "source"}”`);
  }

  function openCitationPreview(c: ResearchChatCitation) {
    const id = (c.bundleId || "").trim();
    if (!id) return;
    const found = library.find((e) => e.id === id);
    if (!found) {
      onToast?.("That citation’s Bundle is not in the library");
      return;
    }
    if (activeChat.focusedBundleId && activeChat.focusedBundleId !== id) {
      patchChat({ focusedBundleId: null });
    }
    setContextOpen(false);
    setPreviewPct(50);
    setPreviewBundleId(id);
    setPreviewPending(null);
    setPreviewCitation(c);
    setRevealToken((n) => n + 1);
  }

  function openSourcePreview(
    entry: DocsAiLibraryEntry,
    opts?: { keepFocus?: boolean },
  ) {
    if (
      !opts?.keepFocus &&
      activeChat.focusedBundleId &&
      activeChat.focusedBundleId !== entry.id
    ) {
      patchChat({ focusedBundleId: null });
    }
    setPreviewBundleId(entry.id);
    setPreviewPending(null);
    setPreviewCitation(null);
    setRevealToken((n) => n + 1);
    setContextOpen(false);
  }

  function urlKeyOf(url: string): string {
    return (url || "").trim().toLowerCase().replace(/\/$/, "");
  }

  function pendingLibraryEntry(p: {
    title: string;
    url: string;
    kind?: string;
    candidateId: string;
    error?: string;
  }): DocsAiLibraryEntry {
    const pdf = p.kind === "pdf" || looksLikePdfUrl(p.url);
    const id = `pending:${p.candidateId}`;
    return {
      id,
      title: p.title || "Source",
      pageUrl: p.url,
      createdAt: "1970-01-01T00:00:00.000Z",
      bundle: {
        id,
        sourceId: id,
        title: p.title || "Source",
        pageUrl: p.url,
        blocks: [],
        status: p.error ? "error" : "pending",
        error: p.error,
      },
      mediaKind: pdf ? "pdf" : "webpage",
    };
  }

  function openPendingPreview(card: ResearchCandidate) {
    setPreviewCitation(null);
    setPreviewPending({
      title: card.title || "Source",
      url: card.url,
      kind: card.kind,
      candidateId: card.id,
    });
    setPreviewBundleId(card.bundleId || null);
    setRevealToken((n) => n + 1);
    setContextOpen(false);
    setPreviewPct(50);
  }

  function closePreview() {
    setPreviewBundleId(null);
    setPreviewPending(null);
    setPreviewCitation(null);
  }

  function markCardsBusy(ids: string[], kind: CardBusyKind | null) {
    setCardBusy((prev) => {
      const next = { ...prev };
      for (const id of ids) {
        if (!kind) delete next[id];
        else next[id] = kind;
      }
      cardBusyRef.current = next;
      return next;
    });
  }

  function markDeckPicked(messageId: string, pickedIds: string[]) {
    patchChat((c) => ({
      messages: (c.messages || []).map((m) => {
        if (m.id !== messageId || !m.deck) return m;
        return {
          ...m,
          deck: {
            ...m.deck,
            committedIds: [
              ...new Set([...(m.deck.committedIds || []), ...pickedIds]),
            ],
          },
        };
      }),
    }));
  }

  function unmarkDeckPicked(messageId: string, pickedIds: string[]) {
    const drop = new Set(pickedIds);
    patchChat((c) => ({
      messages: (c.messages || []).map((m) => {
        if (m.id !== messageId || !m.deck) return m;
        return {
          ...m,
          deck: {
            ...m.deck,
            committedIds: (m.deck.committedIds || []).filter((id) => !drop.has(id)),
          },
        };
      }),
    }));
  }

  function dismissCandidate(messageId: string, card: ResearchCandidate) {
    if (previewPending?.candidateId === card.id) closePreview();
    if (card.bundleId && previewBundleId === card.bundleId) closePreview();
    patchChat((c) => ({
      messages: (c.messages || []).map((m) => {
        if (m.id !== messageId || !m.deck) return m;
        const candidates = m.deck.candidates.filter((x) => x.id !== card.id);
        return {
          ...m,
          deck: {
            ...m.deck,
            candidates,
            committedIds: (m.deck.committedIds || []).filter(
              (id) => id !== card.id,
            ),
          },
        };
      }),
    }));
  }

  function deleteSelectedCards(messageId: string, ids: string[]) {
    const drop = new Set(ids.filter(Boolean));
    if (!drop.size) return;
    const chat = getActiveResearchChat(session);
    const msg = (chat.messages || []).find((m) => m.id === messageId);
    const cards = (msg?.deck?.candidates || []).filter((c) => drop.has(c.id));
    const bundleIds = cards
      .map((c) => c.bundleId)
      .filter((id): id is string => Boolean(id));
    if (previewPending && drop.has(previewPending.candidateId)) closePreview();
    if (previewBundleId && bundleIds.includes(previewBundleId)) closePreview();
    if (bundleIds.length && onLibraryChange) {
      const gone = new Set(bundleIds);
      onLibraryChange((prev) => prev.filter((e) => !gone.has(e.id)));
      libraryRef.current = libraryRef.current.filter((e) => !gone.has(e.id));
    }
    patchChat((c) => {
      let messages = (c.messages || []).map((m) => {
        if (m.id !== messageId || !m.deck) return m;
        return {
          ...m,
          deck: {
            ...m.deck,
            candidates: m.deck.candidates.filter((x) => !drop.has(x.id)),
            committedIds: (m.deck.committedIds || []).filter(
              (id) => !drop.has(id),
            ),
          },
        };
      });
      for (const bid of bundleIds) {
        messages = stripSourceFromResearchMessages(messages, bid);
      }
      return {
        focusedBundleId:
          c.focusedBundleId && bundleIds.includes(c.focusedBundleId)
            ? null
            : c.focusedBundleId,
        messages,
      };
    });
  }

  /** Use the chat's selected folder; create Untitled Folder only if none exist. */
  function ensureChatFolder(): string | null {
    const existing = activeChat.chatFolderId;
    if (existing && foldersRef.current.some((f) => f.id === existing)) {
      return existing;
    }
    if (!onFoldersChange) return null;
    const ensured = ensureUntitledLibraryFolder(foldersRef.current);
    if (ensured.folders !== foldersRef.current) {
      onFoldersChange(ensured.folders);
      foldersRef.current = ensured.folders;
    }
    if (!ensured.folderId) return null;
    patchChat({
      chatFolderId: ensured.folderId,
      scope: { kind: "folders", folderIds: [ensured.folderId] },
    });
    return ensured.folderId;
  }

  function applyResearchLabel(
    label: { title: string; keywords: string[] },
    folderId?: string | null,
  ) {
    const title = label.title.trim().slice(0, 48);
    if (!title) return;
    const keywords = (label.keywords || []).slice(0, 6);
    const previousAuto = autoTitleRef.current;
    patchChat((chat) => {
      const current = chat.title || "";
      const canRename =
        !current ||
        current === "New chat" ||
        current === "Chat" ||
        current === previousAuto;
      if (!canRename) return {};
      autoTitleRef.current = title;
      return { title };
    });
    const id = folderId || activeChat.chatFolderId;
    if (!id || !onFoldersChange) return;
    const folder = foldersRef.current.find((f) => f.id === id);
    if (!folder) return;
    const nameIsAuto =
      !folder.name ||
      folder.name === "Research sources" ||
      folder.name === previousAuto ||
      folder.name === title;
    const ours = folder.origin === "research-ai" || nameIsAuto;
    if (!ours) return;
    const next = patchLibraryFolder(foldersRef.current, id, {
      ...(nameIsAuto ? { name: title } : {}),
      keywords,
      origin: "research-ai",
    });
    onFoldersChange(next);
    foldersRef.current = next;
  }

  function appendLibraryEntries(
    fresh: DocsAiLibraryEntry[],
    folderId: string,
  ): DocsAiLibraryEntry[] {
    if (!fresh.length || !onLibraryChange) return [];
    const prev = libraryRef.current;
    const ids = new Set(prev.map((e) => e.id));
    const urls = new Set(
      prev
        .filter((e) => e.folderId === folderId)
        .map((e) => (e.pageUrl || "").trim().toLowerCase())
        .filter(Boolean),
    );
    const toAdd = fresh.filter((e) => {
      if (ids.has(e.id)) return false;
      const key = (e.pageUrl || "").trim().toLowerCase();
      if (key && urls.has(key)) return false;
      if (key) urls.add(key);
      return true;
    });
    if (!toAdd.length) return [];
    const next = [...prev, ...toAdd];
    onLibraryChange(next);
    libraryRef.current = next;
    return toAdd;
  }

  function applyWebPhase(phase: ResearchWebCollectPhase, detail?: string) {
    if (phase === "planning") {
      setStatusLabel(detail || "Figuring out what to search…");
    } else if (phase === "searching") {
      setStatusLabel(detail || "Searching the web for credible sources…");
    } else if (phase === "traversing") {
      setStatusLabel(detail || "Traversing pages for PDFs & docs…");
    } else if (phase === "bundling") {
      setStatusLabel(detail || "Bundling selected pages into Sources…");
    } else if (phase === "answering") {
      setStatusLabel(detail || "Summarizing selected sources…");
    } else if (phase === "merging" || phase === "ready") {
      setStatusLabel(detail || "Sources ready…");
    } else if (phase === "error") {
      setStatusLabel(detail || "Web Search failed");
    }
  }

  function toggleStarSource(entry: DocsAiLibraryEntry) {
    if (!onLibraryChange) return;
    onLibraryChange((prev) =>
      prev.map((e) =>
        e.id === entry.id ? { ...e, starred: !e.starred } : e,
      ),
    );
  }

  async function addUrlAsSource(
    rawUrl: string,
    opts?: { keepPreview?: boolean; folderId?: string | null },
  ) {
    if (!onLibraryChange || !onFoldersChange) {
      onToast?.("Cannot add sources in this workspace");
      return;
    }
    const url = rawUrl.trim();
    if (!/^https?:\/\//i.test(url)) {
      onToast?.("Need a full http(s) link");
      return;
    }
    const keepPreview = Boolean(opts?.keepPreview);
    const key = url.toLowerCase().replace(/\/$/, "");
    const destId =
      opts?.folderId || sourceDestFolderId || ensureChatFolder();
    if (!destId) {
      onToast?.("Could not create a Sources folder");
      return;
    }
    const inDest = libraryRef.current.find((e) => {
      const u = (e.pageUrl || e.bundle?.pageUrl || "")
        .toLowerCase()
        .replace(/\/$/, "");
      return u === key && e.folderId === destId;
    });
    if (inDest) {
      if (destId === activeChat.chatFolderId) {
        addFolderToScope(destId);
        setContextOpen(true);
        setScrollToSourceId(inDest.id);
      }
      if (!keepPreview) {
        openSourcePreview(inDest);
        patchChat({ focusedBundleId: inDest.id });
      }
      onToast?.(
        `“${inDest.title || "Source"}” is already in that folder`,
      );
      return;
    }
    const copies = libraryRef.current.filter((e) => {
      const u = (e.pageUrl || e.bundle?.pageUrl || "")
        .toLowerCase()
        .replace(/\/$/, "");
      return u === key && Boolean(e.bundle) && e.bundle?.status !== "error";
    });
    const elsewhere =
      copies.find((e) => e.bundle?.status === "ready") || copies[0];
    if (elsewhere) {
      const copy = cloneLibraryEntryToFolder(elsewhere, destId);
      onLibraryChange((prev) => {
        if (prev.some((e) => e.id === copy.id)) return prev;
        return [...prev, copy];
      });
      libraryRef.current = [
        ...libraryRef.current.filter((e) => e.id !== copy.id),
        copy,
      ];
      if (destId === activeChat.chatFolderId) {
        addFolderToScope(destId);
        setContextOpen(true);
        setScrollToSourceId(copy.id);
      }
      if (!keepPreview) {
        openSourcePreview(copy);
        patchChat({ focusedBundleId: copy.id });
      }
      const destName =
        foldersRef.current.find((f) => f.id === destId)?.name || "folder";
      onToast?.(`Added “${copy.title || "Source"}” to ${destName}`);
      return;
    }
    onToast?.("Bundling link into Sources…");
    const result = await researchBundleUrl({
      url,
      folderId: destId,
      sourceDocsTabId: `research-ai:${projectId}`,
    });
    if (result.error || !result.entry) {
      onToast?.(result.error || "Could not add that link");
      return;
    }
    const entry = { ...result.entry, folderId: destId };
    onLibraryChange((prev) => {
      if (prev.some((e) => e.id === entry.id)) return prev;
      return [...prev, entry];
    });
    libraryRef.current = [
      ...libraryRef.current.filter((e) => e.id !== entry.id),
      entry,
    ];
    if (destId === activeChat.chatFolderId) {
      addFolderToScope(destId);
      setContextOpen(true);
      setScrollToSourceId(entry.id);
    }
    if (!keepPreview) {
      openSourcePreview(entry);
      patchChat({ focusedBundleId: entry.id });
    }
    const destName =
      foldersRef.current.find((f) => f.id === destId)?.name || "Sources";
    onToast?.(`Added “${entry.title || "Source"}” to ${destName}`);
  }

  function focusSource(bundleId: string) {
    const entry = libraryRef.current.find((e) => e.id === bundleId);
    if (!entry) {
      onToast?.("That source is not in this chat yet");
      return;
    }
    if (entry.folderId) addFolderToScope(entry.folderId);
    patchChat({ focusedBundleId: entry.id });
    closePreview();
  }

  const previewFromLibrary = (() => {
    if (previewBundleId) {
      const hit = findDocsAiLibraryEntry(library, previewBundleId);
      if (hit) return hit;
    }
    if (previewPending) {
      const key = urlKeyOf(previewPending.url);
      return (
        library.find((e) => {
          const u = urlKeyOf(e.pageUrl || e.bundle?.pageUrl || "");
          return Boolean(key) && u === key;
        }) || null
      );
    }
    return null;
  })();
  const previewEntry =
    previewFromLibrary ||
    (previewPending ? pendingLibraryEntry(previewPending) : null);
  const focusedEntry = activeChat.focusedBundleId
    ? library.find((e) => e.id === activeChat.focusedBundleId) || null
    : null;
  const effectiveSourceDestId =
    sourceDestFolderId || activeChat.chatFolderId || null;
  const previewPageUrl =
    previewEntry?.pageUrl || previewEntry?.bundle?.pageUrl || "";

  const clampPreviewPct = (p: number) => Math.min(70, Math.max(30, p));

  function markDeckCommitted(
    messageId: string,
    folderId: string,
    pickedIds: string[],
    entries: DocsAiLibraryEntry[],
  ) {
    const urlToBundle = new Map(
      entries.map((e) => [urlKeyOf(e.pageUrl || ""), e.id]),
    );
    patchChat((c) => ({
      chatFolderId: folderId,
      scope: { kind: "folders", folderIds: [folderId] },
      messages: (c.messages || []).map((m) => {
        if (m.id !== messageId || !m.deck) return m;
        const committedIds = [
          ...new Set([...(m.deck.committedIds || []), ...pickedIds]),
        ];
        return {
          ...m,
          deck: {
            ...m.deck,
            committedIds,
            candidates: m.deck.candidates.map((cand) => {
              const bid = urlToBundle.get(urlKeyOf(cand.url));
              return bid ? { ...cand, bundleId: cand.bundleId || bid } : cand;
            }),
          },
        };
      }),
    }));
  }

  async function bundleDeck(messageId: string, candidateIds: string[]) {
    if (!candidateIds.length) return;
    if (!onLibraryChange || !onFoldersChange) {
      onToast?.("Web Search isn't available in this workspace right now.");
      return;
    }
    const chat = getActiveResearchChat(session);
    const msg = (chat.messages || []).find((m) => m.id === messageId);
    const deck = msg?.deck;
    if (!deck) return;
    const picked = deck.candidates.filter(
      (c) =>
        candidateIds.includes(c.id) &&
        !c.bundleId &&
        cardBusyRef.current[c.id] !== "bundle",
    );
    if (!picked.length) return;
    const folderId =
      chat.chatFolderId &&
      foldersRef.current.some((f) => f.id === chat.chatFolderId)
        ? chat.chatFolderId
        : ensureChatFolder();
    if (!folderId) {
      onToast?.("Could not create a Sources folder");
      return;
    }
    const pickedIds = picked.map((p) => p.id);
    const many = pickedIds.length > 1;
    markDeckPicked(messageId, pickedIds);
    markCardsBusy(pickedIds, "bundle");
    if (many) setDeckBusy({ messageId, kind: "bundle" });
    try {
      const bundled = await researchWebBundleSelected({
        folderId,
        sourceDocsTabId: `research-ai:${projectId}`,
        sources: picked.map(candidateToDocsSource),
        onPhase: many ? applyWebPhase : undefined,
        onEntries: (fresh) => {
          appendLibraryEntries(fresh, folderId);
        },
      });
      if (bundled.error || !bundled.entries.length) {
        throw new Error(bundled.error || "Could not Bundle those pages");
      }
      markDeckCommitted(messageId, folderId, pickedIds, bundled.entries);
    } catch (err) {
      unmarkDeckPicked(messageId, pickedIds);
      const msg = friendlyAssistantError(err);
      setPreviewPending((p) =>
        p && pickedIds.includes(p.candidateId) ? { ...p, error: msg } : p,
      );
      onToast?.(msg);
    } finally {
      markCardsBusy(pickedIds, null);
      if (many) {
        setDeckBusy(null);
        setStatusLabel(undefined);
        setFacets([]);
      }
    }
  }

  function previewCandidate(card: ResearchCandidate) {
    openPendingPreview(card);
    if (card.bundleId) {
      const entry = libraryRef.current.find((e) => e.id === card.bundleId);
      if (entry) openSourcePreview(entry);
    }
  }

  function previewLink(url: string) {
    const key = urlKeyOf(url);
    const hit = libraryRef.current.find((e) => {
      const u = urlKeyOf(e.pageUrl || e.bundle?.pageUrl || "");
      return u === key;
    });
    if (hit) {
      openSourcePreview(hit);
      return;
    }
    openPendingPreview({
      id: `link:${key}`,
      url,
      title: url,
      kind: looksLikePdfUrl(url) ? "pdf" : "webpage",
    } as ResearchCandidate);
  }

  async function traverseDeck(messageId: string, card: ResearchCandidate) {
    if (cardBusyRef.current[card.id] === "traverse") return;
    const chat = getActiveResearchChat(session);
    const msg = (chat.messages || []).find((m) => m.id === messageId);
    const deck = msg?.deck;
    if (!deck) return;
    const folderId = chat.chatFolderId;
    const folderUrls = libraryRef.current
      .filter((e) => (folderId ? e.folderId === folderId : false))
      .map((e) => e.pageUrl || "")
      .filter(Boolean);
    markCardsBusy([card.id], "traverse");
    try {
      const walked = await researchWebTraverseUrl({
        seedUrl: card.url,
        intent: deck.question,
        excludeUrls: [...deck.candidates.map((c) => c.url), ...folderUrls],
      });
      const existing = new Set(deck.candidates.map((c) => urlKeyOf(c.url)));
      const fresh = docsSourcesToCandidates(walked.sources, {
        parentUrl: card.url,
        origin: "traverse",
      }).filter((c) => !existing.has(urlKeyOf(c.url)));
      if (!fresh.length) {
        const note =
          walked.error ||
          (card.kind === "pdf" || walked.seedKind === "pdf"
            ? "No hyperlinks in this PDF"
            : "No links on this page");
        patchChat((c) => ({
          messages: (c.messages || []).map((m) => {
            if (m.id !== messageId || !m.deck) return m;
            return {
              ...m,
              deck: {
                ...m.deck,
                candidates: m.deck.candidates.map((cand) =>
                  cand.id === card.id ? { ...cand, traverseNote: note } : cand,
                ),
              },
            };
          }),
        }));
        if (walked.emptyReason === "fetch-failed") onToast?.(note);
        return;
      }
      patchChat((c) => ({
        messages: (c.messages || []).map((m) => {
          if (m.id !== messageId || !m.deck) return m;
          return {
            ...m,
            deck: {
              ...m.deck,
              candidates: insertCandidatesAfterParent(
                m.deck.candidates.map((cand) =>
                  cand.id === card.id
                    ? { ...cand, traverseNote: undefined }
                    : cand,
                ),
                card.url,
                fresh,
              ),
            },
          };
        }),
      }));
    } catch (err) {
      onToast?.(friendlyAssistantError(err));
    } finally {
      markCardsBusy([card.id], null);
    }
  }

  async function summarizeDeck(messageId: string) {
    if (busy) return;
    const chat = getActiveResearchChat(session);
    const msg = (chat.messages || []).find((m) => m.id === messageId);
    const deck = msg?.deck;
    if (!deck) return;
    const committed = deck.candidates.filter((c) => c.bundleId);
    const entries = committed
      .map((c) => libraryRef.current.find((e) => e.id === c.bundleId))
      .filter((e): e is DocsAiLibraryEntry => Boolean(e));
    if (!entries.length) {
      onToast?.("Add pages to Sources first, then summarize");
      return;
    }
    setDeckBusy({ messageId, kind: "summarize" });
    setStatusLabel("Summarizing sources in this chat…");
    try {
      const cards = await briefStarterSources({
        projectId,
        question: deck.question,
        entries: rankDiscoveryEntries(deck.question, entries),
        limit: 8,
      });
      if (!cards.length) {
        onToast?.("Could not summarize those sources");
        return;
      }
      patchChat((c) => ({
        messages: (c.messages || []).map((m) => {
          if (m.id !== messageId) return m;
          return {
            ...m,
            packs: [{ query: deck.question, sources: cards }],
          };
        }),
      }));
    } catch (err) {
      onToast?.(friendlyAssistantError(err));
    } finally {
      setDeckBusy(null);
      setStatusLabel(undefined);
    }
  }

  async function findMoreDeck(messageId: string) {
    if (busy) return;
    const chat = getActiveResearchChat(session);
    const msg = (chat.messages || []).find((m) => m.id === messageId);
    const deck = msg?.deck;
    if (!deck) return;
    const folderId = chat.chatFolderId;
    const folderUrls = libraryRef.current
      .filter((e) => (folderId ? e.folderId === folderId : false))
      .map((e) => e.pageUrl || "")
      .filter(Boolean);
    const excludeUrls = [
      ...deck.candidates.map((c) => c.url),
      ...folderUrls,
    ];
    setDeckBusy({ messageId, kind: "findMore" });
    setFacets([]);
    try {
      const discovered = await researchWebDiscover({
        question: deck.question,
        projectId,
        excludeUrls,
        cap: FIND_MORE_CAP,
        preferGov: chat.preferGov !== false,
        preferPdfs: chat.preferPdfs === true,
        effort:
          chat.researchEffort === "quick" || chat.researchEffort === "deep"
            ? chat.researchEffort
            : defaultResearchEffort,
        onFacets: setFacets,
        onPhase: applyWebPhase,
      });
      const existing = new Set(deck.candidates.map((c) => urlKeyOf(c.url)));
      const fresh = docsSourcesToCandidates(discovered.sources).filter((c) => {
        const key = urlKeyOf(c.url);
        return Boolean(key) && !existing.has(key);
      });
      if (!fresh.length) {
        onToast?.(discovered.error || "No additional pages found");
        return;
      }
      patchChat((c) => ({
        messages: (c.messages || []).map((m) => {
          if (m.id !== messageId || !m.deck) return m;
          return {
            ...m,
            deck: {
              ...m.deck,
              candidates: [...m.deck.candidates, ...fresh].slice(0, 36),
            },
          };
        }),
      }));
    } catch (err) {
      onToast?.(friendlyAssistantError(err));
    } finally {
      setDeckBusy(null);
      setStatusLabel(undefined);
      setFacets([]);
    }
  }

  async function send(fromComposer?: string) {
    const text = (fromComposer ?? draft).trim();
    if (!text || busy) return;

    const isFirstAsk = messages.filter((m) => m.role === "user").length === 0;
    const focusedId = activeChat.focusedBundleId || null;
    const userMsg: ResearchChatMessage = {
      id: newMsgId(),
      role: "user",
      content: text,
      focusedBundleId: focusedId || undefined,
      createdAt: new Date().toISOString(),
    };
    setEnterUserId(userMsg.id);
    patchChat((chat) => {
      const heuristic = researchLabelFromQuestion(text).title;
      const title =
        chat.messages.length === 0 &&
        (chat.title === "New chat" || chat.title === "Chat")
          ? heuristic
          : chat.title;
      if (isFirstAsk && title === heuristic) autoTitleRef.current = heuristic;
      return { title, messages: [...(chat.messages || []), userMsg] };
    });
    setDraft("");
    setBusy(true);
    setFacets([]);
    setStatusLabel(focusedId ? "Thinking…" : "Searching…");

    try {
      if (focusedId) {
        const entry = libraryRef.current.find((e) => e.id === focusedId);
        if (!entry) {
          throw new Error(
            "That source is no longer in this chat. Drag it into the composer again.",
          );
        }
        setStatusLabel(`Analyzing ${entry.title || "this source"}…`);
        const qa = await askFocusedSource({
          projectId,
          question: text,
          entry,
        });
        const assistant: ResearchChatMessage = {
          id: newMsgId(),
          role: "assistant",
          content:
            qa.answer.trim() ||
            "I read this source but could not find a useful passage. Try a more specific question.",
          citations: (qa.citations || []).map((c, i) => ({
            bundleId: c.bundleId || entry.id,
            n: typeof c.n === "number" ? c.n : i + 1,
            label: c.label || entry.title || "Source",
            url: c.url || entry.pageUrl || undefined,
            quote: c.quote,
            page:
              typeof c.page === "number" && c.page > 0
                ? Math.round(c.page)
                : undefined,
          })),
          createdAt: new Date().toISOString(),
        };
        patchChat((chat) => ({
          messages: [...(chat.messages || []), assistant],
        }));
        setAnimateMessageId(assistant.id);
        return;
      }

      const seedUrl = extractTraverseSeed(text);
      if (seedUrl) {
        if (!onLibraryChange || !onFoldersChange) {
          throw new Error("Web Search is not wired in this workspace");
        }
        const label = researchLabelFromQuestion(text);
        if (isFirstAsk) autoTitleRef.current = label.title;
        const folderId = ensureChatFolder();
        if (!folderId) throw new Error("Could not create chat folder");
        setStatusLabel("Traversing that page…");
        const walked = await researchWebTraverseUrl({
          seedUrl,
          intent: text,
        });
        const seedCand: ResearchCandidate = {
          id: `seed-${Math.random().toString(16).slice(2, 10)}`,
          title: seedUrl,
          url: seedUrl,
          origin: "url",
        };
        const children = docsSourcesToCandidates(walked.sources, {
          parentUrl: seedUrl,
          origin: "traverse",
        });
        const assistant: ResearchChatMessage = {
          id: newMsgId(),
          role: "assistant",
          content: children.length
            ? ""
            : walked.error || "No links on this page.",
          deck: {
            question: text,
            candidates: [
              {
                ...seedCand,
                kind: walked.seedKind === "pdf" ? "pdf" : seedCand.kind,
                traverseNote: children.length
                  ? undefined
                  : walked.error || "No links on this page",
              },
              ...children,
            ].slice(0, 36),
          },
          createdAt: new Date().toISOString(),
        };
        patchChat((chat) => ({
          chatFolderId: folderId,
          scope: { kind: "folders", folderIds: [folderId] },
          messages: [...(chat.messages || []), assistant],
        }));
        setAnimateMessageId(assistant.id);
        return;
      }

      if (looksLikeThanks(text)) {
        const assistant: ResearchChatMessage = {
          id: newMsgId(),
          role: "assistant",
          content: "Glad that helped. Ask another research question whenever you want.",
          createdAt: new Date().toISOString(),
        };
        patchChat((chat) => ({
          messages: [...(chat.messages || []), assistant],
        }));
        setAnimateMessageId(assistant.id);
        return;
      }

      // Extra questions in a chat are fresh Discovers — no thread memory.
      // Only identity / purpose still hits /turn; a failed /turn still searches.
      if (looksLikeIdentityChat(text)) {
        const turnRes = await fetch(
          `/api/projects/${projectId}/research-ai/turn`,
          {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ question: text }),
          },
        );
        const turn = (await turnRes.json().catch(() => ({}))) as {
          intent?: string;
          action?: string;
          answer?: string;
          detail?: string;
        };
        if (turnRes.ok) {
          const intent = String(turn.intent || "").toLowerCase();
          const action = String(turn.action || "").toLowerCase();
          const answerText =
            typeof turn.answer === "string" ? turn.answer.trim() : "";
          const promisedSearch =
            /\b(now i(?:'ll| will) search|i will search|let me (?:go )?search|i(?:'ll| will) look (?:that|it|them) up)\b/i.test(
              answerText,
            );
          const isSearch =
            action === "search" || intent === "research" || promisedSearch;
          if (!isSearch) {
            const answer =
              answerText ||
              (intent === "refuse" || action === "refuse"
                ? "I can't help with that."
                : IDENTITY_FALLBACK);
            const assistant: ResearchChatMessage = {
              id: newMsgId(),
              role: "assistant",
              content: answer,
              createdAt: new Date().toISOString(),
            };
            patchChat((chat) => ({
              messages: [...(chat.messages || []), assistant],
            }));
            setAnimateMessageId(assistant.id);
            return;
          }
        }
      }

      setStatusLabel("Searching…");

      if (!onLibraryChange || !onFoldersChange) {
        throw new Error("Web Search is not wired in this workspace");
      }
      const label = researchLabelFromQuestion(text);
      if (isFirstAsk) autoTitleRef.current = label.title;
      const folderId = ensureChatFolder();
      if (!folderId) throw new Error("Could not create chat folder");
      patchChat({
        chatFolderId: folderId,
        scope: { kind: "folders", folderIds: [folderId] },
      });

      setStatusLabel("Searching the web for credible sources…");
      const discovered = await researchWebDiscover({
        question: text,
        projectId,
        preferGov: activeChat.preferGov !== false,
        preferPdfs: activeChat.preferPdfs === true,
        effort:
          activeChat.researchEffort === "quick" ||
          activeChat.researchEffort === "deep"
            ? activeChat.researchEffort
            : defaultResearchEffort,
        onFacets: setFacets,
        onLabel: isFirstAsk
          ? (next) => applyResearchLabel(next, folderId)
          : undefined,
        onPhase: applyWebPhase,
      });
      if (discovered.error || !discovered.sources.length) {
        throw new Error(discovered.error || "No sources found");
      }
      const candidates = docsSourcesToCandidates(discovered.sources);
      if (!candidates.length) {
        throw new Error("No sources found");
      }
      const assistant: ResearchChatMessage = {
        id: newMsgId(),
        role: "assistant",
        content: "",
        deck: { question: text, candidates },
        createdAt: new Date().toISOString(),
      };
      patchChat((chat) => ({
        messages: [...(chat.messages || []), assistant],
      }));
      setAnimateMessageId(assistant.id);
    } catch (err) {
      const assistant: ResearchChatMessage = {
        id: newMsgId(),
        role: "assistant",
        content: friendlyAssistantError(err),
        notFoundInScope: true,
        createdAt: new Date().toISOString(),
      };
      patchChat((chat) => ({
        messages: [...(chat.messages || []), assistant],
      }));
      setAnimateMessageId(assistant.id);
      onToast?.(assistant.content);
    } finally {
      setBusy(false);
      setStatusLabel(undefined);
    }
  }

  function entryMediaKind(e: DocsAiLibraryEntry) {
    return inferBundleMediaKind({
      pageUrl: e.pageUrl || e.bundle?.pageUrl,
      title: e.title,
      mediaKind: e.mediaKind,
      hasFigures: bundleHasFigures(e.bundle),
    });
  }

  const chatCount = session.chats?.length || 0;
  const canNewChat = chatCount < RESEARCH_AI_MAX_CHATS;
  const parentRootId = activeChat.chatFolderId
    ? libraryFolderRootId(folders, activeChat.chatFolderId)
    : null;
  const parentRoot = parentRootId
    ? folders.find((f) => f.id === parentRootId) || null
    : null;
  const addFolderId = effectiveSourceDestId;

  function bindParentFolder(rootId: string) {
    if (!rootId) return;
    patchChat({
      chatFolderId: rootId,
      scope: { kind: "folders", folderIds: [rootId] },
    });
    setSourceDestFolderId(null);
  }

  function bindAddFolder(folderId: string) {
    const root = libraryFolderRootId(folders, folderId);
    patchChat({
      chatFolderId: folderId,
      scope: { kind: "folders", folderIds: [root] },
    });
    setSourceDestFolderId(null);
  }

  function renderSourceRow(e: DocsAiLibraryEntry, i: number, depth: number) {
    const selected = previewBundleId === e.id;
    const entering = enteringSourceIds.has(e.id);
    return (
      <li
        key={e.id}
        data-source-id={e.id}
        draggable
        onDragStart={(ev) => {
          startResearchSourceDrag(ev, {
            bundleId: e.id,
            title: e.title || "Source",
            url: e.pageUrl || e.bundle?.pageUrl || undefined,
            mediaKind: entryMediaKind(e),
          });
        }}
        className={entering ? "research-ai-source-enter" : undefined}
        style={{
          paddingLeft: 8 + depth * 12,
          ...(entering
            ? { animationDelay: `${Math.min(i, 14) * 55}ms` }
            : {}),
        }}
      >
        <div
          className={`group flex w-full items-center gap-0.5 rounded-md px-1.5 py-1 hover:bg-zinc-50 ${
            selected ? "bg-[var(--accent-soft)]" : ""
          }`}
        >
          <button
            type="button"
            onClick={() => openSourcePreview(e)}
            className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
          >
            <MediaIcon
              kind={entryMediaKind(e)}
              className="size-3 shrink-0 text-[var(--accent)]"
            />
            <span className="min-w-0 flex-1 truncate text-[11px] font-medium text-zinc-800">
              {e.title || "Bundle"}
            </span>
          </button>
          {e.pageUrl || e.bundle?.pageUrl ? (
            <a
              href={e.pageUrl || e.bundle?.pageUrl || "#"}
              target="_blank"
              rel="noreferrer"
              title="Open in new tab"
              onClick={(ev) => ev.stopPropagation()}
              className="inline-flex size-5 shrink-0 items-center justify-center rounded text-zinc-400 hover:bg-zinc-200 hover:text-zinc-700"
            >
              <ExternalLink className="size-3" strokeWidth={2} />
            </a>
          ) : null}
          <button
            type="button"
            title={e.starred ? "Unstar" : "Star"}
            onClick={(ev) => {
              ev.stopPropagation();
              toggleStarSource(e);
            }}
            className={`inline-flex size-5 shrink-0 items-center justify-center rounded ${
              e.starred
                ? "text-amber-500 hover:bg-amber-50"
                : "text-zinc-400 hover:bg-zinc-200 hover:text-amber-500"
            }`}
          >
            <Star
              className="size-3"
              strokeWidth={e.starred ? 0 : 2}
              fill={e.starred ? "currentColor" : "none"}
            />
          </button>
          <button
            type="button"
            title="Delete source"
            onClick={(ev) => {
              ev.stopPropagation();
              setPendingDeleteSource(e);
            }}
            className="inline-flex size-5 shrink-0 items-center justify-center rounded text-zinc-400 hover:bg-zinc-200 hover:text-zinc-700"
          >
            <Trash2 className="size-3" strokeWidth={2} />
          </button>
        </div>
      </li>
    );
  }

  function renderFolderNode(folder: LibraryFolder, depth: number): ReactNode {
    const selected = addFolderId === folder.id;
    const kids =
      depth < LIBRARY_MAX_CHILD_DEPTH
        ? libraryFolderChildren(folders, folder.id)
        : [];
    const files = visibleSources.filter((e) => e.folderId === folder.id);
    return (
      <li key={folder.id} className="min-w-0">
        <button
          type="button"
          title={
            selected
              ? `Adding into ${folder.name}`
              : `Select ${folder.name} — Add files here`
          }
          onClick={() => bindAddFolder(folder.id)}
          className={`flex w-full items-center gap-1.5 rounded-md px-1.5 py-1 text-left ${
            selected
              ? "ring-1 ring-inset ring-zinc-800"
              : "text-zinc-800 hover:bg-zinc-50"
          }`}
          style={{ paddingLeft: 8 + depth * 12 }}
        >
          <Folder
            className="size-3.5 shrink-0 text-zinc-600"
            fill="currentColor"
            strokeWidth={0}
          />
          <span className="min-w-0 flex-1 truncate text-[11px] font-semibold">
            {folder.name}
          </span>
        </button>
        {kids.length ? (
          <ul className="space-y-px">
            {kids.map((child) => renderFolderNode(child, depth + 1))}
          </ul>
        ) : null}
        {files.length ? (
          <ul className="space-y-px">
            {files.map((e, i) => renderSourceRow(e, i, depth + 1))}
          </ul>
        ) : null}
      </li>
    );
  }

  const sourcesPanel = contextOpen ? (
    <aside className="flex h-full w-[280px] shrink-0 flex-col overflow-hidden border-r border-zinc-200 bg-white">
      <div className="shrink-0 border-b-2 border-zinc-300 bg-zinc-100">
        <div className="flex h-9 items-center gap-0.5 px-1.5">
          <button
            type="button"
            title="Manage chats"
            aria-pressed={chatsOpen}
            onClick={() => setChatsOpen((v) => !v)}
            className={`inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap rounded-md px-1.5 py-1 text-[11px] font-semibold hover:bg-zinc-200/80 ${
              chatsOpen ? "bg-zinc-200 text-zinc-900" : "text-zinc-700"
            }`}
          >
            Manage Chats
            <ChevronDown
              className={`size-3 text-zinc-500 transition-transform ${
                chatsOpen ? "rotate-180" : ""
              }`}
              strokeWidth={2.25}
            />
          </button>
          <span className="min-w-0 flex-1" />
          <button
            type="button"
            disabled={!canNewChat}
            title={
              canNewChat
                ? "New chat"
                : `Max ${RESEARCH_AI_MAX_CHATS} chats`
            }
            onClick={() => {
              const folderId = activeChat.chatFolderId;
              onChange((prev) => {
                const base = prev || emptyResearchAiSession();
                return canNewChat
                  ? addResearchAiChat(base, undefined, folderId)
                  : base;
              });
              setChatsOpen(true);
            }}
            className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-zinc-500 hover:bg-zinc-200/80 hover:text-zinc-800 disabled:opacity-40"
          >
            <MessageSquarePlus className="size-3.5" strokeWidth={2} />
          </button>
          <button
            type="button"
            title="Collapse"
            onClick={() => setContextOpen(false)}
            className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-zinc-500 hover:bg-zinc-200/80 hover:text-zinc-800"
          >
            <PanelLeftClose className="size-3.5" strokeWidth={2} />
          </button>
        </div>
        <ResearchAiChatPicker
          chats={session.chats || []}
          activeChatId={session.activeChatId}
          open={chatsOpen}
          onSelect={(id) =>
            onChange((prev) => ({
              ...(prev || emptyResearchAiSession()),
              activeChatId: id,
            }))
          }
          onDeleteChat={(id) => setPendingDeleteChatId(id)}
        />
      </div>

      <div className="shrink-0 border-b border-zinc-200 px-1.5 py-1.5">
        <CitationFolderPicker
          mode="dest"
          folders={folders}
          value={parentRootId}
          onChange={(id) => {
            if (!id) return;
            bindParentFolder(id);
          }}
          allowUnfiled={false}
          icon="folder"
          buttonLabel="Folder"
          destHeader="Parent folder"
          fullWidth
          menuSide="down"
          rootFoldersOnly
        />
      </div>

      <div
        ref={sourcesScrollRef}
        className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-1 pb-2"
      >
        {parentRoot ? (
          <ul className="space-y-px pt-1">
            {renderFolderNode(parentRoot, 0)}
          </ul>
        ) : (
          <div className="px-2 py-3 text-[11px] text-zinc-500">
            Choose a folder above
          </div>
        )}
      </div>
    </aside>
  ) : (
    <div className="flex w-8 shrink-0 flex-col items-center border-r border-zinc-200 bg-white py-2">
      <button
        type="button"
        title="Show sources"
        onClick={() => setContextOpen(true)}
        className="inline-flex size-6 items-center justify-center rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800"
      >
        <PanelLeft className="size-3.5" strokeWidth={2} />
      </button>
    </div>
  );

  return (
    <div className="flex h-full min-h-0 bg-white">
      {sourcesPanel}
      <div ref={stageRef} className="flex min-h-0 min-w-0 flex-1">
        <div
          className="flex min-h-0 min-w-0 flex-col overflow-hidden"
          style={
            previewEntry
              ? { flex: `1 1 ${100 - previewPct}%`, width: 0 }
              : { flex: "1 1 auto" }
          }
        >
          <ResearchAiChatColumn
            messages={messages}
            busy={busy}
            statusLabel={statusLabel}
            draft={draft}
            onDraftChange={setDraft}
            onSend={(text) => void send(text)}
            preferGov={activeChat.preferGov !== false}
            preferPdfs={activeChat.preferPdfs === true}
            researchEffort={
              activeChat.researchEffort === "quick" ||
              activeChat.researchEffort === "deep"
                ? activeChat.researchEffort
                : defaultResearchEffort
            }
            onFiltersChange={(next) =>
              patchChat({
                ...(typeof next.preferGov === "boolean"
                  ? { preferGov: next.preferGov }
                  : {}),
                ...(typeof next.preferPdfs === "boolean"
                  ? { preferPdfs: next.preferPdfs }
                  : {}),
                ...(next.researchEffort
                  ? { researchEffort: next.researchEffort }
                  : {}),
              })
            }
            sourcesLabel={sourcesLabel}
            onCiteClick={openCitationPreview}
            empty={messages.length === 0}
            onAddUrlAsSource={(url) => void addUrlAsSource(url)}
            animateMessageId={animateMessageId}
            enterUserId={enterUserId}
            scrollKey={`${viewKey}:${activeChat.id}`}
            facets={facets}
            onOpenSource={(id) => {
              const e = libraryRef.current.find((x) => x.id === id);
              if (e) openSourcePreview(e);
            }}
            onDropBundle={focusSource}
            sourceTitle={(id) =>
              library.find((e) => e.id === id)?.title || "this source"
            }
            focusedSource={
              focusedEntry
                ? {
                    id: focusedEntry.id,
                    title: focusedEntry.title || "Source",
                    url:
                      focusedEntry.pageUrl ||
                      focusedEntry.bundle?.pageUrl ||
                      undefined,
                    mediaKind: entryMediaKind(focusedEntry),
                  }
                : null
            }
            onClearFocus={() => patchChat({ focusedBundleId: null })}
            onBundleDeck={(id, ids) => void bundleDeck(id, ids)}
            onPreviewCandidate={(card) => previewCandidate(card)}
            onTraverseCandidate={(id, card) => void traverseDeck(id, card)}
            onDismissCandidate={(id, card) => dismissCandidate(id, card)}
            onDeleteSelected={(id, ids) => deleteSelectedCards(id, ids)}
            cardBusy={cardBusy}
            previewing={
              previewEntry
                ? {
                    bundleId: previewFromLibrary?.id || null,
                    candidateId: previewPending?.candidateId || null,
                    url:
                      previewPageUrl || previewPending?.url || null,
                  }
                : null
            }
          />
        </div>
        {previewEntry ? (
          <>
            <ResizeHandle
              onDrag={(dx) => {
                const w = stageRef.current?.clientWidth || 1;
                setPreviewPct((p) =>
                  clampPreviewPct(p - (dx / w) * 100),
                );
              }}
            />
            <div
              style={{ flex: `1 1 ${previewPct}%`, width: 0 }}
              className="flex h-full min-w-0 flex-col overflow-hidden"
            >
              <ResearchAiBundlePreview
                key={previewEntry.id}
                entry={previewEntry}
                citation={previewCitation}
                revealToken={revealToken}
                onClose={closePreview}
                onAddLinkAsSource={(url) =>
                  void addUrlAsSource(url, {
                    keepPreview: true,
                    folderId: effectiveSourceDestId,
                  })
                }
                onOpenLinkPreview={previewLink}
                onCite={
                  onCite
                    ? (payload) => {
                        onCite({
                          ...payload,
                          folderId:
                            previewEntry.folderId ??
                            citationDestFolderId ??
                            null,
                        });
                      }
                    : undefined
                }
              />
            </div>
          </>
        ) : null}
      </div>
      <DesignConfirmDialog
        open={Boolean(pendingDeleteSource)}
        title={`Delete “${pendingDeleteSource?.title || "this source"}”?`}
        message="This removes it from this chat’s Sources folder. Other sources stay. This cannot be undone."
        confirmLabel="Delete"
        danger
        onCancel={() => setPendingDeleteSource(null)}
        onConfirm={confirmDeleteSource}
      />
      <DesignConfirmDialog
        open={Boolean(pendingDeleteChatId)}
        title="Delete This Chat?"
        message="This also removes the Sources folder, its sources, and citations filed there. This cannot be undone."
        confirmLabel="Delete"
        cancelLabel="Cancel"
        danger
        onCancel={() => setPendingDeleteChatId(null)}
        onConfirm={() => {
          const id = pendingDeleteChatId;
          setPendingDeleteChatId(null);
          if (!id) return;
          if (onDeleteChatAndFolder) {
            onDeleteChatAndFolder(id);
            return;
          }
          onChange((prev) =>
            deleteResearchAiChat(prev || emptyResearchAiSession(), id),
          );
        }}
      />
    </div>
  );
}
