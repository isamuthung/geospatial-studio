/**
 * Layout chrome packed into the static zip.
 *
 * Preview is `StorymapCanvas` at `editing={false}`. The zip cannot ship that
 * React tree, so the packager snapshots the same tokens + row grouping here.
 * GitHub Pages does not invent a 960px column — body rows use the same
 * 1280px page max as the editor / Preview (`STORYMAP_PAGE_MAX_CSS`).
 */

import type { DesignFontId } from "@/lib/design-document";
import { fontStack } from "@/lib/design-style";
import {
  isStorymapFullBleedRow,
  resolvedStorymapType,
  STORYMAP_CONTENT_INSET_CSS,
  STORYMAP_COVER_MIN_HEIGHT_CSS,
  STORYMAP_PAGE_MAX_CSS,
  storymapBodySizePt,
  storymapCoverPanelColor,
  storymapCoverPanelBoxCss,
  storymapCoverPanelOpacity,
  storymapCoverDateLabel,
  storymapCoverShowAuthor,
  storymapCoverShowDate,
  storymapCoverShowSubtitle,
  storymapCoverMetaSizePt,
  storymapCreditsBodySizePt,
  storymapCreditsColumns,
  storymapHeadingSizePt,
  storymapLayoutRows,
  storymapRowColumnShares,
  storymapTheme,
  type StorymapBlock,
  type StorymapCoverLayout,
  type StorymapDocument,
  type StorymapTextStyle,
} from "@/lib/storymap-document";

export type StorymapStaticCss = Record<string, string>;

/**
 * Zip body/heading pt matches Preview (`resolvedStorymapType`). Do not
 * inflate here — a larger scale wraps stacked text sooner than the canvas.
 */
export const STORYMAP_STATIC_TYPE_SCALE = 1;

function scalePt(pt: number): string {
  const n = Math.round(pt * STORYMAP_STATIC_TYPE_SCALE * 10) / 10;
  return `${n}pt`;
}

export type StorymapStaticChrome = {
  inset: string;
  pageMax: string;
  coverMinHeight: string;
  /** Applied to packed pt sizes and in-text run fontSize in the viewer. */
  typeScale: number;
  vars: {
    bg: string;
    ink: string;
    muted: string;
    accent: string;
    coverPanel: string;
    coverText: string;
    coverMuted: string;
    coverScrim: string;
    displayFont: string;
    bodyFont: string;
    headingSize: string;
    bodySize: string;
    creditsSize: string;
  };
  cover: {
    layout: StorymapCoverLayout;
    align: "left" | "center" | "right";
    author: string;
    showAuthor: boolean;
    showDate: boolean;
    showSubtitle: boolean;
    dateMode: "today" | "fixed";
    dateLabel: string;
    panelOpacity: number;
    panelFill: string;
    panelBox: {
      width: string;
      minWidth: string;
      maxWidth: string;
      marginTop: number;
      marginBottom: number;
      marginLeft: string;
      marginRight: string;
    };
    scrimGradient: string;
    scrimFlat: string;
    title: string;
    subtitle: string;
    titleFace: StorymapStaticCss;
    subtitleFace: StorymapStaticCss;
    authorFace: StorymapStaticCss;
    dateFace: StorymapStaticCss;
    mediaUrl: string;
    hasMap: boolean;
    showTitlePanel: boolean;
    onPhoto: boolean;
  };
  /** Per-block type: Style → Type, with local titleStyle/textStyle on top. */
  faces: Record<string, { title?: StorymapStaticCss; body?: StorymapStaticCss }>;
  showCredits: boolean;
  creditsColumns: 1 | 2 | 3;
  rows: { fullBleed: boolean; ids: string[]; shares?: number[] }[];
};

