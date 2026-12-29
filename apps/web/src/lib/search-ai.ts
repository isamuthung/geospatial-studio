/**
 * Search AI — CSV/paste → geocode / join → confidence review → point layer.
 * Tab chrome lives on workspace snapshot; run rows live on the API.
 */

export type SearchAiConfidenceTier =
  | "high"
  | "medium"
  | "low"
  | "unresolved";

/** What Search AI is optimizing for on this run. */
export type SearchAiMethod = "find_coordinates" | "general_search";

/** @deprecated Prefer `method`; kept for snapshot compat. */
export type SearchAiGoal = "coordinates" | "coordinates+detail";

export type SearchAiInputMode = "file" | "text";

export type SearchAiFilterOp =
  | "eq"
  | "neq"
  | "gt"
  | "gte"
  | "lt"
  | "lte"
  | "contains";

/** General Search research pipeline version (legacy = pre-hop single Tavily). */
export type SearchAiIntelligencePipeline = "v1" | "legacy";

/** Browse / judgment depth for General Search intelligence. */
export type SearchAiResearchEffort = "quick" | "standard" | "deep";

export type SearchAiResearchQuestionKind = "fact" | "metric";

export type SearchAiResearchQuestion = {
  id: string;
  text: string;
  kind: SearchAiResearchQuestionKind;
};

export type SearchAiFieldMap = {
  name: string | null;
  city: string | null;
  state: string | null;
  address: string | null;
  /** Used for auto-bundle titles / Detailed Info. */
  displayName: string | null;
};

export type SearchAiRowFilter = {
  /** Column to filter on; null/empty = no filter. */
  column: string | null;
  op: SearchAiFilterOp;
  value: string;
};

export type SearchAiCandidate = {
  provider: "join" | "places" | "nominatim" | "tavily" | string;
  lat?: number | null;
  lng?: number | null;
  label: string;
  placeId?: string | null;
  attribution?: string | null;
  distanceM?: number | null;
  url?: string | null;
  snippet?: string | null;
  confidence?: number | null;
};

export type SearchAiRowResult = {
  index: number;
  source: Record<string, string>;
  query: string;
  tier: SearchAiConfidenceTier;
  candidates: SearchAiCandidate[];
  chosen?: SearchAiCandidate | null;
  evidence: Record<string, unknown>;
  /** Server-side explanation when tier is unresolved. */
  unresolvedReason?: string | null;
  status: "pending" | "done" | "error" | "skipped";
  error?: string | null;
  detailBundleId?: string | null;
};

export type SearchAiSession = {
  version: 1;
  stage: "input" | "configure" | "review";
  inputMode: SearchAiInputMode;
  uploadFileId: string | null;
  uploadFilename: string | null;
  /** Parsed columns after header. */
  columns: string[];
  /**
   * Rows that will be sent to Search AI (after filter, capped).
   * Full upload may be larger and held only in the tab’s local buffer.
   */
  previewRows: Record<string, string>[];
  /** Total rows parsed from the file/paste before filtering. */
  sourceRowCount: number;
  /** 1-based header row (default 1 = first row). */
  headerRow: number;
  fieldMap: SearchAiFieldMap;
  /**
   * Ordered column names to include in the Places / Maps query.
   * Filled by OpenAI (or heuristic) from header + sample rows.
   */
  queryColumns: string[];
  /**
   * Primary workflow:
   * - find_coordinates — Places → Nominatim (optional Detailed Info via Tavily)
   * - general_search — Tavily research → credible summary + source links → bundles
   */
  method: SearchAiMethod;
  /**
   * Sub-option when method is find_coordinates.
   * coordinates+detail also runs Tavily Detailed Info after locate.
   */
  goal: SearchAiGoal;
  /** Optional filter applied before Run (Derive-style field / op / value). */
  rowFilter: SearchAiRowFilter;
  /** Demote / reject points outside the project study area. */
  requireInStudyArea: boolean;
  /** Optional project layer id to join against (e.g. EPA FRS). */
  joinLayerId: string | null;
  /** Min tier to include in export: high | medium */
  /**
   * @deprecated UI no longer filters export by tier — every entry exports;
   * confidence remains on each row. Kept for snapshot compat.
   */
  exportMinTier: "high" | "medium";
  runId: string | null;
  /**
   * Persisted run lifecycle so Working UI survives remount / reload
   * (local `run` rows are re-fetched via poll).
   */
  runStatus: "idle" | "pending" | "running" | "paused" | "completed" | "error";
  /** Target library folder for Detailed Info auto-bundles. */
  detailFolderId: string | null;
  /**
   * Display name of the current/last job folder (Bundles · file · Test|All · stamp).
   * Kept so we can re-add the folder id if parent folder state lags behind.
   */
  jobFolderName: string | null;
  /**
   * Short label for this job (e.g. `Test · 8/10/2026, 1:30 PM`) used in Answers tab titles.
   */
  jobLabel: string | null;
  /**
   * How the current job was started. Auto-open Bundles + Answers only for test|full.
   */
  lastRunMode: "test" | "selected" | "full" | null;
  /**
   * When set, client already opened job result tabs for this runId — never auto-open again
   * (prevents re-spawning tabs when switching back to Search AI).
   */
  jobResultsOpenedRunId: string | null;
  lastError: string | null;
  /**
   * General Search pipeline: v1 = discover→fetch→hop→rank→ground→cite;
   * legacy = single Tavily hop (rollback).
   */
  intelligencePipeline: SearchAiIntelligencePipeline;
  /**
   * Research depth: quick (cheap/shallow), standard (default), deep (more pages + hops).
   */
  researchEffort: SearchAiResearchEffort;
  /** Shared research questions answered per facility (General Search). */
  researchQuestions: SearchAiResearchQuestion[];
  /**
   * Optional freeform topic / industry bias appended to queries when set
   * (e.g. "wastewater treatment plant", "K-12 public school", "data center").
   * Empty = domain-neutral name + place only.
   */
  domainContext: string;
};

