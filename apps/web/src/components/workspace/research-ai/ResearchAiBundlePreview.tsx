"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import { ExternalLink, Loader2, Quote, X } from "lucide-react";

import { DocsAiBundleReader } from "@/components/workspace/docs-ai/DocsAiBundleReader";
import type { DocsAiBundle, DocsAiLibraryEntry } from "@/lib/docs-ai";
import {
  DOCS_AI_BUNDLE_EXTRACT_VERSION,
  libraryEntryIsPdf,
  libraryEntryReaderUrl,
  looksLikePdfUrl,
} from "@/lib/docs-ai";
import { docsAiBundleSources } from "@/lib/docs-ai-collect";
import { getProjectUploadBlob } from "@/lib/project-uploads";
import type { DocsAiCitePayload } from "@/components/workspace/docs-ai/DocsAiWorkspaceTab";
import type { ResearchChatCitation } from "@/lib/research-ai";

const PdfDocumentViewer = dynamic(
  () =>
    import("@/components/workspace/PdfDocumentViewer").then(
      (m) => m.PdfDocumentViewer,
    ),
  { ssr: false },
);

type Props = {
  entry: DocsAiLibraryEntry;
  citation?: ResearchChatCitation | null;
  /** Bump on each citation click so find/highlight re-runs. */
  revealToken?: number;
  onClose: () => void;
  /** Bundle a hyperlink into the chosen Sources folder. */
  onAddLinkAsSource?: (url: string) => void | Promise<void>;
  /** Preview a hyperlink without filing it. */
  onOpenLinkPreview?: (url: string) => void;
  /** Highlight → project citations library (PDF page or page URL). */
  onCite?: (payload: DocsAiCitePayload) => void;
};

/** Build increasingly short search needles so quote highlight still lands. */
function quoteNeedles(quote: string): string[] {
  const q = quote.trim().replace(/\s+/g, " ");
  if (q.length < 6) return q ? [q] : [];
  const words = q.split(" ").filter(Boolean);
  const out: string[] = [];
  const push = (s: string) => {
    const t = s.trim();
    if (t.length >= 6 && !out.includes(t)) out.push(t);
  };
  push(q);
  if (q.length > 80) push(q.slice(0, 80));
  if (words.length > 10) push(words.slice(0, 10).join(" "));
  if (words.length > 8) push(words.slice(0, 8).join(" "));
  if (words.length > 6) push(words.slice(0, 6).join(" "));
  if (words.length > 4) push(words.slice(0, 4).join(" "));
  if (words.length > 12) push(words.slice(2, 10).join(" "));
  return out;
}

/**
 * Right-pane Bundle reader opened from a citation (or Sources row).
 * Citation quotes scroll + highlight the supporting sentences.
 */
