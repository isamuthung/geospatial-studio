/**
 * Basic Analysis → Open in Sheets workbook layouts.
 *
 * Each tool registers the sheets it wants. Every sheet shares one column
 * schema (union of inputs). Sheets differ only by which result rows they
 * show. Add a layout here when a new analysis tool needs its own tabs.
 */

export type AnalysisResultSheetRole = "matched" | "only_a" | "only_b";

export type AnalysisResultSheetSpec = {
  name: string;
  /** Omit for the full union (Results). */
  matchRole?: AnalysisResultSheetRole;
};

export type AnalysisResultWorkbookLayout = {
  tool: string;
  /** One output schema copied across every result sheet. */
  schemaScope: "workbook";
  sheets: AnalysisResultSheetSpec[];
};

const LAYOUTS: Record<string, AnalysisResultWorkbookLayout> = {
  match_within_distance: {
    tool: "match_within_distance",
    schemaScope: "workbook",
    sheets: [
      { name: "Results" },
      { name: "Matched", matchRole: "matched" },
      { name: "Just A", matchRole: "only_a" },
      { name: "Just B", matchRole: "only_b" },
    ],
  },
};

/** Fallback: one Results sheet until a tool registers a custom layout. */
const DEFAULT_LAYOUT: AnalysisResultWorkbookLayout = {
  tool: "analysis",
  schemaScope: "workbook",
  sheets: [{ name: "Results" }],
};

export function analysisResultWorkbookLayout(
  tool: string | null | undefined,
): AnalysisResultWorkbookLayout {
  const key = String(tool || "").trim();
  return (key && LAYOUTS[key]) || { ...DEFAULT_LAYOUT, tool: key || "analysis" };
}
