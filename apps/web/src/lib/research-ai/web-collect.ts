/**
 * Research AI Web Search —
 * Discover + traverse cheap hits → pick in chat → Bundle/brief only
 * what the user admits into Sources.
 */

import {
  docsAiBundleAskText,
  docsAiBundleIsUsable,
  looksLikePdfUrl,
  titleFromUrl,
  type DocsAiBundle,
  type DocsAiLibraryEntry,
  type DocsAiSource,
} from "@/lib/docs-ai";
import {
  docsAiBundleSources,
  docsAiRecommend,
  docsAiTraverseSeed,
} from "@/lib/docs-ai-collect";
import {
  cleanCandidateSnippet,
  stripMarkdownBold,
  type ResearchCandidate,
  type ResearchSourceCard,
} from "./types";
import { researchLabelFromQuestion } from "@/lib/research-ai/types";

export type ResearchWebCollectPhase =
  | "planning"
  | "searching"
  | "traversing"
  | "bundling"
  | "answering"
  | "merging"
  | "ready"
  | "error";

export type ResearchFacetStatus =
  | "pending"
  | "searching"
  | "traversing"
  | "answering"
  | "done"
  | "error";

export type ResearchFacetProgress = {
  id: string;
  query: string;
  rationale?: string;
  hard?: boolean;
  status: ResearchFacetStatus;
  detail?: string;
};

export type ResearchFacetFinding = {
  query: string;
  sources: ResearchSourceCard[];
};

/** Search pool per ask (ranked; user picks before Bundle). */
const DISCOVER_COUNT = 12;
/** First pick deck / Find More page size. */
const PICK_CAP = 12;
export const FIND_MORE_CAP = 12;
/** After the user selects, how many URLs to Bundle in one commit. */
const BUNDLE_CAP = 12;
/** Keep this many good Bundles when ranking an existing library (From Bundles). */
const LIBRARY_KEEP = 10;
/** LLM paragraph cards — selected set, capped. */
const STARTER_MAX = 8;
const MERGED_CAP = 36;
const MAP_TEXT_CAP = 40_000;
/** Close-reading Ask can send the full AskSourceIn budget. */
const FOCUS_TEXT_CAP = 80_000;
const BRIEF_CONCURRENCY = 2;
const MAX_FACETS = 8;

function libraryEntriesFromResearchBundles(
  bundles: DocsAiBundle[],
  sourceDocsTabId: string,
  folderId: string,
): DocsAiLibraryEntry[] {
  const now = new Date().toISOString();
  return bundles
    .filter((b) =>
      docsAiBundleIsUsable(b, { isPdf: looksLikePdfUrl(b.pageUrl) }),
    )
    .map((b) => {
      const pdf = looksLikePdfUrl(b.pageUrl);
      return {
        id: b.id,
        title: b.title,
        pageUrl: b.pageUrl,
        bundle: b,
        createdAt: now,
        sourceDocsTabId,
        folderId,
        mediaKind: pdf ? ("pdf" as const) : undefined,
      };
    });
}

function mergeSources(
  primary: DocsAiSource[],
  extra: DocsAiSource[],
  cap: number,
): DocsAiSource[] {
  const seen = new Set<string>();
  const all: DocsAiSource[] = [];
  for (const s of [...primary, ...extra]) {
    const key = (s.finalUrl || s.pageUrl || "").toLowerCase().replace(/\/$/, "");
    if (!key || seen.has(key)) continue;
    seen.add(key);
    all.push(s);
  }
  all.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  return all.slice(0, cap);
}

function urlKey(url: string): string {
  return (url || "").trim().toLowerCase().replace(/\/$/, "");
}

function excludeKeySet(urls?: string[]): Set<string> {
  return new Set((urls || []).map(urlKey).filter(Boolean));
}

function filterExcluded(
  sources: DocsAiSource[],
  skip: Set<string>,
): DocsAiSource[] {
  if (!skip.size) return sources;
  return sources.filter((s) => {
    const key = urlKey(s.finalUrl || s.pageUrl || "");
    return Boolean(key) && !skip.has(key);
  });
}

