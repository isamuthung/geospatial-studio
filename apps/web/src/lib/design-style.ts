/** Design typography + text style presets. */

import type { DesignFontId, DesignFormat, DesignTextRole } from "@/lib/design-document";
import { DESIGN_DPI } from "@/lib/design-document";
import {
  PLATFORM_DEFAULTS,
  categoricalColors,
} from "@/lib/color-system";

export const DESIGN_FONTS: {
  id: DesignFontId;
  label: string;
  stack: string;
}[] = [
  { id: "arial", label: "Arial", stack: "Arial, Helvetica, sans-serif" },
  {
    id: "times",
    label: "Times New Roman",
    stack: '"Times New Roman", Times, serif',
  },
  {
    id: "serif",
    label: "Georgia",
    stack: 'Georgia, "Times New Roman", serif',
  },
  {
    id: "sans",
    label: "Sans / Inter",
    stack: 'var(--font-inter), "Inter", "Segoe UI", system-ui, sans-serif',
  },
  {
    id: "editorial",
    label: "Editorial",
    stack: '"Iowan Old Style", "Palatino Linotype", Palatino, serif',
  },
  {
    id: "classic",
    label: "Classic",
    stack: '"Book Antiqua", Palatino, serif',
  },
  {
    id: "mono",
    label: "Mono",
    stack: '"JetBrains Mono", "Consolas", "Courier New", monospace',
  },
  {
    id: "display",
    label: "Display",
    stack: 'var(--font-montserrat), "Avenir Next", "Montserrat", "Segoe UI", sans-serif',
  },
  {
    id: "humanist",
    label: "Humanist",
    stack: '"Verdana", "Trebuchet MS", sans-serif',
  },
];

/** Line spacing presets as multipliers of the selected font size (pt).
 * Single = 1× (12pt → 12pt), 1.5 = 1.5× (12pt → 18pt),
 * Double = 2× — one blank line between lines (12pt → 24pt). */
export const DESIGN_LINE_SPACINGS: { value: number; label: string }[] = [
  { value: 1, label: "Single" },
  { value: 1.15, label: "1.15" },
  { value: 1.5, label: "1.5" },
  { value: 2, label: "Double" },
];

/**
 * Docs on-screen type scale. Keep 1:1 with CSS pt so the page fits the UI
 * (Google Docs–like density). Bump only if we need optical matching later.
 */
export const DOCS_SCREEN_TYPE_SCALE = 1;

/** CSS line-height in px: multiplier × rendered font size (2× = true double spacing). */
export function designLineHeightCssPx(
  fontSizePt: number | undefined,
  lineHeightMult: number | undefined,
  fallbackPt = 11,
  fallbackMult = 1.15,
  scale = 1,
): number {
  const fontPx = designFontSizeCssPx(fontSizePt, fallbackPt, scale);
  const mult =
    typeof lineHeightMult === "number" && Number.isFinite(lineHeightMult)
      ? lineHeightMult
      : fallbackMult;
  return Math.round(fontPx * mult * 100) / 100;
}

/** Bullet / number list presets (3 each), Google Docs–inspired. */
export const DOCS_BULLET_PRESETS = [
  { id: 0, label: "Disc", levels: ["•", "○", "■"] },
  { id: 1, label: "Diamond", levels: ["◆", "▹", "■"] },
  { id: 2, label: "Square", levels: ["■", "□", "▪"] },
] as const;

export const DOCS_NUMBER_PRESETS = [
  { id: 0, label: "1. a. i." },
  { id: 1, label: "1) a) i)" },
  { id: 2, label: "A. a. i." },
] as const;

export const DOCS_CHECK_PRESETS = [
  { id: 0, label: "Check + strikethrough" },
  { id: 1, label: "Check only" },
  { id: 2, label: "Box only" },
] as const;

export function docsBulletGlyph(variant = 0, indent = 0): string {
  const preset =
    DOCS_BULLET_PRESETS[((variant % 3) + 3) % 3] || DOCS_BULLET_PRESETS[0]!;
  const i = Math.max(0, Math.min(indent, preset.levels.length - 1));
  return preset.levels[i]!;
}

function toRoman(n: number): string {
  const vals = [10, 9, 5, 4, 1];
  const syms = ["x", "ix", "v", "iv", "i"];
  let x = Math.max(1, Math.min(39, n));
  let out = "";
  for (let i = 0; i < vals.length; i++) {
    while (x >= vals[i]!) {
      out += syms[i]!;
      x -= vals[i]!;
    }
  }
  return out;
}

export function docsNumberLabel(
  variant = 0,
  n: number,
  indent = 0,
): string {
  const v = ((variant % 3) + 3) % 3;
  const level = Math.max(0, Math.min(indent, 2));
  const num = Math.max(1, n);
  if (v === 2 && level === 0) {
    return `${String.fromCharCode(64 + ((num - 1) % 26) + 1)}.`;
  }
  if (level === 0) return v === 1 ? `${num})` : `${num}.`;
  if (level === 1) {
    const letter = String.fromCharCode(96 + ((num - 1) % 26) + 1);
    return v === 1 ? `${letter})` : `${letter}.`;
  }
  const roman = toRoman(num);
  return v === 1 ? `${roman})` : `${roman}.`;
}

