"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  BookMarked,
  Download,
  FileImage,
  FileSpreadsheet,
  FileText,
  Loader2,
  Quote,
} from "lucide-react";

import { AttributeTablePanel } from "@/components/workspace/AttributeTablePanel";
import {
  formatByteSize,
  getProjectUploadBlob,
  getProjectUploadMeta,
  parseCsvText,
  type ProjectUploadEntry,
  type ProjectUploadKind,
} from "@/lib/project-uploads";
import type { DesignCitation } from "@/lib/design-document";

const PdfDocumentViewer = dynamic(
  () =>
    import("@/components/workspace/PdfDocumentViewer").then(
      (m) => m.PdfDocumentViewer,
    ),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full items-center justify-center gap-2 text-[12px] text-zinc-500">
        <Loader2 className="size-4 animate-spin" strokeWidth={1.75} />
        Opening PDF…
      </div>
    ),
  },
);

type Props = {
  projectId: string;
  uploadFileId: string;
  uploadKind?: ProjectUploadKind;
  uploadFilename?: string;
  onToast?: (msg: string) => void;
  onCiteQuote?: (payload: {
    quote: string;
    page?: number;
    uploadFileId: string;
    filename?: string;
    title?: string;
    bundleId?: string;
    folderId?: string | null;
    quiet?: boolean;
  }) => void;
  /** Sources library row for this upload (Unsorted or a Drive folder). */
  libraryEntryId?: string;
  sourceFolderId?: string | null;
  /** Linked Design tab citations (badge on Open Citations). */
  citations?: DesignCitation[];
  /** Open the standalone Citations workspace tab. */
  onOpenDesignCitations?: () => void;
};

