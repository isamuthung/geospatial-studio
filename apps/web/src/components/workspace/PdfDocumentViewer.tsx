"use client";

import {
  CiteSelectionPopup,
  type CiteSelectionAnchor,
} from "@/components/workspace/CiteSelectionPopup";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Loader2,
  RotateCw,
  Search,
  X,
  ZoomIn,
  ZoomOut,
  Camera,
} from "lucide-react";
import type { PDFDocumentProxy, PDFPageProxy, PageViewport } from "pdfjs-dist";

// Official text-layer styles (selection / positioning)
import "pdfjs-dist/web/pdf_viewer.css";

type Props = {
  /** Object URL or fetchable PDF URL */
  src: string;
  title?: string;
  /** Left side of toolbar (filename / meta) */
  leading?: ReactNode;
  /** Right side of toolbar (e.g. Download) */
  trailing?: ReactNode;
  /** Hide the source-ai filename on the PDF toolbar (host header already shows it). */
  hideToolbarTitle?: boolean;
  /** Cite selected text into Design Docs Citations library. */
  onCiteQuote?: (payload: {
    quote: string;
    page?: number;
  }) => void;
  /**
   * `popup` (default) — floating Cite near the highlight.
   * `host` — no popup; parent ribbon cites via `onSelectionChange`.
   */
  citeUi?: "popup" | "host";
  onSelectionChange?: (sel: { quote: string; page?: number } | null) => void;
  /**
   * default — workspace upload tab chrome.
   * source-ai — match Bundle reader page chrome (hue, borders, hidden scrollbar).
   */
  variant?: "default" | "source-ai";
  /**
   * When set, page/zoom controls portal into this element (no second toolbar).
   * Used by Source AI Bundles upper ribbon.
   */
  toolbarPortalId?: string;
  /**
   * When false, Ctrl/Cmd+F is not intercepted here (host owns Find).
   * Native PDF View uses this viewer’s Find; webpage Bundles use the host bar.
   */
  findHotkeysEnabled?: boolean;
  /**
   * After the PDF is ready, jump to this quote (and optional page) and
   * highlight the match. `token` retriggers when the same cite is clicked again.
   */
  findReveal?: {
    query: string;
    queries?: string[];
    page?: number;
    token?: number;
  } | null;
  /** If the PDF stays loading this long, show error. Omit for slow / large files. */
  loadTimeoutMs?: number;
  /** Replace the default amber error box. Receives the load failure reason. */
  errorFallback?: ReactNode | ((error: string) => ReactNode);
  /**
   * Sources View: Screenshot in the ribbon. Drag a rectangle on the page;
   * the crop is saved as a Media citation (figures that are not extractable).
   */
  onCapturePage?: (payload: { blob: Blob; page: number }) => void;
  /**
   * When set, the Screenshot camera portals here (left of Open Citations)
   * instead of sitting with page/zoom.
   */
  screenshotPortalId?: string;
};

const ZOOM_MIN = 0.5;
const ZOOM_MAX = 4;
/** Discrete zoom ladder — avoids continuous re-raster (black flashes). */
const ZOOM_STEP = 0.25;
/** Ignore extra ctrl/trackpad-wheel events between steps. */
const ZOOM_STEP_COOLDOWN_MS = 140;

/** Remember page scroll / zoom when the viewer unmounts (tab switch). */
const pdfViewerViewByKey = new Map<
  string,
  { scrollTop: number; zoom: number }
>();
/** Wait for the gesture to settle before re-rasterizing canvases. */
const ZOOM_RENDER_DEBOUNCE_MS = 220;
/** Cap canvas DPR — warm pages only, so 2.5 stays sharp in split panes. */
const MAX_PDF_DEVICE_PIXEL_RATIO = 2.5;
/** Horizontal inset to match host padding when fitting page width. */
const PDF_FIT_INSET_PX = 12;
/** Extra pages above/below the viewport to keep warm. */
const VISIBLE_PAGE_PAD = 1;

type PdfjsModule = typeof import("pdfjs-dist");
type RenderTaskLike = { cancel: () => void; promise: Promise<void> };

type PageShell = {
  root: HTMLDivElement;
  canvasWrap: HTMLDivElement;
  canvas: HTMLCanvasElement;
  textLayer: HTMLDivElement;
};

type TextContentLike = Awaited<
  ReturnType<PDFPageProxy["getTextContent"]>
>;

/** Drop phantom / format-only items that create empty overlapping selection boxes. */
function sanitizeTextContent(textContent: TextContentLike): TextContentLike {
  const items = textContent.items.filter((item) => {
    if (!item || typeof item !== "object" || !("str" in item)) return true;
    const str = String((item as { str?: string }).str ?? "");
    if (!str) return false;
    // Zero-width / soft-hyphen / BOM — still get positioned spans and stack ::selection.
    if (/^[\u200B-\u200D\uFEFF\u00AD\u2060]+$/.test(str)) return false;
    return true;
  });
  return { ...textContent, items };
}

type FindHit = {
  page: number;
  /** 0-based index among matches on this page (plain-text order). */
  occurrence: number;
};

/** Map a char offset in concatenated text-layer text back to a DOM Range. */
function rangeFromTextLayerOffset(
  textLayer: HTMLDivElement,
  start: number,
  length: number,
): Range | null {
  if (length < 1) return null;
  const nodes: { node: Text; start: number; len: number }[] = [];
  const walker = document.createTreeWalker(
    textLayer,
    NodeFilter.SHOW_TEXT,
  );
  let offset = 0;
  let node = walker.nextNode();
  while (node) {
    const parent = node.parentElement;
    if (parent?.classList.contains("endOfContent")) {
      node = walker.nextNode();
      continue;
    }
    const len = (node.textContent || "").length;
    if (len > 0) {
      nodes.push({ node: node as Text, start: offset, len });
      offset += len;
    }
    node = walker.nextNode();
  }
  const end = start + length;
  if (start < 0 || end > offset) return null;

  let startNode: Text | null = null;
  let startOff = 0;
  let endNode: Text | null = null;
  let endOff = 0;
  for (const n of nodes) {
    if (!startNode && start < n.start + n.len) {
      startNode = n.node;
      startOff = start - n.start;
    }
    if (end <= n.start + n.len) {
      endNode = n.node;
      endOff = end - n.start;
      break;
    }
  }
  if (!startNode || !endNode) return null;
  try {
    const range = document.createRange();
    range.setStart(startNode, startOff);
    range.setEnd(endNode, endOff);
    return range;
  } catch {
    return null;
  }
}

function skipLeadingWs(buf: Uint8Array): number {
  let i = 0;
  if (
    buf.length >= 3 &&
    buf[0] === 0xef &&
    buf[1] === 0xbb &&
    buf[2] === 0xbf
  ) {
    i = 3;
  }
  while (
    i < buf.length &&
    (buf[i] === 0x20 ||
      buf[i] === 0x09 ||
      buf[i] === 0x0a ||
      buf[i] === 0x0c ||
      buf[i] === 0x0d)
  ) {
    i += 1;
  }
  return i;
}

function decodeHead(buf: Uint8Array, max = 240): string {
  return new TextDecoder("utf-8", { fatal: false }).decode(
    buf.subarray(0, Math.min(buf.length, max)),
  );
}

function jsonErrorDetail(buf: Uint8Array): string | null {
  const head = decodeHead(buf).trim();
  if (!head.startsWith("{")) return null;
  try {
    const data = JSON.parse(new TextDecoder().decode(buf)) as {
      detail?: unknown;
    };
    return typeof data.detail === "string" && data.detail.trim()
      ? data.detail.trim()
      : null;
  } catch {
    return null;
  }
}

/** pdf.js extras that crash some Chromium embeds (OffscreenCanvas / ImageDecoder / wasm). */
const PDFJS_LOAD_OPTIONS = {
  disableRange: true,
  disableStream: true,
  disableAutoFetch: true,
  isOffscreenCanvasSupported: false,
  isImageDecoderSupported: false,
  useWasm: false,
} as const;

