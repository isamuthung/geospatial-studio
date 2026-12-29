import { criterionError, matchesCriterion } from "@/lib/sheet-formulas/criteria";
import { mathList, needCount, parallel } from "@/lib/sheet-formulas/read";
import { defineFormula } from "@/lib/sheet-formulas/types";
import {
  asInt,
  asMath,
  asStrict,
  err,
  isErr,
  isList,
  num,
  type SheetFormulaScalar,
} from "@/lib/sheet-formulas/value";

function sorted(nums: number[]): number[] {
  return [...nums].sort((a, b) => a - b);
}

function mean(nums: number[]): number {
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

function averageIf(
  range: SheetFormulaScalar[],
  crit: SheetFormulaScalar,
  values: SheetFormulaScalar[],
): SheetFormulaScalar {
  const bad = parallel([range, values]);
  if (bad) return bad;
  const nums: number[] = [];
  for (let i = 0; i < range.length; i += 1) {
    const hit = matchesCriterion(range[i]!, crit);
    const stop = criterionError(hit);
    if (stop) return stop;
    if (!hit) continue;
    const cell = values[i]!;
    if (isErr(cell)) return cell;
    if (cell.kind === "blank") continue;
    const n = asMath(cell);
    if (typeof n !== "number") return n;
    nums.push(n);
  }
  if (!nums.length) return err("#DIV/0!");
  return num(mean(nums));
}

export const STATS_FORMULAS = [
  defineFormula("MEDIAN", "stats", "MEDIAN(A2:A200)", "Middle number. Text counts as 0.", (call) => {
    if (needCount(call, 1, null)) return err("#VALUE!");
    const nums = mathList(call);
    if (!isList(nums)) return nums;
    if (!nums.length) return err("#NUM!");
    const s = sorted(nums);
    const mid = Math.floor(s.length / 2);
    if (s.length % 2) return num(s[mid]!);
    return num((s[mid - 1]! + s[mid]!) / 2);
  }),
  defineFormula(
    "AVERAGEIF",
    "stats",
    'AVERAGEIF(A2:A200, ">10", B2:B200)',
    "Average numbers whose neighbor matches. Text in the average counts as 0.",
    (call) => {
      const bad = needCount(call, 2, 3);
      if (bad) return bad;
      const crit = call.value(1);
      if (isErr(crit)) return crit;
      const range = call.cells(0);
      if (!isList(range)) return range;
      const values = call.cells(call.count === 3 ? 2 : 0);
      if (!isList(values)) return values;
      return averageIf(range, crit, values);
    },
  ),
  defineFormula(
    "AVERAGEIFS",
    "stats",
    'AVERAGEIFS(C2:C200, A2:A200, "sma")',
    "Average numbers that match every condition. Text in the average counts as 0.",
    (call) => {
      if (call.count < 3 || (call.count - 1) % 2 !== 0) return err("#VALUE!");
      const values = call.cells(0);
      if (!isList(values)) return values;
      const ranges: SheetFormulaScalar[][] = [];
      const crits: SheetFormulaScalar[] = [];
      for (let i = 1; i < call.count; i += 2) {
        const range = call.cells(i);
        if (!isList(range)) return range;
        const crit = call.value(i + 1);
        if (isErr(crit)) return crit;
        ranges.push(range);
        crits.push(crit);
      }
      const bad = parallel([values, ...ranges]);
      if (bad) return bad;
      const nums: number[] = [];
      for (let row = 0; row < values.length; row += 1) {
        let ok = true;
        for (let c = 0; c < crits.length; c += 1) {
          const hit = matchesCriterion(ranges[c]![row]!, crits[c]!);
          const stop = criterionError(hit);
          if (stop) return stop;
          if (!hit) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;
        const cell = values[row]!;
        if (isErr(cell)) return cell;
        if (cell.kind === "blank") continue;
        const n = asMath(cell);
        if (typeof n !== "number") return n;
        nums.push(n);
      }
      if (!nums.length) return err("#DIV/0!");
      return num(mean(nums));
    },
  ),
  defineFormula("STDEV", "stats", "STDEV(A2:A200)", "Sample standard deviation. Text counts as 0.", (call) => {
    if (needCount(call, 1, null)) return err("#VALUE!");
    const nums = mathList(call);
    if (!isList(nums)) return nums;
    if (nums.length < 2) return err("#DIV/0!");
    const avg = mean(nums);
    const sq = nums.reduce((a, b) => a + (b - avg) ** 2, 0);
    return num(Math.sqrt(sq / (nums.length - 1)));
  }),
  defineFormula("STDEVP", "stats", "STDEVP(A2:A200)", "Population standard deviation. Text counts as 0.", (call) => {
    if (needCount(call, 1, null)) return err("#VALUE!");
    const nums = mathList(call);
    if (!isList(nums)) return nums;
    if (!nums.length) return err("#DIV/0!");
    const avg = mean(nums);
    const sq = nums.reduce((a, b) => a + (b - avg) ** 2, 0);
    return num(Math.sqrt(sq / nums.length));
  }),
  defineFormula("LARGE", "stats", "LARGE(A2:A200, 1)", "The kth largest number. 1 is the largest. Text counts as 0.", (call) => {
    const bad = needCount(call, 2);
    if (bad) return bad;
    const nums = mathList(call, 0, 1);
    if (!isList(nums)) return nums;
    const k = asInt(call.value(1));
    if (typeof k !== "number") return k;
    if (k < 1 || k > nums.length) return err("#NUM!");
    return num(sorted(nums)[nums.length - k]!);
  }),
  defineFormula("SMALL", "stats", "SMALL(A2:A200, 1)", "The kth smallest number. 1 is the smallest. Text counts as 0.", (call) => {
    const bad = needCount(call, 2);
    if (bad) return bad;
    const nums = mathList(call, 0, 1);
    if (!isList(nums)) return nums;
    const k = asInt(call.value(1));
    if (typeof k !== "number") return k;
    if (k < 1 || k > nums.length) return err("#NUM!");
    return num(sorted(nums)[k - 1]!);
  }),
  defineFormula(
    "RANK",
    "stats",
    "RANK(A2, A2:A200, 0)",
    "Rank of a number. 0 ranks the largest as 1. Any other order ranks the smallest as 1.",
    (call) => {
      const bad = needCount(call, 2, 3);
      if (bad) return bad;
      const value = asMath(call.value(0));
      if (typeof value !== "number") return value;
      const nums = mathList(call, 1, 2);
      if (!isList(nums)) return nums;
      if (!nums.some((n) => n === value)) return err("#N/A");
      const order = call.count === 3 ? asStrict(call.value(2)) : 0;
      if (typeof order !== "number") return order;
      const better = nums.filter((n) => (order === 0 ? n > value : n < value)).length;
      return num(better + 1);
    },
  ),
  defineFormula(
    "PERCENTILE",
    "stats",
    "PERCENTILE(A2:A200, 0.9)",
    "Value at a fraction from 0 to 1, with linear interpolation. Text counts as 0.",
    (call) => {
      const bad = needCount(call, 2);
      if (bad) return bad;
      const nums = mathList(call, 0, 1);
      if (!isList(nums)) return nums;
      if (!nums.length) return err("#NUM!");
      const p = asStrict(call.value(1));
      if (typeof p !== "number") return p;
      if (p < 0 || p > 1) return err("#NUM!");
      const s = sorted(nums);
      const rank = p * (s.length - 1);
      const lo = Math.floor(rank);
      const hi = Math.ceil(rank);
      if (lo === hi) return num(s[lo]!);
      const frac = rank - lo;
      return num(s[lo]! + frac * (s[hi]! - s[lo]!));
    },
  ),
  defineFormula(
    "MODE",
    "stats",
    "MODE(A2:A200)",
    "Most common number. Ties keep the one that appears first. Text counts as 0.",
    (call) => {
      if (needCount(call, 1, null)) return err("#VALUE!");
      const nums = mathList(call);
      if (!isList(nums)) return nums;
      const seen = new Map<number, { count: number; at: number }>();
      nums.forEach((n, at) => {
        const cur = seen.get(n);
        if (cur) cur.count += 1;
        else seen.set(n, { count: 1, at });
      });
      let best: { n: number; count: number; at: number } | null = null;
      for (const [n, info] of seen) {
        if (info.count < 2) continue;
        if (!best || info.count > best.count || (info.count === best.count && info.at < best.at)) {
          best = { n, count: info.count, at: info.at };
        }
      }
      if (!best) return err("#N/A");
      return num(best.n);
    },
  ),
];