export function docsSourcesToCandidates(
  sources: DocsAiSource[],
  extra?: { parentUrl?: string; origin?: string },
): ResearchCandidate[] {
  const out: ResearchCandidate[] = [];
  const seen = new Set<string>();
  for (const s of sources) {
    const url = (s.finalUrl || s.pageUrl || "").trim();
    const key = urlKey(url);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({
      id: s.id || `cand-${out.length + 1}`,
      title: (s.title || titleFromUrl(url) || url).slice(0, 300),
      url,
      kind: s.kind === "pdf" ? "pdf" : "webpage",
      origin: extra?.origin || s.origin,
      parentUrl: extra?.parentUrl,
      snippet: cleanCandidateSnippet(s.snippet, 400) || undefined,
      published: s.published,
      score: s.score,
    });
  }
  return out;
}

/** Splice Traverse leads immediately after the seed (and its existing children). */
export function insertCandidatesAfterParent(
  candidates: ResearchCandidate[],
  parentUrl: string,
  fresh: ResearchCandidate[],
  cap = MERGED_CAP,
): ResearchCandidate[] {
  if (!fresh.length) return candidates;
  const key = urlKey(parentUrl);
  let at = candidates.findIndex((c) => urlKey(c.url) === key);
  if (at < 0) {
    return [...candidates, ...fresh].slice(0, cap);
  }
  at += 1;
  while (
    at < candidates.length &&
    urlKey(candidates[at]?.parentUrl || "") === key
  ) {
    at += 1;
  }
  return [...candidates.slice(0, at), ...fresh, ...candidates.slice(at)].slice(
    0,
    cap,
  );
}

export function candidateToDocsSource(c: ResearchCandidate): DocsAiSource {
  return {
    id: c.id,
    kind: c.kind === "pdf" ? "pdf" : "webpage",
    title: c.title,
    pageUrl: c.url,
    finalUrl: c.url,
    origin: c.origin === "traverse" ? "traverse" : "ai",
    score: c.score,
    snippet: c.snippet,
    published: c.published,
  };
}

const DISCOVER_STOP = new Set([
  "the",
  "and",
  "for",
  "are",
  "was",
  "with",
  "from",
  "that",
  "this",
  "what",
  "when",
  "about",
  "find",
  "search",
  "research",
  "sources",
  "source",
  "official",
  "information",
  "please",
  "how",
  "why",
  "who",
  "any",
  "all",
  "can",
  "you",
  "your",
]);

function discoverTokens(question: string): string[] {
  return (question || "")
    .toLowerCase()
    .match(/[a-z0-9]{3,}/g)
    ?.filter((w) => !DISCOVER_STOP.has(w)) || [];
}

function tokenOverlap(blob: string, tokens: string[]): number {
  if (!tokens.length) return 0.35;
  const hay = blob.toLowerCase();
  let hits = 0;
  for (const t of tokens) {
    if (hay.includes(t)) hits += 1;
  }
  return hits / tokens.length;
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
}

function extractPlain(entry: DocsAiLibraryEntry): { collapsed: string; withBreaks: string } {
  const withBreaks = docsAiBundleAskText(entry.bundle, { includeFigures: false })
    .replace(/\[p\.\d+\]/g, " ")
    .trim();
  return {
    withBreaks,
    collapsed: withBreaks.replace(/\s+/g, " ").trim(),
  };
}

function richnessScore(text: string): number {
  const len = text.length;
  if (len < 280) return 0.06;
  if (len < 700) return 0.28;
  if (len < 1600) return 0.52;
  if (len < 4000) return 0.78;
  return 1;
}

function longParagraphBonus(text: string): number {
  const paras = text.split(/\n\n+/).filter((p) => p.replace(/\s+/g, " ").trim().length >= 280);
  return Math.min(0.18, paras.length * 0.04);
}

/**
 * Rank Bundled sources for discovery: on-topic, authoritative-looking, and
 * information-rich. Drops thin/off-topic pages when enough stronger ones exist.
 */
