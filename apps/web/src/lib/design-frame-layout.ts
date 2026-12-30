/**
 * Printable Frame template. Existing frames keep their words and map;
 * title, subtitle, legend, scale, source, and the map are placed on
 * every render so a long title cannot sit on the subtitle.
 */

import type { DesignBlock, DesignFrame } from "@/lib/design-document";
import { designFontSizeCssPx } from "@/lib/design-style";

const MARGIN = 48;
/** Space kept under a long legend. */
const LEGEND_FOOT = 28;
const TITLE_PT = 24;
const SUBTITLE_PT = 13;
const SOURCE_PT = 8;
/** Legend body in CSS pixels. 12px is 9pt at 96 dpi. */
const LEGEND_PX = 13;
const TITLE_LINE = 1.15;

function titleLineCount(text: string, width: number): number {
  const fontPx = designFontSizeCssPx(TITLE_PT);
  const charPx = fontPx * 0.56;
  const perLine = Math.max(8, Math.floor(width / charPx));
  let lines = 0;
  for (const part of (text || " ").split("\n")) {
    lines += Math.max(1, Math.ceil(part.length / perLine));
  }
  return Math.min(2, Math.max(1, lines));
}

function isTitle(block: DesignBlock): boolean {
  return block.type === "text" && (block.role === "title" || block.role === "heading");
}

function isSubtitle(block: DesignBlock): boolean {
  return block.type === "text" && block.role === "subheading";
}

/**
 * Reflow one Frame page. Legend width and height already hugged to the
 * legend's content are kept. A legend that is still the tiny default
 * gets a readable slot, and the next hug shrinks it to the text.
 */
export function layoutFrameBlocks(
  blocks: DesignBlock[],
  pageW: number,
  pageH: number,
): DesignBlock[] {
  const contentW = Math.max(240, pageW - MARGIN * 2);
  const title = blocks.find(isTitle);
  const subtitle = blocks.find(isSubtitle);
  const legend = blocks.find(
    (block) => block.type === "map-chrome" && block.chrome === "legend",
  );
  const scale = blocks.find(
    (block) => block.type === "map-chrome" && block.chrome === "scale-bar",
  );
  const credits = blocks.find(
    (block) => block.type === "map-chrome" && block.chrome === "credits",
  );
  const map = blocks.find((block) => block.type === "map-embed");

  const titleText = title && title.type === "text" ? title.content : "";
  const titleH = Math.ceil(
    titleLineCount(titleText, contentW) * designFontSizeCssPx(TITLE_PT) * TITLE_LINE,
  );
  const subH = Math.ceil(designFontSizeCssPx(SUBTITLE_PT) * 1.35);
  let y = 28;
  const frames = new Map<string, DesignFrame>();
  if (title) {
    frames.set(title.id, { x: MARGIN, y, width: contentW, height: titleH + 4 });
    y += titleH + 12;
  }
  if (subtitle) {
    frames.set(subtitle.id, { x: MARGIN, y, width: contentW, height: subH });
    y += subH + 12;
  }

  const footerH = 56;
  const footerTop = pageH - MARGIN - footerH;
  const mapColumnH = Math.max(160, footerTop - y - 8);
  const storedW = legend?.frame.width ?? 0;
  const storedH = legend?.frame.height ?? 0;
  // A wide legend already has a column. Only a tiny default (both sides
  // small) is replaced with the readable slot; hug then fits the text.
  const untouched = storedW < 100 && storedH < 80;
  const legendW = legend
    ? Math.min(320, untouched ? 220 : Math.max(180, storedW))
    : 0;
  // A legend too long for the map's height runs on beside the footer, and the
  // source note then stays under the map.
  const longLegend = Boolean(legend) && !untouched && storedH > mapColumnH + 2;
  const legendMaxH = longLegend ? pageH - LEGEND_FOOT - y : mapColumnH;
  const legendH = legend
    ? Math.min(legendMaxH, untouched ? Math.min(mapColumnH, 320) : Math.max(80, storedH))
    : 0;
  const gapX = legend ? 16 : 0;
  const mapW = Math.max(200, contentW - legendW - gapX);
  if (map) {
    frames.set(map.id, { x: MARGIN, y, width: mapW, height: mapColumnH });
  }
  if (legend) {
    frames.set(legend.id, {
      x: MARGIN + mapW + gapX,
      y,
      width: legendW,
      height: legendH,
    });
  }
  if (scale) {
    frames.set(scale.id, { x: MARGIN, y: footerTop, width: 240, height: 40 });
  }
  if (credits) {
    const creditsX = MARGIN + (scale ? 256 : 0);
    const creditsRight = longLegend ? MARGIN + mapW : pageW - MARGIN;
    frames.set(credits.id, {
      x: creditsX,
      y: footerTop + 6,
      width: Math.max(160, creditsRight - creditsX),
      height: longLegend ? 60 : 44,
    });
  }

  return blocks.map((block) => {
    const frame = frames.get(block.id);
    if (!frame) return block;
    if (block.type === "text" && (block.role === "title" || block.role === "heading")) {
      return {
        ...block,
        frame,
        fontFamily: "sans",
        fontSize: TITLE_PT,
        fontWeight: 600,
        lineHeight: TITLE_LINE,
        color: "#18181b",
      };
    }
    if (block.type === "text" && block.role === "subheading") {
      return {
        ...block,
        frame,
        fontFamily: "sans",
        fontSize: SUBTITLE_PT,
        fontWeight: 500,
        lineHeight: 1.35,
        color: "#3f3f46",
      };
    }
    if (block.type === "text") {
      return {
        ...block,
        frame,
        fontFamily: "sans",
        fontSize: Math.max(SOURCE_PT, block.fontSize || SOURCE_PT),
      };
    }
    if (block.type === "map-chrome" && block.chrome === "legend") {
      const opts = { ...(block.chromeOptions || {}) };
      const size = Number(opts.contentSize);
      return {
        ...block,
        frame,
        chromeOptions: {
          ...opts,
          contentSize: Math.max(LEGEND_PX, Number.isFinite(size) ? size : LEGEND_PX),
        },
      };
    }
    if (block.type === "map-chrome" && block.chrome === "credits") {
      const opts = { ...(block.chromeOptions || {}) };
      const size = Number(opts.fontSize);
      return {
        ...block,
        frame,
        chromeOptions: {
          ...opts,
          fontFamily: "sans",
          fontSize: Math.max(SOURCE_PT, Number.isFinite(size) ? size : SOURCE_PT),
        },
      };
    }
    return { ...block, frame };
  });
}
