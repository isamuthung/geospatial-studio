/** Shared helpers for source intelligence metadata in catalog UI and search. */

import { POLICY_PROCESS_OPTIONS } from "@/lib/catalog-form";
import {
  catalogCoverageKind,
  catalogFieldCount,
  catalogGeometryKind,
  catalogIsIngestedLayer,
  type CatalogGeometryKind,
  type CatalogSource,
} from "@/lib/catalog-types";

export type AgencyJurisdiction = "state" | "federal" | "other";

export type AgencyFocusOption = {
  id: string;
  label: string;
  shortLabel: string;
  jurisdiction: AgencyJurisdiction;
  /** Typical spatial relevance for energy planning in California */
  spatialRelevance: string;
};

/** Canonical agency buckets for California energy / policy sourcing. */
export const AGENCY_FOCUS_OPTIONS: AgencyFocusOption[] = [
  {
    id: "cec",
    label: "California Energy Commission (CEC)",
    shortLabel: "CEC",
    jurisdiction: "state",
    spatialRelevance:
      "Energy infrastructure maps, power plants, transmission, demand forecasting",
  },
  {
    id: "cpuc",
    label: "California Public Utilities Commission (CPUC)",
    shortLabel: "CPUC",
    jurisdiction: "state",
    spatialRelevance:
      "Grid interconnection, utility territories, regulated infrastructure",
  },
  {
    id: "carb",
    label: "California Air Resources Board (CARB)",
    shortLabel: "CARB",
    jurisdiction: "state",
    spatialRelevance:
      "Emissions, air quality, climate-energy policy intersections",
  },
  {
    id: "doc",
    label: "Department of Conservation",
    shortLabel: "DOC",
    jurisdiction: "state",
    spatialRelevance:
      "Oil/gas wells, geothermal resources, land-use restrictions",
  },
  {
    id: "caiso",
    label: "California ISO (CAISO)",
    shortLabel: "CAISO",
    jurisdiction: "state",
    spatialRelevance: "High-voltage grid operations and market-sensitive infrastructure",
  },
  {
    id: "dwr",
    label: "Department of Water Resources",
    shortLabel: "DWR",
    jurisdiction: "state",
    spatialRelevance:
      "Hydroelectric infrastructure, water-energy nexus, regional climate",
  },
  {
    id: "cal_fire",
    label: "CAL FIRE",
    shortLabel: "CAL FIRE",
    jurisdiction: "state",
    spatialRelevance:
      "Wildfire risk zones, transmission hardening, infrastructure planning",
  },
  {
    id: "slc",
    label: "State Lands Commission",
    shortLabel: "SLC",
    jurisdiction: "state",
    spatialRelevance:
      "Public land use for offshore wind, solar, energy corridors",
  },
  {
    id: "eia",
    label: "U.S. Energy Information Administration (EIA)",
    shortLabel: "EIA",
    jurisdiction: "federal",
    spatialRelevance:
      "National and state energy supply, demand, and infrastructure data",
  },
  {
    id: "blm",
    label: "Bureau of Land Management (BLM)",
    shortLabel: "BLM",
    jurisdiction: "federal",
    spatialRelevance:
      "Renewable energy projects on federal public lands in California",
  },
  {
    id: "ferc",
    label: "Federal Energy Regulatory Commission (FERC)",
    shortLabel: "FERC",
    jurisdiction: "federal",
    spatialRelevance:
      "Interstate transmission and natural gas project boundaries",
  },
  {
    id: "epa",
    label: "Environmental Protection Agency (EPA)",
    shortLabel: "EPA",
    jurisdiction: "federal",
    spatialRelevance:
      "GHG emissions, water usage, environmental impact for energy projects",
  },
];

export const AGENCY_JURISDICTION_LABELS: Record<AgencyJurisdiction, string> = {
  state: "California",
  federal: "Federal",
  other: "Other",
};

export function agencyFocusById(id: string): AgencyFocusOption | undefined {
  return AGENCY_FOCUS_OPTIONS.find((a) => a.id === id);
}

export function agencyFocusLabel(id: string | null | undefined): string {
  if (!id) return "—";
  return agencyFocusById(id)?.shortLabel || id;
}

type DocSlice = {
  artifact?: Record<string, unknown>;
  provenance?: Record<string, unknown>;
  sourceIntelligence?: Record<string, unknown>;
  policyProcesses?: Record<string, unknown>[];
};

export function readCatalogDocSlice(
  source: CatalogSource,
): Required<DocSlice> {
  const d = source.document || {};
  return {
    artifact:
      (d.artifact as Record<string, unknown> | undefined) || {},
    provenance:
      (d.provenance as Record<string, unknown> | undefined) || {},
    sourceIntelligence:
      (d.sourceIntelligence as Record<string, unknown> | undefined) || {},
    policyProcesses: Array.isArray(d.policyProcesses)
      ? (d.policyProcesses as Record<string, unknown>[])
      : [],
  };
}

