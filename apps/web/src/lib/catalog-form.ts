/**
 * Catalog source editor form helpers — field-schema safe.
 *
 * Add Source is one editor (`CatalogSourceEditor`) in four places:
 * Admin Public Catalog, Private / Group Catalog (`AddSourceFlow`),
 * workspace Add Layer, and project onboarding. Change the editor, not a copy.
 */

import {
  catalogIsIngestedLayer,
  type CatalogField,
  type CatalogSource,
} from "@/lib/catalog-types";
import { detectSpatialLink, spatialLinkIngestBlock } from "@/lib/spatial-link";
import { titleCaseWords } from "@/lib/title-case";

export { spatialLinkIngestBlock };

export type CatalogEditorTab =
  | "details"
  | "fields"
  | "inspect"
  | "advanced";

/** Reason a pasted link is not a geospatial service, or null when it is recognized. */
export function layerServiceUrlError(raw: string): string | null {
  const found = detectSpatialLink(raw);
  return found.ok ? null : found.message;
}

/** How the spatial payload is supplied on Add Source / Details. */
export type CatalogAccessMode = "api" | "file";

export function isFileAccessMode(mode: CatalogAccessMode | string): boolean {
  return mode !== "api";
}

/** Detected upload format when Access = File (auto from filename / folder). */
export type CatalogFileKind =
  | "geojson"
  | "geopackage"
  | "shapefile"
  | "filegdb"
  | "geotiff"
  | "csv"
  | "";

export const CATALOG_ACCESS_MODES: {
  id: CatalogAccessMode;
  label: string;
}[] = [
  { id: "api", label: "API" },
  { id: "file", label: "File" },
];

export const LIVE_THRESHOLD_MINUTES = 24 * 60;
export const MONTHLY_REFRESH_MINUTES = 30 * 24 * 60;
/** Default cadence for new catalog sources (not live). */
export const ANNUAL_REFRESH_MINUTES = 365 * 24 * 60;

export const CATALOG_SOURCE_TYPES = [
  { id: "spatial", label: "Spatial" },
  { id: "legislation", label: "Legislation / Policy" },
  { id: "document", label: "Document" },
  { id: "webpage", label: "Webpage" },
] as const;

export type CatalogSourceTypeId = (typeof CATALOG_SOURCE_TYPES)[number]["id"];

export const ARTIFACT_CONTENT_KINDS = [
  { id: "bill", label: "Bill" },
  { id: "statute", label: "Statute" },
  { id: "regulation", label: "Regulation" },
  { id: "ordinance", label: "Ordinance" },
  { id: "policy", label: "Policy" },
  { id: "guidance", label: "Guidance" },
  { id: "report", label: "Report" },
  { id: "webpage", label: "Webpage" },
  { id: "other", label: "Other" },
] as const;

export const POLICY_PROCESS_OPTIONS = [
  { id: "transmission_planning", label: "Transmission Planning" },
  { id: "interconnection", label: "Interconnection" },
  { id: "permitting", label: "Permitting" },
  { id: "land_use", label: "Land Use" },
  { id: "environmental_review", label: "Environmental Review" },
  { id: "rate_design", label: "Rate Design" },
  { id: "resource_planning", label: "Resource Planning" },
  { id: "other", label: "Other" },
] as const;

export const SOURCE_QUALITY_OPTIONS = [
  { id: "unknown", label: "Unknown" },
  { id: "authoritative", label: "Authoritative" },
  { id: "secondary", label: "Secondary" },
  { id: "draft", label: "Draft" },
  { id: "derived", label: "Derived" },
] as const;

