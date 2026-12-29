/** Design canvas exporters — PNG / JPEG / PDF via DOM rasterization. */

import html2canvas from "html2canvas-pro";

import { EXPORT_SCALE, type DesignExportResolution } from "@/lib/design-document";

export type ExportFormat = "png" | "jpeg" | "pdf";

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function blobPartLength(part: BlobPart): number {
  if (typeof part === "string") return new TextEncoder().encode(part).length;
  if (part instanceof Uint8Array) return part.length;
  if (part instanceof ArrayBuffer) return part.byteLength;
  return 0;
}

function placeholderDataUrl(w: number, h: number): string {
  const ph = document.createElement("canvas");
  ph.width = Math.max(1, Math.round(w));
  ph.height = Math.max(1, Math.round(h));
  const ctx = ph.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#f4f4f5";
    ctx.fillRect(0, 0, ph.width, ph.height);
    ctx.strokeStyle = "#d4d4d8";
    ctx.strokeRect(0.5, 0.5, ph.width - 1, ph.height - 1);
    ctx.fillStyle = "#71717a";
    ctx.font = "12px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("Map", ph.width / 2, ph.height / 2);
  }
  return ph.toDataURL("image/png");
}

type MapShot = {
  dataUrl: string;
  x: number;
  y: number;
  w: number;
  h: number;
};

type OverlayShot = {
  canvas: HTMLCanvasElement;
  x: number;
  y: number;
};

/**
 * Convert getBoundingClientRect deltas (screen px, includes CSS zoom) into the
 * element's layout coordinate space used by html2canvas (offsetWidth/Height).
 */
function layoutScale(root: HTMLElement, rootRect: DOMRect): number {
  const layoutW = Math.max(1, root.offsetWidth);
  const visualW = Math.max(1, rootRect.width);
  return layoutW / visualW;
}

/**
 * Legends / text / chrome that sit on top of maps must be re-blitted after map
 * shots, otherwise the map composite covers them.
 */
async function captureOverlayShots(
  root: HTMLElement,
  scale: number,
): Promise<OverlayShot[]> {
  const rootRect = root.getBoundingClientRect();
  const toLayout = layoutScale(root, rootRect);
  const nodes = Array.from(
    root.querySelectorAll<HTMLElement>("[data-design-export-overlay]"),
  );
  const shots: OverlayShot[] = [];

  for (const node of nodes) {
    if (node.closest("[data-export-hide]")) continue;
    const rect = node.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) continue;
    try {
      const canvas = await html2canvas(node, {
        scale,
        backgroundColor: null,
        useCORS: true,
        allowTaint: false,
        logging: false,
        imageTimeout: 4000,
        ignoreElements: (n) => {
          if (!(n instanceof HTMLElement)) return false;
          if (n.hasAttribute("data-export-hide")) return true;
          if (n.tagName === "CANVAS") return true;
          return false;
        },
      });
      if (canvas.width < 1 || canvas.height < 1) continue;
      shots.push({
        canvas,
        x: (rect.left - rootRect.left) * toLayout,
        y: (rect.top - rootRect.top) * toLayout,
      });
    } catch {
      /* skip failed overlay */
    }
  }

  return shots;
}

/**
 * Two-pass export that never feeds MapLibre WebGL canvases into html2canvas:
 * 1) Snapshot maps (or placeholders) and hide map hosts
 * 2) Rasterize the page without those canvases
 * 3) Composite map images onto a fresh 2d canvas
 * 4) Re-blit legends / chrome that sit above maps
 */
