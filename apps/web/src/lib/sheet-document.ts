/**
 * Clean AI — build a cleaned dataset from one or more project layers.
 * Tab chrome + session live on the workspace snapshot.
 */

import type { Geometry } from "geojson";

import { analysisResultWorkbookLayout } from "@/lib/analysis-result-sheets";
import { isSheetsDerivedLayerIds } from "@/lib/feature-ids";
import {
  sheetColumnFilterIsActive,
  cloneSheetColumnFilter,
  type SheetColumnFilterState,
} from "@/lib/sheet-column-filter";
import { normalizeDocsHref } from "@/lib/design-docs-links";
import {
  parseSheetVisualAssets,
  type SheetVisualAsset,
} from "@/lib/sheet-visual-assets";

export type SheetFieldType =
  | "string"
  | "number"
  | "boolean"
  | "enum"
  | "geometry";

/** User-assigned location role. Keeps the column on the far right even if the name is generic. */
export type SheetGeoRole = "lat" | "lon" | "address" | "geometry";

/** When the web hunt has no usable answer. */
export type SheetFindMissMode = "empty" | "label";
export type SheetFindBooleanFormat = "true_false" | "yes_no";
export const SHEET_FIND_DEFAULT_MISS_LABEL = "Not found";

export type SheetSourceHue =
  | "sky"
  | "amber"
  | "emerald"
  | "rose"
  | "violet";

export const SHEET_SOURCE_HUES: SheetSourceHue[] = [
  "sky",
  "amber",
  "emerald",
  "rose",
  "violet",
];

export type SheetSource = {
  key: string;
  projectLayerId: string;
  title: string;
  /** Optional palette hue for left pane + matching Edit Values columns. */
  hue?: SheetSourceHue;
};

export type SheetOutputField = {
  id: string;
  name: string;
  alias: string;
  /** Optional human description (New Dataset only). */
  description?: string;
  type: SheetFieldType;
  /** Latitude, longitude, address, or geometry. Set from Role → Geospatial Data. */
  geoRole?: SheetGeoRole;
  sources: { sourceKey: string; field: string }[];
  enumValues?: string[];
  valueRule?:
    | { kind: "passthrough" }
    | { kind: "coalesce" }
    | { kind: "ai_fuse_string" }
    | { kind: "number_format"; decimals: number }
    | { kind: "constant"; value: string | number | boolean }
    /** Fill from row matchStatus (Match / Only A / Only B). */
    | {
        kind: "by_match_status";
        when: Array<"matched" | "only_a" | "only_b">;
        value: string | number | boolean;
        /** Used when status is not in `when` (incl. single-source). Default null. */
        otherwise?: string | number | boolean | null;
      }
    | { kind: "manual" }
    /** Empty custom column filled by Dataset AI Find (web hunt). */
    | {
        kind: "find_metric";
        question: string;
        unit?: string;
        identityFieldId?: string;
        sourceFieldId?: string;
        missMode?: SheetFindMissMode;
        missLabel?: string;
        booleanFormat?: SheetFindBooleanFormat;
      }
    /** Paired URL / PDF citation for a Find Metric answer column. */
    | { kind: "find_metric_source"; answerFieldId: string }
    /** Point-in-polygon: copy a field from a polygon dataset (clipped or catalog). */
    | {
        kind: "spatial_within";
        polygonLayerId: string;
        nameField: string;
        catalogLayerId?: string;
        /** Distinct overlapping names: comma-join, pick by area, or leave empty. */
        overlapMode?: SheetPolygonOverlapMode;
        /** Point outside every polygon: write "Not Applicable" or leave empty. */
        missMode?: SheetPolygonMissMode;
      }
    /** Area of this row's stored polygon. ft² is the international foot. */
    | {
        kind: "polygon_area";
        unit?: "ft2" | "acre" | "mi2" | "m2" | "ha" | "km2";
      }
    /** Length of a line, or the perimeter of a polygon. Feet are 0.3048 m. */
    | {
        kind: "geometry_length";
        unit?: "ft" | "mi" | "m" | "km";
        edge: "length" | "perimeter";
      }
    /** Attribute lookup: match this row's key to another clipped / uploaded table. */
    | {
        kind: "lookup";
        lookupLayerId: string;
        lookupKeyField: string;
        lookupValueField: string;
        rowKeyFieldId: string;
        /** Shown on filled cells (uploaded file name or catalog title). */
        sourceTitle?: string;
        /** Optional original URL (EIA page, data portal, …). */
        sourceUrl?: string;
      }
    /** Match this sheet's key to another workbook sheet and copy / average a column. */
    | {
        kind: "sheet_lookup";
        sheetId: string;
        keyFieldId: string;
        valueFieldId: string;
        rowKeyFieldId: string;
        aggregate?: SheetLookupAggregate;
      };
}

export type SheetLookupAggregate = "first" | "average" | "join";

/** Cap for unique names pulled from another dataset. */
export const SHEET_UNIQUE_VALUES_CAP = 200;
/** Cap when pulling every feature (not distinct). */
export const SHEET_PULL_ALL_CAP = 2000;

export type SheetPullMode = "unique" | "all";

/** How a source-less Dataset AI sheet got its rows. */
export type SheetRowOrigin =
  | { kind: "blank" }
  | {
      kind: "unique_values";
      layerId: string;
      field: string;
      outputFieldId: string;
      mode?: SheetPullMode;
    };;

export type SheetPolygonOverlapMode =
  | "empty"
  | "join"
  | "smallest"
  | "largest";

export type SheetPolygonMissMode = "empty" | "label";

export const SHEET_POLYGON_OUTSIDE_LABEL = "Not Applicable";
export const SHEET_POLYGON_OVERLAP_JOIN = ", ";

export function normalizeSheetPolygonOverlapMode(
  raw: unknown,
): SheetPolygonOverlapMode {
  const v = String(raw ?? "").trim().toLowerCase();
  if (v === "empty" || v === "smallest" || v === "largest") return v;
  return "join";
}

export function normalizeSheetPolygonMissMode(
  raw: unknown,
): SheetPolygonMissMode {
  return String(raw ?? "").trim().toLowerCase() === "empty" ? "empty" : "label";
}

export function joinSheetPolygonOverlapNames(names: string[]): string {
  return names
    .map((v) => String(v || "").trim())
    .filter(Boolean)
    .slice(0, 8)
    .join(SHEET_POLYGON_OVERLAP_JOIN);
}

function manualPolygonCellIsFilled(v: unknown): boolean {
  if (v === undefined || v === null) return false;
  if (typeof v === "string") return v.trim() !== "";
  return true;
}

/** Write overlap names and Not Applicable into cells so Export/Insert Layer keep them. */
export function materializeSheetPolygonFillData(
  session: SheetSession,
): SheetSession {
  const fillByRow = { ...(session.columnFillResults || {}) };
  const manualValues = { ...session.manualValues };
  let changed = false;
  for (const field of session.outputFields) {
    const rule = field.valueRule;
    if (rule?.kind !== "spatial_within") continue;
    const overlapMode = normalizeSheetPolygonOverlapMode(rule.overlapMode);
    const missMode = normalizeSheetPolygonMissMode(rule.missMode);
    for (const [rowId, cells] of Object.entries(fillByRow)) {
      const result = cells?.[field.id];
      if (!result) continue;
      const current = manualValues[rowId]?.[field.id];
      const n = result.overlapN ?? 0;
      const names = (result.overlapValues || [])
        .map((v) => String(v || "").trim())
        .filter(Boolean);
      let nextVal: string | null = null;
      if (overlapMode === "join" && names.length > 1) {
        nextVal = joinSheetPolygonOverlapNames(names);
      } else if (
        missMode === "label" &&
        n === 0 &&
        (result.status === "empty" ||
          result.status === "unmatched" ||
          String(current || result.value || "") === "Outside")
      ) {
        nextVal = SHEET_POLYGON_OUTSIDE_LABEL;
      }
      if (!nextVal) continue;
      const already = String(current ?? "").trim();
      if (already === nextVal) {
        if (result.status !== "answered" || result.value !== nextVal) {
          changed = true;
          fillByRow[rowId] = {
            ...cells,
            [field.id]: { ...result, status: "answered", value: nextVal },
          };
        }
        continue;
      }
      if (manualPolygonCellIsFilled(current) && already !== "Outside") continue;
      changed = true;
      manualValues[rowId] = {
        ...(manualValues[rowId] || {}),
        [field.id]: nextVal,
      };
      fillByRow[rowId] = {
        ...cells,
        [field.id]: { ...result, status: "answered", value: nextVal },
      };
    }
  }
  if (!changed) return session;
  return {
    ...session,
    manualValues,
    columnFillResults: Object.keys(fillByRow).length ? fillByRow : undefined,
  };
}

export type SheetColumnFillStatus =
  | "answered"
  | "empty"
  | "overlap"
  | "unmatched";

export type SheetColumnFillResult = {
  status: SheetColumnFillStatus;
  value: string | number | boolean | null;
  featureId?: string;
  overlapN?: number;
  overlapValues?: string[];
  matchedKey?: string;
};

/** Last completed polygon / table / sheet-lookup fill — skip auto-rerun on tab return. */
export type SheetColumnFillSummary = {
  filled: number;
  skipped: number;
  empty: number;
  overlap: number;
  fieldIds: string[];
  jobKey: string;
  rowCount: number;
  at: number;
};

export type SheetFindResultStatus =
  | "answered"
  | "unknown"
  | "unsupported";

export type SheetFindCellResult = {
  status: SheetFindResultStatus;
  value: string | number | boolean | null;
  url?: string;
  title?: string;
  excerpt?: string;
};

export type SheetFindRunStatus =
  | "pending"
  | "running"
  | "paused"
  | "completed"
  | "error";

export function isSheetFindMetricField(
  field: SheetOutputField | null | undefined,
): boolean {
  return field?.valueRule?.kind === "find_metric";
}

export function isSheetFindMetricSourceField(
  field: SheetOutputField | null | undefined,
): boolean {
  return field?.valueRule?.kind === "find_metric_source";
}

export function isSheetSpatialWithinField(
  field: SheetOutputField | null | undefined,
): boolean {
  return field?.valueRule?.kind === "spatial_within";
}

function polygonOverlapNames(result: SheetColumnFillResult): string[] {
  return (result.overlapValues || [])
    .map((v) => String(v || "").trim())
    .filter(Boolean)
    .slice(0, 8);
}

/** Short in-cell placeholder — not written to the exported value. */
export function sheetPolygonFillPlaceholder(
  result: SheetColumnFillResult | undefined,
): string | null {
  if (!result || result.status === "answered") return null;
  const n = result.overlapN ?? 0;
  const names = polygonOverlapNames(result);
  if (result.status === "overlap") {
    if (names.length) return `Overlap: ${names.join(SHEET_POLYGON_OVERLAP_JOIN)}`;
    return n > 1 ? `Overlap (${n} names)` : "Overlap";
  }
  if (n > 0) return "Blank field";
  if (result.status === "empty" || result.status === "unmatched") {
    return SHEET_POLYGON_OUTSIDE_LABEL;
  }
  return null;
}

/** Hover copy for an empty From Polygon cell after fill has scored the row. */
export function sheetPolygonFillEmptyHint(
  result: SheetColumnFillResult | undefined,
  nameField?: string,
): string | null {
  if (!result || result.status === "answered") return null;
  const n = result.overlapN ?? 0;
  const names = polygonOverlapNames(result);
  if (result.status === "overlap") {
    if (names.length) {
      return `${names.join(SHEET_POLYGON_OVERLAP_JOIN)} overlap this point — left empty (change Overlap in the column recipe)`;
    }
    return n > 1
      ? `${n} polygons cover this point with different names — left empty`
      : "Overlapping polygons with different names — left empty";
  }
  if (n > 0) {
    const field = nameField?.trim();
    return field
      ? `Inside a polygon, but “${field}” is blank on it`
      : "Inside a polygon, but that field is blank";
  }
  if (result.status === "empty" || result.status === "unmatched") {
    return "Not Applicable — outside every polygon in this layer";
  }
  return null;
}

export function isSheetLookupField(
  field: SheetOutputField | null | undefined,
): boolean {
  return field?.valueRule?.kind === "lookup";
}

export function isCrossSheetLookupField(
  field: SheetOutputField | null | undefined,
): boolean {
  return field?.valueRule?.kind === "sheet_lookup";
}

export function isSheetColumnRecipeField(
  field: SheetOutputField | null | undefined,
): boolean {
  return (
    isSheetFindMetricField(field) ||
    isSheetSpatialWithinField(field) ||
    isSheetLookupField(field) ||
    isCrossSheetLookupField(field)
  );
}

/** True when this tab is a blank sheet (no Add Source feature rows). */
export function isSheetWorkbookSession(
  session: SheetSession | null | undefined,
): boolean {
  return Boolean(session && session.sources.length === 0);
}

export function isSheetUniqueValuesField(
  session: SheetSession | null | undefined,
  field: SheetOutputField | null | undefined,
): boolean {
  if (!session || !field) return false;
  return (
    session.rowOrigin?.kind === "unique_values" &&
    session.rowOrigin.outputFieldId === field.id
  );
}

export function sheetFindMetricQuestion(
  field: SheetOutputField | null | undefined,
): string {
  if (field?.valueRule?.kind !== "find_metric") return "";
  return field.valueRule.question.trim();
}

export type SheetMatchStatusFill = "matched" | "only_a" | "only_b";

/** True when the field can exist with no source mappings. */
export function sheetValueRuleFillsWithoutSources(
  rule: SheetOutputField["valueRule"] | undefined,
): boolean {
  return (
    rule?.kind === "constant" ||
    rule?.kind === "by_match_status" ||
    rule?.kind === "find_metric" ||
    rule?.kind === "find_metric_source" ||
    rule?.kind === "spatial_within" ||
    rule?.kind === "lookup" ||
    rule?.kind === "sheet_lookup" ||
    rule?.kind === "manual"
  );
}

export type SheetJoin =
  | { kind: "none" }
  | {
      kind: "match_analysis";
      analysisResultsBlockId: string;
      matchedLayerId: string;
      onlyALayerId: string;
      onlyBLayerId: string;
      /** Original input layers — needed when Only-A / Only-B GeoJSON is empty. */
      sourceALayerId?: string;
      sourceBLayerId?: string;
      geometrySourceKey: string;
    }
  | {
      kind: "manual_key";
      leftKey: string;
      rightKey: string;
      geometrySourceKey: string;
    };

export type SheetHAlign = "left" | "center" | "right";

/** How a cell paints text that does not fit. Stored `overflow` is treated as Cut. */
export type SheetTextWrap = "overflow" | "wrap" | "clip";

/** Default is Cut. Only `"wrap"` wraps; overflow / unset clip at the cell edge. */
export function normalizeSheetTextWrap(
  wrap?: SheetTextWrap | null,
): "wrap" | "clip" {
  return wrap === "wrap" ? "wrap" : "clip";
}

/** Sparse cell chrome (fill / text / align / size / link). Engines do not set this. */
export type SheetCellStyle = {
  fill?: string;
  color?: string;
  align?: SheetHAlign;
  fontSize?: number;
  /** `false` turns off the Header row’s default bold. */
  bold?: boolean;
  italic?: boolean;
  wrap?: SheetTextWrap;
  /** Docs-style hyperlink. `null` means unlinked even if the text looks like a URL. */
  href?: string | null;
  /** Google Sheets-style note on this cell. */
  comment?: string;
  commentAt?: number;
  commentBy?: string;
  /**
   * How a numeric value is shown. The stored value stays the number.
   * Text, a blank, or anything that is not a number is left as written.
   */
  format?: SheetDisplayFormat;
  /**
   * Decimal places shown for a number in this column or cell, with rounding.
   * The stored value stays full precision; filters and Derive use this
   * rounded figure.
   */
  decimals?: number;
};

export type SheetDisplayFormat =
  | "text"
  | "number"
  | "percent"
  | "financial"
  | "scientific";

export function parseSheetDisplayFormat(
  raw: unknown,
): SheetDisplayFormat | null {
  return raw === "text" ||
    raw === "number" ||
    raw === "percent" ||
    raw === "financial" ||
    raw === "scientific"
    ? raw
    : null;
}

/** Default fill for lat / lon / geometry columns (paint-bucket can override). */
export const SHEET_COORDINATE_COLUMN_FILL = "#e8e8ea";

/** Whole-sheet view-only wash. A step darker than the open white grid. */
export const SHEET_LOCKED_SHEET_FILL = "#ececee";

/** First grid row — column titles as ordinary cells (not a frozen header). */
export const SHEET_TITLE_ROW_ID = "__title__";

export function isPlaceholderSheetColumnLabel(label: string): boolean {
  const t = String(label || "").trim();
  return /^column\s+\d+$/i.test(t) || /^field(_\d+)?$/i.test(t);
}

/** Hide the reserved Header row until the sheet has real titles (or sources). */
export function sheetShowsTitleRow(session: SheetSession): boolean {
  if (session.sources.length) return true;
  if (session.join.kind !== "none") return true;
  if (!session.outputFields.length) return false;
  return session.outputFields.some((f) => {
    const label = String(f.alias || f.name || "").trim();
    return label !== "" && !isPlaceholderSheetColumnLabel(label);
  });
}

export function isSheetTitleRow(
  rowId: string | null | undefined,
): boolean {
  return rowId === SHEET_TITLE_ROW_ID;
}

/** Stored when Role → Header is cleared. Omit `headerRowId` to keep the default. */
export const SHEET_HEADER_ROLE_OFF = "__header_off__";

/**
 * The one Header row: bold, filter icon, pinned.
 * Unset uses the title row when the sheet shows one.
 */
export function sheetHeaderRowId(session: SheetSession): string | null {
  const stored = session.sheetView?.headerRowId;
  if (stored === SHEET_HEADER_ROLE_OFF) return null;
  const id = String(stored || "").trim();
  if (id) return id;
  // A blank sheet stays a grid until Role → Header. Sourced sheets keep
  // their title row as the header.
  if (!session.sources.length && session.join.kind === "none") return null;
  return sheetShowsTitleRow(session) ? SHEET_TITLE_ROW_ID : null;
}

export type SheetStage = "fields" | "values";

/** Max named grids inside one Dataset AI workspace tab. */
export const SHEET_SHEET_CAP = 12;
/** Max rows imported from a CSV / Excel upload, or copied by Views → To sheet. */
export const SHEET_TABLE_UPLOAD_ROW_CAP = 8000;
/**
 * Google Sheets allows 10 million cells. A sheet here lives in the project
 * snapshot, so the grid stops lower: 1 million cells, 100,000 rows, 200 columns.
 * The on-screen window stays 100 rows; the rest is stored.
 */
export const SHEET_CELL_CAP = 1_000_000;
export const SHEET_ROW_CAP = 100_000;
export const SHEET_COL_CAP = 200;

export type SheetPasteLimit = "cells" | "rows" | "columns" | "source";

export function sheetPasteLimitLabel(limit: SheetPasteLimit): string {
  if (limit === "source") {
    return "Extra rows were left out — this sheet’s rows come from the map";
  }
  if (limit === "columns") {
    return `Extra columns were left out — a sheet holds ${SHEET_COL_CAP} columns`;
  }
  if (limit === "rows") {
    return `Extra rows were left out — a sheet holds ${SHEET_ROW_CAP.toLocaleString("en-US")} rows`;
  }
  return `Extra cells were left out — a sheet holds ${SHEET_CELL_CAP.toLocaleString("en-US")} cells`;
}

/** Match-result sheet role (Basic Analysis output tabs / Venn). */
export type SheetMatchSheetRole = "matched" | "only_a" | "only_b";

/**
 * Match-result palette for the Basic Analysis map / Venn (Just A rose,
 * Matched purple, Just B blue). Sheet Status cells do not use these fills —
 * Status is a normal text column (Matched / Just A / Just B as values).
 */
export const SHEET_MATCH_SHEET_TINT: Record<
  SheetMatchSheetRole,
  { tab: string; fill: string; color: string }
> = {
  matched: { tab: "#8b5cf6", fill: "#ede9fe", color: "#5b21b6" },
  only_a: { tab: "#e11d48", fill: "#ffe4e6", color: "#9f1239" },
  only_b: { tab: "#3b82f6", fill: "#dbeafe", color: "#1e40af" },
};

export function normalizeSheetMatchSheetRole(
  raw: unknown,
): SheetMatchSheetRole | undefined {
  const v = String(raw || "").trim();
  if (v === "matched" || v === "only_a" || v === "only_b") return v;
  return undefined;
}

/**
 * Per-subsheet view that survives tab switch, click-off, and reload.
 * Undo restores the previous snapshot of these, same as cell edits.
 *
 * Ephemeral (not stored): selection, in-cell edit, Find popover, open
 * menus. Scroll and Load More stay in memory for this visit (tab switches)
 * and reset on a full page reload.
 *
 * Font / align / wrap / fill / text color live on `cellStyles` /
 * `fieldStyles` (sheet document), not here.
 */
export type SheetView = {
  columnFilters?: SheetColumnFilterState[];
  sortFieldId?: string | null;
  sortDir?: "asc" | "desc";
  hiddenFieldIds?: string[];
  pinnedFieldIds?: string[];
  /** Letter-rail drag / Widths cycle. Keys are field ids (or `__status`). */
  columnWidths?: Record<string, number>;
  columnWidthMode?: "content" | "header" | "wide";
  /** Pin through this many body rows (0 = none). */
  frozenThrough?: number;
  /**
   * Row that wears Header (bold, filter icon, pin).
   * Omit = the title row when the sheet has one.
   * `SHEET_HEADER_ROLE_OFF` = no header row.
   */
  headerRowId?: string;
};

/**
 * One Google-Sheets-style grid inside a Dataset AI workbook.
 * The active sheet is also flattened onto `SheetSession` root so existing
 * mutators / ValuesEditor keep working.
 */
export type Sheet = {
  id: string;
  name: string;
  /** Present when this sheet is a Match Within Distance result layer. */
  matchRole?: SheetMatchSheetRole;
  sources: SheetSource[];
  join: SheetJoin;
  outputFields: SheetOutputField[];
  primaryFieldId?: string | null;
  geometryFieldId?: string | null;
  manualValues: Record<
    string,
    Record<string, string | number | boolean | null>
  >;
  aiSuggestions?: Record<string, Record<string, string>>;
  excludedRowIds?: string[];
  workbookRowIds?: string[];
  rowOrigin?: SheetRowOrigin;
  /**
   * Frozen geometries for source-less workbook rows (view extract / snapshot).
   * Preview and Insert Layer use these when `sources` is empty.
   */
  workbookGeometries?: Record<string, Geometry>;
  outputLayerId?: string | null;
  outputLayerContentKey?: string | null;
  outputLayerSaveCount?: number;
  schemaSeedVersion?: number;
  schemaSeededSourceKeys?: string[];
  /**
   * Source fields the user deleted (`A:lat`, `*:utility_name`). Seed / infer
   * will not put these columns back.
   */
  omittedSourceFields?: string[];
  findResults?: Record<string, Record<string, SheetFindCellResult>>;
  findRunId?: string | null;
  findRunStatus?: SheetFindRunStatus | null;
  findIdentityFieldId?: string | null;
  columnFillResults?: Record<string, Record<string, SheetColumnFillResult>>;
  columnFillSummary?: SheetColumnFillSummary;
  cellStyles?: Record<string, Record<string, SheetCellStyle>>;
  fieldStyles?: Record<string, SheetCellStyle>;
  /**
   * Sheet view-lock. Attribute tables start on. Blank sheets start off.
   * Hold the bottom sheet-tab lock to turn it off. While on, the grid is
   * view-only (no cell or header edits).
   */
  lockAllColumns?: boolean;
  /** Legacy per-column exceptions. The sheet tab lock replaces this. */
  unlockedFieldIds?: string[];
  /** Legacy explicit locks. Geospatial columns use `unlockedGeospatialFieldIds`. */
  lockedFieldIds?: string[];
  /**
   * Geospatial columns stay locked after the sheet unlocks unless listed here.
   * Hold that column’s header lock to add it.
   */
  unlockedGeospatialFieldIds?: string[];
  /**
   * Live sheet view: filter / sort / hide / pin.
   * Persisted and undoable — not ephemeral React chrome.
   */
  view?: SheetView;
  statusFieldId?: string | null;
};

export type SheetSession = {
  title: string;
  /** Workbook sheets (Sheet_1…). Absent on legacy snapshots until normalize. */
  sheets?: Sheet[];
  activeSheetId?: string;
  sources: SheetSource[];
  join: SheetJoin;
  stage: SheetStage;
  outputFields: SheetOutputField[];
  /** Display / name column — pinned top, light red. */
  primaryFieldId?: string | null;
  /** Geometry role field — pinned bottom, green; drives geometrySourceKey. */
  geometryFieldId?: string | null;
  /** Sparse overrides: rowId → fieldId → value */
  manualValues: Record<string, Record<string, string | number | boolean | null>>;
  aiSuggestions?: Record<string, Record<string, string>>;
  /**
   * Preview row ids dropped during Edit Values (verify/trash).
   * Excluded from the grid, map focus, Add Layer, and Export.
   */
  excludedRowIds?: string[];
  /**
   * Ordered row ids for a source-less sheet (blank or Unique values).
   * Ignored when `sources` is non-empty.
   */
  workbookRowIds?: string[];
  /** Frozen geometries for source-less workbook rows (view extract). */
  workbookGeometries?: Record<string, Geometry>;
  /** How a source-less sheet got its rows. */
  rowOrigin?: SheetRowOrigin;
  outputLayerId?: string | null;
  /**
   * Fingerprint of dataset content at last successful Add Layer.
   * When it matches the current fingerprint, Add Layer stays disabled
   * (avoids duplicate identical layers).
   */
  outputLayerContentKey?: string | null;
  /** How many times Add Layer has succeeded (drives versioned titles). */
  outputLayerSaveCount?: number;
  /**
   * Bump when default seeding rules change. Older sessions append source
   * columns they do not have yet. Headers, manual cells, and user columns stay.
   */
  schemaSeedVersion?: number;
  /**
   * Source keys already union-seeded. A field that shows up later is still
   * appended, unless the user omitted it. Deleted columns stay deleted.
   */
  schemaSeededSourceKeys?: string[];
  /**
   * Source fields the user deleted (`A:lat`, `*:utility_name`). Seed / infer
   * will not put these columns back.
   */
  omittedSourceFields?: string[];
  /**
   * Provenance for Find metric cells (rowId → fieldId → source).
   * Answered values are also copied into manualValues.
   */
  findResults?: Record<string, Record<string, SheetFindCellResult>>;
  findRunId?: string | null;
  findRunStatus?: SheetFindRunStatus | null;
  /** Column used as the facility / entity name for Find. */
  findIdentityFieldId?: string | null;
  /**
   * Provenance for From polygon / From table cells
   * (rowId → fieldId → result). Answered values also copy into manualValues.
   */
  columnFillResults?: Record<string, Record<string, SheetColumnFillResult>>;
  /**
   * Last completed From polygon / From table / sheet-lookup job on this sheet.
   * Reopening the tab shows this summary instead of re-querying scored cells.
   */
  columnFillSummary?: SheetColumnFillSummary;
  /**
   * Match-results workbook this session was opened from. Survives sheet flatten
   * so reopen still finds the same tab.
   */
  analysisResultsBlockId?: string | null;
  /** Basic Analysis tool that seeded this workbook (`match_within_distance`…). */
  analysisTool?: string | null;
  /**
   * `workbook` = one column schema shared by every result sheet (Open in Sheets).
   * Default is per-sheet so a user-added Sheet_2 can diverge.
   */
  schemaScope?: "workbook" | "sheet";
  /** Sparse cell format: rowId → fieldId → style. */
  cellStyles?: Record<string, Record<string, SheetCellStyle>>;
  /** Column-wide format defaults (overridden by cellStyles). */
  fieldStyles?: Record<string, SheetCellStyle>;
  lockAllColumns?: boolean;
  unlockedFieldIds?: string[];
  lockedFieldIds?: string[];
  unlockedGeospatialFieldIds?: string[];
  /** Flattened `sheets[active].view`. */
  sheetView?: SheetView;
  /**
   * Match-sheet Status column (plain string field). `null` = user deleted it.
   * Missing on legacy snapshots until ensureSheetStatusField runs.
   */
  statusFieldId?: string | null;
  /** Pinned Statistics / Visualize drafts for this workbook. */
  visualAssets?: SheetVisualAsset[];
};

export function activeSheetMatchRole(
  session: SheetSession,
): SheetMatchSheetRole | undefined {
  const id = String(session.activeSheetId || "").trim();
  return (session.sheets || []).find((s) => s.id === id)?.matchRole;
}

/** Every layer id a match-analysis workbook may need (results + original A/B). */
export function sheetMatchAnalysisLayerIds(session: SheetSession): string[] {
  if (session.join.kind !== "match_analysis") return [];
  const j = session.join;
  const ids = new Set<string>();
  for (const id of [
    j.matchedLayerId,
    j.onlyALayerId,
    j.onlyBLayerId,
    j.sourceALayerId,
    j.sourceBLayerId,
    ...session.sources.map((s) => s.projectLayerId),
  ]) {
    const v = String(id || "").trim();
    if (v) ids.add(v);
  }
  return [...ids];
}

export function sheetSharesWorkbookSchema(
  session: SheetSession,
): boolean {
  return (
    session.schemaScope === "workbook" ||
    session.join.kind === "match_analysis"
  );
}

/** Match-role tabs share one schema; user-added sheets keep their own. */
function sheetUsesSharedSchema(
  session: SheetSession,
  sheet: Sheet,
): boolean {
  return sheetSharesWorkbookSchema(session) && Boolean(sheet.matchRole);
}

/** True when the active sheet has no sources, rows, or columns yet. */
export function sheetActiveSheetIsBlank(session: SheetSession): boolean {
  if (session.sources.length) return false;
  if (session.join.kind !== "none") return false;
  if (session.outputFields.length) return false;
  if (session.workbookRowIds?.length) return false;
  if (Object.keys(session.manualValues || {}).length) return false;
  return true;
}

function parseSheetIdList(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  return [
    ...new Set(raw.map((id) => String(id || "").trim()).filter(Boolean)),
  ];
}

/** True while this sheet is view-only (attribute tables start here). */
export function sheetIsViewLocked(session: SheetSession): boolean {
  return session.lockAllColumns === true;
}

/**
 * Lock or unlock one sheet. Locking clears geospatial column unlocks so the
 * grid returns to a fully view-only copy.
 */
export function setSheetViewLocked(
  session: SheetSession,
  sheetId: string,
  locked: boolean,
): SheetSession {
  const lockPatch: Pick<
    SheetSession,
    | "lockAllColumns"
    | "unlockedFieldIds"
    | "lockedFieldIds"
    | "unlockedGeospatialFieldIds"
  > = {
    lockAllColumns: locked,
    unlockedFieldIds: [],
    lockedFieldIds: [],
    ...(locked ? { unlockedGeospatialFieldIds: [] } : {}),
  };
  const sheets = (session.sheets || []).map((sh) =>
    sh.id === sheetId ? { ...sh, ...lockPatch } : sh,
  );
  const active =
    !session.sheets?.length ||
    session.activeSheetId === sheetId ||
    (session.sheets?.length === 1 && session.sheets[0]?.id === sheetId);
  if (!active) return { ...session, sheets };
  return { ...session, ...lockPatch, sheets };
}

export function sheetGeospatialFieldIsUnlocked(
  session: SheetSession,
  fieldId: string,
): boolean {
  return (session.unlockedGeospatialFieldIds || []).includes(fieldId);
}

/** Column unlock for lat/lon/geometry. Ignored while the whole sheet is view-locked. */
export function setSheetGeospatialFieldUnlocked(
  session: SheetSession,
  fieldId: string,
  unlocked: boolean,
): SheetSession {
  if (!session.outputFields.some((f) => f.id === fieldId)) return session;
  const set = new Set(session.unlockedGeospatialFieldIds || []);
  if (unlocked) set.add(fieldId);
  else set.delete(fieldId);
  return { ...session, unlockedGeospatialFieldIds: [...set] };
}

/**
 * Data-cell write gate. A view-locked sheet blocks every column. After the
 * sheet unlocks, only geospatial columns stay blocked until their own hold.
 */
export function sheetCellWriteLocked(
  session: SheetSession,
  fieldId: string,
): boolean {
  if (sheetIsViewLocked(session)) return true;
  const field = session.outputFields.find((f) => f.id === fieldId);
  if (!field) return false;
  if (sheetIsCoordinateField(field, session)) {
    return !sheetGeospatialFieldIsUnlocked(session, fieldId);
  }
  return false;
}

/** User lock (letter-rail lock), not lat/lon/geometry. */
export function sheetFieldIsUserLocked(
  session: SheetSession,
  fieldId: string,
): boolean {
  if (session.lockAllColumns) {
    return !(session.unlockedFieldIds || []).includes(fieldId);
  }
  return (session.lockedFieldIds || []).includes(fieldId);
}

export function setSheetFieldUserLocked(
  session: SheetSession,
  fieldId: string,
  locked: boolean,
): SheetSession {
  if (!session.outputFields.some((f) => f.id === fieldId)) return session;
  if (session.lockAllColumns) {
    const set = new Set(session.unlockedFieldIds || []);
    if (locked) set.delete(fieldId);
    else set.add(fieldId);
    return { ...session, unlockedFieldIds: [...set] };
  }
  const set = new Set(session.lockedFieldIds || []);
  if (locked) set.add(fieldId);
  else set.delete(fieldId);
  return { ...session, lockedFieldIds: [...set] };
}

