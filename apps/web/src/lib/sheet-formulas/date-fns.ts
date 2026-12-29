import {
  addMonths,
  dateFromParts,
  dateFromScalar,
  datedif,
  endOfMonth,
  formatDate,
  formatDateTime,
  isCivilDate,
  stampNow,
  weekdayNumber,
} from "@/lib/sheet-formulas/dates";
import { needCount } from "@/lib/sheet-formulas/read";
import { defineFormula } from "@/lib/sheet-formulas/types";
import { asInt, num, scalarText, text } from "@/lib/sheet-formulas/value";

export const DATE_FORMULAS = [
  defineFormula("DATE", "dates", "DATE(2024, 3, 1)", "Build a date as YYYY-MM-DD. Extra months and days roll forward.", (call) => {
    const bad = needCount(call, 3);
    if (bad) return bad;
    const y = asInt(call.value(0));
    if (typeof y !== "number") return y;
    const m = asInt(call.value(1));
    if (typeof m !== "number") return m;
    const d = asInt(call.value(2));
    if (typeof d !== "number") return d;
    const dt = dateFromParts(y, m, d);
    if (!isCivilDate(dt)) return dt;
    return text(formatDate(dt));
  }),
  defineFormula("DATEVALUE", "dates", 'DATEVALUE("3/1/2024")', "Read a date and show it as YYYY-MM-DD.", (call) => {
    const bad = needCount(call, 1);
    if (bad) return bad;
    const dt = dateFromScalar(call.value(0));
    if (!isCivilDate(dt)) return dt;
    return text(formatDate(dt));
  }),
  defineFormula("TODAY", "dates", "TODAY()", "Today's date as YYYY-MM-DD.", (call) => {
    const bad = needCount(call, 0);
    if (bad) return bad;
    return text(formatDate(stampNow()));
  }),
  defineFormula("NOW", "dates", "NOW()", "The current date and time as YYYY-MM-DD HH:MM:SS.", (call) => {
    const bad = needCount(call, 0);
    if (bad) return bad;
    return text(formatDateTime(stampNow()));
  }),
  defineFormula("YEAR", "dates", "YEAR(A2)", "The year of a YYYY-MM-DD date.", (call) => {
    const bad = needCount(call, 1);
    if (bad) return bad;
    const dt = dateFromScalar(call.value(0));
    if (!isCivilDate(dt)) return dt;
    return num(dt.y);
  }),
  defineFormula("MONTH", "dates", "MONTH(A2)", "The month of a YYYY-MM-DD date, from 1 to 12.", (call) => {
    const bad = needCount(call, 1);
    if (bad) return bad;
    const dt = dateFromScalar(call.value(0));
    if (!isCivilDate(dt)) return dt;
    return num(dt.m);
  }),
  defineFormula("DAY", "dates", "DAY(A2)", "The day of the month.", (call) => {
    const bad = needCount(call, 1);
    if (bad) return bad;
    const dt = dateFromScalar(call.value(0));
    if (!isCivilDate(dt)) return dt;
    return num(dt.d);
  }),
  defineFormula(
    "WEEKDAY",
    "dates",
    "WEEKDAY(A2, 1)",
    "Day of the week. 1 is Sunday–Saturday as 1–7. 2 is Monday–Sunday as 1–7. 3 is Monday–Sunday as 0–6.",
    (call) => {
      const bad = needCount(call, 1, 2);
      if (bad) return bad;
      const dt = dateFromScalar(call.value(0));
      if (!isCivilDate(dt)) return dt;
      const type = call.count === 2 ? asInt(call.value(1)) : 1;
      if (typeof type !== "number") return type;
      const n = weekdayNumber(dt, type);
      if (typeof n !== "number") return n;
      return num(n);
    },
  ),
  defineFormula("DAYS", "dates", "DAYS(B2, A2)", "How many days from the second date to the first.", (call) => {
    const bad = needCount(call, 2);
    if (bad) return bad;
    const end = dateFromScalar(call.value(0));
    if (!isCivilDate(end)) return end;
    const start = dateFromScalar(call.value(1));
    if (!isCivilDate(start)) return start;
    const e = Date.UTC(end.y, end.m - 1, end.d);
    const s = Date.UTC(start.y, start.m - 1, start.d);
    return num(Math.round((e - s) / 86400000));
  }),
  defineFormula(
    "DATEDIF",
    "dates",
    'DATEDIF(A2, B2, "M")',
    'Complete years, months, or days. Units are Y, M, D, YM, MD, and YD.',
    (call) => {
      const bad = needCount(call, 3);
      if (bad) return bad;
      const start = dateFromScalar(call.value(0));
      if (!isCivilDate(start)) return start;
      const end = dateFromScalar(call.value(1));
      if (!isCivilDate(end)) return end;
      const unit = scalarText(call.value(2));
      if (typeof unit !== "string") return unit;
      const n = datedif(start, end, unit);
      if (typeof n !== "number") return n;
      return num(n);
    },
  ),
  defineFormula("EDATE", "dates", "EDATE(A2, 3)", "The date a number of months away, as YYYY-MM-DD.", (call) => {
    const bad = needCount(call, 2);
    if (bad) return bad;
    const dt = dateFromScalar(call.value(0));
    if (!isCivilDate(dt)) return dt;
    const months = asInt(call.value(1));
    if (typeof months !== "number") return months;
    const next = addMonths(dt, months);
    if (!isCivilDate(next)) return next;
    return text(formatDate(next));
  }),
  defineFormula("EOMONTH", "dates", "EOMONTH(A2, 0)", "The last day of a month, as YYYY-MM-DD.", (call) => {
    const bad = needCount(call, 2);
    if (bad) return bad;
    const dt = dateFromScalar(call.value(0));
    if (!isCivilDate(dt)) return dt;
    const months = asInt(call.value(1));
    if (typeof months !== "number") return months;
    const next = endOfMonth(dt, months);
    if (!isCivilDate(next)) return next;
    return text(formatDate(next));
  }),
];
