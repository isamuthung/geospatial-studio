"use client";

import { Fragment, type CSSProperties } from "react";

import type { DesignAssetEmbedBlock } from "@/lib/design-document";

export type DesignTableGridProps = {
  rows: Record<string, unknown>[];
  embed?: DesignAssetEmbedBlock | null;
  /** Preferred column order (e.g. board TableBlock.visibleFields). */
  columnFields?: string[];
  /** Override max rows when embed.rowsCap is unset. */
  maxRows?: number;
  /**
   * Board property tables: Field|Value (vertical) or pivoted wide (horizontal).
   * When omitted, renders a normal multi-column grid.
   */
  layout?: "grid" | "property";
  propertyOrientation?: "vertical" | "horizontal";
  /** Optional field → display label (aliases). */
  fieldLabelOf?: (field: string) => string;
};

function resolveCols(
  rows: Record<string, unknown>[],
  columnsCap: number | undefined,
  preferred?: string[],
): string[] {
  if (!rows.length && !preferred?.length) return [];
  const keys = rows.length
    ? Object.keys(rows[0]!).filter((k) => !k.startsWith("__"))
    : [];
  const ordered =
    preferred?.length
      ? [
          ...preferred.filter((f) => !keys.length || keys.includes(f)),
          ...keys.filter((f) => !preferred.includes(f)),
        ]
      : keys;
  if (!ordered.length) return [];
  // No cap → show every selected/available column.
  if (columnsCap == null || columnsCap <= 0) return ordered;
  return ordered.slice(0, Math.max(1, columnsCap));
}

/**
 * Shared Design/Docs table embed renderer — honors look fields on the embed.
 */
export function DesignTableGrid({
  rows,
  embed = null,
  columnFields,
  maxRows = 12,
  layout = "grid",
  propertyOrientation = "vertical",
  fieldLabelOf,
}: DesignTableGridProps) {
  const rowsCap = embed?.rowsCap ?? maxRows;
  const slice = rows.slice(0, Math.max(1, rowsCap));
  const preferred =
    embed?.visibleColumns?.length
      ? embed.visibleColumns
      : columnFields?.length
        ? columnFields
        : undefined;
  // Legacy creates set columnsCap: 6; that truncated Move-Row tables. Treat
  // bare "6" as uncapped when the source has more fields and no explicit subset.
  const preferredLen = preferred?.length ?? 0;
  const rawCap = embed?.columnsCap;
  const columnsCap =
    rawCap === 6 &&
    preferredLen > 6 &&
    !embed?.visibleColumns?.length
      ? undefined
      : rawCap;
  const cols = resolveCols(slice, columnsCap, preferred);
  const labelOf = (f: string) => (fieldLabelOf ? fieldLabelOf(f) : f);

  const headerStyle: CSSProperties = {
    fontFamily: embed?.headerFontFamily || undefined,
    fontSize: embed?.headerFontSize ?? 9,
    color: embed?.headerColor || "#3f3f46",
    background: embed?.headerBackground || "#f4f4f5",
    fontWeight: 600,
  };
  const cellStyle: CSSProperties = {
    fontFamily: embed?.cellFontFamily || undefined,
    fontSize: embed?.cellFontSize ?? 8,
    color: embed?.cellColor || "#27272a",
    background: embed?.cellBackground || "#ffffff",
  };

  if (!cols.length) {
    return (
      <div className="w-full space-y-1">
        {[0, 1, 2].map((i) => (
          <div
            key={i}
            className="h-2 w-full rounded-sm bg-zinc-100"
            style={{ opacity: 1 - i * 0.2 }}
          />
        ))}
      </div>
    );
  }

  const isProperty = layout === "property";
  if (isProperty && propertyOrientation !== "horizontal") {
    const row = slice[0] || {};
    return (
      <div className="w-full overflow-auto">
        <div
          className="grid gap-px"
          style={{ gridTemplateColumns: "minmax(72px, 38%) minmax(0, 1fr)" }}
        >
          <div className="truncate px-1 py-0.5" style={headerStyle}>
            Field
          </div>
          <div className="truncate px-1 py-0.5" style={headerStyle}>
            Value
          </div>
          {cols.map((c) => (
            <Fragment key={c}>
              <div
                className="truncate px-1 py-0.5"
                style={{ ...cellStyle, color: "#71717a", fontWeight: 500 }}
                title={c}
              >
                {labelOf(c)}
              </div>
              <div
                className="break-words px-1 py-0.5"
                style={cellStyle}
                title={
                  row[c] == null || row[c] === "" ? undefined : String(row[c])
                }
              >
                {row[c] == null || row[c] === "" ? "—" : String(row[c])}
              </div>
            </Fragment>
          ))}
        </div>
      </div>
    );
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

  const rowNumHeaderStyle: CSSProperties = {
    ...headerStyle,
    fontWeight: 500,
    color: "#a1a1aa",
    textAlign: "right",
  };

  return (
    <div className="w-full overflow-x-auto overflow-y-hidden">
      <div className="grid gap-px" style={{ gridTemplateColumns: gridCols }}>
        {showRowNumbers ? (
          <div className="truncate px-0.5 py-0.5" style={rowNumHeaderStyle}>
            #
          </div>
        ) : null}
        {cols.map((c) => (
          <div
            key={c}
            className="truncate px-1 py-0.5"
            style={headerStyle}
            title={c}
          >
            {labelOf(c)}
          </div>
        ))}
        {slice.map((row, ri) => (
          <Fragment key={`r-${ri}`}>
            {showRowNumbers ? (
              <div
                className="truncate px-0.5 py-0.5"
                style={{
                  ...cellStyle,
                  color: "#a1a1aa",
                  textAlign: "right",
                }}
              >
                {ri + 1}
              </div>
            ) : null}
            {cols.map((c) => (
              <div key={c} className="truncate px-1 py-0.5" style={cellStyle}>
                {row[c] == null || row[c] === ""
                  ? "—"
                  : String(row[c])}
              </div>
            ))}
          </Fragment>
        ))}
      </div>
    </div>
  );
}
