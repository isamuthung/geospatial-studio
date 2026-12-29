"use client";

import { maxOf, minOf } from "@/lib/array-stats";
import {
  ArrowDownAZ,
  ArrowDownWideNarrow,
  BarChart3,
  LineChart,
  List,
  Loader2,
  PieChart,
  Search,
  Sigma,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { ChartRenderer } from "@/components/workspace/charts/ChartRenderer";
import { FloatingPaneWindow } from "@/components/workspace/FloatingPaneWindow";
import { buildChartFromRows } from "@/lib/chart-data";
import {
  defaultChartConfig,
  detectNumericFields,
  isNumericColumn,
  seriesColor,
  type ChartType,
} from "@/lib/chart-model";
import { fieldLabel } from "@/lib/field-labels";
import {
  inferFieldsFromGeoJson,
  type FeatureCollection,
} from "@/lib/layer-filter";
import {
  fieldSummary,
  formatAnalysisNumber,
  inferGeometryKindLabel,
  iqrOutliers,
  rowsFromLayer,
  topExtremes,
  valueFrequencies,
} from "@/lib/quick-analysis";
import {
  aggregateByAttribute,
  emptyLegend,
  type RasterLegend,
  type RasterPaletteRow,
} from "@/lib/raster-legend";
import type { FloatingPaneGeometry } from "@/lib/workspace-board";
import {
  evaluateFormulaSample,
  type SheetChartFormulaPlan,
} from "@/lib/sheet-materialize";

export type QuickAnalysisSession = {
  projectLayerId: string;
  layerTitle: string;
  mapBlockId?: string;
  fieldAliases?: Record<string, string> | null;
  fieldDescriptions?: Record<string, string> | null;
  /** Layer status for Overview details. */
  status?: string | null;
  catalogLayerId?: string | null;
  coverageKind?: "raster" | "vector";
  /** Stored row count. The map sample can be smaller. */
  featureCount?: number | null;
  /**
   * The sheet's current rows, including formula and added columns. When set,
   * Explore and Visualize use this instead of the stored layer.
   */
  liveFeatureCollection?: FeatureCollection | null;
  /** Column order from the sheet, left to right. */
  orderedFields?: string[];
  /** Columns that exist only on the sheet, including formulas. */
  liveOnlyFields?: string[];
  /** Formulas replayed on a random sample of the stored layer. */
  formulaPlan?: SheetChartFormulaPlan | null;
};

export const DEFAULT_QUICK_ANALYSIS_GEOM: FloatingPaneGeometry = {
  x: 110,
  y: 76,
  w: 440,
  h: 560,
};

/** Raster quick analysis is a little wider than it is tall, so the pie can be large. */
export const RASTER_QUICK_ANALYSIS_GEOM: FloatingPaneGeometry = {
  x: 72,
  y: 88,
  w: 720,
  h: 500,
};

type PaneTab = "overview" | "field" | "outliers";
type FieldView = "histogram" | "bar" | "pie" | "rank" | "values";

type Props = {
  session: QuickAnalysisSession;
  geometry: FloatingPaneGeometry;
  onGeometryChange: (g: FloatingPaneGeometry) => void;
  projectId: string;
  sourceGeojson: FeatureCollection | null | undefined;
  useFieldAlias?: boolean;
  onClose: () => void;
  onSaveAsChart: (
    field: string,
    chartType: ChartType,
    valueField?: string,
  ) => void;
};

const TABS: { id: PaneTab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "field", label: "Field" },
  { id: "outliers", label: "Outliers" },
];

const FIELD_VIEWS: {
  id: FieldView;
  title: string;
  icon: typeof BarChart3;
  numericOnly?: boolean;
}[] = [
  { id: "histogram", title: "Distribution", icon: LineChart, numericOnly: true },
  { id: "bar", title: "Bar", icon: BarChart3 },
  { id: "pie", title: "Pie", icon: PieChart },
  { id: "rank", title: "Highest and lowest", icon: ArrowDownWideNarrow },
  { id: "values", title: "Values", icon: List },
];

function shareLabel(percent: number): string {
  if (percent > 0 && percent < 0.05) return "<0.1%";
  return `${percent.toFixed(1)}%`;
}

type PieHover = { label: string; percent: number };

function polar(cx: number, cy: number, r: number, angle: number): [number, number] {
  return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
}

function donutPath(
  cx: number,
  cy: number,
  outer: number,
  inner: number,
  start: number,
  end: number,
): string {
  const sweep = end - start;
  if (sweep >= Math.PI * 2 - 1e-4) {
    return [
      `M ${cx - outer} ${cy}`,
      `A ${outer} ${outer} 0 1 1 ${cx + outer} ${cy}`,
      `A ${outer} ${outer} 0 1 1 ${cx - outer} ${cy}`,
      `M ${cx - inner} ${cy}`,
      `A ${inner} ${inner} 0 1 0 ${cx + inner} ${cy}`,
      `A ${inner} ${inner} 0 1 0 ${cx - inner} ${cy}`,
      "Z",
    ].join(" ");
  }
  const large = sweep > Math.PI ? 1 : 0;
  const [x1, y1] = polar(cx, cy, outer, start);
  const [x2, y2] = polar(cx, cy, outer, end);
  const [x3, y3] = polar(cx, cy, inner, end);
  const [x4, y4] = polar(cx, cy, inner, start);
  return [
    `M ${x1} ${y1}`,
    `A ${outer} ${outer} 0 ${large} 1 ${x2} ${y2}`,
    `L ${x3} ${y3}`,
    `A ${inner} ${inner} 0 ${large} 0 ${x4} ${y4}`,
    "Z",
  ].join(" ");
}

