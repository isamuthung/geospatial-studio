/** Presentation slide layouts — Google Slides–style placeholder sets. */

import {
  createAssetEmbedBlock,
  createMapEmbedBlock,
  createTextBlock,
  newDesignId,
  type DesignBlock,
  type DesignFrame,
} from "@/lib/design-document";
import { defaultTextStyle } from "@/lib/design-style";

export type PresentationLayoutId =
  | "blank"
  | "title"
  | "title-body"
  | "section"
  | "title-only"
  | "two-column"
  | "map-focus"
  | "map-text"
  | "text-map"
  | "big-number"
  | "three-numbers"
  | "chart-text"
  | "title-chart"
  | "two-maps"
  | "image-caption";

export type PresentationLayoutDef = {
  id: PresentationLayoutId;
  label: string;
  group: "Basic" | "Map" | "Data" | "Media";
  description: string;
  /** Mini preview regions as % of slide [x,y,w,h] 0–100 + kind for glyph. */
  preview: Array<{
    x: number;
    y: number;
    w: number;
    h: number;
    kind: "title" | "body" | "map" | "chart" | "stat" | "image";
  }>;
};

export const PRESENTATION_LAYOUTS: PresentationLayoutDef[] = [
  {
    id: "blank",
    label: "Blank",
    group: "Basic",
    description: "Empty slide",
    preview: [],
  },
  {
    id: "title",
    label: "Title Slide",
    group: "Basic",
    description: "Centered title and subtitle",
    preview: [
      { x: 15, y: 32, w: 70, h: 14, kind: "title" },
      { x: 20, y: 52, w: 60, h: 8, kind: "body" },
    ],
  },
  {
    id: "title-body",
    label: "Title & Body",
    group: "Basic",
    description: "Heading with paragraph",
    preview: [
      { x: 8, y: 10, w: 84, h: 12, kind: "title" },
      { x: 8, y: 28, w: 84, h: 55, kind: "body" },
    ],
  },
  {
    id: "section",
    label: "Section Header",
    group: "Basic",
    description: "Large section title",
    preview: [{ x: 12, y: 38, w: 76, h: 18, kind: "title" }],
  },
  {
    id: "title-only",
    label: "Title Only",
    group: "Basic",
    description: "Single title near the top",
    preview: [{ x: 8, y: 12, w: 84, h: 14, kind: "title" }],
  },
  {
    id: "two-column",
    label: "Two Columns",
    group: "Basic",
    description: "Title with two text columns",
    preview: [
      { x: 8, y: 8, w: 84, h: 12, kind: "title" },
      { x: 8, y: 26, w: 40, h: 58, kind: "body" },
      { x: 52, y: 26, w: 40, h: 58, kind: "body" },
    ],
  },
  {
    id: "map-focus",
    label: "Map Focus",
    group: "Map",
    description: "Title over a full map",
    preview: [
      { x: 8, y: 6, w: 50, h: 10, kind: "title" },
      { x: 6, y: 20, w: 88, h: 70, kind: "map" },
    ],
  },
  {
    id: "map-text",
    label: "Map & Text",
    group: "Map",
    description: "Map left, body right",
    preview: [
      { x: 8, y: 6, w: 84, h: 10, kind: "title" },
      { x: 6, y: 22, w: 46, h: 68, kind: "map" },
      { x: 56, y: 22, w: 38, h: 68, kind: "body" },
    ],
  },
  {
    id: "text-map",
    label: "Text & Map",
    group: "Map",
    description: "Body left, map right",
    preview: [
      { x: 8, y: 6, w: 84, h: 10, kind: "title" },
      { x: 6, y: 22, w: 38, h: 68, kind: "body" },
      { x: 48, y: 22, w: 46, h: 68, kind: "map" },
    ],
  },
  {
    id: "two-maps",
    label: "Two Maps",
    group: "Map",
    description: "Side-by-side map comparison",
    preview: [
      { x: 8, y: 6, w: 84, h: 10, kind: "title" },
      { x: 6, y: 22, w: 42, h: 68, kind: "map" },
      { x: 52, y: 22, w: 42, h: 68, kind: "map" },
    ],
  },
  {
    id: "big-number",
    label: "Big Number",
    group: "Data",
    description: "One KPI figure",
    preview: [
      { x: 8, y: 8, w: 84, h: 10, kind: "title" },
      { x: 25, y: 30, w: 50, h: 40, kind: "stat" },
    ],
  },
  {
    id: "three-numbers",
    label: "Three Numbers",
    group: "Data",
    description: "Three KPI figures in a row",
    preview: [
      { x: 8, y: 8, w: 84, h: 10, kind: "title" },
      { x: 6, y: 32, w: 28, h: 40, kind: "stat" },
      { x: 36, y: 32, w: 28, h: 40, kind: "stat" },
      { x: 66, y: 32, w: 28, h: 40, kind: "stat" },
    ],
  },
  {
    id: "title-chart",
    label: "Title & Chart",
    group: "Data",
    description: "Heading with chart",
    preview: [
      { x: 8, y: 8, w: 84, h: 10, kind: "title" },
      { x: 10, y: 24, w: 80, h: 62, kind: "chart" },
    ],
  },
  {
    id: "chart-text",
    label: "Chart & Text",
    group: "Data",
    description: "Chart with supporting body",
    preview: [
      { x: 8, y: 6, w: 84, h: 10, kind: "title" },
      { x: 6, y: 22, w: 52, h: 68, kind: "chart" },
      { x: 62, y: 22, w: 32, h: 68, kind: "body" },
    ],
  },
  {
    id: "image-caption",
    label: "Image & Caption",
    group: "Media",
    description: "Image with caption below",
    preview: [
      { x: 12, y: 8, w: 76, h: 62, kind: "image" },
      { x: 12, y: 74, w: 76, h: 12, kind: "body" },
    ],
  },
];

