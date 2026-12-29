/**
 * Design Docs citations library + Works Cited formatting (V1).
 *
 * Styles: Simple, APA, MLA, Chicago (author-date), Footnotes (superscript),
 * IEEE. Page-bottom footnote chrome is a later phase — Footnotes still
 * numbers in-text + a Notes / Credits list.
 */

import {
  newDesignId,
  type CitationStyleId,
  type DesignBlock,
  type DesignCitation,
  type DesignWorksCitedBlock,
} from "@/lib/design-document";

export type { CitationStyleId, DesignCitation, DesignWorksCitedBlock };

export const CITATION_STYLES: {
  id: CitationStyleId;
  /** Short label (dropdowns, Works Cited chrome). */
  label: string;
  /** Expanded formal name, e.g. American Psychological Association. */
  fullName: string;
  /** When / how the style is used (Style tab). */
  description: string;
  worksCitedTitle: string;
}[] = [
  {
    id: "simple",
    label: "Simple",
    fullName: "Short MLA",
    description:
      "Short source label in title case (EPA, Garcia) plus a page when there is one, e.g. (EPA, 5). The Credits line is that label, the work title, and the URL.",
    worksCitedTitle: "Sources",
  },
  {
    id: "apa",
    label: "APA",
    fullName: "American Psychological Association",
    description:
      "Used in education, psychology, and social sciences. It highlights the publication year in in-text parenthetical notes (e.g., Smith, 2021).",
    worksCitedTitle: "References",
  },
  {
    id: "mla",
    label: "MLA",
    fullName: "Modern Language Association",
    description:
      "Used in humanities, literature, and language studies. It highlights page numbers in in-text parenthetical notes (e.g., Smith 45).",
    worksCitedTitle: "Works Cited",
  },
  {
    id: "chicago",
    label: "Chicago",
    fullName: "Chicago Manual of Style (author-date)",
    description:
      "Used in history, business, and fine arts. In-text parenthetical notes with author and year (e.g., Smith 2021).",
    worksCitedTitle: "Bibliography",
  },
  {
    id: "footnote",
    label: "Footnotes",
    fullName: "Notes (superscript)",
    description:
      "Numbered superscript in the text matching a numbered Notes list. IEEE keeps [n] on the line; this style raises the number.",
    worksCitedTitle: "Notes",
  },
  {
    id: "ieee",
    label: "IEEE",
    fullName: "Institute of Electrical and Electronics Engineers",
    description:
      "Used in engineering and computer science. It uses numbered brackets in the text (e.g., [1]) matching a numbered reference list.",
    worksCitedTitle: "References",
  },
];

export const DEFAULT_CITATION_STYLE: CitationStyleId = "simple";

export function defaultCitationStyleForFormat(
  format: import("@/lib/design-document").DesignFormat,
): CitationStyleId {
  return format === "storymap" ? "simple" : "apa";
}

export function isWorksCitedBlock(
  b: DesignBlock,
): b is DesignWorksCitedBlock {
  return b.type === "works-cited";
}

export function createWorksCitedBlock(): DesignWorksCitedBlock {
  return {
    id: newDesignId("wc"),
    type: "works-cited",
    frame: { x: 0, y: 0, width: 600, height: 200 },
    pageBreakBefore: true,
    textWrap: "break",
  };
}

export function citationStyleMeta(style: CitationStyleId | undefined) {
  return CITATION_STYLES.find((s) => s.id === style) || CITATION_STYLES[0]!;
}

const STYLE_PREVIEW_SAMPLE: DesignCitation = {
  id: "preview",
  title: "Wastewater Treatment Fundamentals",
  authors: "Garcia, Maria",
  year: "2021",
  siteName: "U.S. Environmental Protection Agency",
  url: "https://www.epa.gov/npdes/wastewater",
  quotePage: 12,
  accessedAt: "2024-08-15T00:00:00.000Z",
  createdAt: "2024-01-01T00:00:00.000Z",
};

/** Compact in-text + reference examples for the Style chooser. */
export function citationStylePreview(style: CitationStyleId): {
  inText: string;
  reference: string;
} {
  const inText = formatInTextCitation(STYLE_PREVIEW_SAMPLE, style, 1);
  return {
    inText: style === "footnote" ? "text¹" : inText,
    reference: formatCitationEntry(STYLE_PREVIEW_SAMPLE, style, 1),
  };
}

/** IEEE `[n]` and Footnotes `¹` number the list; others are author–year. */
export function isNumberedCitationStyle(style: CitationStyleId): boolean {
  return style === "ieee" || style === "footnote";
}

const GENERIC_SITE_NAME = /^(web|pdf|source)$/i;