export function getAgencyFocus(source: CatalogSource): string | null {
  const { sourceIntelligence, artifact, provenance } =
    readCatalogDocSlice(source);
  const fromIntel = String(sourceIntelligence.agencyFocus || "").trim();
  if (fromIntel) return fromIntel;
  const publisher = String(source.document?.publisher || "").trim();
  const artifactAgency = String(artifact.agency || "").trim();
  const provAgency = String(provenance.agency || "").trim();
  return artifactAgency || provAgency || publisher || null;
}

export function getPolicyProcessIds(source: CatalogSource): string[] {
  const { policyProcesses } = readCatalogDocSlice(source);
  return policyProcesses
    .map((p) => String(p.processId || p.id || "").trim())
    .filter(Boolean);
}

export function policyProcessLabels(ids: string[]): string[] {
  return ids.map((id) => {
    const known = POLICY_PROCESS_OPTIONS.find((p) => p.id === id);
    return known?.label || id.replace(/_/g, " ");
  });
}

export function catalogSourceSearchBlob(source: CatalogSource): string {
  const { artifact, provenance, sourceIntelligence, policyProcesses } =
    readCatalogDocSlice(source);
  const agencyFocus = getAgencyFocus(source);
  const agencyMeta = agencyFocus ? agencyFocusById(agencyFocus) : null;
  const parts = [
    source.displayTitle,
    source.description,
    source.layerId,
    source.layerKey,
    source.dimension,
    source.sourceType,
    (source.groups || []).join(" "),
    String(source.document?.publisher || ""),
    String(artifact.summary || ""),
    String(artifact.jurisdiction || ""),
    String(artifact.agency || ""),
    String(artifact.citation || ""),
    Array.isArray(artifact.topics) ? artifact.topics.join(" ") : "",
    String(provenance.agency || ""),
    String(provenance.citationAuthority || ""),
    String(sourceIntelligence.spatialSignificance || ""),
    Array.isArray(sourceIntelligence.keywords)
      ? sourceIntelligence.keywords.join(" ")
      : "",
    Array.isArray(sourceIntelligence.entities)
      ? sourceIntelligence.entities.join(" ")
      : "",
    agencyMeta?.label,
    agencyMeta?.shortLabel,
    ...policyProcesses.map((p) =>
      [p.processId, p.label, p.jurisdiction].filter(Boolean).join(" "),
    ),
  ];
  return parts.join(" ").toLowerCase();
}

export type CatalogListFilters = {
  /** Empty / "all" = any source type; otherwise a CatalogSourceTypeId. */
  dataType: string;
  /** Empty / "all" = any dimension (energy, land, …). */
  dimension: string;
  /** Empty / "all" = any geometry; otherwise CatalogGeometryKind. */
  geometry: string;
  query: string;
};

/** Default page size for Catalog lists (admin, home, add-layer). */
export const CATALOG_LIST_PAGE_SIZE = 25;

export const CATALOG_GEOMETRY_FILTERS: {
  id: "all" | CatalogGeometryKind | "raster";
  label: string;
}[] = [
  { id: "all", label: "All" },
  { id: "point", label: "Points" },
  { id: "line", label: "Lines" },
  { id: "polygon", label: "Polygons" },
  { id: "mixed", label: "Mixed" },
  { id: "raster", label: "Raster" },
];

export type CatalogSortId =
  | "updated"
  | "title"
  | "size"
  | "features"
  | "fields";

export const CATALOG_SORT_OPTIONS: { id: CatalogSortId; label: string }[] = [
  { id: "updated", label: "Updated" },
  { id: "title", label: "Title" },
  { id: "size", label: "Size" },
  { id: "features", label: "Features" },
  { id: "fields", label: "Fields" },
];

export const DEFAULT_CATALOG_LIST_FILTERS: CatalogListFilters = {
  dataType: "all",
  dimension: "all",
  geometry: "all",
  query: "",
};

export function catalogListPageCount(
  total: number,
  pageSize = CATALOG_LIST_PAGE_SIZE,
): number {
  return Math.max(1, Math.ceil(Math.max(0, total) / pageSize));
}

export function sliceCatalogListPage<T>(
  items: T[],
  page: number,
  pageSize = CATALOG_LIST_PAGE_SIZE,
): {
  items: T[];
  page: number;
  pageCount: number;
  start: number;
  end: number;
  total: number;
} {
  const total = items.length;
  const pageCount = catalogListPageCount(total, pageSize);
  const safePage = Math.min(Math.max(0, page), pageCount - 1);
  const start = total === 0 ? 0 : safePage * pageSize;
  const sliced = items.slice(start, start + pageSize);
  return {
    items: sliced,
    page: safePage,
    pageCount,
    start,
    end: start + sliced.length,
    total,
  };
}

/** Best numeric byte size for filter/sort (storage preferred, else estimate). */
export function catalogSourceByteSize(source: CatalogSource): number | null {
  if (typeof source.storageBytes === "number" && source.storageBytes > 0) {
    return source.storageBytes;
  }
  if (typeof source.estimatedBytes === "number" && source.estimatedBytes > 0) {
    return source.estimatedBytes;
  }
  const docEst = source.document?.estimatedBytes;
  if (typeof docEst === "number" && docEst > 0) return docEst;
  return null;
}