function pdfjsFailMessage(e: unknown): string {
  if (!e || typeof e !== "object") {
    return e instanceof Error ? e.message : "Could not open PDF";
  }
  const name = "name" in e && typeof e.name === "string" ? e.name : "";
  const message =
    "message" in e && typeof e.message === "string" ? e.message : "";
  if (name === "PasswordException") {
    return "This PDF is password-protected";
  }
  if (name === "InvalidPDFException" || /invalid pdf/i.test(message)) {
    return "This file is not a valid PDF";
  }
  if (/missing pdf/i.test(message) || /unexpected server response/i.test(message)) {
    return "The PDF proxy did not return a file (the host may block fetches)";
  }
  if (/defineProperty|non-object|detached/i.test(message)) {
    return "Could not render this PDF in the current browser view";
  }
  return message || "Could not open PDF";
}

/** Same-origin / blob PDFs can still paint in the browser plugin when pdf.js throws. */
function canNativeEmbedPdf(src: string, message: string): boolean {
  if (/password-protected/i.test(message)) return false;
  if (/not a valid PDF/i.test(message)) return false;
  if (/did not return a PDF/i.test(message)) return false;
  if (/proxy did not return/i.test(message)) return false;
  if (src.startsWith("blob:") || src.startsWith("/")) return true;
  if (typeof window === "undefined") return false;
  try {
    return new URL(src, window.location.href).origin === window.location.origin;
  } catch {
    return false;
  }
}

/** Fetch the whole file so pdf.js does not issue Range requests the proxy cannot serve. */
async function fetchPdfBytes(src: string): Promise<Uint8Array> {
  const res = await fetch(src, { credentials: "include" });
  const buf = new Uint8Array(await res.arrayBuffer());
  const ctype = (res.headers.get("content-type") || "").toLowerCase();
  const detail = jsonErrorDetail(buf);
  if (!res.ok) {
    throw new Error(detail || `Could not load PDF (${res.status})`);
  }
  if (detail && !ctype.includes("pdf")) {
    throw new Error(detail);
  }
  const start = skipLeadingWs(buf);
  const magic = String.fromCharCode(
    buf[start] ?? 0,
    buf[start + 1] ?? 0,
    buf[start + 2] ?? 0,
    buf[start + 3] ?? 0,
    buf[start + 4] ?? 0,
  );
  if (magic === "%PDF-") {
    // Next.js may patch same-origin `/api/*` fetch so the ArrayBuffer is not a
    // real transferable. Copy into a fresh buffer so pdf.js can open it.
    const slice = buf.slice(start);
    const fresh = new ArrayBuffer(slice.byteLength);
    new Uint8Array(fresh).set(slice);
    return new Uint8Array(fresh);
  }
  throw new Error(
    detail ||
      "This link did not return a PDF. The host may require a browser login, or the page is HTML with a separate download link.",
  );
}

function findRangesInTextLayer(
  textLayer: HTMLDivElement,
  query: string,
): Range[] {
  const normalized = query.trim().toLocaleLowerCase();
  if (!normalized) return [];
  const walker = document.createTreeWalker(
    textLayer,
    NodeFilter.SHOW_TEXT,
  );
  let full = "";
  let node = walker.nextNode();
  while (node) {
    const parent = node.parentElement;
    if (!parent?.classList.contains("endOfContent")) {
      full += node.textContent || "";
    }
    node = walker.nextNode();
  }
  const hay = full.toLocaleLowerCase();
  const ranges: Range[] = [];
  let from = 0;
  while (from <= hay.length - normalized.length) {
    const at = hay.indexOf(normalized, from);
    if (at < 0) break;
    const range = rangeFromTextLayerOffset(
      textLayer,
      at,
      normalized.length,
    );
    if (range) ranges.push(range);
    from = at + Math.max(1, normalized.length);
  }
  return ranges;
}