/** User-facing match origin (same copy as the Venn / map). */
export const SHEET_STATUS_LABEL: Record<
  SheetMatchSheetRole | "single",
  string
> = {
  matched: "Matched",
  only_a: "Just A",
  only_b: "Just B",
  single: "",
};

/** Status is the first spreadsheet column for match-linked / Open-in-Sheets grids. */
export function sheetSessionShowsStatus(session: SheetSession): boolean {
  return (
    session.join.kind === "match_analysis" ||
    Boolean(activeSheetMatchRole(session))
  );
}

/** Legacy virtual `__status` column — only when a real Status field is not on the sheet. */
export function sheetSessionHasVirtualStatus(
  session: SheetSession,
): boolean {
  return (
    sheetSessionShowsStatus(session) && session.statusFieldId === undefined
  );
}

const SHEET_VIRTUAL_STATUS_COL = "__status";

function remapVirtualStatusIds(
  view: SheetView | undefined,
  statusId: string,
): SheetView | undefined {
  if (!view) return view;
  const swap = (id: string | null | undefined) =>
    id === SHEET_VIRTUAL_STATUS_COL ? statusId : id;
  return {
    ...view,
    sortFieldId: swap(view.sortFieldId) ?? view.sortFieldId,
    hiddenFieldIds: view.hiddenFieldIds?.map((id) => swap(id) || id),
    pinnedFieldIds: view.pinnedFieldIds?.map((id) => swap(id) || id),
    columnFilters: view.columnFilters?.map((filter) =>
      filter.fieldId === SHEET_VIRTUAL_STATUS_COL
        ? { ...filter, fieldId: statusId }
        : filter,
    ),
  };
}

/** Add a normal Status string field on match sheets (once). */
export function ensureSheetStatusField(
  session: SheetSession,
): SheetSession {
  if (!sheetSessionShowsStatus(session)) return session;
  if (session.statusFieldId === null) return session;
  const existing = session.statusFieldId
    ? session.outputFields.find((f) => f.id === session.statusFieldId)
    : session.outputFields.find((f) => {
        const label = `${f.alias || ""} ${f.name}`.trim().toLowerCase();
        return label === "status" && f.sources.length === 0;
      });
  if (existing) {
    const sheetView = remapVirtualStatusIds(session.sheetView, existing.id);
    if (
      session.statusFieldId === existing.id &&
      sheetView === session.sheetView
    ) {
      return session;
    }
    return { ...session, statusFieldId: existing.id, sheetView };
  }
  const field: SheetOutputField = {
    id: nid("cf"),
    name: uniqueOutputName("Status", session.outputFields),
    alias: "Status",
    type: "string",
    sources: [],
    valueRule: { kind: "manual" },
  };
  return {
    ...session,
    statusFieldId: field.id,
    outputFields: [field, ...session.outputFields],
    sheetView: remapVirtualStatusIds(session.sheetView, field.id),
  };
}

export function sheetRowStatusKey(
  row: { matchStatus?: string },
  matchRole?: SheetMatchSheetRole,
): SheetMatchSheetRole | null {
  const s = row.matchStatus;
  if (s === "matched" || s === "only_a" || s === "only_b") return s;
  return matchRole ?? null;
}

export function sheetRowStatusLabel(
  row: { matchStatus?: string },
  matchRole?: SheetMatchSheetRole,
): string {
  const key = sheetRowStatusKey(row, matchRole);
  return key ? SHEET_STATUS_LABEL[key] : "";
}

/** Current default: union of all source columns, no auto-merge. */
export const SHEET_UNION_SEED_VERSION = 2;

/**
 * Soft source tints around the New Dataset accent (purple), but distinct enough
 * to tell apart at a glance: cool blue (A) vs warm rose/magenta (B) vs accent violet (match).
 * Hue ids kept for snapshot compatibility.
 */
const SOURCE_HUE_STYLES: Record<
  SheetSourceHue,
  { keyBadge: string; panel: string; col: string; barColor: string }
> = {
  // Cool / blue — default A (clearly not purple)
  sky: {
    keyBadge: "bg-sky-600",
    panel: "border-sky-300 bg-sky-100/90",
    col: "bg-sky-100 text-sky-950",
    barColor: "#0284c7", // sky-600
  },
  // Warm / magenta-rose — default B (clearly not blue)
  amber: {
    keyBadge: "bg-fuchsia-600",
    panel: "border-fuchsia-300 bg-fuchsia-100/90",
    col: "bg-fuchsia-100 text-fuchsia-950",
    barColor: "#c026d3", // fuchsia-600
  },
  // Soft mid violet — extra sources
  emerald: {
    keyBadge: "bg-violet-600",
    panel: "border-violet-300 bg-violet-100/90",
    col: "bg-violet-100 text-violet-950",
    barColor: "#7c3aed", // violet-600
  },
  rose: {
    keyBadge: "bg-rose-500",
    panel: "border-rose-300 bg-rose-100/90",
    col: "bg-rose-100 text-rose-950",
    barColor: "#f43f5e", // rose-500
  },
  violet: {
    keyBadge: "bg-[var(--accent)]",
    panel: "border-[var(--accent)]/40 bg-[var(--accent-soft)]",
    col: "bg-[var(--accent-soft)] text-[var(--accent)]",
    barColor: "#6d28d9", // violet-700 / accent-ish
  },
};

export function defaultSheetSourceHue(sourceKey: string): SheetSourceHue {
  if (sourceKey === "A") return "sky"; // soft indigo
  if (sourceKey === "B") return "amber"; // soft fuchsia
  if (sourceKey === "C") return "violet"; // accent-soft
  if (sourceKey === "D") return "rose";
  return "emerald"; // soft violet
}

export function resolveSheetSourceHue(
  source: Pick<SheetSource, "key" | "hue"> | undefined | null,
): SheetSourceHue {
  const h = source?.hue;
  if (h && SHEET_SOURCE_HUES.includes(h)) return h;
  return defaultSheetSourceHue(source?.key || "A");
}

/** Styles for a source from its resolved hue (dot + panel + column tint). */
export function sheetSourceColor(
  sourceOrKey: SheetSource | string,
  session?: SheetSession | null,
): {
  keyBadge: string;
  panel: string;
  col: string;
  hue: SheetSourceHue;
  barColor: string;
} {
  let source: SheetSource | undefined;
  if (typeof sourceOrKey === "string") {
    source = session?.sources.find((s) => s.key === sourceOrKey) || {
      key: sourceOrKey,
      projectLayerId: "",
      title: sourceOrKey,
    };
  } else {
    source = sourceOrKey;
  }
  const hue = resolveSheetSourceHue(source);
  return { ...SOURCE_HUE_STYLES[hue], hue };
}

/** Header/block tint for an output column based on its source mapping. */
export function sheetOutputFieldColor(
  field: SheetOutputField,
  session?: SheetSession | null,
): string {
  // Spatial columns stay muted — no source hue (lat/lon/geometry/future polygons).
  if (sheetIsCoordinateField(field, session)) {
    return "bg-zinc-100 text-zinc-500";
  }
  // Custom / derived fields (no source map, or fill rules that don't need sources).
  if (
    field.sources.length === 0 ||
    sheetValueRuleFillsWithoutSources(field.valueRule)
  ) {
    return "bg-emerald-50 text-emerald-900";
  }
  const keys = [...new Set(field.sources.map((s) => s.sourceKey))];
  if (keys.length >= 2) {
    const pairs = session ? listSheetMatchedPairs(session) : [];
    const idx = pairs.findIndex((p) => p.fieldId === field.id);
    if (idx >= 0) return sheetMatchPairStyle(idx).col;
    return "bg-violet-100 text-violet-900";
  }
  if (keys.length === 1) {
    return sheetSourceColor(keys[0]!, session).col;
  }
  return "bg-zinc-100 text-zinc-600";
}

/**
 * Matched A↔B → one New Dataset field. Bar colors go lighter per pair index
 * (inline hex so Tailwind purge cannot drop them). Same color on A, B, and
 * the New Dataset column for that trio.
 */
const MATCH_BAR_COLORS = [
  "#5b21b6", // violet-800
  "#7c3aed", // violet-600
  "#8b5cf6", // violet-500
  "#a78bfa", // violet-400
  "#c4b5fd", // violet-300
  "#9333ea", // purple-600
  "#d946ef", // fuchsia-500
  "#e9d5ff", // purple-200
] as const;

export function sheetMatchPairStyle(index = 0): {
  bar: string;
  barColor: string;
  cone: string;
  col: string;
  ring: string;
} {
  const i =
    ((Math.floor(index) % MATCH_BAR_COLORS.length) + MATCH_BAR_COLORS.length) %
    MATCH_BAR_COLORS.length;
  const barColor = MATCH_BAR_COLORS[i]!;
  return {
    bar: "bg-[var(--accent)]", // unused when barColor is set
    barColor,
    cone: "bg-[var(--accent)]",
    col: "bg-violet-100 text-violet-900",
    ring: "ring-violet-300",
  };
}

/** @deprecated use sheetMatchPairStyle(index) */
export const SHEET_MATCH_PAIR_STYLE = sheetMatchPairStyle(0);

/** Default source for matched geometry + coalesced matched field values. */
export function sheetDefaultSourceKey(session: SheetSession): string {
  if (session.join.kind === "none") {
    return session.sources[0]?.key || "A";
  }
  return session.join.geometrySourceKey || "A";
}

/** Set which source wins for matched rows (coords + matched field values). */
export function setSheetDefaultSource(
  session: SheetSession,
  sourceKey: string,
): SheetSession {
  if (!session.sources.some((s) => s.key === sourceKey)) return session;
  if (session.join.kind === "none") return session;
  if (session.join.geometrySourceKey === sourceKey) return session;
  return {
    ...session,
    join: { ...session.join, geometrySourceKey: sourceKey },
  };
}

export type SheetMatchedPair = {
  fieldId: string;
  index: number;
  /** sourceKey → field name mapped into this matched output. */
  bySource: Record<string, string>;
};

/**
 * Multi-source output fields = matched pairs (order follows outputFields,
 * excluding primary/geometry placement — uses array order).
 */
export function listSheetMatchedPairs(
  session: SheetSession,
): SheetMatchedPair[] {
  const ordered = orderedSheetOutputFields(session);
  const pairs: SheetMatchedPair[] = [];
  for (const f of ordered) {
    const keys = [...new Set(f.sources.map((s) => s.sourceKey))];
    if (keys.length < 2) continue;
    const bySource: Record<string, string> = {};
    for (const s of f.sources) {
      if (!bySource[s.sourceKey]) bySource[s.sourceKey] = s.field;
    }
    pairs.push({ fieldId: f.id, index: pairs.length, bySource });
  }
  return pairs;
}

const SHEET_COORD_NAME_KEYS = new Set([
  "lat",
  "latitude",
  "lon",
  "lng",
  "long",
  "longitude",
  "x",
  "y",
  "geom",
  "geometry",
  "shape",
  "the_geom",
  "wkb_geometry",
  "coord",
  "coordinates",
]);

function sheetCoordNameKey(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
}

/** Location column, or a measure taken from the shape (area / length). */
function sheetCoordNameIsIdentity(name: string): boolean {
  const key = sheetCoordNameKey(name);
  if (!key) return false;
  if (SHEET_COORD_NAME_KEYS.has(key)) return true;
  return /(^|_)(shape_area|shape_length|st_area|st_length)($|_)/.test(key);
}

/** True when a source field looks like lat/lon/geometry/shape measure by name or alias. */
export function sheetIsCoordinateSourceField(field: {
  name: string;
  alias?: string;
  type?: SheetFieldType;
}): boolean {
  if (field.type === "geometry") return true;
  return (
    sheetCoordNameIsIdentity(field.name) ||
    sheetCoordNameIsIdentity(field.alias || "")
  );
}

/**
 * Reorder a source's field meta list: matched non-coord pairs first (aligned),
 * then unmatched non-coords, then all lat/lon/geometry-named fields at the bottom
 * (matched coords included so they stay pinned down).
 */
export function orderSheetSourceFieldsForMatch(
  session: SheetSession,
  sourceKey: string,
  fields: SheetSourceFieldMeta[],
): SheetSourceFieldMeta[] {
  const pairs = listSheetMatchedPairs(session);
  const matchedNames = new Set<string>();
  const matchedOrdered: SheetSourceFieldMeta[] = [];
  for (const p of pairs) {
    const name = p.bySource[sourceKey];
    if (!name) continue;
    const meta = fields.find((f) => f.name === name);
    if (!meta || matchedNames.has(name)) continue;
    matchedNames.add(name);
    matchedOrdered.push(meta);
  }
  const matchedMiddle = matchedOrdered.filter(
    (f) => !sheetIsCoordinateSourceField(f),
  );
  const matchedCoords = matchedOrdered.filter((f) =>
    sheetIsCoordinateSourceField(f),
  );
  const rest = fields.filter((f) => !matchedNames.has(f.name));
  const coords = rest.filter((f) => sheetIsCoordinateSourceField(f));
  const middle = rest.filter((f) => !sheetIsCoordinateSourceField(f));
  return [...matchedMiddle, ...middle, ...matchedCoords, ...coords];
}

/** Look up match pair index for a source field, or -1. */
export function sheetMatchPairIndexForSourceField(
  session: SheetSession,
  sourceKey: string,
  fieldName: string,
): number {
  const pairs = listSheetMatchedPairs(session);
  return pairs.findIndex((p) => p.bySource[sourceKey] === fieldName);
}

export function setSheetSourceHue(
  session: SheetSession,
  sourceKey: string,
  hue: SheetSourceHue,
): SheetSession {
  if (!SHEET_SOURCE_HUES.includes(hue)) return session;
  return {
    ...session,
    sources: session.sources.map((s) =>
      s.key === sourceKey ? { ...s, hue } : s,
    ),
  };
}

export const SHEET_DEFAULT_TITLE = "Untitled Sheets";
/** Soft cap for auto-generated names from source layer titles. */
export const SHEET_AUTO_TITLE_MAX = 56;

/**
 * Branding / empty fallback without trimming. Snapshot normalize runs on every
 * keystroke — `.trim()` here would swallow the space between words.
 */
export function sheetLiveTitle(raw: string | undefined | null): string {
  const original = String(raw ?? "");
  if (!original.trim()) {
    return original.length ? original : SHEET_DEFAULT_TITLE;
  }
  if (/clean\s*ai/i.test(original)) {
    return original.replace(/clean\s*ai/gi, SHEET_DEFAULT_TITLE);
  }
  if (/^Dataset AI(\s+\d+)?$/i.test(original.trim())) {
    return original.replace(/Dataset AI/i, SHEET_DEFAULT_TITLE);
  }
  if (/^Dataset AI Basic Analysis/i.test(original.trim())) {
    return SHEET_DEFAULT_TITLE;
  }
  return original;
}

export function sheetDisplayTitle(raw: string | undefined | null): string {
  return (
    sheetLiveTitle(raw).replace(/\s+/g, " ").trim() || SHEET_DEFAULT_TITLE
  );
}

/** Default tab/session name from source titles (“A · B · …”), length-capped. */
export function suggestSheetDatasetTitle(
  sources: { title?: string }[],
  maxLen = SHEET_AUTO_TITLE_MAX,
): string {
  const parts = sources
    .map((s) => String(s.title || "").trim())
    .filter(Boolean);
  if (!parts.length) return SHEET_DEFAULT_TITLE;
  const joined = parts.join(" · ");
  if (joined.length <= maxLen) return sheetDisplayTitle(joined);
  const cut = joined.slice(0, Math.max(1, maxLen - 1)).trimEnd();
  return sheetDisplayTitle(`${cut}…`);
}

/** True when title is still the product default or matches an auto suggestion. */
export function isSheetAutoTitle(
  title: string | undefined | null,
  sources: { title?: string }[],
): boolean {
  const t = sheetDisplayTitle(title);
  if (t === SHEET_DEFAULT_TITLE) return true;
  if (t === suggestSheetDatasetTitle(sources)) return true;
  for (let i = 1; i < sources.length; i++) {
    if (t === suggestSheetDatasetTitle(sources.slice(0, i))) return true;
  }
  return false;
}

/** Tab/session names still at the product default (“Untitled Sheets”, “Sheets 2”). */
export function isSheetPlaceholderTitle(
  title: string | undefined | null,
): boolean {
  const t = sheetDisplayTitle(title);
  if (t === SHEET_DEFAULT_TITLE) return true;
  return /^(Untitled Sheets|Sheets AI|Dataset AI)(\s+\d+)?$/i.test(t);
}

/** Refresh auto title when sources change; leave user-edited names alone. */
export function withSheetAutoTitle(
  session: SheetSession,
  prevSources: { title?: string }[],
): SheetSession {
  if (!isSheetAutoTitle(session.title, prevSources)) return session;
  return {
    ...session,
    title: suggestSheetDatasetTitle(session.sources),
  };
}

