/**
 * Research AI — Ask (RAG) over Bundles + Web Search collect.
 *
 * One Research AI tab per project; up to RESEARCH_AI_MAX_CHATS chats,
 * each with its own messages, mode, scope, and chatFolderId (Sources).
 */

/**
 * Bundles Collect actions (not mutually exclusive modes).
 */
export type ResearchCollectMode = "manual" | "ai_recommend" | "ai_all";

/** Cost / depth gates for Collect jobs and ask runs. */
export type ResearchEffort = "quick" | "standard" | "deep";

export const BUNDLES_AI_STANDARD_SOURCES_MIN = 5;
export const BUNDLES_AI_STANDARD_SOURCES_MAX = 7;
export const BUNDLES_AI_STANDARD_SOURCES_PER_FOLDER = 6;

/** Max Research AI chats per project (dropdown). */
export const RESEARCH_AI_MAX_CHATS = 10;

/** Workspace strip title — one Research tab per project (not Untitled). */
export const RESEARCH_AI_TAB_TITLE = "Research";

/**
 * Research AI ask mode (legacy snapshot field).
 * Discover is always on; focused source chip still means Ask-about-this-Bundle.
 */
export type ResearchAskMode = "bundles" | "web";

export type ResearchAskScope =
  | { kind: "folders"; folderIds: string[] }
  | { kind: "entries"; corpusId: string; entryIds: string[] }
  | { kind: "bundles"; bundleIds: string[] };

export type ResearchEntry = {
  id: string;
  label: string;
  folderId: string | null;
  fields?: Record<string, string>;
};

export type ResearchCorpus = {
  id: string;
  title: string;
  parentFolderId: string | null;
  entries: ResearchEntry[];
  defaultCollectMode: ResearchCollectMode;
  defaultEffort: ResearchEffort;
};

export type ResearchChatRole = "user" | "assistant" | "system";

export const RESEARCH_BUNDLE_DRAG = "application/x-spatial-research-bundle";

export type ResearchChatCitation = {
  bundleId: string;
  n?: number;
  fragmentId?: string;
  label: string;
  url?: string;
  quote?: string;
  /** 1-based PDF page the quote was extracted from. */
  page?: number;
};

/** One starter source under a question pack (no inline [[n]] cites). */
export type ResearchSourceCard = {
  bundleId: string;
  title: string;
  url?: string;
  mediaKind?: string;
  summary: string;
};

/** ~6 strongest sources that help with one asked question. */
export type ResearchQuestionPack = {
  query: string;
  sources: ResearchSourceCard[];
};

/** The Bundle / page currently open in the Research AI preview. */
export type ResearchPreviewing = {
  bundleId?: string | null;
  candidateId?: string | null;
  url?: string | null;
};

function researchUrlKey(url?: string | null): string {
  return (url || "").trim().toLowerCase().replace(/\/$/, "");
}

/** True when this pick-deck or source card is the open preview. */
export function isResearchCardPreviewing(
  card: { id?: string; bundleId?: string; url?: string },
  previewing?: ResearchPreviewing | null,
): boolean {
  if (!previewing) return false;
  if (
    previewing.bundleId &&
    (card.bundleId === previewing.bundleId || card.id === previewing.bundleId)
  ) {
    return true;
  }
  if (previewing.candidateId && card.id === previewing.candidateId) return true;
  const key = researchUrlKey(previewing.url);
  return Boolean(key && researchUrlKey(card.url) === key);
}

/** A discovered URL waiting for the user to admit it into Sources. */
export type ResearchCandidate = {
  id: string;
  title: string;
  url: string;
  kind?: string;
  origin?: string;
  snippet?: string;
  published?: string;
  score?: number;
  /** Seed URL this lead was Traversed from. */
  parentUrl?: string;
  /** Set after this URL is Bundled into the chat folder. */
  bundleId?: string;
  /** Shown on the card after Traverse finds nothing to follow. */
  traverseNote?: string;
};

