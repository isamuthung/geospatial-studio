/**
 * SVG markup for charts — same layout math as ChartRenderer so Preview and
 * the static zip paint one look.
 */

import {
  type BuiltChart,
  formatChartCount,
  formatPieShare,
  integerPercents,
} from "@/lib/chart-data";
import { getStyleDefaults, type ChartStyle } from "@/lib/chart-model";

function esc(s: unknown): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatShort(n: number): string {
  const trim = (v: number) => v.toFixed(1).replace(/\.0$/, "");
  if (Math.abs(n) >= 1e6) return `${trim(n / 1e6)}M`;
  if (Math.abs(n) >= 1e3) return `${trim(n / 1e3)}k`;
  if (Number.isInteger(n)) return String(n);
  if (Math.abs(n) < 1) return String(Number(n.toPrecision(2)));
  if (Math.abs(n) >= 100) return String(Math.round(n));
  return n.toFixed(1);
}

/** Axis that starts at 0 and steps by 1, 2, 2.5 or 5 times a power of ten. */
export function niceAxis(
  max: number,
  wholeNumbers = false,
): { max: number; ticks: number[] } {
  const top = Number.isFinite(max) && max > 0 ? max : 1;
  const rough = top / 4;
  const mag = 10 ** Math.floor(Math.log10(rough));
  const mult = [1, 2, 2.5, 5, 10].find((m) => m * mag >= rough * 0.999) ?? 10;
  let step = mult * mag;
  if (wholeNumbers) step = Math.max(1, Math.ceil(step));
  const count = Math.max(1, Math.ceil(top / step - 1e-9));
  const ticks = Array.from({ length: count + 1 }, (_, i) =>
    Number((i * step).toPrecision(12)),
  );
  return { max: ticks[count]!, ticks };
}

function attr(style: Record<string, string | number | undefined | null>): string {
  const parts: string[] = [];
  for (const [k, v] of Object.entries(style)) {
    if (v == null || v === "") continue;
    parts.push(`${k}:${String(v).replace(/"/g, "'")}`);
  }
  return parts.join(";");
}

type LegendOpts = {
  chart: BuiltChart;
  x: number;
  y: number;
  fontSize: number;
  vertical?: boolean;
  maxItems?: number;
  columns?: number;
  showPct?: boolean;
  maxLabelChars?: number;
  colW?: number;
  rowH?: number;
  percents?: number[];
};

function legendSvg(opts: LegendOpts): string {
  const {
    chart,
    x,
    y,
    fontSize,
    vertical,
    maxItems = 8,
    columns = 4,
    showPct = false,
    maxLabelChars = 18,
    colW = 110,
    rowH = 20,
    percents,
  } = opts;
  const total = chart.points.reduce((s, p) => s + p.value, 0) || 1;
  const items = chart.points.slice(0, maxItems);
  const cols = Math.max(1, columns);
  const sharePct =
    percents && percents.length === chart.points.length
      ? percents
      : integerPercents(chart.points.map((p) => p.value));
  let inner = "";
  items.forEach((p, i) => {
    const tx = vertical ? 0 : (i % cols) * colW;
    const ty = vertical ? i * rowH : Math.floor(i / cols) * rowH;
    const pct = sharePct[i] ?? Math.round((p.value / total) * 100);
    const raw = showPct
      ? `${p.label} ${formatPieShare(p.value, pct)}`
      : p.label;
    const label =
      raw.length > maxLabelChars
        ? `${raw.slice(0, Math.max(1, maxLabelChars - 1))}…`
        : raw;
    inner += `<g transform="translate(${tx}, ${ty})"><rect width="10" height="10" fill="${esc(p.color || "#7c6bc7")}" rx="1"/><text x="14" y="10" font-size="${fontSize}" fill="#3f3f46">${esc(label)}</text></g>`;
  });
  if (chart.points.length > maxItems) {
    const moreY = vertical
      ? items.length * rowH + 12
      : Math.ceil(items.length / cols) * rowH + 4;
    inner += `<text x="0" y="${moreY}" font-size="${Math.max(10, fontSize - 1)}" fill="#a1a1aa">+${chart.points.length - maxItems} more</text>`;
  }
  return `<g transform="translate(${x}, ${y})">${inner}</g>`;
}

