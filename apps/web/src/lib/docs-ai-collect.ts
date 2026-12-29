/**
 * Shared Collect HTTP helpers — Research Discover, Traverse, Bundle.
 * Sources Collect AI is retired; recommend requires intent: "research".
 */

import {
  candidatesFromRecommendApi,
  looksLikePdfUrl,
  normalizeDocsAiBundle,
  titleFromUrl,
  type DocsAiBundle,
  type DocsAiSource,
  type DocsAiTraverseCandidate,
} from "@/lib/docs-ai";

import { apiDetailMessage } from "@/lib/api-detail";

export async function docsAiRecommend(opts: {
  topic: string;
  count: number;
  intent?: "research" | "collect";
  depth?: string;
  singleQuery?: boolean;
  preferGov?: boolean;
  preferPdfs?: boolean;
  projectId?: string;
}): Promise<{ sources: DocsAiSource[]; error?: string }> {
  const ask = Math.min(16, Math.max(3, opts.count));
  const body: Record<string, unknown> = {
    topic: opts.topic.slice(0, 500),
    count: ask,
  };
  if (opts.projectId) body.projectId = opts.projectId;
  if (opts.intent === "research") {
    body.intent = "research";
    body.depth = opts.depth === "deep" ? "deep" : "auto";
    body.singleQuery = opts.singleQuery !== false;
    body.preferGov = opts.preferGov !== false;
    body.preferPdfs = opts.preferPdfs === true;
  }
  const res = await fetch("/api/docs-ai/recommend", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as {
    detail?: unknown;
    candidates?: unknown[];
  };
  if (!res.ok) {
    return {
      sources: [],
      error: apiDetailMessage(data.detail, "Recommend failed"),
    };
  }
  const items = Array.isArray(data.candidates) ? data.candidates : [];
  const mapped: DocsAiTraverseCandidate[] = items
    .filter((c): c is Record<string, unknown> => !!c && typeof c === "object")
    .map((c) => {
      const url = String(c.url || "");
      const kind =
        c.kind === "pdf" || looksLikePdfUrl(url)
          ? ("pdf" as const)
          : ("webpage" as const);
      return {
        url,
        finalUrl: String(c.finalUrl || c.url || ""),
        title: String(c.title || c.url || "Source"),
          kind,
          score: typeof c.score === "number" ? c.score : 0,
          chrome: Boolean(c.chrome),
          hub: Boolean(c.hub),
          snippet: typeof c.snippet === "string" ? c.snippet : undefined,
          published: typeof c.published === "string" ? c.published : undefined,
        };
    });
  return { sources: candidatesFromRecommendApi(mapped).slice(0, opts.count) };
}

export async function docsAiTraverseSeed(opts: {
  seedUrl: string;
  intent: string;
}): Promise<{
  sources: DocsAiSource[];
  error?: string;
  emptyReason?: "no-links" | "fetch-failed";
  seedKind?: "pdf" | "webpage";
}> {
  try {
    const res = await fetch("/api/docs-ai/traverse", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        seedUrl: opts.seedUrl,
        intent: opts.intent.slice(0, 500),
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      detail?: unknown;
      candidates?: unknown[];
      emptyReason?: string;
      seedKind?: string;
    };
    const seedKind: "pdf" | "webpage" =
      data.seedKind === "pdf" ? "pdf" : "webpage";
    const emptyReason =
      data.emptyReason === "fetch-failed" || data.emptyReason === "no-links"
        ? data.emptyReason
        : undefined;
    if (!res.ok) {
      return {
        sources: [],
        error: apiDetailMessage(data.detail, "Traverse failed"),
        emptyReason: "fetch-failed",
        seedKind,
      };
    }
    const items = Array.isArray(data.candidates) ? data.candidates : [];
    const mapped: DocsAiTraverseCandidate[] = items
      .filter((c): c is Record<string, unknown> => !!c && typeof c === "object")
      .map((c) => {
        const url = String(c.url || c.finalUrl || "");
        const kind =
          c.kind === "pdf" || looksLikePdfUrl(url)
            ? ("pdf" as const)
            : ("webpage" as const);
        return {
          url,
          finalUrl: String(c.finalUrl || c.url || ""),
          title: String(c.title || titleFromUrl(url) || url),
          kind,
          score: typeof c.score === "number" ? c.score : 0.5,
          chrome: Boolean(c.chrome),
          hub: Boolean(c.hub),
          snippet: typeof c.snippet === "string" ? c.snippet : undefined,
          published: typeof c.published === "string" ? c.published : undefined,
        };
      });
    const sources = candidatesFromRecommendApi(mapped)
      .sort((a, b) => {
        const ap = a.kind === "pdf" ? 1 : 0;
        const bp = b.kind === "pdf" ? 1 : 0;
        if (ap !== bp) return bp - ap;
        return (b.score || 0) - (a.score || 0);
      })
      .slice(0, 8);
    return { sources, emptyReason, seedKind };
  } catch {
    return {
      sources: [],
      error: "Traverse failed",
      emptyReason: "fetch-failed",
    };
  }
}

export async function docsAiBundleSources(
  items: DocsAiSource[],
  opts?: { bundlePdfs?: boolean },
): Promise<{ bundles: DocsAiBundle[]; error?: string }> {
  if (!items.length) return { bundles: [] };
  const res = await fetch("/api/docs-ai/bundle", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      bundlePdfs: opts?.bundlePdfs === true,
      uniqueness: { chromeTexts: [], linkSetHashes: [], mediaKeys: [] },
      items: items.map((s) => ({
        sourceId: s.id,
        kind: s.kind,
        title: s.title,
        pageUrl: s.finalUrl || s.pageUrl || null,
        uploadFileId: s.uploadFileId || null,
      })),
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    detail?: unknown;
    bundles?: unknown[];
  };
  if (!res.ok) {
    return {
      bundles: [],
      error: apiDetailMessage(data.detail, "Bundling failed"),
    };
  }
  const raw = Array.isArray(data.bundles) ? data.bundles : [];
  const bundles: DocsAiBundle[] = [];
  for (const b of raw) {
    if (!b || typeof b !== "object") continue;
    const row = b as { sourceId?: string };
    if (!row.sourceId) continue;
    const normalized = normalizeDocsAiBundle(b, String(row.sourceId));
    if (normalized) bundles.push(normalized);
  }
  return { bundles };
}
