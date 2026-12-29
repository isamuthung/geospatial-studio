import { maxOf, minOf } from "@/lib/array-stats";
import { criterionError, matchesCriterion } from "@/lib/sheet-formulas/criteria";
import { mathList, needCount, parallel } from "@/lib/sheet-formulas/read";
import { defineFormula, type FormulaCall } from "@/lib/sheet-formulas/types";
import {
  asInt,
  asMath,
  asStrict,
  err,
  isErr,
  isList,
  num,
  roundHalfAway,
  scaleDigits,
  type SheetFormulaScalar,
} from "@/lib/sheet-formulas/value";

function listOrStop(cells: SheetFormulaScalar[] | SheetFormulaScalar): SheetFormulaScalar[] | SheetFormulaScalar {
  return cells;
}

function roundDir(value: number, digits: number, dir: 1 | -1): SheetFormulaScalar {
  const scale = scaleDigits(digits);
  if (typeof scale !== "number") return scale;
  const shifted = value * scale;
  const sign = shifted < 0 || Object.is(shifted, -0) ? -1 : 1;
  const abs = Math.abs(shifted);
  const mag = dir > 0 ? Math.ceil(abs - 1e-10) : Math.floor(abs + 1e-10);
  return num((sign * mag) / scale);
}

function stepMultiple(value: number, factor: number, up: boolean): SheetFormulaScalar {
  if (factor === 0) return num(0);
  const step = Math.abs(factor);
  const quot = value / step;
  const mag = up ? Math.ceil(quot - 1e-10) : Math.floor(quot + 1e-10);
  return num(mag * step);
}

function sumif(
  call: FormulaCall,
  rangeIndex: number,
  critIndex: number,
  sumIndex: number,
): SheetFormulaScalar {
  const crit = call.value(critIndex);
  if (isErr(crit)) return crit;
  const range = listOrStop(call.cells(rangeIndex));
  const sum = listOrStop(call.cells(sumIndex));
  if (!isList(range)) return range;
  if (!isList(sum)) return sum;
  const bad = parallel([range, sum]);
  if (bad) return bad;
  let total = 0;
  for (let i = 0; i < range.length; i += 1) {
    const hit = matchesCriterion(range[i]!, crit);
    const stop = criterionError(hit);
    if (stop) return stop;
    if (!hit) continue;
    const cell = sum[i]!;
    if (isErr(cell)) return cell;
    if (cell.kind === "blank") continue;
    const n = asMath(cell);
    if (typeof n !== "number") return n;
    total += n;
  }
  return num(total);
}