export function PdfDocumentViewer({
  src,
  title,
  leading,
  trailing,
  onCiteQuote,
  citeUi = "popup",
  onSelectionChange,
  variant = "default",
  hideToolbarTitle = false,
  toolbarPortalId,
  findHotkeysEnabled = true,
  findReveal = null,
  loadTimeoutMs,
  errorFallback,
  onCapturePage,
  screenshotPortalId,
}: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const pagesHostRef = useRef<HTMLDivElement>(null);
  const pageLabelRef = useRef<HTMLSpanElement>(null);
  const findInputRef = useRef<HTMLInputElement>(null);
  const pdfRef = useRef<PDFDocumentProxy | null>(null);
  const renderTasksRef = useRef<(RenderTaskLike | null)[]>([]);
  const textLayersRef = useRef<({ cancel?: () => void } | null)[]>([]);
  /** textLayer → endOfContent (pdf.js selection padding). */
  const textLayerEndsRef = useRef(new Map<HTMLDivElement, HTMLDivElement>());
  const selectionAbortRef = useRef<AbortController | null>(null);
  const selectionPrevRangeRef = useRef<Range | null>(null);
  const renderGenRef = useRef(0);
  const pdfjsRef = useRef<PdfjsModule | null>(null);
  const currentPageRef = useRef(1);
  const pageCountRef = useRef(0);
  const zoomRef = useRef(1);
  const renderZoomRef = useRef(1);
  const paintedZoomRef = useRef(1);
  const zoomRenderTimerRef = useRef<number | null>(null);
  const zoomStepLockRef = useRef(false);
  const pageRootsRef = useRef<PageShell[]>([]);
  /** 1-based page numbers currently intersecting the scroller (approx). */
  const visiblePagesRef = useRef<Set<number>>(new Set([1]));
  /** pageNumber → zoom last successfully painted at. */
  const paintedAtZoomRef = useRef<Map<number, number>>(new Map());
  /** 1-based page → concatenated text-item string (for Find). */
  const pageTextCacheRef = useRef<Map<number, string>>(new Map());
  const findHitsRef = useRef<FindHit[]>([]);
  const findMatchIndexRef = useRef(-1);
  const findQueryRef = useRef("");
  const findDebounceRef = useRef<number | null>(null);

  const [pageCount, setPageCount] = useState(0);
  const [zoom, setZoom] = useState(
    () => pdfViewerViewByKey.get(src)?.zoom ?? 1,
  );
  /** Zoom that drives canvas re-renders (debounced from `zoom`). */
  const [renderZoom, setRenderZoom] = useState(
    () => pdfViewerViewByKey.get(src)?.zoom ?? 1,
  );
  const [rotation, setRotation] = useState(0);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [nativeEmbed, setNativeEmbed] = useState(false);
  const [ready, setReady] = useState(false);
  const [layoutTick, setLayoutTick] = useState(0);
  /** Bumps when IntersectionObserver changes visible pages. */
  const [visibleTick, setVisibleTick] = useState(0);
  const [toolbarPage, setToolbarPage] = useState(1);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState("");
  const [findMatchCount, setFindMatchCount] = useState(0);
  const [findMatchIndex, setFindMatchIndex] = useState(-1);
  const [findSearching, setFindSearching] = useState(false);
  const [citePopup, setCitePopup] = useState<{
    text: string;
    page: number;
    anchor: CiteSelectionAnchor;
  } | null>(null);
  const [captureMode, setCaptureMode] = useState(false);
  const captureDragRef = useRef<{
    x0: number;
    y0: number;
    x1: number;
    y1: number;
  } | null>(null);
  const [captureBox, setCaptureBox] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);

  zoomRef.current = zoom;
  renderZoomRef.current = renderZoom;
  findQueryRef.current = findQuery;

  function setPageIndicator(n: number, total: number) {
    currentPageRef.current = n;
    if (pageLabelRef.current) {
      pageLabelRef.current.textContent = total ? `${n} / ${total}` : "—";
    }
  }

  function clearPages() {
    cancelAllRenders();
    tearDownTextSelection();
    const host = pagesHostRef.current;
    if (host) {
      host.replaceChildren();
      clearLiveZoomStyles(host);
    }
    pageRootsRef.current = [];
    paintedAtZoomRef.current.clear();
    visiblePagesRef.current = new Set([1]);
    pageTextCacheRef.current.clear();
    findHitsRef.current = [];
    findMatchIndexRef.current = -1;
  }

  function devicePixelRatioCap(): number {
    return Math.min(
      typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1,
      MAX_PDF_DEVICE_PIXEL_RATIO,
    );
  }

  /** Pages that should stay rasterized (visible ± pad). */
  function pagesToKeepWarm(): number[] {
    const total = pageCountRef.current;
    if (total < 1) return [];
    const visible = visiblePagesRef.current;
    const seed =
      visible.size > 0 ? visible : new Set([currentPageRef.current || 1]);
    const keep = new Set<number>();
    for (const n of seed) {
      for (
        let p = Math.max(1, n - VISIBLE_PAGE_PAD);
        p <= Math.min(total, n + VISIBLE_PAGE_PAD);
        p++
      ) {
        keep.add(p);
      }
    }
    if (keep.size === 0) {
      keep.add(1);
      if (total >= 2) keep.add(2);
    }
    return Array.from(keep).sort((a, b) => a - b);
  }

  function releasePageCanvas(pageNum: number) {
    const pageEls = pageRootsRef.current[pageNum - 1];
    if (!pageEls) return;
    const ctx = pageEls.canvas.getContext("2d", { alpha: false });
    if (ctx) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, pageEls.canvas.width, pageEls.canvas.height);
    }
    pageEls.canvas.width = 0;
    pageEls.canvas.height = 0;
    pageEls.textLayer.replaceChildren();
    paintedAtZoomRef.current.delete(pageNum);
    const layer = textLayersRef.current[pageNum - 1];
    try {
      layer?.cancel?.();
    } catch {
      /* ignore */
    }
    textLayersRef.current[pageNum - 1] = null;
  }

  function cancelAllRenders() {
    for (const task of renderTasksRef.current) {
      try {
        task?.cancel();
      } catch {
        /* ignore */
      }
    }
    renderTasksRef.current = [];
    for (const layer of textLayersRef.current) {
      try {
        layer?.cancel?.();
      } catch {
        /* ignore */
      }
    }
    textLayersRef.current = [];
  }

  function resetTextLayerSelection(
    end: HTMLDivElement,
    textLayer: HTMLDivElement,
  ) {
    textLayer.append(end);
    end.style.width = "";
    end.style.height = "";
    textLayer.classList.remove("selecting");
  }

  function tearDownTextSelection() {
    selectionAbortRef.current?.abort();
    selectionAbortRef.current = null;
    selectionPrevRangeRef.current = null;
    for (const div of textLayerEndsRef.current.keys()) {
      div.onmousedown = null;
    }
    textLayerEndsRef.current.clear();
  }

  /**
   * Native browser selection + pdf.js TextLayerBuilder endOfContent plumbing.
   * No custom glyph-snapping — that caused highlights far from the pointer.
   */
  function bindTextLayerSelection(
    textLayerDiv: HTMLDivElement,
    endOfContent: HTMLDivElement,
  ) {
    textLayerDiv.onmousedown = () => {
      textLayerDiv.classList.add("selecting");
    };
    textLayerEndsRef.current.set(textLayerDiv, endOfContent);
    if (selectionAbortRef.current) return;

    const ac = new AbortController();
    selectionAbortRef.current = ac;
    const { signal } = ac;
    let isPointerDown = false;

    document.addEventListener(
      "pointerdown",
      () => {
        isPointerDown = true;
      },
      { signal },
    );
    document.addEventListener(
      "pointerup",
      () => {
        isPointerDown = false;
        textLayerEndsRef.current.forEach(resetTextLayerSelection);
        selectionPrevRangeRef.current = null;
      },
      { signal },
    );
    window.addEventListener(
      "blur",
      () => {
        isPointerDown = false;
        textLayerEndsRef.current.forEach(resetTextLayerSelection);
        selectionPrevRangeRef.current = null;
      },
      { signal },
    );
    document.addEventListener(
      "keyup",
      () => {
        if (!isPointerDown) {
          textLayerEndsRef.current.forEach(resetTextLayerSelection);
          selectionPrevRangeRef.current = null;
        }
      },
      { signal },
    );
    document.addEventListener(
      "selectionchange",
      () => {
        const selection = document.getSelection();
        if (!selection || selection.rangeCount === 0) {
          textLayerEndsRef.current.forEach(resetTextLayerSelection);
          selectionPrevRangeRef.current = null;
          return;
        }

        const active = new Set<HTMLDivElement>();
        for (let i = 0; i < selection.rangeCount; i++) {
          const range = selection.getRangeAt(i);
          for (const div of textLayerEndsRef.current.keys()) {
            if (!active.has(div) && range.intersectsNode(div)) active.add(div);
          }
        }
        for (const [div, end] of textLayerEndsRef.current) {
          if (active.has(div)) div.classList.add("selecting");
          else resetTextLayerSelection(end, div);
        }

        // Port of TextLayerBuilder: tuck endOfContent next to the active caret
        // so native selection can bridge gaps between absolute glyph spans.
        const range = selection.getRangeAt(0);
        const prev = selectionPrevRangeRef.current;
        const modifyStart =
          !!prev &&
          (range.compareBoundaryPoints(Range.END_TO_END, prev) === 0 ||
            range.compareBoundaryPoints(Range.START_TO_END, prev) === 0);
        let anchor: Node | null = modifyStart
          ? range.startContainer
          : range.endContainer;
        if (anchor && anchor.nodeType === Node.TEXT_NODE) {
          anchor = anchor.parentNode;
        }
        if (!modifyStart && range.endOffset === 0 && anchor) {
          let a: Node | null = anchor;
          do {
            while (a && !a.previousSibling) a = a.parentNode;
            a = a?.previousSibling ?? null;
          } while (a && !a.childNodes.length);
          if (a) anchor = a;
        }
        const parentTextLayer = (anchor as HTMLElement | null)?.closest?.(
          ".textLayer",
        ) as HTMLDivElement | null;
        const endDiv = parentTextLayer
          ? textLayerEndsRef.current.get(parentTextLayer)
          : undefined;
        if (parentTextLayer && endDiv && anchor?.parentElement) {
          endDiv.style.width = parentTextLayer.style.width;
          endDiv.style.height = parentTextLayer.style.height;
          anchor.parentElement.insertBefore(
            endDiv,
            modifyStart ? (anchor as Node) : (anchor as Node).nextSibling,
          );
        }
        try {
          selectionPrevRangeRef.current = range.cloneRange();
        } catch {
          selectionPrevRangeRef.current = null;
        }
      },
      { signal },
    );
  }

  function clearLiveZoomStyles(host: HTMLDivElement) {
    host.classList.remove("is-live-zooming");
    host.style.zoom = "";
    host.style.transform = "";
    host.style.transformOrigin = "";
    host.style.marginBottom = "";
  }

  /**
   * Soft live preview while canvases catch up.
   * Prefer CSS `zoom` (layout-aware, stays centered). Firefox falls back to
   * scale + margin compensation without taking the host out of normal flow.
   */
  function applyLiveZoomLayout(targetZoom: number) {
    const host = pagesHostRef.current;
    if (!host) return;

    const painted = Math.max(0.01, paintedZoomRef.current);
    const factor = targetZoom / painted;
    if (Math.abs(factor - 1) < 0.001) {
      clearLiveZoomStyles(host);
      return;
    }

    host.classList.add("is-live-zooming");
    // CSS zoom keeps flex centering intact in Chromium.
    if (typeof (host.style as CSSStyleDeclaration & { zoom?: string }).zoom === "string") {
      host.style.transform = "";
      host.style.marginBottom = "";
      host.style.zoom = String(factor);
      return;
    }

    host.style.zoom = "";
    host.style.transformOrigin = "top center";
    host.style.transform = `scale(${factor})`;
    const naturalH = host.scrollHeight;
    host.style.marginBottom = `${Math.max(0, naturalH * (factor - 1))}px`;
  }

  function scheduleRenderZoom(next: number) {
    if (zoomRenderTimerRef.current != null) {
      window.clearTimeout(zoomRenderTimerRef.current);
    }
    zoomRenderTimerRef.current = window.setTimeout(() => {
      zoomRenderTimerRef.current = null;
      setRenderZoom(next);
    }, ZOOM_RENDER_DEBOUNCE_MS);
  }

  function snapZoom(z: number) {
    const snapped = Math.round(z / ZOOM_STEP) * ZOOM_STEP;
    return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(snapped * 100) / 100));
  }

  function commitZoom(next: number) {
    const clamped = snapZoom(next);
    if (clamped === zoomRef.current) return;
    zoomRef.current = clamped;
    setZoom(clamped);
    applyLiveZoomLayout(clamped);
    scheduleRenderZoom(clamped);
  }

  function stepZoom(direction: 1 | -1) {
    commitZoom(zoomRef.current + direction * ZOOM_STEP);
  }

  // Load pdf.js only in the browser (DOMMatrix etc. are not available in SSR).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const pdfjs = await import("pdfjs-dist");
      if (cancelled) return;
      pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
      pdfjsRef.current = pdfjs;
      setReady(true);
    })().catch((e) => {
      if (cancelled) return;
      const message =
        e instanceof Error ? e.message : "Could not load PDF engine";
      if (canNativeEmbedPdf(src, message)) {
        setNativeEmbed(true);
        setError(null);
        setBusy(false);
        return;
      }
      setError(message);
      setBusy(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Open document once the engine is ready.
  useEffect(() => {
    if (!ready || !pdfjsRef.current) return;
    let cancelled = false;
    let doc: PDFDocumentProxy | null = null;
    setBusy(true);
    setError(null);
    setNativeEmbed(false);
    setPageCount(0);
    pageCountRef.current = 0;
    setToolbarPage(1);
    setPageIndicator(1, 0);
    setFindOpen(false);
    setFindQuery("");
    setFindMatchCount(0);
    setFindMatchIndex(-1);
    findHitsRef.current = [];
    findMatchIndexRef.current = -1;
    pageTextCacheRef.current.clear();
    pdfRef.current = null;
    clearPages();

    (async () => {
      try {
        const isBlobSrc = src.startsWith("blob:");
        if (isBlobSrc) {
          const data = await fetchPdfBytes(src);
          if (cancelled) return;
          const copy = new Uint8Array(new ArrayBuffer(data.byteLength));
          copy.set(data);
          const loading = pdfjsRef.current!.getDocument({
            data: copy,
            ...PDFJS_LOAD_OPTIONS,
          });
          doc = await loading.promise;
        } else {
          const loading = pdfjsRef.current!.getDocument({
            url: src,
            withCredentials: true,
            ...PDFJS_LOAD_OPTIONS,
          });
          doc = await loading.promise;
        }
        if (cancelled) {
          await doc.destroy();
          return;
        }
        pdfRef.current = doc;
        pageCountRef.current = doc.numPages;
        setPageCount(doc.numPages);
        setPageIndicator(1, doc.numPages);
        setBusy(false);
      } catch (e) {
        if (cancelled) return;
        const message = pdfjsFailMessage(e);
        if (canNativeEmbedPdf(src, message)) {
          setNativeEmbed(true);
          setError(null);
          setBusy(false);
          return;
        }
        setError(message);
        setBusy(false);
      }
    })();

    return () => {
      cancelled = true;
      clearPages();
      pdfRef.current = null;
      void doc?.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src, ready]);

  useEffect(() => {
    if (!busy || !loadTimeoutMs || loadTimeoutMs <= 0) return;
    const t = window.setTimeout(() => {
      if (canNativeEmbedPdf(src, "Could not open PDF")) {
        setNativeEmbed(true);
        setError(null);
      } else {
        setError("Could not open PDF");
      }
      setBusy(false);
    }, loadTimeoutMs);
    return () => window.clearTimeout(t);
  }, [busy, src, loadTimeoutMs]);

  // Build / rebuild page shells when page count changes (imperative DOM).
  useEffect(() => {
    const host = pagesHostRef.current;
    if (!host || pageCount < 1 || busy) return;
    clearPages();
    const pages: PageShell[] = [];
    for (let i = 0; i < pageCount; i++) {
      const root = document.createElement("div");
      root.className = "page pdf-page";
      root.dataset.pageNumber = String(i + 1);

      const canvasWrap = document.createElement("div");
      canvasWrap.className = "canvasWrapper";
      const canvas = document.createElement("canvas");
      canvasWrap.appendChild(canvas);

      const textLayer = document.createElement("div");
      textLayer.className = "textLayer";

      root.appendChild(canvasWrap);
      root.appendChild(textLayer);
      host.appendChild(root);
      pages.push({ root, canvasWrap, canvas, textLayer });
    }
    pageRootsRef.current = pages;
    paintedAtZoomRef.current.clear();
    visiblePagesRef.current = new Set(
      pageCount >= 2 ? [1, 2] : [1],
    );
    setLayoutTick((n) => n + 1);
    setVisibleTick((n) => n + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageCount, busy]);

  // Track which pages are near the viewport (lazy paint).
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller || pageCount < 1 || busy) return;
    const roots = pageRootsRef.current;
    if (roots.length !== pageCount) return;

    const io = new IntersectionObserver(
      (entries) => {
        let changed = false;
        for (const entry of entries) {
          const n = Number(
            (entry.target as HTMLElement).dataset.pageNumber || "0",
          );
          if (!n) continue;
          if (entry.isIntersecting) {
            if (!visiblePagesRef.current.has(n)) {
              visiblePagesRef.current.add(n);
              changed = true;
            }
          } else if (visiblePagesRef.current.delete(n)) {
            changed = true;
          }
        }
        if (changed) setVisibleTick((t) => t + 1);
      },
      {
        root: scroller,
        rootMargin: "280px 0px",
        threshold: 0,
      },
    );
    for (const shell of roots) io.observe(shell.root);
    return () => io.disconnect();
  }, [pageCount, busy, layoutTick]);

  // Rasterize only warm pages; release canvases that scrolled away.
  useEffect(() => {
    if (!pdfRef.current || !pdfjsRef.current || pageCount < 1 || busy) return;
    if (pageRootsRef.current.length !== pageCount) return;

    const gen = ++renderGenRef.current;
    const pdf = pdfRef.current;
    const pdfjs = pdfjsRef.current;
    const el = scrollerRef.current;
    if (!el) return;

    let cancelled = false;
    const zoomForPaint = renderZoom;
    const warm = pagesToKeepWarm();
    const warmSet = new Set(warm);

    (async () => {
      await new Promise<void>((r) => requestAnimationFrame(() => r()));
      if (cancelled || gen !== renderGenRef.current) return;

      const containerW = el.clientWidth;
      const outputScale = devicePixelRatioCap();

      // Placeholder sizes from page 1 so scroll/IO work before every page paints.
      try {
        const page1 = await pdf.getPage(1);
        if (cancelled || gen !== renderGenRef.current) return;
        const base = page1.getViewport({ scale: 1, rotation });
        const fitScale =
          Math.max(120, containerW - PDF_FIT_INSET_PX) / Math.max(1, base.width);
        const vp = page1.getViewport({
          scale: fitScale * zoomForPaint,
          rotation,
        });
        const cssW = Math.floor(vp.width);
        const cssH = Math.floor(vp.height);
        for (let i = 0; i < pageRootsRef.current.length; i++) {
          const shell = pageRootsRef.current[i];
          if (!shell) continue;
          // Keep already-painted pages at their old box until the new bitmap
          // swaps in — resizing first blanks the canvas (black flash).
          if (paintedAtZoomRef.current.has(i + 1)) continue;
          shell.root.style.width = `${cssW}px`;
          shell.root.style.height = `${cssH}px`;
        }
      } catch {
        /* sizing is best-effort */
      }

      // Free canvases far from the viewport (memory + zoom cost).
      for (let n = 1; n <= pageCount; n++) {
        if (warmSet.has(n)) continue;
        if (paintedAtZoomRef.current.has(n)) releasePageCanvas(n);
      }

      const needPaint = warm.filter(
        (n) => paintedAtZoomRef.current.get(n) !== zoomForPaint,
      );
      if (!needPaint.length) {
        paintedZoomRef.current = zoomForPaint;
        const host = pagesHostRef.current;
        if (host) clearLiveZoomStyles(host);
        applyLiveZoomLayout(zoomRef.current);
        return;
      }

      // Cancel only pages we're about to re-rasterize (keep warm siblings).
      for (const pageNum of needPaint) {
        const task = renderTasksRef.current[pageNum - 1];
        try {
          task?.cancel();
        } catch {
          /* ignore */
        }
        renderTasksRef.current[pageNum - 1] = null;
        const layer = textLayersRef.current[pageNum - 1];
        try {
          layer?.cancel?.();
        } catch {
          /* ignore */
        }
        textLayersRef.current[pageNum - 1] = null;
      }

      type Painted = {
        index: number;
        pageNum: number;
        pageEls: PageShell;
        viewport: PageViewport;
        cssW: number;
        cssH: number;
        bitmap: HTMLCanvasElement;
        textContent: Awaited<ReturnType<PDFPageProxy["getTextContent"]>>;
      };

      const jobs = needPaint.map(async (pageNum): Promise<Painted | null> => {
        if (cancelled || gen !== renderGenRef.current) return null;
        const pageEls = pageRootsRef.current[pageNum - 1];
        if (!pageEls) return null;

        const pdfPage = await pdf.getPage(pageNum);
        if (cancelled || gen !== renderGenRef.current) return null;

        const base = pdfPage.getViewport({ scale: 1, rotation });
        const fitScale =
          Math.max(120, containerW - PDF_FIT_INSET_PX) / Math.max(1, base.width);
        const viewport = pdfPage.getViewport({
          scale: fitScale * zoomForPaint,
          rotation,
        });

        const cssW = Math.floor(viewport.width);
        const cssH = Math.floor(viewport.height);

        const bitmap = document.createElement("canvas");
        bitmap.width = Math.floor(viewport.width * outputScale);
        bitmap.height = Math.floor(viewport.height * outputScale);

        const ctx = bitmap.getContext("2d", { alpha: false });
        if (!ctx) return null;

        const transform =
          outputScale !== 1
            ? [outputScale, 0, 0, outputScale, 0, 0]
            : undefined;

        const task = pdfPage.render({
          canvas: bitmap,
          canvasContext: ctx,
          viewport,
          ...(transform ? { transform } : {}),
        } as Parameters<typeof pdfPage.render>[0]);
        renderTasksRef.current[pageNum - 1] = task;

        try {
          await task.promise;
        } catch (err) {
          if (gen !== renderGenRef.current) return null;
          const msg = err instanceof Error ? err.message : String(err);
          if (!/cancel/i.test(msg)) throw err;
          return null;
        } finally {
          if (renderTasksRef.current[pageNum - 1] === task) {
            renderTasksRef.current[pageNum - 1] = null;
          }
        }

        if (cancelled || gen !== renderGenRef.current) return null;

        const textContent = sanitizeTextContent(
          await pdfPage.getTextContent({
            includeMarkedContent: false,
            disableNormalization: true,
          }),
        );
        if (cancelled || gen !== renderGenRef.current) return null;

        return {
          index: pageNum - 1,
          pageNum,
          pageEls,
          viewport,
          cssW,
          cssH,
          bitmap,
          textContent,
        };
      });

      const painted = (await Promise.all(jobs)).filter(
        (p): p is Painted => p != null,
      );
      if (cancelled || gen !== renderGenRef.current) return;

      await new Promise<void>((r) => requestAnimationFrame(() => r()));
      if (cancelled || gen !== renderGenRef.current) return;

      for (const p of painted) {
        const { pageEls, viewport, cssW, cssH, bitmap, pageNum } = p;

        pageEls.root.style.setProperty("--scale-factor", `${viewport.scale}`);
        pageEls.root.style.width = `${cssW}px`;
        pageEls.root.style.height = `${cssH}px`;

        pageEls.canvas.width = bitmap.width;
        pageEls.canvas.height = bitmap.height;
        pageEls.canvas.style.width = `${cssW}px`;
        pageEls.canvas.style.height = `${cssH}px`;
        const ctx = pageEls.canvas.getContext("2d", { alpha: false });
        if (ctx) {
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.clearRect(0, 0, bitmap.width, bitmap.height);
          ctx.drawImage(bitmap, 0, 0);
        }

        pageEls.textLayer.replaceChildren();
        pageEls.textLayer.tabIndex = 0;
        paintedAtZoomRef.current.set(pageNum, zoomForPaint);
      }

      paintedZoomRef.current = zoomForPaint;
      // Keep CSS live-zoom until every warm page matches renderZoom.
      const allWarmReady = warm.every(
        (n) => paintedAtZoomRef.current.get(n) === zoomForPaint,
      );
      const host = pagesHostRef.current;
      if (allWarmReady && host) clearLiveZoomStyles(host);

      await Promise.all(
        painted.map(async (p) => {
          if (cancelled || gen !== renderGenRef.current) return;
          const textLayer = new pdfjs.TextLayer({
            textContentSource: p.textContent,
            container: p.pageEls.textLayer,
            viewport: p.viewport,
          });
          textLayersRef.current[p.index] = textLayer;
          await textLayer.render();
          if (cancelled || gen !== renderGenRef.current) return;
          const endOfContent = document.createElement("div");
          endOfContent.className = "endOfContent";
          p.pageEls.textLayer.append(endOfContent);
        }),
      );
      if (cancelled || gen !== renderGenRef.current) return;

      // Ensure selection plumbing covers every warm painted page.
      tearDownTextSelection();
      for (const n of warm) {
        if (paintedAtZoomRef.current.get(n) !== zoomForPaint) continue;
        const shell = pageRootsRef.current[n - 1];
        if (!shell) continue;
        let end = shell.textLayer.querySelector(
          ".endOfContent",
        ) as HTMLDivElement | null;
        if (!end) {
          end = document.createElement("div");
          end.className = "endOfContent";
          shell.textLayer.append(end);
        }
        bindTextLayerSelection(shell.textLayer, end);
      }
      if (cancelled || gen !== renderGenRef.current) return;

      applyLiveZoomLayout(zoomRef.current);
    })().catch((e) => {
      if (cancelled || gen !== renderGenRef.current) return;
      const message =
        e instanceof Error ? e.message : "Could not render PDF";
      if (canNativeEmbedPdf(src, message)) {
        setNativeEmbed(true);
        setError(null);
        return;
      }
      setError(message);
    });

    return () => {
      cancelled = true;
      // Don't cancelAllRenders — overlapping scroll paints would thrash.
    };
  }, [pageCount, renderZoom, rotation, busy, layoutTick, visibleTick]);

  // Re-fit on container resize.
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    let lastW = el.clientWidth;
    let timer: number | null = null;
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth;
      if (Math.abs(w - lastW) < 2) return;
      lastW = w;
      if (timer != null) window.clearTimeout(timer);
      timer = window.setTimeout(() => setLayoutTick((n) => n + 1), 100);
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      if (timer != null) window.clearTimeout(timer);
    };
  }, [pageCount]);

  // Track current page from scroll.
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el || pageCount < 1) return;
    function persistScroll() {
      const prev = pdfViewerViewByKey.get(src);
      pdfViewerViewByKey.set(src, {
        scrollTop: el!.scrollTop,
        zoom: prev?.zoom ?? zoomRef.current,
      });
    }
    function onScroll() {
      persistScroll();
      const mid = el!.scrollTop + el!.clientHeight / 3;
      let current = 1;
      for (let i = 0; i < pageRootsRef.current.length; i++) {
        const root = pageRootsRef.current[i]?.root;
        if (!root) continue;
        if (root.offsetTop <= mid) current = i + 1;
      }
      if (current !== currentPageRef.current) {
        setPageIndicator(current, pageCountRef.current);
        setToolbarPage(current);
      }
    }
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      persistScroll();
      el.removeEventListener("scroll", onScroll);
    };
  }, [pageCount, src]);

  useEffect(() => {
    const prev = pdfViewerViewByKey.get(src);
    pdfViewerViewByKey.set(src, {
      scrollTop: prev?.scrollTop ?? 0,
      zoom,
    });
  }, [src, zoom]);

  // Restore scroll after pages exist. Skip when a citation Find is jumping.
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el || pageCount < 1 || busy) return;
    if (
      findReveal &&
      (findReveal.query ||
        (findReveal.queries && findReveal.queries.length) ||
        findReveal.page)
    ) {
      return;
    }
    const saved = pdfViewerViewByKey.get(src);
    if (saved == null || saved.scrollTop < 1) return;
    const apply = () => {
      if (scrollerRef.current) scrollerRef.current.scrollTop = saved.scrollTop;
    };
    const timers = [0, 80, 280, 700].map((ms) => window.setTimeout(apply, ms));
    return () => {
      for (const t of timers) window.clearTimeout(t);
    };
  }, [
    src,
    pageCount,
    busy,
    layoutTick,
    findReveal?.token,
    findReveal?.query,
    findReveal?.page,
  ]);

  // Trackpad pinch (ctrl/meta+wheel) + Safari gesture events — one zoom step
  // per cooldown so pdf.js is not asked to re-raster on every pixel.
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;

    function lockStep(direction: 1 | -1) {
      if (zoomStepLockRef.current) return;
      zoomStepLockRef.current = true;
      stepZoom(direction);
      window.setTimeout(() => {
        zoomStepLockRef.current = false;
      }, ZOOM_STEP_COOLDOWN_MS);
    }

    function onWheel(e: WheelEvent) {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      e.stopPropagation();
      lockStep(e.deltaY > 0 ? -1 : 1);
    }

    let gestureBase = 1;
    function onGestureStart(e: Event) {
      e.preventDefault();
      gestureBase = zoomRef.current;
    }
    function onGestureChange(e: Event) {
      e.preventDefault();
      const ge = e as Event & { scale?: number };
      if (typeof ge.scale !== "number" || !Number.isFinite(ge.scale)) return;
      const next = snapZoom(gestureBase * ge.scale);
      if (next === zoomRef.current) return;
      lockStep(next > zoomRef.current ? 1 : -1);
    }

    el.addEventListener("wheel", onWheel, { passive: false, capture: true });
    el.addEventListener("gesturestart", onGestureStart as EventListener, {
      passive: false,
    });
    el.addEventListener("gesturechange", onGestureChange as EventListener, {
      passive: false,
    });
    return () => {
      el.removeEventListener("wheel", onWheel, true);
      el.removeEventListener("gesturestart", onGestureStart as EventListener);
      el.removeEventListener("gesturechange", onGestureChange as EventListener);
      if (zoomRenderTimerRef.current != null) {
        window.clearTimeout(zoomRenderTimerRef.current);
        zoomRenderTimerRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageCount, busy]);

  function scrollToPage(next: number) {
    const total = pageCountRef.current;
    const clamped = Math.min(total, Math.max(1, next));
    setPageIndicator(clamped, total);
    setToolbarPage(clamped);
    pageRootsRef.current[clamped - 1]?.root.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
  }

  function bumpZoom(delta: number) {
    stepZoom(delta < 0 ? -1 : 1);
  }

  async function getPagePlainText(pageNum: number): Promise<string> {
    const cached = pageTextCacheRef.current.get(pageNum);
    if (cached != null) return cached;
    const pdf = pdfRef.current;
    if (!pdf) return "";
    const page = await pdf.getPage(pageNum);
    const tc = sanitizeTextContent(
      await page.getTextContent({
        includeMarkedContent: false,
        disableNormalization: true,
      }),
    );
    const plain = tc.items
      .map((item) =>
        item && typeof item === "object" && "str" in item
          ? String((item as { str?: string }).str ?? "")
          : "",
      )
      .join("");
    pageTextCacheRef.current.set(pageNum, plain);
    return plain;
  }

  async function buildFindHits(query: string): Promise<FindHit[]> {
    const normalized = query.trim().toLocaleLowerCase();
    const pdf = pdfRef.current;
    if (!normalized || !pdf) return [];
    const hits: FindHit[] = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      const plain = (await getPagePlainText(p)).toLocaleLowerCase();
      let from = 0;
      let occurrence = 0;
      while (from <= plain.length - normalized.length) {
        const at = plain.indexOf(normalized, from);
        if (at < 0) break;
        hits.push({ page: p, occurrence });
        occurrence += 1;
        from = at + Math.max(1, normalized.length);
      }
    }
    return hits;
  }

  async function ensurePagePainted(pageNum: number): Promise<PageShell | null> {
    const targetZoom = renderZoomRef.current;
    if (paintedAtZoomRef.current.get(pageNum) === targetZoom) {
      return pageRootsRef.current[pageNum - 1] || null;
    }
    visiblePagesRef.current.add(pageNum);
    setVisibleTick((t) => t + 1);
    for (let i = 0; i < 90; i++) {
      await new Promise<void>((r) => requestAnimationFrame(() => r()));
      if (paintedAtZoomRef.current.get(pageNum) === renderZoomRef.current) {
        return pageRootsRef.current[pageNum - 1] || null;
      }
    }
    return pageRootsRef.current[pageNum - 1] || null;
  }

  async function revealFindHit(hit: FindHit, query: string) {
    scrollToPage(hit.page);
    const shell = await ensurePagePainted(hit.page);
    if (!shell) return;
    const ranges = findRangesInTextLayer(shell.textLayer, query);
    const range = ranges[hit.occurrence];
    if (!range) {
      // Fallback: first DOM match on page if plain/DOM diverge.
      if (!ranges[0]) return;
      const fallback = ranges[Math.min(hit.occurrence, ranges.length - 1)]!;
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(fallback);
      fallback.startContainer.parentElement?.scrollIntoView({
        block: "center",
        behavior: "smooth",
      });
      return;
    }
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    const el =
      range.startContainer instanceof Element
        ? range.startContainer
        : range.startContainer.parentElement;
    el?.scrollIntoView({ block: "center", behavior: "smooth" });
  }

  const runFind = useCallback(
    async (query: string, direction: -1 | 0 | 1 = 0) => {
      const normalized = query.trim();
      if (!normalized) {
        window.getSelection()?.removeAllRanges();
        findHitsRef.current = [];
        findMatchIndexRef.current = -1;
        setFindMatchIndex(-1);
        setFindMatchCount(0);
        setFindSearching(false);
        return;
      }
      setFindSearching(true);
      try {
        const hits = await buildFindHits(query);
        findHitsRef.current = hits;
        setFindMatchCount(hits.length);
        if (!hits.length) {
          window.getSelection()?.removeAllRanges();
          findMatchIndexRef.current = -1;
          setFindMatchIndex(-1);
          return;
        }
        const current = findMatchIndexRef.current;
        const next =
          direction === 0
            ? 0
            : (Math.max(0, current) + direction + hits.length) % hits.length;
        findMatchIndexRef.current = next;
        setFindMatchIndex(next);
        await revealFindHit(hits[next]!, query);
      } finally {
        setFindSearching(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  useEffect(() => {
    const query = (findReveal?.query || "").trim();
    const queries = (findReveal?.queries?.length
      ? findReveal.queries
      : query
        ? [query]
        : []
    )
      .map((s) => s.trim())
      .filter((s) => s.length >= 4);
    const targetPage =
      typeof findReveal?.page === "number" && findReveal.page > 0
        ? findReveal.page
        : 0;
    if ((!queries.length && !targetPage) || busy || pageCount < 1 || layoutTick < 1) return;
    let cancelled = false;
    (async () => {
      for (const needle of queries) {
        if (cancelled) return;
        const hits = await buildFindHits(needle);
        if (cancelled || !hits.length) continue;
        const preferred =
          targetPage > 0
            ? hits.find((h) => h.page === targetPage) || hits[0]!
            : hits[0]!;
        findHitsRef.current = hits;
        const idx = hits.indexOf(preferred);
        findMatchIndexRef.current = idx;
        setFindQuery(needle);
        setFindOpen(true);
        setFindMatchCount(hits.length);
        setFindMatchIndex(idx);
        await revealFindHit(preferred, needle);
        return;
      }
      if (!cancelled && targetPage > 0) {
        scrollToPage(targetPage);
      }
    })();
    return () => {
      cancelled = true;
    };
    // buildFindHits / revealFindHit close over the latest pdf refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    busy,
    pageCount,
    layoutTick,
    findReveal?.token,
    findReveal?.query,
    findReveal?.page,
  ]);

  function openFind() {
    setFindOpen(true);
    window.setTimeout(() => {
      findInputRef.current?.focus();
      findInputRef.current?.select();
    }, 0);
  }

  function closeFind() {
    setFindOpen(false);
    window.getSelection()?.removeAllRanges();
  }

  // Ctrl/Cmd+F → in-viewer find (not browser Find).
  useEffect(() => {
    if (!findHotkeysEnabled) return;
    function onKeyDown(e: KeyboardEvent) {
      const root = rootRef.current;
      if (!root) return;
      const key = e.key.toLowerCase();
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) {
        if (key === "escape" && findOpen) {
          e.preventDefault();
          closeFind();
        }
        return;
      }
      if (key !== "f" && key !== "g") return;

      const target = e.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        const editing =
          tag === "INPUT" ||
          tag === "TEXTAREA" ||
          target.isContentEditable;
        if (editing && !root.contains(target)) return;
      }

      // Only intercept when this viewer is (roughly) on-screen.
      const rect = root.getBoundingClientRect();
      if (rect.width < 8 || rect.height < 8) return;
      if (rect.bottom < 0 || rect.top > window.innerHeight) return;

      if (key === "f") {
        e.preventDefault();
        e.stopPropagation();
        openFind();
        if (findQueryRef.current.trim()) {
          void runFind(findQueryRef.current, 0);
        }
        return;
      }
      // Ctrl+G / Ctrl+Shift+G — next / previous (when find is open)
      if (key === "g" && findOpen) {
        e.preventDefault();
        e.stopPropagation();
        void runFind(findQueryRef.current, e.shiftKey ? -1 : 1);
      }
    }
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [findOpen, runFind, findHotkeysEnabled]);

  const sourceAi = variant === "source-ai";
  const [portalEl, setPortalEl] = useState<HTMLElement | null>(null);
  const [shotPortalEl, setShotPortalEl] = useState<HTMLElement | null>(null);

  useEffect(() => {
    if (!toolbarPortalId || typeof document === "undefined") {
      const id = window.setTimeout(() => setPortalEl(null), 0);
      return () => window.clearTimeout(id);
    }
    const el = document.getElementById(toolbarPortalId);
    if (el) {
      const id = window.setTimeout(() => setPortalEl(el), 0);
      return () => window.clearTimeout(id);
    }
    // Slot may mount in the same commit; retry once.
    const t = window.setTimeout(() => {
      setPortalEl(document.getElementById(toolbarPortalId));
    }, 0);
    return () => window.clearTimeout(t);
  }, [toolbarPortalId, src]);

  useEffect(() => {
    if (!screenshotPortalId || typeof document === "undefined") {
      const id = window.setTimeout(() => setShotPortalEl(null), 0);
      return () => window.clearTimeout(id);
    }
    const el = document.getElementById(screenshotPortalId);
    if (el) {
      const id = window.setTimeout(() => setShotPortalEl(el), 0);
      return () => window.clearTimeout(id);
    }
    const t = window.setTimeout(() => {
      setShotPortalEl(document.getElementById(screenshotPortalId));
    }, 0);
    return () => window.clearTimeout(t);
  }, [screenshotPortalId, src]);

  useEffect(() => {
    if (!captureMode) return;
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setCaptureMode(false);
      setCaptureBox(null);
      captureDragRef.current = null;
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [captureMode]);

  const screenshotBtn = onCapturePage ? (
    <button
      type="button"
      title={
        captureMode
          ? "Cancel screenshot (Esc)"
          : "Screenshot — drag a rectangle to cite as Media"
      }
      disabled={busy}
      onClick={() => {
        setCaptureMode((on) => !on);
        setCaptureBox(null);
        captureDragRef.current = null;
      }}
      className={`inline-flex size-8 shrink-0 items-center justify-center rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800 disabled:cursor-not-allowed disabled:opacity-40 ${
        captureMode ? "bg-teal-100 text-teal-900 ring-1 ring-teal-400/80" : ""
      }`}
    >
      <Camera className="size-4" strokeWidth={1.75} />
    </button>
  ) : null;

  const controls = (
    <>
      <div className="flex items-center gap-0.5">
        <ToolBtn
          title="Previous page"
          disabled={toolbarPage <= 1 || busy}
          onClick={() => scrollToPage(currentPageRef.current - 1)}
          compact
        >
          <ChevronLeft className="size-3.5" strokeWidth={1.75} />
        </ToolBtn>
        <span
          ref={pageLabelRef}
          className="min-w-[3.5rem] px-0.5 text-center text-[10px] tabular-nums text-zinc-600"
        >
          {pageCount ? `1 / ${pageCount}` : "—"}
        </span>
        <ToolBtn
          title="Next page"
          disabled={toolbarPage >= pageCount || busy}
          onClick={() => scrollToPage(currentPageRef.current + 1)}
          compact
        >
          <ChevronRight className="size-3.5" strokeWidth={1.75} />
        </ToolBtn>
      </div>

      <div className="ml-0.5 flex items-center gap-0.5">
        <ToolBtn
          title="Zoom out"
          disabled={busy || zoom <= ZOOM_MIN}
          onClick={() => bumpZoom(-ZOOM_STEP)}
          compact
        >
          <ZoomOut className="size-3.5" strokeWidth={1.75} />
        </ToolBtn>
        <span className="min-w-[2.4rem] px-0.5 text-center text-[10px] tabular-nums text-zinc-600">
          {Math.round(zoom * 100)}%
        </span>
        <ToolBtn
          title="Zoom in"
          disabled={busy || zoom >= ZOOM_MAX}
          onClick={() => bumpZoom(ZOOM_STEP)}
          compact
        >
          <ZoomIn className="size-3.5" strokeWidth={1.75} />
        </ToolBtn>
        <ToolBtn
          title="Rotate"
          disabled={busy}
          onClick={() => setRotation((r) => (r + 90) % 360)}
          compact
        >
          <RotateCw className="size-3.5" strokeWidth={1.75} />
        </ToolBtn>
        {onCapturePage && !screenshotPortalId ? screenshotBtn : null}
      </div>
    </>
  );

  const usePortal = Boolean(toolbarPortalId && sourceAi);

  const findBar = findOpen ? (
    <div
      role="search"
      className="absolute top-2 right-3 z-30 flex items-center gap-1 rounded-md border border-zinc-200 bg-white p-1 shadow-lg"
    >
      <Search className="ml-1 size-3.5 shrink-0 text-zinc-400" strokeWidth={1.75} />
      <input
        ref={findInputRef}
        value={findQuery}
        onChange={(event) => {
          const value = event.target.value;
          setFindQuery(value);
          if (findDebounceRef.current != null) {
            window.clearTimeout(findDebounceRef.current);
          }
          findDebounceRef.current = window.setTimeout(() => {
            findDebounceRef.current = null;
            void runFind(value, 0);
          }, 140);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            void runFind(findQuery, event.shiftKey ? -1 : 1);
          } else if (event.key === "Escape") {
            event.preventDefault();
            closeFind();
          }
        }}
        placeholder="Find in PDF"
        aria-label="Find text in PDF"
        className="w-44 border-0 bg-transparent px-1 py-1 text-[11px] text-zinc-800 outline-none"
      />
      <span
        className="min-w-10 text-center text-[9.5px] text-zinc-400"
        aria-live="polite"
      >
        {findSearching
          ? "…"
          : findQuery.trim()
            ? findMatchCount
              ? `${findMatchIndex + 1}/${findMatchCount}`
              : "0/0"
            : ""}
      </span>
      <button
        type="button"
        title="Previous match (Shift+Enter)"
        aria-label="Previous match"
        className="rounded p-1 text-zinc-500 hover:bg-zinc-100"
        onClick={() => void runFind(findQuery, -1)}
      >
        <ChevronUp className="size-3.5" strokeWidth={1.75} />
      </button>
      <button
        type="button"
        title="Next match (Enter)"
        aria-label="Next match"
        className="rounded p-1 text-zinc-500 hover:bg-zinc-100"
        onClick={() => void runFind(findQuery, 1)}
      >
        <ChevronDown className="size-3.5" strokeWidth={1.75} />
      </button>
      <button
        type="button"
        title="Close find"
        aria-label="Close find"
        className="rounded p-1 text-zinc-500 hover:bg-zinc-100"
        onClick={closeFind}
      >
        <X className="size-3.5" strokeWidth={1.75} />
      </button>
    </div>
  ) : null;

  return (
    <div
      ref={rootRef}
      className={`relative flex h-full min-h-0 flex-col ${sourceAi ? "bg-[#e4e6ea]" : "bg-white"}`}
    >
      {shotPortalEl && screenshotBtn
        ? createPortal(screenshotBtn, shotPortalEl)
        : null}
      {usePortal ? (
        portalEl ? (
          createPortal(
            <div className="pointer-events-auto flex items-center gap-1">
              {controls}
            </div>,
            portalEl,
          )
        ) : null
      ) : (
        <div
          className={`flex h-8 min-w-0 shrink-0 items-center gap-1 overflow-hidden border-b px-2 ${
            sourceAi ? "border-zinc-200 bg-white" : "border-zinc-200/80 bg-white"
          }`}
        >
          <div className="flex min-w-0 flex-1 items-center">
            {leading ? (
              <div className="flex min-w-0 items-center gap-1.5">
                {leading}
              </div>
            ) : title && sourceAi && !hideToolbarTitle ? (
              <div className="min-w-0 truncate text-[10px] font-medium text-zinc-900">
                {title}
              </div>
            ) : null}
          </div>
          <div className="flex shrink-0 items-center gap-1">{controls}</div>
          <div className="flex min-w-0 flex-1 items-center justify-end gap-1 overflow-hidden">
            {trailing}
          </div>
        </div>
      )}

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {findBar}
        {captureMode ? (
          <div
            className="absolute inset-0 z-40 cursor-crosshair bg-zinc-900/10"
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              event.preventDefault();
              event.currentTarget.setPointerCapture(event.pointerId);
              captureDragRef.current = {
                x0: event.clientX,
                y0: event.clientY,
                x1: event.clientX,
                y1: event.clientY,
              };
              const host = event.currentTarget.getBoundingClientRect();
              setCaptureBox({
                left: event.clientX - host.left,
                top: event.clientY - host.top,
                width: 0,
                height: 0,
              });
            }}
            onPointerMove={(event) => {
              const d = captureDragRef.current;
              if (!d) return;
              d.x1 = event.clientX;
              d.y1 = event.clientY;
              const host = event.currentTarget.getBoundingClientRect();
              const left = Math.min(d.x0, d.x1);
              const top = Math.min(d.y0, d.y1);
              setCaptureBox({
                left: left - host.left,
                top: top - host.top,
                width: Math.abs(d.x1 - d.x0),
                height: Math.abs(d.y1 - d.y0),
              });
            }}
            onPointerUp={(event) => {
              const d = captureDragRef.current;
              captureDragRef.current = null;
              if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                event.currentTarget.releasePointerCapture(event.pointerId);
              }
              if (!d || !onCapturePage) {
                setCaptureBox(null);
                return;
              }
              const left = Math.min(d.x0, d.x1);
              const top = Math.min(d.y0, d.y1);
              const width = Math.abs(d.x1 - d.x0);
              const height = Math.abs(d.y1 - d.y0);
              setCaptureBox(null);
              if (width < 12 || height < 12) return;
              void cropVisiblePdfPage(pageRootsRef.current, {
                left,
                top,
                width,
                height,
              }).then((shot) => {
                if (!shot) return;
                onCapturePage(shot);
                setCaptureMode(false);
              });
            }}
          >
            {captureBox && captureBox.width > 2 && captureBox.height > 2 ? (
              <div
                className="pointer-events-none absolute border-2 border-teal-600 bg-teal-500/15"
                style={{
                  left: captureBox.left,
                  top: captureBox.top,
                  width: captureBox.width,
                  height: captureBox.height,
                }}
              />
            ) : null}
            <p className="pointer-events-none absolute top-2 left-1/2 -translate-x-1/2 rounded-full bg-zinc-900/80 px-2.5 py-1 text-[11px] font-medium text-white">
              Drag to capture · Esc to cancel
            </p>
          </div>
        ) : null}
        <div
          ref={scrollerRef}
          className={`relative min-h-0 flex-1 overflow-auto ${
            sourceAi ? "docs-ai-scroll bg-[#e4e6ea]" : "pdf-scrollbar bg-[#e8eaed]"
          }`}
          aria-label={title || "PDF document"}
          onMouseUp={() => {
            if (!onCiteQuote && !onSelectionChange) {
              setCitePopup(null);
              return;
            }
            const sel = window.getSelection();
            const text = (sel?.toString() || "").replace(/\s+/g, " ").trim();
            if (!text || text.length < 2) {
              setCitePopup(null);
              onSelectionChange?.(null);
              return;
            }
            const host = pagesHostRef.current;
            if (!host || !sel || sel.rangeCount === 0) {
              setCitePopup(null);
              onSelectionChange?.(null);
              return;
            }
            const range = sel.getRangeAt(0);
            if (!host.contains(range.commonAncestorContainer)) {
              setCitePopup(null);
              onSelectionChange?.(null);
              return;
            }
            const pageEl = (
              range.commonAncestorContainer instanceof Element
                ? range.commonAncestorContainer
                : range.commonAncestorContainer.parentElement
            )?.closest?.(".pdf-page") as HTMLElement | null;
            let page = currentPageRef.current;
            if (pageEl && pagesHostRef.current) {
              const pages = Array.from(
                pagesHostRef.current.querySelectorAll(".pdf-page"),
              );
              const idx = pages.indexOf(pageEl);
              if (idx >= 0) page = idx + 1;
            }
            const rect = range.getBoundingClientRect();
            const next = {
              text,
              page,
              anchor: {
                left: rect.left + rect.width / 2,
                top: rect.top,
                bottom: rect.bottom,
              },
            };
            setCitePopup(next);
            onSelectionChange?.({ quote: text, page });
          }}
        >
          <CiteSelectionPopup
            open={Boolean(citeUi === "popup" && citePopup && onCiteQuote)}
            label={
              citePopup?.page
                ? `Cite · p. ${citePopup.page}`
                : "Cite"
            }
            anchor={citePopup?.anchor ?? null}
            onDismiss={() => {
              setCitePopup(null);
              onSelectionChange?.(null);
            }}
            onCite={() => {
              if (!citePopup || !onCiteQuote) return;
              onCiteQuote({
                quote: citePopup.text,
                page: citePopup.page,
              });
              setCitePopup(null);
              onSelectionChange?.(null);
              window.getSelection()?.removeAllRanges();
            }}
          />
          {busy ? (
            <div className="flex h-full items-center justify-center gap-2 text-[12px] text-zinc-500">
              <Loader2 className="size-4 animate-spin" strokeWidth={1.75} />
              Opening PDF…
            </div>
          ) : error ? (
            errorFallback ? (
              typeof errorFallback === "function" ? (
                errorFallback(error)
              ) : (
                errorFallback
              )
            ) : (
              <div className="flex h-full items-center justify-center p-6">
                <div className="max-w-sm rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-center text-[12px] text-amber-900">
                  {error}
                </div>
              </div>
            )
          ) : nativeEmbed ? (
            <iframe
              src={src}
              title={title || "PDF document"}
              className="absolute inset-0 h-full w-full border-0 bg-white"
            />
          ) : (
            <div
              ref={pagesHostRef}
              className={`pdfViewer pdf-desk mx-auto flex min-h-full w-fit max-w-none flex-col items-center gap-3 px-1.5 py-3 ${
                sourceAi ? "pdf-desk--source-ai" : ""
              }`}
            />
          )}
        </div>
      </div>
    </div>
  );
}

