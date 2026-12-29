import { titleCaseWords } from "@/lib/title-case";

const INGEST_ACRONYMS: Record<string, string> = {
  geojson: "GeoJSON",
  wgs84: "WGS84",
  postgis: "PostGIS",
  arcgis: "ArcGIS",
  csv: "CSV",
  ai: "AI",
  gdb: "GDB",
};

export function titleCaseIngestMessage(input: string): string {
  const cleaned = input.replace(/…+$/, "").trim();
  if (!cleaned) return input.trim();
  const cased = titleCaseWords(cleaned).replace(
    /\b(Geojson|Wgs84|Postgis|Arcgis|Csv|Ai|Gdb)\b/gi,
    (word) => INGEST_ACRONYMS[word.toLowerCase()] || word,
  );
  return /…+$/.test(input.trim()) ? `${cased}…` : cased;
}

export type CatalogField = {
  name: string;
  alias: string;
  type: string;
  description?: string;
};

export type CatalogIngestError = {
  message: string;
  code?: string | null;
  at?: string | null;
};

export type CatalogProvenance = {
  canonicalUrl?: string | null;
  sourceDocumentUrl?: string | null;
  publisher?: string | null;
  agency?: string | null;
  citationAuthority?: string | null;
  retrievedAt?: string | null;
  contentHash?: string | null;
  reviewStatus?: string | null;
  notes?: string | null;
};

export type CatalogSourceIntelligence = {
  keywords?: string[];
  entities?: string[];
  geographyHints?: string[];
  policySectors?: string[];
  spatialSignificance?: string | null;
  agencyFocus?: string | null;
  sourceQuality?: string | null;
  indexStatus?: string | null;
  indexVersion?: number;
  indexedAt?: string | null;
};

export type CatalogPolicyProcess = {
  processId: string;
  label?: string;
  role?: string;
  jurisdiction?: string | null;
  timelinePeriod?: string | null;
  confidence?: number | null;
  notes?: string | null;
};

export type CatalogIngestProgress = {
  phase?: string;
  message?: string;
  fetched?: number;
  total?: number;
  percent?: number;
  updatedAt?: string;
};

export type CatalogSource = {
  id: string;
  layerId: string;
  displayTitle: string;
  originalTitle: string | null;
  description: string | null;
  layerKey: string | null;
  sourceType: string;
  dimension: string | null;
  groups: string[];
  studyBoundary: boolean;
  validated: boolean;
  status: string;
  document: Record<string, unknown>;
  apiServiceUrl: string | null;
  accessKind: "api" | "file" | string;
  ingestStatus: string;
  featureCount: number;
  /** Curated fields length, else discoveredFields from ingest. */
  fieldCount?: number;
  /** Dominant geometry: point | line | polygon | mixed. */
  geometryKind?: "point" | "line" | "polygon" | "mixed" | null;
  lastIngestError?: CatalogIngestError | null;
  ingestProgress?: CatalogIngestProgress | null;
  /** Stored snapshot + PostGIS payload size after ingest. */
  storageBytes?: number | null;
  /** Pre-ingest ArcGIS sample extrapolation. */
  estimatedBytes?: number | null;
  upstreamFeatureCount?: number | null;
  /** Refresh interval shorter than one day. */
  isLive?: boolean;
  refreshIntervalMinutes?: number | null;
  lastRefreshedAt?: string | null;
  liveDataVersion?: number;
  bbox: number[] | null;
  artifactPath: string | null;
  createdBy?: string | null;
  groupId?: string | null;
  folderId?: string | null;
  payloadHash?: string | null;
  visibility?: string | null;
  createdAt: string;
  updatedAt: string;
};

/** Readable ingest error from API field or document fallback. */
export function catalogIngestErrorMessage(s: CatalogSource): string | null {
  const top = s.lastIngestError?.message?.trim();
  if (top) return top;
  const raw = s.document?.lastIngestError;
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const msg = String((raw as { message?: unknown }).message || "").trim();
    if (msg) return msg;
  }
  if (s.ingestStatus === "error") {
    return "Ingest failed. Re-run ingest or open the source for details.";
  }
  return null;
}

/** How long since the last progress write. Null when there is no timestamp. */
export function catalogIngestUpdatedAgo(
  iso: string | undefined | null,
  nowMs = Date.now(),
): string | null {
  if (!iso) return null;
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return null;
  const sec = Math.max(0, Math.round((nowMs - at) / 1000));
  if (sec < 8) return "Updated Just Now";
  if (sec < 60) return `Updated ${sec}s Ago`;
  const min = Math.floor(sec / 60);
  return `Updated ${min}m Ago`;
}

export function catalogIngestIsStopping(s: CatalogSource): boolean {
  return s.ingestProgress?.phase === "cancelling";
}

/** True while a catalog ingest job is running or waiting — Add Source stays locked. */
export function catalogQueueIsLocked(sources: CatalogSource[]): boolean {
  return sources.some(
    (source) =>
      source.ingestStatus === "ingesting" ||
      source.ingestStatus === "queued" ||
      catalogIngestIsStopping(source),
  );
}