/** Break a category label at spaces, shortening what still does not fit. */
export function wrapLabel(
  label: string,
  maxChars: number,
  maxLines: number,
): string[] {
  const cut = (s: string) =>
    s.length > maxChars ? `${s.slice(0, Math.max(1, maxChars - 1))}…` : s;
  if (label.length <= maxChars || maxLines < 2) return [cut(label)];
  const lines: string[] = [];
  const words = label.split(/\s+/);
  while (words.length && lines.length < maxLines - 1) {
    let line = words.shift()!;
    while (words.length && `${line} ${words[0]}`.length <= maxChars)
      line += ` ${words.shift()}`;
    lines.push(cut(line));
  }
  if (words.length) lines.push(cut(words.join(" ")));
  return lines;
}

function barsSvg(
  chart: BuiltChart,
  w: number,
  h: number,
  maxV: number,
  style: ChartStyle,
): string {
  const n = chart.points.length;
  const gap = 4;
  const bw = Math.max(4, (w - gap * (n + 1)) / n);
  const isHist = chart.type === "histogram";
  const maxChars = Math.max(4, Math.min(14, Math.floor((bw + gap) / 4.2)));
  let inner = "";
  chart.points.forEach((p, i) => {
    const bh = (p.value / maxV) * (h - 4);
    const x = gap + i * (bw + gap);
    const y = h - bh;
    const showTick =
      !isHist ||
      n <= 8 ||
      i === 0 ||
      i === n - 1 ||
      i === Math.floor((n - 1) / 2);
    const label = String(p.label ?? "");
    const lines = wrapLabel(label, maxChars, isHist ? 1 : 2);
    inner += `<g><rect x="${x}" y="${y}" width="${bw}" height="${bh}" fill="${esc(p.color || "#7c6bc7")}" rx="1"/>`;
    if (style.showValueLabels !== false) {
      inner += `<text x="${x + bw / 2}" y="${y - 3}" text-anchor="middle" font-size="${(style.labelFontSize ?? 10) - 1}" fill="#3f3f46" font-weight="${style.labelBold ? 700 : 400}">${esc(formatShort(p.value))}</text>`;
    }
    if (showTick) {
      inner += `<text text-anchor="middle" font-size="8" fill="#71717a">${lines
        .map((l, j) => `<tspan x="${x + bw / 2}" y="${h + 11 + j * 9}">${esc(l)}</tspan>`)
        .join("")}</text>`;
    }
    inner += "</g>";
  });
  return `<g>${inner}</g>`;
}

function lineSvg(
  chart: BuiltChart,
  w: number,
  h: number,
  maxV: number,
  style: ChartStyle,
  area: boolean,
): string {
  const n = chart.points.length;
  if (n < 1) return "";
  const pts = chart.points.map((p, i) => {
    const x = n === 1 ? w / 2 : (i / (n - 1)) * w;
    const y = h - (p.value / maxV) * (h - 4);
    return { x, y, p };
  });
  const lineD = pts.map((p, i) => `${i === 0 ? "M" : "L"}${p.x},${p.y}`).join(" ");
  const last = pts[pts.length - 1]!;
  const first = pts[0]!;
  const areaD = `${lineD} L${last.x},${h} L${first.x},${h} Z`;
  const color = pts[0]?.p.color || "#7c6bc7";
  let inner = "";
  if (area) inner += `<path d="${esc(areaD)}" fill="${esc(color)}" opacity="0.25"/>`;
  inner += `<path d="${esc(lineD)}" fill="none" stroke="${esc(color)}" stroke-width="2"/>`;
  for (const { x, y, p } of pts) {
    inner += `<g><circle cx="${x}" cy="${y}" r="2.5" fill="${esc(color)}"/>`;
    if (style.showValueLabels !== false) {
      inner += `<text x="${x}" y="${y - 6}" text-anchor="middle" font-size="8" fill="#3f3f46">${esc(formatShort(p.value))}</text>`;
    }
    inner += "</g>";
  }
  return `<g>${inner}</g>`;
}