/** Empty = no forced sector bias (domain-neutral research). */
export const SEARCH_AI_DEFAULT_DOMAIN_CONTEXT = "";

/** Optional sector presets for Domain context (user picks — none forced). */
export const SEARCH_AI_DOMAIN_PRESETS: { id: string; label: string; value: string }[] =
  [
    { id: "none", label: "None (entity only)", value: "" },
    {
      id: "wwtp",
      label: "Wastewater / treatment plant",
      value: "wastewater treatment plant",
    },
    {
      id: "power",
      label: "Power generation",
      value: "power plant electricity generation",
    },
    {
      id: "school",
      label: "School / campus",
      value: "public school campus",
    },
    {
      id: "hospital",
      label: "Hospital / medical",
      value: "hospital medical center",
    },
    {
      id: "landfill",
      label: "Landfill / solid waste",
      value: "landfill solid waste facility",
    },
  ];

/** Generic research questions usable across domains. */
export const SEARCH_AI_GENERIC_QUESTION_TEMPLATES: SearchAiResearchQuestion[] = [
  {
    id: "q-what",
    text: "What is this entity / facility and what does it do?",
    kind: "fact",
  },
  {
    id: "q-operator",
    text: "Who owns or operates it?",
    kind: "fact",
  },
  {
    id: "q-location",
    text: "Where is it located (address or service area)?",
    kind: "fact",
  },
  {
    id: "q-capacity",
    text: "What capacity, size, or scale metrics are documented?",
    kind: "metric",
  },
];

/** Optional wastewater-sector question pack (testing / domain preset only). */
export const SEARCH_AI_WWTP_QUESTION_TEMPLATES: SearchAiResearchQuestion[] = [
  {
    id: "q-capacity",
    text: "What is the design capacity or permitted flow (e.g. MGD)?",
    kind: "metric",
  },
  {
    id: "q-operator",
    text: "Who owns or operates the facility?",
    kind: "fact",
  },
  {
    id: "q-permit",
    text: "What permit or NPDES identifier is associated with the facility?",
    kind: "fact",
  },
  {
    id: "q-treatment",
    text: "What treatment type or process level is described (e.g. secondary, tertiary)?",
    kind: "fact",
  },
];

/** @deprecated Use SEARCH_AI_GENERIC_QUESTION_TEMPLATES or sector packs */
export const SEARCH_AI_QUESTION_TEMPLATES = SEARCH_AI_GENERIC_QUESTION_TEMPLATES;

export function emptySearchAiResearchQuestion(
  index = 0,
): SearchAiResearchQuestion {
  return {
    id: `q-${Date.now().toString(36)}-${index}`,
    text: "",
    kind: "fact",
  };
}

