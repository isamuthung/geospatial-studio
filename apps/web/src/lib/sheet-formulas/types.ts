import type { SheetFormulaScalar } from "@/lib/sheet-formulas/value";

/**
 * One cell function. Add a name here and it shows up in autocomplete,
 * Help → Functions, and the calculator. Evaluators receive a `FormulaCall`;
 * they do not walk the parser.
 */
export type SheetFormulaCategory =
  | "math"
  | "stats"
  | "counts"
  | "logic"
  | "text"
  | "dates"
  | "lookup"
  | "checks";

export const SHEET_FORMULA_CATEGORIES: {
  id: SheetFormulaCategory;
  label: string;
}[] = [
  { id: "math", label: "Math" },
  { id: "stats", label: "Stats" },
  { id: "counts", label: "Counts" },
  { id: "logic", label: "Logic" },
  { id: "text", label: "Text" },
  { id: "dates", label: "Dates" },
  { id: "lookup", label: "Lookup" },
  { id: "checks", label: "Checks" },
];

export type FormulaRef = {
  sheet: string | null;
  rLo: number;
  rHi: number;
  cLo: number;
  cHi: number;
  rows: number;
  cols: number;
};

export type FormulaCall = {
  count: number;
  /** One value. A multi-cell range is `#VALUE!`. */
  value: (index: number) => SheetFormulaScalar;
  /** Row-major cells. A scalar argument is a one-cell list. */
  cells: (index: number) => SheetFormulaScalar[] | SheetFormulaScalar;
  /** Rows of cells. A scalar argument is a 1×1 grid. */
  grid: (index: number) => SheetFormulaScalar[][] | SheetFormulaScalar;
  /** A reference argument. Null when the argument is an expression. An error when the sheet is missing. */
  ref: (index: number) => FormulaRef | SheetFormulaScalar | null;
  /** The cell being calculated, when there is one. */
  here: { col: number; row: number } | null;
  isFormula: (col: number, row: number, sheet?: string | null) => boolean;
};

export type SheetFormulaDef = {
  name: string;
  aliases?: string[];
  category: SheetFormulaCategory;
  signature: string;
  hint: string;
  eval: (call: FormulaCall) => SheetFormulaScalar;
};

export function defineFormula(
  name: string,
  category: SheetFormulaCategory,
  signature: string,
  hint: string,
  evalFn: (call: FormulaCall) => SheetFormulaScalar,
  aliases?: string[],
): SheetFormulaDef {
  return { name, category, signature, hint, eval: evalFn, aliases };
}
