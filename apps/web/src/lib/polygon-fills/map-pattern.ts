import type { FillPattern, PlatformPolygonFill } from "@/lib/polygon-fills/catalog";

/** Source tile. MapLibre `pixelRatio` shrinks/grows it on screen with zoom. */
const TILE = 64;

export type PatternZoomBand = "overview" | "region" | "city" | "parcel";

export function patternZoomBand(zoom: number): PatternZoomBand {
  if (zoom < 7) return "overview";
  if (zoom < 10) return "region";
  if (zoom < 13) return "city";
  return "parcel";
}

/** Higher ratio → smaller on-screen repeat (denser at statewide zoom). */
export function patternPixelRatio(band: PatternZoomBand): number {
  if (band === "overview") return 2.4;
  if (band === "region") return 1.6;
  if (band === "city") return 1;
  return 0.7;
}

function hexToRgba(hex: string, alpha = 1): string {
  const h = hex.replace("#", "");
  const n = parseInt(h.length === 3 ? h.replace(/./g, (c) => c + c) : h, 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r},${g},${b},${alpha})`;
}

export function patternNeedsImage(pattern: FillPattern): boolean {
  return (
    pattern === "hatch" ||
    pattern === "hatch-horizontal" ||
    pattern === "crosshatch" ||
    pattern === "dots" ||
    pattern === "dots-dense" ||
    pattern === "stipple" ||
    pattern === "stripes" ||
    pattern === "waves"
  );
}

export function drawPolygonPatternImage(
  pattern: FillPattern,
  color: string,
): ImageData | null {
  if (typeof document === "undefined") return null;
  if (!patternNeedsImage(pattern)) return null;
  const canvas = document.createElement("canvas");
  canvas.width = TILE;
  canvas.height = TILE;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.clearRect(0, 0, TILE, TILE);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 2.1;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (pattern === "hatch") {
    ctx.save();
    ctx.translate(TILE / 2, TILE / 2);
    ctx.rotate(Math.PI / 4);
    ctx.translate(-TILE / 2, -TILE / 2);
    for (let x = -TILE; x < TILE * 2; x += 6) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, TILE);
      ctx.stroke();
    }
    ctx.restore();
  } else if (pattern === "hatch-horizontal") {
    for (let y = 3; y < TILE; y += 6) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(TILE, y);
      ctx.stroke();
    }
  } else if (pattern === "crosshatch") {
    ctx.lineWidth = 1.7;
    for (let i = -TILE; i < TILE * 2; i += 8) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + TILE, TILE);
      ctx.moveTo(i + TILE, 0);
      ctx.lineTo(i, TILE);
      ctx.stroke();
    }
  } else if (pattern === "dots") {
    for (let y = 5; y < TILE; y += 9) {
      for (let x = 5; x < TILE; x += 9) {
        ctx.beginPath();
        ctx.arc(x, y, 2.1, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (pattern === "dots-dense") {
    for (let y = 3; y < TILE; y += 5.5) {
      for (let x = 3; x < TILE; x += 5.5) {
        ctx.beginPath();
        ctx.arc(x, y, 1.45, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (pattern === "stipple") {
    const dots: [number, number, number][] = [
      [6, 6, 1.4],
      [18, 10, 1.05],
      [11, 22, 0.9],
      [26, 24, 1.25],
      [30, 7, 0.75],
      [40, 16, 1.1],
      [48, 28, 0.85],
      [52, 8, 1],
      [38, 38, 1.2],
      [14, 40, 0.8],
      [22, 52, 1.05],
      [44, 50, 0.7],
      [56, 44, 1.15],
    ];
    for (const [x, y, r] of dots) {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (pattern === "stripes") {
    ctx.fillStyle = hexToRgba(color, 0.95);
    for (let x = 0; x < TILE; x += 8) {
      ctx.fillRect(x, 0, 3.6, TILE);
    }
  } else if (pattern === "waves") {
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let y = 5; y < TILE; y += 8) {
      ctx.moveTo(0, y);
      ctx.quadraticCurveTo(16, y - 3.5, 32, y);
      ctx.quadraticCurveTo(48, y + 3.5, 64, y);
    }
    ctx.stroke();
  }

  return ctx.getImageData(0, 0, TILE, TILE);
}

export function fillPatternImageId(
  fill: PlatformPolygonFill,
  color: string,
  band: PatternZoomBand = "city",
): string {
  return `polyfill:${fill.id}:${fill.pattern}:${color.toLowerCase()}:${band}`;
}
