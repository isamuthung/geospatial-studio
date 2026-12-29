/**
 * Multimodal Bundle kinds for Research AI / Bundles Drive.
 * Ask always grounds on extracted text (OCR / transcript / plain extract).
 */

import type { DocsAiLibraryEntry } from "@/lib/docs-ai";
import { DOCS_AI_BUNDLE_EXTRACT_VERSION } from "@/lib/docs-ai";

export type BundleMediaKind =
  | "webpage"
  | "pdf"
  | "document"
  | "text"
  | "image"
  | "video"
  | "audio";

/** Product cap: eligible sources in RAG scope. */
export const RESEARCH_AI_ELIGIBLE_SOURCES_MAX = 100;

/** How many Bundle texts the client ships per ask (server still chunks/ranks). */
export const RESEARCH_AI_CLIENT_SOURCES_MAX = 100;

/** Max rows shown in the Research AI Sources pane (matches eligible cap). */
export const RESEARCH_AI_SOURCES_PANE_MAX = 100;

export function inferBundleMediaKind(input: {
  pageUrl?: string | null;
  title?: string | null;
  mediaKind?: string | null;
  hasFigures?: boolean;
}): BundleMediaKind {
  const explicit = input.mediaKind?.toLowerCase();
  if (
    explicit === "webpage" ||
    explicit === "pdf" ||
    explicit === "document" ||
    explicit === "text" ||
    explicit === "image" ||
    explicit === "video" ||
    explicit === "audio"
  ) {
    return explicit;
  }
  const url = (input.pageUrl || "").toLowerCase();
  const title = (input.title || "").toLowerCase();
  if (
    url.includes("youtube.com") ||
    url.includes("youtu.be") ||
    url.includes("vimeo.com")
  ) {
    return "video";
  }
  if (/\.(mp4|webm|mov)(\?|$)/.test(url) || title.includes("video")) {
    return "video";
  }
  if (
    /\.(mp3|wav|m4a|ogg)(\?|$)/.test(url) ||
    title.includes("audio") ||
    title.includes("podcast")
  ) {
    return "audio";
  }
  if (/\.(png|jpe?g|gif|webp|svg)(\?|$)/.test(url)) {
    return "image";
  }
  if (/\.pdf(\?|$)/.test(url) || title.endsWith(".pdf")) {
    return "pdf";
  }
  if (/\.(docx?|odt|rtf)(\?|$)/.test(url)) {
    return "document";
  }
  if (!url && input.hasFigures) {
    return "image";
  }
  if (!url) {
    return "text";
  }
  return "webpage";
}

/** Drive / Research AI type glyphs: amber PDF, teal webpage Bundle. */
export function bundleMediaIconClass(kind?: string | null): string {
  const k = (kind || "").toLowerCase();
  if (k === "pdf") return "text-amber-700";
  if (k === "webpage" || k === "web") return "text-teal-500";
  return "text-zinc-600";
}

/**
 * Build a pasted-note Bundle library entry (text multimodal path).
 * Collect / Drive can call this; Research AI only asks over resulting library rows.
 */
export function createPastedTextLibraryEntry(opts: {
  title: string;
  body: string;
  folderId?: string | null;
}): DocsAiLibraryEntry {
  const id = `bun-text-${Math.random().toString(16).slice(2, 10)}`;
  const title =
    (opts.title || "Pasted note").trim().slice(0, 120) || "Pasted note";
  const body = (opts.body || "").trim();
  const paragraphs = body
    ? body
        .split(/\n{2,}/)
        .map((p) => p.trim())
        .filter(Boolean)
    : [];
  return {
    id,
    title,
    pageUrl: null,
    folderId: opts.folderId || null,
    mediaKind: "text",
    starred: false,
    createdAt: new Date().toISOString(),
    bundle: {
      id,
      sourceId: id,
      title,
      pageUrl: null,
      blocks: [
        { type: "heading", text: title },
        ...paragraphs.map((text) => ({
          type: "paragraph" as const,
          text,
        })),
      ],
      status: "ready",
      extractVersion: DOCS_AI_BUNDLE_EXTRACT_VERSION,
    },
  };
}
