/**
 * Build Bundle folder trees for Research Collect (one folder per entry).
 * Used by Dataset AI → Collect Bundles and later Assisted Collect.
 */

import {
  newLibraryFolderId,
  type LibraryFolder,
} from "@/lib/library-folders";
import type { ResearchCorpus, ResearchEntry } from "@/lib/research-ai/types";

const LABEL_KEYS = [
  "name",
  "facility",
  "facility_name",
  "plant",
  "plant_name",
  "title",
  "label",
  "site",
  "site_name",
  "query",
];

function newId(prefix: string): string {
  if (typeof crypto !== "undefined" && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `${prefix}-${Math.random().toString(16).slice(2, 10)}`;
}

/** Pick a human label for a CSV/Dataset AI row (primary / query field). */
export function entryLabelFromRow(
  row: Record<string, string>,
  columns: string[],
  index: number,
): string {
  const lower = new Map(
    columns.map((c) => [c.toLowerCase().replace(/\s+/g, "_"), c]),
  );
  for (const key of LABEL_KEYS) {
    const col = lower.get(key);
    if (!col) continue;
    const v = (row[col] || "").trim();
    if (v) return v.slice(0, 80);
  }
  for (const col of columns) {
    const v = (row[col] || "").trim();
    if (v) return v.slice(0, 80);
  }
  return `Entry ${index + 1}`;
}

export type CorpusFolderBuild = {
  corpus: ResearchCorpus;
  /** Parent + entry folders to merge into libraryFolders. */
  folders: LibraryFolder[];
  parentFolderId: string;
};

/**
 * One parent folder + one child folder per row (empty Bundles until Collect).
 * Folders carry stable entryId/corpusId so rename does not break the link.
 */
export function buildCorpusFolderTree(opts: {
  title: string;
  columns: string[];
  rows: Record<string, string>[];
  /** Cap folder creation (safety); full row count still stored on corpus. */
  maxFolders?: number;
}): CorpusFolderBuild {
  const title = opts.title.trim() || "Dataset";
  const corpusId = newId("rc");
  const parentFolderId = newLibraryFolderId();
  const parentName = title.slice(0, 120);
  const max = Math.max(1, opts.maxFolders ?? 500);
  const slice = opts.rows.slice(0, max);

  const folders: LibraryFolder[] = [
    {
      id: parentFolderId,
      name: parentName,
      kind: "bundle",
      parentId: null,
      entryId: null,
      corpusId,
    },
  ];

  const entries: ResearchEntry[] = [];
  for (let i = 0; i < slice.length; i++) {
    const row = slice[i]!;
    const label = entryLabelFromRow(row, opts.columns, i);
    const entryId = newId("re");
    const folderId = newLibraryFolderId();
    folders.push({
      id: folderId,
      name: label,
      kind: "bundle",
      parentId: parentFolderId,
      entryId,
      corpusId,
    });
    const fields: Record<string, string> = {};
    for (const col of opts.columns) {
      fields[col] = row[col] ?? "";
    }
    entries.push({
      id: entryId,
      label,
      folderId,
      fields,
    });
  }

  return {
    parentFolderId,
    folders,
    corpus: {
      id: corpusId,
      title,
      parentFolderId,
      entries,
      defaultCollectMode: "ai_all",
      defaultEffort: "standard",
    },
  };
}
