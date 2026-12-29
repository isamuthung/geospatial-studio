"use client";

import { useEffect, useRef, useState } from "react";
import {
  Copy,
  Download,
  Edit3,
  FilePlus2,
  Pencil,
  RotateCcw,
  Table2,
  Trash2,
} from "lucide-react";

import {
  BlockActionsMenu,
  type BlockMenuItem,
} from "@/components/workspace/BlockActionsMenu";
import {
  BoardBlockResizeHandles,
  type BoardBlockRect,
} from "@/components/workspace/BoardBlockResizeHandles";
import { ChartEditor } from "@/components/workspace/charts/ChartEditor";
import {
  ChartRenderer,
  exportChartPng,
} from "@/components/workspace/charts/ChartRenderer";
import { buildChartFromRows } from "@/lib/chart-data";
import { withLiveCorrelationColors, withLiveCorrelationStats } from "@/lib/design-embed-chart";
import { useChartRows } from "@/components/workspace/charts/useChartRows";
import {
  correlationChartTitle,
  correlationFieldPair,
  defaultChartConfig,
  getStyleDefaults,
  normalizeChartType,
} from "@/lib/chart-model";
import type {
  ChartBlock,
  FigureBlock,
  NoteBlock,
  TableBlock,
} from "@/lib/workspace-board";
import { boardCardZIndex } from "@/lib/workspace-board";
import { BOARD_BLOCK_SELECTED } from "@/lib/board-viewport";
import {
  formatFigureAggregationLabel,
  resolveFigureDeriveValue,
} from "@/lib/design-figure";
import type { FeatureCollection } from "@/lib/layer-filter";
import { fieldLabel } from "@/lib/field-labels";

const CHART_MIN = { w: 220, h: 160 };
const TABLE_MIN = { w: 280, h: 160 };

/** Prefer custom axis titles; if the stored title is just the raw field name, use the alias. */
function resolveAxisTitle(
  stored: string | undefined,
  fieldName: string,
  labelOf: (name: string) => string,
  fallback?: string,
): string {
  const trimmed = stored?.trim() || "";
  const aliased = fieldName ? labelOf(fieldName) : "";
  if (!trimmed) return aliased || fallback || "";
  // Stored raw name or light title-case of the raw name → prefer alias.
  if (
    fieldName &&
    (trimmed === fieldName ||
      trimmed.toLowerCase() === fieldName.toLowerCase() ||
      trimmed.replace(/\s+/g, "").toLowerCase() ===
        fieldName.replace(/[_\s]+/g, "").toLowerCase())
  ) {
    return aliased || trimmed;
  }
  return trimmed;
}

type TableProps = {
  block: TableBlock;
  projectId: string;
  selected: boolean;
  searchHit: boolean;
  onSelect: (shift: boolean) => void;
  menuOpen?: boolean;
  onMenu?: () => void;
  onCloseMenu?: () => void;
  onOpenAttributeTable?: () => void;
  onChange?: (patch: Partial<TableBlock>) => void;
  onRemove?: () => void;
  onToast?: (msg: string) => void;
  fieldAliases?: Record<string, string> | null;
  useFieldAlias?: boolean;
  /** Board viewport zoom — converts screen resize deltas to board units. */
  zoom?: number;
  /** Parent draws the group box — hide this card's accent border. */
  suppressSelectionRing?: boolean;
};

