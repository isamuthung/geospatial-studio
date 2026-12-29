"use client";

import { APP_LIMITS } from "@/lib/app-limits";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FolderOpen, Loader2, Upload, X } from "lucide-react";

import {
  IMAGE_UPLOAD_ACCEPT,
  UPLOAD_ACCEPT,
  detectUploadKind,
  saveProjectUpload,
  type ProjectUploadEntry,
  type ProjectUploadKind,
} from "@/lib/project-uploads";

type Props = {
  open: boolean;
  projectId: string;
  onClose: () => void;
  onUploaded: (entry: ProjectUploadEntry) => void;
  onToast?: (msg: string) => void;
  /**
   * Restrict file kinds. Editor Media uses `["image"]` (no PDF/CSV).
   * Default: PDF, CSV, and images.
   */
  acceptKinds?: ProjectUploadKind[];
  /**
   * When false, caller keeps the file in the library without opening a tab.
   * Default true (workspace Upload button).
   */
  openAsTab?: boolean;
};

export function UploadDialog({
  open,
  projectId,
  onClose,
  onUploaded,
  onToast,
  acceptKinds,
  openAsTab = true,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const limitMb = APP_LIMITS.uploadMb;
  const imagesOnly =
    acceptKinds?.length === 1 && acceptKinds[0] === "image";
  const acceptAttr = imagesOnly ? IMAGE_UPLOAD_ACCEPT : UPLOAD_ACCEPT;

  useEffect(() => {
    if (!open) {
      const id = window.setTimeout(() => {
        dragDepth.current = 0;
        setDragging(false);
        setBusy(false);
        setError(null);
      }, 0);
      return () => window.clearTimeout(id);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const ingest = useCallback(
    async (file: File | null | undefined) => {
      if (!file || busy) return;
      setError(null);
      const kind = detectUploadKind(file);
      if (!kind) {
        setError(
          imagesOnly
            ? "Only PNG, JPEG, WebP, or GIF images are supported"
            : "Only PDF, CSV, Excel, and image files are supported",
        );
        return;
      }
      if (acceptKinds?.length && !acceptKinds.includes(kind)) {
        setError(
          imagesOnly
            ? "Only images can be used for Media — PDF and CSV are not allowed"
            : `This upload type (${kind}) is not allowed here`,
        );
        return;
      }
      setBusy(true);
      try {
        const entry = await saveProjectUpload({
          projectId,
          file,
        });
        onUploaded(entry);
        if (openAsTab) {
          onToast?.(
            kind === "csv"
              ? "Table Opened"
              : kind === "pdf"
                ? "PDF Opened"
                : "Image Opened",
          );
        } else {
          onToast?.(
            kind === "image" ? "Image Added To Uploads" : "File Added To Uploads",
          );
        }
        onClose();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Upload failed");
      } finally {
        setBusy(false);
      }
    },
    [
      busy,
      projectId,
      onUploaded,
      onToast,
      onClose,
      acceptKinds,
      imagesOnly,
      openAsTab,
    ],
  );

  if (!open) return null;

  return createPortal(
    <div
      className={`fixed inset-0 z-[400] flex items-center justify-center p-6 backdrop-blur-md ${
        dragging ? "bg-[var(--accent)]/15" : "bg-zinc-900/25"
      }`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
      onDragEnter={(e) => {
        e.preventDefault();
        dragDepth.current += 1;
        setDragging(true);
      }}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        e.preventDefault();
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (dragDepth.current === 0) setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        dragDepth.current = 0;
        setDragging(false);
        void ingest(e.dataTransfer.files?.[0]);
      }}
    >
      <div
        role="dialog"
        aria-modal
        aria-label={imagesOnly ? "Upload image" : "Upload to project"}
        className={`relative w-full max-w-md overflow-hidden rounded-2xl border bg-white/90 shadow-2xl backdrop-blur-sm ${
          dragging ? "border-[var(--accent)]" : "border-white/80"
        }`}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className="absolute top-3 right-3 z-10 rounded-md p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
          onClick={onClose}
          disabled={busy}
          aria-label="Close"
        >
          <X className="size-3.5" strokeWidth={1.75} />
        </button>

        <div
          className={`px-5 pt-11 pb-5 ${busy ? "pointer-events-none opacity-70" : ""}`}
        >
          <button
            type="button"
            disabled={busy}
            onClick={() => inputRef.current?.click()}
            className={`flex w-full cursor-pointer flex-col items-center justify-center gap-2.5 rounded-xl border-2 border-dashed px-5 py-10 text-center transition-colors ${
              dragging
                ? "border-[var(--accent)] bg-[var(--accent-soft)]/70"
                : "border-zinc-300 bg-white/70 hover:border-zinc-400 hover:bg-white"
            }`}
          >
            {busy ? (
              <Loader2
                className="size-8 animate-spin text-[var(--accent)]"
                strokeWidth={1.75}
              />
            ) : (
              <span
                className={`inline-flex size-11 items-center justify-center rounded-full ${
                  dragging
                    ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "bg-white text-zinc-500 ring-1 ring-zinc-200/90"
                }`}
              >
                {dragging ? (
                  <Upload className="size-5" strokeWidth={1.75} />
                ) : (
                  <FolderOpen className="size-5" strokeWidth={1.75} />
                )}
              </span>
            )}
            <span className="text-[13px] font-semibold tracking-tight text-zinc-800">
              {busy
                ? "Uploading…"
                : dragging
                  ? "Drop the file"
                  : imagesOnly
                    ? "Click or drop an image"
                    : "Click or drop a file"}
            </span>
          </button>

          <div className="mt-3.5 space-y-1 text-center">
            <p className="text-[11px] leading-snug text-zinc-500">
              {imagesOnly
                ? "PNG, JPEG, WebP, or GIF"
                : "A CSV opens as a table. A PDF or image opens in the viewer."}
            </p>
            <p className="text-[11px] text-zinc-500">
              {imagesOnly
                ? `Up to ${limitMb} MB`
                : `It is added to Contents and to Sources, unorganized. Up to ${limitMb} MB.`}
            </p>
          </div>

          <input
            ref={inputRef}
            type="file"
            accept={acceptAttr}
            className="hidden"
            disabled={busy}
            onChange={(e) => {
              void ingest(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </div>

        {error ? (
          <p className="border-t border-red-100 bg-red-50 px-3 py-2 text-center text-[11px] text-red-700">
            {error}
          </p>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