function nid(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}`;
}

function sheetFromSessionRoot(
  session: SheetSession,
  id: string,
  name: string,
  matchRole?: SheetMatchSheetRole,
): Sheet {
  return {
    id,
    name,
    ...(matchRole ? { matchRole } : {}),
    sources: session.sources,
    join: session.join,
    outputFields: session.outputFields,
    primaryFieldId: session.primaryFieldId,
    geometryFieldId: session.geometryFieldId,
    manualValues: session.manualValues,
    aiSuggestions: session.aiSuggestions,
    excludedRowIds: session.excludedRowIds,
    workbookRowIds: session.workbookRowIds,
    workbookGeometries: session.workbookGeometries,
    rowOrigin: session.rowOrigin,
    outputLayerId: session.outputLayerId,
    outputLayerContentKey: session.outputLayerContentKey,
    outputLayerSaveCount: session.outputLayerSaveCount,
    schemaSeedVersion: session.schemaSeedVersion,
    schemaSeededSourceKeys: session.schemaSeededSourceKeys,
    omittedSourceFields: session.omittedSourceFields,
    findResults: session.findResults,
    findRunId: session.findRunId,
    findRunStatus: session.findRunStatus,
    findIdentityFieldId: session.findIdentityFieldId,
    columnFillResults: session.columnFillResults,
    columnFillSummary: session.columnFillSummary,
    cellStyles: session.cellStyles,
    fieldStyles: session.fieldStyles,
    lockAllColumns: session.lockAllColumns,
    unlockedFieldIds: session.unlockedFieldIds,
    lockedFieldIds: session.lockedFieldIds,
    unlockedGeospatialFieldIds: session.unlockedGeospatialFieldIds,
    view: session.sheetView,
    statusFieldId: session.statusFieldId,
  };
}

function flattenSheet(
  session: SheetSession,
  sheet: Sheet,
): SheetSession {
  const shared = sheetUsesSharedSchema(session, sheet);
  const prev = (session.sheets || []).find(
    (sh) => sh.id === session.activeSheetId,
  );
  const rootIsShared = Boolean(prev?.matchRole);
  const donor =
    shared && !rootIsShared
      ? (session.sheets || []).find(
          (sh) => sh.matchRole && sh.outputFields.length,
        ) || sheet
      : sheet;
  const next = {
    ...session,
    activeSheetId: sheet.id,
    sources: shared
      ? sheet.sources.length
        ? sheet.sources
        : rootIsShared
          ? session.sources
          : donor.sources
      : sheet.sources,
    join: shared
      ? sheet.join.kind !== "none"
        ? sheet.join
        : rootIsShared
          ? session.join
          : donor.join
      : sheet.join,
    outputFields: shared
      ? rootIsShared && session.outputFields.length
        ? session.outputFields
        : donor.outputFields.length
          ? donor.outputFields
          : sheet.outputFields
      : sheet.outputFields,
    primaryFieldId: shared
      ? rootIsShared && session.primaryFieldId
        ? session.primaryFieldId
        : donor.primaryFieldId ?? sheet.primaryFieldId
      : sheet.primaryFieldId,
    geometryFieldId: shared
      ? rootIsShared && session.geometryFieldId
        ? session.geometryFieldId
        : donor.geometryFieldId ?? sheet.geometryFieldId
      : sheet.geometryFieldId,
    manualValues: shared
      ? rootIsShared && Object.keys(session.manualValues || {}).length
        ? session.manualValues
        : donor.manualValues
      : sheet.manualValues,
    aiSuggestions: shared
      ? rootIsShared
        ? session.aiSuggestions || sheet.aiSuggestions
        : donor.aiSuggestions
      : sheet.aiSuggestions,
    excludedRowIds: sheet.excludedRowIds,
    workbookRowIds: sheet.workbookRowIds,
    workbookGeometries: sheet.workbookGeometries,
    rowOrigin: sheet.rowOrigin,
    outputLayerId: sheet.outputLayerId,
    outputLayerContentKey: sheet.outputLayerContentKey,
    outputLayerSaveCount: sheet.outputLayerSaveCount,
    schemaSeedVersion:
      shared && session.schemaSeedVersion
        ? session.schemaSeedVersion
        : sheet.schemaSeedVersion,
    schemaSeededSourceKeys:
      shared && session.schemaSeededSourceKeys?.length
        ? session.schemaSeededSourceKeys
        : sheet.schemaSeededSourceKeys,
    omittedSourceFields:
      shared && session.omittedSourceFields?.length
        ? session.omittedSourceFields
        : sheet.omittedSourceFields,
    findResults: sheet.findResults,
    findRunId: sheet.findRunId,
    findRunStatus: sheet.findRunStatus,
    findIdentityFieldId: sheet.findIdentityFieldId,
    columnFillResults: sheet.columnFillResults,
    columnFillSummary: sheet.columnFillSummary,
    cellStyles: sheet.cellStyles,
    fieldStyles: sheet.fieldStyles,
    lockAllColumns: sheet.lockAllColumns,
    unlockedFieldIds: sheet.unlockedFieldIds,
    lockedFieldIds: sheet.lockedFieldIds,
    unlockedGeospatialFieldIds: sheet.unlockedGeospatialFieldIds,
    sheetView: sheet.view,
    statusFieldId: shared
      ? rootIsShared && session.statusFieldId !== undefined
        ? session.statusFieldId
        : donor.statusFieldId ?? sheet.statusFieldId
      : sheet.statusFieldId,
  };
  return ensureSheetStatusField(next);
}

function blankSheet(id: string, name: string): Sheet {
  return {
    id,
    name,
    sources: [],
    join: { kind: "none" },
    outputFields: [],
    manualValues: {},
    schemaSeedVersion: SHEET_UNION_SEED_VERSION,
    findRunId: null,
    findRunStatus: null,
    findIdentityFieldId: null,
    outputLayerId: null,
    outputLayerContentKey: null,
    outputLayerSaveCount: 0,
    lockAllColumns: false,
  };
}

function nextSheetTabName(sheets: { name: string }[]): string {
  const taken = new Set(sheets.map((s) => s.name.toLowerCase()));
  for (let n = 1; n < 1000; n++) {
    const name = `Sheet_${n}`;
    if (!taken.has(name.toLowerCase())) return name;
  }
  return `Sheet_${nid("s")}`;
}

export function isDefaultSheetTabName(name: string): boolean {
  return /^sheet_\d+$/i.test(String(name || "").trim());
}

/** True when this project layer was materialized from a Sheets grid. */
export function projectLayerIsSheetsAiDerived(layer: {
  catalog_layer_id?: string | null;
  layer_key?: string | null;
} | null | undefined): boolean {
  return isSheetsDerivedLayerIds(layer?.catalog_layer_id, layer?.layer_key);
}

type SheetLayerCountRef = {
  id: string;
  display_title?: string | null;
  feature_count?: number | null;
  catalog_source_id?: string | null;
  catalog_layer_id?: string | null;
  layer_key?: string | null;
  error_message?: string | null;
};

/** Original clip layer ids stashed on a derived Sheets layer. */
export function sheetLineageSourceLayerIds(
  layer: SheetLayerCountRef | null | undefined,
): string[] {
  const raw = String(layer?.error_message || "").trim();
  if (!raw.startsWith("{")) return [];
  try {
    const parsed = JSON.parse(raw) as {
      cleanAi?: boolean;
      sources?: { projectLayerId?: string }[];
    };
    if (!parsed?.cleanAi) return [];
    return (parsed.sources || [])
      .map((s) => String(s?.projectLayerId || "").trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}

/**
 * Sheet rows follow the project dataset on the map, not a thinner derived copy.
 * Quiet-save writes a `clean-ai-*` layer; the original clip is still in PostGIS.
 */
export function preferredSheetSourceLayerId(
  layerId: string,
  projectLayers: SheetLayerCountRef[],
  mapLayerIds?: string[],
): string {
  if (!layerId) return layerId;
  const byId = new Map(projectLayers.map((l) => [l.id, l]));
  const bound = byId.get(layerId);
  if (!bound) return layerId;
  if (projectLayerIsSheetsAiDerived(bound)) {
    for (const id of sheetLineageSourceLayerIds(bound)) {
      const pl = byId.get(id);
      if (pl && !projectLayerIsSheetsAiDerived(pl)) return pl.id;
    }
    return layerId;
  }
  return layerId;
}

export function remapSheetSessionToCanonicalSources(
  session: SheetSession,
  projectLayers: SheetLayerCountRef[],
  mapLayerIds?: string[],
): SheetSession {
  if (!session.sources.length || !projectLayers.length) return session;
  let changed = false;
  const sources = session.sources.map((s) => {
    const nextId = preferredSheetSourceLayerId(
      s.projectLayerId,
      projectLayers,
      mapLayerIds,
    );
    if (nextId === s.projectLayerId) return s;
    changed = true;
    const title =
      projectLayers.find((l) => l.id === nextId)?.display_title || s.title;
    return { ...s, projectLayerId: nextId, title };
  });
  if (!changed) return session;
  return { ...session, sources };
}

export function sheetLinksToLayer(
  sheet: { outputLayerId?: string | null; sources?: { projectLayerId?: string }[] },
  layerId: string,
): boolean {
  if (!layerId) return false;
  if (sheet.outputLayerId === layerId) return true;
  return sheet.sources?.[0]?.projectLayerId === layerId;
}

export function sheetSessionLinksToLayer(
  session: SheetSession | null | undefined,
  layerId: string,
): boolean {
  if (!session || !layerId) return false;
  if (session.outputLayerId === layerId) return true;
  if (session.sources?.[0]?.projectLayerId === layerId) return true;
  return (session.sheets || []).some((sh) =>
    sheetLinksToLayer(sh, layerId),
  );
}

export type SheetAttributeColumn = {
  /** Property key on the polygon row. Area columns use this when they are stored. */
  name: string;
  /** Header on the attribute table. */
  label: string;
  kind: "passthrough" | "polygon_area";
  unit?: SheetAreaUnit;
};

/**
 * Attribute-table columns for each project layer, in table order.
 * Microsoft Buildings uses this list so a column added on the table, including
 * one that is not stored on the row, stays in that order and can be copied.
 */
export function sheetAttributeColumnsByLayer(
  tabs: { cleanAi?: SheetSession | null }[],
): Record<string, SheetAttributeColumn[]> {
  const byLayer = new Map<string, SheetAttributeColumn[]>();
  const seen = new Map<string, Set<string>>();
  const add = (layerId: string, column: SheetAttributeColumn) => {
    const id = layerId.trim();
    const label = column.label.trim();
    const name = column.name.trim();
    if (!id || !label || !name || label.startsWith("__") || name.startsWith("__")) return;
    let bag = seen.get(id);
    if (!bag) {
      bag = new Set();
      seen.set(id, bag);
      byLayer.set(id, []);
    }
    const key = label.toLowerCase();
    if (bag.has(key)) return;
    bag.add(key);
    byLayer.get(id)!.push({ ...column, name, label });
  };
  const take = (sheet: {
    outputLayerId?: string | null;
    sources?: { projectLayerId?: string }[];
    outputFields?: SheetOutputField[];
  }) => {
    const layerIds = new Set<string>();
    if (sheet.outputLayerId) layerIds.add(sheet.outputLayerId);
    for (const source of sheet.sources || []) {
      if (source.projectLayerId) layerIds.add(source.projectLayerId);
    }
    if (!layerIds.size) return;
    for (const field of sheet.outputFields || []) {
      const label = (field.alias || field.name || "").trim();
      const rule = field.valueRule;
      if (rule?.kind === "polygon_area") {
        const unit = sheetAreaUnitOf({ valueRule: rule });
        const name = (field.name || AREA_FIELD_NAME[unit]).trim();
        for (const id of layerIds) {
          add(id, { name, label, kind: "polygon_area", unit });
        }
        continue;
      }
      const sourceName = (field.sources?.find((item) => item.field)?.field || field.name || "").trim();
      if (!sourceName) continue;
      for (const id of layerIds) {
        add(id, { name: sourceName, label, kind: "passthrough" });
      }
    }
  };
  for (const tab of tabs) {
    const session = tab.cleanAi;
    if (!session) continue;
    for (const sheet of session.sheets || []) take(sheet);
    take(session);
  }
  return Object.fromEntries(byLayer);
}

/**
 * One name for a geo sheet and its project layer.
 * Prefer a user-named sheet; if the tab is still Sheet_N or was named after
 * the map (old lockstep), use the layer title.
 */
export function preferredSheetLayerSheetName(opts: {
  sheetName: string;
  layerTitle: string;
  mapTitle?: string | null;
}): string {
  const sheet = String(opts.sheetName || "").trim();
  const layer = String(opts.layerTitle || "").trim();
  const map = String(opts.mapTitle || "").trim();
  if (isDefaultSheetTabName(sheet) || !sheet) return layer || sheet;
  if (map && sheet === map && layer && layer !== map) return layer;
  return sheet || layer;
}

function sheetBoundToLayer(
  session: SheetSession,
  layerId: string,
): Sheet | undefined {
  const sheets = session.sheets || [];
  return (
    sheets.find((sh) => sh.outputLayerId === layerId) ||
    sheets.find((sh) => sh.sources[0]?.projectLayerId === layerId) ||
    (sheets.length === 1 ? sheets[0] : undefined)
  );
}

/** Align a layer-bound sheet tab to the shared layer/sheet name. */
export function alignSheetToLayer(
  session: SheetSession,
  opts: {
    layerId: string;
    layerTitle: string;
    mapTitle?: string | null;
  },
): SheetSession {
  const s = commitSheetActiveSheet(normalizeSheetWorkbook(session));
  const sheet = sheetBoundToLayer(s, opts.layerId);
  if (!sheet) return s;
  const preferred = preferredSheetLayerSheetName({
    sheetName: sheet.name,
    layerTitle: opts.layerTitle,
    mapTitle: opts.mapTitle,
  });
  if (!preferred || preferred === sheet.name) return s;
  return renameSheet(s, sheet.id, preferred);
}

/** Name the sole default tab after a linked map block. */
export function applyLinkedMapSheetName(
  session: SheetSession,
  mapTitle: string | null | undefined,
): SheetSession {
  const preferred = String(mapTitle || "").trim();
  if (!preferred) return session;
  const s = commitSheetActiveSheet(normalizeSheetWorkbook(session));
  const sheets = s.sheets || [];
  if (sheets.length !== 1) return s;
  const only = sheets[0]!;
  if (!isDefaultSheetTabName(only.name)) return s;
  return renameSheet(s, only.id, preferred);
}

/** Sheets whose tab still matches the old map title (or the sole default tab). */
export function renameSheetsLinkedToMap(
  session: SheetSession,
  fromName: string,
  toName: string,
): SheetSession {
  const s = commitSheetActiveSheet(normalizeSheetWorkbook(session));
  const from = String(fromName || "").trim();
  const to = String(toName || "").trim();
  if (!to) return s;
  let next = s;
  for (const sheet of s.sheets || []) {
    const match =
      (from && sheet.name === from) ||
      ((s.sheets || []).length === 1 && isDefaultSheetTabName(sheet.name));
    if (!match) continue;
    next = renameSheet(next, sheet.id, to);
  }
  return next;
}

/** Keep sheet tabs named after the project layer they materialize. */
export function renameSheetsLinkedToLayer(
  session: SheetSession,
  layerId: string,
  toName: string,
): SheetSession {
  const s = commitSheetActiveSheet(normalizeSheetWorkbook(session));
  const to = String(toName || "").trim();
  if (!to || !layerId) return s;
  let next = s;
  for (const sheet of s.sheets || []) {
    if (!sheetLinksToLayer(sheet, layerId)) continue;
    if (sheet.name === to) continue;
    next = renameSheet(next, sheet.id, to);
  }
  return next;
}

/** Bind inspect/workbook output to an existing Sheets layer for write-through. */
export function bindSheetOutputLayer(
  session: SheetSession,
  layerId: string,
): SheetSession {
  if (!layerId) return session;
  const s = commitSheetActiveSheet(normalizeSheetWorkbook(session));
  return {
    ...s,
    outputLayerId: s.outputLayerId || layerId,
    sheets: (s.sheets || []).map((sh) =>
      sheetLinksToLayer(sh, layerId)
        ? { ...sh, outputLayerId: sh.outputLayerId || layerId }
        : sh,
    ),
  };
}

export function sheetActiveSheetName(session: SheetSession): string {
  const s = session.sheets?.length
    ? session
    : normalizeSheetWorkbook(session);
  const sheet =
    s.sheets?.find((sh) => sh.id === s.activeSheetId) || s.sheets?.[0];
  return String(sheet?.name || "").trim();
}

export function uniqueSheetName(
  base: string,
  sheets: { name: string }[],
): string {
  const stem = String(base || "Sheet").trim().slice(0, 40) || "Sheet";
  const taken = new Set(sheets.map((s) => s.name.toLowerCase()));
  if (!taken.has(stem.toLowerCase())) return stem;
  for (let n = 2; n < 1000; n++) {
    const name = `${stem} ${n}`.slice(0, 40);
    if (!taken.has(name.toLowerCase())) return name;
  }
  return `${stem.slice(0, 32)}-${nid("s")}`;
}

/**
 * Ensure `sheets[]` + `activeSheetId` exist and the active sheet is flattened
 * onto the session root (so ValuesEditor / mutators stay unchanged).
 */
export function normalizeSheetWorkbook(session: SheetSession): SheetSession {
  const existing = (session.sheets || []).filter(
    (s) => s && typeof s.id === "string" && s.id.trim(),
  );
  if (!existing.length) {
    const id = String(session.activeSheetId || "").trim() || nid("sheet");
    const sheet = sheetFromSessionRoot(session, id, "Sheet_1");
    return {
      ...session,
      sheets: [sheet],
      activeSheetId: id,
    };
  }
  const seen = new Set<string>();
  const sheets: Sheet[] = [];
  for (const s of existing) {
    if (sheets.length >= SHEET_SHEET_CAP) break;
    let id = s.id.trim();
    if (seen.has(id)) id = nid("sheet");
    seen.add(id);
    const name = uniqueSheetName(
      s.name || `Sheet${sheets.length + 1}`,
      sheets,
    );
    sheets.push({ ...s, id, name });
  }
  let activeId = String(session.activeSheetId || "").trim();
  if (!activeId || !sheets.some((s) => s.id === activeId)) {
    activeId = sheets[0]!.id;
  }
  // Legacy 3-inspect Open-in-Sheets workbooks already persist matchRole.
  // Do not stamp roles onto a Results + slices workbook.
  const active = sheets.find((s) => s.id === activeId)!;
  return flattenSheet(
    { ...session, sheets, activeSheetId: activeId },
    active,
  );
}

/** Copy flattened root fields onto `sheets[active]`. */
export function commitSheetActiveSheet(session: SheetSession): SheetSession {
  const withStatus = ensureSheetStatusField(session);
  const s = withStatus.sheets?.length
    ? withStatus
    : normalizeSheetWorkbook(withStatus);
  const sheets = s.sheets || [];
  const activeId = s.activeSheetId;
  if (!sheets.length || !activeId) return s;
  const i = sheets.findIndex((sh) => sh.id === activeId);
  if (i < 0) return s;
  const cur = sheets[i]!;
  const nextSheets = [...sheets];
  nextSheets[i] = sheetFromSessionRoot(s, cur.id, cur.name, cur.matchRole);
  if (sheetSharesWorkbookSchema(s) && cur.matchRole) {
    for (let j = 0; j < nextSheets.length; j++) {
      const sh = nextSheets[j]!;
      if (!sh.matchRole) continue;
      nextSheets[j] = {
        ...sh,
        sources: s.sources,
        join: s.join,
        outputFields: s.outputFields,
        primaryFieldId: s.primaryFieldId,
        geometryFieldId: s.geometryFieldId,
        manualValues: s.manualValues,
        aiSuggestions: s.aiSuggestions,
        schemaSeedVersion: s.schemaSeedVersion,
        schemaSeededSourceKeys: s.schemaSeededSourceKeys,
        omittedSourceFields: s.omittedSourceFields,
        fieldStyles: s.fieldStyles,
        statusFieldId: s.statusFieldId,
      };
    }
  }
  return { ...s, sheets: nextSheets };
}

export function switchSheet(
  session: SheetSession,
  sheetId: string,
): SheetSession {
  const s = commitSheetActiveSheet(normalizeSheetWorkbook(session));
  const target = (s.sheets || []).find((sh) => sh.id === sheetId);
  if (!target || s.activeSheetId === sheetId) return s;
  return flattenSheet(s, target);
}

/** Flatten a named sheet onto a session copy (for lookup / preview). */
export function sheetSessionForSheet(
  session: SheetSession,
  sheetId: string,
): SheetSession | null {
  const s = commitSheetActiveSheet(normalizeSheetWorkbook(session));
  const target = (s.sheets || []).find((sh) => sh.id === sheetId);
  if (!target) return null;
  return flattenSheet(s, target);
}

/** 0 → A, 25 → Z, 26 → AA (Google Sheets column letters). */
export function sheetColumnLetter(index: number): string {
  if (!Number.isFinite(index) || index < 0) return "";
  let n = Math.floor(index);
  let out = "";
  do {
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return out;
}

export function sheetOutputFieldColumnLetter(
  session: SheetSession,
  fieldId: string,
): string {
  const idx = orderedSheetOutputFields(session).findIndex(
    (f) => f.id === fieldId,
  );
  if (idx < 0) return "";
  const offset = sheetSessionHasVirtualStatus(session) ? 1 : 0;
  return sheetColumnLetter(idx + offset);
}

export function sheetColumnRef(
  session: SheetSession,
  fieldId: string,
  sheetId?: string,
): string {
  const s = sheetId
    ? sheetSessionForSheet(session, sheetId) || session
    : session;
  const letter = sheetOutputFieldColumnLetter(s, fieldId);
  if (!letter) return "";
  const sheet =
    (s.sheets || []).find((sh) => sh.id === (sheetId || s.activeSheetId)) ||
    (s.sheets || [])[0];
  const name = (sheet?.name || "Sheet_1").replace(/'/g, "''");
  return `'${name}'!${letter}`;
}

export function addSheet(session: SheetSession): SheetSession {
  const s = commitSheetActiveSheet(normalizeSheetWorkbook(session));
  const sheets = s.sheets || [];
  if (sheets.length >= SHEET_SHEET_CAP) return s;
  const sheet = blankSheet(nid("sheet"), nextSheetTabName(sheets));
  return flattenSheet(
    { ...s, sheets: [...sheets, sheet], activeSheetId: sheet.id },
    sheet,
  );
}

export function normalizeSheetView(
  view: SheetView | null | undefined,
): SheetView {
  const columnFilters = (view?.columnFilters || [])
    .filter((f) => f && String(f.fieldId || "").trim())
    .map((f) =>
      cloneSheetColumnFilter({
        fieldId: String(f.fieldId).trim(),
        conditionOp: f.conditionOp || "none",
        conditionValue: String(f.conditionValue ?? ""),
        conditionValue2: String(f.conditionValue2 ?? ""),
        excludedValues: Array.isArray(f.excludedValues)
          ? f.excludedValues.map((value) => String(value))
          : [],
      }),
    )
    .filter((f) => sheetColumnFilterIsActive(f));
  const hiddenFieldIds = [
    ...new Set(
      (view?.hiddenFieldIds || [])
        .map((id) => String(id || "").trim())
        .filter(Boolean),
    ),
  ];
  const pinnedFieldIds = [
    ...new Set(
      (view?.pinnedFieldIds || [])
        .map((id) => String(id || "").trim())
        .filter(Boolean),
    ),
  ];
  const sortFieldId = String(view?.sortFieldId || "").trim() || null;
  const columnWidths = parseSheetColumnWidths(view?.columnWidths);
  const columnWidthMode =
    view?.columnWidthMode === "content" ||
    view?.columnWidthMode === "header" ||
    view?.columnWidthMode === "wide"
      ? view.columnWidthMode
      : undefined;
  const frozenN = Number(view?.frozenThrough);
  const frozenThrough = Number.isFinite(frozenN)
    ? Math.max(0, Math.min(500, Math.floor(frozenN)))
    : undefined;
  const next: SheetView = {};
  if (columnFilters.length) next.columnFilters = columnFilters;
  if (hiddenFieldIds.length) next.hiddenFieldIds = hiddenFieldIds;
  if (pinnedFieldIds.length) next.pinnedFieldIds = pinnedFieldIds;
  if (sortFieldId) {
    next.sortFieldId = sortFieldId;
    if (view?.sortDir === "desc") next.sortDir = "desc";
  }
  if (columnWidths) next.columnWidths = columnWidths;
  if (columnWidthMode) next.columnWidthMode = columnWidthMode;
  if (frozenThrough != null) next.frozenThrough = frozenThrough;
  if (view?.headerRowId === SHEET_HEADER_ROLE_OFF) {
    next.headerRowId = SHEET_HEADER_ROLE_OFF;
  } else {
    const headerRowId = String(view?.headerRowId || "").trim();
    if (headerRowId) next.headerRowId = headerRowId;
  }
  return next;
}

const SHEET_COL_W_MIN = 24;
const SHEET_COL_W_MAX = 9600;

function parseSheetColumnWidths(
  raw: unknown,
): Record<string, number> | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const out: Record<string, number> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const id = String(key || "").trim();
    const n =
      typeof value === "number"
        ? value
        : typeof value === "string"
          ? Number(value.trim())
          : NaN;
    if (!id || !Number.isFinite(n)) continue;
    out[id] = Math.min(
      SHEET_COL_W_MAX,
      Math.max(SHEET_COL_W_MIN, Math.round(n)),
    );
  }
  return Object.keys(out).length ? out : undefined;
}

/** Snapshot / sheet JSON → view, or undefined when empty. */
export function parseSheetViewRaw(
  raw: unknown,
): SheetView | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const next = normalizeSheetView(raw as SheetView);
  return Object.keys(next).length ? next : undefined;
}

function sheetViewKey(view: SheetView | null | undefined): string {
  return JSON.stringify(normalizeSheetView(view));
}

/** Write filter / sort / hide / pin / widths / freeze onto the active subsheet (undoable). */
export function updateSheetView(
  session: SheetSession,
  patch: Partial<SheetView>,
): SheetSession {
  // Commit the live root first. Flattening from sheets[] before commit would
  // drop unsynced inserts (empty column left/right) and then persist that wipe.
  const s = commitSheetActiveSheet(
    session.sheets?.length ? session : normalizeSheetWorkbook(session),
  );
  const next = normalizeSheetView({
    ...(s.sheetView || {}),
    ...patch,
  });
  if (sheetViewKey(s.sheetView) === sheetViewKey(next)) {
    return session;
  }
  const view = Object.keys(next).length ? next : undefined;
  const sheets = (s.sheets || []).map((sh) =>
    sh.id === s.activeSheetId ? { ...sh, view } : sh,
  );
  return { ...s, sheets, sheetView: view };
}

/** Insert `fromId` before `beforeId` (null = last). Same-slot drops are no-ops. */
export function reorderSheetBefore(
  session: SheetSession,
  fromId: string,
  beforeId: string | null,
): SheetSession {
  const s = commitSheetActiveSheet(normalizeSheetWorkbook(session));
  const sheets = s.sheets || [];
  const from = sheets.findIndex((sh) => sh.id === fromId);
  if (from < 0 || sheets.length < 2) return session;
  let dest = beforeId
    ? sheets.findIndex((sh) => sh.id === beforeId)
    : sheets.length;
  if (beforeId && dest < 0) dest = sheets.length;
  if (dest === from || dest === from + 1) return session;
  const next = [...sheets];
  const [item] = next.splice(from, 1);
  if (!item) return s;
  next.splice(dest > from ? dest - 1 : dest, 0, item);
  const active =
    next.find((sh) => sh.id === s.activeSheetId) || next[0]!;
  return flattenSheet(
    { ...s, sheets: next, activeSheetId: active.id },
    active,
  );
}

export function renameSheet(
  session: SheetSession,
  sheetId: string,
  name: string,
): SheetSession {
  const s = commitSheetActiveSheet(normalizeSheetWorkbook(session));
  const sheets = s.sheets || [];
  const i = sheets.findIndex((sh) => sh.id === sheetId);
  if (i < 0) return s;
  const nextName = uniqueSheetName(
    name,
    sheets.filter((sh) => sh.id !== sheetId),
  );
  const nextSheets = [...sheets];
  nextSheets[i] = { ...sheets[i]!, name: nextName };
  const next = { ...s, sheets: nextSheets };
  if (nextSheets.length === 1) {
    return { ...next, title: nextName };
  }
  return next;
}

export function duplicateSheet(
  session: SheetSession,
  sheetId: string,
): SheetSession {
  const s = commitSheetActiveSheet(normalizeSheetWorkbook(session));
  const sheets = s.sheets || [];
  if (sheets.length >= SHEET_SHEET_CAP) return s;
  const src = sheets.find((sh) => sh.id === sheetId);
  if (!src) return s;
  const copy: Sheet = {
    ...structuredClone(src),
    id: nid("sheet"),
    name: uniqueSheetName(`Copy of ${src.name}`, sheets),
  };
  delete copy.matchRole;
  const idx = sheets.findIndex((sh) => sh.id === sheetId);
  const nextSheets = [...sheets];
  nextSheets.splice(idx + 1, 0, copy);
  return flattenSheet(
    { ...s, sheets: nextSheets, activeSheetId: copy.id },
    copy,
  );
}

function remapSheetFieldStyles(
  styles: SheetSession["fieldStyles"],
  idMap: Map<string, string>,
): SheetSession["fieldStyles"] {
  if (!styles) return undefined;
  const out: NonNullable<SheetSession["fieldStyles"]> = {};
  for (const [oldId, style] of Object.entries(styles)) {
    const nextId = idMap.get(oldId);
    if (!nextId) continue;
    out[nextId] = { ...style };
  }
  return Object.keys(out).length ? out : undefined;
}

function remapSheetCellStyles(
  styles: SheetSession["cellStyles"],
  fieldMap: Map<string, string>,
  rowIds?: Set<string>,
): SheetSession["cellStyles"] {
  if (!styles) return undefined;
  const out: NonNullable<SheetSession["cellStyles"]> = {};
  for (const [rowId, cells] of Object.entries(styles)) {
    if (rowIds && !rowIds.has(rowId)) continue;
    const next: Record<string, SheetCellStyle> = {};
    for (const [fieldId, style] of Object.entries(cells)) {
      const nextId = fieldMap.get(fieldId);
      if (!nextId) continue;
      next[nextId] = { ...style };
    }
    if (Object.keys(next).length) out[rowId] = next;
  }
  return Object.keys(out).length ? out : undefined;
}

function remapSheetColumnWidths(
  widths: Record<string, number> | undefined,
  idMap: Map<string, string>,
): Record<string, number> | undefined {
  if (!widths) return undefined;
  const out: Record<string, number> = {};
  for (const [oldId, width] of Object.entries(widths)) {
    const nextId = idMap.get(oldId);
    if (!nextId || !Number.isFinite(width)) continue;
    out[nextId] = width;
  }
  return Object.keys(out).length ? out : undefined;
}

function dropSheetFieldFromStyles(
  session: SheetSession,
  fieldId: string,
): Pick<SheetSession, "cellStyles" | "fieldStyles" | "sheetView"> {
  const fieldStyles = { ...(session.fieldStyles || {}) };
  delete fieldStyles[fieldId];
  const cellStyles: NonNullable<SheetSession["cellStyles"]> = {};
  for (const [rowId, cells] of Object.entries(session.cellStyles || {})) {
    if (!(fieldId in cells)) {
      cellStyles[rowId] = cells;
      continue;
    }
    const next = { ...cells };
    delete next[fieldId];
    if (Object.keys(next).length) cellStyles[rowId] = next;
  }
  const view = session.sheetView;
  let sheetView = view;
  if (view) {
    const columnWidths = view.columnWidths
      ? { ...view.columnWidths }
      : undefined;
    if (columnWidths) delete columnWidths[fieldId];
    const hiddenFieldIds = (view.hiddenFieldIds || []).filter(
      (id) => id !== fieldId,
    );
    const pinnedFieldIds = (view.pinnedFieldIds || []).filter(
      (id) => id !== fieldId,
    );
    const columnFilters = (view.columnFilters || []).filter(
      (f) => f.fieldId !== fieldId,
    );
    const sortFieldId =
      view.sortFieldId === fieldId ? null : view.sortFieldId;
    sheetView = normalizeSheetView({
      ...view,
      columnWidths:
        columnWidths && Object.keys(columnWidths).length
          ? columnWidths
          : undefined,
      hiddenFieldIds,
      pinnedFieldIds,
      columnFilters,
      sortFieldId,
    });
    if (!Object.keys(sheetView).length) sheetView = undefined;
  }
  return {
    cellStyles: Object.keys(cellStyles).length ? cellStyles : undefined,
    fieldStyles: Object.keys(fieldStyles).length ? fieldStyles : undefined,
    sheetView,
  };
}

export type SheetExtractedViewRow = {
  values: Record<string, string | number | boolean | null>;
  geometry?: Geometry | null;
};

/**
 * Snapshot filtered view rows onto a new source-less sheet (manual values).
 * The new sheet is independent of the original dataset so Insert Layer /
 * Analyze operate on this slice only.
 */
export function extractSheetViewToSheet(
  session: SheetSession,
  input: {
    name: string;
    rows: SheetExtractedViewRow[];
    /** When set, only these output fields are copied (visible view columns). */
    fieldIds?: string[];
  },
): SheetSession {
  const s = commitSheetActiveSheet(normalizeSheetWorkbook(session));
  const sheets = s.sheets || [];
  if (sheets.length >= SHEET_SHEET_CAP) return s;
  const allow = input.fieldIds?.length
    ? new Set(input.fieldIds)
    : null;
  const srcFields = allow
    ? s.outputFields.filter((f) => allow.has(f.id))
    : s.outputFields;
  if (!srcFields.length) return s;

  const idMap = new Map<string, string>();
  const outputFields: SheetOutputField[] = srcFields.map((field) => {
    const id = nid("cf");
    idMap.set(field.id, id);
    return {
      id,
      name: field.name,
      alias: field.alias,
      description: field.description,
      type: field.type,
      ...(field.geoRole ? { geoRole: field.geoRole } : {}),
      sources: [],
      enumValues: field.enumValues,
      valueRule: { kind: "manual" },
    };
  });

  const slice = (input.rows || []).slice(0, SHEET_TABLE_UPLOAD_ROW_CAP);
  const workbookRowIds = slice.map(() => nid("wb"));
  const manualValues: SheetSession["manualValues"] = {};
  const workbookGeometries: Record<string, Geometry> = {};
  slice.forEach((row, i) => {
    const id = workbookRowIds[i]!;
    const cells: Record<string, string | number | boolean | null> = {};
    for (const [oldId, value] of Object.entries(row.values || {})) {
      const nextId = idMap.get(oldId);
      if (!nextId || value === null || value === undefined || value === "") {
        continue;
      }
      cells[nextId] = value;
    }
    if (Object.keys(cells).length) manualValues[id] = cells;
    if (row.geometry) workbookGeometries[id] = row.geometry;
  });

  const primaryFieldId = s.primaryFieldId
    ? idMap.get(s.primaryFieldId) ?? outputFields[0]?.id ?? null
    : outputFields[0]?.id ?? null;
  const geometryFieldId = s.geometryFieldId
    ? idMap.get(s.geometryFieldId) ?? null
    : null;

  const sheet: Sheet = {
    ...blankSheet(
      nid("sheet"),
      uniqueSheetName(input.name || "View", sheets),
    ),
    outputFields,
    primaryFieldId,
    geometryFieldId,
    workbookRowIds,
    manualValues,
    workbookGeometries: Object.keys(workbookGeometries).length
      ? workbookGeometries
      : undefined,
    rowOrigin: { kind: "blank" },
    lockAllColumns: false,
    fieldStyles: remapSheetFieldStyles(s.fieldStyles, idMap),
    cellStyles: remapSheetCellStyles(
      s.cellStyles,
      idMap,
      new Set([SHEET_TITLE_ROW_ID]),
    ),
    view: normalizeSheetView({
      columnWidths: remapSheetColumnWidths(s.sheetView?.columnWidths, idMap),
      columnWidthMode: s.sheetView?.columnWidthMode,
      frozenThrough: s.sheetView?.frozenThrough,
      headerRowId: s.sheetView?.headerRowId,
    }),
  };
  return flattenSheet(
    { ...s, sheets: [...sheets, sheet], activeSheetId: sheet.id },
    sheet,
  );
}

let sheetClipboard: Sheet | null = null;

/** Independent clone for another workbook — new id, no shared layer / match role. */
function cloneSheetForOtherWorkbook(
  sheet: Sheet,
  existing: Sheet[],
): Sheet {
  const copy = structuredClone(sheet);
  delete copy.matchRole;
  return {
    ...copy,
    id: nid("sheet"),
    name: uniqueSheetName(sheet.name, existing),
    outputLayerId: null,
    outputLayerContentKey: null,
    outputLayerSaveCount: 0,
    findRunId: null,
    findRunStatus:
      sheet.findRunStatus === "completed" ? "completed" : null,
  };
}

export function copySheetToClipboard(
  session: SheetSession,
  sheetId: string,
): boolean {
  const s = commitSheetActiveSheet(normalizeSheetWorkbook(session));
  const src = (s.sheets || []).find((sh) => sh.id === sheetId);
  if (!src) return false;
  sheetClipboard = structuredClone(src);
  return true;
}

export function hasSheetClipboard(): boolean {
  return sheetClipboard != null;
}

/** Insert a cloned subsheet into this workbook (new id / unique name). */
export function insertSheetClone(
  session: SheetSession,
  sheet: Sheet,
): SheetSession {
  const s = commitSheetActiveSheet(normalizeSheetWorkbook(session));
  const sheets = s.sheets || [];
  if (sheets.length >= SHEET_SHEET_CAP) return s;
  const copy = cloneSheetForOtherWorkbook(sheet, sheets);
  return flattenSheet(
    { ...s, sheets: [...sheets, copy], activeSheetId: copy.id },
    copy,
  );
}

/** Paste a copied sheet into this workbook (new id / unique name). */
export function pasteSheet(session: SheetSession): SheetSession {
  const clip = sheetClipboard;
  if (!clip) return session;
  return insertSheetClone(session, clip);
}

/** Copy / Move Sheet → New Sheet (create a workspace Sheet tab). */
export const SHEET_TRANSFER_NEW_TAB = "__new__";

/** One-subsheet workbook for promoting a grid to its own Sheet tab. */
export function workbookFromTransferredSheet(
  sheet: Sheet,
  title: string,
): SheetSession {
  const copy = cloneSheetForOtherWorkbook(sheet, []);
  const titled = sheetLiveTitle(title);
  return flattenSheet(
    {
      ...emptySheetSession({ title: titled }),
      title: titled,
      sheets: [copy],
      activeSheetId: copy.id,
    },
    copy,
  );
}

/**
 * Copy or move a subsheet into a brand-new Sheets tab (one grid).
 */
export function transferSheetToNewWorkbook(
  source: SheetSession,
  sheetId: string,
  mode: "copy" | "move",
  tabTitle: string,
): { source: SheetSession; dest: SheetSession } | null {
  const srcCommitted = commitSheetActiveSheet(
    normalizeSheetWorkbook(source),
  );
  const srcSheet = (srcCommitted.sheets || []).find((sh) => sh.id === sheetId);
  if (!srcSheet) return null;
  const dest = workbookFromTransferredSheet(srcSheet, tabTitle);
  if (mode === "copy") {
    return { source: srcCommitted, dest };
  }
  const srcCount = srcCommitted.sheets?.length || 1;
  const nextSource =
    srcCount <= 1
      ? resetSheetActiveSheet(srcCommitted)
      : removeSheet(srcCommitted, sheetId);
  return { source: nextSource, dest };
}

/**
 * Copy or move a subsheet into another Sheets tab.
 * LOOKUP / match stay in-tab — the destination is a distinct grid.
 */
export function transferSheetBetweenWorkbooks(
  source: SheetSession,
  dest: SheetSession,
  sheetId: string,
  mode: "copy" | "move",
): { source: SheetSession; dest: SheetSession } | null {
  const srcCommitted = commitSheetActiveSheet(
    normalizeSheetWorkbook(source),
  );
  const srcSheet = (srcCommitted.sheets || []).find((sh) => sh.id === sheetId);
  if (!srcSheet) return null;
  const destCommitted = commitSheetActiveSheet(
    normalizeSheetWorkbook(dest),
  );
  const destCount = destCommitted.sheets?.length || 1;
  if (destCount >= SHEET_SHEET_CAP) return null;
  const nextDest = insertSheetClone(destCommitted, srcSheet);
  if ((nextDest.sheets?.length || 0) <= destCount) return null;
  if (mode === "copy") {
    return { source: srcCommitted, dest: nextDest };
  }
  const srcCount = srcCommitted.sheets?.length || 1;
  const nextSource =
    srcCount <= 1
      ? resetSheetActiveSheet(srcCommitted)
      : removeSheet(srcCommitted, sheetId);
  return { source: nextSource, dest: nextDest };
}

/** Activate or add a sheet bound to a catalog / map layer. */
export function ensureSheetLayerSheet(
  session: SheetSession,
  layer: { id: string; title: string },
): SheetSession {
  const s = commitSheetActiveSheet(normalizeSheetWorkbook(session));
  const sheets = s.sheets || [];
  const existing = sheets.find(
    (sh) => sh.sources[0]?.projectLayerId === layer.id,
  );
  if (existing) {
    return flattenSheet(
      { ...s, activeSheetId: existing.id },
      existing,
    );
  }
  if (sheets.length >= SHEET_SHEET_CAP) {
    return flattenSheet(s, sheets[0]!);
  }
  const sheet = inspectSheetForLayer(
    uniqueSheetName(layer.title || "Layer", sheets),
    layer.id,
    layer.title || "Layer",
  );
  return flattenSheet(
    { ...s, sheets: [...sheets, sheet], activeSheetId: sheet.id },
    sheet,
  );
}

/** Header cells are bold until Bold is turned off. Other cells are bold only when set. */
export function sheetEffectiveBold(
  style: SheetCellStyle | undefined,
  header: boolean,
): boolean {
  if (style?.bold === true) return true;
  if (style?.bold === false) return false;
  return header;
}

export function sheetEffectiveItalic(
  style: SheetCellStyle | undefined,
): boolean {
  return style?.italic === true;
}

export function resolveSheetCellStyle(
  session: SheetSession,
  rowId: string,
  fieldId: string,
): SheetCellStyle | undefined {
  const field = session.fieldStyles?.[fieldId];
  const cell = session.cellStyles?.[rowId]?.[fieldId];
  const output = session.outputFields.find((f) => f.id === fieldId);
  const viewLocked = sheetIsViewLocked(session);
  const base = viewLocked
    ? { fill: SHEET_LOCKED_SHEET_FILL }
    : output && sheetIsCoordinateField(output, session)
      ? { fill: SHEET_COORDINATE_COLUMN_FILL }
      : undefined;
  if (!field && !cell && !base) return undefined;
  return { ...base, ...field, ...cell };
}

const SHEET_CELL_URL_RE = /(?:https?:\/\/|mailto:|www\.)[^\s<>"'`]+/gi;

function trimSheetCellUrlMatch(raw: string): string {
  return raw.replace(/[),.;:!?]+$/g, "");
}

export type SheetCellLinkRun =
  | { kind: "text"; text: string }
  | { kind: "link"; text: string; href: string };

/** Split visible URLs in a cell (Alt+Enter / spaces) into distinct link runs. */
export function splitSheetCellLinkRuns(
  displayText: string,
  storedHref?: string | null,
): SheetCellLinkRun[] {
  const text = String(displayText ?? "");
  const runs: SheetCellLinkRun[] = [];
  if (!text) {
    if (storedHref) return [{ kind: "link", text: storedHref, href: storedHref }];
    return [];
  }
  const re = new RegExp(SHEET_CELL_URL_RE.source, "gi");
  let cursor = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const raw = m[0];
    const label = trimSheetCellUrlMatch(raw);
    const href = normalizeDocsHref(label);
    if (m.index > cursor) {
      runs.push({ kind: "text", text: text.slice(cursor, m.index) });
    }
    if (href) {
      runs.push({ kind: "link", text: label, href });
      cursor = m.index + label.length;
    } else {
      runs.push({ kind: "text", text: raw });
      cursor = m.index + raw.length;
    }
    re.lastIndex = cursor;
  }
  if (cursor < text.length) runs.push({ kind: "text", text: text.slice(cursor) });
  if (!runs.some((r) => r.kind === "link") && storedHref) {
    return [{ kind: "link", text, href: storedHref }];
  }
  return runs;
}

/** First URL in the cell, or a stored Ctrl+K href. */
export function resolveSheetCellHref(
  session: SheetSession,
  rowId: string,
  fieldId: string,
  displayText: string,
): string | null {
  const style = resolveSheetCellStyle(session, rowId, fieldId);
  const stored =
    style && Object.prototype.hasOwnProperty.call(style, "href")
      ? style.href || null
      : null;
  const first = splitSheetCellLinkRuns(displayText, stored).find(
    (r) => r.kind === "link",
  );
  return first && first.kind === "link" ? first.href : null;
}

export function applySheetCellLink(
  session: SheetSession,
  rowId: string,
  fieldId: string,
  displayText: string,
  href: string | null,
): SheetSession {
  if (sheetIsViewLocked(session)) return session;
  let next = session;
  if (isSheetTitleRow(rowId)) {
    if (parseSheetPadCol(fieldId) != null) return session;
    const field = session.outputFields.find((f) => f.id === fieldId);
    if (!field) return session;
    const label = displayText.trim() || field.name;
    next = updateSheetOutputField(session, fieldId, {
      alias: label,
      name: label,
    });
  } else if (
    parseSheetPadCol(fieldId) == null &&
    parseSheetPadRow(rowId) == null
  ) {
    const field = session.outputFields.find((f) => f.id === fieldId);
    if (field && sheetCellWriteLocked(session, fieldId)) return session;
    const prevRow = { ...(session.manualValues[rowId] || {}) };
    const nextManual = { ...(session.manualValues || {}) };
    if (displayText === "") {
      delete prevRow[fieldId];
      if (Object.keys(prevRow).length === 0) delete nextManual[rowId];
      else nextManual[rowId] = prevRow;
    } else {
      nextManual[rowId] = { ...prevRow, [fieldId]: displayText };
    }
    next = { ...session, manualValues: nextManual };
  }
  return applySheetRangeStyle(next, [{ rowId, fieldId }], { href });
}

function mergeSheetCellStyle(
  base: SheetCellStyle | undefined,
  patch: SheetCellStyle,
): SheetCellStyle {
  const next: SheetCellStyle = { ...(base || {}), ...patch };
  if (patch.fill === "") delete next.fill;
  if (patch.color === "") delete next.color;
  return next;
}

function sheetCellStyleIsEmpty(style: SheetCellStyle): boolean {
  return (
    !style.fill &&
    !style.color &&
    !style.align &&
    style.fontSize == null &&
    !style.wrap &&
    !style.comment &&
    style.href === undefined &&
    style.commentAt == null &&
    !style.commentBy &&
    style.bold == null &&
    style.italic == null &&
    style.format == null &&
    style.decimals == null
  );
}

export function applySheetRangeStyle(
  session: SheetSession,
  cells: Array<{ rowId: string; fieldId: string }>,
  patch: SheetCellStyle,
): SheetSession {
  if (!cells.length) return session;
  const cellStyles: NonNullable<SheetSession["cellStyles"]> = {
    ...(session.cellStyles || {}),
  };
  for (const { rowId, fieldId } of cells) {
    if (parseSheetPadCol(fieldId) != null) continue;
    if (parseSheetPadRow(rowId) != null) continue;
    const row = { ...(cellStyles[rowId] || {}) };
    const merged = mergeSheetCellStyle(row[fieldId], patch);
    if (sheetCellStyleIsEmpty(merged)) delete row[fieldId];
    else row[fieldId] = merged;
    if (Object.keys(row).length) cellStyles[rowId] = row;
    else delete cellStyles[rowId];
  }
  return {
    ...session,
    cellStyles: Object.keys(cellStyles).length ? cellStyles : undefined,
  };
}

/** Column-wide format. Strips the same keys from cell overrides in those columns so they do not fight the column style. Other cell properties stay. */
export function applySheetFieldStyles(
  session: SheetSession,
  fieldIds: string[],
  patch: SheetCellStyle,
): SheetSession {
  const ids = [
    ...new Set(
      fieldIds.filter((id) => {
        if (!id || parseSheetPadCol(id) != null) return false;
        return session.outputFields.some((f) => f.id === id);
      }),
    ),
  ];
  if (!ids.length) return session;
  const fieldStyles: NonNullable<SheetSession["fieldStyles"]> = {
    ...(session.fieldStyles || {}),
  };
  for (const id of ids) {
    const merged = mergeSheetCellStyle(fieldStyles[id], patch);
    if (sheetCellStyleIsEmpty(merged)) delete fieldStyles[id];
    else fieldStyles[id] = merged;
  }
  return stripSheetCellStyleKeys(
    {
      ...session,
      fieldStyles: Object.keys(fieldStyles).length ? fieldStyles : undefined,
    },
    patch,
    { fieldIds: ids },
  );
}

/** Drop Wrap/Cut overrides. Cell values and other format stay. */
export function clearSheetWrapStyles(session: SheetSession): SheetSession {
  let changed = false;
  const fieldStyles: NonNullable<SheetSession["fieldStyles"]> = {
    ...(session.fieldStyles || {}),
  };
  for (const [id, style] of Object.entries(fieldStyles)) {
    if (!style.wrap) continue;
    changed = true;
    const next = { ...style };
    delete next.wrap;
    if (sheetCellStyleIsEmpty(next)) delete fieldStyles[id];
    else fieldStyles[id] = next;
  }
  const cellStyles: NonNullable<SheetSession["cellStyles"]> = {
    ...(session.cellStyles || {}),
  };
  for (const [rowId, cells] of Object.entries(cellStyles)) {
    let rowChanged = false;
    const nextRow = { ...cells };
    for (const [fieldId, style] of Object.entries(cells)) {
      if (!style.wrap) continue;
      rowChanged = true;
      const next = { ...style };
      delete next.wrap;
      if (sheetCellStyleIsEmpty(next)) delete nextRow[fieldId];
      else nextRow[fieldId] = next;
    }
    if (!rowChanged) continue;
    changed = true;
    if (Object.keys(nextRow).length) cellStyles[rowId] = nextRow;
    else delete cellStyles[rowId];
  }
  if (!changed) return session;
  return {
    ...session,
    fieldStyles: Object.keys(fieldStyles).length ? fieldStyles : undefined,
    cellStyles: Object.keys(cellStyles).length ? cellStyles : undefined,
  };
}