export function validateSearchAiResearchQuestions(
  questions: SearchAiResearchQuestion[],
): string | null {
  for (const q of questions) {
    const t = (q.text || "").trim();
    if (!t) return "Remove empty research questions or fill them in.";
    if (t.length > 280)
      return "Research questions must be 280 characters or fewer.";
    if (/^[\W_]+$/.test(t))
      return "Research questions need real wording, not only punctuation.";
  }
  return null;
}

/** Soft warn only — opinion / normative questions are poorly grounded on web search. */
export function warnSearchAiResearchQuestions(
  questions: SearchAiResearchQuestion[],
): string | null {
  const soft = questions.filter((q) =>
    /^(should|must|ought|is it better|do you think)\b/i.test(
      (q.text || "").trim(),
    ),
  );
  if (soft.length)
    return `${soft.length} question(s) look opinion-style; answers may be unsupported.`;
  return null;
}

export const SEARCH_AI_FILTER_OPS: {
  value: SearchAiFilterOp;
  label: string;
}[] = [
  { value: "eq", label: "=" },
  { value: "neq", label: "≠" },
  { value: "gt", label: ">" },
  { value: "gte", label: "≥" },
  { value: "lt", label: "<" },
  { value: "lte", label: "≤" },
  { value: "contains", label: "contains" },
];

export function emptySearchAiFieldMap(): SearchAiFieldMap {
  return {
    name: null,
    city: null,
    state: null,
    address: null,
    displayName: null,
  };
}

export function emptySearchAiRowFilter(): SearchAiRowFilter {
  return { column: null, op: "eq", value: "" };
}

export function emptySearchAiSession(): SearchAiSession {
  return {
    version: 1,
    stage: "input",
    inputMode: "file",
    uploadFileId: null,
    uploadFilename: null,
    columns: [],
    previewRows: [],
    sourceRowCount: 0,
    headerRow: 1,
    fieldMap: emptySearchAiFieldMap(),
    queryColumns: [],
    method: "find_coordinates",
    goal: "coordinates",
    rowFilter: emptySearchAiRowFilter(),
    requireInStudyArea: false,
    joinLayerId: null,
    exportMinTier: "high",
    runId: null,
    runStatus: "idle",
    detailFolderId: null,
    jobFolderName: null,
    jobLabel: null,
    lastRunMode: null,
    jobResultsOpenedRunId: null,
    lastError: null,
    intelligencePipeline: "v1",
    researchEffort: "standard",
    researchQuestions: [],
    domainContext: "",
  };
}

const FILTER_OPS = new Set<SearchAiFilterOp>([
  "eq",
  "neq",
  "gt",
  "gte",
  "lt",
  "lte",
  "contains",
]);

