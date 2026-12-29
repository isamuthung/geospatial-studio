import { CHECK_FORMULAS } from "@/lib/sheet-formulas/checks";
import { COUNT_FORMULAS } from "@/lib/sheet-formulas/counts";
import { DATE_FORMULAS } from "@/lib/sheet-formulas/date-fns";
import { LOGIC_FORMULAS } from "@/lib/sheet-formulas/logic";
import { LOOKUP_FORMULAS } from "@/lib/sheet-formulas/lookup";
import { MATH_FORMULAS } from "@/lib/sheet-formulas/math";
import { STATS_FORMULAS } from "@/lib/sheet-formulas/stats";
import { TEXT_FORMULAS } from "@/lib/sheet-formulas/text";
import {
  SHEET_FORMULA_CATEGORIES,
  type SheetFormulaCategory,
  type SheetFormulaDef,
} from "@/lib/sheet-formulas/types";

/**
 * Every cell function. Autocomplete, Help → Functions, and the calculator
 * read this list. To add or change one, edit its entry in the category file.
 * `asMath` in value.ts is the only place text becomes 0.
 * Dates are `YYYY-MM-DD` text. Cross-sheet LOOKUP / FIRST / JOIN stay in
 * sheet-formulas.ts and are not repeated here.
 */
export const SHEET_FORMULAS: SheetFormulaDef[] = [
  ...MATH_FORMULAS,
  ...STATS_FORMULAS,
  ...COUNT_FORMULAS,
  ...LOGIC_FORMULAS,
  ...TEXT_FORMULAS,
  ...DATE_FORMULAS,
  ...LOOKUP_FORMULAS,
  ...CHECK_FORMULAS,
];

const BY_NAME = new Map<string, SheetFormulaDef>();
for (const def of SHEET_FORMULAS) {
  BY_NAME.set(def.name, def);
  for (const alias of def.aliases || []) BY_NAME.set(alias.toUpperCase(), def);
}

export function sheetFormulaByName(name: string): SheetFormulaDef | null {
  return BY_NAME.get(name.trim().toUpperCase()) || null;
}

export function sheetFormulasIn(category: SheetFormulaCategory): SheetFormulaDef[] {
  return SHEET_FORMULAS.filter((def) => def.category === category);
}

export { SHEET_FORMULA_CATEGORIES };