/** Filters for Discover ranking (composer chips). */
export type ResearchDiscoverFilters = {
  preferGov: boolean;
  preferPdfs: boolean;
};

export const DEFAULT_DISCOVER_FILTERS: ResearchDiscoverFilters = {
  preferGov: true,
  preferPdfs: false,
};

/** Interactive discover deck in chat (pick-first Web Search). */
export type ResearchCandidateDeck = {
  question: string;
  candidates: ResearchCandidate[];
  committedIds?: string[];
};

export type ResearchChatMessage = {
  id: string;
  role: ResearchChatRole;
  content: string;
  citations?: ResearchChatCitation[];
  /** First-pass starter packs (per-source summaries of committed Bundles). */
  packs?: ResearchQuestionPack[];
  /** Discover hits the user has not necessarily Bundled yet. */
  deck?: ResearchCandidateDeck;
  /** User asked while this Bundle was focused. */
  focusedBundleId?: string;
  notFoundInScope?: boolean;
  createdAt: string;
};

export type ResearchExtensiveRow = {
  entryId: string;
  folderId: string;
  label: string;
  answer: string | null;
  citations: ResearchChatCitation[];
  notFoundInScope: boolean;
};

/** One chat thread inside the single Research AI tab. */
export type ResearchAiChat = {
  id: string;
  title: string;
  updatedAt: string;
  mode: ResearchAskMode;
  scope: ResearchAskScope | null;
  messages: ResearchChatMessage[];
  /** Folder that holds this chat’s Sources (Bundles + PDFs). */
  chatFolderId: string | null;
  /** Composer is scoped to this Bundle until cleared. */
  focusedBundleId: string | null;
  /** Discover ranking: Prefer .gov (default on) and Prefer PDFs. */
  preferGov: boolean;
  preferPdfs: boolean;
  /** Composer override; fall back to Project Settings researchEffort. */
  researchEffort?: "quick" | "standard" | "deep";
};

/** Tab session: list of chats + which one is active. */
export type ResearchAiSession = {
  activeChatId: string | null;
  chats: ResearchAiChat[];
};

function newChatId(): string {
  return `rc-${Math.random().toString(16).slice(2, 10)}`;
}

export function emptyResearchAiChat(
  opts?: Partial<Pick<ResearchAiChat, "title" | "mode" | "chatFolderId">>,
): ResearchAiChat {
  const now = new Date().toISOString();
  const chatFolderId = opts?.chatFolderId || null;
  return {
    id: newChatId(),
    title: opts?.title?.trim() || "New chat",
    updatedAt: now,
    mode: opts?.mode === "bundles" ? "bundles" : "web",
    scope: chatFolderId ? { kind: "folders", folderIds: [chatFolderId] } : null,
    messages: [],
    chatFolderId,
    focusedBundleId: null,
    preferGov: true,
    preferPdfs: false,
    researchEffort: undefined,
  };
}

export function emptyResearchAiSession(): ResearchAiSession {
  const chat = emptyResearchAiChat();
  return {
    activeChatId: chat.id,
    chats: [chat],
  };
}

/** Unused starter row — hide delete when it is the only chat. */
export function isBlankResearchAiChat(c: ResearchAiChat): boolean {
  const title = (c.title || "").trim();
  const unusedTitle = !title || title === "New chat" || title === "Chat";
  return unusedTitle && !(c.messages && c.messages.length);
}

export function getActiveResearchChat(
  session: ResearchAiSession | null | undefined,
): ResearchAiChat {
  const s = session || emptyResearchAiSession();
  const chats = Array.isArray(s.chats) ? s.chats : [];
  const id = s.activeChatId;
  const found = chats.find((c) => c.id === id);
  return found || chats[0] || emptyResearchAiChat();
}

