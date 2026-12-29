"use client";

import dynamic from "next/dynamic";
import { useMemo, useState } from "react";
import { ArrowDownAZ, Blend, Plus, Search, Star, X } from "lucide-react";

import { ChartRenderer } from "@/components/workspace/charts/ChartRenderer";
import { buildChartFromRows } from "@/lib/chart-data";
import {
  PLATFORM_DEFAULTS,
  allPalettes,
  effectiveStarredIds,
  categoricalColors,
  deleteCustomPalette,
  findPalette,
  hydrateCustomPalettesFromServer,
  isPaletteStarred,
  newCustomPaletteId,
  palettePreviewColors,
  saveCustomPalette,
  sequentialColors,
  toggleStarPalette,
  type ColorPalette,
  type CustomColorPalette,
} from "@/lib/color-system";
import { getStyleDefaults, type ChartType } from "@/lib/chart-model";
import { useStyleHydrate } from "@/components/home/style/useStyleHydrate";
import { styleTitleCase } from "@/lib/style-title-case";

const PointLibraryPanel = dynamic(
  () =>
    import("@/components/home/style/PointLibraryPanel").then(
      (m) => m.PointLibraryPanel,
    ),
  { ssr: false },
);

const PolygonLibraryPanel = dynamic(
  () =>
    import("@/components/home/style/PolygonLibraryPanel").then(
      (m) => m.PolygonLibraryPanel,
    ),
  { ssr: false },
);

export type StyleKind = "palettes" | "points" | "polygons";
export type StyleScope = "platform" | "mine";

const DEMO_DISTRICTS = [
  { district: "North", population: 48200, density: 12.4, change: 2.1 },
  { district: "East", population: 39100, density: 18.7, change: -0.4 },
  { district: "Central", population: 61500, density: 24.1, change: 1.6 },
  { district: "West", population: 33800, density: 9.8, change: 0.9 },
  { district: "South", population: 44700, density: 15.2, change: 3.4 },
];

const PREVIEW_CHARTS: { id: ChartType; label: string }[] = [
  { id: "bar", label: "Bar" },
  { id: "pie", label: "Pie" },
  { id: "line", label: "Line" },
  { id: "area", label: "Area" },
];

const HEX_RE = /^#([0-9a-fA-F]{6})$/;

type SortMode = "starred" | "alpha" | "color";

function hexHue(hex: string): number {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max === min) return 0;
  const d = max - min;
  let h = 0;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
  else if (max === g) h = ((b - r) / d + 2) / 6;
  else h = ((r - g) / d + 4) / 6;
  return h;
}

function paletteHue(p: ColorPalette): number {
  const colors = p.colors.length ? p.colors : [];
  if (!colors.length) return 0;
  const idx =
    p.interpolation === "diverging"
      ? Math.max(0, Math.floor(colors.length / 4))
      : colors.length - 1;
  return hexHue(colors[idx] || colors[0]!);
}

type Props = {
  kind: StyleKind;
  scope?: StyleScope;
};

export function StyleLibraryPanel({ kind }: Props) {
  if (kind === "points") {
    return <PointLibraryPanel />;
  }
  if (kind === "polygons") {
    return <PolygonLibraryPanel />;
  }
  return <PaletteLibrary />;
}