/** Publisher and year for a catalog card. Empty when the source has neither. */
export function catalogCitationLine(
  doc: Record<string, unknown> | null | undefined,
): string | null {
  if (!doc) return null;
  const publisher = String(doc.publisher || "").trim();
  const version = String(doc.datasetVersion || "").trim();
  const updated = String(doc.dataLastUpdated || "");
  const year = updated.match(/\b(?:19|20)\d{2}\b/)?.[0] || "";
  const parts = [publisher, version || year].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

export function isSpatialSourceType(
  sourceType: string | null | undefined,
): boolean {
  return (sourceType || "spatial").toLowerCase() === "spatial";
}

export type CatalogFormState = {
  layerId: string;
  displayTitle: string;
  originalTitle: string;
  description: string;
  layerKey: string;
  sourceType: string;
  dimension: string;
  /** Group tags — not comma-typed free text. */
  groups: string[];
  studyBoundary: boolean;
  validated: boolean;
  parentFolder: string;
  childFolder: string;
  extent: string;
  dataProduct: string;
  collectionMethod: string;
  portalFiletype: string;
  tierIFormat: string;
  dataLastUpdated: string;
  dateDownloaded: string;
  publisher: string;
  license: string;
  datasetVersion: string;
  sourceDoc: string;
  webPage: string;
  apiServiceUrl: string;
  baseWebsite: string;
  /** Access mode for Details — API URL vs spatial file upload. */
  accessMode: CatalogAccessMode;
  /** Auto-detected file format when accessMode is file. */
  fileKind: CatalogFileKind;
  /** Raster vs vector, peeked from the upload before ingest. */
  coverageKind: "" | "raster" | "vector" | "image";
  fields: CatalogField[];
  displayField: string;
  documentation: string;
  frequency: string;
  script: string;
  notes: string;
  lastRun: string | null;
  status: string;
  liveEnabled: boolean;
  refreshFrequency: string;
  refreshIntervalMinutes: number;
  lastRefreshedAt: string | null;
  reviewEveryDays: number | "";
  /** Non-spatial / semantic artifact metadata (legislation, docs, …). */
  artifactContentKind: string;
  artifactJurisdiction: string;
  artifactAgency: string;
  artifactCitation: string;
  artifactEffectiveDate: string;
  artifactPublishedDate: string;
  artifactTopics: string;
  artifactLanguage: string;
  artifactSummary: string;
  /** Preserve indexing status across saves — never reset blindly. */
  artifactEmbeddingStatus: string;
  /** Provenance / source intelligence (shared spatial + semantic). */
  provenanceCanonicalUrl: string;
  provenanceSourceDocumentUrl: string;
  provenanceCitationAuthority: string;
  provenanceRetrievedAt: string;
  provenanceContentHash: string;
  provenanceReviewStatus: string;
  provenanceNotes: string;
  intelligenceKeywords: string;
  intelligenceEntities: string;
  intelligenceGeographyHints: string;
  intelligencePolicySectors: string;
  intelligenceSpatialSignificance: string;
  intelligenceAgencyFocus: string;
  intelligenceSourceQuality: string;
  intelligenceIndexStatus: string;
  intelligenceIndexVersion: number;
  intelligenceIndexedAt: string;
  policyProcessIds: string[];
  policyProcessJurisdiction: string;
  policyProcessTimeline: string;
  /** Saved Stage 1 AI notes (not sent until Ingest now / Run queue). */
  metadataNotes: string;
  /** Saved Stage 2 field dictionary (sent only after ingest discovers columns). */
  fieldDictionary: string;
  /** CSV points: headers + chosen lat/lon (WGS84). */
  csvColumns: string[];
  csvLatField: string;
  csvLonField: string;
};

/** Suggested group chips (users can still create custom ones). */
export const CATALOG_GROUP_SUGGESTIONS = [
  "california",
  "energy",
  "land",
  "environment",
  "reference",
] as const;

export const ADVANCED_EXTENTS = [
  "State",
  "Regional",
  "County",
  "Local",
  "National",
] as const;

/** How the features were obtained — keep in sync with AI enum + normalize_document. */
export const ADVANCED_COLLECTION_METHODS = [
  "API",
  "Geoservice / GeoPackage",
] as const;

export type AdvancedCollectionMethod =
  (typeof ADVANCED_COLLECTION_METHODS)[number];

export function collectionMethodForAccessMode(
  mode: CatalogAccessMode | "manual",
): AdvancedCollectionMethod {
  return mode === "api" ? "API" : "Geoservice / GeoPackage";
}

export function portalFiletypeForAccessMode(
  mode: CatalogAccessMode,
  fileKind: CatalogFileKind = "",
): string {
  if (mode === "api") return "";
  switch (fileKind) {
    case "geojson":
      return "GeoJSON";
    case "geopackage":
      return "GeoPackage";
    case "shapefile":
      return "Shapefile ZIP";
    case "filegdb":
      return "FileGDB ZIP";
    case "geotiff":
      return "Raster";
    case "csv":
      return "CSV Points";
    default:
      return "Spatial file";
  }
}

export function accessModeFromSource(opts: {
  apiServiceUrl: string;
  portalFiletype?: string | null;
  pendingUploadName?: string | null;
}): CatalogAccessMode {
  if (opts.apiServiceUrl.trim()) return "api";
  const name = String(opts.pendingUploadName || "").toLowerCase();
  const portal = String(opts.portalFiletype || "").toLowerCase();
  if (
    name ||
    portal.includes("shapefile") ||
    portal.includes("gpkg") ||
    portal.includes("geopackage") ||
    portal.includes("geojson") ||
    portal.includes("csv") ||
    portal.includes("gdb") ||
    portal.includes("spatial")
  ) {
    return "file";
  }
  return "file";
}

export function fileKindFromSource(opts: {
  portalFiletype?: string | null;
  pendingUploadName?: string | null;
}): CatalogFileKind {
  const name = String(opts.pendingUploadName || "").toLowerCase();
  const portal = String(opts.portalFiletype || "").toLowerCase();
  if (name.endsWith(".csv") || portal.includes("csv")) return "csv";
  if (
    name.endsWith(".tif") ||
    name.endsWith(".tiff") ||
    name.endsWith(".img") ||
    portal.includes("raster") ||
    portal.includes("geotiff")
  ) {
    return "geotiff";
  }
  if (name.includes(".gdb") || portal.includes("gdb")) return "filegdb";
  if (name.endsWith(".zip") || portal.includes("shapefile")) return "shapefile";
  if (
    name.endsWith(".gpkg") ||
    portal.includes("gpkg") ||
    portal.includes("geopackage")
  ) {
    return "geopackage";
  }
  if (
    name.endsWith(".geojson") ||
    name.endsWith(".json") ||
    portal.includes("geojson")
  ) {
    return "geojson";
  }
  return "";
}

export function normalizeCollectionMethod(
  value: string | null | undefined,
  hasApiUrl = false,
): AdvancedCollectionMethod | "" {
  // Access mode wins: FeatureServer URL ⇒ API; otherwise file geoservice.
  if (hasApiUrl) return "API";
  const raw = String(value || "").trim();
  if (!raw) return "";
  if (raw === "Geoservice / GeoPackage") return raw;
  return "Geoservice / GeoPackage";
}

export function normalizeExtent(
  value: string | null | undefined,
): (typeof ADVANCED_EXTENTS)[number] | "" {
  const raw = String(value || "").trim();
  if (!raw) return "";
  if ((ADVANCED_EXTENTS as readonly string[]).includes(raw)) {
    return raw as (typeof ADVANCED_EXTENTS)[number];
  }
  const lower = raw.toLowerCase();
  if (
    lower === "usa" ||
    lower === "us" ||
    lower === "united states" ||
    lower === "nationwide" ||
    lower === "country"
  ) {
    return "National";
  }
  if (lower === "statewide" || lower === "ca" || lower === "california") {
    return "State";
  }
  return "";
}

export const EMPTY_CATALOG_FORM: CatalogFormState = {
  layerId: "",
  displayTitle: "",
  originalTitle: "",
  description: "",
  layerKey: "",
  sourceType: "spatial",
  dimension: "",
  groups: [],
  studyBoundary: false,
  validated: false,
  parentFolder: "",
  childFolder: "",
  extent: "",
  dataProduct: "",
  collectionMethod: "",
  portalFiletype: "",
  tierIFormat: "",
  dataLastUpdated: "",
  dateDownloaded: "",
  publisher: "",
  license: "",
  datasetVersion: "",
  sourceDoc: "",
  webPage: "",
  apiServiceUrl: "",
  baseWebsite: "",
  accessMode: "api",
  fileKind: "",
  coverageKind: "",
  fields: [],
  displayField: "",
  documentation: "",
  frequency: "",
  script: "",
  notes: "",
  lastRun: null,
  status: "published",
  liveEnabled: false,
  refreshFrequency: "",
  refreshIntervalMinutes: ANNUAL_REFRESH_MINUTES,
  lastRefreshedAt: null,
  reviewEveryDays: "",
  artifactContentKind: "",
  artifactJurisdiction: "",
  artifactAgency: "",
  artifactCitation: "",
  artifactEffectiveDate: "",
  artifactPublishedDate: "",
  artifactTopics: "",
  artifactLanguage: "",
  artifactSummary: "",
  artifactEmbeddingStatus: "none",
  provenanceCanonicalUrl: "",
  provenanceSourceDocumentUrl: "",
  provenanceCitationAuthority: "",
  provenanceRetrievedAt: "",
  provenanceContentHash: "",
  provenanceReviewStatus: "unreviewed",
  provenanceNotes: "",
  intelligenceKeywords: "",
  intelligenceEntities: "",
  intelligenceGeographyHints: "",
  intelligencePolicySectors: "",
  intelligenceSpatialSignificance: "",
  intelligenceAgencyFocus: "",
  intelligenceSourceQuality: "unknown",
  intelligenceIndexStatus: "none",
  intelligenceIndexVersion: 0,
  intelligenceIndexedAt: "",
  policyProcessIds: [],
  policyProcessJurisdiction: "",
  policyProcessTimeline: "",
  metadataNotes: "",
  fieldDictionary: "",
  csvColumns: [],
  csvLatField: "",
  csvLonField: "",
};

/** Fresh Add Source form — Date Downloaded defaults to today. */
export function newCatalogForm(
  overrides: Partial<CatalogFormState> = {},
): CatalogFormState {
  return {
    ...EMPTY_CATALOG_FORM,
    dateDownloaded: new Date().toISOString().slice(0, 10),
    ...overrides,
  };
}

/** Stable system id when the form leaves layerId blank. */
export function allocateCatalogLayerId(prefix: "LAY" | "PRIV" = "LAY"): string {
  const rand =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 10).toUpperCase()
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();
  return `${prefix}-${rand}`;
}