export function patchActiveResearchChat(
  session: ResearchAiSession,
  patch: Partial<ResearchAiChat> | ((c: ResearchAiChat) => ResearchAiChat),
): ResearchAiSession {
  const active = getActiveResearchChat(session);
  const nextChat =
    typeof patch === "function"
      ? patch(active)
      : {
          ...active,
          ...patch,
          updatedAt: new Date().toISOString(),
        };
  const chats = Array.isArray(session.chats) ? session.chats : [];
  const nextChats = chats.some((c) => c.id === active.id)
    ? chats.map((c) => (c.id === active.id ? nextChat : c))
    : [nextChat, ...chats];
  return { ...session, chats: nextChats, activeChatId: nextChat.id };
}

/** Add a blank chat (cap RESEARCH_AI_MAX_CHATS — drops oldest by updatedAt). */
export function addResearchAiChat(
  session: ResearchAiSession,
  title?: string,
  chatFolderId?: string | null,
): ResearchAiSession {
  const chat = emptyResearchAiChat({ title, chatFolderId: chatFolderId || null });
  let chats = [...session.chats, chat];
  if (chats.length > RESEARCH_AI_MAX_CHATS) {
    chats = [...chats]
      .sort((a, b) => a.updatedAt.localeCompare(b.updatedAt))
      .slice(chats.length - RESEARCH_AI_MAX_CHATS);
    if (!chats.some((c) => c.id === chat.id)) {
      chats = [...chats.slice(1), chat];
    }
  }
  return { activeChatId: chat.id, chats };
}

export function deleteResearchAiChat(
  session: ResearchAiSession,
  chatId: string,
): ResearchAiSession {
  const chats = session.chats.filter((c) => c.id !== chatId);
  if (!chats.length) {
    return emptyResearchAiSession();
  }
  const activeChatId =
    session.activeChatId === chatId
      ? chats[chats.length - 1]!.id
      : session.activeChatId && chats.some((c) => c.id === session.activeChatId)
        ? session.activeChatId
        : chats[0]!.id;
  return { activeChatId, chats };
}

function normalizeScope(raw: unknown): ResearchAskScope | null {
  if (!raw || typeof raw !== "object") return null;
  const s = raw as Record<string, unknown>;
  if (s.kind === "folders" && Array.isArray(s.folderIds)) {
    const folderIds = s.folderIds.map(String).filter(Boolean);
    return folderIds.length ? { kind: "folders", folderIds } : null;
  }
  if (s.kind === "bundles" && Array.isArray(s.bundleIds)) {
    const bundleIds = s.bundleIds.map(String).filter(Boolean);
    return bundleIds.length ? { kind: "bundles", bundleIds } : null;
  }
  if (
    s.kind === "entries" &&
    typeof s.corpusId === "string" &&
    Array.isArray(s.entryIds)
  ) {
    return {
      kind: "entries",
      corpusId: s.corpusId,
      entryIds: s.entryIds.map(String).filter(Boolean),
    };
  }
  return null;
}

/** Drop LLM `**bold**` markers — Research AI answers are plain prose. */
export function stripMarkdownBold(text: string): string {
  return (text || "").replace(/\*\*([^*]+)\*\*/g, "$1").replace(/\*\*/g, "");
}