/** Common point sizes (Google Docs / Slides–style). */
export const DESIGN_FONT_SIZE_PRESETS = [
  8, 9, 10, 11, 12, 14, 16, 18, 20, 22, 24, 28, 32, 36, 48, 60, 72, 96,
] as const;

/** Stored sizes are points; CSS needs px (96 dpi). Optional scale for Docs screen match. */
export function designFontSizeCssPx(
  pt: number | undefined,
  fallbackPt = 12,
  scale = 1,
): number {
  const n = typeof pt === "number" && Number.isFinite(pt) ? pt : fallbackPt;
  const s = typeof scale === "number" && Number.isFinite(scale) && scale > 0 ? scale : 1;
  return Math.round(((n * DESIGN_DPI) / 72) * s * 100) / 100;
}

export function fontStack(id: DesignFontId | undefined): string {
  return DESIGN_FONTS.find((f) => f.id === id)?.stack || DESIGN_FONTS[0]!.stack;
}

/** Map a CSS `font-family` stack (computed or theme) onto a Design font id. */
export function fontIdFromCssFamily(
  family: string | undefined | null,
): DesignFontId | undefined {
  if (!family) return undefined;
  const first = family
    .split(",")[0]
    ?.replace(/['"]/g, "")
    .trim()
    .toLowerCase();
  if (!first) return undefined;
  for (const f of DESIGN_FONTS) {
    if (f.id === first) return f.id;
    const stackFirst = f.stack
      .split(",")[0]
      ?.replace(/['"]/g, "")
      .trim()
      .toLowerCase();
    if (stackFirst === first) return f.id;
    if (f.label.toLowerCase() === first) return f.id;
  }
  if (first.includes("arial") || first === "helvetica") return "arial";
  if (first.includes("times")) return "times";
  if (first === "georgia" || first.includes("charter")) return "serif";
  if (
    first.includes("inter") ||
    first.includes("segoe") ||
    first.includes("aptos") ||
    first === "system-ui" ||
    first === "ui-sans-serif"
  ) {
    return "sans";
  }
  if (first.includes("iowan") || first.includes("palatino")) return "editorial";
  if (first.includes("book antiqua")) return "classic";
  if (first.includes("avenir") || first.includes("montserrat")) return "display";
  if (first.includes("verdana") || first.includes("trebuchet")) return "humanist";
  if (
    first.includes("mono") ||
    first.includes("courier") ||
    first.includes("consolas")
  ) {
    return "mono";
  }
  return undefined;
}

/** CSS px → typographic pt (96 CSS px = 72 pt). */
export function cssPxToPt(px: number): number {
  if (!Number.isFinite(px) || px <= 0) return 0;
  return Math.round(px * 0.75);
}

export function defaultTextStyle(
  format: DesignFormat,
  role: DesignTextRole,
): {
  fontFamily: DesignFontId;
  fontSize: number;
  lineHeight: number;
  fontWeight: number;
} {
  if (format === "docs") {
    if (role === "title")
      return { fontFamily: "arial", fontSize: 28, lineHeight: 1.2, fontWeight: 600 };
    if (role === "heading")
      return { fontFamily: "arial", fontSize: 18, lineHeight: 1.2, fontWeight: 600 };
    if (role === "subheading")
      return { fontFamily: "arial", fontSize: 14, lineHeight: 1.2, fontWeight: 600 };
    return { fontFamily: "arial", fontSize: 11, lineHeight: 1.15, fontWeight: 400 };
  }
  if (format === "presentation") {
    if (role === "title")
      return { fontFamily: "editorial", fontSize: 42, lineHeight: 1.15, fontWeight: 600 };
    if (role === "heading" || role === "subheading")
      return { fontFamily: "editorial", fontSize: 22, lineHeight: 1.25, fontWeight: 600 };
    return { fontFamily: "editorial", fontSize: 16, lineHeight: 1.35, fontWeight: 400 };
  }
  // frame — same sans family as the app UI, sized to stay legible in print
  if (role === "title")
    return { fontFamily: "sans", fontSize: 24, lineHeight: 1.15, fontWeight: 600 };
  if (role === "heading")
    return { fontFamily: "sans", fontSize: 24, lineHeight: 1.15, fontWeight: 600 };
  if (role === "subheading")
    return { fontFamily: "sans", fontSize: 13, lineHeight: 1.35, fontWeight: 500 };
  return { fontFamily: "sans", fontSize: 9, lineHeight: 1.35, fontWeight: 400 };
}

/** Chart / design series colors — Spectrum from the platform color library. */
export const ACCENT_CHART_PALETTE = categoricalColors(
  PLATFORM_DEFAULTS.categorical,
  8,
);