function PaletteLibrary() {
  const [q, setQ] = useState("");
  const [sortMode, setSortMode] = useState<SortMode>("starred");
  const [selectedId, setSelectedId] = useState<string | null>(
    PLATFORM_DEFAULTS.sequential,
  );
  const { tick, bump } = useStyleHydrate(hydrateCustomPalettesFromServer);
  const [editorOpen, setEditorOpen] = useState(false);
  const [starHint, setStarHint] = useState<string | null>(null);

  const list = useMemo(() => allPalettes("sequential"), [tick]);
  const customList = useMemo(
    () =>
      list.filter(
        (p): p is CustomColorPalette => "custom" in p && !!p.custom,
      ),
    [list],
  );
  const starredIds = useMemo(() => effectiveStarredIds(), [tick]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const matches = needle
      ? list.filter((p) => p.name.toLowerCase().includes(needle))
      : [...list];
    const starredSet = new Set(starredIds);
    const starred = starredIds
      .map((id) => matches.find((p) => p.id === id))
      .filter((p): p is ColorPalette => !!p);
    const rest = matches.filter((p) => !starredSet.has(p.id));
    const byAlpha = (a: ColorPalette, b: ColorPalette) =>
      a.name.localeCompare(b.name);
    const byColor = (a: ColorPalette, b: ColorPalette) =>
      paletteHue(a) - paletteHue(b);
    if (sortMode === "alpha") {
      return [...starred].sort(byAlpha).concat([...rest].sort(byAlpha));
    }
    if (sortMode === "color") {
      return [...starred].sort(byColor).concat([...rest].sort(byColor));
    }
    return starred.concat(rest);
  }, [list, q, sortMode, starredIds]);

  const selected =
    findPalette(selectedId) || filtered[0] || list[0] || null;

  function onToggleStar(id: string) {
    const res = toggleStarPalette(id);
    if (!res.ok) {
      setStarHint(res.reason);
      return;
    }
    setStarHint(null);
    bump();
  }

  return (
    <div className="flex h-[min(720px,calc(100vh-9rem))] overflow-hidden rounded-lg border border-zinc-200 bg-white">
      <aside className="flex w-[280px] shrink-0 flex-col border-r border-zinc-100 bg-[#fafbfc] p-4">
        {starHint ? (
          <p className="mb-2 rounded-md border border-amber-200 bg-amber-50 px-2 py-1.5 text-[11px] text-amber-900">
            {starHint}
          </p>
        ) : null}
        {selected ? (
          <PalettePreview
            palette={selected}
            starred={isPaletteStarred(selected.id)}
            onStar={() => onToggleStar(selected.id)}
            onDelete={
              "custom" in selected && selected.custom
                ? () => {
                    deleteCustomPalette(selected.id);
                    const next = customList.find((p) => p.id !== selected.id);
                    bump();
                    setSelectedId(next?.id ?? PLATFORM_DEFAULTS.sequential);
                  }
                : undefined
            }
          />
        ) : (
          <p className="py-10 text-center text-xs text-zinc-400">
            {styleTitleCase("Select A Palette")}
          </p>
        )}
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="border-b border-zinc-100 px-3 py-2.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[13px] font-semibold text-zinc-900">
              {styleTitleCase("Palettes")}
            </p>
            <button
              type="button"
              title={styleTitleCase("Add")}
              onClick={() => setEditorOpen(true)}
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[12px] font-medium text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
            >
              <Plus className="size-3.5" />
              {styleTitleCase("Add")}
            </button>
          </div>
          <div className="mt-2 flex items-center gap-1.5">
            <label className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-2 py-1">
              <Search className="size-3 shrink-0 text-zinc-400" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={styleTitleCase("Search")}
                className="w-full bg-transparent text-[13px] text-zinc-800 outline-none placeholder:text-zinc-400"
              />
            </label>
            <div className="flex shrink-0 rounded-md border border-zinc-200">
              <button
                type="button"
                title={styleTitleCase("Starred First")}
                onClick={() => setSortMode("starred")}
                className={`rounded-l-md p-1.5 ${
                  sortMode === "starred"
                    ? "bg-zinc-900 text-white"
                    : "text-zinc-500 hover:bg-zinc-50"
                }`}
                aria-pressed={sortMode === "starred"}
              >
                <Star className="size-3" />
              </button>
              <button
                type="button"
                title={styleTitleCase("Alphabetical")}
                onClick={() => setSortMode("alpha")}
                className={`border-x border-zinc-200 p-1.5 ${
                  sortMode === "alpha"
                    ? "bg-zinc-900 text-white"
                    : "text-zinc-500 hover:bg-zinc-50"
                }`}
                aria-pressed={sortMode === "alpha"}
              >
                <ArrowDownAZ className="size-3" />
              </button>
              <button
                type="button"
                title={styleTitleCase("Sort By Color")}
                onClick={() => setSortMode("color")}
                className={`rounded-r-md p-1.5 ${
                  sortMode === "color"
                    ? "bg-zinc-900 text-white"
                    : "text-zinc-500 hover:bg-zinc-50"
                }`}
                aria-pressed={sortMode === "color"}
              >
                <Blend className="size-3" />
              </button>
            </div>
          </div>
        </div>

        <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto p-3">
          {filtered.length === 0 ? (
            <p className="px-2 py-10 text-center text-[11px] text-zinc-400">
              {styleTitleCase("No Palettes Match")}
            </p>
          ) : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3">
              {filtered.map((p) => {
                const active = selected?.id === p.id;
                const starred = isPaletteStarred(p.id);
                return (
                  <div
                    key={p.id}
                    className={`rounded-lg border p-3 ${
                      active
                        ? "border-zinc-400 bg-zinc-50"
                        : "border-zinc-200 hover:border-zinc-300"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedId(p.id)}
                      className="flex w-full cursor-pointer flex-col gap-2 text-left"
                    >
                      <span className="flex h-9 overflow-hidden rounded-sm">
                        {palettePreviewColors(p, 8).map((c, i) => (
                          <span
                            key={`${p.id}-${i}`}
                            className="min-w-0 flex-1"
                            style={{ background: c }}
                          />
                        ))}
                      </span>
                    </button>
                    <div className="mt-2 flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setSelectedId(p.id)}
                        className="min-w-0 flex-1 truncate text-left text-[12px] font-medium text-zinc-800"
                      >
                        {styleTitleCase(p.name)}
                      </button>
                      <button
                        type="button"
                        title={starred ? styleTitleCase("Unstar") : styleTitleCase("Star")}
                        onClick={() => onToggleStar(p.id)}
                        className="shrink-0 rounded p-0.5 text-zinc-400 hover:text-amber-600"
                        aria-pressed={starred}
                      >
                        <Star
                          className={`size-3.5 ${starred ? "fill-amber-400 text-amber-500" : ""}`}
                        />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {editorOpen ? (
        <HexPaletteEditor
          onClose={() => setEditorOpen(false)}
          onSaved={(p) => {
            bump();
            setSelectedId(p.id);
            setEditorOpen(false);
          }}
        />
      ) : null}
    </div>
  );
}

function PalettePreview({
  palette,
  starred,
  onStar,
  onDelete,
}: {
  palette: ColorPalette;
  starred: boolean;
  onStar: () => void;
  onDelete?: () => void;
}) {
  const classes5 = sequentialColors(palette.id, 5, 24);
  const classes8 = categoricalColors(palette.id, 8);
  const seriesMap = Object.fromEntries(
    DEMO_DISTRICTS.map((d, i) => [d.district, classes8[i % classes8.length]!]),
  );

  return (
    <div className="space-y-3.5">
      <div className="flex items-start justify-between gap-2">
        <h2 className="text-[15px] font-semibold text-zinc-900">
          {styleTitleCase(palette.name)}
        </h2>
        <button
          type="button"
          onClick={onStar}
          className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-2 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50"
        >
          <Star
            className={`size-3.5 ${starred ? "fill-amber-400 text-amber-500" : ""}`}
          />
          {starred ? styleTitleCase("Starred") : styleTitleCase("Star")}
        </button>
      </div>

      <div className="overflow-hidden rounded-md">
        <div className="flex h-10">
          {sequentialColors(palette.id, 16, 24).map((c, i) => (
            <div key={i} className="flex-1" style={{ background: c }} />
          ))}
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {classes5.map((c, i) => (
          <div
            key={`${c}-${i}`}
            className="h-8 w-8 rounded-sm ring-1 ring-black/5"
            style={{ background: c }}
          />
        ))}
      </div>

      <div className="space-y-2">
        {PREVIEW_CHARTS.slice(0, 2).map((ch) => {
          const chart = buildChartFromRows(
            DEMO_DISTRICTS,
            ch.id,
            {
              chartType: ch.id,
              xField: "district",
              series: [
                {
                  field: ch.id === "line" || ch.id === "area" ? "change" : "population",
                  label: ch.id === "line" || ch.id === "area" ? "YoY %" : "Population",
                },
              ],
            },
            {
              ...getStyleDefaults(),
              title: ch.label,
              seriesColors: seriesMap,
              legendVisible: false,
              showValueLabels: false,
              ticksVisible: false,
              gridlinesVisible: ch.id !== "pie",
            },
          );
          return (
            <div
              key={ch.id}
              className="overflow-hidden rounded-md border border-zinc-200 bg-white"
            >
              <ChartRenderer
                chart={chart}
                style={{
                  ...getStyleDefaults(),
                  seriesColors: seriesMap,
                  legendVisible: false,
                  showValueLabels: false,
                  ticksVisible: false,
                  gridlinesVisible: ch.id !== "pie",
                  borderWidth: 0,
                }}
                width={248}
                height={110}
                hideChrome
              />
            </div>
          );
        })}
      </div>
      {onDelete ? (
        <button
          type="button"
          onClick={onDelete}
          className="text-[11px] font-medium text-red-600 hover:underline"
        >
          {styleTitleCase("Delete")}
        </button>
      ) : null}
    </div>
  );
}

function HexPaletteEditor({
  onClose,
  onSaved,
}: {
  onClose: () => void;
  onSaved: (p: ColorPalette) => void;
}) {
  const [name, setName] = useState("My Palette");
  const [stops, setStops] = useState<string[]>(["#ffffcc", "#fd8d3c", "#800026"]);
  const [error, setError] = useState<string | null>(null);

  function save() {
    const colors = stops.map((s) => s.trim()).filter((s) => HEX_RE.test(s));
    if (colors.length < 2) {
      setError("Enter at least two #RRGGBB stops.");
      return;
    }
    if (colors.length > 16) {
      setError("At most 16 hex stops.");
      return;
    }
    const saved = saveCustomPalette({
      id: newCustomPaletteId("sequential"),
      name: name.trim() || "My Palette",
      kind: "sequential",
      anchors: [],
      colors,
      interpolation: "sequential",
    });
    onSaved(saved);
  }

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/25 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label={styleTitleCase("New Palette")}
        className="flex max-h-[min(560px,85vh)] w-full max-w-md flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex items-center justify-between border-b border-zinc-100 px-4 py-3">
          <p className="text-[13px] font-semibold text-zinc-900">
            {styleTitleCase("New Palette")}
          </p>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
            aria-label={styleTitleCase("Close")}
          >
            <X className="size-4" />
          </button>
        </header>
        <div className="no-scrollbar min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full rounded-md border border-zinc-200 px-2.5 py-1.5 text-[12px] outline-none focus:border-zinc-400"
            placeholder={styleTitleCase("Name")}
          />
          <div className="flex h-6 overflow-hidden rounded-md">
            {stops.filter((s) => HEX_RE.test(s)).map((c, i) => (
              <div key={`${c}-${i}`} className="flex-1" style={{ background: c }} />
            ))}
          </div>
          <div className="space-y-1.5">
            {stops.map((s, i) => (
              <div key={i} className="flex items-center gap-2">
                <input
                  type="color"
                  value={HEX_RE.test(s) ? s : "#888888"}
                  onChange={(e) => {
                    const next = [...stops];
                    next[i] = e.target.value;
                    setStops(next);
                  }}
                  className="h-8 w-9 cursor-pointer appearance-none rounded-md border border-zinc-200 bg-transparent p-0 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-md [&::-webkit-color-swatch]:border-none"
                />
                <input
                  value={s}
                  onChange={(e) => {
                    const next = [...stops];
                    next[i] = e.target.value;
                    setStops(next);
                  }}
                  className="min-w-0 flex-1 rounded-md border border-zinc-200 px-2 py-1 font-mono text-[11px] outline-none focus:border-zinc-400"
                  placeholder="#RRGGBB"
                />
                {stops.length > 2 ? (
                  <button
                    type="button"
                    onClick={() => setStops(stops.filter((_, j) => j !== i))}
                    className="text-[10px] text-zinc-400 hover:text-red-600"
                  >
                    Remove
                  </button>
                ) : null}
              </div>
            ))}
          </div>
          {stops.length < 16 ? (
            <button
              type="button"
              onClick={() => setStops((prev) => [...prev, "#808080"])}
              className="inline-flex items-center gap-1 text-[11px] text-zinc-600 hover:text-zinc-900"
            >
              <Plus className="size-3" />
              {styleTitleCase("Add Stop")}
            </button>
          ) : null}
          {error ? <p className="text-[11px] text-red-600">{error}</p> : null}
        </div>
        <footer className="flex justify-end gap-2 border-t border-zinc-100 px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md px-3 py-1.5 text-[11px] font-medium text-zinc-600 hover:bg-zinc-50"
          >
            {styleTitleCase("Cancel")}
          </button>
          <button
            type="button"
            onClick={save}
            className="rounded-md bg-zinc-900 px-3 py-1.5 text-[11px] font-medium text-white hover:bg-zinc-800"
          >
            {styleTitleCase("Save Palette")}
          </button>
        </footer>
      </div>
    </div>
  );
}