function RasterPie({
  rows,
  activeLabel,
  onHover,
}: {
  rows: { label: string; color: string; percent: number }[];
  activeLabel: string | null;
  onHover: (row: PieHover | null) => void;
}) {
  const total = rows.reduce((sum, row) => sum + (Number(row.percent) || 0), 0) || 1;
  const slices = rows.reduce<
    Array<(typeof rows)[number] & { start: number; end: number }>
  >((acc, row) => {
    const start = acc.length === 0 ? -Math.PI / 2 : acc[acc.length - 1].end;
    const sweep = ((Number(row.percent) || 0) / total) * Math.PI * 2;
    return [...acc, { ...row, start, end: start + sweep }];
  }, []);
  const hovering = activeLabel != null;
  return (
    <svg viewBox="0 0 100 100" className="h-full w-full overflow-visible">
      {slices.map((slice) => {
        const on = activeLabel === slice.label;
        const mid = (slice.start + slice.end) / 2;
        const pull = on ? 2.4 : 0;
        return (
          <path
            key={slice.label}
            d={donutPath(50, 50, on ? 48 : 46, 27, slice.start, slice.end)}
            fill={slice.color}
            fillRule="evenodd"
            stroke="#fff"
            strokeWidth={0.6}
            transform={`translate(${Math.cos(mid) * pull} ${Math.sin(mid) * pull})`}
            opacity={hovering && !on ? 0.38 : 1}
            className="cursor-pointer transition-[opacity,d] duration-150"
            onMouseEnter={() => onHover({ label: slice.label, percent: slice.percent })}
          >
            <title>{`${slice.label} ${shareLabel(slice.percent)}`}</title>
          </path>
        );
      })}
    </svg>
  );
}

function RasterChart({
  column,
  columns,
  onColumn,
  rows,
}: {
  column?: string;
  columns?: string[];
  onColumn?: (column: string) => void;
  rows: { label: string; color: string; percent: number }[];
}) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<"percent" | "alpha">("percent");
  const [hover, setHover] = useState<PieHover | null>(null);
  const listed = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = q
      ? rows.filter((row) => row.label.toLowerCase().includes(q))
      : rows;
    const copy = [...filtered];
    if (sort === "alpha") {
      copy.sort((a, b) => a.label.localeCompare(b.label));
    } else {
      copy.sort((a, b) => b.percent - a.percent || a.label.localeCompare(b.label));
    }
    return copy;
  }, [query, rows, sort]);
  const pieCap = 12;
  const byShare = [...rows].sort((a, b) => b.percent - a.percent);
  const pieRows =
    byShare.length <= pieCap
      ? byShare
      : [
          ...byShare.slice(0, pieCap - 1),
          {
            label: "Other",
            color: "#d4d4d8",
            percent: byShare
              .slice(pieCap - 1)
              .reduce((sum, row) => sum + row.percent, 0),
          },
        ];
  const alpha = sort === "alpha";
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      {columns && columns.length > 0 && onColumn ? (
        <select
          value={column}
          onChange={(e) => onColumn(e.target.value)}
          aria-label="Attribute"
          className="w-full shrink-0 rounded-md border border-zinc-200 bg-white px-2 py-1.5 text-[12px] text-zinc-800"
        >
          {columns.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      ) : null}
      <div className="flex shrink-0 items-center gap-1.5">
        <div className="relative min-w-0 flex-1">
          <Search
            className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-zinc-400"
            strokeWidth={1.75}
          />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search"
            aria-label="Search values"
            className="w-full rounded-md border border-zinc-200 py-1.5 pr-2 pl-7 text-[12px] text-zinc-800 outline-none focus:border-zinc-400"
          />
        </div>
        <button
          type="button"
          title={alpha ? "Sort by share, most to least" : "Sort A to Z"}
          aria-label={alpha ? "Sort by share, most to least" : "Sort A to Z"}
          onClick={() => setSort(alpha ? "percent" : "alpha")}
          className="inline-flex size-8 shrink-0 items-center justify-center rounded-md border border-zinc-200 text-zinc-600 hover:bg-zinc-50"
        >
          {alpha ? (
            <ArrowDownWideNarrow className="size-3.5" strokeWidth={1.75} />
          ) : (
            <ArrowDownAZ className="size-3.5" strokeWidth={1.75} />
          )}
        </button>
      </div>
      {rows.length === 0 ? (
        <p className="text-[11px] text-zinc-400">Nothing to chart for this attribute.</p>
      ) : (
        <div className="flex min-h-0 flex-1 items-stretch gap-4 overflow-hidden">
          <div className="flex min-h-0 min-w-0 flex-[1.15] items-center justify-center">
            <div
              className="relative aspect-square h-full max-h-full max-w-full"
              onMouseLeave={() => setHover(null)}
            >
              <RasterPie
                rows={pieRows}
                activeLabel={hover?.label ?? null}
                onHover={setHover}
              />
              <div className="pointer-events-none absolute inset-[27%] flex flex-col items-center justify-center px-1 text-center">
                {hover ? (
                  <>
                    <p className="line-clamp-3 text-[12px] font-medium leading-tight text-zinc-900">
                      {hover.label}
                    </p>
                    <p className="mt-0.5 text-[13px] font-semibold tabular-nums text-zinc-800">
                      {shareLabel(hover.percent)}
                    </p>
                  </>
                ) : null}
              </div>
            </div>
          </div>
          <ul className="no-scrollbar min-h-0 w-[42%] space-y-0.5 overflow-y-auto">
            {listed.length === 0 ? (
              <li className="text-[11px] text-zinc-400">No matches.</li>
            ) : (
              listed.map((row) => (
                <li key={row.label} className="flex items-center gap-2 px-1 py-0.5">
                  <span
                    className="size-3 shrink-0 rounded-sm border border-zinc-200"
                    style={{ background: row.color }}
                  />
                  <span className="min-w-0 flex-1 truncate text-[12px] text-zinc-800">
                    {row.label}
                  </span>
                  <span className="shrink-0 text-[12px] font-medium tabular-nums text-zinc-900">
                    {shareLabel(row.percent)}
                  </span>
                </li>
              ))
            )}
          </ul>
        </div>
      )}
    </div>
  );
}