export function rankDiscoveryEntries(
  question: string,
  entries: DocsAiLibraryEntry[],
  keep = LIBRARY_KEEP,
): DocsAiLibraryEntry[] {
  const tokens = discoverTokens(question);
  const scored = entries.map((entry) => {
    const url = entry.pageUrl || entry.bundle?.pageUrl || "";
    const title = entry.title || entry.bundle?.title || "";
    const { collapsed: extract, withBreaks } = extractPlain(entry);
    const isPdf =
      entry.mediaKind === "pdf" || looksLikePdfUrl(url) || looksLikePdfUrl(title);
    const titleRel = tokenOverlap(`${title} ${url}`, tokens);
    const bodyRel = tokenOverlap(extract.slice(0, 8000), tokens);
    let rich = richnessScore(extract) + longParagraphBonus(withBreaks);
    if (isPdf && titleRel >= 0.4) rich = Math.max(rich, 0.55);
    const score = 0.4 * titleRel + 0.22 * bodyRel + 0.38 * Math.min(1, rich);
    return { entry, score, titleRel, extractLen: extract.length };
  });
  scored.sort((a, b) => b.score - a.score);
  const minKeep = Math.min(4, scored.length);
  const good = scored.filter(
    (row) => row.score >= 0.28 && (row.extractLen >= 280 || row.titleRel >= 0.45),
  );
  const pool = good.length >= minKeep ? good : scored.slice(0, Math.max(minKeep, good.length));
  const picked: DocsAiLibraryEntry[] = [];
  const hostN = new Map<string, number>();
  const deferred: DocsAiLibraryEntry[] = [];
  for (const row of pool) {
    const host = hostOf(row.entry.pageUrl || row.entry.bundle?.pageUrl || "") || "_";
    const n = hostN.get(host) || 0;
    if (n < 2) {
      picked.push(row.entry);
      hostN.set(host, n + 1);
    } else {
      deferred.push(row.entry);
    }
    if (picked.length >= keep) return picked;
  }
  for (const entry of deferred) {
    picked.push(entry);
    if (picked.length >= keep) break;
  }
  return picked;
}

async function planSubqueries(
  projectId: string,
  question: string,
): Promise<{
  facets: ResearchFacetProgress[];
  title?: string;
  keywords?: string[];
}> {
  try {
    const res = await fetch(`/api/projects/${projectId}/research-ai/plan`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: question.slice(0, 4000) }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      subqueries?: { query?: string; rationale?: string; hard?: boolean }[];
      intent?: string;
      title?: string;
      keywords?: unknown;
    };
    if (data.intent && data.intent !== "research") {
      return { facets: [], ...parsePlanLabel(data) };
    }
    const rows = Array.isArray(data.subqueries) ? data.subqueries : [];
    const facets: ResearchFacetProgress[] = [];
    for (let i = 0; i < rows.length && facets.length < MAX_FACETS; i++) {
      const q = String(rows[i]?.query || "").trim();
      if (q.length < 8) continue;
      facets.push({
        id: `facet-${i + 1}`,
        query: q.slice(0, 400),
        rationale: String(rows[i]?.rationale || "").trim() || undefined,
        hard: Boolean(rows[i]?.hard),
        status: "pending",
      });
    }
    if (facets.length >= 1) return { facets, ...parsePlanLabel(data) };
  } catch {
    /* fall through */
  }
  return { facets: localPlanFacets(question) };
}

function parsePlanLabel(data: {
  title?: string;
  keywords?: unknown;
}): { title?: string; keywords?: string[] } {
  const title = typeof data.title === "string" ? data.title.trim() : "";
  const keywords = Array.isArray(data.keywords)
    ? data.keywords
        .map((k) => (typeof k === "string" ? k.trim().toLowerCase() : ""))
        .filter((k) => k.length >= 3)
        .slice(0, 4)
    : [];
  return {
    title: title.length >= 3 && title.length <= 48 ? title : undefined,
    keywords: keywords.length ? keywords : undefined,
  };
}

