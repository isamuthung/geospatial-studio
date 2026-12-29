/** What a Sheets job is allowed to operate on. */

export type SheetSelectionKind = "none" | "sheet" | "columns" | "rows" | "cells";

export type SheetSelectionCell = { rowId: string; fieldId: string };

export type SheetSelectionTarget = {
  kind: SheetSelectionKind;
  /** "Column B", "Rows 2, 5", "B2:D8", "Whole sheet". */
  label: string;
  fieldIds: string[];
  rowIds: string[];
  /** Cell picks and ranges, in sheet order (row, then column). */
  cells?: SheetSelectionCell[];
};

export type SheetStatColumn = {
  id: string;
  letter: string;
  name: string;
  pad: boolean;
};

export type SheetStatRow = {
  id: string;
  number: number;
  title: boolean;
  pad: boolean;
};

/** Painted sheet order. Letters and row numbers match the grid. */
export type SheetStatAxes = {
  columns: SheetStatColumn[];
  /** Rows painted on the sheet, including the header and empty rows. */
  rows: SheetStatRow[];
  /** Loaded data rows in the current sort and filter. Numbers match that order. */
  dataRows: { id: string; number: number }[];
  valueAt: (rowId: string, fieldId: string) => unknown;
};

export const EMPTY_SHEET_SELECTION: SheetSelectionTarget = {
  kind: "none",
  label: "Nothing selected",
  fieldIds: [],
  rowIds: [],
};