function pieSvg(
  chart: BuiltChart,
  w: number,
  h: number,
  style: ChartStyle,
): string {
  const total = chart.points.reduce((s, p) => s + p.value, 0) || 1;
  const labelsOn =
    style.showValueLabels !== false && style.showPercents !== false;
  const labelFont = style.fontFamily || "sans-serif";
  const labelSize = Math.max(10, style.labelFontSize ?? 12);
  const labelWeight = style.labelBold ? 600 : 400;
  const cx = w / 2;
  const cy = h / 2;
  const r = Math.max(28, Math.min(w, h) / 2 - 10);
  const percents = integerPercents(chart.points.map((p) => p.value));
  let angle = -Math.PI / 2;
  let inner = "";
  chart.points.forEach((p, i) => {
    const slice = (p.value / total) * Math.PI * 2;
    const a0 = angle;
    const a1 = angle + slice;
    angle = a1;
    const pct = percents[i] ?? 0;
    const mid = (a0 + a1) / 2;
    const large = a1 - a0 > Math.PI ? 1 : 0;
    const x0 = cx + r * Math.cos(a0);
    const y0 = cy + r * Math.sin(a0);
    const x1 = cx + r * Math.cos(a1);
    const y1 = cy + r * Math.sin(a1);
    // An arc that ends where it starts draws nothing, so one full slice is two halves.
    const d =
      slice >= Math.PI * 2 - 1e-6
        ? `M${cx},${cy - r} A${r},${r} 0 1 1 ${cx},${cy + r} A${r},${r} 0 1 1 ${cx},${cy - r} Z`
        : `M${cx},${cy} L${x0},${y0} A${r},${r} 0 ${large} 1 ${x1},${y1} Z`;
    const useInside = labelsOn && r >= 60 && pct >= 5 && a1 - a0 > 0.22;
    const lx = cx + r * 0.55 * Math.cos(mid);
    const ly = cy + r * 0.55 * Math.sin(mid);
    const pctText = p.value > 0 && pct <= 0 ? "&lt;1%" : `${Math.max(0, pct)}%`;
    inner += `<g><path d="${esc(d)}" fill="${esc(p.color || "#3d6b8a")}"/>`;
    if (useInside) {
      inner += `<text text-anchor="middle" font-size="${labelSize}" fill="#fff" font-weight="${labelWeight}"><tspan x="${lx}" y="${ly - 1}">${pctText}</tspan><tspan x="${lx}" y="${ly + labelSize}">(${esc(formatChartCount(p.value))})</tspan></text>`;
    }
    inner += "</g>";
  });
  return `<g font-family="${esc(labelFont)}">${inner}</g>`;
}

/** Round axis range around the values. Unlike bars, points need not start at 0. */
export function niceRange(values: number[]): {
  min: number;
  max: number;
  ticks: number[];
} {
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of values) {
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  if (!(hi >= lo)) return { min: 0, max: 1, ticks: [0, 1] };
  if (hi === lo) {
    const pad = Math.abs(lo) * 0.1 || 1;
    lo -= pad;
    hi += pad;
  }
  const step = niceAxis(hi - lo).ticks[1]!;
  const first = Math.floor(lo / step + 1e-9);
  const last = Math.ceil(hi / step - 1e-9);
  const ticks = Array.from({ length: last - first + 1 }, (_, i) =>
    Number(((first + i) * step).toPrecision(12)),
  );
  return { min: ticks[0]!, max: ticks[ticks.length - 1]!, ticks };
}

function scatterRanges(chart: BuiltChart) {
  const finite = (v: number | null | undefined): v is number =>
    v != null && Number.isFinite(v);
  return {
    x: niceRange(chart.points.map((p) => p.x).filter(finite)),
    y: niceRange(chart.points.map((p) => p.y).filter(finite)),
  };
}