/** One facet per distinct ask (1–8). Do not invent extra topic angles. */
export function localPlanFacets(question: string): ResearchFacetProgress[] {
  const q = question.trim().replace(/\s+/g, " ");
  const raw = q
    .split(
      /(?<=[?])\s+|(?<=\.)\s+(?=[A-Z])|\band then\b|\bafter that\b|;\s+|,\s+and what\b|\s+and\s+(?=why\b|how\b|what\b|when\b|where\b|who\b)|(?<=\S)\s+(?=\d+[.)]\s)|(?<=\S)\s+(?=[A-Za-z][.)]\s)/i,
    )
    .map((p) =>
      p
        .trim()
        .replace(/^[,.;]+/, "")
        .replace(/^\d+[.)]\s+/, "")
        .replace(/^[A-Za-z][.)]\s+/, "")
        .trim(),
    )
    .filter((p) => p.length >= 8);
  const parts = (raw.length ? raw : [q.slice(0, 400) || "Research this topic"]).slice(
    0,
    MAX_FACETS,
  );
  let hardLeft = 2;
  return parts.map((query, i) => {
    const hardCue =
      /\b(financ|grant|criteria|upgrade|feasib|policy|regulat)\b/i.test(query);
    const hard = hardCue && hardLeft > 0;
    if (hard) hardLeft -= 1;
    return {
      id: `facet-${i + 1}`,
      query: query.slice(0, 400),
      rationale: `Facet ${i + 1} from prompt`,
      hard,
      status: "pending" as const,
    };
  });
}

async function recommendForQuestion(
  question: string,
  count: number,
  opts?: {
    depth?: string;
    singleQuery?: boolean;
    preferGov?: boolean;
    preferPdfs?: boolean;
    projectId?: string;
  },
): Promise<{ sources: DocsAiSource[]; error?: string }> {
  return docsAiRecommend({
    topic: question,
    count,
    intent: "research",
    depth: opts?.depth,
    singleQuery: opts?.singleQuery,
    preferGov: opts?.preferGov,
    preferPdfs: opts?.preferPdfs,
    projectId: opts?.projectId,
  });
}

/** Deep first when marked hard; fall back to auto if that pass is empty. */
async function searchFacetSources(
  query: string,
  hard: boolean,
  filters?: { preferGov?: boolean; preferPdfs?: boolean; projectId?: string },
): Promise<{ sources: DocsAiSource[]; error?: string }> {
  const rec = await recommendForQuestion(query, DISCOVER_COUNT, {
    depth: hard ? "deep" : "auto",
    singleQuery: true,
    preferGov: filters?.preferGov,
    preferPdfs: filters?.preferPdfs,
    projectId: filters?.projectId,
  });
  if (rec.sources.length || !hard) return rec;
  return recommendForQuestion(query, DISCOVER_COUNT, {
    depth: "auto",
    singleQuery: true,
    preferGov: filters?.preferGov,
    preferPdfs: filters?.preferPdfs,
    projectId: filters?.projectId,
  });
}

async function traverseSeedForLeads(
  seedUrl: string,
  intent: string,
): Promise<{
  sources: DocsAiSource[];
  error?: string;
  emptyReason?: "no-links" | "fetch-failed";
  seedKind?: "pdf" | "webpage";
}> {
  return docsAiTraverseSeed({ seedUrl, intent });
}

async function bundleSources(
  items: DocsAiSource[],
): Promise<{ bundles: DocsAiBundle[]; error?: string }> {
  return docsAiBundleSources(items, { bundlePdfs: true });
}

function entryToMapPayload(e: DocsAiLibraryEntry, textCap = MAP_TEXT_CAP) {
  const body = docsAiBundleAskText(e.bundle, {
    includeFigures: true,
  }).trim();
  const payloadText = [e.title || e.bundle?.title || "", body]
    .filter(Boolean)
    .join("\n\n")
    .slice(0, textCap);
  return {
    bundleId: e.id,
    title: e.title || e.bundle?.title || "Bundle",
    url: e.pageUrl || e.bundle?.pageUrl || undefined,
    text: payloadText,
    mediaKind: e.mediaKind,
  };
}

function stripCiteMarkers(text: string): string {
  return text.replace(/\[\[\d+\]\]/g, "").replace(/[ \t]+\n/g, "\n").trim();
}

const FACILITY_NAME =
  /\b((?:[A-Z][A-Za-z.]+(?:\s+|$)){1,6}(?:Wastewater|Sanitation|Water|Utility)\s+(?:Authority|District|Agency|Plant|Facility|Department)?)/g;

function inferLeadFacility(text: string): string | undefined {
  const counts = new Map<string, number>();
  const blob = text || "";
  let m: RegExpExecArray | null;
  const re = new RegExp(FACILITY_NAME.source, "g");
  while ((m = re.exec(blob)) !== null) {
    const name = (m[1] || "").replace(/\s+/g, " ").trim();
    if (name.length < 8) continue;
    counts.set(name, (counts.get(name) || 0) + 1);
  }
  let best: string | undefined;
  let n = 0;
  for (const [k, v] of counts) {
    if (v > n) {
      n = v;
      best = k;
    }
  }
  return best;
}