const MLA_MONTHS = [
  "Jan.",
  "Feb.",
  "Mar.",
  "Apr.",
  "May",
  "June",
  "July",
  "Aug.",
  "Sept.",
  "Oct.",
  "Nov.",
  "Dec.",
];

type CitePerson = {
  family: string;
  given: string;
  organizational: boolean;
};

/** "How It Works | SSI Aeration" → work title + site. */
export function splitTitleAndSite(title: string | null | undefined): {
  title: string;
  site: string | null;
} {
  const raw = (title || "").trim();
  if (!raw) return { title: "", site: null };
  const parts = raw.split(/\s+[|\u2013\u2014]\s+/);
  if (parts.length >= 2) {
    const work = parts[0]!.trim();
    const site = parts.slice(1).join(" | ").trim();
    if (work && site && site.length < 80) return { title: work, site };
  }
  return { title: raw, site: null };
}

function looksOrganizational(raw: string): boolean {
  const s = raw.trim();
  if (!s) return true;
  if (/^[A-Z]{2,8}\b/.test(s) && !/^[A-Z][a-z]/.test(s)) return true;
  if (
    /\b(agency|department|administration|university|institute|bureau|office|commission|authority|association|foundation|corporation|inc\.?|llc|company|services|government)\b/i.test(
      s,
    )
  ) {
    return true;
  }
  if (/^[A-Za-z][a-z]+,\s+[A-Za-z]/.test(s)) return false;
  if (/^[A-Z][a-z]+(?:\s+[A-Z]\.)?\s+[A-Z][a-z]+$/.test(s)) return false;
  return s.split(/\s+/).length !== 2;
}

function parseOneAuthor(raw: string): CitePerson {
  const s = raw.trim();
  if (!s) return { family: "", given: "", organizational: true };
  if (looksOrganizational(s)) {
    return { family: s, given: "", organizational: true };
  }
  const inverted = s.match(/^([^,]+),\s*(.+)$/);
  if (inverted) {
    return {
      family: inverted[1]!.trim(),
      given: inverted[2]!.trim(),
      organizational: false,
    };
  }
  const parts = s.split(/\s+/);
  const family = parts.pop() || s;
  return { family, given: parts.join(" "), organizational: false };
}

function parseAuthors(raw: string | null | undefined): CitePerson[] {
  const s = (raw || "").trim();
  if (!s) return [];
  if (looksOrganizational(s) && !/;/.test(s) && !/\band\b/i.test(s)) {
    return [{ family: s, given: "", organizational: true }];
  }
  const chunks = s
    .split(/\s*;\s*|\s+and\s+|,\s*and\s+/i)
    .map((x) => x.trim())
    .filter(Boolean);
  return chunks.map(parseOneAuthor).filter((p) => p.family);
}

function givenInitials(given: string): string {
  return given
    .split(/[\s.]+/)
    .filter(Boolean)
    .map((w) => `${w.charAt(0).toUpperCase()}.`)
    .join(" ");
}

function inTextAuthorName(people: CitePerson[]): string {
  if (!people.length) return "";
  const first = people[0]!.family;
  if (people.length === 1) return first;
  if (people.length === 2) return `${first} and ${people[1]!.family}`;
  return `${first} et al.`;
}

function apaAuthorList(people: CitePerson[]): string {
  if (!people.length) return "";
  const parts = people.map((p) => {
    if (p.organizational) return p.family;
    const initials = p.given ? ` ${givenInitials(p.given)}` : "";
    return `${p.family},${initials}`;
  });
  if (parts.length === 1) return parts[0]!;
  if (parts.length === 2) return `${parts[0]} & ${parts[1]}`;
  return `${parts.slice(0, -1).join(", ")}, & ${parts[parts.length - 1]}`;
}

function mlaAuthorList(people: CitePerson[]): string {
  if (!people.length) return "";
  if (people[0]!.organizational) return people[0]!.family;
  const first = people[0]!;
  const head = first.given
    ? `${first.family}, ${first.given}`
    : first.family;
  if (people.length === 1) return head;
  if (people.length === 2) {
    const b = people[1]!;
    const second = b.organizational
      ? b.family
      : `${b.given} ${b.family}`.trim();
    return `${head}, and ${second}`;
  }
  return `${head}, et al`;
}

function chicagoAuthorList(people: CitePerson[]): string {
  return mlaAuthorList(people);
}

function ieeeAuthorList(people: CitePerson[]): string {
  if (!people.length) return "";
  const parts = people.map((p) => {
    if (p.organizational) return p.family;
    const initials = p.given ? `${givenInitials(p.given)} ` : "";
    return `${initials}${p.family}`.trim();
  });
  if (parts.length === 1) return parts[0]!;
  if (parts.length === 2) return `${parts[0]} and ${parts[1]}`;
  return `${parts.slice(0, -1).join(", ")}, and ${parts[parts.length - 1]}`;
}

