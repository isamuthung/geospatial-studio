import { sheetColumnLetter } from "@/lib/sheet-document";
import { parseSheetColumnLetter } from "@/lib/sheet-formulas";

function formatSeriesNumber(n: number, pad: number): string {
  if (!Number.isInteger(n)) {
    return String(Math.round(n * 1000) / 1000);
  }
  if (pad > 1 && n >= 0) return String(n).padStart(pad, "0");
  return String(n);
}

function parseTailNumber(
  raw: string,
): { head: string; n: number; pad: number } | null {
  const m = String(raw).match(/^(.*?)(-?\d+)$/);
  if (!m) return null;
  const digits = m[2]!;
  return {
    head: m[1]!,
    n: Number(digits),
    pad: digits.startsWith("-") ? 0 : digits.length,
  };
}

function arithmeticStep(nums: number[]): number | null {
  if (nums.length < 2) return null;
  const step = nums[1]! - nums[0]!;
  const ok = nums.every(
    (n, i) => i === 0 || Math.abs(n - (nums[0]! + step * i)) < 1e-6,
  );
  return ok ? step : null;
}

/**
 * Continue a fill-handle series.
 * One seed copies. 1,2,3 / A,B,C / "Item 1","Item 2" extend.
 * `dir` -1 fills backward (up / left).
 */
export function continueSheetSeries(
  seed: string[],
  extra: number,
  dir: 1 | -1 = 1,
): string[] {
  if (extra < 1) return [];
  if (!seed.length) return Array.from({ length: extra }, () => "");
  if (seed.length === 1) {
    return Array.from({ length: extra }, () => seed[0]!);
  }

  const nums = seed.map((s) => Number(String(s).replace(/,/g, "").trim()));
  if (nums.every((n) => Number.isFinite(n))) {
    const step = arithmeticStep(nums);
    if (step != null) {
      const origin = dir === 1 ? nums[nums.length - 1]! : nums[0]!;
      return Array.from({ length: extra }, (_, i) =>
        formatSeriesNumber(origin + step * dir * (i + 1), 0),
      );
    }
  }

  const tails = seed.map(parseTailNumber);
  if (tails.every((t): t is NonNullable<typeof t> => t != null)) {
    const head = tails[0]!.head;
    const pad = tails[0]!.pad;
    if (
      tails.every((t) => t.head === head && t.pad === pad) &&
      arithmeticStep(tails.map((t) => t.n)) != null
    ) {
      const step = arithmeticStep(tails.map((t) => t.n))!;
      const origin = dir === 1 ? tails[tails.length - 1]!.n : tails[0]!.n;
      return Array.from({ length: extra }, (_, i) => {
        const n = origin + step * dir * (i + 1);
        return `${head}${formatSeriesNumber(n, pad)}`;
      });
    }
  }

  const letters = seed.map((s) => s.trim().toUpperCase());
  if (letters.every((s) => /^[A-Z]+$/.test(s))) {
    const idxs = letters.map((s) => parseSheetColumnLetter(s));
    if (idxs.every((n): n is number => n != null) && idxs.length >= 2) {
      const step = idxs[1]! - idxs[0]!;
      const origin = dir === 1 ? idxs[idxs.length - 1]! : idxs[0]!;
      return Array.from({ length: extra }, (_, i) =>
        sheetColumnLetter(origin + step * dir * (i + 1)),
      );
    }
  }

  if (dir === -1) {
    const rev = [...seed].reverse();
    return Array.from({ length: extra }, (_, i) => rev[i % rev.length]!);
  }
  return Array.from({ length: extra }, (_, i) => seed[i % seed.length]!);
}