function pctFrame(
  pageW: number,
  pageH: number,
  x: number,
  y: number,
  w: number,
  h: number,
): DesignFrame {
  return {
    x: Math.round((pageW * x) / 100),
    y: Math.round((pageH * y) / 100),
    width: Math.round((pageW * w) / 100),
    height: Math.round((pageH * h) / 100),
  };
}

function textPlaceholder(
  role: "title" | "heading" | "subheading" | "paragraph" | "caption",
  hint: string,
  frame: DesignFrame,
  align?: "left" | "center" | "right",
  verticalAlign?: "top" | "middle" | "bottom",
): DesignBlock {
  const style = defaultTextStyle("presentation", role);
  const titleLike =
    role === "title" ||
    role === "heading" ||
    role === "subheading" ||
    role === "caption";
  return {
    ...createTextBlock({
      role,
      content: "",
      fontFamily: style.fontFamily,
      fontSize: style.fontSize,
      fontWeight: style.fontWeight,
      lineHeight: style.lineHeight,
      align: align ?? (titleLike ? "center" : "left"),
      verticalAlign: verticalAlign ?? (titleLike ? "middle" : "top"),
      frame,
    }),
    placeholder: true,
    placeholderHint: hint,
  };
}

function mapPlaceholder(frame: DesignFrame, hint = "Click to add map"): DesignBlock {
  return {
    ...createMapEmbedBlock("", frame, null),
    placeholder: true,
    placeholderHint: hint,
  };
}

function chartPlaceholder(frame: DesignFrame, hint = "Click to add chart"): DesignBlock {
  return {
    ...createAssetEmbedBlock("chart", "layout-chart", frame),
    title: "Chart",
    placeholder: true,
    placeholderHint: hint,
  };
}

function imagePlaceholder(frame: DesignFrame, hint = "Click to add image"): DesignBlock {
  return {
    ...createAssetEmbedBlock("snapshot", "layout-image", frame),
    title: "Image",
    placeholder: true,
    placeholderHint: hint,
  };
}

function statPlaceholder(frame: DesignFrame, hint = "Big number"): DesignBlock {
  return {
    ...createAssetEmbedBlock("stats", "layout-stats", frame),
    variableLabel: "Metric",
    variableValue: "",
    placeholder: true,
    placeholderHint: hint,
  };
}