export function normalizeSearchAiSession(raw: unknown): SearchAiSession {
  const base = emptySearchAiSession();
  if (!raw || typeof raw !== "object") return base;
  const r = raw as Partial<SearchAiSession> & {
    biasCalifornia?: boolean;
    headerRowIndex?: number;
  };
  const fm =
    r.fieldMap && typeof r.fieldMap === "object"
      ? { ...emptySearchAiFieldMap(), ...r.fieldMap }
      : base.fieldMap;
  const rfRaw =
    r.rowFilter && typeof r.rowFilter === "object" ? r.rowFilter : null;
  const rf: SearchAiRowFilter = rfRaw
    ? {
        column: typeof rfRaw.column === "string" ? rfRaw.column : null,
        op:
          rfRaw.op && FILTER_OPS.has(rfRaw.op as SearchAiFilterOp)
            ? (rfRaw.op as SearchAiFilterOp)
            : "eq",
        value: typeof rfRaw.value === "string" ? rfRaw.value : "",
      }
    : base.rowFilter;
  let headerRow = base.headerRow;
  if (typeof r.headerRow === "number" && r.headerRow >= 1) {
    headerRow = Math.floor(r.headerRow);
  } else if (typeof r.headerRowIndex === "number" && r.headerRowIndex >= 0) {
    // Legacy 0-based index → 1-based row number
    headerRow = Math.floor(r.headerRowIndex) + 1;
  }
  return {
    ...base,
    stage:
      r.stage === "configure" || r.stage === "review" || r.stage === "input"
        ? r.stage
        : "input",
    inputMode: r.inputMode === "text" ? "text" : "file",
    uploadFileId: typeof r.uploadFileId === "string" ? r.uploadFileId : null,
    uploadFilename:
      typeof r.uploadFilename === "string" ? r.uploadFilename : null,
    columns: Array.isArray(r.columns)
      ? r.columns.filter((c) => typeof c === "string").map(String)
      : [],
    previewRows: Array.isArray(r.previewRows)
      ? (r.previewRows as Record<string, string>[]).slice(0, SEARCH_AI_ROW_CAP)
      : [],
    sourceRowCount:
      typeof r.sourceRowCount === "number" && r.sourceRowCount >= 0
        ? Math.floor(r.sourceRowCount)
        : Array.isArray(r.previewRows)
          ? r.previewRows.length
          : 0,
    headerRow,
    fieldMap: fm,
    queryColumns: Array.isArray(r.queryColumns)
      ? r.queryColumns.filter((c) => typeof c === "string").map(String)
      : [],
    // Locate-only UI: coerce legacy General Search sessions to find_coordinates.
    // Assisted Collect will live on Bundles; do not re-expose General Search here.
    method: "find_coordinates",
    goal: r.goal === "coordinates+detail" ? "coordinates+detail" : "coordinates",
    rowFilter: rf,
    requireInStudyArea: Boolean(r.requireInStudyArea),
    joinLayerId: typeof r.joinLayerId === "string" ? r.joinLayerId : null,
    exportMinTier: r.exportMinTier === "medium" ? "medium" : "high",
    runId: typeof r.runId === "string" ? r.runId : null,
    runStatus:
      r.runStatus === "pending" ||
      r.runStatus === "running" ||
      r.runStatus === "paused" ||
      r.runStatus === "completed" ||
      r.runStatus === "error"
        ? r.runStatus
        : typeof r.runId === "string"
          ? "completed"
          : "idle",
    detailFolderId:
      typeof r.detailFolderId === "string" ? r.detailFolderId : null,
    jobFolderName:
      typeof r.jobFolderName === "string" ? r.jobFolderName : null,
    jobLabel: typeof r.jobLabel === "string" ? r.jobLabel : null,
    lastRunMode: (() => {
      const raw = String(
        (r as { lastRunMode?: string }).lastRunMode || "",
      ).trim();
      if (raw === "test" || raw === "selected" || raw === "full") return raw;
      if (raw === "all") return "full" as const;
      return null;
    })(),
    // If an older snapshot already finished a run, treat results as opened so
    // remount never re-spawns Bundles + Answers tabs.
    jobResultsOpenedRunId:
      typeof r.jobResultsOpenedRunId === "string"
        ? r.jobResultsOpenedRunId
        : typeof r.runId === "string" &&
            (r.runStatus === "completed" || r.runStatus === "error")
          ? r.runId
          : null,
    lastError: typeof r.lastError === "string" ? r.lastError : null,
    intelligencePipeline:
      r.intelligencePipeline === "legacy" ? "legacy" : "v1",
    researchEffort:
      r.researchEffort === "quick" ||
      r.researchEffort === "deep" ||
      r.researchEffort === "standard"
        ? r.researchEffort
        : "standard",
    researchQuestions: Array.isArray(r.researchQuestions)
      ? r.researchQuestions
          .filter(
            (q): q is SearchAiResearchQuestion =>
              !!q &&
              typeof q === "object" &&
              typeof (q as SearchAiResearchQuestion).text === "string",
          )
          .map((q, i) => {
            const kind: SearchAiResearchQuestionKind =
              q.kind === "metric" ? "metric" : "fact";
            return {
              id:
                typeof q.id === "string" && q.id.trim()
                  ? q.id
                  : `q-${i + 1}`,
              text: String(q.text || "").slice(0, 280),
              kind,
            };
          })
          .slice(0, 20)
      : [],
    domainContext:
      typeof r.domainContext === "string"
        ? r.domainContext.slice(0, 120)
        : "",
  };
}