export function TableBlockCard({
  block,
  projectId,
  selected,
  searchHit,
  onSelect,
  menuOpen,
  onMenu,
  onCloseMenu,
  onOpenAttributeTable,
  onChange,
  onRemove,
  onToast,
  fieldAliases,
  useFieldAlias = true,
  zoom = 1,
  suppressSelectionRing = false,
}: TableProps) {
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [fields, setFields] = useState<string[]>([]);
  /** Full field list for the Columns editor (not filtered by visibleFields). */
  const [catalogFields, setCatalogFields] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [draftVisible, setDraftVisible] = useState<Set<string>>(new Set());
  const [resizePreview, setResizePreview] = useState<BoardBlockRect | null>(
    null,
  );
  const frame: BoardBlockRect = resizePreview || {
    x: block.x,
    y: block.y,
    w: block.w,
    h: block.h,
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (block.snapshotRows?.length) {
        setLoading(false);
        const keys = Object.keys(block.snapshotRows[0] || {}).filter(
          (k) => !k.startsWith("__"),
        );
        // Prefer stored order; include any extra keys present in the snapshot.
        const ordered = block.visibleFields?.length
          ? [
              ...block.visibleFields.filter((f) => keys.includes(f)),
              ...keys.filter((f) => !block.visibleFields!.includes(f)),
            ]
          : keys;
        setCatalogFields(ordered);
        setFields(
          block.visibleFields?.length
            ? block.visibleFields.filter((f) => keys.includes(f))
            : ordered,
        );
        setRows(block.snapshotRows);
        return;
      }
      setLoading(true);
      const res = await fetch(
        `/api/projects/${projectId}/layers/${block.projectLayerId}/attributes?limit=500`,
      );
      const data = await res.json().catch(() => ({}));
      if (cancelled) return;
      setLoading(false);
      if (!res.ok) {
        setError(typeof data.detail === "string" ? data.detail : "Failed to load table");
        return;
      }
      const allFields = ((data.fields as string[]) || []).filter(
        (f) => !String(f).startsWith("__"),
      );
      setCatalogFields(allFields);
      setFields(
        block.visibleFields?.length
          ? allFields.filter((f) => block.visibleFields!.includes(f))
          : allFields,
      );
      setRows((data.rows as Record<string, unknown>[]) || []);
    })();
    return () => {
      cancelled = true;
    };
  }, [projectId, block.projectLayerId, block.snapshotRows, block.visibleFields]);

  const isRowSlice = Boolean(block.snapshotRows?.length);
  const isProperty =
    block.layout === "property" ||
    (isRowSlice &&
      (block.snapshotRows?.length || 0) === 1 &&
      block.layout !== "grid");
  const propertyOrientation =
    block.propertyOrientation === "horizontal" ? "horizontal" : "vertical";
  const propertyRow = isProperty ? rows[0] || null : null;
  const labelOf = (f: string) =>
    fieldLabel(f, fieldAliases, { useAlias: useFieldAlias });

  function openColumnsEditor() {
    const current =
      block.visibleFields?.length
        ? block.visibleFields
        : fields.length
          ? fields
          : catalogFields;
    setDraftVisible(new Set(current));
    setColumnsOpen(true);
    onCloseMenu?.();
  }

  function applyColumns() {
    const next = catalogFields.filter((f) => draftVisible.has(f));
    if (!next.length) {
      onToast?.("Keep at least one field");
      return;
    }
    const patch: Partial<TableBlock> = { visibleFields: next };
    if (isProperty && propertyOrientation === "vertical") {
      patch.h = Math.min(560, Math.max(160, 36 + next.length * 24 + 12));
    } else if (isRowSlice && !isProperty) {
      patch.w = Math.min(2200, Math.max(480, 40 + next.length * 108));
    } else if (isProperty && propertyOrientation === "horizontal") {
      patch.w = Math.min(2200, Math.max(320, 40 + next.length * 108));
      patch.h = Math.min(200, 34 + 20 + 22 + 10);
    }
    onChange?.(patch);
    setColumnsOpen(false);
    onToast?.(isProperty ? "Fields updated" : "Columns updated");
  }

  function togglePropertyPivot() {
    const nextOrient =
      propertyOrientation === "vertical" ? "horizontal" : "vertical";
    const n = fields.length || 4;
    if (nextOrient === "vertical") {
      onChange?.({
        layout: "property",
        propertyOrientation: "vertical",
        w: Math.min(520, Math.max(280, frame.w)),
        h: Math.min(560, Math.max(160, 36 + n * 24 + 12)),
      });
    } else {
      onChange?.({
        layout: "property",
        propertyOrientation: "horizontal",
        w: Math.min(2200, Math.max(320, 40 + n * 108)),
        h: Math.min(200, Math.max(120, 34 + 42)),
      });
    }
    onToast?.(
      nextOrient === "vertical"
        ? "Pivoted to Field | Value"
        : "Pivoted to horizontal",
    );
  }

  const menuItems: BlockMenuItem[] = [
    {
      label: isProperty ? "Fields…" : "Columns…",
      icon: <Edit3 className="size-3.5" strokeWidth={1.75} />,
      onClick: () => openColumnsEditor(),
    },
    ...(isProperty
      ? [
          {
            label:
              propertyOrientation === "vertical"
                ? "Pivot horizontal"
                : "Pivot vertical",
            icon: <RotateCcw className="size-3.5" strokeWidth={1.75} />,
            onClick: () => togglePropertyPivot(),
          } satisfies BlockMenuItem,
        ]
      : []),
    {
      label: "Open Attribute Table",
      icon: <Table2 className="size-3.5" strokeWidth={1.75} />,
      onClick: () => onOpenAttributeTable?.(),
    },
    {
      label: "Remove",
      icon: <Trash2 className="size-3.5" strokeWidth={1.75} />,
      section: "destructive",
      danger: true,
      onClick: () => onRemove?.(),
    },
  ];

  return (
    <div
      data-board-block={block.id}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect(e.shiftKey);
        }
      }}
      className={`absolute flex cursor-grab flex-col rounded-md border bg-white shadow-sm active:cursor-grabbing ${
        selected && !suppressSelectionRing ? BOARD_BLOCK_SELECTED : "border-zinc-300"
      } ${searchHit ? "ring-2 ring-amber-300" : ""}`}
      style={{
        left: frame.x,
        top: frame.y,
        width: frame.w,
        height: frame.h,
        zIndex: boardCardZIndex(block.z, selected || menuOpen || columnsOpen),
        overflow: "visible",
      }}
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-[5px]">
      <div
        className={`flex shrink-0 items-center px-2.5 ${
          isRowSlice || isProperty ? "py-1" : "border-b border-zinc-100 py-1.5"
        }`}
      >
        <span className="min-w-0 flex-1 truncate text-[11px] font-semibold text-zinc-800">
          {block.title}
        </span>
        <div className="relative">
          <button
            type="button"
            data-interactive
            data-block-menu-btn
            className="flex size-6 items-center justify-center rounded text-zinc-400 hover:bg-zinc-100"
            onClick={(e) => {
              e.stopPropagation();
              setColumnsOpen(false);
              onMenu?.();
            }}
          >
            ⋮
          </button>
          <BlockActionsMenu
            open={Boolean(menuOpen) && !columnsOpen}
            onClose={() => onCloseMenu?.()}
            items={menuItems}
            onToast={onToast}
          />
          {columnsOpen ? (
            <div
              data-interactive
              className="absolute top-full right-0 z-40 mt-1 w-56 rounded-md border border-zinc-200 bg-white p-2 shadow-lg"
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <p className="mb-1.5 text-[10px] font-semibold tracking-wide text-zinc-500 uppercase">
                {isProperty ? "Fields" : "Columns"}
              </p>
              <div className="mb-1.5 flex gap-1">
                <button
                  type="button"
                  className="rounded px-1.5 py-0.5 text-[9px] font-medium text-[var(--accent)] hover:bg-zinc-50"
                  onClick={() => setDraftVisible(new Set(catalogFields))}
                >
                  Select all
                </button>
                <button
                  type="button"
                  className="rounded px-1.5 py-0.5 text-[9px] font-medium text-zinc-500 hover:bg-zinc-50"
                  onClick={() => setDraftVisible(new Set())}
                >
                  Hide all
                </button>
              </div>
              <div className="no-scrollbar mb-2 max-h-44 space-y-0.5 overflow-y-auto rounded border border-zinc-100 p-1">
                {catalogFields.map((f) => (
                  <label
                    key={f}
                    className="flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 hover:bg-zinc-50"
                  >
                    <input
                      type="checkbox"
                      className="size-3 accent-[var(--accent)]"
                      checked={draftVisible.has(f)}
                      onChange={(e) => {
                        setDraftVisible((prev) => {
                          const next = new Set(prev);
                          if (e.target.checked) next.add(f);
                          else next.delete(f);
                          return next;
                        });
                      }}
                    />
                    <span className="min-w-0 truncate text-[10px] text-zinc-800">
                      {labelOf(f)}
                    </span>
                  </label>
                ))}
              </div>
              <div className="flex justify-end gap-1.5">
                <button
                  type="button"
                  className="rounded border border-zinc-200 px-2 py-1 text-[10px] text-zinc-600 hover:bg-zinc-50"
                  onClick={() => setColumnsOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn-accent rounded px-2 py-1 text-[10px]"
                  onClick={applyColumns}
                >
                  Apply
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
      <div
        className={`no-scrollbar min-h-0 flex-1 ${
          isProperty && propertyOrientation === "vertical"
            ? "overflow-auto"
            : isRowSlice && !isProperty
              ? "overflow-x-auto overflow-y-hidden"
              : "overflow-auto"
        }`}
      >
        {loading ? (
          <p className="p-2 text-[11px] text-zinc-400">Loading attributes…</p>
        ) : error ? (
          <p className="p-2 text-[11px] text-red-600">{error}</p>
        ) : rows.length === 0 ? (
          <p className="p-2 text-[11px] text-zinc-400">No rows (clip layer first)</p>
        ) : isProperty && propertyRow && propertyOrientation === "vertical" ? (
          <table className="w-full min-w-0 border-collapse text-left text-[10px]">
            <thead className="sticky top-0 bg-zinc-50 text-zinc-500">
              <tr>
                <th className="w-[38%] border-b border-zinc-200 px-2 py-1 font-medium">
                  Field
                </th>
                <th className="border-b border-zinc-200 px-2 py-1 font-medium">
                  Value
                </th>
              </tr>
            </thead>
            <tbody>
              {fields.map((f) => (
                <tr key={f} className="border-t border-zinc-50">
                  <td
                    className="align-top px-2 py-1 font-medium text-zinc-500"
                    title={f}
                  >
                    {labelOf(f)}
                  </td>
                  <td
                    className="break-words px-2 py-1 text-zinc-800"
                    title={formatCell(propertyRow[f])}
                  >
                    {formatCell(propertyRow[f])}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : isProperty && propertyRow ? (
          <table className="min-w-full border-collapse text-left text-[10px]">
            <thead className="sticky top-0 bg-zinc-50 text-zinc-500">
              <tr>
                {fields.map((f) => (
                  <th
                    key={f}
                    className="whitespace-nowrap border-b border-zinc-200 px-2.5 py-1 font-medium"
                    title={f}
                  >
                    {labelOf(f)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                {fields.map((f) => (
                  <td
                    key={f}
                    className="max-w-[160px] truncate px-2.5 py-1 text-zinc-800"
                    title={formatCell(propertyRow[f])}
                  >
                    {formatCell(propertyRow[f])}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        ) : isRowSlice ? (
          <table className="min-w-full border-collapse text-left text-[10px]">
            <thead>
              <tr>
                {fields.map((f) => (
                  <th
                    key={f}
                    className="whitespace-nowrap border-b border-zinc-200 bg-zinc-50/90 px-2.5 py-1 font-medium text-zinc-500"
                  >
                    {labelOf(f)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => (
                <tr key={i}>
                  {fields.map((f) => (
                    <td
                      key={f}
                      className="max-w-[140px] truncate whitespace-nowrap px-2.5 py-1 text-zinc-800"
                      title={formatCell(row[f])}
                    >
                      {formatCell(row[f])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <table className="min-w-full text-left text-[10px]">
            <thead className="sticky top-0 bg-zinc-50 text-zinc-500">
              <tr>
                {fields.map((f) => (
                  <th key={f} className="whitespace-nowrap px-2 py-1 font-medium">
                    {labelOf(f)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, 80).map((row, i) => (
                <tr key={i} className="border-t border-zinc-50">
                  {fields.map((f) => (
                    <td
                      key={f}
                      className="max-w-[120px] truncate px-2 py-0.5 text-zinc-700"
                    >
                      {formatCell(row[f])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      </div>
      {selected ? (
        <BoardBlockResizeHandles
          rect={frame}
          zoom={zoom}
          minW={TABLE_MIN.w}
          minH={TABLE_MIN.h}
          onResizePreview={setResizePreview}
          onResizeCommit={(next) => {
            setResizePreview(null);
            onChange?.(next);
          }}
        />
      ) : null}
    </div>
  );
}

type ChartProps = {
  block: ChartBlock;
  projectId: string;
  selected: boolean;
  searchHit: boolean;
  onSelect: (shift: boolean) => void;
  onChange?: (patch: Partial<ChartBlock>) => void;
  menuOpen?: boolean;
  onMenu?: () => void;
  onCloseMenu?: () => void;
  onRemove?: () => void;
  onDuplicate?: () => void;
  onSendToDesign?: () => void;
  onToast?: (msg: string) => void;
  geojson?: {
    features?: { properties?: Record<string, unknown> | null }[];
  } | null;
  fieldAliases?: Record<string, string> | null;
  useFieldAlias?: boolean;
  /** Live map symbology — keeps correlation scatter colors in sync. */
  layerStyle?: import("@/lib/symbology-schema").LayerStyleSpec | null;
  /** Board viewport zoom — converts screen resize deltas to board units. */
  zoom?: number;
  /** Parent draws the group box — hide this card's accent border. */
  suppressSelectionRing?: boolean;
};

export function ChartBlockCard({
  block,
  projectId,
  selected,
  searchHit,
  onSelect,
  onChange,
  menuOpen,
  onMenu,
  onCloseMenu,
  onRemove,
  onDuplicate,
  onSendToDesign,
  onToast,
  geojson,
  fieldAliases,
  useFieldAlias = true,
  layerStyle = null,
  zoom = 1,
  suppressSelectionRing = false,
}: ChartProps) {
  const [editorOpen, setEditorOpen] = useState(false);
  const svgWrapRef = useRef<HTMLDivElement>(null);
  const [resizePreview, setResizePreview] = useState<BoardBlockRect | null>(
    null,
  );
  const frame: BoardBlockRect = resizePreview || {
    x: block.x,
    y: block.y,
    w: block.w,
    h: block.h,
  };

  const chartType = normalizeChartType(
    block.chartConfig?.chartType || block.chartType,
  );
  const { rows, ready } = useChartRows({
    projectId,
    projectLayerId: block.projectLayerId,
    geojson,
    previewRows: block.snapshotRows?.length ? block.snapshotRows : null,
  });
  const config = withLiveCorrelationStats(
    withLiveCorrelationColors(
      block.chartConfig ||
        defaultChartConfig(chartType, {
          xField: block.categoryField || block.field || "",
          valueField: block.valueField,
        }),
      layerStyle,
    ),
    rows,
  );
  const correlationMeta =
    config.meta?.kind === "correlation" ? config.meta : null;
  const labelOf = (name: string) =>
    fieldLabel(name, fieldAliases, { useAlias: useFieldAlias });
  const xFieldName =
    correlationMeta?.fieldX ||
    block.categoryField ||
    block.field ||
    config.xField ||
    "";
  const yFieldName =
    correlationMeta?.fieldY ||
    (config.series?.[0]?.field && config.series[0].field !== "__count__"
      ? config.series[0].field
      : block.valueField || "");
  const excludeValues = [
    ...(config.excludeValues || []),
    ...(layerStyle?.graduated?.excludeValues || []),
  ];
  const style = {
    ...getStyleDefaults(),
    ...(block.style || {}),
    ...(correlationMeta
      ? { title: correlationChartTitle(correlationMeta) }
      : {}),
    // Prefer persisted custom titles; replace raw field names with aliases.
    xAxisTitle: resolveAxisTitle(
      block.style?.xAxisTitle,
      xFieldName,
      labelOf,
    ),
    yAxisTitle: resolveAxisTitle(
      block.style?.yAxisTitle,
      chartType === "histogram"
        ? ""
        : yFieldName && yFieldName !== xFieldName
          ? yFieldName
          : "",
      labelOf,
      chartType === "histogram" ? "Count" : undefined,
    ),
  };

  const built = buildChartFromRows(rows, chartType, config, style, {
    fieldTitle: labelOf,
    excludeValues,
    excludeBlank: config.excludeBlank,
  });

  const menuItems: BlockMenuItem[] = [
    {
      label: "Edit",
      icon: <Edit3 className="size-3.5" strokeWidth={1.75} />,
      onClick: () => setEditorOpen(true),
    },
    {
      label: "Rename",
      icon: <Pencil className="size-3.5" strokeWidth={1.75} />,
      onClick: () => {
        const cur = block.title || "Chart";
        const next = window.prompt("Rename chart", cur);
        if (!next?.trim()) return;
        const cleaned = next.trim();
        onChange?.({
          title: cleaned,
          style: {
            ...style,
            title: cleaned.replace(/^Chart\s*·\s*/i, "").trim() || cleaned,
          },
        });
      },
    },
    {
      label: "Duplicate",
      icon: <Copy className="size-3.5" strokeWidth={1.75} />,
      onClick: () => onDuplicate?.(),
    },
    {
      label: "Export PNG",
      icon: <Download className="size-3.5" strokeWidth={1.75} />,
      onClick: async () => {
        const svg = svgWrapRef.current?.querySelector("svg");
        if (!svg) {
          onToast?.("Nothing to export");
          return;
        }
        try {
          await exportChartPng(
            svg as SVGSVGElement,
            `${(block.title || "chart").replace(/\s+/g, "_")}.png`,
          );
          onToast?.("Chart PNG exported");
        } catch {
          onToast?.("Export failed");
        }
      },
    },
    {
      label: "Send to Design",
      icon: <FilePlus2 className="size-3.5" strokeWidth={1.75} />,
      onClick: () => onSendToDesign?.(),
    },
    ...(config.meta?.kind === "correlation"
      ? []
      : [
          {
            label: "Reset",
            icon: <RotateCcw className="size-3.5" strokeWidth={1.75} />,
            onClick: () =>
              onChange?.({
                style: getStyleDefaults(),
                chartConfig: defaultChartConfig(chartType, {
                  xField: block.categoryField || block.field || "",
                  valueField: block.valueField,
                }),
              }),
          } satisfies BlockMenuItem,
        ]),
    {
      label: "Remove",
      icon: <Trash2 className="size-3.5" strokeWidth={1.75} />,
      section: "destructive",
      danger: true,
      onClick: () => onRemove?.(),
    },
  ];

  return (
    <>
      <div
        data-board-block={block.id}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onSelect(e.shiftKey);
          }
        }}
        className={`absolute flex cursor-grab flex-col rounded-md border bg-white shadow-sm active:cursor-grabbing ${
          selected && !suppressSelectionRing ? BOARD_BLOCK_SELECTED : "border-zinc-300"
        } ${searchHit ? "ring-2 ring-amber-300" : ""}`}
        style={{
          left: frame.x,
          top: frame.y,
          width: frame.w,
          height: frame.h,
          zIndex: boardCardZIndex(
            block.z,
            selected || menuOpen || editorOpen,
          ),
          overflow: "visible",
        }}
      >
        {/* Inner clip so chrome/content stay rounded; handles sit outside. */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-[5px]">
        <div className="flex shrink-0 items-start gap-1 px-2 pt-1.5">
          <div className="min-w-0 flex-1">
            <p className="truncate text-[11px] font-semibold text-zinc-800">
              {correlationMeta
                ? correlationFieldPair(
                    correlationMeta,
                    fieldAliases,
                    useFieldAlias,
                  )
                : block.title}
            </p>
            <p className="truncate text-[10px] text-zinc-400">
              {chartType.charAt(0).toUpperCase() + chartType.slice(1)}
              {!correlationMeta
                ? chartType === "scatter" && xFieldName && yFieldName
                  ? ` · ${labelOf(xFieldName)} × ${labelOf(yFieldName)}`
                  : ` · ${
                      block.field || config.xField
                        ? labelOf(block.field || config.xField || "")
                        : "Fields"
                    }`
                : ""}
            </p>
          </div>
          <div className="relative">
            <button
              type="button"
              data-interactive
              data-block-menu-btn
              className="flex size-6 items-center justify-center rounded text-zinc-400 hover:bg-zinc-100"
              onClick={(e) => {
                e.stopPropagation();
                onMenu?.();
              }}
            >
              ⋮
            </button>
            <BlockActionsMenu
              open={Boolean(menuOpen)}
              onClose={() => onCloseMenu?.()}
              items={menuItems}
              onToast={onToast}
            />
          </div>
        </div>
        <div
          ref={svgWrapRef}
          className="min-h-0 flex-1 px-1.5 pb-1.5"
          data-interactive
        >
          <ChartRenderer
            chart={built}
            style={style}
            loading={!ready && !rows.length}
            width={Math.max(120, (frame.w || 300) - 12)}
            height={Math.max(80, (frame.h || 220) - 44)}
          />
        </div>
        </div>
        {selected ? (
          <BoardBlockResizeHandles
            rect={frame}
            zoom={zoom}
            minW={CHART_MIN.w}
            minH={CHART_MIN.h}
            onResizePreview={setResizePreview}
            onResizeCommit={(next) => {
              setResizePreview(null);
              onChange?.(next);
            }}
          />
        ) : null}
      </div>

      <ChartEditor
        open={editorOpen}
        block={block}
        projectId={projectId}
        geojson={geojson}
        fieldAliases={fieldAliases}
        useFieldAlias={useFieldAlias}
        onChange={(patch) => onChange?.(patch)}
        onClose={() => setEditorOpen(false)}
      />
    </>
  );
}

export function FigureBlockCard({
  block,
  selected,
  searchHit,
  onSelect,
  menuOpen,
  onMenu,
  onCloseMenu,
  onRemove,
  onSendToDesign,
  geojson,
  fieldAliases,
  useFieldAlias = true,
  onToast,
  suppressSelectionRing = false,
}: {
  block: FigureBlock;
  selected: boolean;
  searchHit: boolean;
  onSelect: (shift: boolean) => void;
  menuOpen?: boolean;
  onMenu?: () => void;
  onCloseMenu?: () => void;
  onRemove?: () => void;
  onSendToDesign?: () => void;
  geojson?: FeatureCollection | null;
  fieldAliases?: Record<string, string> | null;
  useFieldAlias?: boolean;
  onToast?: (msg: string) => void;
  suppressSelectionRing?: boolean;
}) {
  const derive = block.figureDerive;
  const value = resolveFigureDeriveValue(derive, geojson || undefined);
  const fieldName = (derive.valueField || "").trim();
  const fieldLbl = fieldName
    ? fieldLabel(fieldName, fieldAliases, { useAlias: useFieldAlias })
    : "";
  const agg =
    derive.kind === "aggregate"
      ? derive.aggregation || "count"
      : derive.kind === "count"
        ? "count"
        : null;
  const measureLabel = agg
    ? formatFigureAggregationLabel(agg, fieldLbl || undefined)
    : derive.kind === "extreme"
      ? `${derive.which === "min" ? "Min" : "Max"}${fieldLbl ? ` · ${fieldLbl}` : ""}`
      : derive.kind === "condition"
        ? "Filtered value"
        : "Figure";
  const caption = (block.label || "").trim() || measureLabel;

  const menuItems: BlockMenuItem[] = [
    {
      label: "Send to Design",
      icon: <FilePlus2 className="size-3.5" strokeWidth={1.75} />,
      onClick: () => onSendToDesign?.(),
    },
    {
      label: "Remove",
      icon: <Trash2 className="size-3.5" strokeWidth={1.75} />,
      section: "destructive",
      danger: true,
      onClick: () => onRemove?.(),
    },
  ];

  return (
    <div
      data-board-block={block.id}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect(e.shiftKey);
        }
      }}
      className={`absolute cursor-grab overflow-hidden rounded-md border bg-white shadow-sm active:cursor-grabbing ${
        selected && !suppressSelectionRing ? BOARD_BLOCK_SELECTED : "border-zinc-300"
      } ${searchHit ? "ring-2 ring-amber-300" : ""}`}
      style={{
        left: block.x,
        top: block.y,
        width: block.w,
        height: block.h,
        zIndex: boardCardZIndex(block.z, selected || menuOpen),
      }}
    >
      <div className="flex items-start gap-1 px-2 pt-1.5">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[11px] font-semibold text-zinc-800">
            {block.title}
          </p>
        </div>
        <div className="relative">
          <button
            type="button"
            data-interactive
            data-block-menu-btn
            className="flex size-6 items-center justify-center rounded text-zinc-400 hover:bg-zinc-100"
            onClick={(e) => {
              e.stopPropagation();
              onMenu?.();
            }}
          >
            ⋮
          </button>
          <BlockActionsMenu
            open={Boolean(menuOpen)}
            onClose={() => onCloseMenu?.()}
            items={menuItems}
            onToast={onToast}
          />
        </div>
      </div>
      <div className="flex h-[calc(100%-28px)] flex-col items-center justify-center px-3 pb-3 text-center">
        <p className="text-[10px] font-medium tracking-wide text-zinc-400 uppercase">
          {caption}
        </p>
        <p className="mt-1 text-[28px] leading-none font-semibold tracking-tight text-zinc-900 tabular-nums">
          {value}
        </p>
      </div>
    </div>
  );
}

export function NoteBlockCard({
  block,
  selected,
  searchHit,
  onSelect,
  onChangeText,
  menuOpen,
  onMenu,
  onCloseMenu,
  onRemove,
  onToast,
  suppressSelectionRing = false,
}: {
  block: NoteBlock;
  selected: boolean;
  searchHit: boolean;
  onSelect: (shift: boolean) => void;
  onChangeText: (text: string) => void;
  menuOpen?: boolean;
  onMenu?: () => void;
  onCloseMenu?: () => void;
  onRemove?: () => void;
  onToast?: (msg: string) => void;
  suppressSelectionRing?: boolean;
}) {
  const menuItems: BlockMenuItem[] = [
    {
      label: "Remove",
      icon: <Trash2 className="size-3.5" strokeWidth={1.75} />,
      section: "destructive",
      danger: true,
      onClick: () => onRemove?.(),
    },
  ];

  return (
    <div
      data-board-block={block.id}
      className={`absolute cursor-grab rounded-md border-2 border-amber-300 shadow-sm active:cursor-grabbing ${
        selected && !suppressSelectionRing ? "ring-1 ring-[var(--accent)]" : ""
      } ${searchHit ? "ring-2 ring-amber-400" : ""}`}
      style={{
        left: block.x,
        top: block.y,
        width: block.w,
        height: block.h,
        background: block.color || "#fef3c7",
        zIndex: boardCardZIndex(block.z, selected || menuOpen),
      }}
    >
      <div className="absolute top-1 right-1 z-10">
        <div className="relative">
          <button
            type="button"
            data-interactive
            data-block-menu-btn
            className="flex size-6 items-center justify-center rounded text-zinc-500 hover:bg-white/60"
            onClick={(e) => {
              e.stopPropagation();
              onMenu?.();
            }}
          >
            ⋮
          </button>
          <BlockActionsMenu
            open={Boolean(menuOpen)}
            onClose={() => onCloseMenu?.()}
            items={menuItems}
            onToast={onToast}
          />
        </div>
      </div>
      <textarea
        data-interactive
        value={block.text}
        onChange={(e) => onChangeText(e.target.value)}
        className="h-full w-full resize-none bg-transparent p-2 pr-8 text-xs text-zinc-800 outline-none"
      />
    </div>
  );
}

function formatCell(v: unknown): string {
  if (v == null) return "";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}