function hostLabel(url: string | null | undefined): string {
  const raw = (url || "").trim();
  if (!raw) return "";
  try {
    const host = new URL(raw).hostname.replace(/^www\./, "");
    return titleCaseSourceHost(host);
  } catch {
    return "";
  }
}

/** `epa.gov` → `EPA`; `propublica.org` → `Propublica`. */
function titleCaseSourceHost(host: string): string {
  const name = host.replace(/^www\./i, "").split(".")[0] || host;
  if (!name) return host;
  if (name.length <= 4) return name.toUpperCase();
  return name.replace(/[-_]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * Simple in-text / Credits source: person family name, else a title-case
 * host (EPA from epa.gov). That label is what authors type as `(EPA, 5)`.
 */
export function simpleSourceLabel(c: DesignCitation): string {
  const people = parseAuthors(c.authors);
  const named = inTextAuthorName(people);
  const hasPerson = people.some((p) => p.family && !p.organizational);
  if (hasPerson && named) return named;
  const fromUrl = hostLabel(c.url);
  if (fromUrl) return fromUrl;
  const site = (c.siteName || "").trim();
  if (site.includes(".")) return titleCaseSourceHost(site);
  if (named) return named;
  if (site && !GENERIC_SITE_NAME.test(site)) return site;
  const work = splitTitleAndSite(c.title).title.trim();
  return work || "Source";
}

type ResolvedBiblio = {
  people: CitePerson[];
  whoInText: string;
  workTitle: string;
  site: string;
  year: string;
  url: string;
  pageNum: number | null;
};

function resolveBiblio(c: DesignCitation): ResolvedBiblio {
  const split = splitTitleAndSite(c.title);
  const workTitle = (split.title || "Untitled").trim();
  const namedSite = (c.siteName || "").trim();
  const siteFromField =
    namedSite &&
    !GENERIC_SITE_NAME.test(namedSite) &&
    !namedSite.includes(".")
      ? namedSite
      : "";
  const site =
    siteFromField ||
    split.site ||
    citationContainerName(c) ||
    hostLabel(c.url) ||
    "";
  const people = parseAuthors(c.authors);
  const whoInText =
    inTextAuthorName(people) ||
    site ||
    hostLabel(c.url) ||
    workTitle;
  const year = (c.year || "").trim();
  const pageNum =
    c.quotePage != null && Number.isFinite(c.quotePage) && c.quotePage > 0
      ? Math.trunc(c.quotePage)
      : null;
  return {
    people,
    whoInText,
    workTitle,
    site,
    year,
    url: (c.url || "").trim(),
    pageNum,
  };
}

function accessLong(iso: string | null | undefined): string | null {
  if (!iso) return null;
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return null;
    return d.toLocaleDateString("en-US", {
      year: "numeric",
      month: "long",
      day: "numeric",
    });
  } catch {
    return null;
  }
}

function accessMla(iso: string | null | undefined): string | null {
  if (!iso) return null;
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return null;
    const mon = MLA_MONTHS[d.getMonth()] || "";
    return `${d.getDate()} ${mon} ${d.getFullYear()}`;
  } catch {
    return null;
  }
}

/** Host or publisher for a bibliography line — never the placeholder "Web". */
export function citationContainerName(
  c: Pick<DesignCitation, "siteName" | "url" | "sourceFilename">,
): string {
  const site = (c.siteName || "").trim();
  if (site && !GENERIC_SITE_NAME.test(site)) return site;
  const url = (c.url || "").trim();
  if (url) {
    try {
      return new URL(url).hostname.replace(/^www\./, "");
    } catch {
      /* ignore */
    }
  }
  const file = (c.sourceFilename || "").trim();
  if (file && !GENERIC_SITE_NAME.test(file)) return file;
  return "";
}

export function sortCitationsForStyle(
  citations: DesignCitation[],
  style: CitationStyleId,
): DesignCitation[] {
  const list = [...citations];
  if (isNumberedCitationStyle(style)) {
    return list.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }
  return list.sort((a, b) => {
    const ka = (a.authors || a.title || "").toLowerCase();
    const kb = (b.authors || b.title || "").toLowerCase();
    if (ka !== kb) return ka.localeCompare(kb);
    return (a.title || "").localeCompare(b.title || "");
  });
}

/** Stable key for grouping citations that share a source. */
export function citationSourceGroupKey(c: DesignCitation): string {
  const sid = (c.sourceId || "").trim();
  if (sid) return `source:${sid}`;
  const bid = (c.bundleId || "").trim();
  if (bid) return `bundle:${bid}`;
  const uid = (c.sourceUploadId || "").trim();
  if (uid) return `upload:${uid}`;
  const url = (c.url || "").trim().toLowerCase();
  if (url) return `url:${url}`;
  const file = (c.sourceFilename || "").trim().toLowerCase();
  if (file) return `file:${file}`;
  return `title:${(c.title || "Untitled").trim().toLowerCase()}`;
}