function scatterSvg(
  chart: BuiltChart,
  w: number,
  h: number,
  hideChrome: boolean,
): string {
  const { x: xExt, y: yExt } = scatterRanges(chart);
  const dx = xExt.max - xExt.min || 1;
  const dy = yExt.max - yExt.min || 1;
  const color = chart.points[0]?.color || "#7c6bc7";
  const margin = hideChrome ? 2 : 4;
  const plotW = Math.max(8, w - margin * 2);
  const plotH = Math.max(8, h - margin * 2);
  let inner = "";
  chart.points.forEach((p) => {
    if (p.x == null || p.y == null) return;
    const nx = Math.min(1, Math.max(0, (p.x - xExt.min) / dx));
    const ny = Math.min(1, Math.max(0, (p.y - yExt.min) / dy));
    const x = margin + nx * plotW;
    const y = margin + (1 - ny) * plotH;
    inner += `<circle cx="${x}" cy="${y}" r="${hideChrome ? 2 : 3}" fill="${esc(p.color || color)}" opacity="0.85"/>`;
  });
  return `<g>${inner}</g>`;
}

export function chartToSvgString(opts: {
  chart: BuiltChart;
  style?: ChartStyle | null;
  width?: number;
  height?: number;
  className?: string;
  hideChrome?: boolean;
}): string {
  const chartIn = opts.chart;
  const style = { ...getStyleDefaults(), ...(opts.style || {}) };
  const width = opts.width ?? 320;
  const height = opts.height ?? 200;
  const className = opts.className || "";
  const hideChrome = Boolean(opts.hideChrome);
  const hidden = new Set(style.hiddenCategories || []);
  const chart =
    hidden.size > 0
      ? {
          ...chartIn,
          points: chartIn.points.filter((p) => !hidden.has(p.label)),
        }
      : chartIn;
  const isPie = chart.type === "pie";
  const legendPos = style.legendPosition || "bottom";
  const showLegend =
    !hideChrome && style.legendVisible !== false && chart.type !== "scatter";
  const font = style.fontFamily || "sans-serif";
  const fontSize = style.labelFontSize ?? 12;
  const legendFont = style.legendFontSize ?? fontSize;
  const titleSize = style.titleFontSize ?? fontSize + 1;
  const fontWeight = style.labelBold ? 700 : 400;
  const fontStyle = style.labelItalic ? "italic" : "normal";
  const piePercents = isPie
    ? integerPercents(chart.points.map((p) => p.value))
    : [];
  const longest = chart.points.reduce((m, p, i) => {
    const name = String(p.label ?? "");
    const extra =
      isPie && style.showPercents !== false
        ? ` ${formatPieShare(p.value, piePercents[i] ?? 0)}`
        : "";
    return Math.max(m, name.length + extra.length);
  }, 0);
  const legendItemCount = showLegend
    ? Math.min(
        chart.points.length,
        chart.type === "histogram" || isPie ? 24 : 16,
      )
    : 0;
  const legendColW = Math.max(
    isPie ? 128 : 96,
    Math.min(isPie ? 260 : 168, 28 + Math.min(longest, isPie ? 40 : 18) * (fontSize * 0.62)),
  );
  // Only as many columns as fit, or the last ones run off the chart.
  const legendCols =
    legendPos === "right"
      ? 1
      : Math.max(
          1,
          Math.min(4, legendItemCount, Math.floor((width - 16) / legendColW)),
        );
  const legendRows =
    legendPos === "right"
      ? legendItemCount
      : Math.ceil(legendItemCount / Math.max(1, legendCols));
  const legendRowH = Math.max(18, legendFont + 8);
  const legendH =
    showLegend && (legendPos === "top" || legendPos === "bottom")
      ? Math.max(28, legendRows * legendRowH + 10)
      : 0;
  const legendW =
    showLegend && legendPos === "right"
      ? Math.min(
          isPie ? 240 : 180,
          Math.max(
            isPie ? 140 : 80,
            24 + Math.min(longest, isPie ? 36 : 16) * (fontSize * 0.62),
          ),
        )
      : 0;
  const padL = hideChrome ? 4 : isPie ? 4 : style.ticksVisible !== false ? 44 : 12;
  const padT = hideChrome
    ? 4
    : (style.title ? 28 : isPie ? 4 : 12) +
      (style.subtitle && style.title ? 16 : style.subtitle ? 18 : 0);
  const hasAxisFieldTitles =
    !hideChrome &&
    !isPie &&
    style.ticksVisible !== false &&
    Boolean(
      (chart.xTitle || style.xAxisTitle || "").trim() ||
        (chart.yTitle || style.yAxisTitle || "").trim(),
    );
  const padR = hideChrome ? 4 : legendW ? 4 : isPie ? 4 : 12;
  const padB =
    (hideChrome
      ? 4
      : isPie
        ? 4
        : style.ticksVisible !== false
          ? hasAxisFieldTitles
            ? 46
            : 28
          : 12) + (legendPos === "bottom" ? legendH : 0);
  const topExtra = legendPos === "top" ? legendH : 0;
  const plotW = Math.max(40, width - padL - padR - legendW);
  const plotH = Math.max(40, height - padT - padB - topExtra);

  if (chart.error || !chart.points.length) {
    const msg = esc(chart.error || "No data to plot.");
    return `<div class="${esc(className)}" style="${attr({
      width: `${width}px`,
      height: `${height}px`,
      display: "flex",
      "align-items": "center",
      "justify-content": "center",
      "font-size": "10px",
      color: "#a1a1aa",
      background: style.backgroundColor,
      "font-family": font,
    })}">${msg}</div>`;
  }

  const title = style.title || "";
  const values = chart.points.map((p) => p.value);
  const axis = niceAxis(Math.max(0, ...values), values.every(Number.isInteger));
  const maxV = axis.max;
  const borderW = style.borderWidth ?? 0;
  const borderColor = style.borderColor || "#e5e7eb";
  const showBorder =
    borderW > 1 || (borderW > 0 && borderColor.toLowerCase() !== "#e5e7eb");
  const svgStyle = attr({
    background: style.transparent
      ? "transparent"
      : style.backgroundColor || "#fff",
    border: showBorder ? `${borderW}px solid ${borderColor}` : undefined,
    "font-family": font,
    display: "block",
  });

  let body = "";
  if (title && !hideChrome) {
    body += `<text x="${width / 2}" y="16" text-anchor="middle" font-size="${titleSize}" font-weight="600" fill="#18181b">${esc(title)}</text>`;
  }
  if (style.subtitle && !hideChrome) {
    body += `<text x="${width / 2}" y="${title ? 30 : 16}" text-anchor="middle" font-size="${Math.max(8, fontSize - 1)}" fill="#71717a">${esc(style.subtitle)}</text>`;
  }
  if (showLegend && legendPos === "top") {
    body += legendSvg({
      chart,
      x: Math.max(8, (width - Math.min(width - 16, legendCols * legendColW)) / 2),
      y: padT - 4,
      fontSize: legendFont,
      maxItems: legendItemCount,
      columns: legendCols,
      colW: legendColW,
      rowH: legendRowH,
      showPct: isPie && style.showPercents !== false,
      percents: piePercents,
      maxLabelChars: isPie ? 48 : 18,
    });
  }

  let plot = "";
  if (
    style.gridlinesVisible !== false &&
    chart.type !== "pie" &&
    !hideChrome
  ) {
    for (const t of [0.25, 0.5, 0.75, 1]) {
      plot += `<line x1="0" x2="${plotW}" y1="${plotH * (1 - t)}" y2="${plotH * (1 - t)}" stroke="#e4e4e7" stroke-width="1"/>`;
    }
  }
  if (chart.type === "pie") plot += pieSvg(chart, plotW, plotH, style);
  else if (chart.type === "scatter")
    plot += scatterSvg(chart, plotW, plotH, hideChrome);
  else if (chart.type === "line" || chart.type === "area")
    plot += lineSvg(chart, plotW, plotH, maxV, style, chart.type === "area");
  else plot += barsSvg(chart, plotW, plotH, maxV, style);

  if (!hideChrome && style.ticksVisible !== false && chart.type !== "pie") {
    plot += `<line x1="0" y1="${plotH}" x2="${plotW}" y2="${plotH}" stroke="#a1a1aa" stroke-width="1"/><line x1="0" y1="0" x2="0" y2="${plotH}" stroke="#a1a1aa" stroke-width="1"/>`;
    const isScatter = chart.type === "scatter";
    const ranges = isScatter ? scatterRanges(chart) : null;
    const yTicks = ranges
      ? ranges.y.ticks.map((t) => ({
          t,
          y:
            4 +
            (1 - (t - ranges.y.min) / (ranges.y.max - ranges.y.min)) *
              (plotH - 8),
        }))
      : // Same scale as the bars, which leave 4px of headroom.
        axis.ticks.map((t) => ({ t, y: plotH - (t / maxV) * (plotH - 4) }));
    for (const { t, y } of yTicks) {
      plot += `<g><line x1="-3" y1="${y}" x2="0" y2="${y}" stroke="#a1a1aa" stroke-width="1"/><text x="-6" y="${y + 3}" text-anchor="end" font-size="${Math.max(7, fontSize - 2)}" fill="#a1a1aa">${esc(formatShort(t))}</text></g>`;
    }
    for (const t of ranges?.x.ticks ?? []) {
      const x =
        4 + ((t - ranges!.x.min) / (ranges!.x.max - ranges!.x.min)) * (plotW - 8);
      plot += `<g><line x1="${x}" y1="${plotH}" x2="${x}" y2="${plotH + 3}" stroke="#a1a1aa" stroke-width="1"/><text x="${x}" y="${plotH + 13}" text-anchor="middle" font-size="${Math.max(7, fontSize - 2)}" fill="#a1a1aa">${esc(formatShort(t))}</text></g>`;
    }
    plot += `<text x="${plotW / 2}" y="${plotH + 32}" text-anchor="middle" font-size="${fontSize - 1}" fill="#71717a" font-weight="${fontWeight}" font-style="${fontStyle}">${esc(chart.xTitle || style.xAxisTitle || "")}</text>`;
    plot += `<text x="${-plotH / 2}" y="-34" text-anchor="middle" font-size="${fontSize - 1}" fill="#71717a" transform="rotate(-90)" font-weight="${fontWeight}" font-style="${fontStyle}">${esc(chart.yTitle || style.yAxisTitle || "")}</text>`;
  }
  body += `<g transform="translate(${padL}, ${padT + topExtra})">${plot}</g>`;

  if (showLegend && legendPos === "bottom") {
    body += legendSvg({
      chart,
      x: Math.max(8, (width - Math.min(width - 16, legendCols * legendColW)) / 2),
      y: height - legendH + 4,
      fontSize: legendFont,
      maxItems: legendItemCount,
      columns: legendCols,
      colW: legendColW,
      rowH: legendRowH,
      showPct: isPie && style.showPercents !== false,
      percents: piePercents,
      maxLabelChars: isPie ? 48 : 18,
    });
  }
  if (showLegend && legendPos === "right") {
    body += legendSvg({
      chart,
      x: width - legendW + 4,
      y: padT + topExtra,
      fontSize: legendFont,
      vertical: true,
      maxItems: legendItemCount,
      rowH: legendRowH,
      showPct: isPie && style.showPercents !== false,
      percents: piePercents,
      maxLabelChars: Math.max(
        12,
        Math.floor((legendW - 28) / (fontSize * 0.52)),
      ),
    });
  }

  return `<svg width="${width}" height="${height}" class="${esc(className)}" style="${svgStyle}" xmlns="http://www.w3.org/2000/svg">${body}</svg>`;
}
