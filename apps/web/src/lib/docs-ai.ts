/**
 * Docs AI session model — research / Traverse / Bundle / cite into Docs.
 * Persisted on WorkspaceTab.docsAi inside the workspace snapshot.
 */

export type DocsAiSourceKind =
  | "webpage"
  | "pdf"
  | "document"
  | "text"
  | "image"
  | "video"
  | "audio";

export type DocsAiSourceOrigin = "upload" | "url" | "traverse" | "ai";

export type DocsAiSource = {
  id: string;
  kind: DocsAiSourceKind;
  title: string;
  pageUrl?: string | null;
  finalUrl?: string | null;
  uploadFileId?: string | null;
  uploadFilename?: string | null;
  origin: DocsAiSourceOrigin;
  score?: number;
  chrome?: boolean;
  hub?: boolean;
  snippet?: string;
  published?: string;
};

export type DocsAiTextSegment = {
  text: string;
  href?: string;
};

export type DocsAiBundleBlock = {
  type: "heading" | "paragraph" | "list" | "quote" | "figure" | "box" | "table";
  text?: string;
  level?: number;
  href?: string;
  items?: string[];
  /** Inline link runs for prose blocks (main-content hyperlinks). */
  segments?: DocsAiTextSegment[];
  /** Parallel to `items` when list entries contain links. */
  itemSegments?: DocsAiTextSegment[][];
  /** Figure / media embed (main-content images). */
  src?: string;
  alt?: string;
  caption?: string;
  /** Callout / segmented box title. */
  title?: string;
  /** Nested blocks inside a callout box (linear flow). */
  blocks?: DocsAiBundleBlock[];
  /** Simple table rows of cells. */
  rows?: DocsAiTableCell[][];
  /** 1-based PDF page this block was extracted from (digital PDFs). */
  page?: number;
};

export type DocsAiTableCell = {
  text: string;
  header?: boolean;
  segments?: DocsAiTextSegment[];
};

export type DocsAiCitationMeta = {
  authors?: string | null;
  year?: string | null;
  title?: string | null;
  siteName?: string | null;
  doi?: string | null;
  url?: string | null;
};

export type DocsAiBundle = {
  id: string;
  sourceId: string;
  title: string;
  pageUrl: string | null;
  blocks: DocsAiBundleBlock[];
  media?: Array<{ src: string; alt?: string; caption?: string }>;
  references?: Array<{ id?: string; label: string; url: string }>;
  /** Page footer like "Last updated on December 12, 2025". */
  updatedLabel?: string | null;
  /** Author / year / site pulled from HTML, PDF info, or Crossref DOI. */
  citation?: DocsAiCitationMeta | null;
  /** Bump when extract semantics change so the client can rebundle. */
  extractVersion?: number;
  status: "pending" | "ready" | "skipped" | "error";
  error?: string;
};

/** Client + API extract schema; stale session bundles are cleared and rebuilt. */
export const DOCS_AI_BUNDLE_EXTRACT_VERSION = 12;

/** Visible client stamp — bump when Source AI behavior changes so localhost drift is obvious. */
export const DOCS_AI_CLIENT_BUILD = "v12-heading-plain";

/** Workspace tab / + menu brand — library of Bundles and PDFs. */
export const DOCS_AI_TAB_TITLE = "Sources";

/** Rename legacy Bundles / Untitled Sources titles. One Sources tab per project. */
export function displayDocsAiTabTitle(title: string): string {
  const t = (title || "").trim();
  if (!t || /^Bundles(\s+\d+)?$/i.test(t)) return DOCS_AI_TAB_TITLE;
  if (/^Untitled Sources(\s+\d+)?$/i.test(t)) return DOCS_AI_TAB_TITLE;
  if (/^Sources\s+\d+$/i.test(t)) return DOCS_AI_TAB_TITLE;
  return t;
}

function blockHasInlineLinks(block: DocsAiBundleBlock): boolean {
  if (block.segments?.some((s) => Boolean(s.href))) return true;
  if (block.itemSegments?.some((row) => row.some((s) => Boolean(s.href)))) {
    return true;
  }
  if (block.blocks?.some(blockHasInlineLinks)) return true;
  if (
    block.rows?.some((row) =>
      row.some((cell) => cell.segments?.some((s) => Boolean(s.href))),
    )
  ) {
    return true;
  }
  return false;
}

export function bundleHasInlineLinks(bundle: DocsAiBundle): boolean {
  if ((bundle.blocks || []).some(blockHasInlineLinks)) return true;
  // Library / Search AI bundles may only expose sources via references.
  return (bundle.references || []).some((r) => Boolean(r?.url));
}

export function bundleHasFigures(bundle: DocsAiBundle): boolean {
  const walk = (blocks: DocsAiBundleBlock[] | undefined): boolean => {
    for (const b of blocks || []) {
      if (b.type === "figure" && b.src) return true;
      if (b.type === "box" && walk(b.blocks)) return true;
    }
    return false;
  };
  return walk(bundle.blocks) || (bundle.media || []).some((m) => Boolean(m.src));
}

function segmentsPlainText(segs?: DocsAiTextSegment[]): string {
  return (segs || []).map((s) => s.text || "").join("");
}

/** Plain text for one Bundle block (recursive for boxes). */
export function docsAiBlockPlainText(block: DocsAiBundleBlock): string {
  switch (block.type) {
    case "heading":
      return block.text || "";
    case "paragraph":
    case "quote":
      return block.text || segmentsPlainText(block.segments);
    case "list":
      return (block.items || [])
        .map((item, i) => item || segmentsPlainText(block.itemSegments?.[i]))
        .filter(Boolean)
        .join("\n");
    case "box":
      return [block.title || "", ...(block.blocks || []).map(docsAiBlockPlainText)]
        .filter(Boolean)
        .join("\n");
    case "table":
      return (block.rows || [])
        .map((row) =>
          row
            .map((c) => c.text || segmentsPlainText(c.segments))
            .filter(Boolean)
            .join("\t"),
        )
        .filter(Boolean)
        .join("\n");
    case "figure":
      return (block.caption || block.alt || "").trim();
    default:
      return block.text || segmentsPlainText(block.segments);
  }
}

/**
 * Searchable text for a Bundle (title, body, references, updated label).
 * Used by Stage 2 Ctrl/Cmd+F in the open Bundle.
 */
export function docsAiBundlePlainText(
  bundle: DocsAiBundle,
  opts?: { includeFigures?: boolean },
): string {
  const includeFigures = opts?.includeFigures !== false;
  const parts: string[] = [bundle.title || ""];
  for (const b of bundle.blocks || []) {
    if (!includeFigures && b.type === "figure") continue;
    const t = docsAiBlockPlainText(b);
    if (t) parts.push(t);
  }
  for (const r of bundle.references || []) {
    parts.push(`${r.label || ""} ${r.url || ""}`.trim());
  }
  if (bundle.updatedLabel) parts.push(bundle.updatedLabel);
  return parts.filter(Boolean).join("\n");
}

/**
 * Ask payload text — same as searchable plain text, but PDF blocks are
 * prefixed with `[p.N]` so retrieval can attach a page to each citation.
 */
export function docsAiBundleAskText(
  bundle: DocsAiBundle,
  opts?: { includeFigures?: boolean },
): string {
  const includeFigures = opts?.includeFigures !== false;
  const parts: string[] = [bundle.title || ""];
  for (const b of bundle.blocks || []) {
    if (!includeFigures && b.type === "figure") continue;
    const t = docsAiBlockPlainText(b);
    if (!t) continue;
    const page =
      typeof b.page === "number" && Number.isFinite(b.page) && b.page > 0
        ? Math.round(b.page)
        : 0;
    parts.push(page > 0 ? `[p.${page}] ${t}` : t);
  }
  for (const r of bundle.references || []) {
    parts.push(`${r.label || ""} ${r.url || ""}`.trim());
  }
  if (bundle.updatedLabel) parts.push(bundle.updatedLabel);
  return parts.filter(Boolean).join("\n\n");
}

