import type { SheetGeoRole, SheetSession } from "@/lib/sheet-document";
import { sheetOutputFieldColumnLetter } from "@/lib/sheet-document";
import {
  resolveSheetCellValue,
  type SheetPreviewRow,
} from "@/lib/sheet-materialize";

export type SheetGeoMode = "coordinates" | "address" | "geometry";

export type SheetGeoDraft = {
  mode: SheetGeoMode;
  latId: string;
  lonId: string;
  addressId: string;
  geometryId: string;
};

export type SheetGeoIssue = {
  rowId: string;
  fieldId: string;
  rowNumber: number;
  letter: string;
  detail: string;
};

export type SheetGeoReport = {
  issues: SheetGeoIssue[];
  /** Cells to mark on the grid (a bounded set, not every failure). */
  flagIssues: SheetGeoIssue[];
  /** Issues beyond the list shown in the pane. */
  hiddenIssues: number;
  validCells: number;
  checkedCells: number;
  /** Latitude values look like longitudes, and the reverse. */
  swapped: boolean;
  ready: boolean;
};

const ISSUE_CAP = 8;
const FLAG_CAP = 400;
const WKT_RE =
  /^(POINT|LINESTRING|POLYGON|MULTIPOINT|MULTILINESTRING|MULTIPOLYGON|GEOMETRYCOLLECTION)\s*\(/i;

function cellNumber(raw: string | number | boolean | null): number | null {
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw !== "string") return null;
  const t = raw.trim().replace(/,/g, "");
  if (!t || !/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

function geometryTextOk(raw: string): boolean {
  const t = raw.trim();
  if (WKT_RE.test(t)) return true;
  if (!t.startsWith("{") && !t.startsWith("[")) return false;
  try {
    const parsed = JSON.parse(t) as { type?: string };
    const type = String(parsed?.type || "");
    return /^(Point|LineString|Polygon|MultiPoint|MultiLineString|MultiPolygon|GeometryCollection)$/.test(
      type,
    );
  } catch {
    return false;
  }
}

function checkCell(
  role: SheetGeoRole,
  raw: string | number | boolean | null,
): string | null {
  if (raw == null || raw === "") return null;
  const text = String(raw).trim();
  if (!text || text.startsWith("=")) return null;
  if (role === "lat") {
    const n = cellNumber(raw);
    if (n == null) return "Not a latitude";
    if (n < -90 || n > 90) return `${n} is outside latitude (−90 to 90)`;
    return null;
  }
  if (role === "lon") {
    const n = cellNumber(raw);
    if (n == null) return "Not a longitude";
    if (n < -180 || n > 180) return `${n} is outside longitude (−180 to 180)`;
    return null;
  }
  if (role === "address") {
    if (text.length < 3 || !/[A-Za-z]/.test(text)) return "Doesn't look like an address";
    return null;
  }
  if (!geometryTextOk(text)) return "Not geometry (WKT or GeoJSON)";
  return null;
}

function columnValues(
  session: SheetSession,
  rows: SheetPreviewRow[],
  fieldId: string,
  headerRowId: string | null,
): { rowId: string; rowNumber: number; raw: string | number | boolean | null }[] {
  const field = session.outputFields.find((item) => item.id === fieldId);
  if (!field) return [];
  const out: {
    rowId: string;
    rowNumber: number;
    raw: string | number | boolean | null;
  }[] = [];
  rows.forEach((row, index) => {
    if (row.id === headerRowId) return;
    out.push({
      rowId: row.id,
      rowNumber: index + 1,
      raw: resolveSheetCellValue(
        field,
        row,
        session.manualValues,
        session.aiSuggestions,
        session,
      ),
    });
  });
  return out;
}

export function sheetGeoDraftAssignments(
  draft: SheetGeoDraft,
): { fieldId: string; role: SheetGeoRole }[] {
  if (draft.mode === "coordinates") {
    const items: { fieldId: string; role: SheetGeoRole }[] = [];
    if (draft.latId) items.push({ fieldId: draft.latId, role: "lat" });
    if (draft.lonId && draft.lonId !== draft.latId) {
      items.push({ fieldId: draft.lonId, role: "lon" });
    }
    return items;
  }
  if (draft.mode === "address" && draft.addressId) {
    return [{ fieldId: draft.addressId, role: "address" }];
  }
  if (draft.mode === "geometry" && draft.geometryId) {
    return [{ fieldId: draft.geometryId, role: "geometry" }];
  }
  return [];
}

export function inspectSheetGeoDraft(
  session: SheetSession,
  rows: SheetPreviewRow[],
  draft: SheetGeoDraft,
  headerRowId: string | null,
): SheetGeoReport {
  const assignments = sheetGeoDraftAssignments(draft);
  const ready =
    draft.mode === "coordinates"
      ? Boolean(draft.latId && draft.lonId && draft.latId !== draft.lonId)
      : assignments.length > 0;
  const issues: SheetGeoIssue[] = [];
  const flagIssues: SheetGeoIssue[] = [];
  let hiddenIssues = 0;
  let validCells = 0;
  let checkedCells = 0;
  const latNums: number[] = [];
  const lonNums: number[] = [];
  for (const assignment of assignments) {
    const letter = sheetOutputFieldColumnLetter(session, assignment.fieldId);
    for (const cell of columnValues(
      session,
      rows,
      assignment.fieldId,
      headerRowId,
    )) {
      if (cell.raw == null || cell.raw === "" || String(cell.raw).trim() === "") {
        continue;
      }
      if (String(cell.raw).trim().startsWith("=")) continue;
      checkedCells += 1;
      const detail = checkCell(assignment.role, cell.raw);
      const n = cellNumber(cell.raw);
      if (assignment.role === "lat" && n != null) latNums.push(n);
      if (assignment.role === "lon" && n != null) lonNums.push(n);
      if (!detail) {
        validCells += 1;
        continue;
      }
      const issue: SheetGeoIssue = {
        rowId: cell.rowId,
        fieldId: assignment.fieldId,
        rowNumber: cell.rowNumber,
        letter,
        detail,
      };
      if (flagIssues.length < FLAG_CAP) flagIssues.push(issue);
      if (issues.length < ISSUE_CAP) issues.push(issue);
      else hiddenIssues += 1;
    }
  }
  const swapped =
    draft.mode === "coordinates" &&
    latNums.length >= 3 &&
    lonNums.length >= 3 &&
    latNums.filter((n) => Math.abs(n) > 90 && Math.abs(n) <= 180).length >
      latNums.length / 2 &&
    lonNums.filter((n) => Math.abs(n) <= 90).length > lonNums.length / 2;
  return {
    issues,
    flagIssues,
    hiddenIssues,
    validCells,
    checkedCells,
    swapped,
    ready,
  };
}

function numericShare(
  session: SheetSession,
  rows: SheetPreviewRow[],
  fieldId: string,
  headerRowId: string | null,
): { numeric: number; text: number; geometry: number; filled: number } {
  let numeric = 0;
  let text = 0;
  let geometry = 0;
  let filled = 0;
  for (const cell of columnValues(session, rows, fieldId, headerRowId)) {
    if (cell.raw == null || String(cell.raw).trim() === "") continue;
    filled += 1;
    if (filled > 40) break;
    const textValue = String(cell.raw).trim();
    if (geometryTextOk(textValue)) geometry += 1;
    else if (cellNumber(cell.raw) != null) numeric += 1;
    else if (/[A-Za-z]/.test(textValue)) text += 1;
  }
  return { numeric, text, geometry, filled };
}

/** First guess for the pane from the highlighted columns and their values. */
export function guessSheetGeoDraft(
  session: SheetSession,
  rows: SheetPreviewRow[],
  selectedIds: string[],
  headerRowId: string | null,
): SheetGeoDraft {
  const ids = selectedIds.filter((id) =>
    session.outputFields.some((field) => field.id === id),
  );
  const blank: SheetGeoDraft = {
    mode: "coordinates",
    latId: ids[0] || "",
    lonId: ids[1] || "",
    addressId: ids[0] || "",
    geometryId: ids[0] || "",
  };
  const assigned = ids
    .map((id) => session.outputFields.find((field) => field.id === id))
    .filter((field): field is NonNullable<typeof field> => Boolean(field?.geoRole));
  if (assigned.some((field) => field.geoRole === "address")) {
    return {
      ...blank,
      mode: "address",
      addressId: assigned.find((field) => field.geoRole === "address")?.id || ids[0] || "",
    };
  }
  if (assigned.some((field) => field.geoRole === "geometry")) {
    return {
      ...blank,
      mode: "geometry",
      geometryId:
        assigned.find((field) => field.geoRole === "geometry")?.id || ids[0] || "",
    };
  }
  const lat = assigned.find((field) => field.geoRole === "lat");
  const lon = assigned.find((field) => field.geoRole === "lon");
  if (lat || lon) {
    return {
      ...blank,
      mode: "coordinates",
      latId: lat?.id || ids.find((id) => id !== lon?.id) || "",
      lonId: lon?.id || ids.find((id) => id !== lat?.id) || "",
    };
  }
  const stats = ids.map((id) => ({
    id,
    ...numericShare(session, rows, id, headerRowId),
  }));
  if (stats.some((item) => item.geometry > 0 && item.geometry >= item.numeric)) {
    const geometryId = stats.find((item) => item.geometry > 0)?.id || ids[0] || "";
    return { ...blank, mode: "geometry", geometryId };
  }
  if (
    stats.length === 1 &&
    stats[0]!.text > stats[0]!.numeric &&
    stats[0]!.text > 0
  ) {
    return { ...blank, mode: "address", addressId: stats[0]!.id };
  }
  const numericIds = stats.filter((item) => item.numeric > 0).map((item) => item.id);
  const pool = numericIds.length >= 2 ? numericIds : ids;
  return {
    ...blank,
    mode: "coordinates",
    latId: pool[0] || "",
    lonId: pool[1] || pool[0] || "",
  };
}
