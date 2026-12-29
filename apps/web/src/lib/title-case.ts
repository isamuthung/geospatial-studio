/** Title-case for workspace toasts — capitalize words except small ones. */

const SMALL_WORDS = new Set([
  "a",
  "an",
  "the",
  "and",
  "or",
  "but",
  "for",
  "nor",
  "on",
  "at",
  "to",
  "from",
  "by",
  "of",
  "in",
  "with",
  "as",
  "vs",
  "via",
  "into",
  "onto",
  "over",
  "per",
  "than",
  "then",
  "if",
  "so",
  "yet",
]);

/**
 * Capitalize each word; leave small words lowercase unless first/last.
 * Preserves punctuation, numbers, and symbols (e.g. · →).
 */
export function titleCaseWords(input: string): string {
  const s = input.trim();
  if (!s) return s;

  const parts = s.split(/(\s+)/);
  const wordIndexes: number[] = [];
  parts.forEach((p, i) => {
    if (/[A-Za-z]/.test(p)) wordIndexes.push(i);
  });
  if (!wordIndexes.length) return s;

  const first = wordIndexes[0];
  const last = wordIndexes[wordIndexes.length - 1];

  return parts
    .map((part, i) => {
      if (!/[A-Za-z]/.test(part)) return part;
      return part.replace(/[A-Za-z][A-Za-z']*/g, (word) => {
        const lower = word.toLowerCase();
        if (i !== first && i !== last && SMALL_WORDS.has(lower)) return lower;
        return lower.charAt(0).toUpperCase() + lower.slice(1);
      });
    })
    .join("");
}

/** Domain acronyms that should stay fully uppercase in research headings. */
const KEEP_UPPER = new Set([
  "ai",
  "chp",
  "cwsrf",
  "doe",
  "epa",
  "eu",
  "ferc",
  "pdf",
  "srf",
  "uk",
  "us",
  "usda",
  "wwtp",
]);

/** Title-case a section heading; keep common acronyms uppercase. */
export function titleCaseHeading(input: string): string {
  return titleCaseWords(input).replace(/\b([A-Za-z]{2,})\b/g, (word) => {
    if (KEEP_UPPER.has(word.toLowerCase())) return word.toUpperCase();
    return word;
  });
}