/** SERP/extract blurbs for pick cards — no markdown headings. */
export function cleanCandidateSnippet(raw?: string, max = 1200): string {
  let t = stripMarkdownBold(raw || "");
  t = t.replace(/`{1,3}[^`]*`{1,3}/g, " ");
  t = t.replace(/(^|\n)\s*#{1,6}\s+/g, "$1");
  t = t.replace(/#{1,6}\s+/g, "");
  t = t.replace(/^\s*[-*•]\s+/gm, "");
  t = t.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
  t = t.replace(/[_*~]/g, "");
  t = t.replace(/\s+/g, " ").trim();
  if (!t) return "";
  return t.length > max ? t.slice(0, max) : t;
}

function normalizeAskMode(raw: unknown): ResearchAskMode {
  if (raw === "bundles" || raw === "web") return raw;
  if (raw === "extensive") return "web";
  if (raw === "general") return "bundles";
  return "web";
}

function normalizeCandidate(raw: unknown): ResearchCandidate | null {
  if (!raw || typeof raw !== "object") return null;
  const s = raw as Record<string, unknown>;
  const id = typeof s.id === "string" ? s.id.trim() : "";
  const title = typeof s.title === "string" ? s.title.trim() : "";
  const url = typeof s.url === "string" ? s.url.trim() : "";
  if (!id || !url) return null;
  return {
    id,
    title: (title || "Source").slice(0, 300),
    url: url.slice(0, 2000),
    kind: typeof s.kind === "string" && s.kind.trim() ? s.kind.trim() : undefined,
    origin:
      typeof s.origin === "string" && s.origin.trim()
        ? s.origin.trim()
        : undefined,
    snippet:
      typeof s.snippet === "string" && s.snippet.trim()
        ? cleanCandidateSnippet(s.snippet, 400) || undefined
        : undefined,
    published:
      typeof s.published === "string" && s.published.trim()
        ? s.published.trim().slice(0, 80)
        : undefined,
    score: typeof s.score === "number" && Number.isFinite(s.score) ? s.score : undefined,
    parentUrl:
      typeof s.parentUrl === "string" && s.parentUrl.trim()
        ? s.parentUrl.trim().slice(0, 2000)
        : undefined,
    bundleId:
      typeof s.bundleId === "string" && s.bundleId.trim()
        ? s.bundleId.trim()
        : undefined,
    traverseNote:
      typeof s.traverseNote === "string" && s.traverseNote.trim()
        ? s.traverseNote.trim().slice(0, 160)
        : undefined,
  };
}

function normalizeDeck(raw: unknown): ResearchCandidateDeck | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const d = raw as Record<string, unknown>;
  const question = typeof d.question === "string" ? d.question.trim() : "";
  const candidates: ResearchCandidate[] = [];
  if (Array.isArray(d.candidates)) {
    for (const row of d.candidates) {
      const c = normalizeCandidate(row);
      if (c) candidates.push(c);
      if (candidates.length >= 36) break;
    }
  }
  if (!candidates.length) return undefined;
  const committedIds = Array.isArray(d.committedIds)
    ? d.committedIds.map(String).filter(Boolean).slice(0, 36)
    : undefined;
  return {
    question: question.slice(0, 400) || "Sources",
    candidates,
    committedIds: committedIds?.length ? committedIds : undefined,
  };
}

/** Drop a deleted Sources Bundle from chat packs / deck / cites. */
export function stripSourceFromResearchMessages(
  messages: ResearchChatMessage[],
  bundleId: string,
): ResearchChatMessage[] {
  const id = (bundleId || "").trim();
  if (!id) return messages;
  return messages.map((m) => {
    const packs = (m.packs || [])
      .map((p) => ({
        ...p,
        sources: p.sources.filter((s) => s.bundleId !== id),
      }))
      .filter((p) => p.sources.length);
    const citations = (m.citations || []).filter((c) => c.bundleId !== id);
    const deck = m.deck
      ? {
          ...m.deck,
          candidates: m.deck.candidates.map((c) =>
            c.bundleId === id ? { ...c, bundleId: undefined } : c,
          ),
          committedIds: (m.deck.committedIds || []).filter((cid) => {
            const match = m.deck?.candidates.find((c) => c.id === cid);
            return match?.bundleId !== id;
          }),
        }
      : undefined;
    const focusedBundleId =
      m.focusedBundleId === id ? undefined : m.focusedBundleId;
    const next: ResearchChatMessage = {
      ...m,
      packs: packs.length ? packs : undefined,
      deck:
        deck && deck.candidates.length
          ? {
              ...deck,
              committedIds: deck.committedIds?.length
                ? deck.committedIds
                : undefined,
            }
          : undefined,
      citations: citations.length ? citations : undefined,
      focusedBundleId,
    };
    const emptyAssist =
      next.role === "assistant" &&
      !next.content.trim() &&
      !next.packs &&
      !next.deck &&
      !next.citations?.length;
    if (emptyAssist) {
      return { ...next, content: "Source removed." };
    }
    return next;
  });
}

function normalizeSourceCard(raw: unknown): ResearchSourceCard | null {
  if (!raw || typeof raw !== "object") return null;
  const s = raw as Record<string, unknown>;
  const bundleId = typeof s.bundleId === "string" ? s.bundleId.trim() : "";
  const summary = typeof s.summary === "string" ? s.summary.trim() : "";
  if (!bundleId || !summary) return null;
  return {
    bundleId,
    title:
      typeof s.title === "string" && s.title.trim()
        ? s.title.trim().slice(0, 300)
        : "Source",
    url: typeof s.url === "string" && s.url.trim() ? s.url.trim() : undefined,
    mediaKind:
      typeof s.mediaKind === "string" && s.mediaKind.trim()
        ? s.mediaKind.trim()
        : undefined,
    summary: stripMarkdownBold(summary).slice(0, 2000),
  };
}

function normalizePacks(raw: unknown): ResearchQuestionPack[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const packs: ResearchQuestionPack[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const p = item as Record<string, unknown>;
    const query = typeof p.query === "string" ? p.query.trim() : "";
    const sources: ResearchSourceCard[] = [];
    if (Array.isArray(p.sources)) {
      for (const s of p.sources) {
        const card = normalizeSourceCard(s);
        if (card) sources.push(card);
        if (sources.length >= 8) break;
      }
    }
    if (!query && !sources.length) continue;
    packs.push({
      query: query.slice(0, 400) || "Sources",
      sources,
    });
    if (packs.length >= 8) break;
  }
  return packs.length ? packs : undefined;
}

function normalizeMessages(raw: unknown): ResearchChatMessage[] {
  const messages: ResearchChatMessage[] = [];
  if (!Array.isArray(raw)) return messages;
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const m = item as Record<string, unknown>;
    const role =
      m.role === "assistant" || m.role === "system" || m.role === "user"
        ? m.role
        : null;
    if (!role || typeof m.content !== "string") continue;
    const citations: ResearchChatCitation[] = [];
    if (Array.isArray(m.citations)) {
      for (const c of m.citations) {
        if (!c || typeof c !== "object") continue;
        const cr = c as Record<string, unknown>;
        const bundleId =
          typeof cr.bundleId === "string" ? cr.bundleId.trim() : "";
        if (!bundleId) continue;
        citations.push({
          bundleId,
          n:
            typeof cr.n === "number" && Number.isFinite(cr.n) && cr.n > 0
              ? Math.round(cr.n)
              : undefined,
          label:
            typeof cr.label === "string" && cr.label.trim()
              ? cr.label.trim()
              : "Bundle",
          url: typeof cr.url === "string" && cr.url ? cr.url : undefined,
          quote:
            typeof cr.quote === "string" && cr.quote.trim()
              ? cr.quote.trim().slice(0, 20000)
              : undefined,
          fragmentId:
            typeof cr.fragmentId === "string" ? cr.fragmentId : undefined,
          page:
            typeof cr.page === "number" && Number.isFinite(cr.page) && cr.page > 0
              ? Math.round(cr.page)
              : undefined,
        });
      }
    }
    const packs = normalizePacks(m.packs);
    const deck = normalizeDeck(m.deck);
    const focusedBundleId =
      typeof m.focusedBundleId === "string" && m.focusedBundleId.trim()
        ? m.focusedBundleId.trim()
        : undefined;
    messages.push({
      id:
        typeof m.id === "string" && m.id
          ? m.id
          : `rm-${messages.length}`,
      role,
      content: m.content,
      citations: citations.length ? citations : undefined,
      packs,
      deck,
      focusedBundleId,
      notFoundInScope: Boolean(m.notFoundInScope),
      createdAt:
        typeof m.createdAt === "string" && m.createdAt
          ? m.createdAt
          : new Date().toISOString(),
    });
  }
  return messages;
}

function normalizeChat(raw: unknown): ResearchAiChat | null {
  if (!raw || typeof raw !== "object") return null;
  const s = raw as Record<string, unknown>;
  const id = typeof s.id === "string" && s.id ? s.id : newChatId();
  return {
    id,
    title:
      typeof s.title === "string" && s.title.trim()
        ? s.title.trim().slice(0, 80)
        : "New chat",
    updatedAt:
      typeof s.updatedAt === "string" && s.updatedAt
        ? s.updatedAt
        : new Date().toISOString(),
    mode: normalizeAskMode(s.mode),
    scope: normalizeScope(s.scope),
    messages: normalizeMessages(s.messages),
    chatFolderId:
      typeof s.chatFolderId === "string" && s.chatFolderId
        ? s.chatFolderId
        : null,
    focusedBundleId:
      typeof s.focusedBundleId === "string" && s.focusedBundleId.trim()
        ? s.focusedBundleId.trim()
        : null,
    preferGov: s.preferGov !== false,
    preferPdfs: s.preferPdfs === true,
    researchEffort:
      s.researchEffort === "quick" || s.researchEffort === "deep"
        ? s.researchEffort
        : s.researchEffort === "standard"
          ? "standard"
          : undefined,
  };
}

export function normalizeResearchAiSession(
  raw: unknown,
): ResearchAiSession {
  if (!raw || typeof raw !== "object") return emptyResearchAiSession();
  const s = raw as Record<string, unknown>;

  // New shape: { activeChatId, chats }
  if (Array.isArray(s.chats)) {
    const chats: ResearchAiChat[] = [];
    for (const item of s.chats) {
      const c = normalizeChat(item);
      if (c) chats.push(c);
      if (chats.length >= RESEARCH_AI_MAX_CHATS) break;
    }
    if (!chats.length) return emptyResearchAiSession();
    const activeChatId =
      typeof s.activeChatId === "string" &&
      chats.some((c) => c.id === s.activeChatId)
        ? s.activeChatId
        : chats[0]!.id;
    return { activeChatId, chats };
  }

  // Legacy single-session shape → one chat.
  const legacy = emptyResearchAiChat({
    title: "Chat",
    mode: normalizeAskMode(s.mode),
  });
  legacy.scope = normalizeScope(s.scope);
  legacy.messages = normalizeMessages(s.messages);
  legacy.chatFolderId =
    typeof s.chatFolderId === "string" && s.chatFolderId
      ? s.chatFolderId
      : null;
  return { activeChatId: legacy.id, chats: [legacy] };
}

const RESEARCH_LABEL_STOP = new Set(
  `
  a an the of in on for to and or that this those these with from
  into about as is are was were be been being it its you your we
  can could would should will may might do does did doing have has
  had having not no nor so if then than too very just also please
  search find look looking tell give get me through onto upon such
  how what why when where who which some sources talk connection
  basic level research researches researching
  `.trim().split(/\s+/),
);

/** Concise Title-Case chat/folder name + keywords from a research prompt. */
export function researchLabelFromQuestion(question: string): {
  title: string;
  keywords: string[];
} {
  const q = question.trim().replace(/\s+/g, " ");
  if (!q) return { title: "Web research", keywords: [] };
  const part = q.split(/[?.]| and then /i)[0]?.trim() || q;
  const tokens = part.match(/[A-Za-z][A-Za-z0-9-]{2,}/g) || [];
  const keep = tokens
    .filter((t) => !RESEARCH_LABEL_STOP.has(t.toLowerCase()))
    .slice(0, 8);
  const raw = (keep.slice(0, 6).join(" ") || part.slice(0, 42))
    .slice(0, 42)
    .replace(/[ ,.-]+$/g, "");
  const title =
    raw
      .split(/\s+/)
      .map((w) => (w ? w[0]!.toUpperCase() + w.slice(1) : w))
      .join(" ") || "Web research";
  const keywords: string[] = [];
  const seen = new Set<string>();
  for (const t of keep) {
    const k = t.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    keywords.push(k);
    if (keywords.length >= 4) break;
  }
  return { title, keywords };
}

/** Title from first user message (for new chats after first send). */
export function titleFromFirstPrompt(text: string): string {
  return researchLabelFromQuestion(text).title;
}
