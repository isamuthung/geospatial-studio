/**
 * Pack sheet CSVs for inline Storymap download chips so GitHub Pages
 * can serve a real file (Preview builds the CSV from live rows).
 */

import { csvDownloadName, rowsToCsv } from "@/lib/csv-rows";
import { boardCsvSourceOpts, rowsForCsvSource } from "@/lib/storymap-csv-chip";
import type {
  StorymapDocument,
  StorymapPublishedBoard,
} from "@/lib/storymap-document";
import type { ZipEntry } from "@/lib/static-site-export/zip-store";

export function bakeStorymapCsvDownloads(
  document: StorymapDocument,
  board: StorymapPublishedBoard,
): { document: StorymapDocument; files: ZipEntry[] } {
  const files: ZipEntry[] = [];
  const packed = new Map<string, string>();
  const usedNames = new Set<string>();
  const opts = boardCsvSourceOpts(board);

  function uniquePath(preferred: string): string {
    if (!usedNames.has(preferred)) return preferred;
    const stem = preferred.replace(/\.csv$/i, "");
    let n = 2;
    let next = `${stem}-${n}.csv`;
    while (usedNames.has(next)) {
      n += 1;
      next = `${stem}-${n}.csv`;
    }
    return next;
  }

  function packOne(sourceId: string): string | null {
    const hit = packed.get(sourceId);
    if (hit) return hit;
    const { rows, title, columns } = rowsForCsvSource(sourceId, opts);
    const csv = rowsToCsv(rows, columns);
    if (!csv) return null;
    const path = uniquePath(`data/${csvDownloadName(title)}`);
    files.push({ name: path, data: csv });
    usedNames.add(path);
    packed.set(sourceId, path);
    return path;
  }

  const blocks = document.blocks.map((block) => {
    const runs = block.styleRuns;
    if (!runs?.length) return block;
    let changed = false;
    const next = runs.map((r) => {
      const id = r.csvSourceId;
      if (!id) return r;
      const path = packOne(id);
      if (!path) return r;
      changed = true;
      return { ...r, href: path };
    });
    return changed ? { ...block, styleRuns: next } : block;
  });
  return { document: { ...document, blocks }, files };
}