export const CATALOG_QUEUE_LOCK_HINT =
  "Ingest Is Running — Open Queue to Watch";

export function catalogRasterMeta(
  source: {
    document?: Record<string, unknown> | null;
  },
): Record<string, unknown> | null {
  const raw = source.document?.raster;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  return raw as Record<string, unknown>;
}

/** Feature count, or the raster grid size when a finished grid has no features. */
export function catalogFeatureMeasureLabel(source: {
  featureCount?: number | null;
  document?: Record<string, unknown> | null;
}): string {
  if ((source.featureCount || 0) > 0) {
    return (source.featureCount || 0).toLocaleString();
  }
  const raster = catalogRasterMeta(source);
  const width = raster?.width;
  const height = raster?.height;
  if (
    typeof width === "number" &&
    typeof height === "number" &&
    width > 0 &&
    height > 0
  ) {
    return `${width.toLocaleString()} × ${height.toLocaleString()}`;
  }
  return "—";
}

export function catalogIsIngestedLayer(source: CatalogSource): boolean {
  if (source.ingestStatus !== "ingested") return false;
  if ((source.featureCount || 0) > 0) return true;
  if (catalogCoverageKind(source) !== "raster") return false;
  const meta = catalogRasterMeta(source);
  if (meta?.mode === "live") {
    return (
      typeof meta.serviceUrl === "string" &&
      Boolean(meta.serviceUrl.trim()) &&
      typeof meta.legendKey === "string" &&
      Boolean(meta.legendKey.trim())
    );
  }
  const key = meta?.artifactKey;
  return typeof key === "string" && Boolean(key.trim());
}

export function catalogSuccessfulTitles(sources: CatalogSource[]): string[] {
  return sources.filter(catalogIsIngestedLayer).map((source) => source.displayTitle);
}

export function catalogSuccessfulPayloadHashes(sources: CatalogSource[]): string[] {
  return sources
    .filter(catalogIsIngestedLayer)
    .map((source) => source.payloadHash)
    .filter((value): value is string => Boolean(value));
}

/** Percent and last-updated parts for ingesting / waiting / stopping rows. */
export function catalogIngestCueParts(
  s: CatalogSource,
  nowMs = Date.now(),
): { percent: string | null; updated: string | null } {
  const updated = catalogIngestUpdatedAgo(s.ingestProgress?.updatedAt, nowMs);
  if (catalogIngestIsStopping(s)) {
    return { percent: "Stopping", updated };
  }
  if (s.ingestStatus === "queued") {
    return { percent: "Waiting", updated: null };
  }
  if (s.ingestStatus !== "ingesting") {
    return { percent: null, updated: null };
  }
  const n = catalogIngestPercent(s);
  return { percent: n != null ? `${n}%` : null, updated };
}

function joinIngestCue(
  percent: string | null,
  updated: string | null,
  fallback: string,
): string {
  const parts = [percent, updated].filter(Boolean);
  return parts.length ? parts.join(" · ") : fallback;
}

/** Status cell: Waiting, or 68% · Updated 12s Ago. */
export function catalogListIngestStatus(
  s: CatalogSource,
  nowMs = Date.now(),
): string {
  if (s.ingestStatus !== "ingesting" && s.ingestStatus !== "queued") {
    if (!catalogIngestIsStopping(s)) return s.ingestStatus || "—";
  }
  const { percent, updated } = catalogIngestCueParts(s, nowMs);
  return joinIngestCue(percent, updated, "Ingesting");
}

const ingestPercentFloor = new Map<string, number>();

/** Never let a painted ingest percent tick backwards while the job is live. */
export function heldIngestPercent(
  sourceId: string,
  ingestStatus: string | null | undefined,
  percent: number | null | undefined,
): number | null {
  const running =
    ingestStatus === "ingesting" || ingestStatus === "queued";
  if (!running) {
    ingestPercentFloor.delete(sourceId);
    return null;
  }
  const n =
    typeof percent === "number" && Number.isFinite(percent)
      ? Math.max(0, Math.min(100, Math.round(percent)))
      : null;
  const prev = ingestPercentFloor.get(sourceId);
  const next = n == null ? prev ?? null : Math.max(prev ?? 0, n);
  if (next != null) ingestPercentFloor.set(sourceId, next);
  return next;
}

/** 0–100 while ingesting; otherwise null. */
export function catalogIngestPercent(s: CatalogSource): number | null {
  if (s.ingestStatus !== "ingesting") return null;
  return heldIngestPercent(s.id, s.ingestStatus, s.ingestProgress?.percent);
}

/** Readable mid-ingest progress: 68% · Updated 12s Ago. */
export function catalogIngestProgressLabel(
  s: CatalogSource,
  nowMs = Date.now(),
): string | null {
  if (catalogIngestIsStopping(s)) {
    const { percent, updated } = catalogIngestCueParts(s, nowMs);
    return joinIngestCue(percent, updated, "Stopping");
  }
  if (s.ingestStatus !== "ingesting") return null;
  const { percent, updated } = catalogIngestCueParts(s, nowMs);
  return joinIngestCue(percent, updated, "Ingesting");
}

