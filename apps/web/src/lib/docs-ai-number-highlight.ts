/**
 * Highlight typed numbers in Bundle prose (digit figures + written number words).
 * Whole-word only — never match "ten" inside "maintenance".
 * Marks wrap only the number token (no surrounding spaces) to avoid layout shift.
 */

const WRITTEN_NUMBERS = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
  "twenty",
  "thirty",
  "forty",
  "fifty",
  "sixty",
  "seventy",
  "eighty",
  "ninety",
  "hundred",
  "thousand",
  "million",
  "billion",
  "trillion",
] as const;

/** twenty-one … ninety-nine style compounds from the hard list. */
const WRITTEN_COMPOUND =
  "(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)" +
  "-(?:one|two|three|four|five|six|seven|eight|nine)";

const WRITTEN_SIMPLE = WRITTEN_NUMBERS.join("|");

/** Digit figures: 1,200 / 4.2 / $98 — token only, no units or hedges. */
const DIGIT_NUMBER =
  "\\$?\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|" + // 1,200 or 1,200.5
  "\\$?\\d+(?:\\.\\d+)?"; // 98 or 4.2

/**
 * Word-bounded typed numbers only.
 * `(?<![A-Za-z])` / `(?![A-Za-z])` avoids mid-word hits when \\b is weak on $.
 */
export const BUNDLE_NUMBER_HIGHLIGHT_RE = new RegExp(
  `(?<![A-Za-z0-9])(?:${WRITTEN_COMPOUND}|${WRITTEN_SIMPLE}|${DIGIT_NUMBER})(?![A-Za-z0-9])`,
  "gi",
);

export type NumberHighlightPart =
  | { type: "text"; value: string }
  | { type: "mark"; value: string };

/** Split plain text into normal vs highlighted number spans. */
export function splitNumberHighlights(text: string): NumberHighlightPart[] {
  if (!text) return [];
  const parts: NumberHighlightPart[] = [];
  const re = new RegExp(
    BUNDLE_NUMBER_HIGHLIGHT_RE.source,
    BUNDLE_NUMBER_HIGHLIGHT_RE.flags,
  );
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const start = m.index;
    const value = m[0];
    if (!value) {
      re.lastIndex += 1;
      continue;
    }
    if (start > last) {
      parts.push({ type: "text", value: text.slice(last, start) });
    }
    parts.push({ type: "mark", value });
    last = start + value.length;
  }
  if (last < text.length) {
    parts.push({ type: "text", value: text.slice(last) });
  }
  return parts.length ? parts : [{ type: "text", value: text }];
}