export function UploadWorkspaceTab({
  projectId,
  uploadFileId,
  uploadKind,
  uploadFilename,
  onToast,
  onCiteQuote,
  libraryEntryId,
  sourceFolderId = null,
  citations = [],
  onOpenDesignCitations,
}: Props) {
  const [meta, setMeta] = useState<ProjectUploadEntry | null>(null);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [csvText, setCsvText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [citeSel, setCiteSel] = useState<{
    quote: string;
    page?: number;
  } | null>(null);
  const [citeCue, setCiteCue] = useState<string | null>(null);
  const cueTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (cueTimerRef.current != null) {
        window.clearTimeout(cueTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    let revoked: string | null = null;
    let cancelled = false;

    const id = window.setTimeout(() => {
      setLoading(true);
      setError(null);
      setCsvText(null);
      setBlobUrl(null);

      (async () => {
        const entry =
          getProjectUploadMeta(projectId, uploadFileId) ||
          ({
            id: uploadFileId,
            projectId,
            filename: uploadFilename || "Upload",
            mimeType: "application/octet-stream",
            kind: uploadKind || "pdf",
            byteSize: 0,
            createdAt: new Date().toISOString(),
          } satisfies ProjectUploadEntry);
        if (cancelled) return;
        setMeta(entry);

        const blob = await getProjectUploadBlob(uploadFileId);
        if (cancelled) return;
        if (!blob) {
          setError(
            "This file is no longer available in this browser. Upload it again.",
          );
          setLoading(false);
          return;
        }

        if (entry.kind === "csv") {
          const text = await blob.text();
          if (cancelled) return;
          setCsvText(text);
        } else {
          const url = URL.createObjectURL(blob);
          revoked = url;
          setBlobUrl(url);
        }
        setLoading(false);
      })().catch((e) => {
        if (cancelled) return;
        setError(e instanceof Error ? e.message : "Could not open file");
        setLoading(false);
      });
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(id);
      if (revoked) URL.revokeObjectURL(revoked);
    };
  }, [projectId, uploadFileId, uploadKind, uploadFilename]);

  const kind = meta?.kind || uploadKind || "pdf";
  const title = meta?.filename || uploadFilename || "Upload";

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
    if (!onCiteQuote) return;
    const live = (window.getSelection()?.toString() || "")
      .replace(/\s+/g, " ")
      .trim();
    const quote = live.length >= 2 ? live : (citeSel?.quote || "").trim();
    if (quote.length < 2) {
      flashCiteCue("Highlight text to cite");
      return;
    }
    onCiteQuote({
      quote,
      page: citeSel?.page,
      uploadFileId,
      filename: uploadFilename || meta?.filename,
      title,
      bundleId: libraryEntryId,
      folderId: sourceFolderId,
      quiet: true,
    });
    setCiteSel(null);
    window.getSelection()?.removeAllRanges();
    flashCiteCue("Citation Saved");
  }

  const csvLocalData = useMemo(() => {
    if (csvText == null) return null;
    const parsed = parseCsvText(csvText);
    return {
      fields: parsed.columns,
      rows: parsed.rows as Record<string, unknown>[],
      totalFeatures: parsed.rows.length,
    };
  }, [csvText]);

  async function downloadFile() {
    const blob = await getProjectUploadBlob(uploadFileId);
    if (!blob) {
      onToast?.("File Not Found");
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = title;
    a.click();
    URL.revokeObjectURL(url);
  }

  const openCitationsBtn = onOpenDesignCitations ? (
      <button
        type="button"
        className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[10px] font-medium text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
        title="Open Citations tab"
        onClick={() => onOpenDesignCitations()}
      >
        <BookMarked className="size-3.5" strokeWidth={1.75} />
        Open Citations
        {citations.length ? (
          <span className="tabular-nums text-zinc-400">
            ({citations.length})
          </span>
        ) : null}
      </button>
    ) : null;

  const citeBtn =
    onCiteQuote && (citeSel?.quote || "").trim().length >= 2 ? (
      <button
        type="button"
        title="Cite highlighted text"
        onMouseDown={(e) => e.preventDefault()}
        onClick={citeHighlight}
        className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-[var(--accent)] hover:bg-[var(--accent-soft)]"
      >
        <Quote className="size-3.5" fill="currentColor" strokeWidth={0} />
      </button>
    ) : null;

  const downloadBtn = (
    <button
      type="button"
      className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[10px] font-medium text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
      onClick={() => void downloadFile()}
    >
      <Download className="size-3.5" strokeWidth={1.75} />
      Download
    </button>
  );

  if (!loading && !error && kind === "pdf" && blobUrl) {
    return (
      <div className="relative h-full min-h-0 overflow-hidden">
        <PdfDocumentViewer
          src={blobUrl}
          title={title}
          variant="source-ai"
          leading={
            <>
              <KindIcon kind="pdf" />
              <div className="min-w-0 leading-tight">
                <div className="truncate text-[10px] font-medium text-zinc-900">
                  {title}
                </div>
                <div className="truncate text-[9px] text-zinc-500">
                  PDF
                  {meta?.byteSize ? ` · ${formatByteSize(meta.byteSize)}` : ""}
                </div>
              </div>
            </>
          }
          trailing={
            <div className="flex items-center gap-0.5">
              {citeCue ? (
                <span className="px-1 text-[10px] font-semibold text-[var(--accent)]">
                  {citeCue}
                </span>
              ) : null}
              {citeBtn}
              {openCitationsBtn}
              {downloadBtn}
            </div>
          }
          citeUi="host"
          onSelectionChange={setCiteSel}
        />
      </div>
    );
  }

  if (!loading && !error && kind === "csv" && csvLocalData) {
    return (
      <div className="relative flex h-full min-h-0 flex-col overflow-hidden bg-white">
        <AttributeTablePanel
          open
          projectId={projectId}
          projectLayerId={`upload:${uploadFileId}`}
          title={title}
          placement="tab"
          geometry={{ x: 0, y: 0, w: 920, h: 560 }}
          localData={csvLocalData}
          hidePlacementChrome
          onPlacementChange={() => undefined}
          onGeometryChange={() => undefined}
          onClose={() => undefined}
          onRowSelect={() => undefined}
          onToast={onToast}
        />
        <div className="pointer-events-none absolute top-1.5 right-2 z-20">
          <div className="pointer-events-auto">{downloadBtn}</div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col items-center justify-center gap-3 bg-[#f3f4f6] p-6">
      {loading ? (
        <div className="flex items-center gap-2 text-[12px] text-zinc-500">
          <Loader2 className="size-4 animate-spin" strokeWidth={1.75} />
          Opening…
        </div>
      ) : error ? (
        <div className="max-w-sm rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-center text-[12px] text-amber-900">
          {error}
        </div>
      ) : kind === "image" && blobUrl ? (
        <div className="flex max-h-full max-w-full flex-col items-center gap-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={blobUrl}
            alt={title}
            className="max-h-[min(80vh,720px)] max-w-full object-contain shadow-sm"
          />
          <div className="flex items-center gap-2">
            <KindIcon kind="image" />
            <span className="text-[12px] text-zinc-600">{title}</span>
            {downloadBtn}
          </div>
        </div>
      ) : (
        <div className="flex flex-col items-center gap-2 text-[12px] text-zinc-500">
          <KindIcon kind={kind} />
          <span>{title}</span>
          {downloadBtn}
        </div>
      )}
    </div>
  );
}

function KindIcon({ kind }: { kind: ProjectUploadKind | string }) {
  if (kind === "csv") {
    return <FileSpreadsheet className="size-4 text-emerald-600" strokeWidth={1.75} />;
  }
  if (kind === "image") {
    return <FileImage className="size-4 text-sky-600" strokeWidth={1.75} />;
  }
  return <FileText className="size-4 text-amber-700" strokeWidth={1.75} />;
}
