"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, LayoutGrid, Plus, Trash2 } from "lucide-react";

import { resolveStyleFilter } from "@/components/home/style/StyleFolderBar";
import { useStyleHydrate } from "@/components/home/style/useStyleHydrate";
import { StyleMoreDialog } from "@/components/ui/StyleMoreDialog";
import { orderByRotation, promotePickerRotation, readPickerRotation } from "@/lib/picker-rotation";
import { styleTitleCase } from "@/lib/style-title-case";

import {
  PALETTE_FOLDERS,
  PLATFORM_DEFAULTS,
  allPalettes,
  deleteCustomPalette,
  findPalette,
  hydrateCustomPalettesFromServer,
  newCustomPaletteId,
  palettePreviewColors,
  saveCustomPalette,
  setPreferredPaletteId,
  starredPalettes,
  type ColorPalette,
  type CustomColorPalette,
  type PaletteKind,
} from "@/lib/color-system";

type Props = {
  kind: PaletteKind;
  value?: string | null;
  onChange: (paletteId: string, colors: string[]) => void;
  /** How many featured chips before “More”. */
  featuredLimit?: number;
  /** Resolve colors for apply (e.g. class count / matrix size). */
  resolveColors: (palette: ColorPalette) => string[];
  className?: string;
};

function PreviewStrip({
  colors,
  className = "h-3.5 w-14 rounded-full",
}: {
  colors: string[];
  className?: string;
}) {
  const gradient =
    colors.length > 1
      ? `linear-gradient(90deg, ${colors.join(", ")})`
      : colors[0] || "#e4e4e7";
  return (
    <span
      className={`block overflow-hidden ${className}`}
      style={{ background: gradient }}
    />
  );
}

export function PalettePicker({
  kind,
  value,
  onChange,
  featuredLimit = 10,
  resolveColors,
  className = "",
}: Props) {
  const [libraryOpen, setLibraryOpen] = useState(false);
  const rotationKey = `palette:${kind}:${featuredLimit}`;
  const [savedIds, setSavedIds] = useState<string[] | null>(null);
  const { tick } = useStyleHydrate(hydrateCustomPalettesFromServer);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSavedIds(readPickerRotation(rotationKey));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [rotationKey]);
  const featured = useMemo(() => {
    const catalog = allPalettes(kind);
    const starred = starredPalettes(kind);
    const defaults = starred.length ? starred : catalog;
    const known = new Map<string, ColorPalette>();
    for (const palette of defaults) known.set(palette.id, palette);
    for (const palette of catalog) known.set(palette.id, palette);
    return orderByRotation(savedIds, defaults, featuredLimit, (id) => known.get(id));
  }, [kind, featuredLimit, savedIds, tick]);

  function pick(p: ColorPalette) {
    try {
      setPreferredPaletteId(kind, p.id);
    } catch {
      /* localStorage */
    }
    onChange(p.id, resolveColors(p));
  }

  return (
    <div
      className={`space-y-1 ${className}`}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="flex flex-wrap items-center gap-1">
        {featured.map((p) => {
          const active = value === p.id;
          return (
            <button
              key={p.id}
              type="button"
              title={p.name}
              onClick={() => pick(p)}
              className={`inline-flex h-7 cursor-pointer items-center gap-1 rounded px-1.5 transition ${
                active
                  ? "bg-[var(--accent-soft)] ring-1 ring-[var(--accent-ring)]"
                  : "hover:bg-zinc-100"
              }`}
            >
              <PreviewStrip colors={palettePreviewColors(p, 16)} />
            </button>
          );
        })}
        <button
          type="button"
          title="Color Library"
          onClick={() => setLibraryOpen(true)}
          className="inline-flex h-7 cursor-pointer items-center gap-1 rounded px-2 text-[11px] font-medium text-zinc-500 transition hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]"
        >
          <LayoutGrid className="size-3" strokeWidth={1.75} />
          {styleTitleCase("More")}
        </button>
      </div>

      {libraryOpen ? (
        <PaletteLibraryPane
          kind={kind}
          value={value}
          onClose={() => setLibraryOpen(false)}
          onSelect={(p) => {
            setSavedIds(
              promotePickerRotation(
                rotationKey,
                p.id,
                featured.map((item) => item.id),
                featuredLimit,
              ),
            );
            pick(p);
            setLibraryOpen(false);
          }}
          resolveColors={resolveColors}
        />
      ) : null}
    </div>
  );
}

