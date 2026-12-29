"use client";

import { useMemo, useRef, useState } from "react";
import { ArrowDownAZ, Plus, Search, Star } from "lucide-react";

import {
  POINT_FOLDERS,
  PointGlyph,
  allPlatformPointIcons,
  defaultPointColor,
  deleteCustomPointIcon,
  effectiveStarredPointIds,
  hydratePointIconsFromServer,
  isPointIconStarred,
  pointColor,
  resetPointIconColor,
  saveCustomPointIcon,
  setPointIconColor,
  toggleStarPointIcon,
  type PlatformPointIcon,
} from "@/lib/point-icons";
import { StyleColorField } from "@/components/home/style/StyleColorField";
import {
  StyleFolderBar,
  resolveStyleFilter,
} from "@/components/home/style/StyleFolderBar";
import { useStyleHydrate } from "@/components/home/style/useStyleHydrate";
import { styleTitleCase } from "@/lib/style-title-case";

type SortMode = "starred" | "alpha";

export function PointLibraryPanel() {
  const [q, setQ] = useState("");
  const [sortMode, setSortMode] = useState<SortMode>("starred");
  const [folder, setFolder] = useState<string>("all");
  const [selectedId, setSelectedId] = useState<string | null>("pt-map-pin");
  const { tick, bump } = useStyleHydrate(hydratePointIconsFromServer);
  const [starHint, setStarHint] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const starredIds = useMemo(() => effectiveStarredPointIds(), [tick]);
  const platform = allPlatformPointIcons();
  const filterId = resolveStyleFilter(folder, POINT_FOLDERS);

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
          p.group.toLowerCase().includes(needle) ||
          p.folder.toLowerCase().includes(needle),
      );
    }
    const starredSet = new Set(starredIds);
    const starred = starredIds
      .map((id) => list.find((p) => p.id === id))
      .filter((p): p is PlatformPointIcon => !!p);
    const rest = list.filter((p) => !starredSet.has(p.id));
    const byAlpha = (a: PlatformPointIcon, b: PlatformPointIcon) =>
      a.name.localeCompare(b.name);
    if (sortMode === "alpha") {
      return [...starred].sort(byAlpha).concat([...rest].sort(byAlpha));
    }
    return starred.concat(rest);
  }, [filterId, platform, q, sortMode, starredIds]);

  const selected =
    platform.find((p) => p.id === selectedId) || filtered[0] || null;

  function onToggleStar(id: string) {
    const res = toggleStarPointIcon(id);
    if (!res.ok) {
      setStarHint(res.reason);
      return;
    }
    setStarHint(null);
    bump();
  }

  function onUpload(file: File) {
    if (file.size > 120_000) {
      setStarHint("Keep icon files under 120 KB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || "");
      if (!dataUrl.startsWith("data:image/")) {
        setStarHint("Use a PNG or SVG image.");
        return;
      }
      const saved = saveCustomPointIcon({
        id: `pt-custom-${Date.now().toString(36)}`,
        name: file.name.replace(/\.[^.]+$/, "") || "My icon",
        folder: "custom",
        group: "custom",
        glyph: "upload",
        dataUrl,
        custom: true,
      });
      bump();
      setSelectedId(saved.id);
      setStarHint(null);
    };
    reader.readAsDataURL(file);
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
          <PointPreview
            icon={selected}
            color={pointColor(selected)}
            starred={isPointIconStarred(selected.id)}
            onStar={() => onToggleStar(selected.id)}
            onDelete={
              selected.custom
                ? () => {
                    deleteCustomPointIcon(selected.id);
                    bump();
                    setSelectedId("pt-map-pin");
                  }
                : undefined
            }
            onColor={(hex) => {
              if (hex.toLowerCase() === defaultPointColor(selected).toLowerCase()) {
                resetPointIconColor(selected.id);
              } else {
                setPointIconColor(selected.id, hex);
              }
              bump();
            }}
          />
        ) : (
          <p className="py-10 text-center text-xs text-zinc-400">
            {styleTitleCase("Select An Icon")}
          </p>
        )}
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="border-b border-zinc-100 px-3 py-2.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[13px] font-semibold text-zinc-900">
              {styleTitleCase("Points")}
            </p>
            <button
              type="button"
              title={styleTitleCase("Upload")}
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[12px] font-medium text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
            >
              <Plus className="size-3.5" />
              {styleTitleCase("Upload")}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/svg+xml,image/webp"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) onUpload(f);
              }}
            />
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
              folders={POINT_FOLDERS}
              value={filterId}
              onChange={setFolder}
            />
          </div>
        </div>

        <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto p-3">
          {filtered.length === 0 ? (
            <p className="px-2 py-10 text-center text-[11px] text-zinc-400">
              {styleTitleCase("No Icons Match")}
            </p>
          ) : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(132px,1fr))] gap-3">
              {filtered.map((p) => {
                const active = selected?.id === p.id;
                const starred = isPointIconStarred(p.id);
                return (
                  <div
                    key={p.id}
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
                      <PointGlyph icon={p} size={88} color={pointColor(p)} />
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

function PointPreview({
  icon,
  color,
  starred,
  onStar,
  onDelete,
  onColor,
}: {
  icon: PlatformPointIcon;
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
          {styleTitleCase(icon.name)}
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

      <div
        className="flex h-40 items-center justify-center rounded-xl border border-zinc-200 bg-white"
        style={{ boxShadow: `inset 0 0 0 1px ${color}22` }}
      >
        <PointGlyph icon={icon} size={72} color={color} />
      </div>

      <StyleColorField
        value={color}
        defaultValue={defaultPointColor(icon)}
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
