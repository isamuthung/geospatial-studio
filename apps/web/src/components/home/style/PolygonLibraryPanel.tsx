"use client";

import { useMemo, useState } from "react";
import { ArrowDownAZ, Plus, Search, Star } from "lucide-react";

import { StyleColorField } from "@/components/home/style/StyleColorField";
import {
  StyleFolderBar,
  resolveStyleFilter,
} from "@/components/home/style/StyleFolderBar";
import { styleTitleCase } from "@/lib/style-title-case";
import { useStyleHydrate } from "@/components/home/style/useStyleHydrate";
import {
  POLYGON_FOLDERS,
  PolygonPreviewMap,
  PolygonSwatch,
  allPlatformPolygonFills,
  deleteCustomPolygonFill,
  effectiveStarredPolygonIds,
  hydratePolygonFillsFromServer,
  isPolygonFillStarred,
  polygonFillColor,
  resetPolygonFillColor,
  saveCustomPolygonFill,
  setPolygonFillColor,
  toggleStarPolygonFill,
  type PlatformPolygonFill,
} from "@/lib/polygon-fills";

type SortMode = "starred" | "alpha";

const HEX = /^#([0-9a-fA-F]{6})$/;

export function PolygonLibraryPanel() {
  const [q, setQ] = useState("");
  const [sortMode, setSortMode] = useState<SortMode>("starred");
  const [folder, setFolder] = useState<string>("all");
  const [selectedId, setSelectedId] = useState<string | null>("poly-park");
  const { tick, bump } = useStyleHydrate(hydratePolygonFillsFromServer);
  const [starHint, setStarHint] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [addName, setAddName] = useState("My fill");
  const [addHex, setAddHex] = useState("#4f46e5");
  const [addPattern, setAddPattern] = useState<
    "solid" | "hatch" | "crosshatch" | "dots" | "stripes" | "stipple"
  >("solid");

  const starredIds = useMemo(() => effectiveStarredPolygonIds(), [tick]);
  const platform = allPlatformPolygonFills();
  const filterId = resolveStyleFilter(folder, POLYGON_FOLDERS);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    let list = platform;
    if (filterId !== "all") {
      list = list.filter((p) => p.folder === filterId || p.group === filterId);
    }
    if (needle) {
      list = list.filter(
        (p) =>
          p.name.toLowerCase().includes(needle) ||
          p.folder.toLowerCase().includes(needle),
      );
    }
    const starredSet = new Set(starredIds);
    const starred = starredIds
      .map((id) => list.find((p) => p.id === id))
      .filter((p): p is PlatformPolygonFill => !!p);
    const rest = list.filter((p) => !starredSet.has(p.id));
    const byAlpha = (a: PlatformPolygonFill, b: PlatformPolygonFill) =>
      a.name.localeCompare(b.name);
    if (sortMode === "alpha") {
      return [...starred].sort(byAlpha).concat([...rest].sort(byAlpha));
    }
    return starred.concat(rest);
  }, [filterId, platform, q, sortMode, starredIds]);

  const selected =
    platform.find((p) => p.id === selectedId) || filtered[0] || null;

  function onToggleStar(id: string) {
    const res = toggleStarPolygonFill(id);
    if (!res.ok) {
      setStarHint(res.reason);
      return;
    }
    setStarHint(null);
    bump();
  }

  function onAdd() {
    const hex = addHex.trim().toLowerCase();
    if (!HEX.test(hex)) {
      setStarHint("Use a 6-digit hex color like #4f46e5.");
      return;
    }
    const texture = addPattern !== "solid";
    const saved = saveCustomPolygonFill({
      id: `poly-custom-${Date.now().toString(36)}`,
      name: addName.trim() || (texture ? "My texture" : "My fill"),
      folder: texture ? "patterns" : "custom",
      group: texture ? "patterns" : "custom",
      fill: hex,
      pattern: addPattern,
      custom: true,
    });
    bump();
    setSelectedId(saved.id);
    setAddOpen(false);
    setStarHint(null);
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
          <PolygonPreview
            fill={selected}
            color={polygonFillColor(selected)}
            starred={isPolygonFillStarred(selected.id)}
            onStar={() => onToggleStar(selected.id)}
            onDelete={
              selected.custom
                ? () => {
                    deleteCustomPolygonFill(selected.id);
                    bump();
                    setSelectedId("poly-park");
                  }
                : undefined
            }
            onColor={(hex) => {
              if (hex.toLowerCase() === selected.fill.toLowerCase()) {
                resetPolygonFillColor(selected.id);
              } else {
                setPolygonFillColor(selected.id, hex);
              }
              bump();
            }}
          />
        ) : (
          <p className="py-10 text-center text-xs text-zinc-400">
            {styleTitleCase("Select A Fill")}
          </p>
        )}
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="border-b border-zinc-100 px-3 py-2.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[13px] font-semibold text-zinc-900">
              {styleTitleCase("Polygons")}
            </p>
            <button
              type="button"
              title={styleTitleCase("Add")}
              onClick={() => setAddOpen((v) => !v)}
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[12px] font-medium text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
            >
              <Plus className="size-3.5" />
              {styleTitleCase("Add")}
            </button>
          </div>
          {addOpen ? (
            <div className="mt-2 space-y-1.5 rounded-md border border-zinc-200 bg-zinc-50 p-2">
              <input
                value={addName}
                onChange={(e) => setAddName(e.target.value)}
                placeholder={styleTitleCase("Name")}
                className="w-full rounded border border-zinc-200 bg-white px-2 py-1 text-[11px] text-zinc-800 outline-none"
              />
              <div className="flex items-center gap-1.5">
                <input
                  type="color"
                  value={HEX.test(addHex) ? addHex : "#4f46e5"}
                  onChange={(e) => setAddHex(e.target.value)}
                  className="h-7 w-8 cursor-pointer appearance-none rounded-sm border border-zinc-200 bg-transparent p-0 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-sm [&::-webkit-color-swatch]:border-none"
                />
                <input
                  value={addHex}
                  onChange={(e) => setAddHex(e.target.value)}
                  placeholder="#4f46e5"
                  className="min-w-0 flex-1 rounded border border-zinc-200 bg-white px-2 py-1 font-mono text-[11px] text-zinc-800 outline-none"
                />
                <button
                  type="button"
                  onClick={onAdd}
                  className="rounded bg-zinc-900 px-2 py-1 text-[10px] font-medium text-white"
                >
                  {styleTitleCase("Add")}
                </button>
              </div>
              <select
                value={addPattern}
                onChange={(e) =>
                  setAddPattern(
                    e.target.value as
                      | "solid"
                      | "hatch"
                      | "crosshatch"
                      | "dots"
                      | "stripes"
                      | "stipple",
                  )
                }
                className="w-full rounded border border-zinc-200 bg-white px-2 py-1 text-[11px] text-zinc-800 outline-none"
                aria-label={styleTitleCase("Kind")}
              >
                <option value="solid">{styleTitleCase("Color")}</option>
                <option value="hatch">{styleTitleCase("Hatch")}</option>
                <option value="crosshatch">{styleTitleCase("Crosshatch")}</option>
                <option value="dots">{styleTitleCase("Dots")}</option>
                <option value="stripes">{styleTitleCase("Stripes")}</option>
                <option value="stipple">{styleTitleCase("Stipple")}</option>
              </select>
            </div>
          ) : null}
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
                className={`rounded-r-md border-l border-zinc-200 p-1.5 ${
                  sortMode === "alpha"
                    ? "bg-zinc-900 text-white"
                    : "text-zinc-500 hover:bg-zinc-50"
                }`}
                aria-pressed={sortMode === "alpha"}
              >
                <ArrowDownAZ className="size-3" />
              </button>
            </div>
          </div>
          <div className="mt-2">
            <StyleFolderBar
              folders={POLYGON_FOLDERS}
              value={filterId}
              onChange={setFolder}
            />
          </div>
        </div>

        <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto p-3">
          {filtered.length === 0 ? (
            <p className="px-2 py-10 text-center text-[11px] text-zinc-400">
              {styleTitleCase("No Fills Match")}
            </p>
          ) : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-3">
              {filtered.map((p) => {
                const active = selected?.id === p.id;
                const starred = isPolygonFillStarred(p.id);
                const color = polygonFillColor(p);
                return (
                  <div
                    key={`${p.id}-${tick}`}
                    className={`rounded-lg border p-2 ${
                      active
                        ? "border-zinc-400 bg-zinc-50"
                        : "border-zinc-200 hover:border-zinc-300"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedId(p.id)}
                      className="flex h-[104px] w-full cursor-pointer items-center justify-center"
                    >
                      <PolygonSwatch fill={p} color={color} size={92} />
                    </button>
                    <div className="mt-1 flex items-center gap-1">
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
    </div>
  );
}

function PolygonPreview({
  fill,
  color,
  starred,
  onStar,
  onDelete,
  onColor,
}: {
  fill: PlatformPolygonFill;
  color: string;
  starred: boolean;
  onStar: () => void;
  onDelete?: () => void;
  onColor: (hex: string) => void;
}) {
  return (
    <div className="space-y-3.5">
      <div className="flex items-start justify-between gap-2">
        <h2 className="text-[15px] font-semibold text-zinc-900">
          {styleTitleCase(fill.name)}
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

      <PolygonPreviewMap fill={fill} color={color} />

      <StyleColorField
        value={color}
        defaultValue={fill.fill}
        onChange={onColor}
      />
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
