"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, LayoutGrid } from "lucide-react";

import { resolveStyleFilter } from "@/components/home/style/StyleFolderBar";
import { StyleMoreDialog } from "@/components/ui/StyleMoreDialog";
import { PointGlyph } from "@/lib/point-icons";
import {
  PLAIN_POINT_ICON_ID,
  iconIdUsesBadge,
  isPlainPointIconId,
} from "@/lib/point-icon-kind";
import {
  POINT_FOLDERS,
  allPlatformPointIcons,
  hydratePointIconsFromServer,
  starredPointIcons,
  type PlatformPointIcon,
} from "@/lib/point-icons";
import { patternNeedsImage } from "@/lib/polygon-fills/map-pattern";
import { PolygonSwatch } from "@/lib/polygon-fills";
import {
  POLYGON_FOLDERS,
  allPlatformPolygonFills,
  hydratePolygonFillsFromServer,
  polygonFillColor,
  resolvePolygonFill,
  starredPolygonFills,
  type PlatformPolygonFill,
} from "@/lib/polygon-fills";
import { useStyleHydrate } from "@/components/home/style/useStyleHydrate";
import { orderByRotation, promotePickerRotation, readPickerRotation } from "@/lib/picker-rotation";
import { styleTitleCase } from "@/lib/style-title-case";

export function PointIconPicker({
  value,
  onChange,
}: {
  value?: string | null;
  onChange: (icon: PlatformPointIcon) => void;
}) {
  const { tick } = useStyleHydrate(hydratePointIconsFromServer);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [folder, setFolder] = useState("all");
  const featured = useMemo(() => starredPointIcons(), [tick]);
  const all = useMemo(() => allPlatformPointIcons(), [tick]);
  const filterId = resolveStyleFilter(folder, POINT_FOLDERS);
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    let list = all;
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
    return list;
  }, [all, filterId, q]);

  return (
    <div className="space-y-1" onPointerDown={(e) => e.stopPropagation()}>
      <div className="flex flex-wrap items-center gap-1">
        {featured.map((icon) => {
          const active = isPlainPointIconId(value)
            ? icon.id === PLAIN_POINT_ICON_ID
            : value === icon.id;
          return (
            <button
              key={icon.id}
              type="button"
              title={styleTitleCase(icon.name)}
              onClick={() => onChange(icon)}
              className={`inline-flex size-8 cursor-pointer items-center justify-center rounded ${
                active
                  ? "bg-[var(--accent-soft)] ring-1 ring-[var(--accent-ring)]"
                  : "hover:bg-zinc-100"
              }`}
            >
              <PointIconPreview icon={icon} size={15} compact />
            </button>
          );
        })}
        <button
          type="button"
          title="Icon library"
          onClick={() => setOpen(true)}
          className="inline-flex h-7 cursor-pointer items-center gap-1 rounded px-2 text-[11px] font-medium text-zinc-500 transition hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]"
        >
          <LayoutGrid className="size-3" strokeWidth={1.75} />
          {styleTitleCase("More")}
        </button>
      </div>
      {open ? (
        <StyleMoreDialog
          title={styleTitleCase("Point Icons")}
          onClose={() => setOpen(false)}
          search={q}
          onSearch={setQ}
          folders={POINT_FOLDERS}
          folder={filterId}
          onFolder={setFolder}
        >
          {filtered.length === 0 ? (
            <p className="px-2 py-8 text-center text-[11px] text-zinc-400">
              {styleTitleCase("No Icons Match")}
            </p>
          ) : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(88px,1fr))] gap-2">
              {filtered.map((icon) => {
                const active = isPlainPointIconId(value)
                  ? icon.id === PLAIN_POINT_ICON_ID
                  : value === icon.id;
                return (
                  <button
                    key={icon.id}
                    type="button"
                    onClick={() => {
                      onChange(icon);
                      setOpen(false);
                    }}
                    className={`flex flex-col items-center gap-1 rounded-md border px-1.5 py-2 text-center hover:bg-[var(--accent-soft)] ${
                      active
                        ? "border-[var(--accent-ring)] bg-[var(--accent-soft)]"
                        : "border-zinc-200"
                    }`}
                  >
                    <PointIconPreview icon={icon} size={26} />
                    <span className="w-full truncate text-[10px] font-medium text-zinc-800">
                      {styleTitleCase(icon.name)}
                    </span>
                    {active ? (
                      <Check className="size-3 text-[var(--accent)]" />
                    ) : null}
                  </button>
                );
              })}
            </div>
          )}
        </StyleMoreDialog>
      ) : null}
    </div>
  );
}

