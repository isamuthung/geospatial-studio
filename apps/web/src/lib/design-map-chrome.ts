/** Map chrome variants + inspector defaults for Design Elements. */

import type { DesignMapChromeKind } from "@/lib/design-document";
import type { ScaleUnits } from "@/lib/map-scale";

export const MAP_CHROME_OPTIONS: {
  kind: DesignMapChromeKind;
  label: string;
  hint: string;
}[] = [
  {
    kind: "legend",
    label: "Legend",
    hint: "Click to insert · Customize when selected",
  },
  {
    kind: "north-arrow",
    label: "North Arrow",
    hint: "Click to insert · Customize when selected",
  },
  {
    kind: "scale-bar",
    label: "Scale Bar",
    hint: "Click to insert · Tracks map scale",
  },
  {
    kind: "credits",
    label: "Credits",
    hint: "Click to insert · Customize when selected",
  },
];

export const LEGEND_VARIANTS = [
  { id: "stacked", label: "Stacked" },
  { id: "compact", label: "Compact" },
  { id: "boxed", label: "Boxed" },
  { id: "horizontal", label: "Horizontal" },
] as const;

/** Cartographic north-arrow styles — simple / subtle (DGGS / OS guidance). */
export const NORTH_VARIANTS = [
  { id: "classic", label: "Classic" },
  { id: "spear", label: "Spear" },
  { id: "rose", label: "Rose" },
  { id: "fine", label: "Fine" },
] as const;

export const SCALE_VARIANTS = [
  { id: "bar", label: "Bar" },
  { id: "dual", label: "Dual" },
  { id: "line", label: "Line" },
  { id: "hollow", label: "Hollow" },
] as const;

export const CREDITS_VARIANTS = [
  { id: "footer", label: "Footer" },
  { id: "block", label: "Block" },
  { id: "corner", label: "Corner" },
] as const;

export type ChromeHAlign = "left" | "center" | "right";
export type ChromeVAlign = "top" | "middle" | "bottom";

/** Shared layout for all map chrome inside their frame. */
export type ChromeLayoutOptions = {
  alignment: ChromeHAlign;
  verticalAlign: ChromeVAlign;
  /** No fill / border — sit cleanly over the map. */
  transparent: boolean;
};

export type LegendOptions = ChromeLayoutOptions & {
  showTitle: boolean;
  title: string;
  contentSize: number;
  labelsOnlyExport: boolean;
  showAxes?: boolean;
  showLowHigh?: boolean;
  cellSize?: number;
  preferBivariate?: boolean;
  /**
   * combined — all visible layers in one legend (grouped by layer).
   * layer (Individual) — one layer per chrome block; switching to Individual
   * auto-creates one legend per stack layer with spacing between frames.
   */
  legendScope?: "combined" | "layer";
  /** When legendScope is "layer", which project layer to show. */
  layerId?: string;
  /** Show per-layer headings in combined mode. */
  showLayerTitles?: boolean;
  /** Override display titles keyed by projectLayerId. */
  layerTitleOverrides?: Record<string, string>;
};

export type ScaleOptions = ChromeLayoutOptions & {
  units: ScaleUnits;
};

export type NorthOptions = ChromeLayoutOptions & {
  size: number;
};

export type CreditsOptions = ChromeLayoutOptions & {
  text: string;
  fontFamily: string;
  fontSize: number;
  color: string;
  italic: boolean;
  bold: boolean;
};

const LAYOUT_DEFAULTS: ChromeLayoutOptions = {
  alignment: "left",
  verticalAlign: "bottom",
  transparent: true,
};

export function defaultChromeOptions(
  kind: DesignMapChromeKind,
): Record<string, unknown> {
  switch (kind) {
    case "legend":
      return {
        ...LAYOUT_DEFAULTS,
        alignment: "left",
        verticalAlign: "top",
        transparent: false,
        showTitle: false,
        title: "Legend",
        contentSize: 11,
        labelsOnlyExport: false,
        showAxes: true,
        showLowHigh: true,
        cellSize: 14,
        preferBivariate: true,
        legendScope: "combined",
        showLayerTitles: true,
        layerTitleOverrides: {},
      } satisfies LegendOptions;
    case "scale-bar":
      return {
        ...LAYOUT_DEFAULTS,
        alignment: "left",
        verticalAlign: "bottom",
        transparent: true,
        units: "auto",
      } satisfies ScaleOptions;
    case "north-arrow":
      return {
        ...LAYOUT_DEFAULTS,
        alignment: "center",
        verticalAlign: "middle",
        transparent: true,
        size: 44,
      } satisfies NorthOptions;
    case "credits":
      return {
        ...LAYOUT_DEFAULTS,
        alignment: "left",
        verticalAlign: "bottom",
        transparent: true,
        text: "© OpenFreeMap · © OpenStreetMap",
        fontFamily: "serif",
        fontSize: 8,
        color: "#3f3f46",
        italic: false,
        bold: false,
      } satisfies CreditsOptions;
  }
}

export function mapChromeLabel(kind: DesignMapChromeKind): string {
  return MAP_CHROME_OPTIONS.find((o) => o.kind === kind)?.label || kind;
}

export function variantsFor(kind: DesignMapChromeKind) {
  switch (kind) {
    case "legend":
      return LEGEND_VARIANTS;
    case "north-arrow":
      return NORTH_VARIANTS;
    case "scale-bar":
      return SCALE_VARIANTS;
    case "credits":
      return CREDITS_VARIANTS;
  }
}

/** Flex classes for chrome content inside its frame. */
export function chromeBoxAlignClass(
  alignment: ChromeHAlign = "left",
  verticalAlign: ChromeVAlign = "bottom",
  fill = true,
): string {
  const h =
    alignment === "center"
      ? "items-center"
      : alignment === "right"
        ? "items-end"
        : "items-start";
  const v =
    verticalAlign === "middle"
      ? "justify-center"
      : verticalAlign === "top"
        ? "justify-start"
        : "justify-end";
  return `flex ${fill ? "h-full w-full " : ""}flex-col ${h} ${v}`;
}

/** Selection ring accent by block type — keeps violet accent family. */
export function selectionRingClass(blockType: string, chrome?: string): string {
  if (blockType === "map-embed") return "ring-[var(--accent)]";
  if (blockType === "asset-embed" || blockType === "chart-embed" || blockType === "table-embed")
    return "ring-teal-500";
  if (blockType === "map-chrome") {
    if (chrome === "legend") return "ring-amber-500";
    if (chrome === "north-arrow") return "ring-sky-500";
    if (chrome === "scale-bar") return "ring-emerald-500";
    return "ring-zinc-400";
  }
  if (blockType === "text") return "ring-[var(--accent)]";
  return "ring-[var(--accent)]";
}