/** Map a stored source into the editor without inventing aliases/types. */
export function catalogFormFromSource(s: CatalogSource): CatalogFormState {
  const d = s.document || {};
  const ingestion =
    (d.ingestion as Record<string, string | null | undefined> | undefined) ||
    {};
  const live =
    (d.liveData as Record<string, unknown> | undefined) || {};
  const fields = Array.isArray(d.fields)
    ? (d.fields as CatalogField[]).map((f) => ({
        name: f.name || "",
        // Preserve empty alias — do not coerce to name here.
        alias: typeof f.alias === "string" ? f.alias : "",
        type: f.type || "string",
        description:
          typeof f.description === "string" ? f.description : "",
      }))
    : [];
  const apiUrl = s.apiServiceUrl || "";
  const artifact =
    (d.artifact as Record<string, unknown> | undefined) || {};
  const provenance =
    (d.provenance as Record<string, unknown> | undefined) || {};
  const intelligence =
    (d.sourceIntelligence as Record<string, unknown> | undefined) || {};
  const policyProcesses = Array.isArray(d.policyProcesses)
    ? (d.policyProcesses as Record<string, unknown>[])
    : [];
  const topicsRaw = artifact.topics;
  const topicsStr = Array.isArray(topicsRaw)
    ? topicsRaw.map((t) => String(t).trim()).filter(Boolean).join(", ")
    : String(topicsRaw || "");
  const listJoin = (raw: unknown) =>
    Array.isArray(raw)
      ? raw.map((t) => String(t).trim()).filter(Boolean).join(", ")
      : String(raw || "");
  return {
    layerId: s.layerId,
    displayTitle: s.displayTitle || "",
    originalTitle: s.originalTitle || "",
    description: s.description || "",
    layerKey: s.layerKey || "",
    sourceType: s.sourceType || "spatial",
    dimension: s.dimension || "",
    groups: Array.isArray(s.groups)
      ? s.groups.map((g) => String(g).trim()).filter(Boolean)
      : [],
    studyBoundary: Boolean(s.studyBoundary),
    validated: Boolean(s.validated),
    parentFolder: String(d.parentFolder || ""),
    childFolder: String(d.childFolder || ""),
    extent: normalizeExtent(String(d.extent || "")),
    dataProduct: String(d.dataProduct || ""),
    collectionMethod: normalizeCollectionMethod(
      String(d.collectionMethod || ""),
      Boolean(apiUrl.trim()),
    ),
    portalFiletype: String(d.portalFiletype || ""),
    tierIFormat: String(d.tierIFormat || ""),
    dataLastUpdated: String(d.dataLastUpdated || ""),
    dateDownloaded: String(d.dateDownloaded || ""),
    publisher: String(d.publisher || ""),
    license: String(d.license || ""),
    datasetVersion: String(d.datasetVersion || ""),
    sourceDoc: String(d.sourceDoc || ""),
    webPage: String(d.webPage || ""),
    apiServiceUrl: apiUrl,
    baseWebsite: String(d.baseWebsite || ""),
    accessMode: accessModeFromSource({
      apiServiceUrl: apiUrl,
      portalFiletype:
        typeof d.portalFiletype === "string" ? d.portalFiletype : null,
      pendingUploadName:
        typeof (d.ingestPrep as { pendingUploadName?: string } | undefined)
          ?.pendingUploadName === "string"
          ? (d.ingestPrep as { pendingUploadName: string }).pendingUploadName
          : null,
    }),
    fileKind: fileKindFromSource({
      portalFiletype:
        typeof d.portalFiletype === "string" ? d.portalFiletype : null,
      pendingUploadName:
        typeof (d.ingestPrep as { pendingUploadName?: string } | undefined)
          ?.pendingUploadName === "string"
          ? (d.ingestPrep as { pendingUploadName: string }).pendingUploadName
          : null,
    }),
    coverageKind:
      d.coverageKind === "raster" || d.coverageKind === "image"
        ? d.coverageKind
        : "",
    fields,
    displayField: String(d.displayField || ""),
    documentation: String(d.documentation || ""),
    frequency: String(ingestion.frequency || ""),
    script: String(ingestion.script || ""),
    notes: String(ingestion.notes || ""),
    lastRun: ingestion.lastRun ? String(ingestion.lastRun) : null,
    status: s.status || "published",
    liveEnabled: Boolean(live.enabled),
    refreshFrequency: String(live.refreshFrequency || ""),
    refreshIntervalMinutes: Math.max(
      5,
      Number(live.refreshIntervalMinutes) || ANNUAL_REFRESH_MINUTES,
    ),
    lastRefreshedAt: live.lastRefreshedAt
      ? String(live.lastRefreshedAt)
      : null,
    reviewEveryDays:
      d.reviewEveryDays === null || d.reviewEveryDays === undefined
        ? ""
        : Number(d.reviewEveryDays) || "",
    artifactContentKind: String(artifact.contentKind || ""),
    artifactJurisdiction: String(artifact.jurisdiction || ""),
    artifactAgency: String(artifact.agency || ""),
    artifactCitation: String(artifact.citation || ""),
    artifactEffectiveDate: String(artifact.effectiveDate || ""),
    artifactPublishedDate: String(artifact.publishedDate || ""),
    artifactTopics: topicsStr,
    artifactLanguage: String(artifact.language || ""),
    artifactSummary: String(artifact.summary || ""),
    artifactEmbeddingStatus: String(artifact.embeddingStatus || "none"),
    provenanceCanonicalUrl: String(provenance.canonicalUrl || ""),
    provenanceSourceDocumentUrl: String(provenance.sourceDocumentUrl || ""),
    provenanceCitationAuthority: String(provenance.citationAuthority || ""),
    provenanceRetrievedAt: String(provenance.retrievedAt || ""),
    provenanceContentHash: String(provenance.contentHash || ""),
    provenanceReviewStatus: String(provenance.reviewStatus || "unreviewed"),
    provenanceNotes: String(provenance.notes || ""),
    intelligenceKeywords: listJoin(intelligence.keywords),
    intelligenceEntities: listJoin(intelligence.entities),
    intelligenceGeographyHints: listJoin(intelligence.geographyHints),
    intelligencePolicySectors: listJoin(intelligence.policySectors),
    intelligenceSpatialSignificance: String(
      intelligence.spatialSignificance || "",
    ),
    intelligenceAgencyFocus: String(intelligence.agencyFocus || ""),
    intelligenceSourceQuality: String(intelligence.sourceQuality || "unknown"),
    intelligenceIndexStatus: String(intelligence.indexStatus || "none"),
    intelligenceIndexVersion: Number(intelligence.indexVersion) || 0,
    intelligenceIndexedAt: String(intelligence.indexedAt || ""),
    policyProcessIds: policyProcesses
      .map((p) => String(p.processId || p.id || "").trim())
      .filter(Boolean),
    policyProcessJurisdiction: String(
      policyProcesses[0]?.jurisdiction || "",
    ),
    policyProcessTimeline: String(policyProcesses[0]?.timelinePeriod || ""),
    metadataNotes: String(
      (d.ingestPrep as { metadataNotes?: string } | undefined)?.metadataNotes ||
        "",
    ),
    fieldDictionary: String(
      (d.ingestPrep as { fieldDictionary?: string } | undefined)
        ?.fieldDictionary || "",
    ),
    csvColumns: Array.isArray(
      (d.ingestPrep as { csvColumns?: unknown } | undefined)?.csvColumns,
    )
      ? (
          (d.ingestPrep as { csvColumns: unknown[] }).csvColumns as unknown[]
        )
          .map((c) => String(c).trim())
          .filter(Boolean)
      : [],
    csvLatField: String(
      (d.ingestPrep as { csvLatField?: string } | undefined)?.csvLatField || "",
    ),
    csvLonField: String(
      (d.ingestPrep as { csvLonField?: string } | undefined)?.csvLonField || "",
    ),
  };
}