function wantsNamedFacilityFollowup(question: string): boolean {
  return (
    /\b(a|an|one)\b.{0,100}\b(facility|plant)\b/i.test(question) &&
    /\b(that|the)\s+(facility|plant|upgrade|site)\b/i.test(question)
  );
}

function searchQueryForFacet(query: string, leadFacility?: string): string {
  let q = query.trim();
  if (
    leadFacility &&
    /\b(that|the|this)\s+(facility|plant|upgrade|site)\b/i.test(q) &&
    !q.toLowerCase().includes(leadFacility.toLowerCase())
  ) {
    q = `${leadFacility} ${q}`;
  }
  if (
    /\b(document|documentation|pdf|report|case study)\b/i.test(q) &&
    !/filetype:pdf|technical report/i.test(q)
  ) {
    q = `${q} (case study OR technical report OR filetype:pdf)`;
  }
  return q.slice(0, 400);
}

type AskPayloadSource = ReturnType<typeof entryToMapPayload>;

async function postAsk(opts: {
  projectId: string;
  question: string;
  style: "source_brief" | "source_qa";
  sources: AskPayloadSource[];
}): Promise<{
  answer: string;
  citations: {
    bundleId: string;
    n?: number;
    label: string;
    url?: string;
    quote?: string;
    page?: number;
  }[];
}> {
  if (!opts.sources.length) return { answer: "", citations: [] };
  try {
    const res = await fetch(
      `/api/projects/${opts.projectId}/research-ai/ask`,
      {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: opts.question.slice(0, 4000),
          mode: "general",
          style: opts.style,
          sources: opts.sources,
        }),
      },
    );
    const data = (await res.json().catch(() => ({}))) as {
      answer?: string;
      detail?: unknown;
      citations?: {
        bundleId: string;
        n?: number;
        label: string;
        url?: string;
        quote?: string;
        page?: number;
      }[];
    };
    if (!res.ok) {
      return { answer: formatAskError(data.detail, res.status), citations: [] };
    }
    const answer = typeof data.answer === "string" ? data.answer.trim() : "";
    const citations = Array.isArray(data.citations) ? data.citations : [];
    return { answer, citations };
  } catch {
    return {
      answer:
        "The ask request did not complete. Check that the API is running, then try again.",
      citations: [],
    };
  }
}

function formatAskError(detail: unknown, status: number): string {
  if (typeof detail === "string" && detail.trim()) return detail.trim();
  if (Array.isArray(detail) && detail.length) {
    const first = detail[0] as { loc?: unknown; msg?: string };
    const loc = Array.isArray(first?.loc) ? first.loc.join(".") : "";
    if (loc.includes("question")) {
      return "That follow-up was too long to send with the prior answer. Ask again.";
    }
    if (typeof first?.msg === "string" && first.msg.trim()) {
      return first.msg.trim();
    }
  }
  return `Ask failed (${status}). Try again in a moment.`;
}

async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (true) {
      const i = next;
      next += 1;
      if (i >= items.length) return;
      out[i] = await fn(items[i]!, i);
    }
  }
  const n = Math.min(Math.max(1, limit), items.length || 1);
  await Promise.all(Array.from({ length: n }, () => worker()));
  return out;
}

function fallbackBrief(entry: DocsAiLibraryEntry): string {
  const raw = docsAiBundleAskText(entry.bundle, { includeFigures: false })
    .replace(/\[p\.\d+\]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!raw) {
    return "This source was saved but has little extractable text yet — open it to read.";
  }
  return raw.length > 420 ? `${raw.slice(0, 417).trim()}…` : raw;
}

function cardFromEntry(
  entry: DocsAiLibraryEntry,
  summary: string,
): ResearchSourceCard {
  return {
    bundleId: entry.id,
    title: entry.title || entry.bundle?.title || "Source",
    url: entry.pageUrl || entry.bundle?.pageUrl || undefined,
    mediaKind: entry.mediaKind,
    summary:
      stripMarkdownBold(stripCiteMarkers(summary)).trim() ||
      fallbackBrief(entry),
  };
}

