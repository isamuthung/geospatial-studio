import type { FormulaCall } from "@/lib/sheet-formulas/types";
import type { SheetFormulaScalar } from "@/lib/sheet-formulas/value";
import { asMath, err, isErr, isList } from "@/lib/sheet-formulas/value";

export function needCount(
  call: FormulaCall,
  min: number,
  max: number | null = min,
): SheetFormulaScalar | null {
  if (call.count < min || (max != null && call.count > max)) return err("#VALUE!");
  return null;
}

/** Numbers in the arguments. Blanks are skipped. Other text is 0. Errors stop. */
export function mathList(
  call: FormulaCall,
  from = 0,
  to = call.count,
): number[] | SheetFormulaScalar {
  const nums: number[] = [];
  for (let i = from; i < to; i += 1) {
    const cells = call.cells(i);
    if (!isList(cells)) return cells;
    for (const cell of cells) {
      if (isErr(cell)) return cell;
      if (cell.kind === "blank") continue;
      const n = asMath(cell);
      if (typeof n !== "number") return n;
      nums.push(n);
    }
  }
  return nums;
}

export function parallel(
  lists: SheetFormulaScalar[][],
): SheetFormulaScalar | null {
  const n = lists[0]?.length ?? 0;
  if (lists.some((list) => list.length !== n)) return err("#VALUE!");
  return null;
}