/** Search + dimension / geospatial type filter. */
export function matchesCatalogListFilters(
  source: CatalogSource,
  filters: CatalogListFilters,
): boolean {
  if (filters.dataType && filters.dataType !== "all") {
    if (source.sourceType !== filters.dataType) return false;
  }
  if (filters.dimension && filters.dimension !== "all") {
    const dim = (source.dimension || "").trim().toLowerCase();
    if (dim !== filters.dimension.trim().toLowerCase()) return false;
  }
  if (filters.geometry && filters.geometry !== "all") {
    if (filters.geometry === "raster") {
      if (catalogCoverageKind(source) !== "raster") return false;
    } else if (
      catalogCoverageKind(source) === "raster" ||
      catalogGeometryKind(source) !== filters.geometry
    ) {
      return false;
    }
  }

  const q = filters.query.trim().toLowerCase();
  if (q && !catalogSourceSearchBlob(source).includes(q)) return false;

  return true;
}

export function sortCatalogSources(
  sources: CatalogSource[],
  sort: CatalogSortId,
): CatalogSource[] {
  const next = [...sources];
  const title = (s: CatalogSource) =>
    (s.displayTitle || s.layerId || "").toLowerCase();
  const updated = (s: CatalogSource) => {
    const t = Date.parse(String(s.updatedAt || ""));
    return Number.isFinite(t) ? t : 0;
  };
  next.sort((a, b) => {
    if (sort === "title") return title(a).localeCompare(title(b));
    if (sort === "size") {
      const ab = catalogSourceByteSize(a) ?? -1;
      const bb = catalogSourceByteSize(b) ?? -1;
      return bb - ab;
    }
    if (sort === "features") {
      return (b.featureCount || 0) - (a.featureCount || 0);
    }
    if (sort === "fields") {
      return catalogFieldCount(b) - catalogFieldCount(a);
    }
    // updated (newest first)
    return updated(b) - updated(a);
  });
  return next;
}

export function catalogListFiltersActive(
  filters: Pick<CatalogListFilters, "dimension" | "geometry" | "query">,
  opts?: { includeDimension?: boolean },
): boolean {
  const includeDimension = opts?.includeDimension !== false;
  return (
    Boolean(filters.query.trim()) ||
    (includeDimension &&
      filters.dimension !== "all" &&
      Boolean(filters.dimension)) ||
    (filters.geometry !== "all" && Boolean(filters.geometry))
  );
}

export type CatalogAdminFilters = CatalogListFilters & {
  ribbon: string;
};

export function readIngestPrep(source: CatalogSource): {
  metadataNotes: string;
  fieldDictionary: string;
  queueStatus: string;
  queueOrder: number;
  stage: string;
  lastError: { stage?: string; message?: string } | null;
  pendingUploadName: string;
} {
  const raw = source.document?.ingestPrep;
  const prep =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const err = prep.lastError;
  return {
    metadataNotes: String(prep.metadataNotes || ""),
    fieldDictionary: String(prep.fieldDictionary || ""),
    queueStatus: String(prep.queueStatus || "draft"),
    queueOrder: Number(prep.queueOrder) || 0,
    stage: String(prep.stage || "idle"),
    lastError:
      err && typeof err === "object" && !Array.isArray(err)
        ? {
            stage: String((err as { stage?: unknown }).stage || ""),
            message: String((err as { message?: unknown }).message || ""),
          }
        : null,
    pendingUploadName: String(prep.pendingUploadName || ""),
  };
}

/** Sources waiting for / mid prep pipeline (not feature-ready). */
export function isUningestedCatalogSource(source: CatalogSource): boolean {
  if (catalogIsIngestedLayer(source)) {
    const prep = readIngestPrep(source);
    return prep.queueStatus === "queued" || prep.queueStatus === "running";
  }
  if (
    source.ingestStatus === "empty" ||
    source.ingestStatus === "error" ||
    source.ingestStatus === "ingesting"
  ) {
    return true;
  }
  const prep = readIngestPrep(source);
  return ["draft", "queued", "running", "error"].includes(prep.queueStatus);
}

export function matchesCatalogAdminFilters(
  source: CatalogSource,
  filters: CatalogAdminFilters,
): boolean {
  if (filters.ribbon === "ready") {
    if (isUningestedCatalogSource(source)) return false;
  } else if (filters.ribbon === "not-loaded") {
    if (!isUningestedCatalogSource(source)) return false;
  }

  return matchesCatalogListFilters(source, filters);
}

export function intelligenceIndexLabel(source: CatalogSource): string {
  const intel = readCatalogDocSlice(source).sourceIntelligence;
  return String(intel.indexStatus || "none");
}

export function intelligenceQualityLabel(source: CatalogSource): string {
  const intel = readCatalogDocSlice(source).sourceIntelligence;
  return String(intel.sourceQuality || "unknown");
}