function isCustomPalette(p: ColorPalette): p is CustomColorPalette {
  return "custom" in p && !!p.custom;
}

function matchesPaletteFolder(p: ColorPalette, folder: string): boolean {
  if (folder === "all") return true;
  if (folder === "custom") return isCustomPalette(p);
  if (isCustomPalette(p)) return false;
  const interp = p.interpolation || "sequential";
  return interp === folder;
}

function PaletteLibraryPane({
  kind,
  value,
  onClose,
  onSelect,
  resolveColors: _resolveColors,
}: {
  kind: PaletteKind;
  value?: string | null;
  onClose: () => void;
  onSelect: (p: ColorPalette) => void;
  resolveColors: (palette: ColorPalette) => string[];
}) {
  const [tab, setTab] = useState<"library" | "custom">("library");
  const [q, setQ] = useState("");
  const [folder, setFolder] = useState("all");
  const { tick, bump } = useStyleHydrate(hydrateCustomPalettesFromServer);
  const list = useMemo(() => allPalettes(kind), [kind, tick]);
  const folders = kind === "bivariate" ? PALETTE_FOLDERS.filter((f) => f.id === "custom") : PALETTE_FOLDERS;
  const filterId = resolveStyleFilter(folder, folders);
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return list.filter((p) => {
      if (!matchesPaletteFolder(p, filterId)) return false;
      if (!needle) return true;
      return p.name.toLowerCase().includes(needle);
    });
  }, [filterId, list, q]);

  return (
    <StyleMoreDialog
      title={styleTitleCase("Color Library")}
      onClose={onClose}
      search={q}
      onSearch={setQ}
      folders={folders}
      folder={filterId}
      onFolder={setFolder}
      headerEnd={
        <button
          type="button"
          title={styleTitleCase("Add Palette")}
          onClick={() => setTab(tab === "custom" ? "library" : "custom")}
          className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
        >
          <Plus className="size-3.5" />
        </button>
      }
    >
      {tab === "custom" ? (
        <CustomPaletteEditor
          kind={kind}
          value={value}
          refreshKey={tick}
          onSelect={onSelect}
          onChanged={bump}
        />
      ) : filtered.length === 0 ? (
        <p className="px-2 py-8 text-center text-[11px] text-zinc-400">
          {styleTitleCase("No Palettes Match")}
        </p>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(148px,1fr))] gap-2">
          {filtered.map((p) => {
            const active = value === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => onSelect(p)}
                className={`flex flex-col gap-1.5 rounded-md border px-2 py-2 text-left hover:bg-[var(--accent-soft)] ${
                  active
                    ? "border-[var(--accent-ring)] bg-[var(--accent-soft)]"
                    : "border-zinc-200"
                }`}
              >
                <PreviewStrip
                  colors={palettePreviewColors(p, 16)}
                  className="h-6 w-full rounded-sm"
                />
                <span className="flex items-center gap-1">
                  <span className="min-w-0 flex-1 truncate text-[10px] font-medium text-zinc-800">
                    {styleTitleCase(p.name)}
                  </span>
                  {active ? (
                    <Check className="size-3 shrink-0 text-[var(--accent)]" />
                  ) : null}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </StyleMoreDialog>
  );
}

function PaletteRow({
  palette,
  active,
  onSelect,
  onDelete,
}: {
  palette: ColorPalette;
  active: boolean;
  onSelect: () => void;
  onDelete?: () => void;
}) {
  return (
    <li className="flex items-center gap-1">
      <button
        type="button"
        onClick={onSelect}
        className={`flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded px-1.5 py-1.5 text-left transition hover:bg-[var(--accent-soft)] ${
          active ? "bg-[var(--accent-soft)]" : ""
        }`}
      >
        <PreviewStrip colors={palettePreviewColors(palette, 6)} />
        <span className="min-w-0 flex-1 truncate text-[10px] font-medium text-zinc-800">
          {palette.name}
        </span>
        {active ? (
          <Check className="size-3 shrink-0 text-[var(--accent)]" />
        ) : null}
      </button>
      {onDelete ? (
        <button
          type="button"
          title="Delete Palette"
          onClick={onDelete}
          className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-red-600"
        >
          <Trash2 className="size-3" />
        </button>
      ) : null}
    </li>
  );
}

function CustomPaletteEditor({
  kind,
  value,
  refreshKey,
  onSelect,
  onChanged,
}: {
  kind: PaletteKind;
  value?: string | null;
  refreshKey: number;
  onSelect: (p: ColorPalette) => void;
  onChanged: () => void;
}) {
  const customs = useMemo(
    () =>
      allPalettes(kind).filter(
        (p): p is CustomColorPalette => "custom" in p && !!p.custom,
      ),
    [kind, refreshKey],
  );
  const [draftName, setDraftName] = useState("My Palette");
  const [draftColors, setDraftColors] = useState<string[]>(() => {
    const seed = findPalette(
      kind === "bivariate"
        ? PLATFORM_DEFAULTS.bivariate
        : PLATFORM_DEFAULTS.sequential,
    );
    return seed ? [...seed.colors].slice(0, kind === "bivariate" ? 9 : 5) : ["#ffffcc", "#800026"];
  });

  function addColor() {
    setDraftColors((c) => [...c, "#808080"]);
  }

  function save() {
    const colors =
      kind === "bivariate"
        ? draftColors.slice(0, 9)
        : draftColors.filter(Boolean);
    if (colors.length < 2) return;
    const saved = saveCustomPalette({
      id: newCustomPaletteId(kind),
      name: draftName.trim() || "My Palette",
      kind,
      anchors: [],
      colors,
      matrix3: kind === "bivariate" ? colors.slice(0, 9) : undefined,
    });
    onChanged();
    onSelect(saved);
  }

  return (
    <div className="space-y-3">
      {customs.length ? (
        <ul className="space-y-0.5">
          {customs.map((p) => (
            <PaletteRow
              key={p.id}
              palette={p}
              active={value === p.id}
              onSelect={() => onSelect(p)}
              onDelete={() => {
                deleteCustomPalette(p.id);
                onChanged();
              }}
            />
          ))}
        </ul>
      ) : (
        <p className="px-1 text-[10px] text-zinc-500">
          No custom palettes yet. Add ordered #RRGGBB stops below, or open Home → Style.
        </p>
      )}

      <div className="space-y-2 rounded border border-zinc-100 bg-zinc-50/60 p-2">
        <p className="text-[9px] font-semibold tracking-wide text-zinc-500 uppercase">
          New Palette
        </p>
        <input
          value={draftName}
          onChange={(e) => setDraftName(e.target.value)}
          className="w-full rounded border-0 bg-white px-1.5 py-1 text-[10px] text-zinc-800 outline-none ring-1 ring-zinc-200 focus:ring-[var(--accent-ring)]"
          placeholder="Name"
        />
        <div className="flex flex-wrap gap-1">
          {draftColors.map((c, i) => (
            <input
              key={`${i}-${c}`}
              type="color"
              value={c}
              onChange={(e) => {
                const next = [...draftColors];
                next[i] = e.target.value;
                setDraftColors(next);
              }}
              className="h-6 w-7 cursor-pointer appearance-none rounded-sm border border-zinc-200 bg-transparent p-0 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-sm [&::-webkit-color-swatch]:border-none"
            />
          ))}
          {kind !== "bivariate" || draftColors.length < 9 ? (
            <button
              type="button"
              onClick={addColor}
              className="inline-flex h-6 items-center gap-0.5 rounded px-1.5 text-[9px] text-zinc-500 hover:bg-white"
            >
              <Plus className="size-2.5" />
              Add
            </button>
          ) : null}
        </div>
        <button
          type="button"
          onClick={save}
          className="rounded bg-zinc-900 px-2 py-1 text-[10px] font-medium text-white hover:bg-zinc-800"
        >
          Save Palette
        </button>
      </div>
    </div>
  );
}