/** Summarize the strongest sources for a starter pack (no inline cites). */
export async function briefStarterSources(opts: {
  projectId: string;
  question: string;
  entries: DocsAiLibraryEntry[];
  limit?: number;
  onProgress?: (done: number, total: number) => void;
}): Promise<ResearchSourceCard[]> {
  const cap = Math.max(1, opts.limit ?? STARTER_MAX);
  const toRead = opts.entries
    .filter((e) => entryToMapPayload(e).text.trim().length >= 12)
    .slice(0, cap);
  if (!toRead.length) {
    return opts.entries.slice(0, cap).map((e) =>
      cardFromEntry(e, fallbackBrief(e)),
    );
  }
  let finished = 0;
  const rows = await mapLimit(toRead, BRIEF_CONCURRENCY, async (entry) => {
    const payload = entryToMapPayload(entry);
    const note = await postAsk({
      projectId: opts.projectId,
      question: opts.question,
      style: "source_brief",
      sources: [payload],
    });
    finished += 1;
    opts.onProgress?.(finished, toRead.length);
    return cardFromEntry(entry, note.answer || fallbackBrief(entry));
  });
  return rows.filter((c) => c.summary.trim());
}

/** Close reading of one Bundle: page-split cites, section walkthrough. */
export async function askFocusedSource(opts: {
  projectId: string;
  question: string;
  entry: DocsAiLibraryEntry;
}): Promise<{
  answer: string;
  citations: {
    bundleId: string;
    n?: number;
    label: string;
    url?: string;
    quote?: string;
    page?: number;
  }[];
}> {
  const payload = entryToMapPayload(opts.entry, FOCUS_TEXT_CAP);
  const title = (opts.entry.title || opts.entry.bundle?.title || "").trim();
  const extractLen = payload.text
    .slice(title ? title.length : 0)
    .replace(/^\s+/, "")
    .trim().length;
  if (payload.text.trim().length < 12 || extractLen < 80) {
    return {
      answer:
        "This source does not have extractable text yet. Open it from Sources (title click) to check the preview, or re-add the PDF/page so it can be Bundled with selectable text. You do not need to restart the app.",
      citations: [],
    };
  }
  return postAsk({
    projectId: opts.projectId,
    question: opts.question,
    style: "source_qa",
    sources: [payload],
  });
}

/** Bundle a single URL into a library entry (Research AI “Add as Source”). */
export async function researchBundleUrl(opts: {
  url: string;
  folderId: string;
  sourceDocsTabId: string;
}): Promise<{ entry?: DocsAiLibraryEntry; error?: string }> {
  const url = opts.url.trim();
  if (!/^https?:\/\//i.test(url)) {
    return { error: "Need a full http(s) link" };
  }
  const kind = looksLikePdfUrl(url) ? ("pdf" as const) : ("webpage" as const);
  const source: DocsAiSource = {
    id: `src-${Math.random().toString(16).slice(2, 10)}`,
    kind,
    title: titleFromUrl(url) || url,
    pageUrl: url,
    finalUrl: url,
    origin: "url",
    score: 1,
  };
  const bun = await bundleSources([source]);
  if (bun.error || !bun.bundles.length) {
    return { error: bun.error || "Could not Bundle that link" };
  }
  const entries = libraryEntriesFromResearchBundles(
    bun.bundles,
    opts.sourceDocsTabId,
    opts.folderId,
  );
  const entry = entries[0];
  if (!entry) return { error: "Bundling returned no entry" };
  return { entry };
}

export function folderNameFromQuestion(question: string): string {
  return researchLabelFromQuestion(question).title;
}

/**
 * Discover only — no Traverse, no Bundle, no brief, no folder write.
 */