function stripSheetCellStyleKeys(
  session: SheetSession,
  patch: SheetCellStyle,
  scope?: { fieldIds?: string[]; rowIds?: string[] },
): SheetSession {
  const keys = (
    [
      "fill",
      "color",
      "align",
      "fontSize",
      "bold",
      "italic",
      "wrap",
      "href",
      "comment",
      "commentAt",
      "commentBy",
      "format",
    ] as const
  ).filter((k) => patch[k] !== undefined);
  if (!keys.length || !session.cellStyles) return session;
  const fieldSet = scope?.fieldIds ? new Set(scope.fieldIds) : null;
  const rowSet = scope?.rowIds ? new Set(scope.rowIds) : null;
  const cellStyles: NonNullable<SheetSession["cellStyles"]> = {};
  for (const [rowId, cells] of Object.entries(session.cellStyles)) {
    if (rowSet && !rowSet.has(rowId)) {
      cellStyles[rowId] = cells;
      continue;
    }
    const next: Record<string, SheetCellStyle> = {};
    for (const [fieldId, style] of Object.entries(cells)) {
      if (fieldSet && !fieldSet.has(fieldId)) {
        next[fieldId] = style;
        continue;
      }
      const stripped: SheetCellStyle = { ...style };
      for (const k of keys) delete stripped[k];
      if (
        stripped.fill ||
        stripped.color ||
        stripped.align ||
        stripped.fontSize ||
        stripped.bold != null ||
        stripped.italic != null ||
        stripped.wrap ||
        stripped.comment ||
        stripped.href ||
        stripped.href === null ||
        stripped.format
      ) {
        next[fieldId] = stripped;
      }
    }
    if (Object.keys(next).length) cellStyles[rowId] = next;
  }
  return {
    ...session,
    cellStyles: Object.keys(cellStyles).length ? cellStyles : undefined,
  };
}

function normalizeSheetCellStyles(
  raw: unknown,
): SheetSession["cellStyles"] {
  if (!raw || typeof raw !== "object") return undefined;
  const out: NonNullable<SheetSession["cellStyles"]> = {};
  for (const [rowId, cells] of Object.entries(
    raw as Record<string, unknown>,
  )) {
    if (!rowId || !cells || typeof cells !== "object") continue;
    const next: Record<string, SheetCellStyle> = {};
    for (const [fieldId, style] of Object.entries(
      cells as Record<string, unknown>,
    )) {
      const parsed = parseSheetCellStyle(style);
      if (parsed) next[fieldId] = parsed;
    }
    if (Object.keys(next).length) out[rowId] = next;
  }
  return Object.keys(out).length ? out : undefined;
}

function normalizeSheetFieldStyles(
  raw: unknown,
): SheetSession["fieldStyles"] {
  if (!raw || typeof raw !== "object") return undefined;
  const out: NonNullable<SheetSession["fieldStyles"]> = {};
  for (const [fieldId, style] of Object.entries(
    raw as Record<string, unknown>,
  )) {
    const parsed = parseSheetCellStyle(style);
    if (parsed) out[fieldId] = parsed;
  }
  return Object.keys(out).length ? out : undefined;
}

function parseSheetFontSize(raw: unknown): number | undefined {
  const n =
    typeof raw === "number"
      ? raw
      : typeof raw === "string"
        ? Number(raw.trim())
        : NaN;
  if (!Number.isFinite(n) || n < 8 || n > 24) return undefined;
  return Math.round(n);
}

function parseSheetCellStyle(raw: unknown): SheetCellStyle | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const next: SheetCellStyle = {};
  if (typeof o.fill === "string" && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(o.fill)) {
    next.fill = o.fill;
  }
  if (typeof o.color === "string" && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(o.color)) {
    next.color = o.color;
  }
  if (o.align === "left" || o.align === "center" || o.align === "right") {
    next.align = o.align;
  }
  if (o.wrap === "overflow" || o.wrap === "wrap" || o.wrap === "clip") {
    next.wrap = o.wrap;
  }
  const fontSize = parseSheetFontSize(o.fontSize);
  if (fontSize != null) next.fontSize = fontSize;
  if (o.bold === true || o.bold === false) next.bold = o.bold;
  if (o.italic === true || o.italic === false) next.italic = o.italic;
  const format = parseSheetDisplayFormat(o.format);
  if (format) next.format = format;
  if (typeof o.decimals === "number" && Number.isFinite(o.decimals)) {
    next.decimals = Math.max(0, Math.min(10, Math.floor(o.decimals)));
  }
  if (typeof o.comment === "string") {
    const comment = o.comment.trim().slice(0, 4000);
    if (comment) next.comment = comment;
  }
  if (typeof o.commentAt === "number" && Number.isFinite(o.commentAt)) {
    next.commentAt = Math.floor(o.commentAt);
  }
  if (typeof o.commentBy === "string") {
    const by = o.commentBy.trim().slice(0, 80);
    if (by) next.commentBy = by;
  }
  if (o.href === null) {
    next.href = null;
  } else if (typeof o.href === "string") {
    const href = normalizeDocsHref(o.href);
    if (href) next.href = href;
  }
  return Object.keys(next).length ? next : null;
}

export function removeSheet(
  session: SheetSession,
  sheetId: string,
): SheetSession {
  const s = commitSheetActiveSheet(normalizeSheetWorkbook(session));
  const sheets = s.sheets || [];
  if (sheets.length <= 1) return s;
  const idx = sheets.findIndex((sh) => sh.id === sheetId);
  if (idx < 0) return s;
  const nextSheets = sheets.filter((sh) => sh.id !== sheetId);
  const fallback =
    s.activeSheetId === sheetId
      ? nextSheets[Math.max(0, idx - 1)]!
      : nextSheets.find((sh) => sh.id === s.activeSheetId) || nextSheets[0]!;
  return flattenSheet(
    { ...s, sheets: nextSheets, activeSheetId: fallback.id },
    fallback,
  );
}

export function emptySheetSession(
  opts?: Partial<SheetSession>,
): SheetSession {
  const session: SheetSession = {
    title: sheetLiveTitle(opts?.title || SHEET_DEFAULT_TITLE),
    sources: opts?.sources || [],
    join: opts?.join || { kind: "none" },
    stage: opts?.stage || "values",
    outputFields: opts?.outputFields || [],
    primaryFieldId: opts?.primaryFieldId ?? null,
    geometryFieldId: opts?.geometryFieldId ?? null,
    workbookRowIds: opts?.workbookRowIds,
    workbookGeometries: opts?.workbookGeometries,
    rowOrigin: opts?.rowOrigin,
    manualValues: opts?.manualValues || {},
    aiSuggestions: opts?.aiSuggestions,
    excludedRowIds: opts?.excludedRowIds,
    outputLayerId: opts?.outputLayerId ?? null,
    outputLayerContentKey: opts?.outputLayerContentKey ?? null,
    outputLayerSaveCount: opts?.outputLayerSaveCount ?? 0,
    schemaSeedVersion:
      opts?.schemaSeedVersion ?? SHEET_UNION_SEED_VERSION,
    schemaSeededSourceKeys: opts?.schemaSeededSourceKeys,
    omittedSourceFields: opts?.omittedSourceFields,
    findResults: opts?.findResults,
    findRunId: opts?.findRunId ?? null,
    findRunStatus: opts?.findRunStatus ?? null,
    findIdentityFieldId: opts?.findIdentityFieldId ?? null,
    statusFieldId: opts?.statusFieldId,
    columnFillResults: opts?.columnFillResults,
    columnFillSummary: opts?.columnFillSummary,
    sheets: opts?.sheets,
    activeSheetId: opts?.activeSheetId,
    analysisResultsBlockId: opts?.analysisResultsBlockId,
    analysisTool: opts?.analysisTool,
    schemaScope: opts?.schemaScope,
    cellStyles: opts?.cellStyles,
    fieldStyles: opts?.fieldStyles,
    lockAllColumns: opts?.lockAllColumns,
    unlockedFieldIds: opts?.unlockedFieldIds,
    lockedFieldIds: opts?.lockedFieldIds,
    unlockedGeospatialFieldIds: opts?.unlockedGeospatialFieldIds,
    sheetView: opts?.sheetView,
    visualAssets: opts?.visualAssets,
  };
  return normalizeSheetWorkbook(session);
}

/**
 * Promote a data row to the title row (row 1): copy cell text into field
 * aliases/names, then drop that row from the dataset.
 */
export function promoteSheetRowToHeader(
  session: SheetSession,
  rowId: string,
  labelsByFieldId: Record<string, string>,
): SheetSession {
  const id = String(rowId || "").trim();
  if (!id || isSheetTitleRow(id)) return session;
  let next = session;
  for (const field of session.outputFields) {
    const raw = String(labelsByFieldId[field.id] ?? "").trim();
    if (!raw) continue;
    next = updateSheetOutputField(next, field.id, {
      alias: raw,
      name: raw,
    });
  }
  return excludeSheetRows(next, [id]);
}

/** Restore Header titles to source field names (one Header row at a time). */
export function demoteSheetHeader(session: SheetSession): SheetSession {
  let next = session;
  for (const field of session.outputFields) {
    const original = String(field.sources[0]?.field || "").trim() || field.name;
    if (field.alias === original && field.name === original) continue;
    next = updateSheetOutputField(next, field.id, {
      alias: original,
      name: original,
    });
  }
  return next;
}

/** Drop one or more preview rows from the session (Edit Values trash). */
export function excludeSheetRows(
  session: SheetSession,
  rowIds: string[],
): SheetSession {
  const ids = [
    ...new Set(rowIds.map((id) => String(id || "").trim()).filter(Boolean)),
  ];
  if (!ids.length) return session;
  const excluded = new Set([...(session.excludedRowIds || []), ...ids]);
  const drop = new Set(ids);
  const workbookRowIds = session.workbookRowIds?.filter((id) => !drop.has(id));
  const manualValues = { ...session.manualValues };
  const aiSuggestions = { ...(session.aiSuggestions || {}) };
  const findResults = { ...(session.findResults || {}) };
  const columnFillResults = { ...(session.columnFillResults || {}) };
  const cellStyles = { ...(session.cellStyles || {}) };
  const workbookGeometries = { ...(session.workbookGeometries || {}) };
  for (const id of ids) {
    delete manualValues[id];
    delete aiSuggestions[id];
    delete findResults[id];
    delete columnFillResults[id];
    delete cellStyles[id];
    delete workbookGeometries[id];
  }
  return {
    ...session,
    excludedRowIds: [...excluded],
    workbookRowIds:
      workbookRowIds && workbookRowIds.length ? workbookRowIds : undefined,
    workbookGeometries: Object.keys(workbookGeometries).length
      ? workbookGeometries
      : undefined,
    manualValues,
    aiSuggestions: Object.keys(aiSuggestions).length
      ? aiSuggestions
      : undefined,
    findResults: Object.keys(findResults).length ? findResults : undefined,
    columnFillResults: Object.keys(columnFillResults).length
      ? columnFillResults
      : undefined,
    cellStyles: Object.keys(cellStyles).length ? cellStyles : undefined,
  };
}

function coerceSheetScalar(
  raw: unknown,
): string | number | boolean | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "boolean" || typeof raw === "number") return raw;
  if (typeof raw === "string") return raw;
  return String(raw);
}

function normalizeSheetFindRunStatus(
  raw: unknown,
): SheetFindRunStatus | null {
  const s = String(raw || "").trim();
  if (
    s === "pending" ||
    s === "running" ||
    s === "paused" ||
    s === "completed" ||
    s === "error"
  ) {
    return s;
  }
  return null;
}

export function normalizeSheetFindResults(
  raw: unknown,
): Record<string, Record<string, SheetFindCellResult>> | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const out: Record<string, Record<string, SheetFindCellResult>> = {};
  for (const [rowId, cells] of Object.entries(raw as Record<string, unknown>)) {
    if (!rowId || !cells || typeof cells !== "object") continue;
    const nextCells: Record<string, SheetFindCellResult> = {};
    for (const [fieldId, cell] of Object.entries(
      cells as Record<string, unknown>,
    )) {
      if (!fieldId || !cell || typeof cell !== "object") continue;
      const o = cell as Record<string, unknown>;
      const statusRaw = String(o.status || "unknown");
      const status: SheetFindResultStatus =
        statusRaw === "answered" ||
        statusRaw === "unknown" ||
        statusRaw === "unsupported"
          ? statusRaw
          : "unknown";
      const value = coerceSheetScalar(o.value);
      const url = String(o.url || "").trim();
      const title = String(o.title || "").trim();
      const excerpt = String(o.excerpt || "").trim();
      nextCells[fieldId] = {
        status,
        value,
        ...(url ? { url: url.slice(0, 2000) } : {}),
        ...(title ? { title: title.slice(0, 300) } : {}),
        ...(excerpt ? { excerpt: excerpt.slice(0, 500) } : {}),
      };
    }
    if (Object.keys(nextCells).length) out[rowId] = nextCells;
  }
  return Object.keys(out).length ? out : undefined;
}

export function normalizeSheetColumnFillResults(
  raw: unknown,
): Record<string, Record<string, SheetColumnFillResult>> | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const out: Record<string, Record<string, SheetColumnFillResult>> = {};
  for (const [rowId, cells] of Object.entries(raw as Record<string, unknown>)) {
    if (!rowId || !cells || typeof cells !== "object") continue;
    const nextCells: Record<string, SheetColumnFillResult> = {};
    for (const [fieldId, cell] of Object.entries(
      cells as Record<string, unknown>,
    )) {
      if (!fieldId || !cell || typeof cell !== "object") continue;
      const o = cell as Record<string, unknown>;
      const statusRaw = String(o.status || "empty");
      const status: SheetColumnFillStatus =
        statusRaw === "answered" ||
        statusRaw === "empty" ||
        statusRaw === "overlap" ||
        statusRaw === "unmatched"
          ? statusRaw
          : "empty";
      const featureId = String(o.featureId || "").trim();
      const matchedKey = String(o.matchedKey || "").trim();
      const overlapN = Number(o.overlapN);
      const overlapValues = Array.isArray(o.overlapValues)
        ? o.overlapValues
            .map((v) => String(v ?? "").trim())
            .filter(Boolean)
            .slice(0, 8)
            .map((v) => v.slice(0, 120))
        : [];
      nextCells[fieldId] = {
        status,
        value: coerceSheetScalar(o.value),
        ...(featureId ? { featureId: featureId.slice(0, 80) } : {}),
        ...(Number.isFinite(overlapN)
          ? { overlapN: Math.max(0, Math.floor(overlapN)) }
          : {}),
        ...(overlapValues.length ? { overlapValues } : {}),
        ...(matchedKey ? { matchedKey: matchedKey.slice(0, 200) } : {}),
      };
    }
    if (Object.keys(nextCells).length) out[rowId] = nextCells;
  }
  return Object.keys(out).length ? out : undefined;
}

export function normalizeSheetColumnFillSummary(
  raw: unknown,
): SheetColumnFillSummary | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const o = raw as Record<string, unknown>;
  const jobKey = String(o.jobKey || "").trim();
  if (!jobKey) return undefined;
  const fieldIds = Array.isArray(o.fieldIds)
    ? o.fieldIds.map((id) => String(id || "").trim()).filter(Boolean)
    : [];
  const n = (v: unknown) => {
    const x = Number(v);
    return Number.isFinite(x) ? Math.max(0, Math.floor(x)) : 0;
  };
  return {
    filled: n(o.filled),
    skipped: n(o.skipped),
    empty: n(o.empty),
    overlap: n(o.overlap),
    fieldIds,
    jobKey,
    rowCount: n(o.rowCount),
    at: n(o.at),
  };
}

/** Parse persisted valueRule; unknown shapes become passthrough. */
export function normalizeSheetValueRule(
  raw: unknown,
): NonNullable<SheetOutputField["valueRule"]> {
  if (!raw || typeof raw !== "object") return { kind: "passthrough" };
  const o = raw as Record<string, unknown>;
  const kind = String(o.kind || "");
  if (kind === "passthrough") return { kind: "passthrough" };
  if (kind === "coalesce") return { kind: "coalesce" };
  if (kind === "ai_fuse_string") return { kind: "ai_fuse_string" };
  if (kind === "manual") return { kind: "manual" };
  if (kind === "number_format") {
    const decimals = Number(o.decimals);
    return {
      kind: "number_format",
      decimals: Number.isFinite(decimals)
        ? Math.max(0, Math.min(8, Math.floor(decimals)))
        : 2,
    };
  }
  if (kind === "constant") {
    const value = coerceSheetScalar(o.value);
    if (value === null) return { kind: "passthrough" };
    return { kind: "constant", value };
  }
  if (kind === "by_match_status") {
    const whenRaw = Array.isArray(o.when) ? o.when : [];
    const when: SheetMatchStatusFill[] = [];
    for (const x of whenRaw) {
      const s = String(x);
      if (s === "matched" || s === "only_a" || s === "only_b") {
        if (!when.includes(s)) when.push(s);
      }
    }
    if (!when.length) return { kind: "passthrough" };
    const value = coerceSheetScalar(o.value);
    if (value === null) return { kind: "passthrough" };
    const otherwise =
      o.otherwise === undefined ? null : coerceSheetScalar(o.otherwise);
    return { kind: "by_match_status", when, value, otherwise };
  }
  if (kind === "find_metric") {
    const question = String(o.question || "").trim().slice(0, 280);
    if (!question) return { kind: "passthrough" };
    const unit = String(o.unit || "").trim().slice(0, 40);
    const identityFieldId = String(o.identityFieldId || "").trim();
    const sourceFieldId = String(o.sourceFieldId || "").trim();
    const missMode: SheetFindMissMode | undefined =
      o.missMode === "empty" || o.missMode === "label" ? o.missMode : undefined;
    const missLabel = String(o.missLabel || "").trim().slice(0, 80);
    const booleanFormat: SheetFindBooleanFormat | undefined =
      o.booleanFormat === "yes_no" || o.booleanFormat === "true_false"
        ? o.booleanFormat
        : undefined;
    return {
      kind: "find_metric",
      question,
      ...(unit ? { unit } : {}),
      ...(identityFieldId ? { identityFieldId } : {}),
      ...(sourceFieldId ? { sourceFieldId } : {}),
      ...(missMode ? { missMode } : {}),
      ...(missMode === "label" && missLabel ? { missLabel } : {}),
      ...(booleanFormat ? { booleanFormat } : {}),
    };
  }
  if (kind === "find_metric_source") {
    const answerFieldId = String(o.answerFieldId || "").trim();
    if (!answerFieldId) return { kind: "passthrough" };
    return { kind: "find_metric_source", answerFieldId };
  }
  if (kind === "spatial_within") {
    const polygonLayerId = String(o.polygonLayerId || "").trim();
    const nameField = String(o.nameField || "").trim().slice(0, 80);
    const catalogLayerId = String(o.catalogLayerId || "").trim().slice(0, 80);
    if (!polygonLayerId || !nameField) return { kind: "passthrough" };
    const overlapMode = normalizeSheetPolygonOverlapMode(o.overlapMode);
    const missMode = normalizeSheetPolygonMissMode(o.missMode);
    return {
      kind: "spatial_within",
      polygonLayerId,
      nameField,
      ...(catalogLayerId ? { catalogLayerId } : {}),
      ...(overlapMode !== "join" ? { overlapMode } : {}),
      ...(missMode !== "label" ? { missMode } : {}),
    };
  }
  if (kind === "lookup") {
    const lookupLayerId = String(o.lookupLayerId || "").trim();
    const lookupKeyField = String(o.lookupKeyField || "").trim().slice(0, 80);
    const lookupValueField = String(o.lookupValueField || "").trim().slice(0, 80);
    const rowKeyFieldId = String(o.rowKeyFieldId || "").trim();
    if (
      !lookupLayerId ||
      !lookupKeyField ||
      !lookupValueField ||
      !rowKeyFieldId
    ) {
      return { kind: "passthrough" };
    }
    const sourceTitle = String(o.sourceTitle || "").trim().slice(0, 200);
    const sourceUrl = String(o.sourceUrl || "").trim().slice(0, 500);
    return {
      kind: "lookup",
      lookupLayerId,
      lookupKeyField,
      lookupValueField,
      rowKeyFieldId,
      ...(sourceTitle ? { sourceTitle } : {}),
      ...(sourceUrl ? { sourceUrl } : {}),
    };
  }
  if (kind === "sheet_lookup") {
    const sheetId = String(o.sheetId || "").trim();
    const keyFieldId = String(o.keyFieldId || "").trim();
    const valueFieldId = String(o.valueFieldId || "").trim();
    const rowKeyFieldId = String(o.rowKeyFieldId || "").trim();
    if (!sheetId || !keyFieldId || !valueFieldId || !rowKeyFieldId) {
      return { kind: "passthrough" };
    }
    const agg = String(o.aggregate || "").trim().toLowerCase();
    const aggregate: SheetLookupAggregate | undefined =
      agg === "average" || agg === "join" ? agg : undefined;
    return {
      kind: "sheet_lookup",
      sheetId,
      keyFieldId,
      valueFieldId,
      rowKeyFieldId,
      ...(aggregate ? { aggregate } : {}),
    };
  }
  if (kind === "polygon_area") {
    const unit = o.unit;
    return {
      kind: "polygon_area",
      unit:
        unit === "acre" ||
        unit === "mi2" ||
        unit === "m2" ||
        unit === "ha" ||
        unit === "km2"
          ? unit
          : "ft2",
    };
  }
  if (kind === "geometry_length") {
    const edge = o.edge === "perimeter" ? "perimeter" : "length";
    const unit = o.unit;
    return {
      kind: "geometry_length",
      unit: unit === "mi" || unit === "m" || unit === "km" ? unit : "ft",
      edge,
    };
  }
  return { kind: "passthrough" };
}

/** Coerce a typed fill string from the column-recipe UI. */
export function coerceSheetFillValue(
  raw: string,
  type: SheetFieldType,
): string | number | boolean {
  const t = raw.trim();
  if (type === "boolean") {
    const lower = t.toLowerCase();
    if (lower === "true" || lower === "1" || lower === "yes") return true;
    if (lower === "false" || lower === "0" || lower === "no") return false;
    return t;
  }
  if (type === "number") {
    const n = Number(t);
    return Number.isFinite(n) ? n : t;
  }
  return t;
}

export function setSheetFieldByMatchStatus(
  session: SheetSession,
  fieldId: string,
  rule: {
    when: SheetMatchStatusFill[];
    value: string | number | boolean;
    otherwise?: string | number | boolean | null;
  } | null,
): SheetSession {
  const f = session.outputFields.find((x) => x.id === fieldId);
  if (!f) return session;
  if (!rule || !rule.when.length) {
    return updateSheetOutputField(session, fieldId, {
      valueRule: {
        kind: f.sources.length >= 2 ? "coalesce" : "passthrough",
      },
    });
  }
  const when = [...new Set(rule.when)].filter(
    (x): x is SheetMatchStatusFill =>
      x === "matched" || x === "only_a" || x === "only_b",
  );
  if (!when.length) {
    return updateSheetOutputField(session, fieldId, {
      valueRule: {
        kind: f.sources.length >= 2 ? "coalesce" : "passthrough",
      },
    });
  }
  return updateSheetOutputField(session, fieldId, {
    valueRule: {
      kind: "by_match_status",
      when,
      value: rule.value,
      otherwise: rule.otherwise === undefined ? null : rule.otherwise,
    },
  });
}

export function normalizeSheetSession(
  raw: unknown,
  opts?: { skipSheets?: boolean },
): SheetSession {
  if (!raw || typeof raw !== "object") return emptySheetSession();
  const r = raw as Record<string, unknown>;
  const sourcesRaw = Array.isArray(r.sources) ? r.sources : [];
  const sources: SheetSource[] = [];
  for (const s of sourcesRaw) {
    if (!s || typeof s !== "object") continue;
    const o = s as Record<string, unknown>;
    const projectLayerId = String(o.projectLayerId || "");
    if (!projectLayerId) continue;
    const hueRaw = String(o.hue || "");
    const hue = SHEET_SOURCE_HUES.includes(hueRaw as SheetSourceHue)
      ? (hueRaw as SheetSourceHue)
      : undefined;
    sources.push({
      key: String(o.key || `S${sources.length + 1}`),
      projectLayerId,
      title: String(o.title || "Layer"),
      ...(hue ? { hue } : {}),
    });
  }

  let join: SheetJoin = { kind: "none" };
  const j = r.join;
  if (j && typeof j === "object") {
    const jo = j as Record<string, unknown>;
    if (jo.kind === "match_analysis") {
      join = {
        kind: "match_analysis",
        analysisResultsBlockId: String(jo.analysisResultsBlockId || ""),
        matchedLayerId: String(jo.matchedLayerId || ""),
        onlyALayerId: String(jo.onlyALayerId || ""),
        onlyBLayerId: String(jo.onlyBLayerId || ""),
        ...(String(jo.sourceALayerId || "").trim()
          ? { sourceALayerId: String(jo.sourceALayerId).trim() }
          : {}),
        ...(String(jo.sourceBLayerId || "").trim()
          ? { sourceBLayerId: String(jo.sourceBLayerId).trim() }
          : {}),
        geometrySourceKey: String(jo.geometrySourceKey || "A"),
      };
    } else if (jo.kind === "manual_key") {
      join = {
        kind: "manual_key",
        leftKey: String(jo.leftKey || ""),
        rightKey: String(jo.rightKey || ""),
        geometrySourceKey: String(jo.geometrySourceKey || "A"),
      };
    }
  }

  const fieldsRaw = Array.isArray(r.outputFields) ? r.outputFields : [];
  const outputFields: SheetOutputField[] = [];
  for (const f of fieldsRaw) {
    if (!f || typeof f !== "object") continue;
    const o = f as Record<string, unknown>;
    const name = String(o.name || "").trim();
    if (!name) continue;
    const type = (
      ["string", "number", "boolean", "enum", "geometry"] as const
    ).includes(o.type as SheetFieldType)
      ? (o.type as SheetFieldType)
      : "string";
    const geoRole = (["lat", "lon", "address", "geometry"] as const).includes(
      o.geoRole as SheetGeoRole,
    )
      ? (o.geoRole as SheetGeoRole)
      : undefined;
    const srcs = Array.isArray(o.sources) ? o.sources : [];
    const sourcesMapped: SheetOutputField["sources"] = [];
    for (const s of srcs) {
      if (!s || typeof s !== "object") continue;
      const so = s as Record<string, unknown>;
      const field = String(so.field || "");
      if (!field) continue;
      sourcesMapped.push({
        sourceKey: String(so.sourceKey || "A"),
        field,
      });
    }
    outputFields.push({
      id: String(o.id || nid("cf")),
      name,
      alias: String(o.alias || name),
      description:
        typeof o.description === "string" ? o.description : undefined,
      type,
      ...(geoRole ? { geoRole } : {}),
      sources: sourcesMapped,
      enumValues: Array.isArray(o.enumValues)
        ? o.enumValues.map((x) => String(x))
        : undefined,
      valueRule: normalizeSheetValueRule(o.valueRule),
    });
  }

  const manualValues =
    r.manualValues && typeof r.manualValues === "object"
      ? (r.manualValues as SheetSession["manualValues"])
      : {};

  const primaryFieldId =
    typeof r.primaryFieldId === "string" ? r.primaryFieldId : null;
  const geometryFieldId =
    typeof r.geometryFieldId === "string" ? r.geometryFieldId : null;
  const analysisResultsBlockId =
    typeof r.analysisResultsBlockId === "string" &&
    r.analysisResultsBlockId.trim()
      ? r.analysisResultsBlockId.trim()
      : join.kind === "match_analysis"
        ? join.analysisResultsBlockId || null
        : null;
  const matchSheetRole = normalizeSheetMatchSheetRole(r.matchRole);

  let session = emptySheetSession({
    title: sheetLiveTitle(String(r.title || SHEET_DEFAULT_TITLE)),
    sources,
    join,
    stage: r.stage === "values" ? "values" : "fields",
    outputFields,
    primaryFieldId:
      primaryFieldId && outputFields.some((f) => f.id === primaryFieldId)
        ? primaryFieldId
        : null,
    geometryFieldId:
      geometryFieldId && outputFields.some((f) => f.id === geometryFieldId)
        ? geometryFieldId
        : null,
    statusFieldId:
      r.statusFieldId === null
        ? null
        : typeof r.statusFieldId === "string" &&
            outputFields.some((f) => f.id === r.statusFieldId)
          ? r.statusFieldId
          : undefined,
    manualValues,
    aiSuggestions:
      r.aiSuggestions && typeof r.aiSuggestions === "object"
        ? (r.aiSuggestions as SheetSession["aiSuggestions"])
        : undefined,
    excludedRowIds: Array.isArray(r.excludedRowIds)
      ? [
          ...new Set(
            r.excludedRowIds.map((id) => String(id || "").trim()).filter(Boolean),
          ),
        ]
      : undefined,
    outputLayerId:
      typeof r.outputLayerId === "string" ? r.outputLayerId : null,
    outputLayerContentKey:
      typeof r.outputLayerContentKey === "string"
        ? r.outputLayerContentKey
        : null,
    outputLayerSaveCount:
      typeof r.outputLayerSaveCount === "number" &&
      Number.isFinite(r.outputLayerSaveCount) &&
      r.outputLayerSaveCount > 0
        ? Math.floor(r.outputLayerSaveCount)
        : 0,
    // Missing version → 1 so WorkspaceTab reseeds to the union schema.
    schemaSeedVersion:
      typeof r.schemaSeedVersion === "number" &&
      Number.isFinite(r.schemaSeedVersion)
        ? r.schemaSeedVersion
        : 1,
    schemaSeededSourceKeys: Array.isArray(r.schemaSeededSourceKeys)
      ? r.schemaSeededSourceKeys.map((k) => String(k)).filter(Boolean)
      : undefined,
    omittedSourceFields: Array.isArray(r.omittedSourceFields)
      ? [
          ...new Set(
            r.omittedSourceFields
              .map((k) => String(k || "").trim())
              .filter(Boolean),
          ),
        ]
      : undefined,
    findResults: normalizeSheetFindResults(r.findResults),
    findRunId: typeof r.findRunId === "string" && r.findRunId.trim()
      ? r.findRunId.trim()
      : null,
    findRunStatus: normalizeSheetFindRunStatus(r.findRunStatus),
    findIdentityFieldId:
      typeof r.findIdentityFieldId === "string" &&
      outputFields.some((f) => f.id === r.findIdentityFieldId)
        ? r.findIdentityFieldId
        : null,
    columnFillResults: normalizeSheetColumnFillResults(r.columnFillResults),
    columnFillSummary: normalizeSheetColumnFillSummary(r.columnFillSummary),
    analysisResultsBlockId,
    analysisTool:
      typeof r.analysisTool === "string" && r.analysisTool.trim()
        ? r.analysisTool.trim()
        : join.kind === "match_analysis"
          ? "match_within_distance"
          : undefined,
    schemaScope: r.schemaScope === "workbook" ? "workbook" : undefined,
    cellStyles: normalizeSheetCellStyles(r.cellStyles),
    fieldStyles: normalizeSheetFieldStyles(r.fieldStyles),
    lockAllColumns:
      typeof r.lockAllColumns === "boolean"
        ? r.lockAllColumns
        : Boolean(
            analysisResultsBlockId ||
              join.kind === "match_analysis" ||
              matchSheetRole,
          ),
    unlockedFieldIds: parseSheetIdList(r.unlockedFieldIds),
    lockedFieldIds: parseSheetIdList(r.lockedFieldIds),
    unlockedGeospatialFieldIds: parseSheetIdList(r.unlockedGeospatialFieldIds),
    workbookRowIds: Array.isArray(r.workbookRowIds)
      ? [
          ...new Set(
            r.workbookRowIds
              .map((id) => String(id || "").trim())
              .filter(Boolean),
          ),
        ]
      : undefined,
    rowOrigin: normalizeSheetRowOrigin(r.rowOrigin, outputFields),
    workbookGeometries: normalizeSheetWorkbookGeometries(
      r.workbookGeometries,
    ),
    sheetView:
      parseSheetViewRaw(r.sheetView) ?? parseSheetViewRaw(r.view),
    visualAssets: parseSheetVisualAssets(r.visualAssets),
  });
  if (!opts?.skipSheets && Array.isArray(r.sheets) && r.sheets.length) {
    const sheets: Sheet[] = [];
    const activeIdHint =
      typeof r.activeSheetId === "string" && r.activeSheetId.trim()
        ? r.activeSheetId.trim()
        : "";
    for (const item of r.sheets) {
      if (sheets.length >= SHEET_SHEET_CAP) break;
      const inner = normalizeSheetSession(item, { skipSheets: true });
      const o =
        item && typeof item === "object"
          ? (item as Record<string, unknown>)
          : {};
      const id = String(o.id || "").trim() || nid("sheet");
      const name =
        String(o.name || "").trim() || `Sheet${sheets.length + 1}`;
      const isActive = id === activeIdHint || (!activeIdHint && !sheets.length);
      const view =
        parseSheetViewRaw(o.view) ??
        inner.sheetView ??
        (isActive ? session.sheetView : undefined);
      sheets.push({
        ...sheetFromSessionRoot(
          {
            ...inner,
            cellStyles:
              inner.cellStyles || (isActive ? session.cellStyles : undefined),
            fieldStyles:
              inner.fieldStyles || (isActive ? session.fieldStyles : undefined),
          },
          id,
          name,
          normalizeSheetMatchSheetRole(o.matchRole),
        ),
        view,
      });
    }
    if (sheets.length) {
      session = normalizeSheetWorkbook({
        ...session,
        sheets,
        activeSheetId:
          typeof r.activeSheetId === "string" && r.activeSheetId.trim()
            ? r.activeSheetId.trim()
            : sheets[0]!.id,
      });
    }
  }
  return materializeSheetPolygonFillData(
    dedupeSheetCoordinateFields(
      opts?.skipSheets ? session : ensureSheetStatusField(session),
    ),
  );
}

