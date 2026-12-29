"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, BookMarked, Image as ImageIcon, Upload, X } from "lucide-react";

import type { DesignCitation } from "@/lib/design-document";
import { citationHasMedia } from "@/lib/design-citations";
import { CitationMediaThumb } from "@/components/workspace/design/CitationMediaThumb";

type Step = "choose" | "cited";

type Props = {
  open: boolean;
  citations: DesignCitation[];
  onClose: () => void;
  onCitedMedia: (citation: DesignCitation) => void;
  onUploadOwn: () => void;
  onOpenCitations: () => void;
};

function citedMediaList(citations: DesignCitation[]): DesignCitation[] {
  return citations.filter((c) => citationHasMedia(c));
}

/** Centered Add → Media chooser: cited library media or upload / URL / stock. */
export function StorymapAddMediaDialog({
  open,
  citations,
  onClose,
  onCitedMedia,
  onUploadOwn,
  onOpenCitations,
}: Props) {
  const [step, setStep] = useState<Step>("choose");
  const readyRef = useRef(false);

  useEffect(() => {
    if (!open) {
      readyRef.current = false;
      return;
    }
    readyRef.current = false;
    const t = window.setTimeout(() => {
      readyRef.current = true;
    }, 0);
    return () => window.clearTimeout(t);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      e.preventDefault();
      if (!readyRef.current) return;
      if (step === "cited") setStep("choose");
      else onClose();
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, step, onClose]);

  if (!open || typeof document === "undefined") return null;

  const media = citedMediaList(citations);

  return createPortal(
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center bg-black/45 p-4"
      role="presentation"
      onPointerDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (!readyRef.current) return;
        onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="storymap-add-media-title"
        className="flex max-h-[85vh] w-full max-w-md flex-col overflow-hidden rounded-xl border border-teal-200/60 bg-white shadow-2xl"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-teal-100 bg-gradient-to-r from-teal-50 to-white px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            {step === "cited" ? (
              <button
                type="button"
                className="rounded-md p-1 text-zinc-500 hover:bg-teal-50"
                onClick={() => setStep("choose")}
                aria-label="Back"
              >
                <ArrowLeft className="size-4" />
              </button>
            ) : null}
            <h2
              id="storymap-add-media-title"
              className="truncate text-sm font-semibold text-zinc-900"
            >
              {step === "cited" ? "Cited Media" : "Add Media"}
            </h2>
          </div>
          <button
            type="button"
            className="rounded-md p-1 text-zinc-500 hover:bg-teal-50"
            onClick={onClose}
            aria-label="Close"
          >
            <X className="size-4" />
          </button>
        </div>

        {step === "choose" ? (
          <div className="grid grid-cols-2 gap-2 p-3">
            <button
              type="button"
              className="flex cursor-pointer flex-col items-start gap-2 rounded-lg border border-zinc-200 bg-white px-3 py-3 text-left hover:border-teal-300 hover:bg-teal-50/60"
              onClick={() => setStep("cited")}
            >
              <BookMarked
                className="size-4 text-teal-700/80"
                strokeWidth={1.75}
              />
              <span className="text-[12px] font-semibold text-zinc-900">
                Cited Media
              </span>
              <span className="text-[11px] leading-snug text-zinc-500">
                Place a figure from the Citations library, with Credits
              </span>
            </button>
            <button
              type="button"
              className="flex cursor-pointer flex-col items-start gap-2 rounded-lg border border-zinc-200 bg-white px-3 py-3 text-left hover:border-teal-300 hover:bg-teal-50/60"
              onClick={onUploadOwn}
            >
              <Upload className="size-4 text-teal-700/80" strokeWidth={1.75} />
              <span className="text-[12px] font-semibold text-zinc-900">
                Upload your own
              </span>
              <span className="text-[11px] leading-snug text-zinc-500">
                File, URL, or stock — no citation mark
              </span>
            </button>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
              {media.length ? (
                media.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className="mb-1 flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-teal-50/70"
                    onClick={() => onCitedMedia(c)}
                    title="Insert as a Storymap image with caption and Credits link"
                  >
                    <span className="relative h-12 w-16 shrink-0 overflow-hidden rounded border border-zinc-200 bg-zinc-100">
                      <CitationMediaThumb
                        citation={c}
                        className="size-full"
                        imgClassName="size-full object-cover"
                      />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12px] font-medium text-zinc-800">
                        {c.title || "Untitled media"}
                      </span>
                      {c.mediaCaption ? (
                        <span className="mt-0.5 block line-clamp-2 text-[11px] leading-snug text-zinc-500">
                          {c.mediaCaption}
                        </span>
                      ) : null}
                    </span>
                    <span className="shrink-0 text-[11px] font-medium text-teal-800">
                      Insert
                    </span>
                  </button>
                ))
              ) : (
                <div className="px-3 py-6 text-center">
                  <ImageIcon
                    className="mx-auto size-6 text-zinc-300"
                    strokeWidth={1.5}
                  />
                  <p className="mt-2 text-[12px] font-medium text-zinc-700">
                    No cited media yet
                  </p>
                  <p className="mt-1 text-[11px] leading-snug text-zinc-500">
                    Cite a figure in Research AI or Sources, then Insert it
                    here — same as Open Citations.
                  </p>
                </div>
              )}
            </div>
            <div className="border-t border-zinc-100 px-3 py-2">
              <button
                type="button"
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-medium text-teal-800 hover:bg-teal-50"
                onClick={onOpenCitations}
              >
                <BookMarked className="size-3.5" strokeWidth={1.75} />
                Open Citations
              </button>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