export async function researchWebDiscover(opts: {
  question: string;
  projectId: string;
  excludeUrls?: string[];
  cap?: number;
  preferGov?: boolean;
  preferPdfs?: boolean;
  effort?: "quick" | "standard" | "deep";
  onPhase?: (phase: ResearchWebCollectPhase, detail?: string) => void;
  onFacets?: (facets: ResearchFacetProgress[]) => void;
  onLabel?: (label: { title: string; keywords: string[] }) => void;
}): Promise<{
  sources: DocsAiSource[];
  facets?: ResearchFacetProgress[];
  error?: string;
}> {
  const skip = excludeKeySet(opts.excludeUrls);
  const isFollowOn = skip.size > 0;
  const effort =
    opts.effort === "quick" || opts.effort === "deep" ? opts.effort : "standard";
  const cap = Math.max(
    1,
    opts.cap ??
      (isFollowOn ? FIND_MORE_CAP : effort === "quick" ? 8 : PICK_CAP),
  );

  if (isFollowOn) {
    opts.onPhase?.("searching", "Finding more sources…");
  } else if (effort === "quick") {
    opts.onPhase?.("searching", "Quick search…");
  } else {
    opts.onPhase?.("planning", "Figuring out what to search…");
  }
  const planned =
    isFollowOn || effort === "quick"
      ? {
          facets: [
            {
              id: isFollowOn ? "facet-more" : "facet-1",
              query: opts.question.slice(0, 400),
              rationale: isFollowOn ? "Find more" : "Quick search",
              status: "pending" as const,
            },
          ],
          title: undefined as string | undefined,
          keywords: undefined as string[] | undefined,
        }
      : await planSubqueries(opts.projectId, opts.question);
  if (!isFollowOn) {
    const heuristic = researchLabelFromQuestion(opts.question);
    opts.onLabel?.({
      title: planned.title || heuristic.title,
      keywords: planned.keywords?.length ? planned.keywords : heuristic.keywords,
    });
  }
  let facets = planned.facets;
  let hardLeft = effort === "deep" ? 8 : effort === "quick" ? 0 : 2;
  facets = facets.map((f) => {
    if (!f.hard) return f;
    if (hardLeft <= 0) return { ...f, hard: false };
    hardLeft -= 1;
    return f;
  });
  const skipPlanUi = isFollowOn || facets.length <= 1;
  opts.onFacets?.(skipPlanUi ? [] : facets);

  const allSources: DocsAiSource[] = [];
  const followFacility = wantsNamedFacilityFollowup(opts.question);
  let leadFacility: string | undefined;

  const bump = (id: string, patch: Partial<ResearchFacetProgress>) => {
    facets = facets.map((f) => (f.id === id ? { ...f, ...patch } : f));
    if (!skipPlanUi) opts.onFacets?.(facets);
  };

  for (let i = 0; i < facets.length; i++) {
    const facet = facets[i]!;
    opts.onPhase?.(
      "searching",
      skipPlanUi
        ? isFollowOn
          ? "Finding more sources…"
          : "Finding sources…"
        : `Question ${i + 1}/${facets.length}: ${facet.query.slice(0, 64)}${
            facet.query.length > 64 ? "…" : ""
          }`,
    );
    bump(facet.id, {
      status: "searching",
      detail: facet.hard ? "Deep search…" : "Finding sources…",
    });

    const rec = await searchFacetSources(
      searchQueryForFacet(facet.query, followFacility ? leadFacility : undefined),
      Boolean(facet.hard),
      { preferGov: opts.preferGov, preferPdfs: opts.preferPdfs, projectId: opts.projectId },
    );
    const recFresh = filterExcluded(rec.sources, skip);
    if (!recFresh.length) {
      bump(facet.id, {
        status: "error",
        detail: rec.error || "No new sources",
      });
      continue;
    }

    const merged = filterExcluded(mergeSources(recFresh, [], cap), skip);
    if (!merged.length) {
      bump(facet.id, { status: "error", detail: "No new sources" });
      continue;
    }
    allSources.push(...merged);
    if (followFacility && !leadFacility) {
      leadFacility = inferLeadFacility(
        merged.map((s) => s.title || "").join("\n"),
      );
    }
    bump(facet.id, {
      status: "done",
      detail: `${merged.length} page${merged.length === 1 ? "" : "s"}`,
    });
  }

  const sources = filterExcluded(
    mergeSources(allSources, [], Math.min(cap, MERGED_CAP)),
    skip,
  );
  if (!sources.length) {
    opts.onPhase?.("error", "No sources found");
    return {
      sources: [],
      facets,
      error: isFollowOn
        ? "No additional pages found"
        : "No credible sources found for that question",
    };
  }

  opts.onPhase?.("ready", `${sources.length} pages to pick from`);
  return { sources, facets };
}