/** Count non-overlapping case-insensitive occurrences of `query` in `haystack`. */
export function countPlainTextMatches(haystack: string, query: string): number {
  const q = query.trim().toLocaleLowerCase();
  if (!q) return 0;
  const h = haystack.toLocaleLowerCase();
  let count = 0;
  let from = 0;
  while (from <= h.length - q.length) {
    const at = h.indexOf(q, from);
    if (at < 0) break;
    count += 1;
    from = at + Math.max(1, q.length);
  }
  return count;
}

export type DocsAiBundleFindHit = {
  sourceId: string;
  /** 0-based match index within this source's searchable text / DOM. */
  occurrence: number;
  sourceTitle: string;
};

/**
 * Build Find hits in list order (ready extracts preferred;
 * otherwise title / filename / URL for native PDF rows).
 * Pass `sourceId` to search only that Bundle / PDF.
 */
export function collectDocsAiBundleFindHits(opts: {
  sources: DocsAiSource[];
  bundlesBySourceId: Record<string, DocsAiBundle | undefined>;
  query: string;
  includeFigures?: boolean;
  sourceId?: string | null;
}): DocsAiBundleFindHit[] {
  const q = opts.query.trim();
  if (!q) return [];
  const hits: DocsAiBundleFindHit[] = [];
  const sources = opts.sourceId
    ? opts.sources.filter((s) => s.id === opts.sourceId)
    : opts.sources;
  for (const s of sources) {
    const bun = opts.bundlesBySourceId[s.id];
    let text = "";
    if (bun && bun.status === "ready") {
      text = docsAiBundlePlainText(bun, {
        includeFigures: opts.includeFigures,
      });
    }
    if (!text.trim()) {
      text = [s.title, s.uploadFilename, s.finalUrl || s.pageUrl]
        .filter(Boolean)
        .join("\n");
    }
    const n = countPlainTextMatches(text, q);
    for (let i = 0; i < n; i += 1) {
      hits.push({
        sourceId: s.id,
        occurrence: i,
        sourceTitle: s.title || bun?.title || "Bundle",
      });
    }
  }
  return hits;
}

/** True when a ready webpage Bundle should be rebuilt (old extract). */
export function bundleNeedsExtractRefresh(bundle: DocsAiBundle): boolean {
  if (bundle.status !== "ready") return false;
  if ((bundle.extractVersion ?? 0) < DOCS_AI_BUNDLE_EXTRACT_VERSION) return true;
  // Ready page with no hyperlinks is almost always a stripped/stale extract.
  if (bundle.pageUrl && !bundleHasInlineLinks(bundle)) return true;
  return false;
}

