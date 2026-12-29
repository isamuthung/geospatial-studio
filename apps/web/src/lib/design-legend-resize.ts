import { MIN_BLOCK, type DesignFrame } from "@/lib/design-document";

/** Floor so a map legend stays readable after hug / aspect-lock resize. */
export const MIN_LEGEND_BLOCK = { w: 80, h: 56 };

export function clampLegendVisualSize(
  width: number,
  height: number,
): { width: number; height: number } | null {
  if (width < 8 || height < 8) return null;
  const minScale = Math.max(
    MIN_LEGEND_BLOCK.w / width,
    MIN_LEGEND_BLOCK.h / height,
    1,
  );
  return { width: width * minScale, height: height * minScale };
}

/** Hug empty margin only — never grow past the author frame. */
export function hugLegendToFrame(
  frame: { width: number; height: number },
  visualW: number,
  visualH: number,
  opts?: { grow?: boolean },
): { width: number; height: number } | null {
  if (visualW < 8 || visualH < 8) return null;
  if (opts?.grow) return clampLegendVisualSize(visualW, visualH);
  const fit = Math.min(1, frame.width / visualW, frame.height / visualH);
  return clampLegendVisualSize(visualW * fit, visualH * fit);
}

export type LegendResizeEdge =
  | "n"
  | "s"
  | "e"
  | "w"
  | "ne"
  | "nw"
  | "se"
  | "sw";

/** Uniform scale from a free-form edge drag, keeping the start aspect. */
export function applyAspectLockedResize(
  orig: DesignFrame,
  edge: LegendResizeEdge,
  dx: number,
  dy: number,
  min = MIN_LEGEND_BLOCK,
): DesignFrame {
  const aspect = orig.width / Math.max(1, orig.height);
  let scale: number;
  if (edge === "e" || edge === "w") {
    const nextW = edge === "e" ? orig.width + dx : orig.width - dx;
    scale = nextW / Math.max(1, orig.width);
  } else if (edge === "n" || edge === "s") {
    const nextH = edge === "s" ? orig.height + dy : orig.height - dy;
    scale = nextH / Math.max(1, orig.height);
  } else {
    const scaleX =
      (edge.includes("e") ? orig.width + dx : orig.width - dx) /
      Math.max(1, orig.width);
    const scaleY =
      (edge.includes("s") ? orig.height + dy : orig.height - dy) /
      Math.max(1, orig.height);
    scale =
      Math.abs(dx) / Math.max(1, orig.width) >
      Math.abs(dy) / Math.max(1, orig.height)
        ? scaleX
        : scaleY;
  }
  const minScale = Math.max(min.w / orig.width, min.h / orig.height);
  scale = Math.max(minScale, scale);
  const width = orig.width * scale;
  const height = width / aspect;
  let x = orig.x;
  let y = orig.y;
  if (edge.includes("w")) x = orig.x + orig.width - width;
  if (edge.includes("n")) y = orig.y + orig.height - height;
  return { x, y, width, height };
}

export function legendFrameNeedsHug(
  frame: Pick<DesignFrame, "width" | "height">,
  width: number,
  height: number,
  slack = 2,
): boolean {
  return (
    Math.abs(frame.width - width) > slack ||
    Math.abs(frame.height - height) > slack
  );
}
