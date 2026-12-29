"use client";

/** SVG chart renderer — bar/line/pie/scatter/area/histogram. */

import { type BuiltChart } from "@/lib/chart-data";
import { type ChartStyle } from "@/lib/chart-model";
import { chartToSvgString } from "@/lib/chart-svg";

type Props = {
  chart: BuiltChart;
  style?: ChartStyle | null;
  width?: number;
  height?: number;
  className?: string;
  /** Hide chrome (legend/axes) for tiny correlation embeds */
  hideChrome?: boolean;
  /** Rows are still on their way, so an empty chart is not an answer yet. */
  loading?: boolean;
};

export function ChartRenderer({
  chart,
  style,
  width = 320,
  height = 200,
  className = "",
  hideChrome = false,
  loading = false,
}: Props) {
  if (loading) {
    return (
      <div
        className="flex items-center justify-center text-[11px] text-zinc-400"
        style={{ width, height }}
      >
        Loading…
      </div>
    );
  }
  const html = chartToSvgString({
    chart,
    style,
    width,
    height,
    className,
    hideChrome,
  });
  return (
    <div
      style={{ display: "contents" }}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

/** Export SVG chart node as PNG via canvas. */
export async function exportChartPng(
  svgEl: SVGSVGElement,
  filename = "chart.png",
): Promise<void> {
  const xml = new XMLSerializer().serializeToString(svgEl);
  const blob = new Blob([xml], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const img = new Image();
  const w = svgEl.width.baseVal.value || 320;
  const h = svgEl.height.baseVal.value || 200;
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("PNG export failed"));
    img.src = url;
  });
  const canvas = document.createElement("canvas");
  const scale = 2;
  canvas.width = w * scale;
  canvas.height = h * scale;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.scale(scale, scale);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0);
  URL.revokeObjectURL(url);
  const a = document.createElement("a");
  a.download = filename;
  a.href = canvas.toDataURL("image/png");
  a.click();
}
