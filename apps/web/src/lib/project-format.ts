/** Project-wide display format for numbers, dates, and coordinates. */

export type NumberDateFormat = "us" | "eu" | "iso";
export type CoordinateDisplay = "decimal" | "dms";
export type DesignPageSizePref = "follow" | "letter" | "a4";

export type ProjectFormatOpts = {
  measurementSystem: "metric" | "imperial";
  numberDateFormat: NumberDateFormat;
  coordinateDisplay: CoordinateDisplay;
};

export const DEFAULT_PROJECT_FORMAT: ProjectFormatOpts = {
  measurementSystem: "imperial",
  numberDateFormat: "us",
  coordinateDisplay: "decimal",
};

let runtimeFormat: ProjectFormatOpts = DEFAULT_PROJECT_FORMAT;

/** Updated by ProjectFormatProvider during render so sheet helpers stay in lockstep. */
export function setRuntimeProjectFormat(next: ProjectFormatOpts) {
  runtimeFormat = next;
}

export function activeProjectFormat(): ProjectFormatOpts {
  return runtimeFormat;
}

export function normalizeNumberDateFormat(raw: unknown): NumberDateFormat {
  return raw === "eu" || raw === "iso" ? raw : "us";
}

export function normalizeCoordinateDisplay(raw: unknown): CoordinateDisplay {
  return raw === "dms" ? "dms" : "decimal";
}

export function normalizeDesignPageSizePref(raw: unknown): DesignPageSizePref {
  return raw === "letter" || raw === "a4" ? raw : "follow";
}

export function resolvedDocsPageSize(
  measurementSystem: "metric" | "imperial",
  pref: DesignPageSizePref | undefined,
): "letter" | "a4" {
  if (pref === "letter" || pref === "a4") return pref;
  return measurementSystem === "metric" ? "a4" : "letter";
}

const COORD_FIELD =
  /^(lat|latitude|lng|lon|long|longitude|x|y)(_|$)|(^|_)(lat|latitude|lng|lon|long|longitude)$/i;

export function looksLikeCoordinateField(name?: string | null): boolean {
  const n = String(name || "").trim();
  if (!n) return false;
  return COORD_FIELD.test(n.toLowerCase());
}

function toDms(deg: number, isLat: boolean): string {
  if (!Number.isFinite(deg)) return "";
  const abs = Math.abs(deg);
  const d = Math.floor(abs);
  const minFloat = (abs - d) * 60;
  const m = Math.floor(minFloat);
  const s = (minFloat - m) * 60;
  const hemi = isLat ? (deg >= 0 ? "N" : "S") : deg >= 0 ? "E" : "W";
  return `${d}°${String(m).padStart(2, "0")}′${s.toFixed(1).padStart(4, "0")}″${hemi}`;
}

export function formatCoordinateValue(
  n: number,
  fieldName: string | undefined,
  display: CoordinateDisplay,
): string {
  if (!Number.isFinite(n)) return "";
  if (display === "dms") {
    const lower = String(fieldName || "").toLowerCase();
    const isLat = /lat/.test(lower) || lower === "y";
    return toDms(n, isLat);
  }
  const abs = Math.abs(n);
  const digits = abs >= 100 ? 2 : abs >= 10 ? 4 : 6;
  return n.toFixed(digits);
}

export function formatProjectNumber(
  n: number,
  format: NumberDateFormat,
  decimals?: number,
): string {
  if (!Number.isFinite(n)) return "";
  const locale = format === "eu" ? "de-DE" : format === "iso" ? "en-US" : "en-US";
  if (format === "iso") {
    if (decimals != null) return n.toFixed(decimals);
    if (Number.isInteger(n)) return String(n);
    return String(Number(n.toPrecision(8)));
  }
  const opts: Intl.NumberFormatOptions =
    decimals != null
      ? { minimumFractionDigits: decimals, maximumFractionDigits: decimals }
      : Number.isInteger(n)
        ? { maximumFractionDigits: 0 }
        : { maximumFractionDigits: 6 };
  return new Intl.NumberFormat(locale, opts).format(n);
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s]|$)/;

export function formatProjectDate(
  raw: string,
  format: NumberDateFormat,
): string | null {
  const m = raw.trim().match(ISO_DATE);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (!y || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  if (format === "iso") {
    return `${m[1]}-${m[2]}-${m[3]}`;
  }
  if (format === "eu") {
    return `${String(d).padStart(2, "0")}.${String(mo).padStart(2, "0")}.${y}`;
  }
  return `${mo}/${d}/${y}`;
}

export function formatProjectScalar(
  value: unknown,
  opts: ProjectFormatOpts = DEFAULT_PROJECT_FORMAT,
  fieldName?: string,
): string {
  if (value == null || value === "") return "";
  if (typeof value === "boolean") return value ? "True" : "False";
  if (typeof value === "number") {
    if (opts.coordinateDisplay === "dms" && looksLikeCoordinateField(fieldName)) {
      return formatCoordinateValue(value, fieldName, "dms");
    }
    return formatProjectNumber(value, opts.numberDateFormat);
  }
  if (typeof value === "string") {
    const dated = formatProjectDate(value, opts.numberDateFormat);
    if (dated) return dated;
    const num = Number(value);
    if (value.trim() !== "" && Number.isFinite(num) && /^-?\d+(\.\d+)?$/.test(value.trim())) {
      if (opts.coordinateDisplay === "dms" && looksLikeCoordinateField(fieldName)) {
        return formatCoordinateValue(num, fieldName, "dms");
      }
      return formatProjectNumber(num, opts.numberDateFormat);
    }
  }
  return String(value);
}