/** Serialize form → upsert body. Fields are sent exactly as edited (no alias regen). */
export function catalogFormToDocument(
  form: CatalogFormState,
  existingDocument?: Record<string, unknown> | null,
) {
  const spatial = isSpatialSourceType(form.sourceType);
  const apiUrl =
    spatial && form.accessMode === "api"
      ? form.apiServiceUrl.trim() || null
      : null;
  const priorIntel = existingDocument?.sourceIntelligence;
  const priorProcesses = existingDocument?.policyProcesses;
  return {
    layerId: form.layerId.trim(),
    displayTitle: form.displayTitle.trim(),
    originalTitle: form.originalTitle.trim() || null,
    description: form.description.trim() || null,
    layerKey: form.layerKey.trim() || null,
    sourceType: form.sourceType,
    dimension: form.dimension || null,
    groups: form.groups.map((g) => g.trim()).filter(Boolean),
    studyBoundary: spatial ? form.studyBoundary : false,
    validated: form.validated,
    parentFolder: form.parentFolder.trim() || null,
    childFolder: form.childFolder.trim() || null,
    extent: form.extent.trim() || null,
    dataProduct: form.dataProduct.trim() || null,
    collectionMethod: form.collectionMethod.trim() || null,
    portalFiletype:
      form.portalFiletype.trim() ||
      portalFiletypeForAccessMode(form.accessMode, form.fileKind) ||
      null,
    tierIFormat: form.tierIFormat.trim() || null,
    dataLastUpdated: form.dataLastUpdated.trim() || null,
    dateDownloaded: form.dateDownloaded.trim() || null,
    publisher: form.publisher.trim() || null,
    license: form.license.trim() || null,
    datasetVersion: form.datasetVersion.trim() || null,
    sourceDoc: form.sourceDoc.trim() || null,
    webPage: form.webPage.trim() || null,
    apiServiceUrl: apiUrl,
    baseWebsite: form.baseWebsite.trim() || null,
    fields: form.fields
      .filter((f) => f.name.trim())
      .map((f) => ({
        name: f.name.trim(),
        alias: f.alias, // may be empty — server must not force to name
        type: f.type.trim() || "string",
        description: (f.description || "").trim(),
      })),
    displayField: form.displayField.trim() || null,
    documentation: form.documentation,
    ingestion: {
      frequency: form.frequency.trim() || null,
      script: form.script.trim() || null,
      notes: form.notes.trim() || null,
      lastRun: form.lastRun,
    },
    liveData: {
      // Catalog uploads stay static. Connected feeds belong in Services.
      enabled: false,
      refreshFrequency: "Static",
      refreshIntervalMinutes: ANNUAL_REFRESH_MINUTES,
      lastRefreshedAt: form.lastRefreshedAt,
    },
    reviewEveryDays:
      form.reviewEveryDays === "" ? null : Number(form.reviewEveryDays) || null,
    status: form.status,
    artifact: {
      contentKind: form.artifactContentKind.trim() || null,
      jurisdiction: form.artifactJurisdiction.trim() || null,
      agency: null,
      citation: form.artifactCitation.trim() || null,
      effectiveDate: form.artifactEffectiveDate.trim() || null,
      publishedDate: form.artifactPublishedDate.trim() || null,
      topics: form.artifactTopics
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean),
      language: form.artifactLanguage.trim() || null,
      summary: form.artifactSummary.trim() || null,
      // Preserve prior embedding/index status — never hard-reset on save.
      embeddingStatus: form.artifactEmbeddingStatus.trim() || "none",
    },
    provenance: {
      canonicalUrl: form.provenanceCanonicalUrl.trim() || null,
      sourceDocumentUrl: form.provenanceSourceDocumentUrl.trim() || null,
      publisher: form.publisher.trim() || null,
      agency: null,
      citationAuthority: form.provenanceCitationAuthority.trim() || null,
      retrievedAt: form.provenanceRetrievedAt.trim() || null,
      contentHash: form.provenanceContentHash.trim() || null,
      reviewStatus: form.provenanceReviewStatus.trim() || "unreviewed",
      notes: form.provenanceNotes.trim() || null,
    },
    ...(priorIntel && typeof priorIntel === "object" && !Array.isArray(priorIntel)
      ? { sourceIntelligence: priorIntel }
      : {}),
    ...(Array.isArray(priorProcesses) ? { policyProcesses: priorProcesses } : {}),
    ...(existingDocument?.coverageKind === "image" || form.coverageKind === "image"
      ? { coverageKind: "image" as const }
      : existingDocument?.coverageKind === "raster" ||
          form.fileKind === "geotiff" ||
          form.coverageKind === "raster"
        ? { coverageKind: "raster" as const }
        : {}),
    ...(existingDocument?.image &&
    typeof existingDocument.image === "object" &&
    !Array.isArray(existingDocument.image)
      ? { image: existingDocument.image }
      : {}),
    ...(existingDocument?.raster &&
    typeof existingDocument.raster === "object" &&
    !Array.isArray(existingDocument.raster)
      ? { raster: existingDocument.raster }
      : {}),
    // Caller should merge with existing ingestPrep so queueStatus/order survive.
    ingestPrep: {
      metadataNotes: form.metadataNotes.trim(),
      fieldDictionary: form.fieldDictionary.trim(),
      ...(form.fileKind === "csv"
        ? {
            csvColumns: form.csvColumns,
            csvLatField: form.csvLatField.trim() || null,
            csvLonField: form.csvLonField.trim() || null,
          }
        : {}),
    },
  };
}