/** Sources that must be re-fetched because their Bundle extract is stale. */
export function sourcesNeedingBundleRefresh(
  session: DocsAiSession,
): DocsAiSource[] {
  const out: DocsAiSource[] = [];
  const seen = new Set<string>();
  for (const s of session.selected) {
    const bun = session.bundlesBySourceId?.[s.id];
    if (!bun || !bundleNeedsExtractRefresh(bun)) continue;
    const url = (s.finalUrl || s.pageUrl || "").trim();
    if (!url || s.kind === "pdf" || s.kind === "document") continue;
    out.push(s);
    seen.add(s.id);
  }
  for (const [id, bun] of Object.entries(session.bundlesBySourceId || {})) {
    if (seen.has(id)) continue;
    if (!bundleNeedsExtractRefresh(bun)) continue;
    const url = (bun.pageUrl || "").trim();
    if (!url || !/^https?:\/\//i.test(url)) continue;
    out.push({
      id,
      kind: "webpage",
      title: bun.title || "Web page",
      pageUrl: url,
      finalUrl: url,
      origin: "url",
    });
    seen.add(id);
  }
  return out;
}

export type DocsAiUniqueness = {
  chromeTexts: string[];
  linkSetHashes: string[];
  mediaKeys: string[];
};

export type DocsAiSession = {
  version: 1;
  sourceDocsTabId: string;
  /**
   * `library` — Drive-like folder browser (Sources tab default from + menu).
   * `hunt` / `bundling` / `read` — Collect + Bundle reader (in-tab, not separate Collect tabs).
   */
  stage: "library" | "hunt" | "bundling" | "read";
  /** When stage is library, which folder is focused in the tree. */
  libraryFocusFolderId?: string | null;
  /**
   * @deprecated Prefer contentPane only. AI is a Collect-panel action, not a mode.
   * Kept for snapshot normalize compatibility.
   */
  collectUiMode?: "manual" | "ai";
  /** Content pane: Bundle list · Manual Collect · inline Bundle reader. */
  contentPane?: "list" | "hunt" | "read";
  /** Dataset AI / Collect Bundles corpus linked to this library (stable entry ids). */
  corpus?: import("@/lib/research-ai").ResearchCorpus | null;
  /** When false (default), PDFs stay as PDFs in Stage 2. */
  bundlePdfs: boolean;
  candidates: DocsAiSource[];
  selected: DocsAiSource[];
  bundlesBySourceId: Record<string, DocsAiBundle>;
  activeSourceId: string | null;
  uniqueness: DocsAiUniqueness;
  seedHistory: string[];
  /**
   * Normalized URLs already known (selected / prior candidates / seeds).
   * Used to dedupe Re-Roll and Traverse results.
   */
  seenUrls: string[];
  /**
   * Selected webpage URLs already expanded by Re-Roll (frontier tracking).
   * Next Re-Roll only Traverses selected webpages not yet in this list.
   */
  expandedUrls: string[];
  bundlingProgress?: { done: number; total: number; currentTitle?: string } | null;
};

function nid(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

export function newDocsAiId(prefix: string): string {
  return nid(prefix);
}

export function emptyDocsAiUniqueness(): DocsAiUniqueness {
  return { chromeTexts: [], linkSetHashes: [], mediaKeys: [] };
}

export function emptyDocsAiSession(
  sourceDocsTabId: string,
  opts?: { stage?: DocsAiSession["stage"] },
): DocsAiSession {
  return {
    version: 1,
    sourceDocsTabId,
    stage: opts?.stage || "hunt",
    libraryFocusFolderId: null,
    collectUiMode: "manual",
    contentPane: "list",
    corpus: null,
    bundlePdfs: false,
    candidates: [],
    selected: [],
    bundlesBySourceId: {},
    activeSourceId: null,
    uniqueness: emptyDocsAiUniqueness(),
    seedHistory: [],
    seenUrls: [],
    expandedUrls: [],
    bundlingProgress: null,
  };
}

function normalizeSource(raw: unknown): DocsAiSource | null {
  if (!raw || typeof raw !== "object") return null;
  const s = raw as Record<string, unknown>;
  const kind =
    s.kind === "pdf" || s.kind === "document" || s.kind === "webpage"
      ? s.kind
      : "webpage";
  const origin =
    s.origin === "upload" ||
    s.origin === "url" ||
    s.origin === "traverse" ||
    s.origin === "ai"
      ? s.origin
      : "url";
  const id = typeof s.id === "string" && s.id ? s.id : nid("src");
  const title =
    typeof s.title === "string" && s.title.trim()
      ? s.title.trim()
      : kind === "webpage"
        ? "Web page"
        : "Document";
  return {
    id,
    kind,
    title,
    pageUrl: typeof s.pageUrl === "string" ? s.pageUrl : null,
    finalUrl: typeof s.finalUrl === "string" ? s.finalUrl : null,
    uploadFileId: typeof s.uploadFileId === "string" ? s.uploadFileId : null,
    uploadFilename:
      typeof s.uploadFilename === "string" ? s.uploadFilename : null,
    origin,
    score: typeof s.score === "number" ? s.score : undefined,
    chrome: Boolean(s.chrome),
    hub: Boolean(s.hub),
  };
}

function normalizeTextSegments(raw: unknown): DocsAiTextSegment[] | undefined {
  if (!Array.isArray(raw) || !raw.length) return undefined;
  const out: DocsAiTextSegment[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const s = item as Record<string, unknown>;
    const text = typeof s.text === "string" ? s.text : "";
    if (!text) continue;
    const href = typeof s.href === "string" && s.href.trim() ? s.href.trim() : undefined;
    out.push(href ? { text, href } : { text });
  }
  return out.length ? out : undefined;
}

function normalizeTableCell(raw: unknown): DocsAiTableCell | null {
  if (!raw || typeof raw !== "object") return null;
  const x = raw as Record<string, unknown>;
  const text = typeof x.text === "string" ? x.text : "";
  if (!text) return null;
  const cell: DocsAiTableCell = { text };
  if (x.header === true) cell.header = true;
  const segments = normalizeTextSegments(x.segments);
  if (segments) cell.segments = segments;
  return cell;
}

function normalizeBundleBlock(raw: unknown): DocsAiBundleBlock | null {
  if (!raw || typeof raw !== "object") return null;
  const x = raw as Record<string, unknown>;
  const type = x.type;
  if (
    type !== "heading" &&
    type !== "paragraph" &&
    type !== "list" &&
    type !== "quote" &&
    type !== "figure" &&
    type !== "box" &&
    type !== "table"
  ) {
    return null;
  }
  const block: DocsAiBundleBlock = { type };
  if (typeof x.text === "string") block.text = x.text;
  if (typeof x.title === "string") block.title = x.title;
  if (typeof x.level === "number") block.level = x.level;
  if (typeof x.href === "string") block.href = x.href;
  if (Array.isArray(x.items)) {
    block.items = x.items.filter((i): i is string => typeof i === "string");
  }
  const segments = normalizeTextSegments(x.segments);
  // Headings are never hyperlinks in the reader (EPA permalinks / false enrichment).
  if (segments && type !== "heading") block.segments = segments;
  if (Array.isArray(x.itemSegments)) {
    // Keep index alignment with `items` (do not drop empty rows).
    block.itemSegments = x.itemSegments.map(
      (row) => normalizeTextSegments(row) || [],
    );
  } else if (Array.isArray((x as { item_segments?: unknown }).item_segments)) {
    block.itemSegments = (
      (x as { item_segments: unknown[] }).item_segments
    ).map((row) => normalizeTextSegments(row) || []);
  }
  if (typeof x.src === "string") block.src = x.src;
  if (typeof x.alt === "string") block.alt = x.alt;
  if (typeof x.caption === "string") block.caption = x.caption;
  if (type === "box" && Array.isArray(x.blocks)) {
    block.blocks = (x.blocks as unknown[])
      .map(normalizeBundleBlock)
      .filter(Boolean) as DocsAiBundleBlock[];
  }
  if (type === "table" && Array.isArray(x.rows)) {
    block.rows = (x.rows as unknown[])
      .map((row) =>
        Array.isArray(row)
          ? (row.map(normalizeTableCell).filter(Boolean) as DocsAiTableCell[])
          : [],
      )
      .filter((row) => row.length > 0);
  }
  return block;
}

function normalizeCitationMeta(raw: unknown): DocsAiCitationMeta | null {
  if (!raw || typeof raw !== "object") return null;
  const m = raw as Record<string, unknown>;
  const pick = (k: string) =>
    typeof m[k] === "string" && (m[k] as string).trim()
      ? (m[k] as string).trim()
      : null;
  const out: DocsAiCitationMeta = {
    authors: pick("authors"),
    year: pick("year"),
    title: pick("title"),
    siteName: pick("siteName"),
    doi: pick("doi"),
    url: pick("url"),
  };
  return Object.values(out).some(Boolean) ? out : null;
}

export function normalizeDocsAiBundle(
  raw: unknown,
  sourceId: string,
): DocsAiBundle | null {
  return normalizeBundle(raw, sourceId);
}

function normalizeBundle(raw: unknown, sourceId: string): DocsAiBundle | null {
  if (!raw || typeof raw !== "object") return null;
  const b = raw as Record<string, unknown>;
  const status =
    b.status === "ready" ||
    b.status === "skipped" ||
    b.status === "error" ||
    b.status === "pending"
      ? b.status
      : "pending";
  const blocks = Array.isArray(b.blocks)
    ? (b.blocks as unknown[])
        .map(normalizeBundleBlock)
        .filter(Boolean) as DocsAiBundleBlock[]
    : [];
  return {
    id: typeof b.id === "string" && b.id ? b.id : nid("bun"),
    sourceId:
      typeof b.sourceId === "string" && b.sourceId ? b.sourceId : sourceId,
    title: typeof b.title === "string" ? b.title : "Bundle",
    pageUrl: typeof b.pageUrl === "string" ? b.pageUrl : null,
    blocks,
    media: Array.isArray(b.media)
      ? (b.media as Array<{ src: string; alt?: string }>)
      : [],
    references: Array.isArray(b.references)
      ? (b.references as Array<{ label: string; url: string }>)
      : [],
    updatedLabel:
      typeof b.updatedLabel === "string" ? b.updatedLabel : null,
    citation: normalizeCitationMeta(b.citation),
    extractVersion: (() => {
      const raw = (b as { extractVersion?: unknown }).extractVersion;
      const n = typeof raw === "number" ? raw : Number(raw);
      return Number.isFinite(n) ? n : 0;
    })(),
    status,
    error: typeof b.error === "string" ? b.error : undefined,
  };
}

export function normalizeDocsAiSession(
  raw: unknown,
  fallbackSourceDocsTabId = "",
): DocsAiSession | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const s = raw as Record<string, unknown>;
  const sourceDocsTabId =
    typeof s.sourceDocsTabId === "string" && s.sourceDocsTabId
      ? s.sourceDocsTabId
      : fallbackSourceDocsTabId;

  const candidates = Array.isArray(s.candidates)
    ? s.candidates.map(normalizeSource).filter(Boolean) as DocsAiSource[]
    : [];
  const selected = Array.isArray(s.selected)
    ? sortDocsAiSelected(
        s.selected.map(normalizeSource).filter(Boolean) as DocsAiSource[],
      )
    : [];

  const bundlesIn =
    s.bundlesBySourceId && typeof s.bundlesBySourceId === "object"
      ? (s.bundlesBySourceId as Record<string, unknown>)
      : {};
  const bundlesBySourceId: Record<string, DocsAiBundle> = {};
  for (const [k, v] of Object.entries(bundlesIn)) {
    const bun = normalizeBundle(v, k);
    if (bun) bundlesBySourceId[k] = bun;
  }

  const uniq =
    s.uniqueness && typeof s.uniqueness === "object"
      ? (s.uniqueness as Record<string, unknown>)
      : {};
  const stage =
    s.stage === "bundling" ||
    s.stage === "read" ||
    s.stage === "hunt" ||
    s.stage === "library"
      ? s.stage
      : "hunt";
  const libraryFocusFolderId =
    typeof s.libraryFocusFolderId === "string" && s.libraryFocusFolderId
      ? s.libraryFocusFolderId
      : null;
  const collectUiMode = s.collectUiMode === "ai" ? "ai" : "manual";
  const contentPane =
    s.contentPane === "hunt" || s.contentPane === "read" || s.contentPane === "list"
      ? s.contentPane
      : "list";

  return {
    version: 1,
    sourceDocsTabId,
    stage,
    libraryFocusFolderId,
    collectUiMode,
    contentPane,
    corpus:
      s.corpus && typeof s.corpus === "object"
        ? (s.corpus as DocsAiSession["corpus"])
        : null,
    bundlePdfs: Boolean(s.bundlePdfs),
    candidates,
    selected,
    bundlesBySourceId,
    activeSourceId:
      typeof s.activeSourceId === "string" ? s.activeSourceId : null,
    uniqueness: {
      chromeTexts: Array.isArray(uniq.chromeTexts)
        ? uniq.chromeTexts.map(String)
        : [],
      linkSetHashes: Array.isArray(uniq.linkSetHashes)
        ? uniq.linkSetHashes.map(String)
        : [],
      mediaKeys: Array.isArray(uniq.mediaKeys) ? uniq.mediaKeys.map(String) : [],
    },
    seedHistory: Array.isArray(s.seedHistory)
      ? s.seedHistory.map(String).slice(0, 40)
      : [],
    seenUrls: Array.isArray(s.seenUrls)
      ? [...new Set(s.seenUrls.map(String).map(normalizeUrlKey).filter(Boolean))].slice(
          0,
          800,
        )
      : [],
    expandedUrls: Array.isArray(s.expandedUrls)
      ? [
          ...new Set(
            s.expandedUrls.map(String).map(normalizeUrlKey).filter(Boolean),
          ),
        ].slice(0, 400)
      : [],
    bundlingProgress: null,
  };
}

export function normalizeUrlKey(url: string): string {
  const t = (url || "").trim().toLowerCase().replace(/\/+$/, "");
  return t;
}

export function sourceUrlKey(src: DocsAiSource): string {
  return normalizeUrlKey(src.finalUrl || src.pageUrl || src.uploadFileId || src.id);
}

export function rememberSeenUrls(
  session: DocsAiSession,
  urls: Array<string | null | undefined>,
): DocsAiSession {
  const next = new Set(session.seenUrls.map(normalizeUrlKey).filter(Boolean));
  for (const u of urls) {
    const key = normalizeUrlKey(u || "");
    if (key) next.add(key);
  }
  return { ...session, seenUrls: [...next].slice(0, 800) };
}

export function sourceOpenUrl(src: DocsAiSource): string | null {
  const u = (src.finalUrl || src.pageUrl || "").trim();
  if (!u || u.startsWith("javascript:") || u.startsWith("data:")) return null;
  return u;
}

export function isDocumentKind(kind: DocsAiSourceKind): boolean {
  return kind === "pdf" || kind === "document";
}

/** True when URL path looks like a PDF (even if kind was mis-tagged). */
export function looksLikePdfUrl(url?: string | null): boolean {
  const raw = (url || "").trim();
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    const path = parsed.pathname.toLowerCase();
    if (path.endsWith(".pdf") || path.includes(".pdf/")) return true;
    // arXiv / bioRxiv / many publishers: /pdf/2301.00001 (no .pdf suffix)
    const parts = path.split("/").filter(Boolean);
    if (parts.includes("pdf") || parts.some((p) => p.endsWith(".pdf"))) {
      return true;
    }
    const q = parsed.search.toLowerCase();
    if (
      /(?:^|[?&])(?:type|format|filetype|file_type|ft)=(?:application\/pdf|pdf)\b/.test(
        q,
      )
    ) {
      return true;
    }
    if (/(?:^|[?&])(?:filename|file)=[^&]*\.pdf\b/.test(q)) return true;
    return false;
  } catch {
    return /\.pdf(\?|#|$)/i.test(raw) || /\/pdf(\/|\?|#|$)/i.test(raw);
  }
}

/** Prefer opening this source in the native PDF viewer. */
export function sourceUsesNativePdfViewer(
  source: DocsAiSource,
  bundlePdfs: boolean,
): boolean {
  const url = (source.finalUrl || source.pageUrl || "").trim();
  const isPdf =
    Boolean(source.uploadFileId) ||
    isDocumentKind(source.kind) ||
    looksLikePdfUrl(url);
  if (!isPdf) return false;
  // Library / Research AI PDFs always use the native viewer (same as Research AI preview).
  if (source.id.startsWith("lib-")) {
    return Boolean(source.uploadFileId) || /^https?:\/\//i.test(url);
  }
  // Hunt Collect: extract to text when Bundle PDFs is on; otherwise native viewer.
  if (bundlePdfs) return false;
  if (source.uploadFileId) return true;
  if (!/^https?:\/\//i.test(url)) return false;
  return true;
}

/** Prefer a non-PDF landing URL for library sidebar / reader chrome. */
export function libraryEntryDisplayUrl(
  entry: DocsAiLibraryEntry,
): string | null {
  const candidates = [
    entry.pageUrl,
    entry.bundle?.pageUrl,
    ...(entry.bundle?.references || []).map((r) => r.url),
  ];
  for (const u of candidates) {
    if (typeof u === "string" && u.trim() && !looksLikePdfUrl(u)) {
      return u.trim();
    }
  }
  const first = candidates.find((u) => typeof u === "string" && u.trim());
  return typeof first === "string" ? first.trim() : null;
}

/** Webpage extracts that failed the quality gate (or HTTP) are not library-worthy. PDFs still open in the native viewer when extract is skipped. */
export function docsAiBundleIsUsable(
  bundle: DocsAiBundle | null | undefined,
  opts?: { isPdf?: boolean },
): boolean {
  if (!bundle) return false;
  if (bundle.status === "ready" || bundle.status === "pending") return true;
  if (opts?.isPdf && bundle.status === "skipped") return true;
  return false;
}

export function docsAiLibraryEntryIsUsable(entry: DocsAiLibraryEntry): boolean {
  if (entry.uploadFileId) return true;
  if (entry.mediaKind === "text" || entry.mediaKind === "image") return true;
  if (!entry.bundle) return true;
  return docsAiBundleIsUsable(entry.bundle, { isPdf: libraryEntryIsPdf(entry) });
}

export function libraryEntryIsPdf(entry: DocsAiLibraryEntry): boolean {
  if (
    entry.mediaKind === "image" ||
    entry.mediaKind === "text" ||
    entry.mediaKind === "video" ||
    entry.mediaKind === "audio"
  ) {
    return false;
  }
  if (entry.mediaKind === "pdf") return true;
  const filename = (entry.uploadFilename || "").toLowerCase();
  if (entry.uploadFileId && (filename.endsWith(".pdf") || !entry.mediaKind)) {
    return true;
  }
  return (
    looksLikePdfUrl(entry.pageUrl) || looksLikePdfUrl(entry.bundle?.pageUrl)
  );
}

/** URL the Bundles reader should load — keep PDFs so the native viewer can open them. */
export function libraryEntryReaderUrl(entry: DocsAiLibraryEntry): string | null {
  if (libraryEntryIsPdf(entry)) {
    for (const u of [entry.pageUrl, entry.bundle?.pageUrl]) {
      if (typeof u === "string" && u.trim() && looksLikePdfUrl(u)) {
        return u.trim();
      }
    }
    const fallback = (entry.pageUrl || entry.bundle?.pageUrl || "").trim();
    return fallback || null;
  }
  return libraryEntryDisplayUrl(entry);
}

function libraryEntryAsReadSource(entry: DocsAiLibraryEntry): {
  source: DocsAiSource;
  bundle: DocsAiBundle;
} {
  const synId = `lib-${entry.id}`;
  const url = libraryEntryReaderUrl(entry);
  const pdf = libraryEntryIsPdf(entry);
  const bun = entry.bundle || ({} as DocsAiBundle);
  const source: DocsAiSource = {
    id: synId,
    kind: pdf ? "pdf" : entry.mediaKind === "document" ? "document" : entry.mediaKind === "image" ? "image" : "webpage",
    title: entry.title || "Bundle",
    pageUrl: url,
    finalUrl: url,
    uploadFileId: entry.uploadFileId || null,
    uploadFilename: entry.uploadFilename || null,
    origin: entry.uploadFileId ? "upload" : "url",
    score: 0,
  };
  const bundle: DocsAiBundle = {
    ...bun,
    id: bun.id || entry.id,
    sourceId: synId,
    title: bun.title || entry.title || "Bundle",
    pageUrl: url || bun.pageUrl,
    blocks: Array.isArray(bun.blocks) ? bun.blocks : [],
    references: Array.isArray(bun.references) ? bun.references : [],
    // Skipped PDFs still open in the native viewer (Research AI path).
    status:
      pdf && bun.status === "skipped" ? "ready" : bun.status || "ready",
    extractVersion: Math.max(
      bun.extractVersion || 0,
      DOCS_AI_BUNDLE_EXTRACT_VERSION,
    ),
  };
  return { source, bundle };
}

export function guessKindFromUrl(url: string): DocsAiSourceKind {
  if (looksLikePdfUrl(url)) return "pdf";
  const lower = url.toLowerCase().split("?")[0] || "";
  if (/\.(docx?|rtf|odt|epub)$/i.test(lower)) return "document";
  return "webpage";
}

function docsAiParseUrl(url: string): URL | null {
  const trimmed = (url || "").trim();
  if (!trimmed) return null;
  try {
    return new URL(trimmed.includes("://") ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }
}

/** Host + pathname equality (ignore hash; keep query). Trailing slash / www normalized. */
export function docsAiUrlsMatch(a: string, b: string): boolean {
  const ua = docsAiParseUrl(a);
  const ub = docsAiParseUrl(b);
  if (ua && ub) {
    const host = (h: string) => h.toLowerCase().replace(/^www\./, "");
    const path = (p: string) => {
      const n = (p || "/").replace(/\/+$/, "");
      return n || "/";
    };
    return (
      host(ua.hostname) === host(ub.hostname) &&
      path(ua.pathname) === path(ub.pathname) &&
      ua.search === ub.search
    );
  }
  const norm = (u: string) =>
    u
      .trim()
      .replace(/#.*$/, "")
      .replace(/\/$/, "")
      .toLowerCase();
  return norm(a) === norm(b);
}

function docsAiHostname(url: string): string | null {
  const u = docsAiParseUrl(url);
  if (!u) return null;
  return (u.hostname || "").toLowerCase().replace(/^www\./, "") || null;
}

/**
 * Same site / root: identical host (ignoring www) or one is a subdomain of the other.
 * Used to flag external Bundle links vs in-site links.
 */
export function docsAiSameSite(pageUrl: string, linkUrl: string): boolean {
  const a = docsAiHostname(pageUrl);
  const b = docsAiHostname(linkUrl);
  if (!a || !b) return false;
  if (a === b) return true;
  return a.endsWith(`.${b}`) || b.endsWith(`.${a}`);
}

export function findSourceByUrl(
  session: DocsAiSession,
  url: string,
): DocsAiSource | null {
  const hit = session.selected.find((s) =>
    docsAiUrlsMatch(s.finalUrl || s.pageUrl || "", url),
  );
  if (hit) return hit;
  for (const [mapKey, bun] of Object.entries(session.bundlesBySourceId || {})) {
    if (bun.pageUrl && docsAiUrlsMatch(bun.pageUrl, url)) {
      return (
        session.selected.find((s) => s.id === mapKey) || {
          id: mapKey,
          kind: guessKindFromUrl(url),
          title: bun.title,
          pageUrl: bun.pageUrl,
          finalUrl: bun.pageUrl,
          origin: "url",
        }
      );
    }
  }
  return null;
}

/** Ready webpage Bundle for this URL, if one already exists in the session. */
export function findReadyBundleByUrl(
  session: DocsAiSession,
  url: string,
): { sourceId: string; bundle: DocsAiBundle } | null {
  const trimmed = (url || "").trim();
  if (!trimmed || looksLikePdfUrl(trimmed)) return null;
  // Prefer the map key (what sidebar / activeSourceId use), not bun.sourceId alone.
  for (const [mapKey, bun] of Object.entries(session.bundlesBySourceId || {})) {
    if (!bun || bun.status !== "ready") continue;
    if (bun.pageUrl && docsAiUrlsMatch(bun.pageUrl, trimmed)) {
      return { sourceId: mapKey, bundle: bun };
    }
  }
  for (const s of session.selected) {
    if (!docsAiUrlsMatch(s.finalUrl || s.pageUrl || "", trimmed)) continue;
    const bun = session.bundlesBySourceId?.[s.id];
    if (bun?.status === "ready") return { sourceId: s.id, bundle: bun };
  }
  return null;
}

/**
 * Switch into an existing ready Bundle for `url`, ensuring it appears in the
 * Bundles sidebar (Selected ∪ bundles map).
 */
export function focusReadyBundleByUrl(
  session: DocsAiSession,
  url: string,
): DocsAiSession | null {
  const ready = findReadyBundleByUrl(session, url);
  if (!ready) return null;
  const bun = session.bundlesBySourceId[ready.sourceId] || ready.bundle;
  const pageUrl = bun.pageUrl || url;
  let selected = session.selected;
  if (!selected.some((s) => s.id === ready.sourceId)) {
    selected = sortDocsAiSelected([
      ...selected,
      {
        id: ready.sourceId,
        kind: guessKindFromUrl(pageUrl),
        title: bun.title || titleFromUrl(pageUrl),
        pageUrl,
        finalUrl: pageUrl,
        origin: "url",
        score: 0,
      },
    ]);
  }
  return {
    ...session,
    stage: "read",
    selected,
    activeSourceId: ready.sourceId,
    // Keep map entry keyed by the id we activate.
    bundlesBySourceId: {
      ...session.bundlesBySourceId,
      [ready.sourceId]: { ...bun, sourceId: ready.sourceId },
    },
  };
}

export function titleFromUrl(url: string): string {
  try {
    const u = new URL(url);
    const path = u.pathname.replace(/\/+$/, "");
    const last = path.split("/").filter(Boolean).pop();
    if (last) {
      try {
        return decodeURIComponent(last).replace(/[-_]+/g, " ");
      } catch {
        return last;
      }
    }
    return u.hostname;
  } catch {
    return url.slice(0, 64);
  }
}

const TRAVERSE_ASSET_EXT =
  /\.(css|js|mjs|cjs|map|json|xml|rss|atom|woff2?|ttf|otf|eot|png|jpe?g|gif|webp|svg|ico|mp4|webm|mp3|wav|zip|gz|tgz)(?:$|\?)/i;

/** Client-side guard: never surface stylesheet/asset URLs as Traverse candidates. */
export function isTraverseAssetUrl(url: string): boolean {
  const lower = url.toLowerCase();
  let path = lower;
  try {
    path = new URL(url).pathname.toLowerCase();
  } catch {
    /* keep lower */
  }
  if (TRAVERSE_ASSET_EXT.test(path)) return true;
  if (
    /\/(stable\/css|modules\/system\/css|components\/.*\.css|\.module\.css)/i.test(
      lower,
    )
  ) {
    return true;
  }
  if (/\/themes\/.*\.(css|js)(?:$|\?)/i.test(lower)) return true;
  if (/\/node\/\d+$/i.test(path) && !/[a-z]{3,}/i.test(titleFromUrl(url))) {
    return true;
  }
  return false;
}

function kindSortRank(kind: DocsAiSourceKind): number {
  if (kind === "pdf") return 3;
  if (kind === "document") return 2;
  return 1;
}

export function sortDocsAiCandidates(
  candidates: DocsAiSource[],
): DocsAiSource[] {
  return [...candidates].sort((a, b) => {
    const scoreDiff = (b.score ?? 0) - (a.score ?? 0);
    if (scoreDiff !== 0) return scoreDiff;
    const kindDiff = kindSortRank(b.kind) - kindSortRank(a.kind);
    if (kindDiff !== 0) return kindDiff;
    return b.title.length - a.title.length;
  });
}

/** Selected pane: PDFs/documents pin to the top; then by score. */
export function sortDocsAiSelected(sources: DocsAiSource[]): DocsAiSource[] {
  return [...sources].sort((a, b) => {
    const kindDiff = kindSortRank(b.kind) - kindSortRank(a.kind);
    if (kindDiff !== 0) return kindDiff;
    return (b.score ?? 0) - (a.score ?? 0);
  });
}

/** Normalize a pasted Hunt URL (`https://` if missing). Null if empty/invalid. */
export function normalizeDocsAiInputUrl(url: string): string | null {
  const trimmed = (url || "").trim();
  if (!trimmed) return null;
  let normalized = trimmed;
  if (!/^https?:\/\//i.test(normalized)) {
    normalized = `https://${normalized}`;
  }
  try {
    new URL(normalized);
  } catch {
    return null;
  }
  return normalized;
}

/** True when Selected already has this webpage/PDF URL (host+path match). */
export function selectedHasUrl(
  session: DocsAiSession,
  url: string,
): boolean {
  const trimmed = (url || "").trim();
  if (!trimmed) return false;
  return session.selected.some((s) =>
    docsAiUrlsMatch(s.finalUrl || s.pageUrl || "", trimmed),
  );
}

/** Move source from candidates → selected (or no-op if already selected). */
export function selectSource(
  session: DocsAiSession,
  sourceId: string,
): DocsAiSession {
  const fromCand = session.candidates.find((c) => c.id === sourceId);
  if (!fromCand) return session;
  if (session.selected.some((s) => s.id === sourceId)) {
    return {
      ...session,
      candidates: session.candidates.filter((c) => c.id !== sourceId),
    };
  }
  const candUrl = fromCand.finalUrl || fromCand.pageUrl || "";
  const dupByUrl = Boolean(candUrl) && selectedHasUrl(session, candUrl);
  if (dupByUrl) {
    return {
      ...session,
      candidates: session.candidates.filter((c) => c.id !== sourceId),
    };
  }
  return {
    ...session,
    candidates: session.candidates.filter((c) => c.id !== sourceId),
    selected: sortDocsAiSelected([...session.selected, fromCand]),
    seenUrls: rememberSeenUrls(session, [
      fromCand.finalUrl,
      fromCand.pageUrl,
    ]).seenUrls,
  };
}

/**
 * Outcome of moving a candidate into Selected.
 * `duplicate` = same URL already staged (candidate is dropped, not re-added).
 */
export function selectSourceResult(
  session: DocsAiSession,
  sourceId: string,
): { session: DocsAiSession; outcome: "moved" | "duplicate" | "missing" } {
  const fromCand = session.candidates.find((c) => c.id === sourceId);
  if (!fromCand) return { session, outcome: "missing" };
  const candUrl = fromCand.finalUrl || fromCand.pageUrl || "";
  const wasDup =
    session.selected.some((s) => s.id === sourceId) ||
    (Boolean(candUrl) && selectedHasUrl(session, candUrl));
  const next = selectSource(session, sourceId);
  if (wasDup) return { session: next, outcome: "duplicate" };
  return { session: next, outcome: "moved" };
}

export function removeFromCandidates(
  session: DocsAiSession,
  sourceId: string,
): DocsAiSession {
  return {
    ...session,
    candidates: session.candidates.filter((c) => c.id !== sourceId),
  };
}

export function removeFromSelected(
  session: DocsAiSession,
  sourceId: string,
): DocsAiSession {
  const { [sourceId]: _removed, ...restBundles } = session.bundlesBySourceId;
  void _removed;
  return {
    ...session,
    selected: session.selected.filter((c) => c.id !== sourceId),
    bundlesBySourceId: restBundles,
    activeSourceId:
      session.activeSourceId === sourceId ? null : session.activeSourceId,
  };
}

export function moveSelectedToCandidates(
  session: DocsAiSession,
  sourceId: string,
): DocsAiSession {
  const item = session.selected.find((s) => s.id === sourceId);
  if (!item) return session;
  const next = removeFromSelected(session, sourceId);
  if (next.candidates.some((c) => c.id === sourceId)) return next;
  return { ...next, candidates: [item, ...next.candidates] };
}

export function mergeCandidates(
  session: DocsAiSession,
  incoming: DocsAiSource[],
): DocsAiSession {
  const filtered = incoming.filter(
    (src) =>
      !isTraverseAssetUrl(src.finalUrl || src.pageUrl || "") &&
      !(src.title.startsWith("http://") || src.title.startsWith("https://")),
  );
  const seen = new Set<string>();
  for (const s of [...session.selected, ...session.candidates]) {
    const key = (s.finalUrl || s.pageUrl || s.uploadFileId || s.id).toLowerCase();
    seen.add(key);
  }
  const added: DocsAiSource[] = [];
  for (const src of filtered) {
    const key = (src.finalUrl || src.pageUrl || src.uploadFileId || src.id).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    added.push(src);
  }
  if (!added.length) return session;
  return {
    ...session,
    candidates: sortDocsAiCandidates([...session.candidates, ...added]),
  };
}

/** Replace hunt candidates from a fresh Traverse (drops stale/noisy prior results). */
export function replaceTraverseCandidates(
  session: DocsAiSession,
  incoming: DocsAiSource[],
): DocsAiSession {
  const filtered = incoming.filter(
    (src) =>
      !isTraverseAssetUrl(src.finalUrl || src.pageUrl || "") &&
      !(src.title.startsWith("http://") || src.title.startsWith("https://")),
  );
  // Only block Selected — do NOT use historical seenUrls, or a second Traverse /
  // Reset+Traverse toasts "Added N" while Candidates stays empty.
  const blocked = new Set(
    session.selected.map(sourceUrlKey).map(normalizeUrlKey).filter(Boolean),
  );
  const fresh = filtered.filter((src) => {
    const key = sourceUrlKey(src);
    return key && !blocked.has(key);
  });
  return {
    ...session,
    candidates: sortDocsAiCandidates(fresh),
  };
}

/**
 * Selected webpage URLs not yet Re-Rolled (expanded).
 * Skips already-expanded seeds so repeat clicks don't re-fetch the same pages.
 */
export function rerollFrontierUrls(session: DocsAiSession): string[] {
  const expanded = new Set(session.expandedUrls.map(normalizeUrlKey));
  const fresh: string[] = [];
  const seen = new Set<string>();
  for (const s of session.selected) {
    if (isDocumentKind(s.kind)) continue;
    const url = (s.finalUrl || s.pageUrl || "").trim();
    if (!url || !/^https?:\/\//i.test(url)) continue;
    const key = normalizeUrlKey(url);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    if (expanded.has(key)) continue;
    fresh.push(url);
  }
  return fresh;
}

/** Apply Re-Roll: replace Candidates with leads from Selected (dedupe vs Selected only). */
export function applyRerollCandidates(
  session: DocsAiSession,
  incoming: DocsAiSource[],
  seedsOk: string[],
): DocsAiSession {
  const expanded = new Set(session.expandedUrls.map(normalizeUrlKey));
  for (const u of seedsOk) {
    const key = normalizeUrlKey(u);
    if (key) expanded.add(key);
  }
  // Only block Selected + seeds — do NOT use historical seenUrls/old candidates,
  // or Re-Roll returns empty after the first Traverse.
  const blocked = new Set(
    [...session.selected.map(sourceUrlKey), ...seedsOk]
      .map(normalizeUrlKey)
      .filter(Boolean),
  );
  const filtered = incoming.filter((src) => {
    if (isTraverseAssetUrl(src.finalUrl || src.pageUrl || "")) return false;
    if (src.title.startsWith("http://") || src.title.startsWith("https://")) {
      return false;
    }
    const key = sourceUrlKey(src);
    return Boolean(key && !blocked.has(key));
  });
  const withSeen = rememberSeenUrls(session, [
    ...seedsOk,
    ...filtered.map((s) => s.finalUrl || s.pageUrl),
  ]);
  return {
    ...withSeen,
    expandedUrls: [...expanded].slice(0, 400),
    candidates: sortDocsAiCandidates(filtered),
  };
}

export function addManualUrl(
  session: DocsAiSession,
  url: string,
): DocsAiSession {
  const normalized = normalizeDocsAiInputUrl(url);
  if (!normalized) return session;
  if (selectedHasUrl(session, normalized)) return session;
  const kind = guessKindFromUrl(normalized);
  const src: DocsAiSource = {
    id: nid("src"),
    kind,
    title: titleFromUrl(normalized),
    pageUrl: normalized,
    finalUrl: normalized,
    origin: "url",
    score: 50,
  };
  return {
    ...session,
    selected: sortDocsAiSelected([...session.selected, src]),
    candidates: session.candidates.filter(
      (c) =>
        !docsAiUrlsMatch(c.finalUrl || c.pageUrl || "", normalized),
    ),
    activeSourceId: session.activeSourceId || src.id,
  };
}

export function addUploadToSelected(
  session: DocsAiSession,
  opts: {
    uploadFileId: string;
    filename: string;
    kind?: "pdf" | "document";
  },
): DocsAiSession {
  if (session.selected.some((s) => s.uploadFileId === opts.uploadFileId)) {
    return session;
  }
  const src: DocsAiSource = {
    id: nid("src"),
    kind: opts.kind || "pdf",
    title: opts.filename.replace(/\.[^.]+$/, "") || opts.filename,
    uploadFileId: opts.uploadFileId,
    uploadFilename: opts.filename,
    origin: "upload",
    score: 100,
  };
  return {
    ...session,
    selected: sortDocsAiSelected([...session.selected, src]),
  };
}

export type DocsAiTraverseCandidate = {
  url: string;
  finalUrl?: string | null;
  title: string;
  kind: DocsAiSourceKind;
  score: number;
  chrome?: boolean;
  hub?: boolean;
  snippet?: string;
  published?: string;
};

/** Dedupe Traverse API lead rows by URL, keeping the highest score. */
export function mergeTraverseApiLeads(
  rows: DocsAiTraverseCandidate[],
): DocsAiTraverseCandidate[] {
  const byKey = new Map<string, DocsAiTraverseCandidate>();
  for (const row of rows) {
    const key = normalizeUrlKey(row.finalUrl || row.url);
    if (!key) continue;
    const prev = byKey.get(key);
    if (!prev || (row.score ?? 0) > (prev.score ?? 0)) {
      byKey.set(key, row);
    }
  }
  return [...byKey.values()].sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
}

export function candidatesFromTraverseApi(
  items: DocsAiTraverseCandidate[],
): DocsAiSource[] {
  return items
    .filter((item) => !isTraverseAssetUrl(item.finalUrl || item.url))
    .map((item) => ({
      id: nid("src"),
      kind: item.kind,
      title: item.title || titleFromUrl(item.url),
      pageUrl: item.url,
      finalUrl: item.finalUrl || item.url,
      origin: "traverse" as const,
      score: item.score,
      chrome: item.chrome,
      hub: item.hub,
      snippet: item.snippet,
      published: item.published,
    }))
    .filter(
      (src) =>
        !src.title.startsWith("http://") && !src.title.startsWith("https://"),
    );
}

/** Map AI recommend API hits into Candidate sources. */
export function candidatesFromRecommendApi(
  items: DocsAiTraverseCandidate[],
): DocsAiSource[] {
  return items
    .filter((item) => !isTraverseAssetUrl(item.finalUrl || item.url))
    .map((item) => ({
      id: nid("src"),
      kind: item.kind === "pdf" ? ("pdf" as const) : ("webpage" as const),
      title: item.title || titleFromUrl(item.url),
      pageUrl: item.url,
      finalUrl: item.finalUrl || item.url,
      origin: "ai" as const,
      score: item.score,
      chrome: item.chrome,
      hub: item.hub,
      snippet: item.snippet,
      published: item.published,
    }))
    .filter(
      (src) =>
        !src.title.startsWith("http://") && !src.title.startsWith("https://"),
    );
}

export type DocsAiLibraryEntry = {
  id: string;
  title: string;
  pageUrl: string | null;
  bundle: DocsAiBundle;
  createdAt: string;
  sourceDocsTabId?: string | null;
  /** Shared library folder id (workspace snapshot). */
  folderId?: string | null;
  /** Starred for quick filter (Drive-like). */
  starred?: boolean;
  /**
   * Multimodal kind for Drive / Research AI chrome.
   * Ask always uses extracted text (OCR / transcript / plain).
   */
  mediaKind?: DocsAiSourceKind;
  /** Project upload (Sources Drive / + → Upload). Native PDF viewer uses this. */
  uploadFileId?: string | null;
  uploadFilename?: string | null;
};

/** Bibliographic fields stored on a Bundle (HTML meta / PDF / Crossref). */
export function citationFieldsFromLibraryEntry(
  entry: DocsAiLibraryEntry | null | undefined,
): {
  title?: string;
  authors?: string | null;
  year?: string | null;
  siteName?: string | null;
  url?: string | null;
} {
  if (!entry) return {};
  const bun = entry.bundle;
  const meta = bun?.citation;
  const updated = bun?.updatedLabel || "";
  const yearFromLabel = /\b((?:19|20)\d{2})\b/.exec(updated)?.[1] || null;
  return {
    title: (meta?.title || bun?.title || entry.title || "").trim() || undefined,
    authors: (meta?.authors || "").trim() || null,
    year: (meta?.year || yearFromLabel || "").trim() || null,
    siteName: (meta?.siteName || "").trim() || null,
    url: (meta?.url || entry.pageUrl || bun?.pageUrl || "").trim() || null,
  };
}

/** Hydrate a Bundles (read) session from library entries (e.g. one Search AI folder). */
export function docsAiSessionFromLibraryEntries(
  sourceDocsTabId: string,
  entries: DocsAiLibraryEntry[],
  focusEntryId?: string | null,
): DocsAiSession {
  const selected: DocsAiSource[] = [];
  const bundlesBySourceId: Record<string, DocsAiBundle> = {};
  for (const entry of entries) {
    const { source, bundle } = libraryEntryAsReadSource(entry);
    selected.push(source);
    bundlesBySourceId[source.id] = bundle;
  }
  const focus =
    focusEntryId && entries.some((e) => e.id === focusEntryId)
      ? `lib-${focusEntryId}`
      : selected[0]?.id || null;
  return {
    ...emptyDocsAiSession(sourceDocsTabId, { stage: "read" }),
    stage: "read",
    selected,
    bundlesBySourceId,
    activeSourceId: focus,
  };
}

/** Reset only the left Candidates pane; Selected + completed bundles remain. */
export function resetCandidatesOnly(
  session: DocsAiSession,
): DocsAiSession {
  return {
    ...session,
    stage: "hunt",
    candidates: [],
    // Drop hunt memory so a fresh Traverse can refill Candidates.
    seenUrls: [],
    activeSourceId: null,
    bundlingProgress: null,
  };
}

/** Reset only the right Selected pane; completed Bundles stay (Back to Bundles). */
export function resetSelectedOnly(
  session: DocsAiSession,
): DocsAiSession {
  return {
    ...session,
    stage: "hunt",
    selected: [],
    activeSourceId: null,
    seedHistory: [],
    seenUrls: [],
    expandedUrls: [],
    bundlingProgress: null,
    // Keep bundlesBySourceId + uniqueness so prior Bundles remain viewable.
  };
}

/** Sources to list in the Bundle reader sidebar (Selected ∪ already-bundled). */
export function readStageSources(session: DocsAiSession): DocsAiSource[] {
  const byId = new Map<string, DocsAiSource>();
  for (const s of session.selected) {
    byId.set(s.id, s);
  }
  for (const [id, bun] of Object.entries(session.bundlesBySourceId || {})) {
    if (byId.has(id)) continue;
    const url = bun.pageUrl || null;
    const kind: DocsAiSourceKind =
      looksLikePdfUrl(url) ||
      (bun.status === "skipped" &&
        typeof bun.error === "string" &&
        /pdf/i.test(bun.error))
        ? "pdf"
        : "webpage";
    byId.set(id, {
      id,
      kind,
      title: bun.title || "Bundle",
      pageUrl: url,
      finalUrl: url,
      origin: "url",
      score: 0,
    });
  }
  return sortDocsAiSelected([...byId.values()]).filter((s) => {
    const bun = session.bundlesBySourceId?.[s.id];
    if (!bun) return true;
    return docsAiBundleIsUsable(bun, {
      isPdf:
        s.kind === "pdf" ||
        looksLikePdfUrl(s.finalUrl || s.pageUrl || bun.pageUrl),
    });
  });
}

export function sessionHasBundles(session: DocsAiSession): boolean {
  return Object.values(session.bundlesBySourceId || {}).some(
    (b) => b && (b.status === "ready" || b.status === "skipped" || b.status === "error"),
  );
}

/** Drop session Bundles only (Selected / Candidates unchanged). */
export function clearSessionBundles(session: DocsAiSession): DocsAiSession {
  return {
    ...session,
    bundlesBySourceId: {},
    stage: session.stage === "read" ? "hunt" : session.stage,
    activeSourceId: null,
    bundlingProgress: null,
  };
}

/** Selected sources that do not yet have a session Bundle. */
export function unbundledSelectedSources(
  session: DocsAiSession,
): DocsAiSource[] {
  return session.selected.filter((s) => !sourceHasBundle(session, s.id));
}

export function sourceHasBundle(
  session: DocsAiSession,
  sourceId: string,
): boolean {
  const b = session.bundlesBySourceId?.[sourceId];
  return Boolean(b && (b.status === "ready" || b.status === "skipped" || b.status === "error" || b.status === "pending"));
}

/** Clear hunt/select state; completed library bundles live on the snapshot separately. */
export function resetHuntSession(session: DocsAiSession): DocsAiSession {
  return {
    ...session,
    stage: "hunt",
    candidates: [],
    selected: [],
    bundlesBySourceId: {},
    activeSourceId: null,
    seedHistory: [],
    seenUrls: [],
    expandedUrls: [],
    bundlingProgress: null,
    uniqueness: emptyDocsAiUniqueness(),
  };
}

export function libraryEntriesFromBundles(
  bundles: DocsAiBundle[],
  sourceDocsTabId: string,
): DocsAiLibraryEntry[] {
  const now = new Date().toISOString();
  return bundles
    .filter((b) =>
      docsAiBundleIsUsable(b, { isPdf: looksLikePdfUrl(b.pageUrl) }),
    )
    .map((b) => ({
      id: b.id,
      title: b.title,
      pageUrl: b.pageUrl,
      bundle: b,
      createdAt: now,
      sourceDocsTabId,
    }));
}

/** Library row by entry id or nested bundle id (Hunt live rows often file the latter). */
export function findDocsAiLibraryEntry(
  library: DocsAiLibraryEntry[] | undefined,
  id: string | null | undefined,
): DocsAiLibraryEntry | undefined {
  if (!id || !library?.length) return undefined;
  return library.find((e) => e.id === id || e.bundle?.id === id);
}

/**
 * Focus a library Bundle for in-pane reading without wiping Collect state.
 */
export function focusLibraryEntryInSession(
  session: DocsAiSession,
  entry: DocsAiLibraryEntry,
): DocsAiSession {
  const { source, bundle } = libraryEntryAsReadSource(entry);
  const selected = session.selected.some((s) => s.id === source.id)
    ? session.selected
    : sortDocsAiSelected([...session.selected, source]);
  return {
    ...session,
    contentPane: "read",
    stage: "read",
    selected,
    bundlesBySourceId: {
      ...session.bundlesBySourceId,
      [source.id]: bundle,
    },
    activeSourceId: source.id,
    bundlingProgress: null,
  };
}

/** File a project upload into a Sources folder (same entry Research AI can preview). */
export function libraryEntryFromProjectUpload(opts: {
  uploadId: string;
  filename: string;
  kind: "pdf" | "csv" | "image";
  folderId: string | null;
}): DocsAiLibraryEntry {
  const id = nid("lib");
  const title =
    opts.filename.replace(/\.[^.]+$/, "").trim() || opts.filename || "Upload";
  const mediaKind: DocsAiSourceKind =
    opts.kind === "pdf" ? "pdf" : opts.kind === "image" ? "image" : "document";
  return {
    id,
    title,
    pageUrl: null,
    createdAt: new Date().toISOString(),
    folderId: opts.folderId,
    mediaKind,
    uploadFileId: opts.uploadId,
    uploadFilename: opts.filename,
    bundle: {
      id,
      sourceId: `lib-${id}`,
      title,
      pageUrl: null,
      blocks: [],
      status: "ready",
    },
  };
}

/** Copy a Bundle into another Drive folder (same URL may live in two folders). */
export function cloneLibraryEntryToFolder(
  entry: DocsAiLibraryEntry,
  folderId: string,
): DocsAiLibraryEntry {
  const id = nid("lib");
  return {
    ...entry,
    id,
    folderId,
    createdAt: new Date().toISOString(),
    starred: false,
    bundle: {
      ...entry.bundle,
      id,
      sourceId: `lib-${id}`,
    },
  };
}

/** Duplicate selected Bundles into `folderId`; skip if that folder already has the URL. */
export function copyLibraryEntriesToFolder(
  library: DocsAiLibraryEntry[],
  ids: string[],
  folderId: string,
): { library: DocsAiLibraryEntry[]; copied: number; skipped: number } {
  const byId = new Map(library.map((e) => [e.id, e]));
  const destUrls = new Set(
    library
      .filter((e) => e.folderId === folderId)
      .map((e) => normalizeUrlKey(e.pageUrl || ""))
      .filter(Boolean),
  );
  const clones: DocsAiLibraryEntry[] = [];
  let skipped = 0;
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) continue;
    seen.add(id);
    const e = byId.get(id);
    if (!e) {
      skipped += 1;
      continue;
    }
    if (e.folderId === folderId) {
      skipped += 1;
      continue;
    }
    const uk = normalizeUrlKey(e.pageUrl || "");
    if (uk && destUrls.has(uk)) {
      skipped += 1;
      continue;
    }
    const clone = cloneLibraryEntryToFolder(e, folderId);
    clones.push(clone);
    if (uk) destUrls.add(uk);
  }
  return {
    library: clones.length ? [...library, ...clones] : library,
    copied: clones.length,
    skipped,
  };
}

/** Relocate selected Bundles into `folderId`. */
export function moveLibraryEntriesToFolder(
  library: DocsAiLibraryEntry[],
  ids: string[],
  folderId: string,
): { library: DocsAiLibraryEntry[]; moved: number; skipped: number } {
  const set = new Set(ids);
  let moved = 0;
  let skipped = 0;
  const next = library.map((e) => {
    if (!set.has(e.id)) return e;
    if (e.folderId === folderId) {
      skipped += 1;
      return e;
    }
    moved += 1;
    return { ...e, folderId };
  });
  return { library: next, moved, skipped };
}

export function mergeDocsAiLibrary(
  existing: DocsAiLibraryEntry[] | undefined,
  incoming: DocsAiLibraryEntry[],
): DocsAiLibraryEntry[] {
  const byId = new Map<string, DocsAiLibraryEntry>();
  /** Per-folder URL uniqueness — same URL may exist under different folders. */
  const idByFolderUrl = new Map<string, string>();
  for (const e of existing || []) {
    if (!docsAiLibraryEntryIsUsable(e)) continue;
    byId.set(e.id, e);
    const key = normalizeUrlKey(e.pageUrl || "");
    if (key) idByFolderUrl.set(`${e.folderId || ""}::${key}`, e.id);
  }
  for (const e of incoming) {
    if (!docsAiLibraryEntryIsUsable(e)) continue;
    const key = normalizeUrlKey(e.pageUrl || "");
    if (key) {
      const folderKey = `${e.folderId || ""}::${key}`;
      const prevId = idByFolderUrl.get(folderKey);
      if (prevId && prevId !== e.id) byId.delete(prevId);
      idByFolderUrl.set(folderKey, e.id);
    }
    const prev = byId.get(e.id);
    byId.set(e.id, {
      ...e,
      // Keep original library timestamp when updating an existing entry (e.g. rename).
      createdAt: prev?.createdAt || e.createdAt,
      starred: typeof e.starred === "boolean" ? e.starred : prev?.starred,
      // Existing rows stay put. Hunt/rename merges must not relocate a file
      // into the folder that happens to be focused (Moves use onLibraryChange).
      folderId: prev ? prev.folderId ?? null : e.folderId ?? null,
    });
  }
  return Array.from(byId.values()).sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );
}

/** File new Bundles into `fallbackFolderId`; never move a row that already exists. */
export function mergeDocsAiLibraryIntoFolder(
  existing: DocsAiLibraryEntry[] | undefined,
  incoming: DocsAiLibraryEntry[],
  fallbackFolderId: string | null,
): DocsAiLibraryEntry[] {
  const have = new Set((existing || []).map((e) => e.id));
  return mergeDocsAiLibrary(
    existing,
    incoming.map((e) =>
      have.has(e.id)
        ? e
        : { ...e, folderId: e.folderId || fallbackFolderId },
    ),
  );
}