/** Guess name/city/state/address columns from headers across common dataset shapes. */
export function suggestFieldMap(columns: string[]): SearchAiFieldMap {
  const norm = (c: string) =>
    c
      .toLowerCase()
      .trim()
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .replace(/[_\-./]+/g, " ")
      .replace(/\s+/g, " ");

  const lower = columns.map((c) => ({ raw: c, key: norm(c) }));

  const scoreMatch = (key: string, needles: string[]): number => {
    let best = 0;
    for (const n of needles) {
      if (!n) continue;
      if (key === n) best = Math.max(best, 100);
      else if (key.startsWith(`${n} `) || key.endsWith(` ${n}`))
        best = Math.max(best, 90);
      else if (key.includes(` ${n} `)) best = Math.max(best, 80);
      else if (n.length >= 4 && key.includes(n)) best = Math.max(best, 50);
      // Token match (e.g. "facility name" ↔ "name of facility")
      else if (
        n.length >= 3 &&
        key.split(" ").some((t) => t === n || (n.length >= 5 && t.includes(n)))
      ) {
        best = Math.max(best, 40);
      }
    }
    return best;
  };

  const pick = (...needles: string[]) => {
    let best: { raw: string; score: number } | null = null;
    for (const c of lower) {
      const score = scoreMatch(c.key, needles);
      if (score <= 0) continue;
      if (!best || score > best.score) best = { raw: c.raw, score };
    }
    return best?.raw ?? null;
  };

  // Prefer facility/plant/site over bare organization (org alone often geocodes to HQ).
  const name =
    pick(
      "project facility",
      "facility name",
      "plant name",
      "site name",
      "facility",
      "plant",
      "wwtp",
      "treatment plant",
      "site",
      "project",
      "title",
      "name",
      "organization",
      "agency",
      "district",
      "utility",
    ) ||
    columns[0] ||
    null;

  return {
    name,
    city: pick("city", "municipality", "town", "community"),
    state: pick("state", "province", "region", "st"),
    address: pick(
      "street address",
      "address",
      "street",
      "location",
      "addr",
      "physical address",
    ),
    displayName: name,
  };
}

/**
 * Parse paste / loose text into rows when not a proper CSV.
 * Splits on newlines; within a line prefers commas, else 2+ spaces.
 */
export function parseLooseListText(text: string): {
  columns: string[];
  rows: Record<string, string>[];
} {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length) return { columns: [], rows: [] };
  const hasComma = lines.some((l) => l.includes(","));
  const cells = lines.map((l) =>
    hasComma
      ? l.split(",").map((c) => c.trim())
      : l.split(/\s{2,}|\t/).map((c) => c.trim()),
  );
  const width = Math.max(...cells.map((c) => c.length), 1);
  const columns =
    width === 1
      ? ["name"]
      : Array.from({ length: width }, (_, i) => `col_${i + 1}`);
  const rows = cells.map((c) => {
    const row: Record<string, string> = {};
    columns.forEach((col, i) => {
      row[col] = c[i] || "";
    });
    return row;
  });
  return { columns, rows };
}

function matchFilterValue(
  leftRaw: string,
  op: SearchAiFilterOp,
  rightRaw: string,
): boolean {
  const left = leftRaw.trim();
  const right = rightRaw.trim();
  const nL = Number(left);
  const nR = Number(right);
  const bothNum =
    left !== "" &&
    right !== "" &&
    !Number.isNaN(nL) &&
    !Number.isNaN(nR);

  switch (op) {
    case "eq":
      return bothNum
        ? nL === nR
        : left.toLowerCase() === right.toLowerCase();
    case "neq":
      return bothNum
        ? nL !== nR
        : left.toLowerCase() !== right.toLowerCase();
    case "gt":
      return bothNum && nL > nR;
    case "gte":
      return bothNum && nL >= nR;
    case "lt":
      return bothNum && nL < nR;
    case "lte":
      return bothNum && nL <= nR;
    case "contains":
      return left.toLowerCase().includes(right.toLowerCase());
    default:
      return false;
  }
}

/** Apply Derive-style field / op / value filter; empty column or value → all rows. */
export function applySearchAiRowFilter(
  rows: Record<string, string>[],
  filter: SearchAiRowFilter,
): Record<string, string>[] {
  const col = filter.column?.trim() || "";
  const want = filter.value.trim();
  if (!col || !want) return rows;
  const op = filter.op || "eq";
  return rows.filter((r) => matchFilterValue(String(r[col] ?? ""), op, want));
}