const SHEET_GEOMETRY_TYPES = new Set([
  "Point",
  "MultiPoint",
  "LineString",
  "MultiLineString",
  "Polygon",
  "MultiPolygon",
  "GeometryCollection",
]);

function normalizeSheetWorkbookGeometries(
  raw: unknown,
): Record<string, Geometry> | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const out: Record<string, Geometry> = {};
  for (const [id, geom] of Object.entries(raw as Record<string, unknown>)) {
    const rowId = String(id || "").trim();
    if (!rowId || !geom || typeof geom !== "object") continue;
    const type = String((geom as { type?: unknown }).type || "");
    if (!SHEET_GEOMETRY_TYPES.has(type)) continue;
    out[rowId] = geom as Geometry;
  }
  return Object.keys(out).length ? out : undefined;
}

function normalizeSheetRowOrigin(
  raw: unknown,
  outputFields: SheetOutputField[],
): SheetRowOrigin | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const o = raw as Record<string, unknown>;
  if (o.kind === "blank") return { kind: "blank" };
  if (o.kind === "unique_values") {
    const layerId = String(o.layerId || "").trim();
    const field = String(o.field || "").trim().slice(0, 80);
    const outputFieldId = String(o.outputFieldId || "").trim();
    const mode = String(o.mode || "").trim() === "all" ? "all" : "unique";
    if (
      !layerId ||
      !field ||
      !outputFieldId ||
      !outputFields.some((f) => f.id === outputFieldId)
    ) {
      return undefined;
    }
    return {
      kind: "unique_values",
      layerId,
      field,
      outputFieldId,
      ...(mode === "all" ? { mode: "all" as const } : {}),
    };
  }
  return undefined;
}

/** True when this session was opened from a Match Analysis results card. */
export function isMatchLinkedSheet(
  session: SheetSession | null | undefined,
): boolean {
  return (
    !!session &&
    (session.join.kind === "match_analysis" ||
      Boolean(session.analysisResultsBlockId)) &&
    Boolean(
      session.analysisResultsBlockId ||
        (session.join.kind === "match_analysis" &&
          session.join.analysisResultsBlockId),
    )
  );
}

/**
 * True when the active sheet is still the Basic Analysis review grid
 * (Results / Matched / Just A / Just B). A copied, added, or renamed
 * working sheet is a custom dataset — not those original layers.
 */
export function sheetActiveSheetReviewsAnalysis(
  session: SheetSession | null | undefined,
): boolean {
  if (!isMatchLinkedSheet(session) || !session) return false;
  const id = String(session.activeSheetId || "").trim();
  const sheet =
    (session.sheets || []).find((s) => s.id === id) || session.sheets?.[0];
  if (!sheet) return false;
  const name = sheet.name.trim().toLowerCase();
  if (sheet.matchRole) {
    return name === SHEET_STATUS_LABEL[sheet.matchRole].toLowerCase();
  }
  return name === "results";
}

/** Match-linked Dataset AI identity: one session per analysis-results block. */
export function sheetMatchesAnalysisBlock(
  session: SheetSession | null | undefined,
  analysisResultsBlockId: string,
): boolean {
  if (!session || !analysisResultsBlockId) return false;
  if (session.analysisResultsBlockId === analysisResultsBlockId) return true;
  return (
    session.join.kind === "match_analysis" &&
    session.join.analysisResultsBlockId === analysisResultsBlockId
  );
}

function inspectSheetForLayer(
  name: string,
  layerId: string,
  layerTitle: string,
  matchRole?: SheetMatchSheetRole,
): Sheet {
  return {
    ...blankSheet(nid("sheet"), name),
    ...(matchRole ? { matchRole } : {}),
    lockAllColumns: true,
    sources: [
      {
        key: "A",
        projectLayerId: layerId,
        title: layerTitle,
      },
    ],
  };
}

/**
 * Seed an analysis-result workbook from a Basic Analysis tool layout.
 * Match Within Distance is four sheets (Results + Matched / Just A / Just B)
 * with one shared column union. Other tools register their own tabs.
 */
export function sheetSessionFromAnalysisResults(input: {
  tool?: string | null;
  analysisResultsBlockId: string;
  titleA: string;
  titleB: string;
  sourceALayerId?: string;
  sourceBLayerId?: string;
  matchedLayerId: string;
  onlyALayerId: string;
  onlyBLayerId: string;
}): SheetSession {
  const layout = analysisResultWorkbookLayout(input.tool);
  const aName = (input.titleA || "Layer A").trim() || "Layer A";
  const bName = (input.titleB || "Layer B").trim() || "Layer B";
  const aLayerId =
    String(input.sourceALayerId || "").trim() || input.onlyALayerId;
  const bLayerId =
    String(input.sourceBLayerId || "").trim() || input.onlyBLayerId;
  const join: SheetJoin = {
    kind: "match_analysis",
    analysisResultsBlockId: input.analysisResultsBlockId,
    matchedLayerId: input.matchedLayerId,
    onlyALayerId: input.onlyALayerId,
    onlyBLayerId: input.onlyBLayerId,
    ...(String(input.sourceALayerId || "").trim()
      ? { sourceALayerId: String(input.sourceALayerId).trim() }
      : {}),
    ...(String(input.sourceBLayerId || "").trim()
      ? { sourceBLayerId: String(input.sourceBLayerId).trim() }
      : {}),
    geometrySourceKey: "A",
  };
  const sources: SheetSource[] = [
    { key: "A", projectLayerId: aLayerId, title: aName },
    { key: "B", projectLayerId: bLayerId, title: bName },
  ];
  const sheets: Sheet[] = layout.sheets.map((spec) => {
    const id = nid("sheet");
    return {
      ...blankSheet(id, spec.name),
      ...(spec.matchRole ? { matchRole: spec.matchRole } : {}),
      sources,
      join,
      lockAllColumns: false,
    };
  });
  const first = sheets[0]!;
  return emptySheetSession({
    title: suggestSheetDatasetTitle([{ title: aName }, { title: bName }]),
    sources,
    join,
    analysisResultsBlockId: input.analysisResultsBlockId,
    analysisTool: layout.tool,
    schemaScope: layout.schemaScope,
    stage: "values",
    schemaSeedVersion: SHEET_UNION_SEED_VERSION,
    lockAllColumns: false,
    sheets,
    activeSheetId: first.id,
  });
}

/** @deprecated Use sheetSessionFromAnalysisResults({ tool: "match_within_distance" }) */
export function sheetSessionFromMatchAnalysis(input: {
  analysisResultsBlockId: string;
  titleA: string;
  titleB: string;
  sourceALayerId?: string;
  sourceBLayerId?: string;
  matchedLayerId: string;
  onlyALayerId: string;
  onlyBLayerId: string;
}): SheetSession {
  return sheetSessionFromAnalysisResults({
    tool: "match_within_distance",
    ...input,
  });
}

/** Inspect-bound spreadsheet from a catalog layer (Attribute Table entry). */
/** Hidden manual row that keeps a derived sheet's column list from being replaced. */
export const DERIVED_SHEET_LAYOUT_ROW = "\u0000derived-layout";

/** One column of the sheet a derive should copy, in left-to-right order. */
export type DerivedSheetColumn = {
  name: string;
  alias: string;
  /** Property key on the copied row. A formula result is stored under `name`. */
  property: string;
  decimals?: number;
  type?: SheetFieldType;
  geoRole?: SheetGeoRole;
  /** Set when this column is the row's polygon area, not a stored property. */
  areaUnit?: SheetAreaUnit;
};

/** The sheet's current columns, in the order the grid shows them. */
export function derivedSheetColumns(session: SheetSession): DerivedSheetColumn[] {
  const manuals = session.manualValues || {};
  return orderedSheetOutputFields(session).map((field) => {
    const style = session.fieldStyles?.[field.id];
    const decimals =
      typeof style?.decimals === "number" ? style.decimals : undefined;
    const alias = field.alias || field.name;
    if (field.valueRule?.kind === "polygon_area") {
      return {
        name: field.name,
        alias,
        property: field.name,
        decimals,
        type: field.type,
        geoRole: field.geoRole,
        areaUnit: sheetAreaUnitOf(field),
      };
    }
    let formula = false;
    for (const row of Object.values(manuals)) {
      const value = row?.[field.id];
      if (typeof value === "string" && value.trim().startsWith("=")) {
        formula = true;
        break;
      }
    }
    const property = formula
      ? field.name
      : field.sources.find((source) => source.field)?.field || field.name;
    return {
      name: field.name,
      alias,
      property,
      decimals,
      type: field.type,
      geoRole: field.geoRole,
    };
  });
}

/**
 * Open a derived sheet on the source sheet's columns, unlocked.
 * Formula columns read the values the copy wrote. Area columns stay area.
 * The layout row keeps a later attribute refresh from replacing that list.
 */
export function applyDerivedSheetLayout(
  session: SheetSession,
  columns: DerivedSheetColumn[],
): SheetSession {
  const cleaned = columns.filter((col) => col.name.trim());
  const sheetId = session.activeSheetId || session.sheets?.[0]?.id || "";
  if (!cleaned.length) {
    return setSheetViewLocked(session, sheetId, false);
  }
  const fields: SheetOutputField[] = cleaned.map((col) => {
    const id = nid("cf");
    if (col.areaUnit) {
      return {
        id,
        name: col.name,
        alias: col.alias || col.name,
        type: col.type || "number",
        geoRole: col.geoRole,
        sources: [],
        valueRule: {
          kind: "polygon_area" as const,
          unit: col.areaUnit,
        },
      };
    }
    return {
      id,
      name: col.name,
      alias: col.alias || col.name,
      type: col.type || "string",
      geoRole: col.geoRole,
      sources: [{ sourceKey: "A", field: col.property || col.name }],
      valueRule: { kind: "passthrough" as const },
    };
  });
  const fieldStyles: Record<string, SheetCellStyle> = {};
  cleaned.forEach((col, index) => {
    if (typeof col.decimals === "number") {
      fieldStyles[fields[index]!.id] = { decimals: col.decimals };
    }
  });
  const first = fields[0]!;
  const committed = commitSheetActiveSheet({
    ...session,
    outputFields: fields,
    fieldStyles: Object.keys(fieldStyles).length ? fieldStyles : undefined,
    schemaSeededSourceKeys: ["A"],
    schemaSeedVersion: SHEET_UNION_SEED_VERSION,
    manualValues: {
      [DERIVED_SHEET_LAYOUT_ROW]: { [first.id]: "" },
    },
    primaryFieldId: null,
    geometryFieldId: null,
  });
  return setSheetViewLocked(
    committed,
    committed.activeSheetId || committed.sheets?.[0]?.id || sheetId,
    false,
  );
}

export function sheetInspectSessionFromLayer(input: {
  layerId: string;
  title: string;
  /** Sheet tab name — defaults to the layer title (sheet ↔ layer lockstep). */
  sheetName?: string;
  /** Seed columns immediately so the grid does not wait on GeoJSON. */
  fields?: SheetSourceFieldMeta[];
}): SheetSession {
  const layerTitle = input.title || "Layer";
  const sheetName = uniqueSheetName(
    input.sheetName || layerTitle,
    [],
  );
  const session = emptySheetSession({
    title: sheetName || layerTitle || "Attribute Table",
    stage: "values",
    sources: [
      {
        key: "A",
        projectLayerId: input.layerId,
        title: layerTitle,
      },
    ],
    join: { kind: "none" },
    lockAllColumns: true,
    sheets: [
      {
        ...inspectSheetForLayer(sheetName, input.layerId, layerTitle),
        lockAllColumns: true,
      },
    ],
  });
  if (input.fields?.length) {
    const seeded = seedSheetOutputFields(session, "A", input.fields);
    return commitSheetActiveSheet({
      ...seeded,
      // Keep A unseeded so the attributes fetch can append missing columns.
      schemaSeededSourceKeys: [],
    });
  }
  return session;
}

/** True when this workbook is the Attribute Table sheet for `layerId`. */
export function sheetSessionIsLayerInspect(
  session: SheetSession | null | undefined,
  layerId: string,
): boolean {
  if (!session || !layerId) return false;
  if (session.analysisResultsBlockId) return false;
  if (session.join.kind !== "none") return false;
  if (!session.lockAllColumns) return false;
  return (
    session.sources.length === 1 &&
    session.sources[0]?.projectLayerId === layerId
  );
}

/** Legacy `stage: "fields"` sessions open on the grid; columns and rows stay. */
export function coerceSheetSessionToGrid(session: SheetSession): SheetSession {
  if (session.stage === "values") return session;
  return { ...session, stage: "values" };
}

export function setSheetPrimarySource(
  session: SheetSession,
  layer: { id: string; title: string },
): SheetSession {
  const prevSources = session.sources;
  const rest = session.sources.filter((s) => s.key !== "A");
  const nextSources: SheetSource[] = [
    { key: "A", projectLayerId: layer.id, title: layer.title },
    ...rest.map((s, i) => ({
      ...s,
      key: String.fromCharCode(66 + i), // B, C, …
    })),
  ];
  const join: SheetJoin =
    nextSources.length <= 1
      ? { kind: "none" }
      : session.join.kind === "none"
        ? {
            kind: "manual_key",
            leftKey: "",
            rightKey: "",
            geometrySourceKey: "A",
          }
        : session.join;
  return withSheetAutoTitle(
    { ...session, sources: nextSources, join },
    prevSources,
  );
}

export function addSheetSource(
  session: SheetSession,
  layer: { id: string; title: string },
): SheetSession {
  if (session.sources.some((s) => s.projectLayerId === layer.id)) {
    return session;
  }
  const prevSources = session.sources;
  const key = String.fromCharCode(65 + session.sources.length);
  const sources = [
    ...session.sources,
    { key, projectLayerId: layer.id, title: layer.title },
  ];
  let join = session.join;
  if (sources.length === 1) {
    join = { kind: "none" };
  } else if (join.kind === "none") {
    join = {
      kind: "manual_key",
      leftKey: "",
      rightKey: "",
      geometrySourceKey: "A",
    };
  }
  return withSheetAutoTitle({ ...session, sources, join }, prevSources);
}

export function removeSheetSource(
  session: SheetSession,
  key: string,
): SheetSession {
  const kept = session.sources.filter((s) => s.key !== key);
  const keyMap = new Map<string, string>();
  const sources = kept.map((s, i) => {
    const nextKey = String.fromCharCode(65 + i);
    keyMap.set(s.key, nextKey);
    return { ...s, key: nextKey };
  });
  const join: SheetJoin =
    sources.length <= 1
      ? { kind: "none" }
      : session.join.kind === "match_analysis"
        ? {
            ...session.join,
            geometrySourceKey:
              keyMap.get(session.join.geometrySourceKey) || "A",
          }
        : {
            kind: "manual_key",
            leftKey:
              session.join.kind === "manual_key" ? session.join.leftKey : "",
            rightKey:
              session.join.kind === "manual_key" ? session.join.rightKey : "",
            geometrySourceKey: "A",
          };
  const outputFields = session.outputFields
    .map((f) => ({
      ...f,
      sources: f.sources
        .filter((s) => keyMap.has(s.sourceKey))
        .map((s) => ({
          ...s,
          sourceKey: keyMap.get(s.sourceKey)!,
        })),
    }))
    .filter(
      (f) =>
        f.sources.length > 0 || sheetValueRuleFillsWithoutSources(f.valueRule),
    );
  const schemaSeededSourceKeys = (session.schemaSeededSourceKeys || [])
    .map((k) => keyMap.get(k))
    .filter((k): k is string => Boolean(k));
  return withSheetAutoTitle(
    {
      ...session,
      sources,
      join,
      outputFields,
      schemaSeededSourceKeys,
    },
    session.sources,
  );
}

export type SheetSourceFieldMeta = {
  name: string;
  alias?: string;
  description?: string;
  type?: SheetFieldType;
};

function uniqueOutputName(
  base: string,
  existing: SheetOutputField[],
  exceptId?: string,
): string {
  const taken = new Set(
    existing.filter((f) => f.id !== exceptId).map((f) => f.name),
  );
  if (!taken.has(base)) return base;
  let i = 2;
  while (taken.has(`${base}_${i}`)) i += 1;
  return `${base}_${i}`;
}

const LAT_FIELD_RE = /^(lat|latitude)$/i;
const LON_FIELD_RE = /^(lon|lng|long|longitude)$/i;

function outputLooksLikeLat(field: SheetOutputField): boolean {
  return LAT_FIELD_RE.test(field.name) || LAT_FIELD_RE.test(field.alias || "");
}

function outputLooksLikeLon(field: SheetOutputField): boolean {
  return LON_FIELD_RE.test(field.name) || LON_FIELD_RE.test(field.alias || "");
}

function sourceFieldCoordKind(name: string): "lat" | "lon" | null {
  if (LAT_FIELD_RE.test(name)) return "lat";
  if (LON_FIELD_RE.test(name)) return "lon";
  return null;
}

export function collapseSheetCoordinateSourceFields(
  fields: SheetSourceFieldMeta[],
): SheetSourceFieldMeta[] {
  let lat: SheetSourceFieldMeta | undefined;
  let lon: SheetSourceFieldMeta | undefined;
  const rest: SheetSourceFieldMeta[] = [];
  for (const f of fields) {
    const kind = sourceFieldCoordKind(f.name);
    if (kind === "lat") {
      if (!lat || /latitude/i.test(f.name)) lat = f;
      continue;
    }
    if (kind === "lon") {
      if (!lon || /longitude/i.test(f.name)) lon = f;
      continue;
    }
    rest.push(f);
  }
  return [...rest, ...(lat ? [lat] : []), ...(lon ? [lon] : [])];
}

function omittedSourceFieldSet(session: SheetSession): Set<string> {
  return new Set(
    (session.omittedSourceFields || []).map((k) => k.trim().toLowerCase()),
  );
}

function isOmittedSourceField(
  session: SheetSession,
  sourceKey: string,
  fieldName: string,
): boolean {
  const omitted = omittedSourceFieldSet(session);
  if (!omitted.size) return false;
  const name = fieldName.trim().toLowerCase();
  if (!name) return false;
  if (omitted.has(`${sourceKey.toLowerCase()}:${name}`)) return true;
  if (omitted.has(`*:${name}`)) return true;
  return false;
}

function filterFieldsForSeed(
  session: SheetSession,
  sourceKey: string,
  fields: SheetSourceFieldMeta[],
): SheetSourceFieldMeta[] {
  const collapsed = collapseSheetCoordinateSourceFields(fields);
  const hasLat = session.outputFields.some(outputLooksLikeLat);
  const hasLon = session.outputFields.some(outputLooksLikeLon);
  return collapsed.filter((f) => {
    if (isOmittedSourceField(session, sourceKey, f.name)) return false;
    const kind = sourceFieldCoordKind(f.name);
    if (kind === "lat" && hasLat) return false;
    if (kind === "lon" && hasLon) return false;
    return true;
  });
}

function preferCoordOutput(
  fields: SheetOutputField[],
  kind: "lat" | "lon",
): SheetOutputField | undefined {
  const hits = fields.filter((f) =>
    kind === "lat" ? outputLooksLikeLat(f) : outputLooksLikeLon(f),
  );
  if (!hits.length) return undefined;
  return (
    hits.find((f) =>
      kind === "lat"
        ? /^latitude$/i.test(f.name) || /^latitude$/i.test(f.alias || "")
        : /^longitude$/i.test(f.name) || /^longitude$/i.test(f.alias || ""),
    ) || hits[0]
  );
}

/** Keep one latitude and one longitude column; drop alias duplicates. */
export function dedupeSheetCoordinateFields(
  session: SheetSession,
): SheetSession {
  const keepLat = preferCoordOutput(session.outputFields, "lat");
  const keepLon = preferCoordOutput(session.outputFields, "lon");
  const drop = new Set<string>();
  for (const f of session.outputFields) {
    if (outputLooksLikeLat(f) && keepLat && f.id !== keepLat.id) drop.add(f.id);
    if (outputLooksLikeLon(f) && keepLon && f.id !== keepLon.id) drop.add(f.id);
  }
  if (!drop.size) return session;
  const omitted = [...(session.omittedSourceFields || [])];
  const extraLat: { sourceKey: string; field: string }[] = [];
  const extraLon: { sourceKey: string; field: string }[] = [];
  for (const f of session.outputFields) {
    if (!drop.has(f.id)) continue;
    const bag = outputLooksLikeLat(f) ? extraLat : extraLon;
    for (const s of f.sources) {
      if (s.sourceKey && s.field) {
        omitted.push(`${s.sourceKey}:${s.field}`);
        bag.push({ sourceKey: s.sourceKey, field: s.field });
      }
    }
    omitted.push(`*:${f.name}`);
  }
  const mergeSources = (
    field: SheetOutputField | undefined,
    extra: { sourceKey: string; field: string }[],
  ): SheetOutputField | undefined => {
    if (!field || !extra.length) return field;
    const seen = new Set(
      field.sources.map((s) => `${s.sourceKey}:${s.field}`),
    );
    const sources = [...field.sources];
    for (const s of extra) {
      const key = `${s.sourceKey}:${s.field}`;
      if (seen.has(key)) continue;
      seen.add(key);
      sources.push(s);
    }
    return { ...field, sources };
  };
  const mergedLat = mergeSources(keepLat, extraLat);
  const mergedLon = mergeSources(keepLon, extraLon);
  return {
    ...session,
    outputFields: session.outputFields
      .filter((f) => !drop.has(f.id))
      .map((f) => {
        if (mergedLat && f.id === mergedLat.id) return mergedLat;
        if (mergedLon && f.id === mergedLon.id) return mergedLon;
        return f;
      }),
    omittedSourceFields: [...new Set(omitted.filter(Boolean))],
  };
}

/** Seed 1:1 output fields from a source when the schema is still empty. */
export function seedSheetOutputFields(
  session: SheetSession,
  sourceKey: string,
  fields: SheetSourceFieldMeta[],
): SheetSession {
  if (session.outputFields.length > 0 || !fields.length) return session;
  const usable = filterFieldsForSeed(session, sourceKey, fields);
  if (!usable.length) return session;
  const outputFields: SheetOutputField[] = usable.map((f) => ({
    id: nid("cf"),
    name: f.name,
    alias: (f.alias || f.name).trim() || f.name,
    description: f.description,
    type: f.type || "string",
    sources: [{ sourceKey, field: f.name }],
    valueRule: { kind: "passthrough" },
  }));
  return ensureSheetCoordinateFieldsRight({ ...session, outputFields });
}

function uniqueOutputAlias(
  base: string,
  existing: SheetOutputField[],
  sourceKey: string,
): string {
  const taken = new Set(
    existing.map((f) => f.alias.trim().toLowerCase()).filter(Boolean),
  );
  const bare = base.trim() || "field";
  if (!taken.has(bare.toLowerCase())) return bare;
  const withKey = `${bare} (${sourceKey})`;
  if (!taken.has(withKey.toLowerCase())) return withKey;
  let i = 2;
  while (taken.has(`${withKey} ${i}`.toLowerCase())) i += 1;
  return `${withKey} ${i}`;
}

/**
 * Put passthrough columns in the attributes-response order.
 * Catalog aliases otherwise land first and the sheet looks like a different
 * dataset. Manual, fused, and extra columns stay to the right of that block.
 * Call this before the user has edited the sheet. After that, column order
 * is the user's.
 */
export function orderSheetPassthroughFields(
  session: SheetSession,
  sourceKey: string,
  fields: SheetSourceFieldMeta[],
): SheetSession {
  if (!fields.length || session.outputFields.length === 0) return session;
  const index = new Map(fields.map((field, i) => [field.name, i]));
  const lead: SheetOutputField[] = [];
  const rest: SheetOutputField[] = [];
  for (const field of session.outputFields) {
    const source = field.sources.find((item) => item.sourceKey === sourceKey);
    const passthrough =
      field.valueRule?.kind === "passthrough" &&
      field.sources.length === 1 &&
      source != null &&
      index.has(source.field);
    if (passthrough && source) lead.push(field);
    else rest.push(field);
  }
  if (!lead.length) return session;
  lead.sort(
    (a, b) =>
      (index.get(a.sources[0]?.field || "") ?? 0) -
      (index.get(b.sources[0]?.field || "") ?? 0),
  );
  const outputFields = [
    ...rest.filter((field) => {
      const kind = field.valueRule?.kind;
      return kind === "polygon_area" || kind === "geometry_length";
    }),
    ...lead,
    ...rest.filter((field) => {
      const kind = field.valueRule?.kind;
      return kind !== "polygon_area" && kind !== "geometry_length";
    }),
  ];
  if (outputFields.every((field, i) => field === session.outputFields[i])) {
    return session;
  }
  return ensureSheetCoordinateFieldsRight({ ...session, outputFields });
}

/** Area labels the sheet itself creates. A typed header is a user edit. */
function isGeneratedSheetAreaLabel(label: string): boolean {
  return /^square (footage|meters)(?: \((?:ft²|m²)\))?(?: \(\d+\))?$/i.test(
    label.trim(),
  );
}

/**
 * True once the user has changed this sheet's grid: a cell override, a
 * renamed header, or a column that is not a source passthrough or area.
 * Schema refresh must not reorder or replace the grid after that.
 */
export function sheetColumnsAreUserEdited(session: SheetSession): boolean {
  for (const cells of Object.values(session.manualValues || {})) {
    if (cells && Object.keys(cells).length) return true;
  }
  for (const field of session.outputFields) {
    if (field.id === session.statusFieldId) continue;
    const kind = field.valueRule?.kind || "passthrough";
    if (kind === "polygon_area") {
      if (!isGeneratedSheetAreaLabel(field.alias || field.name || "")) {
        return true;
      }
      continue;
    }
    if (kind !== "passthrough") return true;
    const sourceName = field.sources.find((source) => source.field)?.field;
    if (sourceName && field.name.trim() !== sourceName.trim()) return true;
  }
  return false;
}

/**
 * Keep the open sheet's column order, headers, and cell overrides.
 * A refresh may append a source column that is not on the sheet yet.
 * It does not reorder columns that are already there.
 */
export function preserveSheetUserEdits(
  latest: SheetSession,
  refreshed: SheetSession,
): SheetSession {
  const layoutFrozen = Object.prototype.hasOwnProperty.call(
    latest.manualValues || {},
    DERIVED_SHEET_LAYOUT_ROW,
  );
  const mapped = new Set<string>();
  for (const field of latest.outputFields) {
    for (const source of field.sources) {
      if (source.sourceKey && source.field) {
        mapped.add(`${source.sourceKey}:${source.field}`);
      }
    }
  }
  const extras = refreshed.outputFields.filter((field) => {
    if (latest.outputFields.some((item) => item.id === field.id)) return false;
    const keys = field.sources.filter(
      (source) => source.sourceKey && source.field,
    );
    if (!keys.length) return false;
    // A deleted column is omitted. Do not append it again under a new id,
    // including a blank Column N standing in for that source field.
    if (
      keys.every((source) =>
        isOmittedSourceField(latest, source.sourceKey, source.field),
      )
    ) {
      return false;
    }
    return keys.some(
      (source) => !mapped.has(`${source.sourceKey}:${source.field}`),
    );
  });
  const outputFields = !latest.outputFields.length
    ? refreshed.outputFields
    : layoutFrozen
      ? latest.outputFields
      : extras.length
        ? [...latest.outputFields, ...extras]
        : latest.outputFields;
  const schemaSeedVersion = Math.max(
    latest.schemaSeedVersion ?? 1,
    refreshed.schemaSeedVersion ?? 1,
  );
  const schemaSeededSourceKeys = refreshed.schemaSeededSourceKeys?.length
    ? refreshed.schemaSeededSourceKeys
    : latest.schemaSeededSourceKeys;
  const sameFields =
    outputFields.length === latest.outputFields.length &&
    outputFields.every((field, index) => field === latest.outputFields[index]);
  const sameVersion = schemaSeedVersion === (latest.schemaSeedVersion ?? 1);
  const sameSeed =
    (schemaSeededSourceKeys || []).join("\0") ===
    (latest.schemaSeededSourceKeys || []).join("\0");
  if (sameFields && sameVersion && sameSeed) return latest;
  return {
    ...latest,
    outputFields,
    manualValues: latest.manualValues,
    schemaSeedVersion,
    schemaSeededSourceKeys,
  };
}

/**
 * Append passthrough output columns for every source field not already mapped
 * from this sourceKey. Name collisions get unique names; alias gets `(B)` etc.
 */
export function appendSheetSourceFields(
  session: SheetSession,
  sourceKey: string,
  fields: SheetSourceFieldMeta[],
): SheetSession {
  const usable = filterFieldsForSeed(session, sourceKey, fields);
  if (!usable.length) return session;
  let next = session;
  for (const f of usable) {
    const already = next.outputFields.some((of) =>
      of.sources.some(
        (s) => s.sourceKey === sourceKey && s.field === f.name,
      ),
    );
    if (already) continue;
    const baseAlias = (f.alias || f.name).trim() || f.name;
    const alias = uniqueOutputAlias(baseAlias, next.outputFields, sourceKey);
    next = addSheetOutputField(next, {
      name: f.name,
      alias,
      description: f.description,
      type: f.type || "string",
      sourceKey,
      sourceField: f.name,
    });
  }
  return next;
}

/**
 * Every match-result row should show coordinates. If neither source brought
 * lat/lon columns, add a coalesced pair filled from Point geometry.
 */
function ensureMatchAnalysisLatLonFields(
  session: SheetSession,
): SheetSession {
  if (session.join.kind !== "match_analysis") return session;
  const hasLat = session.outputFields.some(outputLooksLikeLat);
  const hasLon = session.outputFields.some(outputLooksLikeLon);
  if (hasLat && hasLon) return session;
  const keys = session.sources.map((s) => s.key);
  const a = keys.includes("A") ? "A" : keys[0];
  const b = keys.includes("B") ? "B" : keys[1];
  const sourcesFor = (field: string) => {
    const src: { sourceKey: string; field: string }[] = [];
    if (a) src.push({ sourceKey: a, field });
    if (b && b !== a) src.push({ sourceKey: b, field });
    return src;
  };
  const extra: SheetOutputField[] = [];
  if (!hasLat) {
    extra.push({
      id: nid("cf"),
      name: "latitude",
      alias: "Latitude",
      type: "number",
      sources: sourcesFor("latitude"),
      valueRule: { kind: "passthrough" },
    });
  }
  if (!hasLon) {
    extra.push({
      id: nid("cf"),
      name: "longitude",
      alias: "Longitude",
      type: "number",
      sources: sourcesFor("longitude"),
      valueRule: { kind: "passthrough" },
    });
  }
  if (!extra.length) return session;
  return { ...session, outputFields: [...session.outputFields, ...extra] };
}

function sourceFieldAlreadyMapped(
  session: SheetSession,
  sourceKey: string,
  fieldName: string,
): boolean {
  return session.outputFields.some((of) =>
    of.sources.some(
      (s) => s.sourceKey === sourceKey && s.field === fieldName,
    ),
  );
}

function sourceHasUnmappedNonCoordFields(
  session: SheetSession,
  sourceKey: string,
  fields: SheetSourceFieldMeta[],
): boolean {
  return fields.some((f) => {
    if (!f?.name || sourceFieldCoordKind(f.name)) return false;
    if (isOmittedSourceField(session, sourceKey, f.name)) return false;
    return !sourceFieldAlreadyMapped(session, sourceKey, f.name);
  });
}

/**
 * Ensure New Dataset has a union of all source schemas (A then B…).
 * Does not merge same-named columns — each source field stays its own column.
 * An older schema version appends missing source columns. It does not clear
 * headers, manual cell values, or columns the user added.
 *
 * Each source is union-seeded once. A field that appears later is appended
 * unless the user omitted it, so a new column shows up on an open table.
 * Deleted columns stay deleted.
 */