export function ResearchAiBundlePreview({
  entry,
  citation,
  revealToken = 0,
  onClose,
  onAddLinkAsSource,
  onOpenLinkPreview,
  onCite,
}: Props) {
  const [linkBusy, setLinkBusy] = useState(false);
  const [citeSel, setCiteSel] = useState<{
    quote: string;
    page?: number;
  } | null>(null);
  const [citeCue, setCiteCue] = useState<string | null>(null);
  const cueTimerRef = useRef<number | null>(null);
  const [hydrated, setHydrated] = useState<{
    bundle: DocsAiBundle;
    treatAsPdf: boolean;
  } | null>(null);
  const [hydrateError, setHydrateError] = useState<string | null>(null);
  const [hydrating, setHydrating] = useState(false);
  const entryPageUrl =
    libraryEntryReaderUrl(entry) ||
    entry.pageUrl ||
    entry.bundle?.pageUrl ||
    null;
  const pageUrl = hydrated?.bundle.pageUrl || entryPageUrl;
  const title =
    hydrated?.bundle.title ||
    entry.title ||
    entry.bundle?.title ||
    citation?.label ||
    "Bundle";
  const bun = hydrated?.bundle || entry.bundle || ({} as DocsAiLibraryEntry["bundle"]);
  const bundle = {
    ...bun,
    id: bun.id || entry.id,
    sourceId: bun.sourceId || `lib-${entry.id}`,
    title,
    pageUrl,
    blocks: Array.isArray(bun.blocks) ? bun.blocks : [],
    references: Array.isArray(bun.references) ? bun.references : [],
    status: hydrating ? ("pending" as const) : bun.status || ("ready" as const),
    extractVersion: Math.max(
      bun.extractVersion || 0,
      DOCS_AI_BUNDLE_EXTRACT_VERSION,
    ),
  };

  function flashCiteCue(msg: string) {
    if (cueTimerRef.current != null) {
      window.clearTimeout(cueTimerRef.current);
    }
    setCiteCue(msg);
    cueTimerRef.current = window.setTimeout(() => {
      setCiteCue(null);
      cueTimerRef.current = null;
    }, 1800);
  }

  function citeHighlight() {
    if (!onCite) return;
    const live = (window.getSelection()?.toString() || "")
      .replace(/\s+/g, " ")
      .trim();
    const quote = live.length >= 2 ? live : (citeSel?.quote || "").trim();
    if (quote.length < 2) {
      flashCiteCue("Highlight text to cite");
      return;
    }
    let page = citeSel?.page;
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {
      const range = sel.getRangeAt(0);
      const el = (
        range.commonAncestorContainer instanceof Element
          ? range.commonAncestorContainer
          : range.commonAncestorContainer.parentElement
      )?.closest?.(".pdf-page") as HTMLElement | null;
      if (el?.parentElement) {
        const idx = Array.from(
          el.parentElement.querySelectorAll(".pdf-page"),
        ).indexOf(el);
        if (idx >= 0) page = idx + 1;
      }
    }
    onCite({
      quote,
      page,
      title,
      url: pageUrl,
      bundleId: entry.id,
      sourceId: bundle.sourceId,
      quiet: true,
    });
    setCiteSel(null);
    window.getSelection()?.removeAllRanges();
    flashCiteCue("Citation Saved");
  }

  const quote = (citation?.quote || "").trim();
  const needles = useMemo(() => quoteNeedles(quote), [quote]);
  const citePage =
    typeof citation?.page === "number" && citation.page > 0
      ? citation.page
      : undefined;
  const findReveal =
    revealToken > 0 && (needles.length > 0 || citePage)
      ? {
          query: needles[0] || "",
          queries: needles,
          page: citePage,
          occurrence: 0,
          token: revealToken,
          highlight: true,
        }
      : null;

  const readerKey = [bundle.sourceId || bundle.id || title].join(":");

  const hasText = docsAiHasReadableText(bundle);
  const pdfHint =
    hydrated?.treatAsPdf ||
    libraryEntryIsPdf(entry) ||
    looksLikePdfUrl(pageUrl) ||
    looksLikePdfUrl(entry.title);
  const [forceWeb, setForceWeb] = useState(false);
  const isPdf = Boolean(pdfHint) && !forceWeb;
  useEffect(() => {
    const t = window.setTimeout(() => setForceWeb(false), 0);
    return () => window.clearTimeout(t);
  }, [entry.id]);

  const [uploadPdfSrc, setUploadPdfSrc] = useState<string | null>(null);
  const [uploadPdfError, setUploadPdfError] = useState<string | null>(null);
  const [uploadPdfLoading, setUploadPdfLoading] = useState(
    Boolean(isPdf && (entry.uploadFileId || entryPageUrl)),
  );
  const uploadObjectUrlRef = useRef<string | null>(null);

  useEffect(() => {
    const fileId = entry.uploadFileId;
    const remote =
      !fileId && pageUrl && /^https?:\/\//i.test(pageUrl)
        ? `/api/docs-ai/pdf?url=${encodeURIComponent(pageUrl)}`
        : null;
    if (!isPdf || (!fileId && !remote)) {
      const t = window.setTimeout(() => {
        setUploadPdfSrc(null);
        setUploadPdfError(null);
        setUploadPdfLoading(false);
      }, 0);
      return () => window.clearTimeout(t);
    }
    let cancelled = false;
    const t = window.setTimeout(() => {
      setUploadPdfLoading(true);
      setUploadPdfError(null);
      void (async () => {
        try {
          let blob: Blob | null = null;
          if (fileId) {
            blob = await getProjectUploadBlob(fileId);
            if (cancelled) return;
            if (!blob) {
              setUploadPdfError("PDF is no longer available — upload again");
              setUploadPdfSrc(null);
              return;
            }
          } else if (remote) {
            const res = await fetch(remote, { credentials: "include" });
            if (cancelled) return;
            const buf = new Uint8Array(await res.arrayBuffer());
            const head = String.fromCharCode(
              buf[0] ?? 0,
              buf[1] ?? 0,
              buf[2] ?? 0,
              buf[3] ?? 0,
              buf[4] ?? 0,
            );
              if (!res.ok || head !== "%PDF-") {
                let detail = `Could not load PDF (${res.status})`;
                try {
                  const parsed = JSON.parse(new TextDecoder().decode(buf)) as {
                    detail?: string;
                  };
                  if (typeof parsed.detail === "string" && parsed.detail.trim()) {
                    detail = parsed.detail.trim();
                  }
                } catch {
                  if (head !== "%PDF-") {
                    detail =
                      "This link did not return a PDF. The host may require a browser login, or the page is HTML with a separate download link.";
                  }
                }
                // Landing HTML / PURL viewers: show the page instead of a missing-PDF card.
                if (head !== "%PDF-" && /^https?:\/\//i.test(pageUrl || "")) {
                  setForceWeb(true);
                  setUploadPdfError(null);
                  setUploadPdfSrc(null);
                  return;
                }
                setUploadPdfError(detail);
                setUploadPdfSrc(null);
                return;
              }
            const fresh = new ArrayBuffer(buf.byteLength);
            new Uint8Array(fresh).set(buf);
            blob = new Blob([fresh], { type: "application/pdf" });
          }
          if (!blob) {
            setUploadPdfError("Could not open PDF");
            setUploadPdfSrc(null);
            return;
          }
          if (uploadObjectUrlRef.current) {
            URL.revokeObjectURL(uploadObjectUrlRef.current);
          }
          const objectUrl = URL.createObjectURL(blob);
          uploadObjectUrlRef.current = objectUrl;
          setUploadPdfSrc(objectUrl);
        } catch (e) {
          if (cancelled) return;
          setUploadPdfError(
            e instanceof Error ? e.message : "Could not open PDF",
          );
          setUploadPdfSrc(null);
        } finally {
          if (!cancelled) setUploadPdfLoading(false);
        }
      })();
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
      if (uploadObjectUrlRef.current) {
        URL.revokeObjectURL(uploadObjectUrlRef.current);
        uploadObjectUrlRef.current = null;
      }
    };
  }, [entry.id, entry.uploadFileId, isPdf, pageUrl]);

  useEffect(() => {
    if (entry.uploadFileId) return;
    if (
      !forceWeb &&
      (libraryEntryIsPdf(entry) ||
        looksLikePdfUrl(entryPageUrl) ||
        looksLikePdfUrl(entry.title))
    ) {
      return;
    }
    if (docsAiHasReadableText(entry.bundle)) return;
    const url = (entryPageUrl || "").trim();
    if (!/^https?:\/\//i.test(url)) return;
    let cancelled = false;
    const t = window.setTimeout(() => {
      setHydrating(true);
      setHydrateError(null);
      void (async () => {
        try {
          const got = await docsAiBundleSources(
            [
              {
                id: entry.id,
                kind: "webpage",
                title: entry.title || "Source",
                pageUrl: url,
                finalUrl: url,
                origin: "url",
              },
            ],
            { bundlePdfs: true },
          );
          if (cancelled) return;
          const next = got.bundles[0];
          if (!next) {
            setHydrateError(got.error || "Could not open this page");
            return;
          }
          const text = docsAiHasReadableText(next);
          const treatAsPdf =
            !text &&
            (extractLooksLikeBinaryPdf(next) || looksLikePdfUrl(next.pageUrl));
          if (text) {
            setHydrated({ bundle: next, treatAsPdf: false });
            return;
          }
          if (treatAsPdf) {
            setHydrated({ bundle: next, treatAsPdf: true });
            return;
          }
          setHydrateError(
            next.error ||
              got.error ||
              "This page has no readable extract yet",
          );
        } catch (e) {
          if (cancelled) return;
          setHydrateError(
            e instanceof Error ? e.message : "Could not open this page",
          );
        } finally {
          if (!cancelled) setHydrating(false);
        }
      })();
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [entry.id, entry.uploadFileId, entry.title, entryPageUrl, forceWeb]);

  const pdfSrc = uploadPdfSrc;
  const showPdfViewer = Boolean(isPdf && (pdfSrc || uploadPdfLoading));
  const waitId =
    !hydrateError &&
    (hydrating || bundle.status === "pending") &&
    !hasText &&
    !showPdfViewer
      ? entry.id
      : null;
  const [timedOutId, setTimedOutId] = useState<string | null>(null);

  useEffect(() => {
    if (!waitId || hydrating) return;
    const t = window.setTimeout(() => setTimedOutId(waitId), 8000);
    return () => window.clearTimeout(t);
  }, [waitId, hydrating]);

  const waitingToOpen =
    hydrating || (Boolean(waitId) && timedOutId !== waitId);

  return (
    <aside className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-white">
      <header className="flex h-9 min-w-0 shrink-0 items-center gap-1 overflow-hidden border-b border-zinc-100 px-2">
        <div className="min-w-0 flex-1 truncate text-[12px] font-semibold text-zinc-800">
          {title}
        </div>
        {waitingToOpen || (showPdfViewer && !pdfSrc && !uploadPdfError) ? (
          <span className="inline-flex shrink-0 items-center gap-1 text-[10px] font-medium text-zinc-500">
            <Loader2 className="size-3 animate-spin" strokeWidth={2} />
            Opening…
          </span>
        ) : null}
        {citeCue ? (
          <span className="shrink-0 text-[10px] font-semibold text-[var(--accent)]">
            {citeCue}
          </span>
        ) : null}
        {onCite && (citeSel?.quote || "").trim().length >= 2 ? (
          <button
            type="button"
            title="Cite highlighted text"
            onMouseDown={(e) => e.preventDefault()}
            onClick={citeHighlight}
            className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-[var(--accent)] hover:bg-[var(--accent-soft)]"
          >
            <Quote className="size-3.5" fill="currentColor" strokeWidth={0} />
          </button>
        ) : null}
        {pageUrl ? (
          <a
            href={pageUrl}
            target="_blank"
            rel="noreferrer"
            title="Open source"
            className="inline-flex size-6 items-center justify-center rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800"
          >
            <ExternalLink className="size-3.5" strokeWidth={2} />
          </a>
        ) : null}
        <button
          type="button"
          title="Close preview"
          onClick={onClose}
          className="inline-flex size-6 items-center justify-center rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800"
        >
          <X className="size-3.5" strokeWidth={2} />
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {showPdfViewer && pdfSrc ? (
          <PdfDocumentViewer
            src={pdfSrc}
            title={title}
            variant="source-ai"
            hideToolbarTitle
            errorFallback={(reason) => (
              <PreviewUnavailable url={pageUrl} reason={reason} />
            )}
            findHotkeysEnabled={false}
            findReveal={findReveal}
            citeUi="host"
            onSelectionChange={setCiteSel}
            onCiteQuote={
              onCite
                ? ({ quote, page }) =>
                    onCite({
                      quote,
                      page,
                      title,
                      url: pageUrl,
                      bundleId: entry.id,
                      sourceId: bundle.sourceId,
                    })
                : undefined
            }
          />
        ) : showPdfViewer && (uploadPdfLoading || !pdfSrc) ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 px-8">
            {uploadPdfError ? (
              <PreviewUnavailable url={pageUrl} reason={uploadPdfError} />
            ) : (
              <>
                <Loader2
                  className="size-4 animate-spin text-zinc-400"
                  strokeWidth={2}
                />
                <p className="text-[12px] text-zinc-500">Opening PDF…</p>
              </>
            )}
          </div>
        ) : hasText ? (
          <DocsAiBundleReader
            key={readerKey}
            bundle={bundle}
            findReveal={findReveal}
            layout="fill"
            addAsLabel="Add as Source"
            addForPdf
            showAdd={false}
            citeUi="host"
            onSelectionChange={(sel) =>
              setCiteSel(sel ? { quote: sel.quote } : null)
            }
            onCite={onCite}
            linkBundleBusy={linkBusy}
            resolveWebpageLinkAction={() => "open-bundle"}
            onOpenLinkPreview={onOpenLinkPreview}
            onAddLinkAsBundle={
              onAddLinkAsSource
                ? async (url) => {
                    setLinkBusy(true);
                    try {
                      await onAddLinkAsSource(url);
                    } finally {
                      setLinkBusy(false);
                    }
                  }
                : undefined
            }
          />
        ) : waitingToOpen ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 px-8">
            <Loader2
              className="size-4 animate-spin text-zinc-400"
              strokeWidth={2}
            />
            <div className="h-3 w-48 animate-pulse rounded bg-zinc-100" />
            <div className="h-3 w-40 animate-pulse rounded bg-zinc-100" />
          </div>
        ) : pageUrl && /^https?:\/\//i.test(pageUrl) ? (
          <iframe
            src={pageUrl}
            title={title}
            className="h-full min-h-0 w-full border-0 bg-white"
            referrerPolicy="no-referrer-when-downgrade"
          />
        ) : (
          <PreviewUnavailable
            url={pageUrl}
            reason={
              hydrateError ||
              (isPdf
                ? "No PDF file is stored for this source"
                : "This page has no readable extract yet")
            }
          />
        )}
      </div>
    </aside>
  );
}

function PreviewUnavailable({
  url,
  reason,
}: {
  url: string | null;
  reason?: string | null;
}) {
  return (
    <div className="flex h-full min-h-0 flex-col items-center justify-center px-8 text-center">
      <p className="max-w-xs text-[13px] font-semibold leading-snug text-zinc-800">
        We&apos;re Having Trouble Opening This Source
      </p>
      {reason ? (
        <p className="mt-2 max-w-sm text-[12px] leading-snug text-zinc-500">
          {reason}
        </p>
      ) : null}
      {url ? (
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          className="mt-2 max-w-xs text-[13px] font-semibold text-zinc-900 underline decoration-zinc-300 underline-offset-4 hover:decoration-zinc-800"
        >
          Go To The Original Source Here
        </a>
      ) : null}
    </div>
  );
}

function docsAiHasReadableText(bundle: {
  blocks?: { type?: string; text?: string }[] | null;
} | null | undefined): boolean {
  const blocks = bundle?.blocks || [];
  return blocks.some(
    (b) => typeof b.text === "string" && b.text.trim().length > 0,
  );
}

function extractLooksLikeBinaryPdf(bundle: {
  status?: string;
  error?: string;
}): boolean {
  const err = (bundle.error || "").toLowerCase();
  if (err.includes("not html") || err.includes("application/pdf")) return true;
  if (err.includes("pdf kept for native viewer")) return true;
  return false;
}