export type CitationSourceGroup = {
  key: string;
  label: string;
  citations: DesignCitation[];
};

/** Group sorted citations by source; order of first appearance preserved. */
export function groupCitationsBySource(
  citations: DesignCitation[],
  style: CitationStyleId,
): CitationSourceGroup[] {
  const sorted = sortCitationsForStyle(citations, style);
  const order: string[] = [];
  const map = new Map<string, DesignCitation[]>();
  for (const c of sorted) {
    const key = citationSourceGroupKey(c);
    if (!map.has(key)) {
      map.set(key, []);
      order.push(key);
    }
    map.get(key)!.push(c);
  }
  return order.map((key) => {
    const items = map.get(key) || [];
    const head = items[0]!;
    const label =
      head.title?.trim() ||
      head.sourceFilename?.trim() ||
      head.siteName?.trim() ||
      head.url?.trim() ||
      "Untitled source";
    return { key, label, citations: items };
  });
}

/** Group citations by source; newest citation first within and across groups. */
export function groupCitationsBySourceRecentFirst(
  citations: DesignCitation[],
): CitationSourceGroup[] {
  const byRecent = [...citations].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );
  const order: string[] = [];
  const map = new Map<string, DesignCitation[]>();
  for (const c of byRecent) {
    const key = citationSourceGroupKey(c);
    if (!map.has(key)) {
      map.set(key, []);
      order.push(key);
    }
    map.get(key)!.push(c);
  }
  return order.map((key) => {
    const items = map.get(key) || [];
    const head = items[0]!;
    const label =
      head.title?.trim() ||
      head.sourceFilename?.trim() ||
      head.siteName?.trim() ||
      head.url?.trim() ||
      "Untitled source";
    return { key, label, citations: items };
  });
}

/** Oldest `createdAt` first (stable by id). */
export function sortCitationsOldestFirst(
  citations: DesignCitation[],
): DesignCitation[] {
  return [...citations].sort((a, b) => {
    const byTime = a.createdAt.localeCompare(b.createdAt);
    return byTime !== 0 ? byTime : a.id.localeCompare(b.id);
  });
}

/**
 * Card-face passage: the stored quote, with the source title stripped if it
 * was concatenated onto the front of the excerpt.
 */