export function validateSearchAiInput(session: SearchAiSession): string | null {
  if (!session.columns.length || session.sourceRowCount < 1) {
    return "Upload a CSV/Excel file or paste a list of entries first.";
  }
  if (!session.previewRows.length) {
    if (session.rowFilter.column && session.rowFilter.value.trim()) {
      return `No rows match the filter. Adjust Field / operator / value before running.`;
    }
    return "Need at least one data row after the header.";
  }
  if (!session.fieldMap.name) {
    return "Map a Name field before running Search AI.";
  }
  const named = session.previewRows.filter((r) =>
    String(r[session.fieldMap.name!] || "").trim(),
  );
  if (!named.length) {
    return "Every mapped Name cell is empty — check the header row and field map.";
  }
  return null;
}

/** Sample rows for Test runs (percent of list or absolute count). */
export type SearchAiTestSampleMode = "percent" | "absolute";

export type SearchAiTestSampleOptions = {
  mode?: SearchAiTestSampleMode;
  /** Used when mode is percent (1–100). Default 3. */
  percent?: number;
  /** Used when mode is absolute. Default 10. */
  count?: number;
};

export function sampleSearchAiRowsForTest<T>(
  rows: T[],
  opts?: SearchAiTestSampleOptions,
): T[] {
  return sampleSearchAiIndices(rows.length, opts).map((i) => rows[i]!);
}

/** Evenly spaced indices for Test runs (same spacing as sampleSearchAiRowsForTest). */
export function sampleSearchAiIndices(
  length: number,
  opts?: SearchAiTestSampleOptions,
): number[] {
  if (length <= 0) return [];
  if (length === 1) return [0];
  const mode = opts?.mode === "absolute" ? "absolute" : "percent";
  let n: number;
  if (mode === "absolute") {
    const count = Math.max(1, Math.floor(Number(opts?.count) || 10));
    n = Math.min(length, count);
  } else {
    const pct = Math.min(100, Math.max(1, Number(opts?.percent) || 3));
    n = Math.max(1, Math.ceil(length * (pct / 100)));
  }
  if (n >= length) {
    return Array.from({ length }, (_, i) => i);
  }
  const out: number[] = [];
  const step = length / n;
  for (let i = 0; i < n; i++) {
    out.push(Math.min(length - 1, Math.floor(i * step)));
  }
  return out;
}

export function buildRowQuery(
  row: Record<string, string>,
  fieldMap: SearchAiFieldMap,
): string {
  const parts: string[] = [];
  for (const key of [
    fieldMap.name,
    fieldMap.address,
    fieldMap.city,
    fieldMap.state,
  ]) {
    if (!key) continue;
    const v = String(row[key] || "").trim();
    if (v) parts.push(v);
  }
  return parts.join(", ");
}

/** Hidden stamp so Test/Selected results map back onto the full table. */
export const SEARCH_AI_ROW_INDEX_KEY = "__sai_i";

/** Unique React / selection key — must include index (duplicate CSV rows are common). */
export function searchAiRowKey(index: number): string {
  return `row:${index}`;
}

export function attachSearchAiRowIndices(
  rows: Record<string, string>[],
  indices: number[],
): Record<string, string>[] {
  return rows.map((row, i) => ({
    ...row,
    [SEARCH_AI_ROW_INDEX_KEY]: String(indices[i] ?? i),
  }));
}

/** Resolve table index from a run result (stamped source, else API row_index). */
export function resolveSearchAiResultIndex(
  result: { index: number; source?: Record<string, string> | null },
): number {
  const raw = result.source?.[SEARCH_AI_ROW_INDEX_KEY];
  if (raw != null && String(raw).trim() !== "") {
    const n = Number(raw);
    if (Number.isFinite(n) && n >= 0) return Math.floor(n);
  }
  return result.index;
}

/** Content fingerprint (legacy / diagnostics only — not unique across duplicate rows). */
export function searchAiRowContentKey(row: Record<string, string>): string {
  const keys = Object.keys(row)
    .filter((k) => k !== SEARCH_AI_ROW_INDEX_KEY)
    .sort();
  return keys.map((k) => `${k}=${String(row[k] ?? "").trim()}`).join("\u001f");
}

/** Max rows sent to a single Search AI run. */
export const SEARCH_AI_ROW_CAP = 500;

/** Max rows kept in the browser after CSV/paste parse (before filter). */
export const SEARCH_AI_LOAD_CAP = 100_000;