/** Merge form AI texts into prior document.ingestPrep (keeps queue flags). */
export function mergeIngestPrepForSave(
  form: CatalogFormState,
  existingDocument?: Record<string, unknown> | null,
): Record<string, unknown> {
  const prior = existingDocument?.ingestPrep;
  const base =
    prior && typeof prior === "object" && !Array.isArray(prior)
      ? { ...(prior as Record<string, unknown>) }
      : {};
  return {
    ...base,
    metadataNotes: form.metadataNotes.trim(),
    fieldDictionary: form.fieldDictionary.trim(),
    ...(form.fileKind === "csv"
      ? {
          csvColumns: form.csvColumns,
          csvLatField: form.csvLatField.trim() || null,
          csvLonField: form.csvLonField.trim() || null,
        }
      : {}),
  };
}

/** Title-case alias for Generate Missing Aliases / new rows. */
export function generateFieldAlias(name: string): string {
  const cleaned = name.replace(/[_./-]+/g, " ").replace(/\s+/g, " ").trim();
  return titleCaseWords(cleaned || name);
}

export function generateMissingAliases(fields: CatalogField[]): CatalogField[] {
  return fields.map((f) =>
    f.name.trim() && !f.alias.trim()
      ? { ...f, alias: generateFieldAlias(f.name) }
      : f,
  );
}

