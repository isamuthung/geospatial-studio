import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { NextRequest, NextResponse } from "next/server";

import { apiFetchAuthed } from "@/lib/auth/server-api";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_PDF_BYTES = 32 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 60_000;
const USER_AGENT =
  "GeospatialIntelligence/1.0";
const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

function hostIsBlockedLiteral(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  if (
    host === "localhost" ||
    host === "metadata.google.internal" ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return true;
  }
  if (!isIP(host)) return false;
  return isPrivateOrReservedIp(host);
}

function isPrivateOrReservedIp(addr: string): boolean {
  if (addr === "::1") return true;
  const lower = addr.toLowerCase();
  if (
    lower.startsWith("fe80:") ||
    lower.startsWith("fc") ||
    lower.startsWith("fd") ||
    lower.startsWith("::ffff:")
  ) {
    // Map IPv4-mapped and link-local / ULA
    if (lower.startsWith("::ffff:")) {
      return isPrivateOrReservedIp(lower.slice("::ffff:".length));
    }
    return true;
  }
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(addr);
  if (!m) return false;
  const a = Number(m[1]);
  const b = Number(m[2]);
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // multicast / reserved
  return false;
}

async function assertUrlSafeForFetch(raw: string): Promise<string> {
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    throw new Error("Invalid URL");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Only http(s) URLs are allowed");
  }
  const host = parsed.hostname;
  if (!host || hostIsBlockedLiteral(host)) {
    throw new Error("URL host is not allowed");
  }
  // Resolve DNS and block private answers (basic SSRF guard).
  try {
    const answers = await lookup(host, { all: true, verbatim: true });
    for (const ans of answers) {
      if (isPrivateOrReservedIp(ans.address)) {
        throw new Error("URL host is not allowed");
      }
    }
  } catch (e) {
    if (e instanceof Error && e.message === "URL host is not allowed") throw e;
    throw new Error("Could not resolve URL host");
  }
  return parsed.toString();
}

function looksLikePdfUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    const path = parsed.pathname.toLowerCase();
    if (path.endsWith(".pdf") || path.includes(".pdf/")) return true;
    const parts = path.split("/").filter(Boolean);
    if (parts.includes("pdf") || parts.some((p) => p.endsWith(".pdf"))) {
      return true;
    }
    const q = parsed.search.toLowerCase();
    if (
      /(?:^|[?&])(?:type|format|filetype|file_type|ft)=(?:application\/pdf|pdf)\b/.test(
        q,
      )
    ) {
      return true;
    }
    if (/(?:^|[?&])(?:filename|file)=[^&]*\.pdf\b/.test(q)) return true;
    return false;
  } catch {
    return /\.pdf(\?|#|$)/i.test(raw) || /\/pdf(\/|\?|#|$)/i.test(raw);
  }
}

