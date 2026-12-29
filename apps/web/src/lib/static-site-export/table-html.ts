/**
 * HTML table snapshot matching DesignTableGrid so Storymap Preview and the
 * static zip share one look.
 */

import type { DesignAssetEmbedBlock } from "@/lib/design-document";
import type { TableBlock } from "@/lib/workspace-board";

function esc(s: unknown): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function css(dict: Record<string, string | number | undefined | null>): string {
  const parts: string[] = [];
  for (const [k, v] of Object.entries(dict)) {
    if (v == null || v === "") continue;
    parts.push(`${k}:${v}`);
  }
  return parts.join(";");
}

function resolveCols(
  rows: Record<string, unknown>[],
  columnsCap: number | undefined,
  preferred?: string[],
): string[] {
  if (!rows.length && !preferred?.length) return [];
  const keys = rows.length
    ? Object.keys(rows[0]!).filter((k) => !k.startsWith("__"))
    : [];
  const ordered = preferred?.length
    ? [
        ...preferred.filter((f) => !keys.length || keys.includes(f)),
        ...keys.filter((f) => !preferred.includes(f)),
      ]
    : keys;
  if (!ordered.length) return [];
  if (columnsCap == null || columnsCap <= 0) return ordered;
  return ordered.slice(0, Math.max(1, columnsCap));
}

function cellText(v: unknown): string {
  return v == null || v === "" ? "—" : String(v);
}

export function tableToHtmlString(opts: {
  rows: Record<string, unknown>[];
  embed?: DesignAssetEmbedBlock | null;
  columnFields?: string[];
  maxRows?: number;
  layout?: "grid" | "property";
  propertyOrientation?: "vertical" | "horizontal";
  fieldLabelOf?: (field: string) => string;
}): string {
  const embed = opts.embed || null;
  const rowsCap = embed?.rowsCap ?? opts.maxRows ?? 12;
  const slice = opts.rows.slice(0, Math.max(1, rowsCap));
  const preferred =
    embed?.visibleColumns?.length
      ? embed.visibleColumns
      : opts.columnFields?.length
        ? opts.columnFields
        : undefined;
  const preferredLen = preferred?.length ?? 0;
  const rawCap = embed?.columnsCap;
  const columnsCap =
    rawCap === 6 && preferredLen > 6 && !embed?.visibleColumns?.length
      ? undefined
      : rawCap;
  const cols = resolveCols(slice, columnsCap, preferred);
  const labelOf = (f: string) => (opts.fieldLabelOf ? opts.fieldLabelOf(f) : f);

  const headerStyle = css({
    "font-family": embed?.headerFontFamily,
    "font-size": `${embed?.headerFontSize ?? 9}px`,
    color: embed?.headerColor || "#3f3f46",
    background: embed?.headerBackground || "#f4f4f5",
    "font-weight": 600,
  });
  const cellStyle = css({
    "font-family": embed?.cellFontFamily,
    "font-size": `${embed?.cellFontSize ?? 8}px`,
    color: embed?.cellColor || "#27272a",
    background: embed?.cellBackground || "#ffffff",
  });

  if (!cols.length) {
    return `<div class="sm-table-empty">No table rows</div>`;
  }

  const isProperty = opts.layout === "property";
  if (isProperty && opts.propertyOrientation !== "horizontal") {
    const row = slice[0] || {};
    let inner = `<div class="sm-table-h" style="${headerStyle}">Field</div><div class="sm-table-h" style="${headerStyle}">Value</div>`;
    for (const c of cols) {
      inner += `<div class="sm-table-c" style="${cellStyle};color:#71717a;font-weight:500" title="${esc(c)}">${esc(labelOf(c))}</div>`;
      inner += `<div class="sm-table-c" style="${cellStyle}">${esc(cellText(row[c]))}</div>`;
    }
    return `<div class="sm-table sm-table-property" style="grid-template-columns:minmax(72px,38%) minmax(0,1fr)">${inner}</div>`;
  }

  const widths = embed?.columnWidths || {};
  const weights = cols.map((c) => Math.max(0.25, widths[c] ?? 1));
  const showRowNumbers = !isProperty && (embed?.showRowNumbers ?? true);
  const gridCols = [
    showRowNumbers ? "minmax(18px, 28px)" : null,
    ...weights.map((w) => `minmax(0, ${w}fr)`),
  ]
    .filter(Boolean)
    .join(" ");

  let inner = "";
  if (showRowNumbers) {
    inner += `<div class="sm-table-h" style="${headerStyle};font-weight:500;color:#a1a1aa;text-align:right">#</div>`;
  }
  for (const c of cols) {
    inner += `<div class="sm-table-h" style="${headerStyle}" title="${esc(c)}">${esc(labelOf(c))}</div>`;
  }
  slice.forEach((row, ri) => {
    if (showRowNumbers) {
      inner += `<div class="sm-table-c" style="${cellStyle};color:#a1a1aa;text-align:right">${ri + 1}</div>`;
    }
    for (const c of cols) {
      inner += `<div class="sm-table-c" style="${cellStyle}">${esc(cellText(row[c]))}</div>`;
    }
  });
  return `<div class="sm-table" style="grid-template-columns:${gridCols}">${inner}</div>`;
}

export function tableRowsForExport(
  board: TableBlock | null | undefined,
  previewRows?: Record<string, unknown>[] | null,
): Record<string, unknown>[] {
  if (previewRows?.length) return previewRows;
  if (board?.snapshotRows?.length) return board.snapshotRows;
  return [];
}