export function blankFieldRow(): CatalogField {
  return { name: "", alias: "", type: "string", description: "" };
}

/** Infer a simple type from sample cell values (suggestion only). */
export function inferTypeFromSamples(values: unknown[]): string {
  const nonNull = values.filter((v) => v !== null && v !== undefined && v !== "");
  if (!nonNull.length) return "string";
  if (nonNull.every((v) => typeof v === "boolean" || v === "true" || v === "false")) {
    return "boolean";
  }
  if (
    nonNull.every((v) => typeof v === "number" || (typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v)))
  ) {
    const asNum = nonNull.map((v) => Number(v));
    return asNum.every((n) => Number.isInteger(n)) ? "integer" : "number";
  }
  return "string";
}

/** Shorter than one calendar day ⇒ LIVE. */

export type RefreshPreset = {
  id: string;
  label: string;
  minutes: number;
  live: boolean;
};

/** Presets for the Refresh Rate tab. */
export const REFRESH_RATE_PRESETS: RefreshPreset[] = [
  { id: "5m", label: "Every 5 Minutes", minutes: 5, live: true },
  { id: "15m", label: "Every 15 Minutes", minutes: 15, live: true },
  { id: "1h", label: "Hourly", minutes: 60, live: true },
  { id: "6h", label: "Every 6 Hours", minutes: 6 * 60, live: true },
  {
    id: "1d",
    label: "Daily (Not Live)",
    minutes: LIVE_THRESHOLD_MINUTES,
    live: false,
  },
  { id: "3d", label: "Every 3 Days", minutes: 3 * 24 * 60, live: false },
  { id: "1w", label: "Weekly", minutes: 7 * 24 * 60, live: false },
  { id: "2w", label: "Every 2 Weeks", minutes: 14 * 24 * 60, live: false },
  {
    id: "1mo",
    label: "Monthly",
    minutes: MONTHLY_REFRESH_MINUTES,
    live: false,
  },
  {
    id: "3mo",
    label: "Quarterly",
    minutes: 90 * 24 * 60,
    live: false,
  },
  {
    id: "1y",
    label: "Annually",
    minutes: ANNUAL_REFRESH_MINUTES,
    live: false,
  },
];