/** Same compact cue as the list — percent and last updated only. */
export function catalogIngestEditorDetail(
  s: CatalogSource,
  nowMs = Date.now(),
): string | null {
  return catalogIngestProgressLabel(s, nowMs);
}

/** Human-readable byte size (KB / MB / GB). */
export function formatDataSize(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) {
    const label = mb < 10 ? mb.toFixed(1) : String(Math.round(mb));
    return `${label} MB`;
  }
  const gb = mb / 1024;
  return `${gb < 10 ? gb.toFixed(2) : Math.round(gb)} GB`;
}

/** Best available size label for a catalog source. */
export function catalogSourceSizeLabel(s: CatalogSource): string {
  if (typeof s.storageBytes === "number" && s.storageBytes > 0) {
    return formatDataSize(s.storageBytes);
  }
  const prep = s.document?.ingestPrep;
  const pending =
    prep && typeof prep === "object" && !Array.isArray(prep)
      ? (prep as { pendingUploadBytes?: unknown }).pendingUploadBytes
      : undefined;
  if (typeof pending === "number" && pending > 0) {
    return formatDataSize(pending);
  }
  const artifact = s.document?.artifactBytes;
  if (typeof artifact === "number" && artifact > 0) {
    return formatDataSize(artifact);
  }
  if (typeof s.estimatedBytes === "number" && s.estimatedBytes > 0) {
    return `~${formatDataSize(s.estimatedBytes)}`;
  }
  const docEst = s.document?.estimatedBytes;
  if (typeof docEst === "number" && docEst > 0) {
    return `~${formatDataSize(docEst)}`;
  }
  return "—";
}

export function catalogFieldCount(s: CatalogSource): number {
  if (typeof s.fieldCount === "number" && s.fieldCount > 0) return s.fieldCount;
  const fields = Array.isArray(s.document?.fields) ? s.document.fields : [];
  const curated = fields.filter(
    (f) =>
      f &&
      typeof f === "object" &&
      String((f as { name?: string }).name || "").trim(),
  ).length;
  if (curated) return curated;
  const discovered = s.document?.discoveredFields;
  if (Array.isArray(discovered)) return discovered.length;
  return 0;
}

/** Dominant geometry for list metadata: Points · Lines · Polygons · Mixed. */
export type CatalogGeometryKind = "point" | "line" | "polygon" | "mixed";

export function catalogGeometryKind(
  s: {
    geometryKind?: CatalogGeometryKind | null;
    document?: Record<string, unknown> | null;
  },
): CatalogGeometryKind | null {
  const raw =
    s.geometryKind ??
    (typeof s.document?.geometryKind === "string"
      ? s.document.geometryKind
      : null);
  if (raw === "point" || raw === "line" || raw === "polygon" || raw === "mixed") {
    return raw;
  }
  return null;
}

export function catalogGeometryLabel(
  kind: CatalogGeometryKind | null | undefined,
): string {
  if (kind === "point") return "Points";
  if (kind === "line") return "Lines";
  if (kind === "polygon") return "Polygons";
  if (kind === "mixed") return "Mixed";
  return "—";
}

/** User-facing Type column: geometry for spatial, catalog kind otherwise. */
export function catalogCoverageKind(s: {
  document?: Record<string, unknown> | null;
}): "raster" | "image" | "vector" {
  if (s.document?.coverageKind === "raster") return "raster";
  if (s.document?.coverageKind === "image") return "image";
  return "vector";
}

export function catalogTypeLabel(s: {
  sourceType?: string | null;
  geometryKind?: CatalogGeometryKind | null;
  document?: Record<string, unknown> | null;
}): string {
  const st = (s.sourceType || "spatial").toLowerCase();
  if (st === "spatial") {
    if (catalogCoverageKind(s) === "image") return "Image";
    if (catalogCoverageKind(s) === "raster") {
      const raster = s.document?.raster;
      if (
        raster &&
        typeof raster === "object" &&
        !Array.isArray(raster) &&
        (raster as { mode?: unknown }).mode === "live"
      ) {
        return "Live Raster";
      }
      return "Raster";
    }
    return catalogGeometryLabel(catalogGeometryKind(s));
  }
  if (st === "legislation") return "Legislation";
  if (st === "document") return "Document";
  if (st === "webpage") return "Webpage";
  return st ? st.charAt(0).toUpperCase() + st.slice(1) : "—";
}

/** Public catalog id stored on a Group pointer row. Public visibility stays public. */
export function linkedPublicCatalogSourceId(source: {
  document?: Record<string, unknown> | null;
}): string | null {
  const raw = source.document?.linkedPublicSourceId;
  return typeof raw === "string" && raw.trim() ? raw.trim() : null;
}