/** Build placeholder blocks for a layout at the given page size. */
export function buildPresentationLayoutBlocks(
  layoutId: PresentationLayoutId,
  pageW: number,
  pageH: number,
): DesignBlock[] {
  const f = (x: number, y: number, w: number, h: number) =>
    pctFrame(pageW, pageH, x, y, w, h);

  switch (layoutId) {
    case "blank":
      return [];
    case "title":
      return [
        textPlaceholder("title", "Click to add title", f(10, 30, 80, 14), "center"),
        textPlaceholder(
          "subheading",
          "Click to add subtitle",
          f(18, 50, 64, 10),
          "center",
        ),
      ];
    case "title-body":
      return [
        textPlaceholder("heading", "Click to add title", f(6, 8, 88, 12)),
        textPlaceholder("paragraph", "Click to add text", f(6, 26, 88, 58)),
      ];
    case "section":
      return [
        textPlaceholder(
          "title",
          "Click to add section title",
          f(10, 36, 80, 18),
          "center",
        ),
      ];
    case "title-only":
      return [textPlaceholder("heading", "Click to add title", f(6, 10, 88, 14))];
    case "two-column":
      return [
        textPlaceholder("heading", "Click to add title", f(6, 6, 88, 12)),
        textPlaceholder("paragraph", "Click to add text", f(6, 24, 42, 62)),
        textPlaceholder("paragraph", "Click to add text", f(52, 24, 42, 62)),
      ];
    case "map-focus":
      return [
        textPlaceholder("heading", "Click to add title", f(6, 4, 55, 10)),
        mapPlaceholder(f(4, 18, 92, 74)),
      ];
    case "map-text":
      return [
        textPlaceholder("heading", "Click to add title", f(6, 4, 88, 10)),
        mapPlaceholder(f(4, 18, 48, 72)),
        textPlaceholder("paragraph", "Click to add text", f(56, 18, 40, 72)),
      ];
    case "text-map":
      return [
        textPlaceholder("heading", "Click to add title", f(6, 4, 88, 10)),
        textPlaceholder("paragraph", "Click to add text", f(4, 18, 40, 72)),
        mapPlaceholder(f(48, 18, 48, 72)),
      ];
    case "two-maps":
      return [
        textPlaceholder("heading", "Click to add title", f(6, 4, 88, 10)),
        mapPlaceholder(f(4, 18, 44, 72), "Click to add map"),
        mapPlaceholder(f(52, 18, 44, 72), "Click to add map"),
      ];
    case "big-number":
      return [
        textPlaceholder("heading", "Click to add title", f(6, 6, 88, 10)),
        statPlaceholder(f(28, 28, 44, 42), "Click to add number"),
      ];
    case "three-numbers":
      return [
        textPlaceholder("heading", "Click to add title", f(6, 6, 88, 10)),
        statPlaceholder(f(4, 30, 28, 42), "Click to add number"),
        statPlaceholder(f(36, 30, 28, 42), "Click to add number"),
        statPlaceholder(f(68, 30, 28, 42), "Click to add number"),
      ];
    case "title-chart":
      return [
        textPlaceholder("heading", "Click to add title", f(6, 6, 88, 10)),
        chartPlaceholder(f(8, 22, 84, 66)),
      ];
    case "chart-text":
      return [
        textPlaceholder("heading", "Click to add title", f(6, 4, 88, 10)),
        chartPlaceholder(f(4, 18, 54, 72)),
        textPlaceholder("paragraph", "Click to add text", f(62, 18, 34, 72)),
      ];
    case "image-caption":
      return [
        imagePlaceholder(f(12, 6, 76, 64)),
        textPlaceholder("caption", "Click to add caption", f(12, 74, 76, 12), "center"),
      ];
    default:
      return [];
  }
}

export function newSlideFromLayout(
  layoutId: PresentationLayoutId,
  pageW: number,
  pageH: number,
  title: string,
): { id: string; title: string; blocks: DesignBlock[] } {
  return {
    id: newDesignId("slide"),
    title,
    blocks: buildPresentationLayoutBlocks(layoutId, pageW, pageH),
  };
}