/**
 * Bundle selected URLs into the chat folder (fetch/extract — no LLM).
 */
export async function researchWebBundleSelected(opts: {
  folderId: string;
  sourceDocsTabId: string;
  sources: DocsAiSource[];
  onPhase?: (phase: ResearchWebCollectPhase, detail?: string) => void;
  onEntries?: (entries: DocsAiLibraryEntry[]) => void;
}): Promise<{
  entries: DocsAiLibraryEntry[];
  error?: string;
}> {
  const toBundle = opts.sources.slice(0, BUNDLE_CAP);
  if (!toBundle.length) {
    return { entries: [], error: "Select at least one page" };
  }

  opts.onPhase?.(
    "bundling",
    `Bundling ${toBundle.length} page${toBundle.length === 1 ? "" : "s"}…`,
  );
  const bun = await bundleSources(toBundle);
  const entries = libraryEntriesFromResearchBundles(
    bun.bundles,
    opts.sourceDocsTabId,
    opts.folderId,
  );
  if (!entries.length) {
    opts.onPhase?.("error", bun.error || "Bundling failed");
    return {
      entries: [],
      error: bun.error || "Could not Bundle the selected pages",
    };
  }
  opts.onEntries?.(entries);
  opts.onPhase?.("ready", `${entries.length} sources in folder`);
  return { entries };
}

/**
 * Bundle selected URLs, then optionally brief the selected set.
 */
export async function researchWebCommitSelected(opts: {
  question: string;
  projectId: string;
  folderId: string;
  sourceDocsTabId: string;
  sources: DocsAiSource[];
  brief?: boolean;
  onPhase?: (phase: ResearchWebCollectPhase, detail?: string) => void;
  onEntries?: (entries: DocsAiLibraryEntry[]) => void;
}): Promise<{
  entries: DocsAiLibraryEntry[];
  cards: ResearchSourceCard[];
  error?: string;
}> {
  const bundled = await researchWebBundleSelected({
    folderId: opts.folderId,
    sourceDocsTabId: opts.sourceDocsTabId,
    sources: opts.sources,
    onPhase: opts.onPhase,
    onEntries: opts.onEntries,
  });
  if (bundled.error || !bundled.entries.length) {
    return { entries: [], cards: [], error: bundled.error };
  }
  if (opts.brief === false) {
    return { entries: bundled.entries, cards: [] };
  }
  opts.onPhase?.("answering", "Summarizing selected sources…");
  const cards = await briefStarterSources({
    projectId: opts.projectId,
    question: opts.question,
    entries: bundled.entries,
    limit: STARTER_MAX,
    onProgress: (done, total) => {
      opts.onPhase?.("answering", `Summarizing ${done}/${total} sources…`);
    },
  });
  opts.onPhase?.("ready", `${cards.length || bundled.entries.length} sources ready`);
  return { entries: bundled.entries, cards };
}

/** Deterministic href Traverse from one seed (no LLM, no Discover). */
export async function researchWebTraverseUrl(opts: {
  seedUrl: string;
  intent: string;
  excludeUrls?: string[];
}): Promise<{
  sources: DocsAiSource[];
  error?: string;
  emptyReason?: "no-links" | "fetch-failed" | "already-shown";
  seedKind?: "pdf" | "webpage";
}> {
  const url = opts.seedUrl.trim();
  if (!/^https?:\/\//i.test(url)) {
    return { sources: [], error: "Need a full http(s) link to Traverse" };
  }
  const skip = excludeKeySet(opts.excludeUrls);
  skip.add(urlKey(url));
  const walked = await traverseSeedForLeads(url, opts.intent);
  const sources = filterExcluded(walked.sources, skip);
  if (!sources.length) {
    const seedKind = walked.seedKind;
    if (walked.sources.length) {
      return {
        sources: [],
        error: "Those links are already in this chat",
        emptyReason: "already-shown",
        seedKind,
      };
    }
    const error =
      walked.error ||
      (walked.emptyReason === "fetch-failed"
        ? "Could not open this page"
        : seedKind === "pdf"
          ? "No hyperlinks in this PDF"
          : "No links on this page");
    return {
      sources: [],
      error,
      emptyReason: walked.emptyReason || "no-links",
      seedKind,
    };
  }
  return { sources, seedKind: walked.seedKind };
}