function ToolBtn({
  title,
  disabled,
  onClick,
  children,
  compact,
  active,
}: {
  title: string;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
  compact?: boolean;
  active?: boolean;
}) {
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex items-center justify-center text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 disabled:cursor-not-allowed disabled:opacity-35 ${
        compact
          ? "size-6 rounded-md"
          : "size-7 rounded-md hover:bg-white hover:shadow-sm"
      } ${active ? "bg-teal-100 text-teal-900 ring-1 ring-teal-400/80" : ""}`}
    >
      {children}
    </button>
  );
}

function cropVisiblePdfPage(
  pages: PageShell[],
  marquee: { left: number; top: number; width: number; height: number },
): Promise<{ blob: Blob; page: number } | null> {
  let best: {
    shell: PageShell;
    index: number;
    left: number;
    top: number;
    width: number;
    height: number;
    area: number;
  } | null = null;
  for (let index = 0; index < pages.length; index++) {
    const shell = pages[index];
    const r = shell.canvas.getBoundingClientRect();
    const left = Math.max(marquee.left, r.left);
    const top = Math.max(marquee.top, r.top);
    const right = Math.min(marquee.left + marquee.width, r.right);
    const bottom = Math.min(marquee.top + marquee.height, r.bottom);
    const width = right - left;
    const height = bottom - top;
    if (width < 8 || height < 8) continue;
    const area = width * height;
    if (!best || area > best.area) {
      best = { shell, index, left, top, width, height, area };
    }
  }
  if (!best) return Promise.resolve(null);
  const canvas = best.shell.canvas;
  const cr = canvas.getBoundingClientRect();
  if (cr.width < 4 || cr.height < 4 || canvas.width < 4 || canvas.height < 4) {
    return Promise.resolve(null);
  }
  const sx = ((best.left - cr.left) / cr.width) * canvas.width;
  const sy = ((best.top - cr.top) / cr.height) * canvas.height;
  const sw = (best.width / cr.width) * canvas.width;
  const sh = (best.height / cr.height) * canvas.height;
  const out = document.createElement("canvas");
  out.width = Math.max(1, Math.round(sw));
  out.height = Math.max(1, Math.round(sh));
  const ctx = out.getContext("2d");
  if (!ctx) return Promise.resolve(null);
  ctx.drawImage(canvas, sx, sy, sw, sh, 0, 0, out.width, out.height);
  const page = best.index + 1;
  return new Promise((resolve) => {
    out.toBlob((blob) => {
      resolve(blob ? { blob, page } : null);
    }, "image/png");
  });
}