export function ensureSheetOutputFieldsFromSources(
  session: SheetSession,
  fieldsBySource: Record<string, SheetSourceFieldMeta[]>,
): SheetSession {
  let next = session;
  let changed = false;
  const ver = next.schemaSeedVersion ?? 1;
  if (ver < SHEET_UNION_SEED_VERSION) {
    next = {
      ...next,
      schemaSeedVersion: SHEET_UNION_SEED_VERSION,
      schemaSeededSourceKeys: [],
    };
    changed = true;
  }

  // Legacy sessions with fields but no seeded-key list: treat current sources
  // as already seeded so user pruning is not undone on next load.
  // Match Open-in-Sheets can land with an empty grid after a failed attributes
  // fetch — allow one more union seed so A∪B columns (and lat/lon) appear.
  let seeded = Array.isArray(next.schemaSeededSourceKeys)
    ? [...next.schemaSeededSourceKeys]
    : next.outputFields.length > 0
      ? next.sources.map((s) => s.key)
      : [];
  if (
    next.join.kind === "match_analysis" &&
    next.outputFields.length === 0
  ) {
    seeded = [];
  }

  for (const src of next.sources) {
    const fields = fieldsBySource[src.key] || [];
    if (!fields.length) continue;
    const alreadySeeded = seeded.includes(src.key);
    // A column added after the first seed still belongs on the table.
    // Omitted names stay off, so a deleted column does not come back.
    const catchUp =
      alreadySeeded &&
      sourceHasUnmappedNonCoordFields(next, src.key, fields);
    if (alreadySeeded && !catchUp) continue;
    if (next.outputFields.length === 0) {
      next = seedSheetOutputFields(next, src.key, fields);
    } else {
      next = appendSheetSourceFields(next, src.key, fields);
    }
    if (!alreadySeeded) seeded = [...seeded, src.key];
    changed = true;
  }

  const prevSeeded = session.schemaSeededSourceKeys;
  const seededUnchanged =
    Array.isArray(prevSeeded) &&
    prevSeeded.length === seeded.length &&
    prevSeeded.every((k, i) => k === seeded[i]);
  const versionOk =
    (session.schemaSeedVersion ?? 1) >= SHEET_UNION_SEED_VERSION;

  if (!changed && seededUnchanged && versionOk) return session;

  next = {
    ...next,
    schemaSeededSourceKeys: seeded,
    schemaSeedVersion: SHEET_UNION_SEED_VERSION,
  };
  // A sheet that already has columns keeps that order. Parking coordinates
  // happens once, when the grid is first created.
  if (session.outputFields.length > 0) return next;
  return ensureSheetCoordinateFieldsRight(
    ensureMatchAnalysisLatLonFields(dedupeSheetCoordinateFields(next)),
  );
}

export function sheetMeasuresSquareFeet(session: SheetSession): boolean {
  return session.outputFields.some(
    (field) => field.valueRule?.kind === "polygon_area",
  );
}

/** Cache and attribute-fetch key for area, line length, and perimeter columns. */
export function sheetGeometryMeasureKey(session: SheetSession): string {
  const bits: string[] = [];
  for (const field of session.outputFields) {
    const rule = field.valueRule;
    if (rule?.kind === "polygon_area") {
      bits.push(`area:${rule.unit || "ft2"}`);
    } else if (rule?.kind === "geometry_length") {
      const edge = rule.edge === "perimeter" ? "perimeter" : "length";
      bits.push(`${edge}:${rule.unit || "ft"}`);
    }
  }
  return bits.join(",");
}

export type SheetAreaUnit = "ft2" | "acre" | "mi2" | "m2" | "ha" | "km2";

export function sheetAreaUnitOf(field: {
  valueRule?: { kind: string; unit?: string } | null;
}): SheetAreaUnit {
  const unit = field.valueRule?.kind === "polygon_area" ? field.valueRule.unit : undefined;
  if (
    unit === "acre" ||
    unit === "mi2" ||
    unit === "m2" ||
    unit === "ha" ||
    unit === "km2"
  ) {
    return unit;
  }
  return "ft2";
}

const AREA_LABEL: Record<SheetAreaUnit, string> = {
  ft2: "Square Feet",
  acre: "Acres",
  mi2: "Square Miles",
  m2: "Square Meters",
  ha: "Hectares",
  km2: "Square Kilometers",
};

const AREA_NAME_TAKEN: Record<SheetAreaUnit, string[]> = {
  ft2: [
    "square feet",
    "square footage (ft²)",
    "square footage",
    "square footage (ft2)",
    "square_footage",
  ],
  acre: ["acres", "acre"],
  mi2: ["square miles", "square miles (mi²)", "square_miles"],
  m2: [
    "square meters",
    "square meters (m²)",
    "square meters (m2)",
    "square_meters",
  ],
  ha: ["hectares", "hectare"],
  km2: ["square kilometers", "square kilometers (km²)", "square_kilometers"],
};

function sheetFieldLabelKey(value: string): string {
  return value.trim().toLowerCase();
}

/** Next visible name. (1) is the newer column when Square Footage is already on the sheet. */
function nextSheetAreaLabel(fields: SheetOutputField[], unit: SheetAreaUnit): string {
  const used = new Set(
    fields.flatMap((field) => [field.alias || "", field.name || ""].map(sheetFieldLabelKey)),
  );
  const base = AREA_LABEL[unit];
  const baseTaken = AREA_NAME_TAKEN[unit].some((key) => used.has(key));
  if (!baseTaken) return base;
  let index = 1;
  while (used.has(sheetFieldLabelKey(`${base} (${index})`))) index += 1;
  return `${base} (${index})`;
}

/** Area column at the front. Feet and meters are separate columns. */
export function addSheetPolygonAreaField(
  session: SheetSession,
  unit: SheetAreaUnit = "ft2",
): SheetSession {
  const computed = session.outputFields.find(
    (field) =>
      field.valueRule?.kind === "polygon_area" && sheetAreaUnitOf(field) === unit,
  );
  if (computed) {
    if (session.outputFields[0]?.id === computed.id) return session;
    return {
      ...session,
      outputFields: [
        computed,
        ...session.outputFields.filter((field) => field.id !== computed.id),
      ],
    };
  }
  const label = nextSheetAreaLabel(session.outputFields, unit);
  const field: SheetOutputField = {
    id: nid("cf"),
    name: uniqueOutputName(AREA_FIELD_NAME[unit], session.outputFields),
    alias: label,
    description: `Area of this polygon in ${AREA_LABEL[unit].toLowerCase()}, from the stored shape.`,
    type: "number",
    sources: [],
    valueRule: { kind: "polygon_area", unit },
  };
  return { ...session, outputFields: [field, ...session.outputFields] };
}

const AREA_FIELD_NAME: Record<SheetAreaUnit, string> = {
  ft2: "square_feet",
  acre: "acres",
  mi2: "square_miles",
  m2: "square_meters",
  ha: "hectares",
  km2: "square_kilometers",
};

export type SheetLengthUnit = "ft" | "mi" | "m" | "km";

const LENGTH_LABEL: Record<"length" | "perimeter", Record<SheetLengthUnit, string>> = {
  length: {
    ft: "Length (feet)",
    mi: "Length (miles)",
    m: "Length (meters)",
    km: "Length (kilometers)",
  },
  perimeter: {
    ft: "Perimeter (feet)",
    mi: "Perimeter (miles)",
    m: "Perimeter (meters)",
    km: "Perimeter (kilometers)",
  },
};

function sheetLengthUnitOf(unit: string | undefined): SheetLengthUnit {
  if (unit === "mi" || unit === "m" || unit === "km") return unit;
  return "ft";
}

/** Line length or polygon perimeter at the front. Each unit is its own column. */
export function addSheetGeometryLengthField(
  session: SheetSession,
  edge: "length" | "perimeter",
  unit: SheetLengthUnit = "ft",
): SheetSession {
  const computed = session.outputFields.find((field) => {
    const rule = field.valueRule;
    return (
      rule?.kind === "geometry_length" &&
      (rule.edge === "perimeter" ? "perimeter" : "length") === edge &&
      sheetLengthUnitOf(rule.unit) === unit
    );
  });
  if (computed) {
    if (session.outputFields[0]?.id === computed.id) return session;
    return {
      ...session,
      outputFields: [
        computed,
        ...session.outputFields.filter((field) => field.id !== computed.id),
      ],
    };
  }
  const label = LENGTH_LABEL[edge][unit];
  const field: SheetOutputField = {
    id: nid("cf"),
    name: uniqueOutputName(`${edge}_${unit}`, session.outputFields),
    alias: label,
    description: `${label} of this shape, from the stored geometry.`,
    type: "number",
    sources: [],
    valueRule: { kind: "geometry_length", unit, edge },
  };
  return { ...session, outputFields: [field, ...session.outputFields] };
}

/** A new stored column at A. A later run of the same measurement adds another column. */
export function addSheetStaticMeasureColumn(
  session: SheetSession,
  label: string,
  nameBase: string,
): { session: SheetSession; fieldId: string } {
  const used = new Set(
    session.outputFields.flatMap((field) =>
      [field.alias || "", field.name || ""].map(sheetFieldLabelKey),
    ),
  );
  let alias = label.trim() || "Measure";
  if (used.has(sheetFieldLabelKey(alias))) {
    let index = 1;
    while (used.has(sheetFieldLabelKey(`${alias} (${index})`))) index += 1;
    alias = `${label.trim()} (${index})`;
  }
  const field: SheetOutputField = {
    id: nid("cf"),
    name: uniqueOutputName(nameBase, session.outputFields),
    alias,
    description: `${alias}, stored from the shape when this column was added.`,
    type: "number",
    sources: [],
    valueRule: { kind: "manual" },
  };
  const unlocked =
    session.lockAllColumns
      ? {
          ...session,
          unlockedFieldIds: [
            ...new Set([...(session.unlockedFieldIds || []), field.id]),
          ],
        }
      : session;
  return {
    fieldId: field.id,
    session: commitSheetActiveSheet({
      ...unlocked,
      outputFields: [field, ...unlocked.outputFields],
    }),
  };
}

export function addSheetOutputField(
  session: SheetSession,
  partial?: Partial<SheetOutputField> & {
    sourceKey?: string;
    sourceField?: string;
  },
): SheetSession {
  const sourceKey = partial?.sourceKey || session.sources[0]?.key || "A";
  const sourceField = partial?.sourceField || "";
  const baseName = (partial?.name || sourceField || "field").trim() || "field";
  const name = uniqueOutputName(baseName, session.outputFields);
  const field: SheetOutputField = {
    id: nid("cf"),
    name,
    alias: (partial?.alias || name).trim() || name,
    description: partial?.description,
    type: partial?.type || "string",
    sources:
      partial?.sources && partial.sources.length
        ? partial.sources
        : sourceField
          ? [{ sourceKey, field: sourceField }]
          : [],
    enumValues: partial?.enumValues,
    valueRule: partial?.valueRule || { kind: "passthrough" },
  };
  return { ...session, outputFields: [...session.outputFields, field] };
}

export function updateSheetOutputField(
  session: SheetSession,
  fieldId: string,
  patch: Partial<
    Pick<
      SheetOutputField,
      | "name"
      | "alias"
      | "description"
      | "type"
      | "sources"
      | "enumValues"
      | "valueRule"
    >
  >,
): SheetSession {
  return {
    ...session,
    outputFields: session.outputFields.map((f) => {
      if (f.id !== fieldId) return f;
      const next = { ...f, ...patch };
      if (patch.name != null) {
        const cleaned = String(patch.name).trim() || f.name;
        next.name = uniqueOutputName(cleaned, session.outputFields, fieldId);
      }
      if (patch.alias != null) {
        // Keep spaces like a body cell (do not trim on each keystroke).
        next.alias = String(patch.alias);
      }
      if (patch.description != null) {
        next.description = String(patch.description);
      }
      return next;
    }),
  };
}

/**
 * Blank selected spreadsheet cells. Writes a `null` override so sourced /
 * uploaded values disappear (deleting the manual key would fall back to the
 * source). Header, pad, and user-locked columns are left alone.
 */
export function blankSheetCells(
  session: SheetSession,
  cells: Array<{ rowId: string; fieldId: string }>,
): { session: SheetSession; cleared: number; locked: number } {
  const nextManual: SheetSession["manualValues"] = {
    ...(session.manualValues || {}),
  };
  let nextSuggestions = session.aiSuggestions;
  let cleared = 0;
  let locked = 0;
  for (const { rowId, fieldId } of cells) {
    if (parseSheetPadRow(rowId) != null) continue;
    if (parseSheetPadCol(fieldId) != null) continue;
    if (isSheetTitleRow(rowId)) continue;
    const field = session.outputFields.find((f) => f.id === fieldId);
    if (!field) continue;
    if (sheetCellWriteLocked(session, fieldId)) {
      locked += 1;
      continue;
    }
    const prev = nextManual[rowId]?.[fieldId];
    const hadSug = nextSuggestions?.[rowId]?.[fieldId] !== undefined;
    if (prev === null && !hadSug) continue;
    nextManual[rowId] = { ...(nextManual[rowId] || {}), [fieldId]: null };
    if (hadSug) {
      if (nextSuggestions === session.aiSuggestions) {
        nextSuggestions = { ...session.aiSuggestions };
      }
      const sugRow = { ...(nextSuggestions?.[rowId] || {}) };
      delete sugRow[fieldId];
      const nextSug = { ...(nextSuggestions || {}) };
      if (Object.keys(sugRow).length) nextSug[rowId] = sugRow;
      else delete nextSug[rowId];
      nextSuggestions = Object.keys(nextSug).length ? nextSug : undefined;
    }
    cleared += 1;
  }
  if (!cleared) return { session, cleared, locked };
  return {
    session: {
      ...session,
      manualValues: nextManual,
      aiSuggestions: nextSuggestions,
    },
    cleared,
    locked,
  };
}

/**
 * A Research / Operations / area column is sheet data, not a dataset column.
 * Deleting it also drops a passthrough that only repeats that same label,
 * so the staged copy does not stay behind as Column N.
 */
function sheetDeleteAlsoRemoves(
  target: SheetOutputField,
  other: SheetOutputField,
): boolean {
  if (other.id === target.id) return false;
  const labels = new Set(
    [target.alias, target.name]
      .map((value) => String(value || "").trim().toLowerCase())
      .filter(Boolean),
  );
  if (target.valueRule?.kind === "polygon_area") {
    const unit = sheetAreaUnitOf(target);
    for (const key of AREA_NAME_TAKEN[unit]) labels.add(key);
    labels.add(sheetFieldLabelKey(AREA_LABEL[unit]));
  }
  const header = [other.alias, other.name]
    .map((value) => String(value || "").trim().toLowerCase())
    .filter(Boolean);
  if (header.some((key) => labels.has(key))) return true;
  const authored =
    target.sources.length === 0 || target.valueRule?.kind === "polygon_area";
  if (!authored) return false;
  return other.sources.some((source) =>
    labels.has(String(source.field || "").trim().toLowerCase()),
  );
}

export function removeSheetOutputField(
  session: SheetSession,
  fieldId: string,
): SheetSession {
  const field = session.outputFields.find((f) => f.id === fieldId);
  if (!field || sheetOutputFieldIsProtected(field, session)) {
    return session;
  }
  const drop = new Set<string>([field.id]);
  for (const other of session.outputFields) {
    if (sheetOutputFieldIsProtected(other, session)) continue;
    if (sheetDeleteAlsoRemoves(field, other)) drop.add(other.id);
  }
  const omitted = [...(session.omittedSourceFields || [])];
  for (const item of session.outputFields) {
    if (!drop.has(item.id)) continue;
    for (const s of item.sources) {
      if (s.sourceKey && s.field) omitted.push(`${s.sourceKey}:${s.field}`);
    }
    omitted.push(`*:${item.name}`);
    if (item.alias && item.alias !== item.name) {
      omitted.push(`*:${item.alias}`);
    }
  }

  const manualValues: SheetSession["manualValues"] = {};
  for (const [rowId, cells] of Object.entries(session.manualValues || {})) {
    const nextCells: Record<string, string | number | boolean | null> = {};
    for (const [fid, val] of Object.entries(cells)) {
      if (drop.has(fid)) continue;
      nextCells[fid] = val;
    }
    if (Object.keys(nextCells).length) manualValues[rowId] = nextCells;
  }

  let aiSuggestions = session.aiSuggestions;
  if (aiSuggestions) {
    const nextSug: NonNullable<SheetSession["aiSuggestions"]> = {};
    for (const [rowId, cells] of Object.entries(aiSuggestions)) {
      const nextCells: Record<string, string> = {};
      for (const [fid, val] of Object.entries(cells)) {
        if (drop.has(fid)) continue;
        nextCells[fid] = val;
      }
      if (Object.keys(nextCells).length) nextSug[rowId] = nextCells;
    }
    aiSuggestions = Object.keys(nextSug).length ? nextSug : undefined;
  }

  let findResults = session.findResults;
  if (findResults) {
    const nextFind: NonNullable<SheetSession["findResults"]> = {};
    for (const [rowId, cells] of Object.entries(findResults)) {
      const nextCells: Record<string, SheetFindCellResult> = {};
      for (const [fid, val] of Object.entries(cells)) {
        if (drop.has(fid)) continue;
        nextCells[fid] = val;
      }
      if (Object.keys(nextCells).length) nextFind[rowId] = nextCells;
    }
    findResults = Object.keys(nextFind).length ? nextFind : undefined;
  }

  let columnFillResults = session.columnFillResults;
  if (columnFillResults) {
    const nextFill: NonNullable<SheetSession["columnFillResults"]> = {};
    for (const [rowId, cells] of Object.entries(columnFillResults)) {
      const nextCells: Record<string, SheetColumnFillResult> = {};
      for (const [fid, val] of Object.entries(cells)) {
        if (drop.has(fid)) continue;
        nextCells[fid] = val;
      }
      if (Object.keys(nextCells).length) nextFill[rowId] = nextCells;
    }
    columnFillResults = Object.keys(nextFill).length ? nextFill : undefined;
  }

  let styled = session;
  for (const id of drop) {
    styled = { ...styled, ...dropSheetFieldFromStyles(styled, id) };
  }

  const clearRole = (id: string | null | undefined) =>
    id && drop.has(id) ? null : id;

  return {
    ...session,
    outputFields: session.outputFields.filter((f) => !drop.has(f.id)),
    omittedSourceFields: [...new Set(omitted.filter(Boolean))],
    statusFieldId: clearRole(session.statusFieldId),
    primaryFieldId: clearRole(session.primaryFieldId),
    geometryFieldId: clearRole(session.geometryFieldId),
    findIdentityFieldId: clearRole(session.findIdentityFieldId),
    manualValues,
    aiSuggestions,
    findResults,
    columnFillResults,
    cellStyles: styled.cellStyles,
    fieldStyles: styled.fieldStyles,
    sheetView: styled.sheetView,
  };
}

/** Pin field to top as the display/name column. */
export function setSheetPrimaryField(
  session: SheetSession,
  fieldId: string,
): SheetSession {
  const field = session.outputFields.find((f) => f.id === fieldId);
  if (!field) return session;
  const rest = session.outputFields.filter((f) => f.id !== fieldId);
  // Keep geometry at the end if set.
  const geomId = session.geometryFieldId;
  let middle = rest;
  let geom: SheetOutputField | undefined;
  if (geomId && geomId !== fieldId) {
    geom = rest.find((f) => f.id === geomId);
    middle = rest.filter((f) => f.id !== geomId);
  }
  const outputFields = [
    field,
    ...middle,
    ...(geom ? [geom] : []),
  ];
  return { ...session, primaryFieldId: fieldId, outputFields };
}

/** Pin field to bottom as geometry role; sync geometrySourceKey from mapping. */
export function setSheetGeometryField(
  session: SheetSession,
  fieldId: string,
): SheetSession {
  const field = session.outputFields.find((f) => f.id === fieldId);
  if (!field) return session;
  const sourceKey = field.sources[0]?.sourceKey || "A";
  const rest = session.outputFields.filter((f) => f.id !== fieldId);
  const primaryId = session.primaryFieldId;
  let primary: SheetOutputField | undefined;
  let middle = rest;
  if (primaryId && primaryId !== fieldId) {
    primary = rest.find((f) => f.id === primaryId);
    middle = rest.filter((f) => f.id !== primaryId);
  }
  const outputFields = [
    ...(primary ? [primary] : []),
    ...middle,
    field,
  ];
  let join = session.join;
  if (join.kind !== "none") {
    join = { ...join, geometrySourceKey: sourceKey };
  }
  return {
    ...session,
    geometryFieldId: fieldId,
    outputFields,
    join,
  };
}

/** True when this column was given the Geospatial role (not merely lat/lon by name). */
export function sheetFieldHasGeospatialRole(
  field: SheetOutputField,
  session: SheetSession,
): boolean {
  if (field.geoRole) return true;
  return field.type === "geometry" || session.geometryFieldId === field.id;
}

/** Assign location roles and park those columns on the far right. */
export function assignSheetGeoRoles(
  session: SheetSession,
  assignments: { fieldId: string; role: SheetGeoRole }[],
): SheetSession {
  const byId = new Map(
    assignments
      .filter((item) => item.fieldId && item.role)
      .map((item) => [item.fieldId, item.role] as const),
  );
  if (!byId.size) return session;
  let geometryFieldId = session.geometryFieldId;
  const outputFields = session.outputFields.map((field) => {
    const role = byId.get(field.id);
    if (!role) return field;
    if (role === "geometry") geometryFieldId = field.id;
    const type: SheetFieldType =
      role === "geometry"
        ? "geometry"
        : field.type === "geometry"
          ? "string"
          : field.type;
    return { ...field, geoRole: role, type };
  });
  return ensureSheetCoordinateFieldsRight({
    ...session,
    outputFields,
    geometryFieldId,
  });
}

/**
 * Mark columns as geospatial: type geometry, lock, grey fill, move to the far right.
 */
export function applySheetGeospatialFields(
  session: SheetSession,
  fieldIds: string[],
): SheetSession {
  const ids = [...new Set(fieldIds.map((id) => String(id || "").trim()).filter(Boolean))];
  if (!ids.length) return session;
  let next = session;
  for (const id of ids) {
    if (!next.outputFields.some((f) => f.id === id)) continue;
    next = updateSheetOutputField(next, id, { type: "geometry" });
    next = setSheetFieldUserLocked(next, id, true);
  }
  if (ids.length === 1) {
    return setSheetGeometryField(next, ids[0]!);
  }
  return ensureSheetCoordinateFieldsRight(next);
}

/** Undo Geospatial role: string type, unlock (name-detected lat/lon stay locked). */
export function clearSheetGeospatialFields(
  session: SheetSession,
  fieldIds: string[],
): SheetSession {
  const ids = [...new Set(fieldIds.map((id) => String(id || "").trim()).filter(Boolean))];
  if (!ids.length) return session;
  let next = session;
  for (const id of ids) {
    const field = next.outputFields.find((f) => f.id === id);
    if (!field) continue;
    if (field.type === "geometry" || field.geoRole) {
      next = {
        ...next,
        outputFields: next.outputFields.map((item) => {
          if (item.id !== id) return item;
          const type: SheetFieldType =
            item.type === "geometry" ? "string" : item.type;
          const { geoRole: _dropped, ...rest } = item;
          return { ...rest, type };
        }),
      };
    }
    if (next.geometryFieldId === id) {
      next = { ...next, geometryFieldId: null };
    }
    const stillCoord = sheetIsCoordinateSourceField({
      ...field,
      type: "string",
    });
    if (!stillCoord) {
      next = setSheetFieldUserLocked(next, id, false);
    }
  }
  return next;
}

export function moveSheetOutputField(
  session: SheetSession,
  fieldId: string,
  direction: "up" | "down",
): SheetSession {
  const idx = session.outputFields.findIndex((f) => f.id === fieldId);
  if (idx < 0) return session;
  const swap = direction === "up" ? idx - 1 : idx + 1;
  if (swap < 0 || swap >= session.outputFields.length) return session;
  const next = [...session.outputFields];
  const tmp = next[idx]!;
  next[idx] = next[swap]!;
  next[swap] = tmp;
  return { ...session, outputFields: next };
}

/**
 * Append a source field onto an existing output column, or create a new
 * output column when `targetFieldId` is null / "new".
 * Does not auto-enable coalesce — Merge Columns / fuse is explicit.
 */
export function mapSourceFieldToOutput(
  session: SheetSession,
  sourceKey: string,
  sourceField: string,
  targetFieldId: string | null,
  opts?: { alias?: string; type?: SheetFieldType },
): SheetSession {
  if (!sourceField) return session;
  if (!targetFieldId || targetFieldId === "new") {
    return addSheetOutputField(session, {
      name: sourceField,
      alias: opts?.alias || sourceField,
      type: opts?.type || "string",
      sourceKey,
      sourceField,
    });
  }
  const existing = session.outputFields.find((f) => f.id === targetFieldId);
  if (!existing) return session;
  if (
    existing.sources.some(
      (s) => s.sourceKey === sourceKey && s.field === sourceField,
    )
  ) {
    return session;
  }
  const sources = [
    ...existing.sources,
    { sourceKey, field: sourceField },
  ];
  return updateSheetOutputField(session, targetFieldId, {
    sources,
    // Keep existing rule (passthrough / coalesce / fuse); never force coalesce.
    valueRule: existing.valueRule || { kind: "passthrough" },
  });
}

/**
 * Match two source columns into one New Dataset field (coalesce), remove the
 * redundant single-source duplicate, and float the matched field near the top.
 */
export function matchSheetSourceFields(
  session: SheetSession,
  a: { sourceKey: string; field: string },
  b: { sourceKey: string; field: string },
): SheetSession {
  if (!a.field || !b.field) return session;
  if (a.sourceKey === b.sourceKey) return session;
  if (session.sources.length < 2) return session;

  const findMapped = (
    s: SheetSession,
    sourceKey: string,
    field: string,
  ): SheetOutputField | undefined =>
    s.outputFields.find((f) =>
      f.sources.some((x) => x.sourceKey === sourceKey && x.field === field),
    );

  let next = session;
  let target = findMapped(next, a.sourceKey, a.field);

  if (!target) {
    const bField = findMapped(next, b.sourceKey, b.field);
    if (bField) {
      next = mapSourceFieldToOutput(next, a.sourceKey, a.field, bField.id);
      target = next.outputFields.find((f) => f.id === bField.id);
    } else {
      next = mapSourceFieldToOutput(next, a.sourceKey, a.field, "new");
      const created = next.outputFields[next.outputFields.length - 1];
      if (!created) return session;
      next = mapSourceFieldToOutput(
        next,
        b.sourceKey,
        b.field,
        created.id,
      );
      target = next.outputFields.find((f) => f.id === created.id);
    }
  } else {
    next = mapSourceFieldToOutput(next, b.sourceKey, b.field, target.id);
    target = next.outputFields.find((f) => f.id === target!.id);
  }

  if (!target) return session;
  const targetId = target.id;

  // Ensure both sides are on the target (idempotent).
  next = mapSourceFieldToOutput(next, a.sourceKey, a.field, targetId);
  next = mapSourceFieldToOutput(next, b.sourceKey, b.field, targetId);
  next = updateSheetOutputField(next, targetId, {
    valueRule: { kind: "coalesce" },
  });

  for (const f of [...next.outputFields]) {
    if (f.id === targetId) continue;
    if (f.sources.length !== 1) continue;
    const s = f.sources[0]!;
    if (
      (s.sourceKey === a.sourceKey && s.field === a.field) ||
      (s.sourceKey === b.sourceKey && s.field === b.field)
    ) {
      next = removeSheetOutputField(next, f.id);
    }
  }

  const matched = next.outputFields.find((f) => f.id === targetId);
  if (!matched) return next;

  const primaryId = next.primaryFieldId;
  const geomId = next.geometryFieldId;
  const rest = next.outputFields.filter((f) => f.id !== targetId);
  const primary =
    primaryId && primaryId !== targetId
      ? rest.find((f) => f.id === primaryId)
      : undefined;
  const geom =
    geomId && geomId !== targetId && geomId !== primaryId
      ? rest.find((f) => f.id === geomId)
      : undefined;
  const middle = rest.filter(
    (f) => f.id !== primary?.id && f.id !== geom?.id,
  );
  const otherMatched = middle.filter(
    (f) => new Set(f.sources.map((s) => s.sourceKey)).size >= 2,
  );
  const unmatched = middle.filter(
    (f) => new Set(f.sources.map((s) => s.sourceKey)).size < 2,
  );

  const head =
    primaryId === targetId
      ? [matched]
      : primary
        ? [primary, matched]
        : [matched];

  return {
    ...next,
    outputFields: [
      ...head,
      ...otherMatched,
      ...unmatched,
      ...(geom ? [geom] : []),
    ],
  };
}

export function removeSourceFromOutputField(
  session: SheetSession,
  fieldId: string,
  sourceKey: string,
  sourceField: string,
): SheetSession {
  return {
    ...session,
    outputFields: session.outputFields
      .map((f) => {
        if (f.id !== fieldId) return f;
        const sources = f.sources.filter(
          (s) => !(s.sourceKey === sourceKey && s.field === sourceField),
        );
        const valueRule =
          sources.length <= 1 && f.valueRule?.kind === "coalesce"
            ? ({ kind: "passthrough" } as const)
            : f.valueRule;
        return { ...f, sources, valueRule };
      })
      .filter(
        (f) =>
          f.sources.length > 0 ||
          sheetValueRuleFillsWithoutSources(f.valueRule),
      ),
  };
}

export function setSheetOutputFieldFuse(
  session: SheetSession,
  fieldId: string,
  enabled: boolean,
): SheetSession {
  const f = session.outputFields.find((x) => x.id === fieldId);
  if (!f) return session;
  if (enabled) {
    if (f.sources.length < 2) return session;
    return updateSheetOutputField(session, fieldId, {
      valueRule: { kind: "ai_fuse_string" },
      type: "string",
    });
  }
  return updateSheetOutputField(session, fieldId, {
    valueRule: {
      kind: f.sources.length >= 2 ? "coalesce" : "passthrough",
    },
  });
}

export function setSheetNumberFormat(
  session: SheetSession,
  fieldId: string,
  decimals: number | null,
): SheetSession {
  const f = session.outputFields.find((x) => x.id === fieldId);
  if (!f) return session;
  if (decimals == null || Number.isNaN(decimals)) {
    return updateSheetOutputField(session, fieldId, {
      type: "number",
      valueRule: { kind: "passthrough" },
    });
  }
  const d = Math.max(0, Math.min(8, Math.floor(decimals)));
  return updateSheetOutputField(session, fieldId, {
    type: "number",
    valueRule: { kind: "number_format", decimals: d },
  });
}

/** Merge API suggestions into session.aiSuggestions for one field. */
export function mergeSheetSuggestions(
  session: SheetSession,
  fieldId: string,
  suggestions: { rowId: string; value: string }[],
): SheetSession {
  const aiSuggestions: NonNullable<SheetSession["aiSuggestions"]> = {
    ...(session.aiSuggestions || {}),
  };
  for (const s of suggestions) {
    if (!s.rowId) continue;
    const prev = { ...(aiSuggestions[s.rowId] || {}) };
    prev[fieldId] = s.value;
    aiSuggestions[s.rowId] = prev;
  }
  return { ...session, aiSuggestions };
}

/** Accept one suggestion into manualValues and clear it from aiSuggestions. */
export function acceptSheetSuggestion(
  session: SheetSession,
  rowId: string,
  fieldId: string,
): SheetSession {
  const suggested = session.aiSuggestions?.[rowId]?.[fieldId];
  if (suggested === undefined) return session;
  const manualValues = {
    ...session.manualValues,
    [rowId]: {
      ...(session.manualValues[rowId] || {}),
      [fieldId]: suggested,
    },
  };
  const aiSuggestions = { ...(session.aiSuggestions || {}) };
  const rowSug = { ...(aiSuggestions[rowId] || {}) };
  delete rowSug[fieldId];
  if (Object.keys(rowSug).length) aiSuggestions[rowId] = rowSug;
  else delete aiSuggestions[rowId];
  return { ...session, manualValues, aiSuggestions };
}

export function acceptAllSheetSuggestionsForField(
  session: SheetSession,
  fieldId: string,
): SheetSession {
  let next = session;
  const ai = session.aiSuggestions || {};
  for (const rowId of Object.keys(ai)) {
    if (ai[rowId]?.[fieldId] !== undefined) {
      next = acceptSheetSuggestion(next, rowId, fieldId);
    }
  }
  return next;
}

export function dismissSheetSuggestion(
  session: SheetSession,
  rowId: string,
  fieldId: string,
): SheetSession {
  const aiSuggestions = { ...(session.aiSuggestions || {}) };
  const rowSug = { ...(aiSuggestions[rowId] || {}) };
  if (rowSug[fieldId] === undefined) return session;
  delete rowSug[fieldId];
  if (Object.keys(rowSug).length) aiSuggestions[rowId] = rowSug;
  else delete aiSuggestions[rowId];
  return { ...session, aiSuggestions };
}

export function clearSheetSuggestionsForField(
  session: SheetSession,
  fieldId: string,
): SheetSession {
  const ai = session.aiSuggestions || {};
  const aiSuggestions: NonNullable<SheetSession["aiSuggestions"]> = {};
  for (const [rowId, fields] of Object.entries(ai)) {
    const next = { ...fields };
    delete next[fieldId];
    if (Object.keys(next).length) aiSuggestions[rowId] = next;
  }
  return { ...session, aiSuggestions };
}

/**
 * Stable fingerprint of layer-bound dataset content (not display title).
 * Used to disable Add Layer until the user changes data again.
 */
