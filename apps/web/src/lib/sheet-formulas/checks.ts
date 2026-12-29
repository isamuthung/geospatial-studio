import { needCount } from "@/lib/sheet-formulas/read";
import { defineFormula } from "@/lib/sheet-formulas/types";
import { bool, err, isErr, type SheetFormulaScalar } from "@/lib/sheet-formulas/value";

function one(call: { value: (i: number) => SheetFormulaScalar }): SheetFormulaScalar {
  return call.value(0);
}

export const CHECK_FORMULAS = [
  defineFormula("ISBLANK", "checks", "ISBLANK(A2)", "True when the cell is empty.", (call) => {
    const bad = needCount(call, 1);
    if (bad) return bad;
    const v = one(call);
    if (isErr(v)) return bool(false);
    return bool(v.kind === "blank" || (v.kind === "text" && v.value === ""));
  }),
  defineFormula("ISNUMBER", "checks", "ISNUMBER(A2)", "True when the cell is a number.", (call) => {
    const bad = needCount(call, 1);
    if (bad) return bad;
    const v = one(call);
    return bool(!isErr(v) && v.kind === "number");
  }),
  defineFormula("ISTEXT", "checks", "ISTEXT(A2)", "True when the cell is text.", (call) => {
    const bad = needCount(call, 1);
    if (bad) return bad;
    const v = one(call);
    return bool(!isErr(v) && v.kind === "text");
  }),
  defineFormula("ISERROR", "checks", "ISERROR(A2)", "True when the cell is any error.", (call) => {
    const bad = needCount(call, 1);
    if (bad) return bad;
    return bool(isErr(one(call)));
  }),
  defineFormula("ISNA", "checks", "ISNA(A2)", "True when the cell is #N/A.", (call) => {
    const bad = needCount(call, 1);
    if (bad) return bad;
    const v = one(call);
    return bool(isErr(v) && v.value === "#N/A");
  }),
  defineFormula("ISFORMULA", "checks", "ISFORMULA(A2)", "True when the cell contains a formula.", (call) => {
    const bad = needCount(call, 1);
    if (bad) return bad;
    const ref = call.ref(0);
    if (ref == null || "kind" in ref) return bool(false);
    if (ref.rows !== 1 || ref.cols !== 1) return err("#VALUE!");
    return bool(call.isFormula(ref.cLo, ref.rLo, ref.sheet));
  }),
];
