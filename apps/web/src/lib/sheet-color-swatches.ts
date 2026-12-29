import { namedHex } from "@/lib/color-system";
import { STORYMAP_THEME_PICKER } from "@/lib/storymap-document";

export type SheetColorSwatch = { name: string; hex: string };

const CUSTOM_KEY = "si.sheet-color-customs.v1";
const CUSTOM_CAP = 12;

/** Compact defaults: neutrals, Home → Templates themes, then Spectrum anchors. */
export const SHEET_DEFAULT_COLOR_SWATCHES: readonly SheetColorSwatch[] = [
  { name: "White", hex: "#ffffff" },
  { name: "Light", hex: "#e8e8ea" },
  { name: "Graphite", hex: namedHex("graphite") },
  { name: "Ink", hex: "#18181b" },
  ...STORYMAP_THEME_PICKER.map((t) => ({ name: t.label, hex: t.swatch })),
  { name: "Cherry Blossom", hex: namedHex("cherry-blossom") },
  { name: "Tangerine", hex: namedHex("tangerine") },
  { name: "Banana", hex: namedHex("banana") },
  { name: "Pistachio", hex: namedHex("pistachio") },
  { name: "Peacock", hex: namedHex("peacock") },
  { name: "Grape", hex: namedHex("grape") },
];

export function normalizeSheetHex(value: string | null | undefined): string | null {
  const raw = String(value || "").trim();
  if (/^#([0-9a-f]{6})$/i.test(raw)) return raw.toLowerCase();
  if (/^#([0-9a-f]{3})$/i.test(raw)) {
    const h = raw.slice(1);
    return `#${h[0]}${h[0]}${h[1]}${h[1]}${h[2]}${h[2]}`.toLowerCase();
  }
  return null;
}

export function loadSheetCustomColors(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    const out: string[] = [];
    const seen = new Set<string>();
    for (const item of parsed) {
      const hex = normalizeSheetHex(String(item || ""));
      if (!hex || seen.has(hex)) continue;
      seen.add(hex);
      out.push(hex);
      if (out.length >= CUSTOM_CAP) break;
    }
    return out;
  } catch {
    return [];
  }
}

export function addSheetCustomColor(hex: string): string[] {
  const next = normalizeSheetHex(hex);
  const prev = loadSheetCustomColors();
  if (!next) return prev;
  const rest = prev.filter((c) => c !== next);
  const out = [next, ...rest].slice(0, CUSTOM_CAP);
  try {
    window.localStorage.setItem(CUSTOM_KEY, JSON.stringify(out));
  } catch {
    /* ignore quota */
  }
  return out;
}