export function citationQuoteFaceText(c: DesignCitation): string {
  const raw = (c.quote || "")
    .replace(/^[“”"']+|[“”"']+$/g, "")
    .trim();
  if (c.kind === "media") {
    const cap = (c.mediaCaption || raw).trim();
    return stripLeadingTitle(cap, c.title);
  }
  return stripLeadingTitle(raw, c.title);
}

function stripLeadingTitle(passage: string, title: string | null | undefined): string {
  const t = (title || "").trim();
  if (!passage) return "";
  if (!t) return passage;
  if (passage.toLowerCase().startsWith(t.toLowerCase())) {
    return passage.slice(t.length).replace(/^[\s:–—\-]+/, "").trim();
  }
  return passage;
}

/** Short locator label for PDF/document cites (e.g. "p. 12"). */
export function citationPageLabel(
  c: Pick<DesignCitation, "quotePage">,
): string | null {
  const page = c.quotePage;
  if (page == null || !Number.isFinite(page) || page <= 0) return null;
  return `p. ${Math.trunc(page)}`;
}

/** Substring (character) match on passage, title, and related citation fields. */
export function citationMatchesQuery(
  c: DesignCitation,
  query: string,
  ...extra: Array<string | null | undefined>
): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const page = citationPageLabel(c);
  const hay = [
    c.title,
    c.quote,
    citationQuoteFaceText(c),
    c.authors,
    c.year,
    c.siteName,
    c.sourceFilename,
    c.url,
    c.mediaCaption,
    c.mediaUrl,
    c.sourceId,
    c.bundleId,
    page,
    page ? `page ${c.quotePage}` : null,
    ...extra,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return hay.includes(q);
}

/** Whether a citation can reopen a PDF upload, Source AI Bundle, or URL. */
export function citationHasOpenableSource(c: DesignCitation): boolean {
  return Boolean(
    (c.sourceUploadId || "").trim() ||
      (c.sourceId || "").trim() ||
      (c.bundleId || "").trim() ||
      (c.url || "").trim(),
  );
}

/** Bundle figure URL or a local PDF screenshot upload. */
export function citationHasMedia(
  c: Pick<DesignCitation, "kind" | "mediaUrl" | "mediaUploadId">,
): boolean {
  return (
    c.kind === "media" &&
    Boolean((c.mediaUrl || "").trim() || (c.mediaUploadId || "").trim())
  );
}

function normalizeCiteUrlKey(url: string): string {
  return (url || "").trim().toLowerCase().replace(/\/+$/, "");
}

/**
 * Identity keys for one real work (URL, Bundle, or upload). Quote cards from
 * the same work share keys so Credits / Sources can keep a single reference.
 */
export function citationSourceKeys(c: DesignCitation): string[] {
  const keys: string[] = [];
  const bundleId = (c.bundleId || "").trim();
  const sourceId = (c.sourceId || "").trim();
  const upload = (c.sourceUploadId || "").trim();
  const url = normalizeCiteUrlKey(c.url || "");
  if (bundleId) {
    keys.push(`bundle:${bundleId}`);
    keys.push(`source:lib-${bundleId}`);
  }
  if (sourceId) {
    keys.push(`source:${sourceId}`);
    if (sourceId.startsWith("lib-") && sourceId.length > 4) {
      keys.push(`bundle:${sourceId.slice(4)}`);
    }
  }
  if (upload) keys.push(`upload:${upload}`);
  if (url) keys.push(`url:${url}`);
  if (!keys.length) keys.push(`id:${c.id}`);
  return keys;
}

function citationCreatedAt(c: DesignCitation | undefined, fallbackId: string): string {
  return c?.createdAt || fallbackId;
}

/** Map every library card id → a stable group parent (oldest card in the work). */
export function citationCanonicalMap(
  library: DesignCitation[],
): Map<string, string> {
  const byId = new Map(library.map((c) => [c.id, c]));
  const parent = new Map<string, string>();
  for (const c of library) parent.set(c.id, c.id);

  const find = (id: string): string => {
    const p = parent.get(id) || id;
    if (p === id) return id;
    const root = find(p);
    parent.set(id, root);
    return root;
  };
  const union = (a: string, b: string) => {
    const pa = find(a);
    const pb = find(b);
    if (pa === pb) return;
    const ca = byId.get(pa);
    const cb = byId.get(pb);
    const older =
      citationCreatedAt(ca, pa).localeCompare(citationCreatedAt(cb, pb)) <= 0
        ? pa
        : pb;
    const newer = older === pa ? pb : pa;
    parent.set(newer, older);
  };

  const keyToId = new Map<string, string>();
  for (const c of library) {
    for (const key of citationSourceKeys(c)) {
      const prev = keyToId.get(key);
      if (prev) union(prev, c.id);
      else keyToId.set(key, c.id);
    }
  }

  const out = new Map<string, string>();
  for (const c of library) out.set(c.id, find(c.id));
  return out;
}

function biblioRichness(c: DesignCitation): number {
  let n = 0;
  if ((c.authors || "").trim()) n += 4;
  if ((c.year || "").trim()) n += 2;
  if ((c.url || "").trim()) n += 2;
  if ((c.siteName || "").trim()) n += 1;
  const title = (c.title || "").trim();
  if (title && title !== "Source" && title !== "Untitled") n += 1;
  return n;
}

function bibliographyCitationForGroup(
  library: DesignCitation[],
  groupOf: Map<string, string>,
  group: string,
  displayId: string,
): DesignCitation {
  const byId = new Map(library.map((c) => [c.id, c]));
  const base = byId.get(displayId);
  if (!base) {
    return library.find((c) => (groupOf.get(c.id) || c.id) === group) || library[0]!;
  }
  let best = base;
  for (const c of library) {
    if ((groupOf.get(c.id) || c.id) !== group) continue;
    if (biblioRichness(c) > biblioRichness(best)) best = c;
  }
  return {
    ...base,
    title: best.title || base.title,
    url: best.url || base.url,
    authors: best.authors || base.authors,
    year: best.year || base.year,
    siteName: best.siteName || base.siteName,
    sourceUploadId: best.sourceUploadId || base.sourceUploadId,
    sourceFilename: best.sourceFilename || base.sourceFilename,
    bundleId: best.bundleId || base.bundleId,
    sourceId: best.sourceId || base.sourceId,
  };
}

/**
 * One bibliography row per unique work. `orderedIds` is first-use order;
 * the row keeps that first card’s id so in-text jumps stay stable.
 */
export function uniqueCitationsForBibliography(
  library: DesignCitation[],
  orderedIds: string[],
): DesignCitation[] {
  const groupOf = citationCanonicalMap(library);
  const byId = new Map(library.map((c) => [c.id, c]));
  const seen = new Set<string>();
  const out: DesignCitation[] = [];
  for (const id of orderedIds) {
    const c = byId.get(id);
    if (!c) continue;
    const group = groupOf.get(id) || id;
    if (seen.has(group)) continue;
    seen.add(group);
    out.push(bibliographyCitationForGroup(library, groupOf, group, id));
  }
  return out;
}

/** Credits / Sources anchor id for any quote card from the same work. */
export function citationCreditsAnchorId(
  creditIds: string[],
  library: DesignCitation[],
  citationId: string,
): string {
  const groupOf = citationCanonicalMap(library);
  const target = groupOf.get(citationId) || citationId;
  const hit = creditIds.find((id) => (groupOf.get(id) || id) === target);
  return hit || citationId;
}

/** Every library card that belongs to the same work as any of `usedIds`. */
export function citationIdsSharingSources(
  library: DesignCitation[],
  usedIds: string[] | null | undefined,
): Set<string> {
  const ids = (usedIds || []).filter(Boolean);
  const out = new Set<string>(ids);
  if (!ids.length || !library.length) return out;
  const groupOf = citationCanonicalMap(library);
  const usedGroups = new Set(ids.map((id) => groupOf.get(id) || id));
  for (const c of library) {
    if (usedGroups.has(groupOf.get(c.id) || c.id)) out.add(c.id);
  }
  return out;
}

/** Citations published on the Works Cited page (style sort, unique works). */
export function citationsForWorksCitedPage(
  citations: DesignCitation[],
  worksCitedIds: string[] | null | undefined,
  style: CitationStyleId,
): DesignCitation[] {
  const idSet = new Set((worksCitedIds || []).filter(Boolean));
  if (!idSet.size) return [];
  const picked = citations.filter((c) => idSet.has(c.id));
  const sorted = sortCitationsForStyle(picked, style);
  return uniqueCitationsForBibliography(
    citations,
    sorted.map((c) => c.id),
  );
}

function accessLabel(iso: string | null | undefined): string | null {
  return accessLong(iso);
}

function joinCiteParts(parts: Array<string | null | undefined>): string {
  return parts
    .map((p) => (p || "").trim())
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

export function formatCitationEntry(
  c: DesignCitation,
  style: CitationStyleId,
  index1Based?: number,
): string {
  const b = resolveBiblio(c);
  const url = b.url;
  const longAcc = accessLong(c.accessedAt);
  const mlaAcc = accessMla(c.accessedAt);

  if (style === "simple") {
    const who = simpleSourceLabel(c);
    const title =
      b.workTitle && b.workTitle !== "Untitled" ? `“${b.workTitle}.”` : null;
    return joinCiteParts([who ? `${who}.` : null, title, url]);
  }

  if (style === "footnote") {
    const n = index1Based ?? 1;
    const who = b.people.length ? chicagoAuthorList(b.people) : b.whoInText;
    return joinCiteParts([
      `${n}.`,
      who ? `${who},` : null,
      `“${b.workTitle},”`,
      b.site ? `${b.site},` : null,
      b.year ? `${b.year}.` : null,
      url,
      longAcc ? `Accessed ${longAcc}.` : null,
    ]);
  }

  if (style === "ieee") {
    const n = index1Based ?? 1;
    const who = b.people.length ? ieeeAuthorList(b.people) : b.whoInText;
    return joinCiteParts([
      `[${n}] ${who}, “${b.workTitle},”`,
      b.site ? `${b.site},` : null,
      b.year ? `${b.year}.` : "n.d.",
      url,
      longAcc ? `Accessed ${longAcc}.` : null,
    ]);
  }

  if (style === "mla") {
    const who = b.people.length ? mlaAuthorList(b.people) : b.whoInText;
    return joinCiteParts([
      who ? `${who}.` : null,
      `“${b.workTitle}.”`,
      b.site ? `${b.site},` : null,
      b.year ? `${b.year},` : null,
      url ? `${url}.` : null,
      mlaAcc ? `Accessed ${mlaAcc}.` : null,
    ]);
  }

  if (style === "chicago") {
    const who = b.people.length ? chicagoAuthorList(b.people) : b.whoInText;
    const y = b.year || "n.d.";
    return joinCiteParts([
      who ? `${who}.` : null,
      `${y}.`,
      `“${b.workTitle}.”`,
      b.site ? `${b.site}.` : null,
      longAcc ? `Accessed ${longAcc}.` : null,
      url ? `${url}.` : null,
    ]);
  }

  const who = b.people.length ? apaAuthorList(b.people) : b.whoInText;
  const y = b.year ? `(${b.year}).` : "(n.d.).";
  const retrieved =
    !b.year && longAcc && url
      ? `Retrieved ${longAcc}, from ${url}`
      : url;
  return joinCiteParts([
    who ? `${who}.` : null,
    y,
    `${b.workTitle}.`,
    b.site ? `${b.site}.` : null,
    retrieved,
  ]);
}

/** Character range of the source URL inside a formatted bibliography line. */
export function citationUrlRangeInText(
  text: string,
  url: string | null | undefined,
): { start: number; end: number } | null {
  const raw = (url || "").trim();
  if (!raw || !text) return null;
  const candidates = [raw];
  try {
    const u = new URL(raw);
    const href = u.toString();
    if (href !== raw) candidates.push(href);
    if (href.endsWith("/")) candidates.push(href.slice(0, -1));
    else candidates.push(`${href}/`);
    if (raw.endsWith("/")) candidates.push(raw.slice(0, -1));
    else candidates.push(`${raw}/`);
  } catch {
    /* keep raw */
  }
  for (const c of candidates) {
    const i = text.lastIndexOf(c);
    if (i >= 0) return { start: i, end: i + c.length };
  }
  return null;
}

export function formatInTextCitation(
  c: DesignCitation,
  style: CitationStyleId,
  index1Based: number,
): string {
  const b = resolveBiblio(c);
  const year = b.year || "n.d.";
  const page = b.pageNum != null ? String(b.pageNum) : "";
  const who = b.whoInText || "Source";

  if (style === "ieee") {
    return page ? `[${index1Based}, p. ${page}]` : `[${index1Based}]`;
  }
  if (style === "footnote") {
    return String(index1Based);
  }
  if (style === "simple") {
    const shortWho = simpleSourceLabel(c);
    return page ? `(${shortWho}, ${page})` : `(${shortWho})`;
  }
  if (style === "mla") {
    return page ? `(${who} ${page})` : `(${who})`;
  }
  if (style === "chicago") {
    return page ? `(${who} ${year}, ${page})` : `(${who} ${year})`;
  }
  return page ? `(${who}, ${year}, p. ${page})` : `(${who}, ${year})`;
}

export function formatQuoteInsert(
  c: DesignCitation,
  style: CitationStyleId,
  index1Based: number,
): string {
  const q = (c.quote || "").trim();
  const cite = formatInTextCitation(c, style, index1Based);
  if (!q) return cite;
  return `“${q}” ${cite}`;
}

export function formatMediaInsert(
  c: DesignCitation,
  style: CitationStyleId,
  index1Based: number,
): string {
  const caption = (c.mediaCaption || c.quote || "Figure").trim();
  const cite = formatInTextCitation(c, style, index1Based);
  return `[Figure: ${caption}] ${cite}`;
}

/** Input for catalog / project spatial-layer bibliographic lines. */
export type SpatialDatasetCiteInput = {
  title: string;
  authors?: string | null;
  year?: string | null;
  url?: string | null;
  publisher?: string | null;
  /** Prefers this for APA when set (catalog artifact.citation). */
  curatedCitation?: string | null;
  accessedAt?: string | null;
};

/**
 * Format a spatial dataset citation. Prefer the Hub / AGOL landing page URL,
 * not a local download path.
 */
export function formatSpatialDatasetCitation(
  input: SpatialDatasetCiteInput,
  style: CitationStyleId = "simple",
): string {
  const title = (input.title || "Untitled dataset").trim();
  const authors = (
    input.authors ||
    input.publisher ||
    "Unknown"
  ).trim();
  const year = (input.year || "").trim() || "n.d.";
  const url = (input.url || "").trim();
  const accessed = accessLabel(input.accessedAt) || accessLabel(new Date().toISOString());
  const curated = (input.curatedCitation || "").trim();

  if (style === "apa") {
    if (curated) return curated;
    const link = url ? ` ${url}` : "";
    const acc = accessed ? ` Retrieved ${accessed}, from` : "";
    if (url && accessed) {
      return `${authors}. (${year}). ${title} [Spatial dataset].${acc}${link}`;
    }
    return `${authors}. (${year}). ${title} [Spatial dataset].${link}`.trim();
  }

  if (style === "chicago") {
    const link = url ? ` ${url}.` : "";
    const acc = accessed ? ` Accessed ${accessed}.` : "";
    return `${authors}. ${year === "n.d." ? "" : `${year}. `}"${title}." ${input.publisher || "ArcGIS Hub"}.${acc}${link}`.replace(
      /\s+/g,
      " ",
    ).trim();
  }

  if (style === "mla") {
    const link = url ? ` ${url}.` : "";
    const acc = accessed ? ` Accessed ${accessed}.` : "";
    return `${authors}. “${title}.” ${input.publisher || "ArcGIS Hub"}, ${year}.${link}${acc}`.trim();
  }

  if (style === "ieee") {
    const link = url ? ` ${url}` : "";
    const acc = accessed ? ` Accessed ${accessed}.` : "";
    return `${authors}, “${title},” ${input.publisher || "ArcGIS Hub"}, ${year}.${link}${acc}`.replace(
      /\s+/g,
      " ",
    ).trim();
  }

  // simple / GIS
  const y = year && year !== "n.d." ? ` (${year})` : "";
  const via = url ? ` Via ${url}.` : "";
  const acc = accessed ? ` Accessed ${accessed}.` : "";
  return `Data: ${authors}.${y} “${title}” Spatial dataset.${via}${acc}`.replace(
    /\s+/g,
    " ",
  ).trim();
}

export function guessCitationFromUrl(url: string): Partial<DesignCitation> {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, "");
    return {
      url: u.toString(),
      siteName: host,
      title: host,
      accessedAt: new Date().toISOString(),
    };
  } catch {
    return { url, title: url, accessedAt: new Date().toISOString() };
  }
}

/** Fetch author / year / site / title for a pasted URL (HTML meta, PDF, Crossref DOI). */
export async function lookupCitationFromUrl(
  url: string,
): Promise<Partial<DesignCitation>> {
  const guessed = guessCitationFromUrl(url);
  try {
    const res = await fetch("/api/docs-ai/citation-meta", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      title?: string;
      authors?: string;
      year?: string;
      siteName?: string;
      url?: string;
    };
    if (!res.ok) return guessed;
    const split = splitTitleAndSite(data.title || guessed.title || "");
    return {
      ...guessed,
      url: (data.url || guessed.url || url).trim(),
      title: split.title || guessed.title,
      authors: (data.authors || "").trim() || null,
      year: (data.year || "").trim() || null,
      siteName:
        (data.siteName || "").trim() ||
        split.site ||
        guessed.siteName ||
        null,
    };
  } catch {
    return guessed;
  }
}

export function createCitation(
  partial: Partial<DesignCitation> & { title: string },
): DesignCitation {
  return {
    id: newDesignId("cite"),
    title: partial.title,
    url: partial.url ?? null,
    authors: partial.authors ?? null,
    year: partial.year ?? null,
    siteName: partial.siteName ?? null,
    accessedAt: partial.accessedAt ?? new Date().toISOString(),
    quote: partial.quote ?? null,
    quotePage: partial.quotePage ?? null,
    sourceUploadId: partial.sourceUploadId ?? null,
    sourceFilename: partial.sourceFilename ?? null,
    bundleId: partial.bundleId ?? null,
    sourceId: partial.sourceId ?? null,
    blockIndex: partial.blockIndex ?? null,
    charStart: partial.charStart ?? null,
    charEnd: partial.charEnd ?? null,
    kind: partial.kind === "media" ? "media" : partial.kind === "quote" ? "quote" : null,
    mediaUrl: partial.mediaUrl ?? null,
    mediaCaption: partial.mediaCaption ?? null,
    mediaUploadId: partial.mediaUploadId ?? null,
    folderId: partial.folderId ?? null,
    createdAt: partial.createdAt || new Date().toISOString(),
  };
}

export function ensureWorksCitedAtEnd(blocks: DesignBlock[]): DesignBlock[] {
  const existing = blocks.filter((b) => isWorksCitedBlock(b));
  const rest = blocks.filter((b) => !isWorksCitedBlock(b));
  const wc = existing[0] || createWorksCitedBlock();
  return [...rest, { ...wc, pageBreakBefore: true }];
}

export function estimateWorksCitedHeight(
  citationCount: number,
  style: CitationStyleId,
): number {
  const titleH = 36;
  const lineH = isNumberedCitationStyle(style) ? 44 : 52;
  return Math.max(80, titleH + Math.max(1, citationCount) * lineH + 24);
}

export const SI_CITE_QUOTE_EVENT = "si:cite-quote";

export type CiteQuotePayload = {
  quote: string;
  page?: number;
  uploadFileId?: string;
  filename?: string;
  title?: string;
  url?: string | null;
  bundleId?: string;
  sourceId?: string;
  blockIndex?: number;
  kind?: "quote" | "media";
  mediaUrl?: string | null;
  mediaCaption?: string | null;
  mediaUploadId?: string | null;
  /** Prefer this Docs tab when citing from Docs AI. */
  targetDocsTabId?: string;
};

export function dispatchCiteQuote(payload: CiteQuotePayload) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent(SI_CITE_QUOTE_EVENT, { detail: payload }),
  );
}

export const SI_OPEN_CITATIONS_EVENT = "si:open-citations";

export type OpenCitationsDetail = {
  /** When set, only the Design tab with this id should open Citations. */
  tabId?: string;
};

export function dispatchOpenCitations(detail?: OpenCitationsDetail) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent(SI_OPEN_CITATIONS_EVENT, { detail: detail || {} }),
  );
}
