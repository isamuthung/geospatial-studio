/**
 * Apply TableBlock.selectionCriteria when Workflow/Scripts rematerialize
 * table assets per study area.
 */

import type { TableRowSelectionCriteria } from "@/lib/workspace-board";

export type TableRow = Record<string, unknown>;

function compareValues(av: unknown, bv: unknown): number {
  const an = Number(av);
  const bn = Number(bv);
  if (
    av != null &&
    bv != null &&
    av !== "" &&
    bv !== "" &&
    !Number.isNaN(an) &&
    !Number.isNaN(bn)
  ) {
    return an - bn;
  }
  return String(av ?? "").localeCompare(String(bv ?? ""), undefined, {
    numeric: true,
    sensitivity: "base",
  });
}

export function sortTableRows(
  rows: TableRow[],
  sortField: string,
  sortDir: "asc" | "desc" = "asc",
): TableRow[] {
  const next = [...rows];
  next.sort((a, b) => {
    const cmp = compareValues(a[sortField], b[sortField]);
    return sortDir === "asc" ? cmp : -cmp;
  });
  return next;
}

export function projectTableFields(
  rows: TableRow[],
  visibleFields?: string[] | null,
): TableRow[] {
  if (!visibleFields?.length) return rows;
  return rows.map((row) => {
    const slim: TableRow = {};
    for (const f of visibleFields) {
      slim[f] = f in row ? row[f] : "";
    }
    return slim;
  });
}

/**
 * Rematerialize table rows for a study-area FeatureCollection using the
 * same rule the author chose in Attribute Table → Move Row to Workspace.
 */
export function applyTableSelectionCriteria(
  rows: TableRow[],
  criteria?: TableRowSelectionCriteria | null,
  visibleFields?: string[] | null,
): TableRow[] {
  let list = [...rows];

  if (criteria?.mode === "sorted-top" && criteria.sortField) {
    list = sortTableRows(list, criteria.sortField, criteria.sortDir || "desc");
    const take = Math.max(1, criteria.take ?? 1);
    list = list.slice(0, take);
  } else if (criteria?.mode === "manual") {
    if (criteria.sortField) {
      list = sortTableRows(list, criteria.sortField, criteria.sortDir || "asc");
    }
    const idxs = criteria.sourceIndices;
    if (idxs?.length) {
      // Prefer index mapping when the rematerialized set has enough rows;
      // otherwise take the first N (same count as author selection).
      if (list.length > Math.max(...idxs)) {
        list = idxs.map((i) => list[i]).filter(Boolean) as TableRow[];
      } else {
        list = list.slice(0, idxs.length);
      }
    }
  }

  return projectTableFields(list, visibleFields);
}