function prepareMapShots(root: HTMLElement): {
  shots: MapShot[];
  restore: () => void;
} {
  const rootRect = root.getBoundingClientRect();
  const toLayout = layoutScale(root, rootRect);
  const shots: MapShot[] = [];
  const restores: Array<() => void> = [];

  // Prefer design map hosts; also catch any leftover MapLibre canvases in-page.
  const hosts = new Set<HTMLElement>();
  root.querySelectorAll("[data-design-map-preview]").forEach((n) => {
    if (n instanceof HTMLElement) hosts.add(n);
  });
  root.querySelectorAll("canvas.maplibregl-canvas").forEach((c) => {
    const host =
      (c.closest("[data-design-map-preview]") as HTMLElement | null) ||
      (c.parentElement as HTMLElement | null);
    if (host) hosts.add(host);
  });

  for (const host of hosts) {
    const rect = host.getBoundingClientRect();
    const canvas =
      host.querySelector("canvas.maplibregl-canvas") ||
      host.querySelector("canvas");
    let dataUrl = "";
    if (canvas instanceof HTMLCanvasElement) {
      try {
        dataUrl = canvas.toDataURL("image/png");
      } catch {
        dataUrl = "";
      }
    }
    const layoutW = Math.max(1, rect.width * toLayout);
    const layoutH = Math.max(1, rect.height * toLayout);
    if (!dataUrl) {
      dataUrl = placeholderDataUrl(layoutW, layoutH);
    }

    shots.push({
      dataUrl,
      x: (rect.left - rootRect.left) * toLayout,
      y: (rect.top - rootRect.top) * toLayout,
      w: layoutW,
      h: layoutH,
    });

    // Hide the whole map host so html2canvas never walks its WebGL canvas.
    const prevVisibility = host.style.visibility;
    const prevPointer = host.style.pointerEvents;
    host.style.visibility = "hidden";
    host.style.pointerEvents = "none";
    restores.push(() => {
      host.style.visibility = prevVisibility;
      host.style.pointerEvents = prevPointer;
    });
  }

  // Belt-and-suspenders: hide any remaining canvases under root.
  root.querySelectorAll("canvas").forEach((c) => {
    if (!(c instanceof HTMLCanvasElement)) return;
    if (c.style.visibility === "hidden") return;
    const prev = c.style.visibility;
    c.style.visibility = "hidden";
    restores.push(() => {
      c.style.visibility = prev;
    });
  });

  return {
    shots,
    restore: () => {
      for (const r of restores.reverse()) r();
    },
  };
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Map snapshot decode failed"));
    img.src = src;
  });
}

/** Rasterize an HTMLElement at the given scale. */
export async function rasterizeElement(
  el: HTMLElement,
  scale: number,
  type: "image/png" | "image/jpeg" = "image/png",
  quality = 0.92,
  layout?: { width: number; height: number },
): Promise<Blob> {
  const width = Math.max(1, layout?.width ?? el.offsetWidth);
  const height = Math.max(1, layout?.height ?? el.offsetHeight);
  const { shots, restore } = prepareMapShots(el);

  try {
    await new Promise<void>((r) => requestAnimationFrame(() => r()));

    // Capture legends/chrome while maps are hidden (same visual as preview).
    const overlayShots = await captureOverlayShots(el, scale);

    let pageCanvas: HTMLCanvasElement | null = null;
    try {
      pageCanvas = await html2canvas(el, {
        scale,
        width,
        height,
        windowWidth: width,
        windowHeight: height,
        useCORS: true,
        allowTaint: false,
        backgroundColor: "#ffffff",
        logging: false,
        imageTimeout: 8000,
        ignoreElements: (node) => {
          if (!(node instanceof HTMLElement)) return false;
          if (node.hasAttribute("data-export-hide")) return true;
          if (node.tagName === "CANVAS") return true;
          if (node.classList?.contains("maplibregl-canvas")) return true;
          if (node.classList?.contains("maplibregl-canvas-container")) return true;
          if (node.hasAttribute("data-design-map-preview")) return true;
          return false;
        },
        onclone: (_doc, cloned) => {
          cloned.querySelectorAll("canvas").forEach((c) => c.remove());
          cloned
            .querySelectorAll("[data-design-map-preview], .maplibregl-map")
            .forEach((n) => {
              if (n instanceof HTMLElement) {
                n.style.background = "#f4f4f5";
                n.replaceChildren();
              }
            });
          // Neutralize CSS zoom so clone layout matches design page px.
          cloned.style.transform = "none";
          cloned.style.width = `${width}px`;
          cloned.style.height = `${height}px`;
        },
      });
    } catch {
      pageCanvas = null;
    }

    // Composite onto a brand-new 2d canvas (never WebGL).
    const out = document.createElement("canvas");
    out.width = Math.max(1, Math.round(width * scale));
    out.height = Math.max(1, Math.round(height * scale));
    const ctx = out.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, out.width, out.height);

    // Only blit the page raster if it is untainted — drawImage of a tainted
    // canvas would poison this output too.
    let pageClean = false;
    if (pageCanvas) {
      pageClean = true;
      try {
        pageCanvas.getContext("2d")?.getImageData(0, 0, 1, 1);
      } catch {
        pageClean = false;
      }
      if (pageClean) {
        try {
          ctx.drawImage(pageCanvas, 0, 0, out.width, out.height);
        } catch {
          pageClean = false;
        }
      }
    }

    for (const shot of shots) {
      try {
        const img = await loadImage(shot.dataUrl);
        ctx.drawImage(
          img,
          shot.x * scale,
          shot.y * scale,
          shot.w * scale,
          shot.h * scale,
        );
      } catch {
        /* skip bad shot */
      }
    }

    // Re-draw overlays last so legends / chrome stay above maps.
    for (const shot of overlayShots) {
      try {
        ctx.drawImage(shot.canvas, shot.x * scale, shot.y * scale);
      } catch {
        /* skip */
      }
    }

    if (!pageClean && shots.length === 0) {
      throw new Error(
        "Export blocked by a tainted canvas — reload the page and try again.",
      );
    }

    const blob = await new Promise<Blob>((resolve, reject) => {
      out.toBlob(
        (b) => (b ? resolve(b) : reject(new Error("Export failed"))),
        type,
        quality,
      );
    });
    return blob;
  } finally {
    restore();
  }
}

