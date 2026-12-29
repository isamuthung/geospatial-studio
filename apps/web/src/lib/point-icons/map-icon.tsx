"use client";

import { createRoot, type Root } from "react-dom/client";

import { PointGlyph } from "@/lib/point-icons/glyphs";
import type { PlatformPointIcon } from "@/lib/point-icons/catalog";

const SIZE = 64;
const pending = new Map<string, Promise<string>>();

export function stylePointImageId(
  iconId: string,
  color: string,
  size = SIZE,
): string {
  return `pticon:${iconId}:${color.toLowerCase()}:${size}`;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("icon load failed"));
    img.src = src;
  });
}

function canvasFromImage(img: CanvasImageSource): ImageData {
  const canvas = document.createElement("canvas");
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no 2d");
  ctx.clearRect(0, 0, SIZE, SIZE);
  ctx.drawImage(img, 0, 0, SIZE, SIZE);
  return ctx.getImageData(0, 0, SIZE, SIZE);
}

async function rasterizeGlyph(
  icon: PlatformPointIcon,
  color: string,
): Promise<ImageData> {
  if (icon.dataUrl) {
    const img = await loadImage(icon.dataUrl);
    return canvasFromImage(img);
  }

  const host = document.createElement("div");
  host.style.cssText =
    "position:fixed;left:-9999px;top:0;width:64px;height:64px;display:flex;align-items:center;justify-content:center;pointer-events:none;";
  document.body.appendChild(host);
  let root: Root | null = null;
  try {
    root = createRoot(host);
    root.render(<PointGlyph icon={icon} color={color} size={48} />);
    await new Promise<void>((resolve) => {
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => resolve());
      });
    });
    const svg = host.querySelector("svg");
    const imgEl = host.querySelector("img");
    if (svg) {
      if (!svg.getAttribute("xmlns")) {
        svg.setAttribute("xmlns", "http://www.w3.org/2000/svg");
      }
      const xml = new XMLSerializer().serializeToString(svg);
      const url =
        "data:image/svg+xml;charset=utf-8," + encodeURIComponent(xml);
      const img = await loadImage(url);
      return canvasFromImage(img);
    }
    if (imgEl?.src) {
      const img = await loadImage(imgEl.src);
      return canvasFromImage(img);
    }
    throw new Error("no glyph");
  } finally {
    try {
      root?.unmount();
    } catch {
      /* ignore */
    }
    host.remove();
  }
}

export function ensureStylePointImage(
  map: { hasImage: (id: string) => boolean; addImage: (id: string, img: ImageData, opts?: { pixelRatio?: number }) => void },
  icon: PlatformPointIcon,
  color: string,
): Promise<string> {
  const id = stylePointImageId(icon.id, color);
  if (map.hasImage(id)) return Promise.resolve(id);
  const existing = pending.get(id);
  if (existing) return existing;
  const task = rasterizeGlyph(icon, color)
    .then((img) => {
      if (!map.hasImage(id)) {
        map.addImage(id, img, { pixelRatio: 2 });
      }
      return id;
    })
    .finally(() => {
      pending.delete(id);
    });
  pending.set(id, task);
  return task;
}
