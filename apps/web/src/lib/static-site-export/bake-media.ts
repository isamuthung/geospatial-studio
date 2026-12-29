/**
 * Copy Storymap images (IndexedDB uploads, blob: URLs, fetchable http)
 * into the zip as `media/fig-N.ext` so GitHub Pages is not left with a
 * revoked blob URL or a fileId Preview can load and the zip cannot.
 */

import { getProjectUploadBlob } from "@/lib/project-uploads";
import type { StorymapBlock, StorymapDocument } from "@/lib/storymap-document";
import type { ZipEntry } from "@/lib/static-site-export/zip-store";

const PACKED_DIR = "media/";

function extFrom(mime: string, url: string): string {
  const t = (mime || "").toLowerCase();
  if (t.includes("png")) return "png";
  if (t.includes("webp")) return "webp";
  if (t.includes("gif")) return "gif";
  if (t.includes("svg")) return "svg";
  if (t.includes("jpeg") || t.includes("jpg")) return "jpg";
  if (t.includes("mp4")) return "mp4";
  if (t.includes("webm")) return "webm";
  const m = String(url || "").match(/\.([a-z0-9]{2,4})(?:\?|#|$)/i);
  return m ? m[1]!.toLowerCase() : "bin";
}

function alreadyPacked(url: string | undefined): boolean {
  if (!url) return false;
  return url.startsWith(PACKED_DIR) || url.startsWith("data:");
}

async function blobFromUrl(url: string): Promise<Blob | null> {
  if (!url || alreadyPacked(url)) return null;
  try {
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 15000);
    const res = await fetch(url, { signal: ctrl.signal });
    window.clearTimeout(timer);
    if (!res.ok) return null;
    const blob = await res.blob();
    return blob.size > 0 ? blob : null;
  } catch {
    return null;
  }
}

async function resolveBlob(
  fileId: string | undefined,
  url: string | undefined,
): Promise<Blob | null> {
  if (fileId) {
    const uploaded = await getProjectUploadBlob(fileId);
    if (uploaded && uploaded.size > 0) return uploaded;
  }
  if (url) return blobFromUrl(url);
  return null;
}

export async function bakeStorymapMedia(
  document: StorymapDocument,
): Promise<{ document: StorymapDocument; files: ZipEntry[] }> {
  const files: ZipEntry[] = [];
  const cache = new Map<string, string>();
  let n = 0;

  async function packedUrl(
    fileId: string | undefined,
    url: string | undefined,
  ): Promise<string | undefined> {
    const key = fileId ? `id:${fileId}` : url ? `url:${url}` : "";
    if (!key) return url;
    const hit = cache.get(key);
    if (hit) return hit;
    if (alreadyPacked(url)) {
      cache.set(key, url as string);
      return url;
    }
    const blob = await resolveBlob(fileId, url);
    if (!blob) {
      if (url) cache.set(key, url);
      return url;
    }
    n += 1;
    const name = `${PACKED_DIR}fig-${n}.${extFrom(blob.type, url || "")}`;
    files.push({ name, data: new Uint8Array(await blob.arrayBuffer()) });
    cache.set(key, name);
    return name;
  }

  const blocks: StorymapBlock[] = [];
  for (const block of document.blocks) {
    if (!block.media) {
      blocks.push(block);
      continue;
    }
    const next = await packedUrl(block.media.fileId, block.media.url);
    blocks.push({
      ...block,
      media: { ...block.media, url: next || block.media.url },
    });
  }
  return { document: { ...document, blocks }, files };
}