export function sheetLayerContentKey(session: SheetSession): string {
  const excluded = [...(session.excludedRowIds || [])].sort();
  const fields = session.outputFields.map((f) => ({
    id: f.id,
    name: f.name,
    type: f.type,
    geoRole: f.geoRole ?? null,
    sources: f.sources,
    valueRule: f.valueRule ?? null,
  }));
  return JSON.stringify({
    sources: session.sources.map((s) => `${s.key}:${s.projectLayerId}`),
    join: session.join,
    fields,
    primaryFieldId: session.primaryFieldId ?? null,
    geometryFieldId: session.geometryFieldId ?? null,
    manualValues: session.manualValues,
    aiSuggestions: session.aiSuggestions || {},
    excluded,
    workbookRowIds: session.workbookRowIds || [],
    workbookGeometries: session.workbookGeometries || {},
    rowOrigin: session.rowOrigin ?? null,
  });
}

/** Title for the next Add Layer — versions after the first save. */
export function sheetNextLayerTitle(session: SheetSession): string {
  const base = sheetDisplayTitle(session.title) || "Sheet";
  const nextCount = (session.outputLayerSaveCount || 0) + 1;
  if (nextCount <= 1) return base;
  return `${base} (${nextCount})`;
}

export type SheetValidation = {
  errors: string[];
  warnings: string[];
};

/** Schema / session checks (row geometry checked separately when rows are known). */
export function validateSheetSession(
  session: SheetSession,
  opts?: {
    rowCount?: number;
    geomCount?: number;
    pendingSuggestions?: number;
    /** False while preview rows are still loading. */
    geometryKnown?: boolean;
  },
): SheetValidation {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!session.sources.length && !session.outputFields.length) {
    // Blank tab is valid until the user adds columns.
  } else if (!session.outputFields.length) {
    // Sourced sheets seed columns from attributes / map GeoJSON after mount.
    // Do not flash this while the first page is loading.
    if (session.stage !== "values" && !session.lockAllColumns) {
      errors.push("Define at least one output field");
    }
  }

  const names = new Map<string, number>();
  for (const f of session.outputFields) {
    const key = f.name.trim().toLowerCase();
    names.set(key, (names.get(key) || 0) + 1);
    if (!f.name.trim()) {
      errors.push("An output field is missing a storage name");
    }
    if (
      session.sources.length > 0 &&
      !sheetValueRuleFillsWithoutSources(f.valueRule) &&
      (!f.sources || f.sources.length === 0)
    ) {
      warnings.push(`Field “${f.alias || f.name}” has no source mapping`);
    }
  }
  for (const [name, n] of names) {
    if (n > 1) errors.push(`Duplicate field name “${name}”`);
  }

  if (
    opts?.geometryKnown &&
    opts?.geomCount != null &&
    opts?.rowCount != null &&
    opts.rowCount > 0 &&
    opts.geomCount === 0 &&
    session.sources.length > 0
  ) {
    errors.push("No features have geometry — cannot save or export");
  }
  if (opts?.pendingSuggestions && opts.pendingSuggestions > 0) {
    warnings.push(
      `${opts.pendingSuggestions} AI suggestion${opts.pendingSuggestions === 1 ? "" : "s"} not accepted yet`,
    );
  }

  return { errors, warnings };
}

export function addSheetConstantField(
  session: SheetSession,
  input: {
    name: string;
    alias?: string;
    type?: SheetFieldType;
    value: string | number | boolean;
  },
): SheetSession {
  const base = (input.name || "flag").trim() || "flag";
  const name = uniqueOutputName(base, session.outputFields);
  const type: SheetFieldType =
    input.type ||
    (typeof input.value === "boolean"
      ? "boolean"
      : typeof input.value === "number"
        ? "number"
        : "string");
  const field: SheetOutputField = {
    id: nid("cf"),
    name,
    alias: (input.alias || name).trim() || name,
    type,
    sources: [],
    valueRule: { kind: "constant", value: input.value },
  };
  return { ...session, outputFields: [...session.outputFields, field] };
}

export function addSheetFindMetricField(
  session: SheetSession,
  input: {
    name: string;
    alias?: string;
    type?: SheetFieldType;
    question: string;
    unit?: string;
    identityFieldId?: string;
    missMode?: SheetFindMissMode;
    missLabel?: string;
    booleanFormat?: SheetFindBooleanFormat;
    sourceFieldId?: string;
  },
): SheetSession {
  const question = input.question.trim().slice(0, 280);
  if (!question) return session;
  const base = (input.alias || input.name || "metric").trim() || "metric";
  const name = uniqueOutputName(base, session.outputFields);
  const type: SheetFieldType =
    input.type === "number" || input.type === "boolean"
      ? input.type
      : "string";
  const unit = (input.unit || "").trim().slice(0, 40);
  const identityFieldId = (input.identityFieldId || "").trim();
  const sourceFieldId = (input.sourceFieldId || "").trim();
  const missMode: SheetFindMissMode | undefined =
    input.missMode === "empty" || input.missMode === "label"
      ? input.missMode
      : undefined;
  const missLabel = (input.missLabel || "").trim().slice(0, 80);
  const booleanFormat: SheetFindBooleanFormat | undefined =
    type === "boolean" &&
    (input.booleanFormat === "yes_no" || input.booleanFormat === "true_false")
      ? input.booleanFormat
      : undefined;
  const field: SheetOutputField = {
    id: nid("cf"),
    name,
    alias: (input.alias || name).trim() || name,
    type,
    sources: [],
    valueRule: {
      kind: "find_metric",
      question,
      ...(unit ? { unit } : {}),
      ...(identityFieldId ? { identityFieldId } : {}),
      ...(sourceFieldId ? { sourceFieldId } : {}),
      ...(missMode ? { missMode } : {}),
      ...(missMode === "label"
        ? { missLabel: missLabel || SHEET_FIND_DEFAULT_MISS_LABEL }
        : {}),
      ...(booleanFormat ? { booleanFormat } : {}),
    },
  };
  return { ...session, outputFields: [...session.outputFields, field] };
}

/** Answer + Source columns inserted immediately right of the lookup column. */
export function addSheetFindMetricPair(
  session: SheetSession,
  input: {
    identityFieldId: string;
    question: string;
    name?: string;
    type?: SheetFieldType;
    missMode?: SheetFindMissMode;
    missLabel?: string;
    booleanFormat?: SheetFindBooleanFormat;
  },
): SheetSession {
  const identity = session.outputFields.find(
    (f) => f.id === input.identityFieldId,
  );
  if (!identity) return session;
  const question = input.question.trim().slice(0, 280);
  if (!question) return session;
  const base =
    (input.name || question.replace(/[?]+$/g, "") || "Answer").trim().slice(0, 80) ||
    "Answer";
  let next = addSheetFindMetricField(session, {
    name: base,
    alias: base,
    type: input.type,
    question,
    identityFieldId: identity.id,
    missMode: input.missMode,
    missLabel: input.missLabel,
    booleanFormat: input.booleanFormat,
  });
  const answer = next.outputFields[next.outputFields.length - 1];
  if (!answer || answer.valueRule?.kind !== "find_metric") return session;
  next = addSheetOutputField(next, {
    name: `${answer.alias} source`,
    alias: `${answer.alias} source`,
    type: "string",
    valueRule: { kind: "find_metric_source", answerFieldId: answer.id },
  });
  const source = next.outputFields[next.outputFields.length - 1];
  if (!source) return next;
  next = updateSheetOutputField(next, answer.id, {
    valueRule: {
      ...answer.valueRule,
      sourceFieldId: source.id,
    },
  });
  const others = orderedSheetOutputFields(next).filter(
    (f) => f.id !== answer.id && f.id !== source.id,
  );
  const i = others.findIndex((f) => f.id === identity.id);
  const after = i >= 0 ? others[i + 1] : undefined;
  if (after) {
    next = reorderSheetOutputField(next, answer.id, after.id);
    next = reorderSheetOutputField(next, source.id, after.id);
  }
  return { ...next, findIdentityFieldId: identity.id };
}

export function addSheetSpatialWithinField(
  session: SheetSession,
  input: {
    name: string;
    alias?: string;
    polygonLayerId: string;
    nameField: string;
    catalogLayerId?: string;
    overlapMode?: SheetPolygonOverlapMode;
    missMode?: SheetPolygonMissMode;
  },
): SheetSession {
  const polygonLayerId = input.polygonLayerId.trim();
  const nameField = input.nameField.trim().slice(0, 80);
  const catalogLayerId = (input.catalogLayerId || "").trim().slice(0, 80);
  if (!polygonLayerId || !nameField) return session;
  const base = (input.alias || input.name || nameField).trim() || nameField;
  const name = uniqueOutputName(base, session.outputFields);
  const overlapMode = normalizeSheetPolygonOverlapMode(input.overlapMode);
  const missMode = normalizeSheetPolygonMissMode(input.missMode);
  const field: SheetOutputField = {
    id: nid("cf"),
    name,
    alias: (input.alias || name).trim() || name,
    type: "string",
    sources: [],
    valueRule: {
      kind: "spatial_within",
      polygonLayerId,
      nameField,
      ...(catalogLayerId ? { catalogLayerId } : {}),
      ...(overlapMode !== "join" ? { overlapMode } : {}),
      ...(missMode !== "label" ? { missMode } : {}),
    },
  };
  return { ...session, outputFields: [...session.outputFields, field] };
}

/** Change overlap/outside policy and drop fills that those rules would redo. */
export function setSheetSpatialWithinPolicy(
  session: SheetSession,
  fieldId: string,
  patch: {
    overlapMode?: SheetPolygonOverlapMode;
    missMode?: SheetPolygonMissMode;
  },
): SheetSession {
  const field = session.outputFields.find((f) => f.id === fieldId);
  const rule = field?.valueRule;
  if (!field || rule?.kind !== "spatial_within") return session;
  const overlapMode = normalizeSheetPolygonOverlapMode(
    patch.overlapMode ?? rule.overlapMode,
  );
  const missMode = normalizeSheetPolygonMissMode(
    patch.missMode ?? rule.missMode,
  );
  const prevOverlap = normalizeSheetPolygonOverlapMode(rule.overlapMode);
  const prevMiss = normalizeSheetPolygonMissMode(rule.missMode);
  if (overlapMode === prevOverlap && missMode === prevMiss) return session;
  const nextRule: NonNullable<SheetOutputField["valueRule"]> = {
    kind: "spatial_within",
    polygonLayerId: rule.polygonLayerId,
    nameField: rule.nameField,
    ...(rule.catalogLayerId ? { catalogLayerId: rule.catalogLayerId } : {}),
    ...(overlapMode !== "join" ? { overlapMode } : {}),
    ...(missMode !== "label" ? { missMode } : {}),
  };
  const next = updateSheetOutputField(session, fieldId, { valueRule: nextRule });
  const resetOverlap = overlapMode !== prevOverlap;
  const resetMiss = missMode !== prevMiss;
  const fillByRow = { ...(next.columnFillResults || {}) };
  const manualValues = { ...next.manualValues };
  let changed = false;
  for (const [rowId, cells] of Object.entries(fillByRow)) {
    const result = cells?.[fieldId];
    if (!result) continue;
    const n = result.overlapN ?? 0;
    const wipeOverlap = resetOverlap && (result.status === "overlap" || n > 1);
    const wipeMiss =
      resetMiss &&
      n === 0 &&
      (result.status === "empty" ||
        String(result.value || "") === SHEET_POLYGON_OUTSIDE_LABEL ||
        String(result.value || "") === "Outside");
    if (!wipeOverlap && !wipeMiss) continue;
    changed = true;
    const nextCells = { ...cells };
    delete nextCells[fieldId];
    if (Object.keys(nextCells).length) fillByRow[rowId] = nextCells;
    else delete fillByRow[rowId];
    const rowManual = { ...(manualValues[rowId] || {}) };
    if (fieldId in rowManual) {
      delete rowManual[fieldId];
      if (Object.keys(rowManual).length) manualValues[rowId] = rowManual;
      else delete manualValues[rowId];
    }
  }
  if (!changed) {
    return {
      ...next,
      columnFillResults: Object.keys(fillByRow).length
        ? fillByRow
        : undefined,
      manualValues,
    };
  }
  return {
    ...next,
    columnFillResults: Object.keys(fillByRow).length ? fillByRow : undefined,
    manualValues,
  };
}

export function addSheetLookupField(
  session: SheetSession,
  input: {
    name: string;
    alias?: string;
    lookupLayerId: string;
    lookupKeyField: string;
    lookupValueField: string;
    rowKeyFieldId: string;
    type?: SheetFieldType;
    sourceTitle?: string;
    sourceUrl?: string;
  },
): SheetSession {
  const lookupLayerId = input.lookupLayerId.trim();
  const lookupKeyField = input.lookupKeyField.trim().slice(0, 80);
  const lookupValueField = input.lookupValueField.trim().slice(0, 80);
  const rowKeyFieldId = input.rowKeyFieldId.trim();
  if (
    !lookupLayerId ||
    !lookupKeyField ||
    !lookupValueField ||
    !rowKeyFieldId
  ) {
    return session;
  }
  const base =
    (input.alias || input.name || lookupValueField).trim() || lookupValueField;
  const name = uniqueOutputName(base, session.outputFields);
  const type: SheetFieldType =
    input.type === "number" || input.type === "boolean"
      ? input.type
      : "string";
  const sourceTitle = (input.sourceTitle || "").trim().slice(0, 200);
  const sourceUrl = (input.sourceUrl || "").trim().slice(0, 500);
  const field: SheetOutputField = {
    id: nid("cf"),
    name,
    alias: (input.alias || name).trim() || name,
    type,
    sources: [],
    valueRule: {
      kind: "lookup",
      lookupLayerId,
      lookupKeyField,
      lookupValueField,
      rowKeyFieldId,
      ...(sourceTitle ? { sourceTitle } : {}),
      ...(sourceUrl ? { sourceUrl } : {}),
    },
  };
  return { ...session, outputFields: [...session.outputFields, field] };
}

export function addCrossSheetLookupField(
  session: SheetSession,
  input: {
    name: string;
    alias?: string;
    sheetId: string;
    keyFieldId: string;
    valueFieldId: string;
    rowKeyFieldId: string;
    type?: SheetFieldType;
    aggregate?: SheetLookupAggregate;
    insertAfterFieldId?: string | null;
  },
): SheetSession {
  const sheetId = input.sheetId.trim();
  const keyFieldId = input.keyFieldId.trim();
  const valueFieldId = input.valueFieldId.trim();
  const rowKeyFieldId = input.rowKeyFieldId.trim();
  if (!sheetId || !keyFieldId || !valueFieldId || !rowKeyFieldId) {
    return session;
  }
  const other = sheetSessionForSheet(session, sheetId);
  const valueField = other?.outputFields.find((f) => f.id === valueFieldId);
  const base =
    (
      input.alias ||
      input.name ||
      valueField?.alias ||
      valueField?.name ||
      "Lookup"
    ).trim() || "Lookup";
  const name = uniqueOutputName(base, session.outputFields);
  const type: SheetFieldType =
    input.type === "number" ||
    input.aggregate === "average" ||
    valueField?.type === "number"
      ? "number"
      : input.type === "boolean"
        ? "boolean"
        : "string";
  const aggregate: SheetLookupAggregate =
    input.aggregate === "average" || input.aggregate === "join"
      ? input.aggregate
      : "first";
  const field: SheetOutputField = {
    id: nid("cf"),
    name,
    alias: (input.alias || name).trim() || name,
    type,
    sources: [],
    valueRule: {
      kind: "sheet_lookup",
      sheetId,
      keyFieldId,
      valueFieldId,
      rowKeyFieldId,
      ...(aggregate !== "first" ? { aggregate } : {}),
    },
  };
  let next: SheetSession = {
    ...session,
    outputFields: [...session.outputFields, field],
  };
  const afterId = input.insertAfterFieldId?.trim();
  if (afterId) {
    const beforeId = nextMovableFieldId(next, afterId, field.id);
    next = placeCreatedColumnBefore(next, field.id, beforeId);
  }
  return next;
}

/** Insert one `sheet_lookup` column per Bring-over field, after `insertAfterFieldId`. */
export function addSheetCrossReferenceFields(
  session: SheetSession,
  input: {
    sheetId: string;
    keyFieldId: string;
    valueFieldIds: string[];
    rowKeyFieldId: string;
    insertAfterFieldId?: string | null;
    aggregate?: SheetLookupAggregate;
  },
): { session: SheetSession; fieldIds: string[] } {
  const valueFieldIds = [
    ...new Set(input.valueFieldIds.map((id) => id.trim()).filter(Boolean)),
  ];
  if (!valueFieldIds.length) return { session, fieldIds: [] };
  let next = session;
  const fieldIds: string[] = [];
  let after = input.insertAfterFieldId?.trim() || null;
  for (const valueFieldId of valueFieldIds) {
    const existing = next.outputFields.find((f) => {
      const rule = f.valueRule;
      return (
        rule?.kind === "sheet_lookup" &&
        rule.sheetId === input.sheetId &&
        rule.keyFieldId === input.keyFieldId &&
        rule.valueFieldId === valueFieldId &&
        rule.rowKeyFieldId === input.rowKeyFieldId
      );
    });
    if (existing && existing.valueRule?.kind === "sheet_lookup") {
      const aggregate = input.aggregate || "first";
      next = updateSheetOutputField(next, existing.id, {
        valueRule: {
          kind: "sheet_lookup",
          sheetId: existing.valueRule.sheetId,
          keyFieldId: existing.valueRule.keyFieldId,
          valueFieldId: existing.valueRule.valueFieldId,
          rowKeyFieldId: existing.valueRule.rowKeyFieldId,
          ...(aggregate !== "first" ? { aggregate } : {}),
        },
      });
      fieldIds.push(existing.id);
      after = existing.id;
      continue;
    }
    const before = next;
    next = addCrossSheetLookupField(next, {
      name: "",
      sheetId: input.sheetId,
      keyFieldId: input.keyFieldId,
      valueFieldId,
      rowKeyFieldId: input.rowKeyFieldId,
      aggregate: input.aggregate,
      insertAfterFieldId: after,
    });
    const created = lastAddedSheetFieldId(before, next);
    if (!created) continue;
    fieldIds.push(created);
    after = created;
  }
  return { session: next, fieldIds };
}