function PointIconPreview({
  icon,
  size,
  compact,
}: {
  icon: PlatformPointIcon;
  size: number;
  compact?: boolean;
}) {
  if (!iconIdUsesBadge(icon.id)) {
    return (
      <span
        className={`flex items-center justify-center ${
          compact ? "size-7" : "size-12"
        }`}
      >
        <PointGlyph icon={icon} size={size} />
      </span>
    );
  }
  return (
    <span
      className={`flex items-center justify-center rounded-full bg-white ring-1 ring-zinc-200 ${
        compact ? "size-7" : "size-12"
      }`}
    >
      <PointGlyph icon={icon} size={size} />
    </span>
  );
}

export function PolygonFillPicker({
  value,
  onChange,
  onClear,
  compact = false,
  kind = "all",
  tint,
}: {
  value?: string | null;
  onChange: (fill: PlatformPolygonFill) => void;
  /** Clears a texture without changing the fill color. */
  onClear?: () => void;
  /** One swatch that opens the fill library. Used on class and value rows. */
  compact?: boolean;
  /** Colors are solid presets. Textures tint with the current fill color. */
  kind?: "all" | "color" | "texture";
  /** Draw a texture swatch in this color instead of the catalog default. */
  tint?: string;
}) {
  const { tick } = useStyleHydrate(hydratePolygonFillsFromServer);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [folder, setFolder] = useState("all");
  const slotCount = kind === "texture" && onClear ? 3 : 4;
  const rotationKey = `fill:${kind}:${slotCount}`;
  const [savedIds, setSavedIds] = useState<string[] | null>(null);
  const all = useMemo(() => allPlatformPolygonFills(), [tick]);
  const pool = useMemo(() => {
    if (kind === "texture") {
      return all.filter((fill) => patternNeedsImage(fill.pattern));
    }
    if (kind === "color") {
      return all.filter((fill) => !patternNeedsImage(fill.pattern));
    }
    return all;
  }, [all, kind]);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSavedIds(readPickerRotation(rotationKey));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [rotationKey]);
  const featured = useMemo(() => {
    const starred = starredPolygonFills().filter((fill) =>
      pool.some((item) => item.id === fill.id),
    );
    const defaults = starred.length ? starred : pool;
    return orderByRotation(savedIds, defaults, slotCount, (id) =>
      pool.find((fill) => fill.id === id),
    );
  }, [pool, savedIds, slotCount, tick]);
  const filterId = resolveStyleFilter(folder, POLYGON_FOLDERS);
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    let list = pool;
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
    return list;
  }, [pool, filterId, q]);

  const current = resolvePolygonFill(value);

  return (
    <div className="space-y-1" onPointerDown={(e) => e.stopPropagation()}>
      {compact ? (
        <button
          type="button"
          title={
            current
              ? styleTitleCase(current.name)
              : styleTitleCase("Choose Fill")
          }
          onClick={() => setOpen(true)}
          className={`inline-flex size-7 cursor-pointer items-center justify-center rounded ${
            current
              ? "bg-[var(--accent-soft)] ring-1 ring-[var(--accent-ring)]"
              : "border border-dashed border-zinc-300 hover:bg-zinc-100"
          }`}
        >
          {current ? (
            <PolygonSwatch
              fill={current}
              color={polygonFillColor(current)}
              size={16}
            />
          ) : null}
        </button>
      ) : (
      <div
        className={
          kind === "color" || (kind === "texture" && onClear)
            ? "grid w-full min-w-0 grid-cols-[minmax(2.75rem,auto)_repeat(3,minmax(2rem,1fr))_auto] items-center gap-x-1.5"
            : "flex w-full min-w-0 flex-nowrap items-center gap-1.5"
        }
      >
        {kind === "texture" && onClear ? (
          <button
            type="button"
            title={styleTitleCase("No Texture")}
            onClick={onClear}
            className={`inline-flex h-8 w-full min-w-[2.75rem] cursor-pointer items-center justify-center whitespace-nowrap rounded px-1 text-[11px] font-semibold leading-none text-zinc-800 ${
              !value
                ? "bg-[var(--accent-soft)] ring-1 ring-[var(--accent-ring)]"
                : "hover:bg-zinc-100"
            }`}
          >
            {styleTitleCase("None")}
          </button>
        ) : null}
        {Array.from(
          {
            length: slotCount,
          },
          (_, i) => {
          const fill = featured[i];
          if (!fill) return <span key={`slot-${i}`} className="block h-8 w-full" />;
          const swatchColor =
            kind === "texture" && tint ? tint : polygonFillColor(fill);
          const active =
            kind === "color"
              ? Boolean(
                  tint &&
                    polygonFillColor(fill).toLowerCase() === tint.toLowerCase(),
                )
              : value === fill.id;
          return (
            <button
              key={fill.id}
              type="button"
              title={styleTitleCase(fill.name)}
              onClick={() => onChange(fill)}
              className={`inline-flex h-8 w-full min-w-0 cursor-pointer items-center justify-center rounded ${
                active
                  ? "bg-[var(--accent-soft)] ring-1 ring-[var(--accent-ring)]"
                  : "hover:bg-zinc-100"
              }`}
            >
              <PolygonSwatch fill={fill} color={swatchColor} size={26} />
            </button>
          );
        })}
        <button
          type="button"
          title={styleTitleCase(kind === "texture" ? "Textures" : "Colors")}
          onClick={() => setOpen(true)}
          className="inline-flex h-6 cursor-pointer items-center gap-1 rounded px-1.5 text-[10px] font-medium text-zinc-500 transition hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]"
        >
          <LayoutGrid className="size-3" strokeWidth={1.75} />
          {styleTitleCase("More")}
        </button>
      </div>
      )}
      {open ? (
        <StyleMoreDialog
          title={styleTitleCase(
            kind === "texture" ? "Textures" : kind === "color" ? "Colors" : "Polygon Fills",
          )}
          onClose={() => setOpen(false)}
          search={q}
          onSearch={setQ}
          folders={POLYGON_FOLDERS}
          folder={filterId}
          onFolder={setFolder}
        >
          {filtered.length === 0 ? (
            <p className="px-2 py-8 text-center text-[11px] text-zinc-400">
              {styleTitleCase("No Fills Match")}
            </p>
          ) : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(88px,1fr))] gap-2">
              {filtered.map((fill) => {
                const active = value === fill.id;
                return (
                  <button
                    key={fill.id}
                    type="button"
                    onClick={() => {
                      setSavedIds(
                        promotePickerRotation(
                          rotationKey,
                          fill.id,
                          featured.map((item) => item.id),
                          slotCount,
                        ),
                      );
                      onChange(fill);
                      setOpen(false);
                    }}
                    className={`flex flex-col items-center gap-1 rounded-md border px-1.5 py-2 text-center hover:bg-[var(--accent-soft)] ${
                      active
                        ? "border-[var(--accent-ring)] bg-[var(--accent-soft)]"
                        : "border-zinc-200"
                    }`}
                  >
                    <PolygonSwatch
                      fill={fill}
                      color={
                        kind === "texture" && tint ? tint : polygonFillColor(fill)
                      }
                      size={36}
                    />
                    <span className="w-full truncate text-[10px] font-medium text-zinc-800">
                      {styleTitleCase(fill.name)}
                    </span>
                    {active ? (
                      <Check className="size-3 text-[var(--accent)]" />
                    ) : null}
                  </button>
                );
              })}
            </div>
          )}
        </StyleMoreDialog>
      ) : null}
    </div>
  );
}