function pdfHrefFromHtml(html: string, baseUrl: string): string | null {
  const snippet = html.slice(0, 200_000);
  const patterns = [
    /<meta[^>]+name=["']citation_pdf_url["'][^>]*content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]*name=["']citation_pdf_url["']/i,
    /<link[^>]+type=["']application\/pdf["'][^>]*href=["']([^"']+)["']/i,
    /<link[^>]+href=["']([^"']+)["'][^>]*type=["']application\/pdf["']/i,
    /<(?:embed|iframe)[^>]+src=["']([^"']+)["']/i,
    /<object[^>]+data=["']([^"']+)["']/i,
    /<a[^>]+href=["']([^"']+\.pdf[^"']*)["']/i,
  ];
  for (const pat of patterns) {
    const m = pat.exec(snippet);
    if (!m?.[1]) continue;
    try {
      const abs = new URL(m[1], baseUrl).toString();
      if (looksLikePdfUrl(abs)) return abs;
    } catch {
      /* skip */
    }
  }
  return null;
}

function pdfMagicOffset(bytes: Uint8Array): number {
  let i = 0;
  if (
    bytes.length >= 3 &&
    bytes[0] === 0xef &&
    bytes[1] === 0xbb &&
    bytes[2] === 0xbf
  ) {
    i = 3;
  }
  while (
    i < bytes.length &&
    (bytes[i] === 0x20 ||
      bytes[i] === 0x09 ||
      bytes[i] === 0x0a ||
      bytes[i] === 0x0c ||
      bytes[i] === 0x0d)
  ) {
    i += 1;
  }
  return i;
}

function isPdfBytes(bytes: Uint8Array): boolean {
  const i = pdfMagicOffset(bytes);
  return (
    bytes[i] === 0x25 &&
    bytes[i + 1] === 0x50 &&
    bytes[i + 2] === 0x44 &&
    bytes[i + 3] === 0x46 &&
    bytes[i + 4] === 0x2d
  );
}

function looksHtml(bytes: Uint8Array, ctype: string): boolean {
  if (ctype.includes("html")) return true;
  const i = pdfMagicOffset(bytes);
  const head = String.fromCharCode(
    ...Array.from(bytes.slice(i, i + 64)),
  ).toLowerCase();
  return (
    head.startsWith("<!doctype") ||
    head.startsWith("<html") ||
    head.includes("<html")
  );
}

async function fetchPdfOnce(
  url: string,
  browserUa: boolean,
): Promise<{ bytes: Uint8Array; finalUrl: string; ctype: string }> {
  const safeUrl = await assertUrlSafeForFetch(url);
  const origin = (() => {
    try {
      return new URL(safeUrl).origin + "/";
    } catch {
      return "";
    }
  })();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(safeUrl, {
      method: "GET",
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "User-Agent": browserUa ? BROWSER_UA : USER_AGENT,
        Accept: "application/pdf,text/html,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.8",
        ...(origin ? { Referer: origin } : {}),
      },
    });
    if (!res.ok) {
      throw new Error(`PDF fetch failed (${res.status})`);
    }
    if (res.url) {
      await assertUrlSafeForFetch(res.url);
    }
    const buf = new Uint8Array(await res.arrayBuffer());
    if (!buf.byteLength) {
      throw new Error("Empty PDF response");
    }
    if (buf.byteLength > MAX_PDF_BYTES) {
      throw new Error("PDF exceeds the 32 MB fetch limit");
    }
    return {
      bytes: buf,
      finalUrl: res.url || safeUrl,
      ctype: (res.headers.get("content-type") || "").toLowerCase(),
    };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchPdfDirect(url: string): Promise<ArrayBuffer> {
  let current = url;
  let browserUa = false;
  const seen = new Set<string>();
  let lastError = "URL did not return a PDF";
  for (let hop = 0; hop < 4; hop += 1) {
    const key = `${browserUa ? "b" : "a"}:${current}`;
    if (seen.has(key)) break;
    seen.add(key);
    try {
      const got = await fetchPdfOnce(current, browserUa);
      if (isPdfBytes(got.bytes)) {
        const i = pdfMagicOffset(got.bytes);
        const copy = got.bytes.slice(i);
        return copy.buffer.slice(
          copy.byteOffset,
          copy.byteOffset + copy.byteLength,
        );
      }
      if (looksHtml(got.bytes, got.ctype)) {
        const html = new TextDecoder().decode(got.bytes.slice(0, 200_000));
        const next = pdfHrefFromHtml(html, got.finalUrl || current);
        if (next && next !== current) {
          current = next;
          continue;
        }
        if (!browserUa) {
          browserUa = true;
          continue;
        }
        lastError = "URL did not return a PDF (HTML landing page, no file link)";
        break;
      }
      lastError = "URL did not return a PDF";
      if (!browserUa) {
        browserUa = true;
        continue;
      }
      break;
    } catch (e) {
      lastError = e instanceof Error ? e.message : "PDF fetch failed";
      if (
        !browserUa &&
        /\((401|403|406)\)/.test(lastError)
      ) {
        browserUa = true;
        continue;
      }
      throw e instanceof Error ? e : new Error(lastError);
    }
  }
  throw new Error(lastError);
}

export async function GET(request: NextRequest) {
  const url = request.nextUrl.searchParams.get("url")?.trim();
  if (!url) {
    return NextResponse.json({ detail: "url is required" }, { status: 400 });
  }

  // Prefer FastAPI proxy when available; fall back if the API is stale/missing /pdf.
  try {
    const response = await apiFetchAuthed(
      `/docs-ai/pdf?url=${encodeURIComponent(url)}`,
      { method: "GET" },
    );
    if (response.ok) {
      const buf = await response.arrayBuffer();
      return new NextResponse(buf, {
        status: 200,
        headers: {
          "Content-Type": "application/pdf",
          "Cache-Control": "private, max-age=300",
        },
      });
    }
    if (response.status !== 404) {
      const data = await response.json().catch(() => ({}));
      return NextResponse.json(
        typeof data === "object" && data
          ? data
          : { detail: "PDF fetch failed" },
        { status: response.status },
      );
    }
  } catch {
    /* fall through to direct fetch */
  }

  try {
    const buf = await fetchPdfDirect(url);
    return new NextResponse(buf, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Cache-Control": "private, max-age=300",
      },
    });
  } catch (e) {
    return NextResponse.json(
      {
        detail: e instanceof Error ? e.message : "PDF fetch failed",
      },
      { status: 400 },
    );
  }
}