/** Property keys the lookup API accepts (`A-Za-z0-9_ ./-`). */
export function sanitizeSheetLookupFieldName(
  raw: string,
  used?: Set<string>,
): string {
  let base = String(raw || "")
    .trim()
    .replace(/[^A-Za-z0-9_ ./-]+/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  if (!base) base = "field";
  if (!used) return base;
  let name = base;
  let n = 2;
  while (used.has(name)) {
    const suffix = `_${n}`;
    name = `${base.slice(0, Math.max(1, 80 - suffix.length))}${suffix}`;
    n += 1;
  }
  used.add(name);
  return name;
}

/**
 * Guess match-key vs value columns on an uploaded rate/name table
 * (e.g. EIA 861 utility name + industrial ¢/kWh).
 */
export function guessSheetLookupColumns(columns: string[]): {
  key: string;
  value: string;
} {
  const cols = columns.map((c) => String(c || "").trim()).filter(Boolean);
  if (!cols.length) return { key: "", value: "" };
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
  const keyHints = [
    "utilityname",
    "utility",
    "entityname",
    "entity",
    "respondent",
    "utilname",
    "operator",
    "name",
  ];
  const valueHints = [
    "industrial",
    "industr",
    "centsperkwh",
    "cpkwh",
    "kwh",
    "avgprice",
    "retailrate",
    "rate",
    "price",
    "cents",
  ];
  let key = "";
  for (const hint of keyHints) {
    const hit = cols.find((c) => norm(c).includes(hint));
    if (hit) {
      key = hit;
      break;
    }
  }
  if (!key) key = cols[0]!;
  let value = "";
  for (const hint of valueHints) {
    const hit = cols.find((c) => c !== key && norm(c).includes(hint));
    if (hit) {
      value = hit;
      break;
    }
  }
  if (!value) value = cols.find((c) => c !== key) || cols[0]!;
  return { key, value };
}

export function addSheetWorkbookRows(
  session: SheetSession,
  count: number,
): SheetSession {
  if (session.sources.length || count < 1) return session;
  const ids = Array.from({ length: count }, () => nid("wb"));
  return {
    ...session,
    workbookRowIds: [...(session.workbookRowIds || []), ...ids],
    rowOrigin: session.rowOrigin || { kind: "blank" },
  };
}

export function addSheetWorkbookRow(session: SheetSession): SheetSession {
  return addSheetWorkbookRows(session, 1);
}

/**
 * Replace a source-less blank sheet with columns + rows from an uploaded table.
 * Used by ribbon Upload (CSV / Excel). Does not add a map source.
 */
export function seedSheetSessionFromTable(
  session: SheetSession,
  input: {
    filename?: string;
    columns: string[];
    rows: Record<string, string>[];
  },
): SheetSession {
  if (session.sources.length) return session;
  const used = new Set<string>();
  const columns = (input.columns || [])
    .map((c) => sanitizeSheetLookupFieldName(String(c || ""), used))
    .filter(Boolean);
  if (!columns.length) return session;
  const outputFields: SheetOutputField[] = columns.map((name) => ({
    id: nid("cf"),
    name,
    alias: name,
    type: "string",
    sources: [],
    valueRule: { kind: "manual" },
  }));
  const rows = (input.rows || []).slice(0, SHEET_TABLE_UPLOAD_ROW_CAP);
  const workbookRowIds = rows.map(() => nid("wb"));
  const manualValues: SheetSession["manualValues"] = {};
  rows.forEach((row, i) => {
    const id = workbookRowIds[i]!;
    const cells: Record<string, string | number | boolean | null> = {};
    columns.forEach((name, ci) => {
      const orig = input.columns[ci] || name;
      const raw = String(row[name] ?? row[orig] ?? "").trim();
      if (raw !== "") cells[outputFields[ci]!.id] = raw;
    });
    if (Object.keys(cells).length) manualValues[id] = cells;
  });
  const fromFile = String(input.filename || "")
    .replace(/\.(csv|tsv|xlsx|xls|xlsm|xlsb)$/i, "")
    .trim();
  const title =
    isSheetPlaceholderTitle(session.title) && fromFile
      ? fromFile.slice(0, SHEET_AUTO_TITLE_MAX)
      : session.title;
  return {
    ...session,
    title,
    outputFields,
    workbookRowIds,
    manualValues,
    rowOrigin: { kind: "blank" },
    primaryFieldId: outputFields[0]?.id ?? session.primaryFieldId,
    excludedRowIds: undefined,
    lockAllColumns: false,
  };
}

/** Clear inherited match sources so Upload can seed a new sheet. */
function forceSheetBlankRoot(session: SheetSession): SheetSession {
  return {
    ...session,
    sources: [],
    join: { kind: "none" },
    outputFields: [],
    manualValues: {},
    workbookRowIds: undefined,
    workbookGeometries: undefined,
    primaryFieldId: null,
    geometryFieldId: null,
    omittedSourceFields: undefined,
    schemaSeededSourceKeys: [],
    lockAllColumns: false,
    rowOrigin: { kind: "blank" },
  };
}

/**
 * Upload CSV/Excel: fill the active sheet when it is blank, otherwise open a
 * new independent sheet named after the file.
 */
export function seedSheetUpload(
  session: SheetSession,
  input: {
    filename?: string;
    columns: string[];
    rows: Record<string, string>[];
  },
): { session: SheetSession; openedNew: boolean } | null {
  const s = commitSheetActiveSheet(normalizeSheetWorkbook(session));
  let next = s;
  let openedNew = false;
  if (!sheetActiveSheetIsBlank(s)) {
    if ((s.sheets?.length || 1) >= SHEET_SHEET_CAP) return null;
    const sheet = blankSheet(
      nid("sheet"),
      nextSheetTabName(s.sheets || []),
    );
    next = flattenSheet(
      { ...s, sheets: [...(s.sheets || []), sheet], activeSheetId: sheet.id },
      sheet,
    );
    next = forceSheetBlankRoot(next);
    openedNew = true;
  }
  next = seedSheetSessionFromTable(next, input);
  if (!next.outputFields.length) return null;
  next = commitSheetActiveSheet(next);
  const fromFile = String(input.filename || "")
    .replace(/\.(csv|tsv|xlsx|xls|xlsm|xlsb)$/i, "")
    .trim();
  if (openedNew && fromFile && next.activeSheetId) {
    next = renameSheet(next, next.activeSheetId, fromFile);
    next = commitSheetActiveSheet(next);
  }
  return { session: next, openedNew };
}

/** Wipe the active sheet to a blank grid (used when deleting the last sheet). */
export function resetSheetActiveSheet(session: SheetSession): SheetSession {
  const s = commitSheetActiveSheet(normalizeSheetWorkbook(session));
  const sheets = s.sheets || [];
  const i = sheets.findIndex((sh) => sh.id === s.activeSheetId);
  const cur =
    i >= 0
      ? sheets[i]!
      : { id: s.activeSheetId || "sheet-1", name: "Sheet_1" };
  const blank = blankSheet(cur.id, cur.name);
  const nextSheets = i >= 0 ? [...sheets] : [blank];
  if (i >= 0) nextSheets[i] = blank;
  return flattenSheet(
    forceSheetBlankRoot({
      ...s,
      sheets: nextSheets,
      activeSheetId: blank.id,
    }),
    blank,
  );
}

/** Unused sheet columns to the right of real fields. */
export const SHEET_PAD_COL_PREFIX = "__padcol:";
/** Unused sheet rows below real data (workbook tabs only). */
export const SHEET_PAD_ROW_PREFIX = "__padrow:";

export function sheetPadColId(index: number): string {
  return `${SHEET_PAD_COL_PREFIX}${index}`;
}

export function sheetPadRowId(index: number): string {
  return `${SHEET_PAD_ROW_PREFIX}${index}`;
}

export function parseSheetPadCol(id: string): number | null {
  if (!id.startsWith(SHEET_PAD_COL_PREFIX)) return null;
  const n = Number(id.slice(SHEET_PAD_COL_PREFIX.length));
  return Number.isInteger(n) && n >= 0 ? n : null;
}

export function parseSheetPadRow(id: string): number | null {
  if (!id.startsWith(SHEET_PAD_ROW_PREFIX)) return null;
  const n = Number(id.slice(SHEET_PAD_ROW_PREFIX.length));
  return Number.isInteger(n) && n >= 0 ? n : null;
}

/** Next `Column N` label. Those names stay off the Header row until renamed. */
function nextBlankColumnLabel(existing: SheetOutputField[]): string {
  const taken = new Set(
    existing.map((f) => String(f.alias || f.name || "").trim().toLowerCase()),
  );
  let n = 1;
  while (taken.has(`column ${n}`)) n += 1;
  return `Column ${n}`;
}

/** Append empty custom columns (same as + Column → Empty Column). */
export function addSheetEmptyColumns(
  session: SheetSession,
  count: number,
): SheetSession {
  if (count < 1) return session;
  let next = session;
  for (let i = 0; i < count; i += 1) {
    const label = nextBlankColumnLabel(next.outputFields);
    next = addSheetOutputField(next, {
      name: label,
      alias: label,
      type: "string",
      sources: [],
      valueRule: { kind: "manual" },
    });
  }
  return next;
}

/**
 * Turn a pad-column / pad-row coordinate into one real field and/or one
 * workbook row. Used only after the user commits a non-empty cell value.
 */
export function ensureSheetCell(
  session: SheetSession,
  cell: { rowId: string; fieldId: string },
): { session: SheetSession; rowId: string; fieldId: string } {
  let next = session;
  let { rowId, fieldId } = cell;
  const padCol = parseSheetPadCol(fieldId);
  if (padCol != null) {
    const before = next.outputFields.length;
    next = addSheetEmptyColumns(next, 1);
    fieldId = next.outputFields[before]?.id || fieldId;
  }
  const padRow = parseSheetPadRow(rowId);
  if (padRow != null && !next.sources.length) {
    const before = (next.workbookRowIds || []).length;
    next = addSheetWorkbookRows(next, 1);
    rowId = (next.workbookRowIds || [])[before] || rowId;
  }
  return { session: next, rowId, fieldId };
}

export type SheetCopiedColumn = {
  name: string;
  alias: string;
  type: SheetFieldType;
  values: Array<string | number | boolean | null>;
};

export type SheetColumnClipboard = {
  columns: SheetCopiedColumn[];
};

let sheetColumnClipboard: SheetColumnClipboard | null = null;
let sheetColumnClipboardTsv = "";

export function setSheetColumnClipboard(
  clip: SheetColumnClipboard | null,
): string {
  sheetColumnClipboard = clip;
  sheetColumnClipboardTsv = clip ? formatSheetColumnClipboardTsv(clip) : "";
  return sheetColumnClipboardTsv;
}

export function getSheetColumnClipboard(): SheetColumnClipboard | null {
  return sheetColumnClipboard;
}

export function formatSheetColumnClipboardTsv(
  clip: SheetColumnClipboard,
): string {
  const cols = clip.columns.filter((c) => c.name || c.alias);
  if (!cols.length) return "";
  const header = cols.map((c) => c.alias || c.name || "field");
  const rowCount = Math.max(0, ...cols.map((c) => c.values.length));
  const rows: string[][] = [header];
  for (let r = 0; r < rowCount; r += 1) {
    rows.push(
      cols.map((c) => {
        const v = c.values[r];
        if (v == null || v === "") return "";
        return String(v);
      }),
    );
  }
  return formatSheetTsvGrid(rows);
}

/** Excel / Google Sheets TSV: quote a cell that has tab, newline, or `"`. */
export function escapeSheetTsvCell(raw: string): string {
  const t = String(raw).replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  if (/[\t\n"]/.test(t)) return `"${t.replace(/"/g, '""')}"`;
  return t;
}

export function formatSheetTsvGrid(rows: string[][]): string {
  return rows
    .map((row) => row.map((cell) => escapeSheetTsvCell(cell)).join("\t"))
    .join("\n");
}

/**
 * Parse a delimited grid so a quoted cell with Alt+Enter lines stays one cell.
 * Unquoted newlines still start a new row (Excel two-cell copy).
 */
export function parseSheetDelimitedGrid(
  text: string,
  delimiter: "\t" | ",",
  caps?: { maxRows?: number; maxCols?: number },
): string[][] {
  const s = String(text || "").replace(/^\uFEFF/, "");
  if (!s) return [];
  const maxRows = caps?.maxRows ?? Number.POSITIVE_INFINITY;
  const maxCols = caps?.maxCols ?? Number.POSITIVE_INFINITY;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  let rowFull = false;
  let i = 0;
  const pushCell = () => {
    if (rowFull) return;
    row.push(cell);
    if (row.length >= maxCols) rowFull = true;
  };
  const pushRow = () => {
    if (!rowFull) row.push(cell);
    rows.push(row);
    row = [];
    cell = "";
    rowFull = false;
  };
  while (i < s.length) {
    const ch = s[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (s[i + 1] === '"') {
          if (!rowFull) cell += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        continue;
      }
      if (ch === "\r") {
        if (!rowFull) cell += "\n";
        i += s[i + 1] === "\n" ? 2 : 1;
        continue;
      }
      if (!rowFull) cell += ch;
      i += 1;
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
      i += 1;
      continue;
    }
    if (ch === delimiter) {
      pushCell();
      cell = "";
      i += 1;
      continue;
    }
    if (ch === "\n" || ch === "\r") {
      pushRow();
      i += ch === "\r" && s[i + 1] === "\n" ? 2 : 1;
      if (rows.length >= maxRows) break;
      continue;
    }
    if (!rowFull) cell += ch;
    i += 1;
  }
  if (rows.length < maxRows && (inQuotes || cell.length > 0 || row.length > 0)) {
    pushRow();
  }
  while (
    rows.length &&
    rows[rows.length - 1]!.length === 1 &&
    rows[rows.length - 1]![0] === ""
  ) {
    rows.pop();
  }
  return rows;
}

/** Parse TSV so a quoted cell with Alt+Enter lines stays one cell. */
export function parseSheetTsvGrid(text: string): string[][] {
  return parseSheetDelimitedGrid(text, "\t");
}

/**
 * Clipboard paste: tabs stay TSV (Excel / Google Sheets). A comma-separated
 * block splits into cells. One prose cell such as "Hello, world" stays one cell.
 */
export function parseSheetPasteGrid(text: string): string[][] {
  const s = String(text || "").replace(/^\uFEFF/, "");
  if (!s.trim()) return [];
  const caps = { maxRows: SHEET_ROW_CAP + 1, maxCols: SHEET_COL_CAP + 1 };
  if (sheetTextHasUnquoted(s, "\t")) return parseSheetDelimitedGrid(s, "\t", caps);
  if (sheetPasteUsesCommas(s)) return parseSheetDelimitedGrid(s, ",", caps);
  return parseSheetDelimitedGrid(s, "\t", caps);
}

function sheetTextHasUnquoted(text: string, needle: string): boolean {
  let inQuotes = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          i += 1;
          continue;
        }
        inQuotes = false;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
      continue;
    }
    if (ch === needle) return true;
  }
  return false;
}

/** True when a paste should split on commas instead of landing in one cell. */
export function sheetPasteUsesCommas(text: string): boolean {
  if (sheetTextHasUnquoted(text, "\t")) return false;
  let unquotedCommas = 0;
  let linesWithComma = 0;
  let lineCommas = 0;
  let sawQuoted = false;
  let spaceAfterComma = false;
  let pendingSpaceCheck = false;
  let inQuotes = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          i += 1;
          continue;
        }
        inQuotes = false;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
      sawQuoted = true;
      pendingSpaceCheck = false;
      continue;
    }
    if (pendingSpaceCheck) {
      if (ch === " ") spaceAfterComma = true;
      pendingSpaceCheck = false;
    }
    if (ch === ",") {
      unquotedCommas += 1;
      lineCommas += 1;
      pendingSpaceCheck = true;
      continue;
    }
    if (ch === "\n" || ch === "\r") {
      if (lineCommas > 0) linesWithComma += 1;
      lineCommas = 0;
      pendingSpaceCheck = false;
      if (ch === "\r" && text[i + 1] === "\n") i += 1;
    }
  }
  if (lineCommas > 0) linesWithComma += 1;
  if (unquotedCommas === 0) return false;
  if (linesWithComma >= 2) return true;
  if (unquotedCommas >= 2) return true;
  if (sawQuoted && unquotedCommas >= 1) return true;
  return !spaceAfterComma;
}

export type SheetPasteExpansion = {
  session: SheetSession;
  /** Destination row id for each pasted grid row. Blank skips that row. */
  rowIds: string[];
  /** Destination field id for each pasted grid column. Blank skips that column. */
  fieldIds: string[];
  grid: string[][];
  truncated: boolean;
  limit: SheetPasteLimit | null;
};

/**
 * Grow a source-less sheet so a paste fits, then clip to the cell / row / column
 * cap. Map-layer sheets keep their existing rows. New columns land with the
 * other data columns (left of latitude / longitude).
 */
export function expandSheetForPaste(
  session: SheetSession,
  opts: {
    anchorRowId: string;
    anchorFieldId: string;
    grid: string[][];
    /** Data row ids in order. No title row, no pad rows. */
    dataRowIds: string[];
    /** Real field ids in visual order. No status column, no pad columns. */
    fieldIds: string[];
    /** Painted data rows. The first pad row follows these. */
    shownDataCount: number;
    statusFieldId?: string;
  },
): SheetPasteExpansion {
  const empty: SheetPasteExpansion = {
    session,
    rowIds: [],
    fieldIds: [],
    grid: [],
    truncated: false,
    limit: null,
  };
  const grid = opts.grid || [];
  if (!grid.length) return empty;
  const gridCols = Math.max(0, ...grid.map((row) => row.length));
  if (gridCols < 1) return empty;

  const statusId = opts.statusFieldId || "";
  const startOnStatus = Boolean(statusId && opts.anchorFieldId === statusId);
  let colIndex = opts.fieldIds.indexOf(opts.anchorFieldId);
  if (startOnStatus) colIndex = 0;
  else if (colIndex < 0) {
    const pad = parseSheetPadCol(opts.anchorFieldId);
    if (pad == null) return empty;
    colIndex = opts.fieldIds.length + pad;
  }

  const titleFirst = isSheetTitleRow(opts.anchorRowId);
  let rowIndex = opts.dataRowIds.indexOf(opts.anchorRowId);
  if (titleFirst) rowIndex = 0;
  else if (rowIndex < 0) {
    const pad = parseSheetPadRow(opts.anchorRowId);
    if (pad == null) return empty;
    rowIndex =
      Math.min(Math.max(0, opts.shownDataCount), opts.dataRowIds.length) + pad;
  }
  if (rowIndex < 0 || colIndex < 0) return empty;

  const canAddRows = session.sources.length === 0;
  const dataRowsInPaste = titleFirst ? Math.max(0, grid.length - 1) : grid.length;
  const dataColsInPaste = startOnStatus ? Math.max(0, gridCols - 1) : gridCols;
  const rowRoom = canAddRows
    ? Math.max(0, SHEET_ROW_CAP - rowIndex)
    : Math.max(0, opts.dataRowIds.length - rowIndex);
  let useDataRows = Math.min(dataRowsInPaste, rowRoom);
  let useDataCols = Math.min(
    dataColsInPaste,
    Math.max(0, SHEET_COL_CAP - colIndex),
  );
  let limit: SheetPasteLimit | null = null;
  if (useDataRows < dataRowsInPaste) limit = canAddRows ? "rows" : "source";
  else if (useDataCols < dataColsInPaste) limit = "columns";

  const rectCells = (rows: number, cols: number) => {
    const resultRows = Math.max(opts.dataRowIds.length, rowIndex + rows);
    const resultCols = Math.max(opts.fieldIds.length, colIndex + cols);
    return resultRows * resultCols;
  };
  let guard = 0;
  while (guard < SHEET_ROW_CAP + SHEET_COL_CAP) {
    guard += 1;
    const growingRows = rowIndex + useDataRows > opts.dataRowIds.length;
    const growingCols = colIndex + useDataCols > opts.fieldIds.length;
    if (rectCells(useDataRows, useDataCols) <= SHEET_CELL_CAP) break;
    if (!growingRows && !growingCols) break;
    if (growingRows && useDataRows > 0) {
      useDataRows -= 1;
      limit = "cells";
      continue;
    }
    if (growingCols && useDataCols > 0) {
      useDataCols -= 1;
      limit = "cells";
      continue;
    }
    break;
  }

  const useGridRows = titleFirst
    ? Math.min(grid.length, useDataRows + 1)
    : Math.min(grid.length, useDataRows);
  const useGridCols = startOnStatus
    ? Math.min(gridCols, useDataCols + 1)
    : Math.min(gridCols, useDataCols);
  const truncated = Boolean(
    limit &&
      (useGridRows < grid.length ||
        useGridCols < gridCols ||
        useDataRows < dataRowsInPaste ||
        useDataCols < dataColsInPaste),
  );
  if (useGridRows < 1 || useGridCols < 1) {
    return { ...empty, truncated, limit };
  }

  let next = session;
  const needCols = Math.max(0, colIndex + useDataCols - opts.fieldIds.length);
  if (needCols > 0) next = addSheetEmptyColumns(next, needCols);
  const oldFields = new Set(opts.fieldIds);
  const freshIds = orderedSheetOutputFields(next)
    .map((field) => field.id)
    .filter((id) => !oldFields.has(id));
  const needRows = canAddRows
    ? Math.max(
        0,
        rowIndex + useDataRows - (next.workbookRowIds || []).length,
      )
    : 0;
  if (needRows > 0) next = addSheetWorkbookRows(next, needRows);
  const grownRows = canAddRows
    ? next.workbookRowIds || []
    : opts.dataRowIds;

  const fieldIdFor = (dataOffset: number) => {
    const index = colIndex + dataOffset;
    if (index < opts.fieldIds.length) return opts.fieldIds[index] || "";
    return freshIds[index - opts.fieldIds.length] || "";
  };
  const rowIdFor = (dataOffset: number) =>
    grownRows[rowIndex + dataOffset] || "";

  const clipped = grid
    .slice(0, useGridRows)
    .map((row) => row.slice(0, useGridCols));
  const rowIds = clipped.map((_, ri) => {
    if (titleFirst && ri === 0) return SHEET_TITLE_ROW_ID;
    const dataOffset = titleFirst ? ri - 1 : ri;
    if (dataOffset < 0 || dataOffset >= useDataRows) return "";
    return rowIdFor(dataOffset);
  });
  const fieldIds = Array.from({ length: useGridCols }, (_, ci) => {
    if (startOnStatus && ci === 0) return "";
    const dataOffset = startOnStatus ? ci - 1 : ci;
    if (dataOffset < 0 || dataOffset >= useDataCols) return "";
    return fieldIdFor(dataOffset);
  });
  return {
    session: next,
    rowIds,
    fieldIds,
    grid: clipped,
    truncated,
    limit,
  };
}

export function parseSheetColumnClipboardTsv(
  text: string,
): SheetColumnClipboard | null {
  const grid = parseSheetTsvGrid(text);
  if (!grid.length) return null;
  const header = (grid[0] || []).map((h, i) => {
    const name = h.trim() || `field_${i + 1}`;
    return name.slice(0, 80);
  });
  if (!header.length) return null;
  const body = grid.slice(1);
  const columns: SheetCopiedColumn[] = header.map((name, i) => ({
    name,
    alias: name,
    type: "string",
    values: body.map((line) => {
      const v = (line[i] ?? "").trim();
      return v === "" ? null : v;
    }),
  }));
  return { columns };
}

/**
 * Snapshot columns as manual values (no live source / fill recipes).
 * Aligns by row index so a spatial sheet and a CSV sheet can exchange data.
 */
export function pasteSheetColumns(
  session: SheetSession,
  clip: SheetColumnClipboard,
  opts?: { insertAfterFieldId?: string | null; targetRowIds?: string[] },
): { session: SheetSession; fieldIds: string[] } {
  const incoming = (clip.columns || []).filter((c) => c.name || c.alias);
  if (!incoming.length) return { session, fieldIds: [] };

  const valueCount = Math.max(0, ...incoming.map((c) => c.values.length));
  let next = session;
  let rowIds = (opts?.targetRowIds || []).filter(
    (id) => parseSheetPadRow(id) == null,
  );

  if (!next.sources.length) {
    const have = (next.workbookRowIds || []).length;
    if (valueCount > have) {
      next = addSheetWorkbookRows(next, valueCount - have);
    }
    if (rowIds.length) {
      const extras = (next.workbookRowIds || []).filter(
        (id) => !rowIds.includes(id),
      );
      rowIds = [...rowIds, ...extras];
    } else {
      rowIds = next.workbookRowIds || [];
    }
  }

  const created: SheetOutputField[] = [];
  let fields = [...next.outputFields];
  const manualValues: SheetSession["manualValues"] = {
    ...next.manualValues,
  };

  for (const col of incoming) {
    const baseName = (col.name || col.alias || "field").trim() || "field";
    const name = uniqueOutputName(baseName, fields);
    const aliasBase = (col.alias || col.name || name).trim() || name;
    const aliasTaken = new Set(
      fields.map((f) => f.alias.trim().toLowerCase()).filter(Boolean),
    );
    let alias = aliasBase;
    if (aliasTaken.has(alias.toLowerCase())) {
      let i = 2;
      while (aliasTaken.has(`${aliasBase} ${i}`.toLowerCase())) i += 1;
      alias = `${aliasBase} ${i}`;
    }
    const field: SheetOutputField = {
      id: nid("cf"),
      name,
      alias,
      type: col.type || "string",
      sources: [],
      valueRule: { kind: "manual" },
    };
    created.push(field);
    fields = [...fields, field];
    col.values.forEach((value, i) => {
      const rowId = rowIds[i];
      if (!rowId || value == null || value === "") return;
      manualValues[rowId] = {
        ...(manualValues[rowId] || {}),
        [field.id]: value,
      };
    });
  }

  const afterId = opts?.insertAfterFieldId;
  const at = afterId ? next.outputFields.findIndex((f) => f.id === afterId) : -1;
  const outputFields =
    at >= 0
      ? [
          ...next.outputFields.slice(0, at + 1),
          ...created,
          ...next.outputFields.slice(at + 1),
        ]
      : [...next.outputFields, ...created];

  return {
    session: {
      ...next,
      outputFields,
      manualValues,
      primaryFieldId: next.primaryFieldId || created[0]?.id || null,
    },
    fieldIds: created.map((f) => f.id),
  };
}

/** One column from another clipped dataset. Replaces workbook rows. */
export function seedSheetPulledValues(
  session: SheetSession,
  input: {
    name: string;
    alias?: string;
    layerId: string;
    field: string;
    values: string[];
    mode: SheetPullMode;
    type?: SheetFieldType;
  },
): SheetSession {
  if (session.sources.length) return session;
  const layerId = input.layerId.trim();
  const sourceField = input.field.trim().slice(0, 80);
  const mode: SheetPullMode = input.mode === "all" ? "all" : "unique";
  const cap =
    mode === "all" ? SHEET_PULL_ALL_CAP : SHEET_UNIQUE_VALUES_CAP;
  const type: SheetFieldType =
    input.type === "number" || input.type === "boolean"
      ? input.type
      : "string";
  const seen = new Set<string>();
  const values: Array<string | number | boolean> = [];
  for (const raw of input.values) {
    const v = String(raw ?? "").trim();
    if (!v) continue;
    if (mode === "unique") {
      const fold = v.toLowerCase();
      if (seen.has(fold)) continue;
      seen.add(fold);
    }
    if (type === "number") {
      const n = Number(v);
      values.push(Number.isFinite(n) ? n : v);
    } else if (type === "boolean") {
      const lower = v.toLowerCase();
      values.push(lower === "true" || lower === "1" || lower === "yes");
    } else {
      values.push(v);
    }
    if (values.length >= cap) break;
  }
  if (!layerId || !sourceField || !values.length) return session;
  const base = (input.alias || input.name || sourceField).trim() || sourceField;
  const name = uniqueOutputName(base, session.outputFields);
  const fieldId = nid("cf");
  const field: SheetOutputField = {
    id: fieldId,
    name,
    alias: (input.alias || name).trim() || name,
    type,
    sources: [],
    description:
      mode === "all"
        ? `Every “${sourceField}” from the chosen dataset.`
        : `One row per distinct “${sourceField}”.`,
    valueRule: { kind: "manual" },
  };
  const dropOld = new Set(session.workbookRowIds || []);
  const manualValues = { ...session.manualValues };
  for (const oldId of dropOld) delete manualValues[oldId];
  const workbookRowIds = values.map(() => nid("wb"));
  values.forEach((v, i) => {
    const id = workbookRowIds[i]!;
    manualValues[id] = { [fieldId]: v };
  });
  return {
    ...session,
    outputFields: [...session.outputFields, field],
    workbookRowIds,
    manualValues,
    primaryFieldId: session.primaryFieldId || fieldId,
    rowOrigin: {
      kind: "unique_values",
      layerId,
      field: sourceField,
      outputFieldId: fieldId,
      ...(mode === "all" ? { mode: "all" as const } : {}),
    },
  };
}

/** @deprecated use seedSheetPulledValues */
export function seedSheetUniqueValues(
  session: SheetSession,
  input: {
    name: string;
    alias?: string;
    layerId: string;
    field: string;
    values: string[];
  },
): SheetSession {
  return seedSheetPulledValues(session, { ...input, mode: "unique" });
}

export function listSheetFindMetricFields(
  session: SheetSession,
): SheetOutputField[] {
  return session.outputFields.filter(isSheetFindMetricField);
}

export function listSheetColumnFillFields(
  session: SheetSession,
): SheetOutputField[] {
  return session.outputFields.filter(
    (f) =>
      isSheetSpatialWithinField(f) ||
      isSheetLookupField(f) ||
      isCrossSheetLookupField(f),
  );
}

/** Stable key for fill columns + sources. Changes when the user should refill. */
export function sheetColumnFillJobKey(session: SheetSession): string {
  const fields = listSheetColumnFillFields(session).map((f) => {
    const rule = f.valueRule;
    if (rule?.kind === "spatial_within") {
      return [
        f.id,
        "spatial_within",
        rule.polygonLayerId || "",
        rule.catalogLayerId || "",
        rule.nameField || "",
        rule.overlapMode || "join",
        rule.missMode || "label",
      ].join(":");
    }
    if (rule?.kind === "lookup") {
      return [
        f.id,
        "lookup",
        rule.lookupLayerId || "",
        rule.lookupKeyField || "",
        rule.lookupValueField || "",
        rule.rowKeyFieldId || "",
      ].join(":");
    }
    if (rule?.kind === "sheet_lookup") {
      return [
        f.id,
        "sheet_lookup",
        rule.sheetId || "",
        rule.keyFieldId || "",
        rule.valueFieldId || "",
        rule.rowKeyFieldId || "",
        rule.aggregate || "",
      ].join(":");
    }
    return f.id;
  });
  return JSON.stringify({
    fields,
    sources: session.sources.map((s) => `${s.key}:${s.projectLayerId}`),
  });
}

export function formatSheetColumnFillSummaryToast(
  summary: SheetColumnFillSummary,
): string {
  const bits = [
    summary.filled
      ? `Filled ${summary.filled.toLocaleString()}`
      : summary.empty
        ? `No match for ${summary.empty.toLocaleString()} rows`
        : "No values matched for these rows",
  ];
  if (summary.skipped) bits.push(`${summary.skipped} already filled`);
  if (summary.overlap) bits.push(`${summary.overlap} overlapping names`);
  if (summary.empty && !summary.filled) {
    bits.push(`${summary.empty} outside polygons`);
  }
  return bits.join(" · ");
}

export function buildSheetColumnFillSummary(
  session: SheetSession,
  counts: {
    filled: number;
    skipped: number;
    empty: number;
    overlap: number;
    rowCount: number;
  },
): SheetColumnFillSummary {
  return {
    filled: counts.filled,
    skipped: counts.skipped,
    empty: counts.empty,
    overlap: counts.overlap,
    fieldIds: listSheetColumnFillFields(session).map((f) => f.id),
    jobKey: sheetColumnFillJobKey(session),
    rowCount: counts.rowCount,
    at: Date.now(),
  };
}

/**
 * Drop miss/overlap/unmatched fill provenance so Edit Values can re-query.
 * Answered values stay. Used when opening the table after a prior empty run.
 */
export function clearUnansweredSheetColumnFillResults(
  session: SheetSession,
): SheetSession {
  const fillIds = new Set(
    listSheetColumnFillFields(session).map((f) => f.id),
  );
  if (!fillIds.size || !session.columnFillResults) return session;
  let changed = false;
  const next: NonNullable<SheetSession["columnFillResults"]> = {};
  for (const [rowId, cells] of Object.entries(session.columnFillResults)) {
    const keep: Record<string, SheetColumnFillResult> = {};
    for (const [fieldId, result] of Object.entries(cells || {})) {
      if (fillIds.has(fieldId) && result.status !== "answered") {
        changed = true;
        continue;
      }
      keep[fieldId] = result;
    }
    if (Object.keys(keep).length) next[rowId] = keep;
  }
  if (!changed) return session;
  return {
    ...session,
    columnFillResults: Object.keys(next).length ? next : undefined,
  };
}

/** True after Fill has written at least one hit (value, miss, or overlap) for this column. */
export function sheetFieldHasFillResults(
  session: SheetSession,
  fieldId: string,
): boolean {
  const byRow = session.columnFillResults || {};
  for (const cells of Object.values(byRow)) {
    if (cells && cells[fieldId]) return true;
  }
  return false;
}

export function resolveSheetFindIdentityFieldId(
  session: SheetSession,
  field?: SheetOutputField | null,
): string | null {
  const fromField =
    field?.valueRule?.kind === "find_metric"
      ? field.valueRule.identityFieldId?.trim()
      : "";
  if (fromField && session.outputFields.some((f) => f.id === fromField)) {
    return fromField;
  }
  if (
    session.findIdentityFieldId &&
    session.outputFields.some((f) => f.id === session.findIdentityFieldId)
  ) {
    return session.findIdentityFieldId;
  }
  if (
    session.primaryFieldId &&
    session.outputFields.some((f) => f.id === session.primaryFieldId)
  ) {
    return session.primaryFieldId;
  }
  const named = session.outputFields.find((f) => {
    if (sheetIsCoordinateField(f, session)) return false;
    const n = `${f.name} ${f.alias}`.toLowerCase();
    return (
      n.includes("name") ||
      n.includes("facility") ||
      n.includes("plant") ||
      n.includes("site")
    );
  });
  if (named) return named.id;
  const first = session.outputFields.find(
    (f) => f.type === "string" && !sheetIsCoordinateField(f, session),
  );
  return first?.id || session.outputFields[0]?.id || null;
}

export function guessSheetPlaceFieldId(
  session: SheetSession,
  kind: "city" | "state",
): string | null {
  const keys =
    kind === "city"
      ? ["city", "municipality", "town", "locality"]
      : ["state", "province", "region", "st"];
  for (const f of session.outputFields) {
    if (sheetIsCoordinateField(f, session)) continue;
    const n = `${f.name} ${f.alias}`.toLowerCase().replace(/[^a-z0-9]+/g, " ");
    if (keys.some((k) => n.split(" ").includes(k) || n.includes(` ${k}`))) {
      return f.id;
    }
  }
  return null;
}

/** True for the Address column written by Research → Find Coordinates. */
export function sheetIsLocatedAddressField(
  field: SheetOutputField,
): boolean {
  return field.name.trim().toLowerCase() === "located_address";
}

/** Order fields: sheet order, then lat/lon, Address, geometry last. */
export function orderedSheetOutputFields(
  session: SheetSession,
): SheetOutputField[] {
  const geom = session.geometryFieldId
    ? session.outputFields.find((f) => f.id === session.geometryFieldId)
    : null;
  const rest = session.outputFields.filter((f) => f.id !== geom?.id);
  const locatedAddr = rest.filter((f) => sheetIsLocatedAddressField(f));
  const restWithoutAddr = rest.filter((f) => !sheetIsLocatedAddressField(f));
  const coords = restWithoutAddr.filter((f) =>
    sheetIsCoordinateField(f, session),
  );
  const middle = restWithoutAddr.filter(
    (f) => !sheetIsCoordinateField(f, session),
  );
  return [
    ...middle,
    ...coords,
    ...locatedAddr,
    ...(geom ? [geom] : []),
  ];
}

const SHEET_NAME_LIKE_KEYS = [
  "name",
  "service",
  "entity",
  "title",
  "label",
  "facility",
];

export function sheetFieldLooksLikeName(field: SheetOutputField): boolean {
  const n = `${field.name} ${field.alias}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ");
  return SHEET_NAME_LIKE_KEYS.some(
    (k) => n.split(" ").includes(k) || n.includes(k),
  );
}

/** Prefer a name-like column, then first text column, then first movable field. */
export function guessSheetNameLikeFieldId(
  session: SheetSession,
): string | null {
  const ordered = orderedSheetOutputFields(session).filter(
    (f) => !sheetIsCoordinateField(f, session),
  );
  const named = ordered.find((f) => sheetFieldLooksLikeName(f));
  if (named) return named.id;
  const text = ordered.find(
    (f) => f.type !== "number" && f.type !== "boolean",
  );
  return text?.id || ordered[0]?.id || null;
}

/**
 * True for the geometry-role field, type geometry, lat/lon/x/y names,
 * or shape area / shape length (measures of the shape, not the shape itself).
 */
export function sheetIsCoordinateField(
  field: SheetOutputField,
  session?: SheetSession | null,
): boolean {
  if (
    field.geoRole === "lat" ||
    field.geoRole === "lon" ||
    field.geoRole === "address" ||
    field.geoRole === "geometry"
  ) {
    return true;
  }
  if (session?.geometryFieldId && field.id === session.geometryFieldId) {
    return true;
  }
  if (field.type === "geometry") return true;
  return sheetIsCoordinateSourceField(field);
}

/** The last lat, last lon, and geometry-role columns stay; extra aliases can be deleted. */
export function sheetOutputFieldIsProtected(
  field: SheetOutputField,
  session?: SheetSession | null,
): boolean {
  if (session?.geometryFieldId && field.id === session.geometryFieldId) {
    return true;
  }
  if (field.type === "geometry") return true;
  if (!session) return sheetIsCoordinateField(field, session);
  if (outputLooksLikeLat(field)) {
    return session.outputFields.filter(outputLooksLikeLat).length <= 1;
  }
  if (outputLooksLikeLon(field)) {
    return session.outputFields.filter(outputLooksLikeLon).length <= 1;
  }
  return false;
}

/**
 * Move coordinate / geometry-named fields to the far right (before geometry role).
 * Preserves relative order within each group.
 */
export function ensureSheetCoordinateFieldsRight(
  session: SheetSession,
): SheetSession {
  const ordered = orderedSheetOutputFields(session);
  const ids = ordered.map((f) => f.id).join(",");
  const current = session.outputFields.map((f) => f.id).join(",");
  if (ids === current) return session;
  return { ...session, outputFields: ordered };
}

/** Lat/lon, geometry, Geospatial role, and Located Address stay pinned — not letter-rail drags. */
export function sheetColumnReorderLocked(
  field: SheetOutputField,
  session?: SheetSession | null,
): boolean {
  if (sheetIsLocatedAddressField(field)) return true;
  return sheetIsCoordinateField(field, session);
}

function applySheetMovableOrder(
  session: SheetSession,
  movable: SheetOutputField[],
): SheetSession {
  const ordered = orderedSheetOutputFields(session);
  const locked = ordered.filter((f) => sheetColumnReorderLocked(f, session));
  const outputFields = [...movable, ...locked];
  return {
    ...session,
    outputFields,
    primaryFieldId:
      session.primaryFieldId &&
      movable.some((f) => f.id === session.primaryFieldId)
        ? session.primaryFieldId
        : movable[0]?.id ?? session.primaryFieldId,
  };
}

/**
 * Drag-reorder New Dataset fields. Coordinate / geometry fields stay at the
 * bottom; the topmost non-coord field becomes primary.
 */
export function reorderSheetOutputField(
  session: SheetSession,
  fromId: string,
  toId: string,
): SheetSession {
  if (!fromId || !toId || fromId === toId) return session;
  const fromField = session.outputFields.find((f) => f.id === fromId);
  if (!fromField || sheetColumnReorderLocked(fromField, session)) {
    return session;
  }
  const ordered = orderedSheetOutputFields(session);
  const movable = ordered.filter(
    (f) => !sheetColumnReorderLocked(f, session),
  );
  const from = movable.findIndex((f) => f.id === fromId);
  if (from < 0) return session;
  const toField = session.outputFields.find((f) => f.id === toId);
  const to =
    toField && !sheetColumnReorderLocked(toField, session)
      ? movable.findIndex((f) => f.id === toId)
      : movable.length;
  if (to < 0) return session;

  const next = [...movable];
  const [item] = next.splice(from, 1);
  if (!item) return session;
  next.splice(to > from ? Math.min(to, next.length) : to, 0, item);
  return applySheetMovableOrder(session, next);
}

/** Insert `fromId` before `beforeId` (null = after the last movable column). */
export function reorderSheetOutputFieldBefore(
  session: SheetSession,
  fromId: string,
  beforeId: string | null,
): SheetSession {
  const fromField = session.outputFields.find((f) => f.id === fromId);
  if (!fromField || sheetColumnReorderLocked(fromField, session)) {
    return session;
  }
  const ordered = orderedSheetOutputFields(session);
  const movable = ordered.filter(
    (f) => !sheetColumnReorderLocked(f, session),
  );
  const from = movable.findIndex((f) => f.id === fromId);
  if (from < 0) return session;
  let dest = beforeId
    ? movable.findIndex((f) => f.id === beforeId)
    : movable.length;
  if (beforeId && dest < 0) dest = movable.length;
  if (dest === from || dest === from + 1) return session;

  const next = [...movable];
  const [item] = next.splice(from, 1);
  if (!item) return session;
  next.splice(dest > from ? dest - 1 : dest, 0, item);
  return applySheetMovableOrder(session, next);
}

export type SheetGridInsert = {
  session: SheetSession;
  fieldId?: string | null;
  rowId?: string | null;
};

const SHEET_STATUS_COL_ID = "__status";

function withNewWorkbookRows(
  session: SheetSession,
  workbookRowIds: string[],
): SheetSession {
  return {
    ...session,
    workbookRowIds,
    rowOrigin: session.rowOrigin || { kind: "blank" },
  };
}

function lastAddedSheetFieldId(
  before: SheetSession,
  after: SheetSession,
): string | null {
  const old = new Set(before.outputFields.map((f) => f.id));
  let last: string | null = null;
  for (const field of after.outputFields) {
    if (!old.has(field.id)) last = field.id;
  }
  return last;
}

function addSheetEmptyColumnsAtEnd(
  session: SheetSession,
  count: number,
): SheetGridInsert {
  const next = addSheetEmptyColumns(session, count);
  return finishSheetColumnInsert(
    session,
    next,
    lastAddedSheetFieldId(session, next),
  );
}

function unlockNewSheetFields(
  before: SheetSession,
  after: SheetSession,
): SheetSession {
  if (!after.lockAllColumns) return after;
  const old = new Set(before.outputFields.map((f) => f.id));
  const unlocked = new Set(after.unlockedFieldIds || []);
  let changed = false;
  for (const field of after.outputFields) {
    if (old.has(field.id) || unlocked.has(field.id)) continue;
    unlocked.add(field.id);
    changed = true;
  }
  return changed ? { ...after, unlockedFieldIds: [...unlocked] } : after;
}

function finishSheetColumnInsert(
  before: SheetSession,
  after: SheetSession,
  fieldId: string | null,
): SheetGridInsert {
  const unlocked = unlockNewSheetFields(before, after);
  const session = commitSheetActiveSheet(
    unlocked.sheets?.length ? unlocked : normalizeSheetWorkbook(unlocked),
  );
  return { session, fieldId };
}

function placeCreatedColumnBefore(
  session: SheetSession,
  createdId: string,
  beforeId: string | null,
): SheetSession {
  return reorderSheetOutputFieldBefore(session, createdId, beforeId);
}

function firstMovableFieldId(
  session: SheetSession,
  exceptId?: string | null,
): string | null {
  return (
    orderedSheetOutputFields(session).find(
      (f) =>
        f.id !== exceptId && !sheetColumnReorderLocked(f, session),
    )?.id ?? null
  );
}

function nextMovableFieldId(
  session: SheetSession,
  afterFieldId: string,
  exceptId?: string | null,
): string | null {
  const movable = orderedSheetOutputFields(session).filter(
    (f) => f.id !== exceptId && !sheetColumnReorderLocked(f, session),
  );
  const i = movable.findIndex((f) => f.id === afterFieldId);
  if (i < 0) return null;
  return movable[i + 1]?.id ?? null;
}

/** Insert a blank workbook row above `beforeRowId` (upload / blank sheets only). */
export function insertSheetWorkbookRowBefore(
  session: SheetSession,
  beforeRowId: string,
): SheetGridInsert {
  if (session.sources.length) return { session, rowId: null };
  const ids = [...(session.workbookRowIds || [])];
  const created = nid("wb");
  if (isSheetTitleRow(beforeRowId)) {
    ids.unshift(created);
    return { session: withNewWorkbookRows(session, ids), rowId: created };
  }
  const pad = parseSheetPadRow(beforeRowId);
  if (pad != null) {
    const fillers = Array.from({ length: pad }, () => nid("wb"));
    return {
      session: withNewWorkbookRows(session, [...ids, ...fillers, created]),
      rowId: created,
    };
  }
  const i = ids.indexOf(beforeRowId);
  if (i < 0) {
    ids.push(created);
    return { session: withNewWorkbookRows(session, ids), rowId: created };
  }
  ids.splice(i, 0, created);
  return { session: withNewWorkbookRows(session, ids), rowId: created };
}

/** Insert a blank workbook row below `afterRowId` (upload / blank sheets only). */
export function insertSheetWorkbookRowAfter(
  session: SheetSession,
  afterRowId: string,
): SheetGridInsert {
  if (session.sources.length) return { session, rowId: null };
  const ids = [...(session.workbookRowIds || [])];
  const created = nid("wb");
  if (isSheetTitleRow(afterRowId)) {
    ids.unshift(created);
    return { session: withNewWorkbookRows(session, ids), rowId: created };
  }
  const pad = parseSheetPadRow(afterRowId);
  if (pad != null) {
    const fillers = Array.from({ length: pad + 1 }, () => nid("wb"));
    return {
      session: withNewWorkbookRows(session, [...ids, ...fillers, created]),
      rowId: created,
    };
  }
  const i = ids.indexOf(afterRowId);
  if (i < 0) {
    ids.push(created);
    return { session: withNewWorkbookRows(session, ids), rowId: created };
  }
  ids.splice(i + 1, 0, created);
  return { session: withNewWorkbookRows(session, ids), rowId: created };
}

/** Insert an empty column immediately left of `beforeFieldId`. */
export function insertSheetEmptyColumnBefore(
  session: SheetSession,
  beforeFieldId: string,
): SheetGridInsert {
  const pad = parseSheetPadCol(beforeFieldId);
  if (pad != null) {
    return addSheetEmptyColumnsAtEnd(session, pad + 1);
  }
  const added = addSheetEmptyColumnsAtEnd(session, 1);
  const created = added.fieldId;
  if (!created) return added;
  if (!beforeFieldId || beforeFieldId === SHEET_STATUS_COL_ID) {
    const first = firstMovableFieldId(added.session, created);
    return finishSheetColumnInsert(
      session,
      placeCreatedColumnBefore(added.session, created, first),
      created,
    );
  }
  const target = session.outputFields.find((f) => f.id === beforeFieldId);
  if (!target || sheetColumnReorderLocked(target, session)) {
    return finishSheetColumnInsert(
      session,
      placeCreatedColumnBefore(added.session, created, null),
      created,
    );
  }
  return finishSheetColumnInsert(
    session,
    placeCreatedColumnBefore(added.session, created, beforeFieldId),
    created,
  );
}

/** Insert an empty column immediately right of `afterFieldId`. */
export function insertSheetEmptyColumnAfter(
  session: SheetSession,
  afterFieldId: string,
): SheetGridInsert {
  const pad = parseSheetPadCol(afterFieldId);
  if (pad != null) {
    return addSheetEmptyColumnsAtEnd(session, pad + 2);
  }
  const added = addSheetEmptyColumnsAtEnd(session, 1);
  const created = added.fieldId;
  if (!created) return added;
  if (!afterFieldId || afterFieldId === SHEET_STATUS_COL_ID) {
    const first = firstMovableFieldId(added.session, created);
    return finishSheetColumnInsert(
      session,
      placeCreatedColumnBefore(added.session, created, first),
      created,
    );
  }
  const target = session.outputFields.find((f) => f.id === afterFieldId);
  if (!target || sheetColumnReorderLocked(target, session)) {
    return finishSheetColumnInsert(
      session,
      placeCreatedColumnBefore(added.session, created, null),
      created,
    );
  }
  const after = nextMovableFieldId(added.session, afterFieldId, created);
  return finishSheetColumnInsert(
    session,
    placeCreatedColumnBefore(added.session, created, after),
    created,
  );
}