const DISPLAY_ROW_CAP = 5000;

function chartNumLabel(n: number): string {
  if (!Number.isFinite(n)) return String(n);
  const abs = Math.abs(n);
  if (abs >= 1000) {
    return n.toLocaleString(undefined, { maximumFractionDigits: 0 });
  }
  if (abs >= 10) return n.toFixed(1).replace(/\.0$/, "");
  const text = n.toFixed(4).replace(/0+$/, "").replace(/\.$/, "");
  return text || "0";
}

/** Ranges for a numeric field, or the most common labels for text. */
function distributionOf(
  records: Record<string, unknown>[],
  field: string,
): {
  chartType: "histogram" | "categorical";
  bins: { label: string; count: number }[];
} | null {
  const values: number[] = [];
  let populated = 0;
  let empty = 0;
  for (const row of records) {
    const raw = row[field];
    if (raw == null || raw === "") {
      empty += 1;
      continue;
    }
    populated += 1;
    const n = typeof raw === "number" ? raw : Number(String(raw).trim());
    if (Number.isFinite(n)) values.push(n);
  }
  if (!populated && !empty) return null;
  if (values.length < populated * 0.8) {
    const counts = new Map<string, number>();
    for (const row of records) {
      const raw = row[field];
      const label = raw == null || raw === "" ? "(empty)" : String(raw);
      counts.set(label, (counts.get(label) || 0) + 1);
    }
    const ranked = [...counts.entries()].sort(
      (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
    );
    const top = ranked.slice(0, 12).map(([label, count]) => ({ label, count }));
    const shown = top.reduce((sum, bin) => sum + bin.count, 0);
    const other = records.length - shown;
    if (other > 0) top.push({ label: "Other", count: other });
    return { chartType: "categorical", bins: top };
  }
  const lo = minOf(values);
  const hi = maxOf(values);
  if (lo === hi) {
    const bins = [{ label: chartNumLabel(lo), count: values.length }];
    if (empty) bins.push({ label: "(empty)", count: empty });
    return { chartType: "histogram", bins };
  }
  const nBins = 10;
  const width = (hi - lo) / nBins;
  const counts = new Array<number>(nBins).fill(0);
  for (const n of values) {
    const idx = Math.min(nBins - 1, Math.floor((n - lo) / width));
    counts[idx] += 1;
  }
  const bins = counts.map((count, index) => {
    const start = lo + index * width;
    const end = index === nBins - 1 ? hi : lo + (index + 1) * width;
    return {
      label: `${chartNumLabel(start)}–${chartNumLabel(end)}`,
      count,
    };
  });
  if (empty) bins.push({ label: "(empty)", count: empty });
  return { chartType: "histogram", bins: bins.filter((bin) => bin.count > 0) };
}

/** At-a-glance layer analysis floating pane. */
export function QuickAnalysisPane({
  session,
  geometry,
  onGeometryChange,
  projectId,
  sourceGeojson,
  useFieldAlias = true,
  onClose,
  onSaveAsChart,
}: Props) {
  const raster = session.coverageKind === "raster";
  const [tab, setTab] = useState<PaneTab>("overview");
  const [attrRows, setAttrRows] = useState<Record<string, unknown>[] | null>(
    null,
  );
  const [storedFields, setStoredFields] = useState<string[]>([]);
  const [distByField, setDistByField] = useState<
    Record<
      string,
      {
        chartType: string;
        total: number;
        coverage: string;
        bins: { label: string; count: number }[];
      }
    >
  >({});
  const [sampleRows, setSampleRows] = useState<Record<string, unknown>[] | null>(
    null,
  );
  const [sampleTotal, setSampleTotal] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [exploreField, setExploreField] = useState("");
  const [labelField, setLabelField] = useState("");
  const [vizField, setVizField] = useState("");
  const [vizType, setVizType] = useState<ChartType>("histogram");
  const [fieldView, setFieldView] = useState<FieldView>("histogram");
  /** The view the user picked. A field change keeps it when that view still applies. */
  const chosenFieldViewRef = useRef<FieldView | null>(null);
  const [outlierField, setOutlierField] = useState("");
  const [rasterPalette, setRasterPalette] = useState<RasterPaletteRow[] | null>(
    null,
  );
  const [rasterLegend, setRasterLegend] = useState<RasterLegend>(emptyLegend());
  const [pieA, setPieA] = useState("");
  const [rasterNote, setRasterNote] = useState<string | null>(null);
  const [storedCount, setStoredCount] = useState<number | null>(
    session.featureCount ?? null,
  );

  const tierCap = DISPLAY_ROW_CAP;

  useEffect(() => {
    if (!raster) return;
    let cancelled = false;
    const id = window.setTimeout(() => {
      setRasterPalette(null);
      setRasterLegend(emptyLegend());
      setPieA("");
      setRasterNote(null);
      void fetch(
        `/api/projects/${projectId}/layers/${session.projectLayerId}/raster-colors`,
      )
        .then(async (res) => {
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            throw new Error(
              typeof data.detail === "string"
                ? data.detail
                : "Could not read raster colors",
            );
          }
          return data as {
            palette?: RasterPaletteRow[];
            colors?: RasterPaletteRow[];
            legend?: RasterLegend;
            message?: string;
          };
        })
        .then((data) => {
          if (cancelled) return;
          const palette =
            data.palette && data.palette.length
              ? data.palette
              : data.colors || [];
          const legend = data.legend?.columns
            ? {
                columns: data.legend.columns,
                entries: data.legend.entries || {},
                source: data.legend.source,
                charts: data.legend.charts || [],
              }
            : emptyLegend();
          const charts = legend.charts || [];
          const chart =
            charts[charts.length - 1] || legend.columns[0] || "";
          setRasterPalette(palette);
          setRasterLegend(legend);
          setPieA(chart);
          setRasterNote(data.message || null);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          setRasterPalette([]);
          setRasterNote(
            err instanceof Error ? err.message : "Could not read raster colors",
          );
        });
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
  }, [raster, projectId, session.projectLayerId]);

  useEffect(() => {
    if (raster) return;
    let cancelled = false;
    const fromGeo = rowsFromLayer(sourceGeojson);
    const id = window.setTimeout(() => {
      setStoredCount(session.featureCount ?? null);
      if (!fromGeo.length) setLoading(true);
      void (async () => {
        try {
          const res = await fetch(
            `/api/projects/${projectId}/layers/${session.projectLayerId}/attributes?limit=${fromGeo.length ? 1 : tierCap}`,
          );
          if (!res.ok || cancelled) return;
          const data = (await res.json()) as {
            rows?: Record<string, unknown>[];
            fields?: string[];
            totalFeatures?: number;
          };
          if (cancelled) return;
          if (typeof data.totalFeatures === "number" && data.totalFeatures >= 0) {
            setStoredCount(data.totalFeatures);
          }
          if (Array.isArray(data.fields)) {
            setStoredFields(data.fields.filter((name) => typeof name === "string"));
          }
          if (!fromGeo.length) setAttrRows(data.rows || []);
        } catch {
          if (!cancelled && !fromGeo.length) setAttrRows([]);
        } finally {
          if (!cancelled) setLoading(false);
        }
      })();
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
  }, [
    projectId,
    session.featureCount,
    session.projectLayerId,
    sourceGeojson,
    tierCap,
    raster,
  ]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      setDistByField({});
      setStoredFields([]);
      setSampleRows(null);
      setSampleTotal(null);
    }, 0);
    return () => window.clearTimeout(id);
  }, [session.projectLayerId]);

  const liveGeo = session.liveFeatureCollection?.features?.length
    ? session.liveFeatureCollection
    : null;
  const liveOnlyField = (name: string) => {
    if (session.liveOnlyFields?.includes(name)) return true;
    if (session.formulaPlan?.formulas.some((spec) => spec.name === name)) {
      return true;
    }
    return (
      Boolean(liveGeo) &&
      storedFields.length > 0 &&
      !storedFields.includes(name)
    );
  };

  useEffect(() => {
    if (!session.formulaPlan?.formulas.length) return;
    let cancelled = false;
    const id = window.setTimeout(() => {
      void (async () => {
        try {
          const res = await fetch(
            `/api/projects/${projectId}/layers/${session.projectLayerId}/sample?limit=2000`,
          );
          if (!res.ok || cancelled) return;
          const data = (await res.json()) as {
            rows?: Record<string, unknown>[];
            total?: number;
          };
          if (cancelled || !data.rows?.length) return;
          setSampleRows(data.rows);
          if (typeof data.total === "number") setSampleTotal(data.total);
        } catch {
          /* keep the loaded rows */
        }
      })();
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
  }, [projectId, session.projectLayerId, session.formulaPlan]);

  useEffect(() => {
    if (raster) return;
    if (liveGeo && storedFields.length === 0 && !session.liveOnlyFields) return;
    const wanted = [...new Set([exploreField, vizField].filter(Boolean))];
    const pending = wanted.filter(
      (name) => !liveOnlyField(name) && !distByField[name],
    );
    if (!pending.length) return;
    let cancelled = false;
    const id = window.setTimeout(() => {
      void (async () => {
        await Promise.all(
          pending.map(async (name) => {
            try {
              const res = await fetch(
                `/api/projects/${projectId}/layers/${session.projectLayerId}/chart?field=${encodeURIComponent(name)}&chartType=auto`,
              );
              if (!res.ok || cancelled) return;
              const data = (await res.json()) as {
                chartType?: string;
                total?: number;
                coverage?: string;
                bins?: { label: string; count: number }[];
              };
              if (cancelled || !data.bins?.length) return;
              setDistByField((prev) => ({
                ...prev,
                [name]: {
                  chartType: data.chartType || "categorical",
                  total: data.total || 0,
                  coverage: data.coverage || "sample",
                  bins: data.bins || [],
                },
              }));
            } catch {
              /* keep the in-memory chart */
            }
          }),
        );
      })();
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
  }, [
    raster,
    exploreField,
    vizField,
    projectId,
    session.projectLayerId,
    storedFields,
    liveGeo,
    distByField,
    session.liveOnlyFields,
  ]);
  const rows = useMemo(
    () => rowsFromLayer(liveGeo || sourceGeojson, liveGeo ? null : attrRows),
    [liveGeo, sourceGeojson, attrRows],
  );
  const formulaRows = useMemo(() => {
    if (!sampleRows || !session.formulaPlan?.formulas.length) return null;
    return evaluateFormulaSample(session.formulaPlan, sampleRows);
  }, [sampleRows, session.formulaPlan]);

  const summary = useMemo(() => fieldSummary(rows), [rows]);
  const entryCount =
    storedCount != null && storedCount > summary.rowCount
      ? storedCount
      : summary.rowCount;
  const fields = useMemo(() => {
    const discovered = summary.fields.length
      ? summary.fields
      : inferFieldsFromGeoJson(liveGeo || sourceGeojson, 40, {
          preserveOrder: true,
        });
    const order = session.orderedFields;
    if (!order?.length) return discovered;
    const seen = new Set(order);
    return [...order, ...discovered.filter((name) => !seen.has(name))];
  }, [summary.fields, liveGeo, sourceGeojson, session.orderedFields]);
  const numericFields = useMemo(
    () =>
      summary.numericFields.length
        ? summary.numericFields
        : detectNumericFields(rows),
    [summary.numericFields, rows],
  );

  useEffect(() => {
    if (!fields.length) return;
    const id = window.setTimeout(() => {
      const pick = numericFields[0] || fields[0] || "";
      if (!exploreField || !fields.includes(exploreField)) {
        setExploreField(pick);
        setVizField(pick);
      } else if (vizField !== exploreField) {
        setVizField(exploreField);
      }
      if (!outlierField || !numericFields.includes(outlierField)) {
        setOutlierField(numericFields[0] || "");
      }
      const textish = fields.filter((f) => !numericFields.includes(f));
      if (!labelField || !fields.includes(labelField)) {
        setLabelField(textish[0] || fields[0] || "");
      }
    }, 0);
    return () => window.clearTimeout(id);
  }, [
    fields,
    numericFields,
    exploreField,
    vizField,
    outlierField,
    labelField,
  ]);

  function labelFor(name: string) {
    return fieldLabel(name, session.fieldAliases, { useAlias: useFieldAlias });
  }

  const exploreIsNumeric = isNumericColumn(rows, exploreField);
  useEffect(() => {
    if (!exploreField) return;
    const id = window.setTimeout(() => {
      const chosen = chosenFieldViewRef.current;
      const next: FieldView = !chosen
        ? exploreIsNumeric
          ? "histogram"
          : "bar"
        : chosen === "histogram" && !exploreIsNumeric
          ? "bar"
          : chosen;
      setFieldView((current) => (current === next ? current : next));
      if (next === "histogram" || next === "bar" || next === "pie") {
        setVizType((current) => (current === next ? current : next));
      }
    }, 0);
    return () => window.clearTimeout(id);
  }, [exploreField, exploreIsNumeric]);
  const extremesMax = useMemo(
    () =>
      exploreIsNumeric && exploreField
        ? topExtremes(rows, exploreField, "max", 8, labelField || null)
        : [],
    [rows, exploreField, exploreIsNumeric, labelField],
  );
  const extremesMin = useMemo(
    () =>
      exploreIsNumeric && exploreField
        ? topExtremes(rows, exploreField, "min", 8, labelField || null)
        : [],
    [rows, exploreField, exploreIsNumeric, labelField],
  );
  const exploreDist = exploreField ? distByField[exploreField] : undefined;
  const formulaField = (name: string) =>
    Boolean(session.formulaPlan?.formulas.some((spec) => spec.name === name));
  const exploreSampleDist =
    exploreField && formulaRows && formulaField(exploreField)
      ? distributionOf(formulaRows, exploreField)
      : null;
  const frequencies = useMemo(() => {
    if (exploreSampleDist?.bins.length) {
      return exploreSampleDist.bins.map((bin) => ({
        value: bin.label,
        count: bin.count,
      }));
    }
    if (exploreDist?.coverage === "all" && exploreDist.bins.length) {
      return exploreDist.bins.map((bin) => ({
        value: bin.label,
        count: bin.count,
      }));
    }
    return exploreField
      ? valueFrequencies(rows, exploreField, Math.max(1, rows.length))
      : [];
  }, [rows, exploreField, exploreDist, exploreSampleDist]);
  const mostCommon = frequencies.slice(0, 8);
  const leastCommon =
    frequencies.length > 8 ? [...frequencies].reverse().slice(0, 8) : [];

  const vizNumeric = isNumericColumn(rows, vizField);

  useEffect(() => {
    if (fieldView !== "histogram" || vizNumeric) return;
    const id = window.setTimeout(() => {
      setFieldView("bar");
      setVizType("bar");
    }, 0);
    return () => window.clearTimeout(id);
  }, [fieldView, vizNumeric]);

  const vizDist = vizField ? distByField[vizField] : undefined;
  const builtChart = useMemo(() => {
    const titleOf = (name: string) =>
      fieldLabel(name, session.fieldAliases, { useAlias: useFieldAlias });
    if (vizField && formulaRows && formulaField(vizField)) {
      const dist = distributionOf(formulaRows, vizField);
      if (dist?.bins.length) {
        const points = dist.bins.map((bin, index) => ({
          label: bin.label,
          value: bin.count,
          color: seriesColor(undefined, bin.label, index),
        }));
        const type: ChartType =
          dist.chartType === "histogram"
            ? vizType === "bar"
              ? "bar"
              : vizType === "pie"
                ? "pie"
                : "histogram"
            : vizType === "histogram"
              ? "bar"
              : vizType;
        return {
          type,
          points,
          seriesLabels: points.map((point) => point.label),
          error: null,
          xTitle: titleOf(vizField),
          yTitle: "Count",
        };
      }
    }
    if (
      vizField &&
      vizDist?.coverage === "all" &&
      vizDist.bins.length &&
      !(liveGeo && storedFields.length === 0) &&
      !liveOnlyField(vizField)
    ) {
      const points = vizDist.bins.map((bin, index) => ({
        label: bin.label,
        value: bin.count,
        color: seriesColor(undefined, bin.label, index),
      }));
      const type: ChartType =
        vizDist.chartType === "histogram"
          ? vizType === "bar"
            ? "bar"
            : vizType === "pie"
              ? "pie"
              : "histogram"
          : vizType === "histogram"
            ? "bar"
            : vizType;
      return {
        type,
        points,
        seriesLabels: points.map((point) => point.label),
        error: null,
        xTitle: titleOf(vizField),
        yTitle: "Count",
      };
    }
    if (!vizField) {
      return buildChartFromRows(rows, "bar", defaultChartConfig("bar"));
    }
    if (vizType === "histogram") {
      return buildChartFromRows(
        rows,
        "histogram",
        defaultChartConfig("histogram", {
          xField: vizField,
          valueField: vizField,
        }),
        {
          xAxisTitle: titleOf(vizField),
          yAxisTitle: "Count",
        },
        { fieldTitle: titleOf },
      );
    }
    // Category counts: x = field, series = count
    return buildChartFromRows(
      rows,
      vizType,
      defaultChartConfig(vizType, {
        xField: vizField,
        valueField: undefined,
      }),
      {
        xAxisTitle: titleOf(vizField),
        yAxisTitle: "Count",
      },
      { fieldTitle: titleOf },
    );
  }, [
    rows,
    vizField,
    vizType,
    vizDist,
    session.fieldAliases,
    useFieldAlias,
    storedFields,
    liveGeo,
    formulaRows,
    session.liveOnlyFields,
    session.formulaPlan,
  ]);

  const outlierResult = useMemo(
    () =>
      outlierField
        ? iqrOutliers(rows, outlierField, labelField || null)
        : null,
    [rows, outlierField, labelField],
  );

  if (raster) {
    return (
      <FloatingPaneWindow
        title="Quick Analysis"
        open
        geometry={geometry}
        onGeometryChange={onGeometryChange}
        onClose={onClose}
        paneId="quick-analysis"
        minW={560}
        minH={400}
        headerEnd={
          <button
            type="button"
            title="Close"
            className="rounded-md p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
            onClick={onClose}
          >
            <X className="size-3.5" strokeWidth={1.75} />
          </button>
        }
      >
        <div className="flex h-full min-h-0 flex-col gap-2 overflow-hidden px-3 py-3 text-[12px] leading-relaxed text-zinc-600">
          <div className="flex shrink-0 items-center gap-1.5">
            <Sigma
              className="size-3.5 shrink-0 text-teal-700"
              strokeWidth={1.75}
            />
            <p className="min-w-0 flex-1 truncate text-[12px] font-semibold text-zinc-900">
              {session.layerTitle}
            </p>
            <p className="shrink-0 text-[11px] font-medium text-zinc-500">
              Inside the Study Boundary
            </p>
          </div>
          {rasterPalette == null ? (
            <div className="flex items-center gap-2 text-[11px] text-zinc-500">
              <Loader2 className="size-3.5 animate-spin" />
              Counting Cells…
            </div>
          ) : rasterPalette.length === 0 ? (
            <p className="text-[12px] text-zinc-500">
              {rasterNote || "No Colored Cells Inside the Study Boundary."}
            </p>
          ) : rasterLegend.columns.length === 0 ? (
            <RasterChart
              rows={rasterPalette.map((row) => ({
                color: row.color,
                percent: row.percent,
                label: row.color.toUpperCase(),
              }))}
            />
          ) : (
            <RasterChart
              column={pieA}
              columns={rasterLegend.columns}
              onColumn={setPieA}
              rows={aggregateByAttribute(rasterPalette, rasterLegend, pieA)}
            />
          )}
        </div>
      </FloatingPaneWindow>
    );
  }

  const geomLabel = inferGeometryKindLabel(liveGeo || sourceGeojson);
  const dataSource = liveGeo
    ? "Current sheet"
    : sourceGeojson?.features?.length
      ? "Clipped layer"
      : attrRows
        ? "Attribute sample"
        : "—";

  function chartValueField(): string | undefined {
    if (vizType === "histogram") return vizField;
    return undefined;
  }

  return (
    <FloatingPaneWindow
      title="Quick Analysis"
      open
      geometry={geometry}
      onGeometryChange={onGeometryChange}
      onClose={onClose}
      paneId="quick-analysis"
      minW={400}
      minH={480}
      headerEnd={
        <button
          type="button"
          title="Close"
          className="rounded-md p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
          onClick={onClose}
        >
          <X className="size-3.5" strokeWidth={1.75} />
        </button>
      }
    >
      <div className="flex h-full min-h-0 flex-col">
        <div className="shrink-0 border-b border-zinc-100 px-3 py-2">
          <div className="flex items-center gap-1.5">
            <Sigma
              className="size-3.5 shrink-0 text-[var(--accent)]"
              strokeWidth={1.75}
            />
            <p className="min-w-0 flex-1 truncate text-[12px] font-semibold text-zinc-900">
              {session.layerTitle}
            </p>
          </div>
        </div>

        <div className="shrink-0 border-b border-zinc-100 px-3 py-2">
          <div className="flex gap-1 rounded-md bg-zinc-100 p-0.5">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`flex-1 rounded px-1.5 py-1.5 text-[10px] font-medium ${
                  tab === t.id
                    ? "bg-white text-zinc-900 shadow-sm"
                    : "text-zinc-500 hover:text-zinc-700"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-3 py-2.5">
          {loading && !rows.length ? (
            <div className="flex items-center justify-center gap-2 py-10 text-[11px] text-zinc-500">
              <Loader2 className="size-3.5 animate-spin" />
              Loading attributes…
            </div>
          ) : tab === "overview" ? (
            <dl className="grid grid-cols-4 gap-x-2 gap-y-2 rounded-md border border-zinc-200 bg-zinc-50/70 px-2.5 py-2">
              {(
                [
                  ["Entries", entryCount.toLocaleString(), ""],
                  ["Fields", summary.fieldCount.toLocaleString(), ""],
                  ["Numeric", String(summary.numericFields.length), ""],
                  ["Text", String(summary.textFields.length), ""],
                  ["Geometry", geomLabel || "—", "col-span-2"],
                  ["Data", dataSource, "col-span-2"],
                  ["Status", session.status || "—", ""],
                ] as const
              ).map(([label, value, span]) => (
                <div key={label} className={`min-w-0 ${span || ""}`}>
                  <dt className="text-[9px] tracking-wide text-zinc-400 uppercase">
                    {label}
                  </dt>
                  <dd
                    className={`truncate text-[12px] leading-tight font-semibold text-zinc-900 tabular-nums ${
                      label === "Status" ? "capitalize" : ""
                    }`}
                    title={value}
                  >
                    {value}
                  </dd>
                </div>
              ))}
              <div className="col-span-3 min-w-0">
                <dt className="text-[9px] tracking-wide text-zinc-400 uppercase">
                  Catalog id
                </dt>
                <dd
                  className="truncate font-mono text-[10px] font-medium text-zinc-700"
                  title={session.catalogLayerId || undefined}
                >
                  {session.catalogLayerId || "—"}
                </dd>
              </div>
            </dl>
          ) : tab === "field" ? (
            <div className="space-y-2">
              <div className="flex items-center gap-1.5">
                <select
                  aria-label="Field"
                  value={exploreField}
                  onChange={(e) => {
                    const name = e.target.value;
                    setExploreField(name);
                    setVizField(name);
                  }}
                  className="h-7 min-w-0 flex-1 rounded-md border border-zinc-200 bg-white px-2 text-[11px]"
                >
                  {fields.map((f) => (
                    <option key={f} value={f}>
                      {labelFor(f)}
                      {numericFields.includes(f) ? " · #" : ""}
                    </option>
                  ))}
                </select>
                <div className="flex shrink-0 gap-0.5 rounded-md bg-zinc-100 p-0.5">
                  {FIELD_VIEWS.filter(
                    (view) => !view.numericOnly || exploreIsNumeric,
                  ).map((view) => {
                    const Icon = view.icon;
                    const on = fieldView === view.id;
                    const title =
                      view.id === "rank"
                        ? exploreIsNumeric
                          ? "Highest and lowest"
                          : "Most and least common"
                        : view.title;
                    return (
                      <button
                        key={view.id}
                        type="button"
                        title={title}
                        aria-label={title}
                        aria-pressed={on}
                        onClick={() => {
                          chosenFieldViewRef.current = view.id;
                          setFieldView(view.id);
                          if (
                            view.id === "histogram" ||
                            view.id === "bar" ||
                            view.id === "pie"
                          ) {
                            setVizType(view.id);
                          }
                        }}
                        className={`rounded p-1 ${
                          on
                            ? "bg-white text-zinc-900 shadow-sm"
                            : "text-zinc-500 hover:text-zinc-700"
                        }`}
                      >
                        <Icon className="size-3.5" strokeWidth={1.75} />
                      </button>
                    );
                  })}
                </div>
              </div>
              {fieldView === "histogram" ||
              fieldView === "bar" ||
              fieldView === "pie" ? (
                <>
                  <div className="overflow-hidden rounded-md border border-zinc-200 bg-white p-2">
                    <ChartRenderer
                      chart={builtChart}
                      width={Math.max(280, geometry.w - 48)}
                      height={200}
                      hideChrome={false}
                    />
                  </div>
                  <p className="text-[10px] leading-relaxed text-zinc-500">
                    {vizField && formulaRows && formulaField(vizField)
                      ? `Ranges from a random sample of ${formulaRows.length.toLocaleString()} entries${
                          sampleTotal
                            ? ` out of ${sampleTotal.toLocaleString()}`
                            : ""
                        }.`
                      : vizDist?.coverage === "all"
                        ? vizDist.chartType === "histogram"
                          ? `Ranges across all ${vizDist.total.toLocaleString()} entries.`
                          : `Counts across all ${vizDist.total.toLocaleString()} entries.`
                        : vizType === "histogram"
                          ? "Distribution of the loaded rows."
                          : "Counts of the loaded rows."}
                  </p>
                </>
              ) : fieldView === "values" ? (
                <FrequencyList
                  title={
                    exploreDist?.chartType === "histogram" ||
                    exploreSampleDist?.chartType === "histogram"
                      ? "Ranges"
                      : "Values"
                  }
                  rows={frequencies}
                  showCount
                  empty="No values for this field"
                />
              ) : exploreIsNumeric ? (
                <>
                  <div className="flex items-center gap-1.5">
                    <span className="shrink-0 text-[10px] text-zinc-500">
                      Label
                    </span>
                    <select
                      aria-label="Label field"
                      value={labelField}
                      onChange={(e) => setLabelField(e.target.value)}
                      className="h-7 min-w-0 flex-1 rounded-md border border-zinc-200 bg-white px-2 text-[11px]"
                    >
                      {fields.map((f) => (
                        <option key={f} value={f}>
                          {labelFor(f)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <ExtremeList
                    title="Highest"
                    rows={extremesMax}
                    empty="No numeric values"
                  />
                  <ExtremeList
                    title="Lowest"
                    rows={extremesMin}
                    empty="No numeric values"
                  />
                </>
              ) : (
                <>
                  <FrequencyList
                    title="Most common"
                    rows={mostCommon}
                    empty="No values for this field"
                  />
                  {leastCommon.length ? (
                    <FrequencyList
                      title="Least common"
                      rows={leastCommon}
                      empty="No values for this field"
                    />
                  ) : null}
                </>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              {!numericFields.length ? (
                <p className="rounded-md border border-dashed border-zinc-200 bg-zinc-50/70 px-3 py-4 text-center text-[11px] text-zinc-500">
                  No numeric fields to check for outliers.
                </p>
              ) : (
                <>
                  <div className="flex items-center gap-1.5">
                    <span className="shrink-0 text-[10px] text-zinc-500">
                      Field
                    </span>
                    <select
                      aria-label="Numeric field"
                      value={outlierField}
                      onChange={(e) => setOutlierField(e.target.value)}
                      className="h-7 min-w-0 flex-1 rounded-md border border-zinc-200 bg-white px-2 text-[11px]"
                    >
                      {numericFields.map((f) => (
                        <option key={f} value={f}>
                          {labelFor(f)}
                        </option>
                      ))}
                    </select>
                  </div>
                  {!outlierResult ? (
                    <p className="text-[10px] text-zinc-500">
                      Need at least 4 numeric values for IQR fences.
                    </p>
                  ) : (
                    <>
                      <dl className="grid grid-cols-2 gap-2 rounded-md border border-zinc-200 bg-zinc-50/60 px-3 py-2 text-[10px]">
                        <div>
                          <dt className="text-zinc-400">Q1</dt>
                          <dd className="font-medium text-zinc-800">
                            {formatAnalysisNumber(outlierResult.q1)}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-zinc-400">Q3</dt>
                          <dd className="font-medium text-zinc-800">
                            {formatAnalysisNumber(outlierResult.q3)}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-zinc-400">Fence low</dt>
                          <dd className="font-medium text-zinc-800">
                            {formatAnalysisNumber(outlierResult.fenceLow)}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-zinc-400">Fence high</dt>
                          <dd className="font-medium text-zinc-800">
                            {formatAnalysisNumber(outlierResult.fenceHigh)}
                          </dd>
                        </div>
                        <div className="col-span-2">
                          <dt className="text-zinc-400">Outliers</dt>
                          <dd className="font-medium text-zinc-800">
                            {outlierResult.outliers.length} of{" "}
                            {outlierResult.outliers.length +
                              outlierResult.inlierCount}
                          </dd>
                        </div>
                      </dl>
                      <OutlierStrip values={outlierResult.values} />
                      <ExtremeList
                        title="Flagged values"
                        rows={outlierResult.outliers.slice(0, 12)}
                        empty="No clear outliers by IQR"
                      />
                    </>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        {tab === "field" &&
        (fieldView === "histogram" ||
          fieldView === "bar" ||
          fieldView === "pie") ? (
          <div className="flex shrink-0 border-t border-zinc-100 px-3 py-2">
            <button
              type="button"
              disabled={!vizField || Boolean(builtChart.error)}
              onClick={() =>
                onSaveAsChart(vizField, vizType, chartValueField())
              }
              className="btn-accent w-full disabled:opacity-40"
            >
              <BarChart3 className="size-3" strokeWidth={2} />
              Save as Chart
            </button>
          </div>
        ) : null}
      </div>
    </FloatingPaneWindow>
  );
}

function ExtremeList({
  title,
  rows,
  empty,
}: {
  title: string;
  rows: { value: number; label: string }[];
  empty: string;
}) {
  return (
    <div>
      <p className="mb-1 text-[10px] font-semibold tracking-wide text-zinc-400 uppercase">
        {title}
      </p>
      {!rows.length ? (
        <p className="text-[10px] text-zinc-400">{empty}</p>
      ) : (
        <ul className="divide-y divide-zinc-100 overflow-hidden rounded-md border border-zinc-200">
          {rows.map((r, i) => (
            <li
              key={`${r.label}-${r.value}-${i}`}
              className="flex items-center gap-2 bg-white px-2 py-1.5 text-[11px]"
            >
              <span className="min-w-0 flex-1 truncate text-zinc-700">
                {r.label}
              </span>
              <span className="shrink-0 font-medium tabular-nums text-zinc-900">
                {formatAnalysisNumber(r.value)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function FrequencyList({
  title,
  rows,
  empty,
  showCount = false,
}: {
  title: string;
  rows: { value: string; count: number }[];
  empty: string;
  showCount?: boolean;
}) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <div>
      <p className="mb-1 flex items-baseline justify-between gap-2 text-[10px] font-semibold tracking-wide text-zinc-400 uppercase">
        <span>{title}</span>
        {showCount && rows.length ? (
          <span className="font-medium tracking-normal text-zinc-500 normal-case">
            {rows.length.toLocaleString()}
          </span>
        ) : null}
      </p>
      {!rows.length ? (
        <p className="text-[10px] text-zinc-400">{empty}</p>
      ) : (
        <ul className="space-y-1">
          {rows.map((r) => (
            <li key={r.value} className="text-[11px]">
              <div className="mb-0.5 flex items-center justify-between gap-2">
                <span className="min-w-0 truncate text-zinc-700">{r.value}</span>
                <span className="shrink-0 tabular-nums text-zinc-500">
                  {r.count}
                </span>
              </div>
              <div className="h-1 overflow-hidden rounded-full bg-zinc-100">
                <div
                  className="h-full rounded-full bg-[var(--accent)]"
                  style={{ width: `${(r.count / max) * 100}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function OutlierStrip({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const min = values[0]!;
  const max = values[values.length - 1]!;
  const span = max - min || 1;
  const sample = values.filter((_, i) => i % Math.ceil(values.length / 80) === 0);
  return (
    <div className="rounded-md border border-zinc-200 bg-white px-2 py-3">
      <p className="mb-2 text-[10px] text-zinc-400">Distribution</p>
      <div className="relative h-6">
        {sample.map((v, i) => (
          <span
            key={`${v}-${i}`}
            className="absolute top-1/2 size-1 -translate-y-1/2 rounded-full bg-[var(--accent)]/70"
            style={{ left: `${((v - min) / span) * 100}%` }}
          />
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[9px] tabular-nums text-zinc-400">
        <span>{formatAnalysisNumber(min)}</span>
        <span>{formatAnalysisNumber(max)}</span>
      </div>
    </div>
  );
}