export const MATH_FORMULAS = [
  defineFormula("SUM", "math", "SUM(A2:A200)", "Add numbers. Text counts as 0.", (call) => {
    if (needCount(call, 1, null)) return err("#VALUE!");
    const nums = mathList(call);
    if (!isList(nums)) return nums;
    return num(nums.reduce((a, b) => a + b, 0));
  }),
  defineFormula(
    "SUMIF",
    "math",
    'SUMIF(A2:A200, ">10", B2:B200)',
    "Add numbers whose neighbor matches a condition. Text in the total counts as 0.",
    (call) => {
      const bad = needCount(call, 2, 3);
      if (bad) return bad;
      const sumAt = call.count === 3 ? 2 : 0;
      return sumif(call, 0, 1, sumAt);
    },
  ),
  defineFormula(
    "SUMIFS",
    "math",
    'SUMIFS(C2:C200, A2:A200, "sma", B2:B200, ">10")',
    "Add numbers that match every condition. Text in the total counts as 0.",
    (call) => {
      if (call.count < 3 || (call.count - 1) % 2 !== 0) return err("#VALUE!");
      const sum = listOrStop(call.cells(0));
      if (!isList(sum)) return sum;
      const ranges: SheetFormulaScalar[][] = [sum];
      const crits: SheetFormulaScalar[] = [];
      for (let i = 1; i < call.count; i += 2) {
        const range = listOrStop(call.cells(i));
        if (!isList(range)) return range;
        const crit = call.value(i + 1);
        if (isErr(crit)) return crit;
        ranges.push(range);
        crits.push(crit);
      }
      const bad = parallel(ranges);
      if (bad) return bad;
      let total = 0;
      for (let row = 0; row < sum.length; row += 1) {
        let ok = true;
        for (let c = 0; c < crits.length; c += 1) {
          const hit = matchesCriterion(ranges[c + 1]![row]!, crits[c]!);
          const stop = criterionError(hit);
          if (stop) return stop;
          if (!hit) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;
        const cell = sum[row]!;
        if (isErr(cell)) return cell;
        if (cell.kind === "blank") continue;
        const n = asMath(cell);
        if (typeof n !== "number") return n;
        total += n;
      }
      return num(total);
    },
  ),
  defineFormula(
    "SUMPRODUCT",
    "math",
    "SUMPRODUCT(A2:A10, B2:B10)",
    "Multiply rows together, then add those products. Text counts as 0.",
    (call) => {
      if (needCount(call, 1, null)) return err("#VALUE!");
      const lists: number[][] = [];
      let width = -1;
      for (let i = 0; i < call.count; i += 1) {
        const cells = listOrStop(call.cells(i));
        if (!isList(cells)) return cells;
        const nums: number[] = [];
        for (const cell of cells) {
          if (isErr(cell)) return cell;
          const n = cell.kind === "blank" ? 0 : asMath(cell);
          if (typeof n !== "number") return n;
          nums.push(n);
        }
        if (width < 0) width = nums.length;
        else if (nums.length !== width) return err("#VALUE!");
        lists.push(nums);
      }
      let total = 0;
      for (let i = 0; i < width; i += 1) {
        let prod = 1;
        for (const list of lists) prod *= list[i]!;
        total += prod;
      }
      return num(total);
    },
  ),
  defineFormula("PRODUCT", "math", "PRODUCT(A2:A10)", "Multiply numbers. Text counts as 0.", (call) => {
    if (needCount(call, 1, null)) return err("#VALUE!");
    const nums = mathList(call);
    if (!isList(nums)) return nums;
    if (!nums.length) return num(0);
    return num(nums.reduce((a, b) => a * b, 1));
  }),
  defineFormula("ROUND", "math", "ROUND(A2, 2)", "Round to a fixed number of decimals.", (call) => {
    const bad = needCount(call, 2);
    if (bad) return bad;
    const n = asMath(call.value(0));
    if (typeof n !== "number") return n;
    const d = asInt(call.value(1));
    if (typeof d !== "number") return d;
    const scale = scaleDigits(d);
    if (typeof scale !== "number") return scale;
    return num(roundHalfAway(n, d));
  }),
  defineFormula("ROUNDUP", "math", "ROUNDUP(A2, 2)", "Round away from zero.", (call) => {
    const bad = needCount(call, 1, 2);
    if (bad) return bad;
    const n = asMath(call.value(0));
    if (typeof n !== "number") return n;
    const d = call.count === 2 ? asInt(call.value(1)) : 0;
    if (typeof d !== "number") return d;
    return roundDir(n, d, 1);
  }),
  defineFormula("ROUNDDOWN", "math", "ROUNDDOWN(A2, 2)", "Round toward zero.", (call) => {
    const bad = needCount(call, 1, 2);
    if (bad) return bad;
    const n = asMath(call.value(0));
    if (typeof n !== "number") return n;
    const d = call.count === 2 ? asInt(call.value(1)) : 0;
    if (typeof d !== "number") return d;
    return roundDir(n, d, -1);
  }),
  defineFormula("INT", "math", "INT(A2)", "Round down to the previous integer.", (call) => {
    const bad = needCount(call, 1);
    if (bad) return bad;
    const n = asMath(call.value(0));
    if (typeof n !== "number") return n;
    return num(Math.floor(n));
  }),
  defineFormula("TRUNC", "math", "TRUNC(A2, 2)", "Drop extra decimals, toward zero.", (call) => {
    const bad = needCount(call, 1, 2);
    if (bad) return bad;
    const n = asMath(call.value(0));
    if (typeof n !== "number") return n;
    const d = call.count === 2 ? asInt(call.value(1)) : 0;
    if (typeof d !== "number") return d;
    return roundDir(n, d, -1);
  }),
  defineFormula("MOD", "math", "MOD(A2, 3)", "Remainder. The sign follows the divisor.", (call) => {
    const bad = needCount(call, 2);
    if (bad) return bad;
    const n = asMath(call.value(0));
    if (typeof n !== "number") return n;
    const d = asMath(call.value(1));
    if (typeof d !== "number") return d;
    if (d === 0) return err("#DIV/0!");
    return num(n - d * Math.floor(n / d));
  }),
  defineFormula("POWER", "math", "POWER(A2, 2)", "Raise a number to a power.", (call) => {
    const bad = needCount(call, 2);
    if (bad) return bad;
    const base = asMath(call.value(0));
    if (typeof base !== "number") return base;
    const exp = asMath(call.value(1));
    if (typeof exp !== "number") return exp;
    if (base === 0 && exp === 0) return err("#NUM!");
    if (base < 0 && !Number.isInteger(exp)) return err("#NUM!");
    return num(base ** exp);
  }),
  defineFormula("SQRT", "math", "SQRT(A2)", "Square root.", (call) => {
    const bad = needCount(call, 1);
    if (bad) return bad;
    const n = asMath(call.value(0));
    if (typeof n !== "number") return n;
    if (n < 0) return err("#NUM!");
    return num(Math.sqrt(n));
  }),
  defineFormula("SIGN", "math", "SIGN(A2)", "1, 0, or -1.", (call) => {
    const bad = needCount(call, 1);
    if (bad) return bad;
    const n = asMath(call.value(0));
    if (typeof n !== "number") return n;
    return num(n === 0 ? 0 : n > 0 ? 1 : -1);
  }),
  defineFormula(
    "CEILING",
    "math",
    "CEILING(A2, 0.5)",
    "Round up to the next multiple. The step defaults to 1.",
    (call) => {
      const bad = needCount(call, 1, 2);
      if (bad) return bad;
      const n = asMath(call.value(0));
      if (typeof n !== "number") return n;
      const step = call.count === 2 ? asStrict(call.value(1)) : 1;
      if (typeof step !== "number") return step;
      return stepMultiple(n, step, true);
    },
  ),
  defineFormula(
    "FLOOR",
    "math",
    "FLOOR(A2, 0.5)",
    "Round down to the previous multiple. The step defaults to 1.",
    (call) => {
      const bad = needCount(call, 1, 2);
      if (bad) return bad;
      const n = asMath(call.value(0));
      if (typeof n !== "number") return n;
      const step = call.count === 2 ? asStrict(call.value(1)) : 1;
      if (typeof step !== "number") return step;
      return stepMultiple(n, step, false);
    },
  ),
  defineFormula("QUOTIENT", "math", "QUOTIENT(A2, B2)", "Divide and keep the integer, toward zero.", (call) => {
    const bad = needCount(call, 2);
    if (bad) return bad;
    const n = asMath(call.value(0));
    if (typeof n !== "number") return n;
    const d = asMath(call.value(1));
    if (typeof d !== "number") return d;
    if (d === 0) return err("#DIV/0!");
    return num(Math.trunc(n / d));
  }),
  defineFormula("LOG", "math", "LOG(A2, 10)", "Logarithm. The base defaults to 10.", (call) => {
    const bad = needCount(call, 1, 2);
    if (bad) return bad;
    const n = asMath(call.value(0));
    if (typeof n !== "number") return n;
    const base = call.count === 2 ? asStrict(call.value(1)) : 10;
    if (typeof base !== "number") return base;
    if (n <= 0 || base <= 0 || base === 1) return err("#NUM!");
    return num(Math.log(n) / Math.log(base));
  }),
  defineFormula("LOG10", "math", "LOG10(A2)", "Logarithm, base 10.", (call) => {
    const bad = needCount(call, 1);
    if (bad) return bad;
    const n = asMath(call.value(0));
    if (typeof n !== "number") return n;
    if (n <= 0) return err("#NUM!");
    return num(Math.log10(n));
  }),
  defineFormula("LN", "math", "LN(A2)", "Natural logarithm.", (call) => {
    const bad = needCount(call, 1);
    if (bad) return bad;
    const n = asMath(call.value(0));
    if (typeof n !== "number") return n;
    if (n <= 0) return err("#NUM!");
    return num(Math.log(n));
  }),
  defineFormula("EXP", "math", "EXP(A2)", "e raised to a power.", (call) => {
    const bad = needCount(call, 1);
    if (bad) return bad;
    const n = asMath(call.value(0));
    if (typeof n !== "number") return n;
    return num(Math.exp(n));
  }),
  defineFormula("ABS", "math", "ABS(A2)", "Distance from zero.", (call) => {
    const bad = needCount(call, 1);
    if (bad) return bad;
    const n = asMath(call.value(0));
    if (typeof n !== "number") return n;
    return num(Math.abs(n));
  }),
  defineFormula("MIN", "math", "MIN(A2:A200)", "Smallest number. Text counts as 0.", (call) => {
    if (needCount(call, 1, null)) return err("#VALUE!");
    const nums = mathList(call);
    if (!isList(nums)) return nums;
    if (!nums.length) return num(0);
    return num(minOf(nums));
  }),
  defineFormula("MAX", "math", "MAX(A2:A200)", "Largest number. Text counts as 0.", (call) => {
    if (needCount(call, 1, null)) return err("#VALUE!");
    const nums = mathList(call);
    if (!isList(nums)) return nums;
    if (!nums.length) return num(0);
    return num(maxOf(nums));
  }),
  defineFormula(
    "AVERAGE",
    "math",
    "AVERAGE(A2:A200)",
    "Mean of the numbers. Text counts as 0. A three-argument form still averages matches on another sheet.",
    (call) => {
      if (needCount(call, 1, null)) return err("#VALUE!");
      const nums = mathList(call);
      if (!isList(nums)) return nums;
      if (!nums.length) return err("#DIV/0!");
      return num(nums.reduce((a, b) => a + b, 0) / nums.length);
    },
    ["AVG"],
  ),
];