export function formatRefreshInterval(minutes: number): string {
  if (minutes < 60) return `Every ${minutes} Min`;
  if (minutes < 24 * 60) {
    const h = Math.round(minutes / 60);
    return h === 1 ? "Hourly" : `Every ${h} Hours`;
  }
  const days = Math.round(minutes / (24 * 60));
  if (days === 1) return "Daily";
  if (days === 7) return "Weekly";
  if (days === 14) return "Every 2 Weeks";
  if (days >= 28 && days <= 31) return "Monthly";
  if (days >= 360 && days <= 370) return "Annually";
  return `Every ${days} Days`;
}

export function isLiveInterval(minutes: number | null | undefined): boolean {
  if (minutes == null || minutes <= 0) return false;
  return minutes < LIVE_THRESHOLD_MINUTES;
}

export function isLiveSource(s: CatalogSource): boolean {
  if (typeof s.isLive === "boolean") return s.isLive;
  const live = s.document?.liveData as
    | { enabled?: boolean; refreshIntervalMinutes?: number }
    | undefined;
  const minutes =
    s.refreshIntervalMinutes ??
    (live?.refreshIntervalMinutes != null
      ? Number(live.refreshIntervalMinutes)
      : null);
  if (minutes != null && Number.isFinite(minutes)) {
    return isLiveInterval(minutes);
  }
  return Boolean(live?.enabled);
}