/** HTML style attributes cannot contain unescaped double quotes. */
export function cssFontStack(stack: string): string {
  return stack.replace(/"/g, "'");
}

function hexToRgba(hex: string, alpha: number): string {
  const h = hex.replace("#", "").trim();
  const full =
    h.length === 3
      ? h
          .split("")
          .map((c) => c + c)
          .join("")
      : h;
  if (full.length < 6 || Number.isNaN(parseInt(full.slice(0, 2), 16))) {
    return `rgba(18, 58, 84, ${alpha})`;
  }
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function mixScrim(hex: string, pct: number): string {
  return hexToRgba(hex, pct / 100);
}

function paintFace(
  style: StorymapTextStyle | null | undefined,
  opts: {
    sizePt?: number;
    fontId: DesignFontId;
    weight?: number;
    align?: "left" | "center" | "right";
    lineHeight?: number;
    color?: string;
  },
): StorymapStaticCss {
  const out: StorymapStaticCss = {
    "font-family": cssFontStack(fontStack(style?.fontFamily || opts.fontId)),
  };
  if (opts.sizePt != null) out["font-size"] = scalePt(opts.sizePt);
  else if (style?.fontSize != null) out["font-size"] = scalePt(style.fontSize);
  const weight = style?.fontWeight ?? opts.weight;
  if (weight != null) out["font-weight"] = String(weight);
  if (style?.fontStyle) out["font-style"] = style.fontStyle;
  const align = style?.textAlign || opts.align;
  if (align) out["text-align"] = align;
  const lineHeight = style?.lineHeight ?? opts.lineHeight;
  if (lineHeight != null) out["line-height"] = String(lineHeight);
  if (style?.color || opts.color) out.color = style?.color || opts.color || "";
  return out;
}

function facesForBlock(
  block: StorymapBlock,
  type: ReturnType<typeof resolvedStorymapType>,
): { title?: StorymapStaticCss; body?: StorymapStaticCss } {
  if (block.kind === "credits") {
    return {
      title: paintFace(block.titleStyle, {
        sizePt: storymapHeadingSizePt(
          block.titleStyle?.fontSize,
          type.headingSize,
        ),
        fontId: type.headingFontId,
        weight: 600,
        lineHeight: 1.25,
      }),
      body: paintFace(block.textStyle, {
        sizePt: storymapCreditsBodySizePt(
          block.textStyle?.fontSize,
          type.bodySize,
        ),
        fontId: type.bodyFontId,
        lineHeight: 1.625,
      }),
    };
  }
  if (block.kind === "text") {
    return {
      title: paintFace(block.titleStyle, {
        sizePt: storymapHeadingSizePt(
          block.titleStyle?.fontSize,
          type.headingSize,
        ),
        fontId: type.headingFontId,
        weight: 600,
        align: block.textStyle?.textAlign,
        lineHeight: 1.25,
      }),
      body: paintFace(block.textStyle, {
        sizePt: storymapBodySizePt(block.textStyle?.fontSize, type.bodySize),
        fontId: type.bodyFontId,
        align: block.textStyle?.textAlign,
        lineHeight: 1.625,
      }),
    };
  }
  if (block.title) {
    return {
      title: paintFace(block.titleStyle, {
        sizePt: storymapHeadingSizePt(
          block.titleStyle?.fontSize,
          type.headingSize,
        ),
        fontId: type.headingFontId,
        weight: 600,
        lineHeight: 1.25,
      }),
    };
  }
  return {};
}

export function buildStorymapStaticChrome(
  doc: StorymapDocument,
): StorymapStaticChrome {
  const theme = storymapTheme(doc.theme);
  const type = resolvedStorymapType(doc);
  const intro = doc.blocks.find((b) => b.kind === "introduction");
  const layout = doc.coverLayout || "full-bleed";
  const alignRaw = intro?.textStyle?.textAlign;
  const align =
    alignRaw === "left" || alignRaw === "right" ? alignRaw : "center";
  const mediaUrl = intro?.media?.url || "";
  const hasCoverMedia = Boolean(mediaUrl);
  const hasMap = intro?.embedRef?.kind === "map";
  const onPhoto =
    hasCoverMedia && layout !== "split-media" && layout !== "split-text";
  const showTitlePanel =
    (onPhoto && layout !== "transparent") ||
    (layout === "overlay" && !hasCoverMedia);
  const panelOpacity = storymapCoverPanelOpacity(doc);
  const panelColor = storymapCoverPanelColor(doc);
  const scrim = theme.coverScrim;
  const rows = storymapLayoutRows(doc.blocks);
  const creditsBlock = doc.blocks.find((b) => b.kind === "credits");
  const creditsCols = storymapCreditsColumns(doc);
  const creditsSize = storymapCreditsBodySizePt(
    creditsBlock?.textStyle?.fontSize,
    type.bodySize,
  );
  const faces: StorymapStaticChrome["faces"] = {};
  for (const block of doc.blocks) {
    if (block.kind === "introduction") continue;
    faces[block.id] = facesForBlock(block, type);
  }
  if (creditsBlock && creditsCols > 1 && faces[creditsBlock.id]?.title) {
    faces[creditsBlock.id] = {
      ...faces[creditsBlock.id],
      title: {
        ...faces[creditsBlock.id]!.title,
        "text-align": "center",
      },
    };
  }

  return {
    inset: STORYMAP_CONTENT_INSET_CSS,
    pageMax: STORYMAP_PAGE_MAX_CSS,
    coverMinHeight: STORYMAP_COVER_MIN_HEIGHT_CSS,
    typeScale: STORYMAP_STATIC_TYPE_SCALE,
    vars: {
      bg: theme.bg,
      ink: theme.ink,
      muted: theme.muted,
      accent: theme.accent,
      coverPanel: panelColor,
      coverText: theme.coverText,
      coverMuted: theme.coverMuted,
      coverScrim: scrim,
      displayFont: cssFontStack(fontStack(type.headingFontId)),
      bodyFont: cssFontStack(fontStack(type.bodyFontId)),
      headingSize: scalePt(type.headingSize),
      bodySize: scalePt(type.bodySize),
      creditsSize: scalePt(creditsSize),
    },
    cover: {
      layout,
      align,
      author: storymapCoverShowAuthor(doc) ? doc.author || "" : "",
      showAuthor: storymapCoverShowAuthor(doc),
      showDate: storymapCoverShowDate(doc),
      showSubtitle: storymapCoverShowSubtitle(doc),
      // Always bake a calendar label at pack time. Editor "Today" must not
      // keep calling new Date() in the zip viewer after export.
      dateMode: "fixed",
      dateLabel: storymapCoverDateLabel(doc),
      panelOpacity,
      panelFill: hexToRgba(panelColor, panelOpacity / 100),
      panelBox: storymapCoverPanelBoxCss(align),
      scrimGradient: `linear-gradient(180deg, ${mixScrim(scrim, 55)} 0%, ${mixScrim(scrim, 40)} 45%, ${mixScrim(scrim, 68)} 100%)`,
      scrimFlat: mixScrim(scrim, 30),
      title: intro?.title || doc.title || "",
      subtitle: storymapCoverShowSubtitle(doc)
        ? intro?.body || doc.subtitle || ""
        : "",
      titleFace: paintFace(intro?.titleStyle, {
        fontId: intro?.titleStyle?.fontFamily || type.headingFontId,
        weight: 600,
        lineHeight: 1.12,
      }),
      subtitleFace: paintFace(intro?.textStyle, {
        sizePt: storymapBodySizePt(intro?.textStyle?.fontSize, type.bodySize),
        fontId: type.bodyFontId,
        align,
      }),
      authorFace: paintFace(doc.coverAuthorStyle, {
        sizePt: storymapCoverMetaSizePt(doc.coverAuthorStyle?.fontSize),
        fontId: type.bodyFontId,
        weight: 500,
        align,
      }),
      dateFace: paintFace(doc.coverDateStyle, {
        sizePt: storymapCoverMetaSizePt(doc.coverDateStyle?.fontSize),
        fontId: type.bodyFontId,
        weight: 500,
        align,
      }),
      mediaUrl,
      hasMap,
      showTitlePanel,
      onPhoto,
    },
    faces,
    showCredits: doc.showCredits !== false,
    creditsColumns: creditsCols,
    rows: rows.map((row) => {
      const shares = storymapRowColumnShares(row);
      return {
        fullBleed: isStorymapFullBleedRow(row),
        ids: row.map((b) => b.id),
        ...(shares ? { shares } : {}),
      };
    }),
  };
}