/** Embed JPEG page(s) as a PDF sized to the design page (CSS px → PDF pt @ 96dpi). */
export function jpegToSimplePdf(
  jpeg: Uint8Array,
  imgW: number,
  imgH: number,
  pageWidthPx: number,
  pageHeightPx: number,
): Blob {
  return jpegsToSimplePdf([
    { jpeg, imgW, imgH, pageWidthPx, pageHeightPx },
  ]);
}

export type PdfLinkAnnot = {
  /** Rect in CSS px relative to the page element’s top-left. */
  x: number;
  y: number;
  w: number;
  h: number;
  href: string;
};

export type PdfJpegPage = {
  jpeg: Uint8Array;
  imgW: number;
  imgH: number;
  pageWidthPx: number;
  pageHeightPx: number;
  /** Clickable URI annotations (Docs hyperlinks). */
  links?: PdfLinkAnnot[];
};

function pdfEscapeLiteral(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

/** Collect `[data-docs-href]` hit targets relative to a design export page. */
export function collectDocsPdfLinks(pageEl: HTMLElement): PdfLinkAnnot[] {
  const pageRect = pageEl.getBoundingClientRect();
  const scaleX = pageEl.offsetWidth / Math.max(1, pageRect.width);
  const scaleY = pageEl.offsetHeight / Math.max(1, pageRect.height);
  const out: PdfLinkAnnot[] = [];
  pageEl.querySelectorAll<HTMLElement>("[data-docs-href]").forEach((node) => {
    const href = node.getAttribute("data-docs-href")?.trim();
    if (!href) return;
    const r = node.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return;
    out.push({
      x: (r.left - pageRect.left) * scaleX,
      y: (r.top - pageRect.top) * scaleY,
      w: r.width * scaleX,
      h: r.height * scaleY,
      href,
    });
  });
  return out;
}

/** Multi-page PDF from JPEG rasters (one design page → one PDF page). */
export function jpegsToSimplePdf(pages: PdfJpegPage[]): Blob {
  if (!pages.length) {
    throw new Error("PDF export needs at least one page");
  }
  const all: BlobPart[] = ["%PDF-1.4\n"];
  const offs: number[] = [0];
  let cursor = blobPartLength("%PDF-1.4\n");

  const addObj = (n: number, body: BlobPart[]) => {
    offs[n] = cursor;
    const head = `${n} 0 obj\n`;
    all.push(head);
    cursor += blobPartLength(head);
    for (const part of body) {
      all.push(part);
      cursor += blobPartLength(part);
    }
    const tail = "\nendobj\n";
    all.push(tail);
    cursor += blobPartLength(tail);
  };

  // Object layout: 1 Catalog, 2 Pages, then per page: Page, Contents, Image, Annot*
  const pageCount = pages.length;
  const kids: string[] = [];
  let nextObj = 3;
  const pageObjs: {
    pageObj: number;
    contentObj: number;
    imageObj: number;
    annotObjs: number[];
    page: PdfJpegPage;
    pageW: number;
    pageH: number;
    content: string;
  }[] = [];

  for (const page of pages) {
    const pageW = page.pageWidthPx * 0.75;
    const pageH = page.pageHeightPx * 0.75;
    const pageObj = nextObj++;
    const contentObj = nextObj++;
    const imageObj = nextObj++;
    const annotObjs: number[] = [];
    for (const _ of page.links || []) {
      annotObjs.push(nextObj++);
    }
    kids.push(`${pageObj} 0 R`);
    const content = `q\n${pageW} 0 0 ${pageH} 0 0 cm\n/Im0 Do\nQ\n`;
    pageObjs.push({
      pageObj,
      contentObj,
      imageObj,
      annotObjs,
      page,
      pageW,
      pageH,
      content,
    });
  }

  addObj(1, ["<< /Type /Catalog /Pages 2 0 R >>"]);
  addObj(2, [
    `<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${pageCount} >>`,
  ]);

  for (const entry of pageObjs) {
    const annots =
      entry.annotObjs.length > 0
        ? ` /Annots [${entry.annotObjs.map((n) => `${n} 0 R`).join(" ")}]`
        : "";
    addObj(entry.pageObj, [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${entry.pageW} ${entry.pageH}] /Contents ${entry.contentObj} 0 R /Resources << /XObject << /Im0 ${entry.imageObj} 0 R >> >>${annots} >>`,
    ]);
    addObj(entry.contentObj, [
      `<< /Length ${entry.content.length} >>\nstream\n${entry.content}\nendstream`,
    ]);

    offs[entry.imageObj] = cursor;
    const { jpeg, imgW, imgH } = entry.page;
    const imgHead = `${entry.imageObj} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${imgW} /Height ${imgH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`;
    all.push(imgHead);
    cursor += blobPartLength(imgHead);
    all.push(new Uint8Array(jpeg));
    cursor += jpeg.length;
    const imgTail = "\nendstream\nendobj\n";
    all.push(imgTail);
    cursor += blobPartLength(imgTail);

    const links = entry.page.links || [];
    for (let i = 0; i < entry.annotObjs.length; i++) {
      const link = links[i]!;
      const annotObj = entry.annotObjs[i]!;
      // PDF y grows up; CSS y grows down.
      const x0 = link.x * 0.75;
      const y0 = entry.pageH - (link.y + link.h) * 0.75;
      const x1 = (link.x + link.w) * 0.75;
      const y1 = entry.pageH - link.y * 0.75;
      const uri = pdfEscapeLiteral(link.href);
      addObj(annotObj, [
        `<< /Type /Annot /Subtype /Link /Rect [${x0} ${y0} ${x1} ${y1}] /Border [0 0 0] /A << /S /URI /URI (${uri}) >> >>`,
      ]);
    }
  }

  const xrefPos = cursor;
  const lastObj = nextObj - 1;
  let xref = `xref\n0 ${lastObj + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= lastObj; i++) {
    xref += `${String(offs[i] ?? 0).padStart(10, "0")} 00000 n \n`;
  }
  xref += `trailer\n<< /Size ${lastObj + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  all.push(xref);

  return new Blob(all, { type: "application/pdf" });
}

export type DesignExportSource =
  | HTMLElement
  | HTMLElement[]
  | {
      pages: Array<{
        jpeg: Blob;
        widthPx: number;
        heightPx: number;
      }>;
    };

/** File name from the tab's own name, such as "Layout". */
export function exportFileBase(
  tabTitle: string | undefined,
  fallback: string,
): string {
  const clean = (tabTitle || "")
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  return clean || fallback;
}

export async function exportDesignCanvas(
  source: DesignExportSource,
  opts: {
    filenameBase: string;
    format: ExportFormat;
    resolution: DesignExportResolution;
    /** Design page size in CSS px — keeps PDF MediaBox aligned with the canvas. */
    pageSize?: { width: number; height: number };
  },
): Promise<{ blob: Blob; filename: string }> {
  const scale = EXPORT_SCALE[opts.resolution];

  // Pre-rasterized pages (Presentation slide loop).
  if (source && typeof source === "object" && "pages" in source) {
    const pages = source.pages;
    if (!pages.length) throw new Error("Export Failed — no pages");
    if (opts.format === "pdf") {
      const measured: PdfJpegPage[] = [];
      for (const p of pages) {
        const buf = new Uint8Array(await p.jpeg.arrayBuffer());
        const layoutW = Math.max(1, opts.pageSize?.width ?? p.widthPx);
        const layoutH = Math.max(1, opts.pageSize?.height ?? p.heightPx);
        measured.push({
          jpeg: buf,
          imgW: Math.max(1, p.widthPx),
          imgH: Math.max(1, p.heightPx),
          pageWidthPx: layoutW,
          pageHeightPx: layoutH,
        });
      }
      const blob = jpegsToSimplePdf(measured);
      const filename = `${opts.filenameBase}.pdf`;
      downloadBlob(blob, filename);
      return { blob, filename };
    }
    // PNG/JPEG: download each page
    let last: { blob: Blob; filename: string } | null = null;
    for (let i = 0; i < pages.length; i++) {
      const p = pages[i]!;
      const ext = opts.format === "jpeg" ? "jpeg" : "png";
      let outBlob = p.jpeg;
      if (opts.format === "png") {
        outBlob = await jpegBlobToPng(p.jpeg);
      }
      const filename =
        pages.length === 1
          ? `${opts.filenameBase}.${ext}`
          : `${opts.filenameBase}-p${String(i + 1).padStart(2, "0")}.${ext}`;
      downloadBlob(outBlob, filename);
      last = { blob: outBlob, filename };
    }
    return last!;
  }

  const nodes = Array.isArray(source) ? source : [source];
  if (!nodes.length || !nodes[0]) throw new Error("Export Failed — page not ready");

  const pdfPages: PdfJpegPage[] = [];
  let lastImage: { blob: Blob; filename: string } | null = null;

  for (let i = 0; i < nodes.length; i++) {
    const el = nodes[i]!;
    const layoutW = Math.max(1, opts.pageSize?.width ?? el.offsetWidth);
    const layoutH = Math.max(1, opts.pageSize?.height ?? el.offsetHeight);
    const imgW = Math.max(1, Math.round(layoutW * scale));
    const imgH = Math.max(1, Math.round(layoutH * scale));

    if (opts.format === "pdf") {
      const links = collectDocsPdfLinks(el);
      const jpeg = await rasterizeElement(el, scale, "image/jpeg", 0.92, {
        width: layoutW,
        height: layoutH,
      });
      const buf = new Uint8Array(await jpeg.arrayBuffer());
      pdfPages.push({
        jpeg: buf,
        imgW,
        imgH,
        pageWidthPx: layoutW,
        pageHeightPx: layoutH,
        links: links.length ? links : undefined,
      });
      continue;
    }

    const mime = opts.format === "jpeg" ? "image/jpeg" : "image/png";
    const blob = await rasterizeElement(el, scale, mime, 0.92, {
      width: layoutW,
      height: layoutH,
    });
    const filename =
      nodes.length === 1
        ? `${opts.filenameBase}.${opts.format}`
        : `${opts.filenameBase}-p${String(i + 1).padStart(2, "0")}.${opts.format}`;
    downloadBlob(blob, filename);
    lastImage = { blob, filename };
  }

  if (opts.format === "pdf") {
    const blob = jpegsToSimplePdf(pdfPages);
    const filename = `${opts.filenameBase}.pdf`;
    downloadBlob(blob, filename);
    return { blob, filename };
  }

  return lastImage!;
}

async function jpegBlobToPng(jpeg: Blob): Promise<Blob> {
  const url = URL.createObjectURL(jpeg);
  try {
    const img = await loadImage(url);
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth || img.width;
    canvas.height = img.naturalHeight || img.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return jpeg;
    ctx.drawImage(img, 0, 0);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error("PNG encode failed"))),
        "image/png",
      );
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Prefer the real page surface over scroll hosts / zoom wrappers.
 * Docs: all `[data-design-export-page]` surfaces.
 * Frame / Presentation: `[data-design-export-canvas]`.
 */
export function resolveDesignExportNode(
  root: HTMLElement | null | undefined,
): HTMLElement | null {
  const nodes = resolveDesignExportNodes(root);
  return nodes[0] || null;
}

export function resolveDesignExportNodes(
  root: HTMLElement | null | undefined,
): HTMLElement[] {
  if (!root) return [];
  const docsPages = Array.from(
    root.querySelectorAll<HTMLElement>("[data-design-export-page]"),
  );
  if (docsPages.length) return docsPages;
  if (root.hasAttribute("data-design-export-canvas")) return [root];
  const canvas = root.querySelector<HTMLElement>("[data-design-export-canvas]");
  return canvas ? [canvas] : [root];
}