export function isSourceIngested(s: CatalogSource | null | undefined): boolean {
  if (!s) return false;
  return catalogIsIngestedLayer(s);
}

export function updateDueChip(s: CatalogSource): string | null {
  const days = s.document?.reviewEveryDays;
  if (days === null || days === undefined || days === "") return null;
  const n = Number(days);
  if (!Number.isFinite(n) || n <= 0) return null;
  const updated = new Date(s.updatedAt).getTime();
  if (!Number.isFinite(updated)) return null;
  const dueAt = updated + n * 24 * 60 * 60 * 1000;
  if (Date.now() < dueAt) return null;
  return "Update Due";
}

export const CATALOG_INPUT_CLS =
  "h-8 w-full rounded-md border border-zinc-300 bg-white px-2 text-xs text-zinc-900 outline-none focus:border-[var(--accent)] focus:ring-1 focus:ring-[var(--accent-ring)]";
export const CATALOG_AREA_CLS =
  "w-full rounded-md border border-zinc-300 bg-white px-2 py-1.5 text-xs text-zinc-900 outline-none focus:border-[var(--accent)] focus:ring-1 focus:ring-[var(--accent-ring)]";
export const CATALOG_BTN_ACCENT =
  "btn-accent disabled:opacity-60";
export const CATALOG_BTN_GHOST =
  "inline-flex items-center gap-1.5 rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50 disabled:opacity-60";
export const CATALOG_BTN_ICON =
  "inline-flex size-8 items-center justify-center rounded-md border border-zinc-300 bg-white text-zinc-600 hover:bg-zinc-50 disabled:opacity-60";
/** Compact accent for Catalog ribbon (same paint as btn-accent, Pending-sized). */
export const CATALOG_BTN_ACCENT_COMPACT =
  "btn-accent !rounded-md !px-2.5 !py-1.5 disabled:opacity-60";
/** Destructive / stop control for Catalog ribbon. */
export const CATALOG_BTN_DANGER_COMPACT =
  "inline-flex items-center gap-1.5 rounded-md border border-red-600 bg-red-600 px-2.5 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-red-700 hover:border-red-700 disabled:opacity-60";
