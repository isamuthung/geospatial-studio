import type { SheetFormulaScalar } from "@/lib/sheet-formulas/value";
import { err, isErr, scalarText } from "@/lib/sheet-formulas/value";

export type CivilDate = {
  y: number;
  m: number;
  d: number;
  hh: number;
  mm: number;
  ss: number;
};

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

export function formatDate(dt: CivilDate): string {
  return `${dt.y}-${pad(dt.m)}-${pad(dt.d)}`;
}

export function formatDateTime(dt: CivilDate): string {
  return `${formatDate(dt)} ${pad(dt.hh)}:${pad(dt.mm)}:${pad(dt.ss)}`;
}

function validYmd(y: number, m: number, d: number): CivilDate | null {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return null;
  if (y < 1 || y > 9999 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const check = new Date(Date.UTC(y, m - 1, d));
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() !== m - 1 ||
    check.getUTCDate() !== d
  ) {
    return null;
  }
  return { y, m, d, hh: 0, mm: 0, ss: 0 };
}

/** Rolls extra months and days into a real date. Out-of-range years are `#NUM!`. */
export function dateFromParts(
  y: number,
  m: number,
  d: number,
): CivilDate | SheetFormulaScalar {
  if (![y, m, d].every((n) => Number.isFinite(n))) return err("#NUM!");
  const dt = new Date(Date.UTC(Math.trunc(y), Math.trunc(m) - 1, Math.trunc(d)));
  const year = dt.getUTCFullYear();
  if (year < 1 || year > 9999) return err("#NUM!");
  return {
    y: year,
    m: dt.getUTCMonth() + 1,
    d: dt.getUTCDate(),
    hh: 0,
    mm: 0,
    ss: 0,
  };
}

export function isCivilDate(
  v: CivilDate | SheetFormulaScalar,
): v is CivilDate {
  return !("kind" in v);
}

export function addMonths(dt: CivilDate, months: number): CivilDate | SheetFormulaScalar {
  const m0 = dt.m - 1 + Math.trunc(months);
  const y = dt.y + Math.floor(m0 / 12);
  const m = ((m0 % 12) + 12) % 12;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return dateFromParts(y, m + 1, Math.min(dt.d, last));
}

export function endOfMonth(dt: CivilDate, months: number): CivilDate | SheetFormulaScalar {
  const shifted = addMonths({ ...dt, d: 1 }, months);
  if (!isCivilDate(shifted)) return shifted;
  const last = new Date(Date.UTC(shifted.y, shifted.m, 0)).getUTCDate();
  return { ...shifted, d: last, hh: 0, mm: 0, ss: 0 };
}

function timeOf(raw: string): { hh: number; mm: number; ss: number } | null {
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(raw.trim());
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  const ss = m[3] ? Number(m[3]) : 0;
  if (hh > 23 || mm > 59 || ss > 59) return null;
  return { hh, mm, ss };
}

/** ISO `YYYY-MM-DD` and US `M/D/YYYY`, with an optional time. */
export function parseDateText(raw: string): CivilDate | null {
  const s = raw.trim();
  if (!s) return null;
  let datePart = s;
  let time = { hh: 0, mm: 0, ss: 0 };
  const tSplit = s.match(/^(.+?)[ T](\d{1,2}:\d{2}(?::\d{2})?)$/);
  if (tSplit) {
    const parsed = timeOf(tSplit[2] || "");
    if (!parsed) return null;
    datePart = tSplit[1] || "";
    time = parsed;
  }
  let ymd: CivilDate | null = null;
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(datePart);
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(datePart);
  if (iso) ymd = validYmd(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  else if (us) ymd = validYmd(Number(us[3]), Number(us[1]), Number(us[2]));
  if (!ymd) return null;
  return { ...ymd, ...time };
}

export function dateFromScalar(v: SheetFormulaScalar): CivilDate | SheetFormulaScalar {
  if (isErr(v)) return v;
  const shown = scalarText(v);
  if (typeof shown !== "string") return shown;
  const dt = parseDateText(shown);
  if (!dt) return err("#VALUE!");
  return dt;
}

export function stampNow(d = new Date()): CivilDate {
  return {
    y: d.getFullYear(),
    m: d.getMonth() + 1,
    d: d.getDate(),
    hh: d.getHours(),
    mm: d.getMinutes(),
    ss: d.getSeconds(),
  };
}

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export function formatWith(dt: CivilDate, format: string): string | null {
  if (!/[yYmMdDhHsS]/.test(format)) return null;
  const noon = dt.hh >= 12;
  const hour12 = dt.hh % 12 === 0 ? 12 : dt.hh % 12;
  return format.replace(
    /YYYY|YY|MMMM|MMM|MM|M|DD|D|HH|hh|mm|ss|AM\/PM|A\/P/g,
    (token) => {
      switch (token) {
        case "YYYY":
          return String(dt.y);
        case "YY":
          return pad(dt.y % 100);
        case "MMMM":
          return MONTHS[dt.m - 1] || "";
        case "MMM":
          return (MONTHS[dt.m - 1] || "").slice(0, 3);
        case "MM":
          return pad(dt.m);
        case "M":
          return String(dt.m);
        case "DD":
          return pad(dt.d);
        case "D":
          return String(dt.d);
        case "HH":
          return pad(dt.hh);
        case "hh":
          return pad(hour12);
        case "mm":
          return pad(dt.mm);
        case "ss":
          return pad(dt.ss);
        case "AM/PM":
          return noon ? "PM" : "AM";
        case "A/P":
          return noon ? "P" : "A";
        default:
          return token;
      }
    },
  );
}

export function datedif(
  start: CivilDate,
  end: CivilDate,
  unit: string,
): number | SheetFormulaScalar {
  const s = Date.UTC(start.y, start.m - 1, start.d);
  const e = Date.UTC(end.y, end.m - 1, end.d);
  if (e < s) return err("#NUM!");
  const u = unit.trim().toUpperCase();
  if (u === "D") return Math.round((e - s) / 86400000);
  if (u === "Y") {
    let y = end.y - start.y;
    if (end.m < start.m || (end.m === start.m && end.d < start.d)) y -= 1;
    return y;
  }
  if (u === "M") {
    let m = (end.y - start.y) * 12 + (end.m - start.m);
    if (end.d < start.d) m -= 1;
    return m;
  }
  if (u === "MD") {
    let d = end.d - start.d;
    if (d < 0) d += new Date(Date.UTC(end.y, end.m - 1, 0)).getUTCDate();
    return d;
  }
  if (u === "YM") {
    let m = end.m - start.m;
    if (end.d < start.d) m -= 1;
    if (m < 0) m += 12;
    return m;
  }
  if (u === "YD") {
    const sameYear = Date.UTC(end.y, start.m - 1, start.d);
    const base = e < sameYear ? Date.UTC(end.y - 1, start.m - 1, start.d) : sameYear;
    return Math.round((e - base) / 86400000);
  }
  return err("#NUM!");
}

export function weekdayNumber(
  dt: CivilDate,
  type: number,
): number | SheetFormulaScalar {
  const sun0 = new Date(Date.UTC(dt.y, dt.m - 1, dt.d)).getUTCDay();
  if (type === 1) return sun0 + 1;
  if (type === 2) return sun0 === 0 ? 7 : sun0;
  if (type === 3) return sun0 === 0 ? 6 : sun0 - 1;
  return err("#NUM!");
}
