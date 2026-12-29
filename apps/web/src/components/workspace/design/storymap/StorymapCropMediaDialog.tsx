"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

import { getProjectUploadBlob } from "@/lib/project-uploads";
import {
  clampStorymapMediaCrop,
  type StorymapMediaConfig,
  type StorymapMediaCrop,
} from "@/lib/storymap-document";

type Handle = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw" | "move";

type Props = {
  open: boolean;
  media: StorymapMediaConfig | null | undefined;
  projectId?: string;
  onClose: () => void;
  onApply: (crop: StorymapMediaCrop | null) => void;
};

/**
 * Centered crop overlay for Storymap Media. Drag the edges of the teal
 * window, then Apply — the block shows that window at its cropped ratio.
 */
export function StorymapCropMediaDialog({
  open,
  media,
  projectId,
  onClose,
  onApply,
}: Props) {
  const imgRef = useRef<HTMLImageElement>(null);
  const dragRef = useRef<{
    handle: Handle;
    startX: number;
    startY: number;
    origin: StorymapMediaCrop;
  } | null>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [crop, setCrop] = useState<StorymapMediaCrop>({
    x: 0,
    y: 0,
    w: 1,
    h: 1,
    ratio: 1,
  });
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
      onClose();
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    const existing = media?.crop;
    const t = window.setTimeout(() => {
      setCrop(existing ? { ...existing } : { x: 0, y: 0, w: 1, h: 1, ratio: 1 });
    }, 0);
    return () => window.clearTimeout(t);
  }, [open, media?.crop]);

  useEffect(() => {
    if (!open) {
      const t = window.setTimeout(() => setSrc(null), 0);
      return () => window.clearTimeout(t);
    }
    if (media?.url) {
      const url = media.url;
      const t = window.setTimeout(() => setSrc(url), 0);
      return () => window.clearTimeout(t);
    }
    if (!media?.fileId) {
      const t = window.setTimeout(() => setSrc(null), 0);
      return () => window.clearTimeout(t);
    }
    let revoked: string | null = null;
    let cancelled = false;
    const id = window.setTimeout(() => {
      void (async () => {
        const blob = await getProjectUploadBlob(media.fileId!);
        if (cancelled || !blob) return;
        const next = URL.createObjectURL(blob);
        revoked = next;
        setSrc(next);
      })();
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
      if (revoked) URL.revokeObjectURL(revoked);
    };
  }, [open, media?.url, media?.fileId, projectId]);

  if (!open || typeof document === "undefined") return null;

  function naturalSize(): { w: number; h: number } {
    const img = imgRef.current;
    return { w: img?.naturalWidth || 1, h: img?.naturalHeight || 1 };
  }

  function clientToFrac(clientX: number, clientY: number): { x: number; y: number } {
    const img = imgRef.current;
    if (!img) return { x: 0, y: 0 };
    const box = img.getBoundingClientRect();
    return {
      x: box.width ? Math.min(1, Math.max(0, (clientX - box.left) / box.width)) : 0,
      y: box.height
        ? Math.min(1, Math.max(0, (clientY - box.top) / box.height))
        : 0,
    };
  }

  function nextFromHandle(
    handle: Handle,
    pointer: { x: number; y: number },
    origin: StorymapMediaCrop,
    start: { x: number; y: number },
  ): Partial<StorymapMediaCrop> {
    const o = origin;
    let x = o.x;
    let y = o.y;
    let w = o.w;
    let h = o.h;
    const right = o.x + o.w;
    const bottom = o.y + o.h;
    if (handle === "move") {
      x = o.x + (pointer.x - start.x);
      y = o.y + (pointer.y - start.y);
      x = Math.min(1 - w, Math.max(0, x));
      y = Math.min(1 - h, Math.max(0, y));
      return { x, y, w, h };
    }
    if (handle.includes("w")) {
      x = Math.min(right - 0.05, pointer.x);
      w = right - x;
    }
    if (handle.includes("e")) {
      w = Math.max(0.05, pointer.x - o.x);
    }
    if (handle.includes("n")) {
      y = Math.min(bottom - 0.05, pointer.y);
      h = bottom - y;
    }
    if (handle.includes("s")) {
      h = Math.max(0.05, pointer.y - o.y);
    }
    return { x, y, w, h };
  }

  function onPointerDown(handle: Handle, e: React.PointerEvent) {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = {
      handle,
      startX: e.clientX,
      startY: e.clientY,
      origin: { ...crop },
    };
  }

  function onPointerMove(e: React.PointerEvent) {
    const drag = dragRef.current;
    if (!drag) return;
    const nat = naturalSize();
    const pointer = clientToFrac(e.clientX, e.clientY);
    const start = clientToFrac(drag.startX, drag.startY);
    const patch = nextFromHandle(drag.handle, pointer, drag.origin, start);
    setCrop(clampStorymapMediaCrop(patch, nat.w, nat.h));
  }

  function onPointerUp(e: React.PointerEvent) {
    if (dragRef.current) {
      try {
        (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
      } catch {
        /* already released */
      }
    }
    dragRef.current = null;
  }

  const handles: Exclude<Handle, "move">[] = [
    "n",
    "s",
    "e",
    "w",
    "ne",
    "nw",
    "se",
    "sw",
  ];

  return createPortal(
    <div
      className="fixed inset-0 z-[210] flex items-center justify-center bg-black/50 p-4"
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
        aria-labelledby="storymap-crop-title"
        className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-teal-200/70 bg-white shadow-2xl"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-teal-100 px-4 py-2.5">
          <h2
            id="storymap-crop-title"
            className="text-[12px] font-semibold tracking-wide text-teal-900/80 uppercase"
          >
            Crop Media
          </h2>
          <button
            type="button"
            className="rounded p-1 text-zinc-500 hover:bg-teal-50 hover:text-zinc-800"
            aria-label="Close"
            onClick={onClose}
          >
            <X className="size-4" />
          </button>
        </div>
        <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto bg-zinc-100 p-4 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {src ? (
            <div
              className="relative mx-auto w-full max-w-2xl"
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                ref={imgRef}
                src={src}
                alt=""
                className="pointer-events-none block h-auto w-full select-none rounded-md"
                draggable={false}
              />
              <div
                className="absolute cursor-move border-2 border-teal-400 bg-teal-400/10 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]"
                style={{
                  left: `${crop.x * 100}%`,
                  top: `${crop.y * 100}%`,
                  width: `${crop.w * 100}%`,
                  height: `${crop.h * 100}%`,
                }}
                onPointerDown={(e) => onPointerDown("move", e)}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
              >
                {handles.map((h) => (
                  <span
                    key={h}
                    className={`absolute size-2.5 rounded-sm bg-teal-500 ${handleClass(h)}`}
                    onPointerDown={(e) => onPointerDown(h, e)}
                    onPointerMove={onPointerMove}
                    onPointerUp={onPointerUp}
                    onPointerCancel={onPointerUp}
                  />
                ))}
              </div>
            </div>
          ) : (
            <p className="py-16 text-center text-[12px] text-zinc-500">
              No image to crop.
            </p>
          )}
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-teal-100 px-4 py-2.5">
          <button
            type="button"
            className="rounded-md px-3 py-1.5 text-[12px] text-zinc-600 hover:bg-zinc-100"
            onClick={() => {
              const nat = naturalSize();
              setCrop(
                clampStorymapMediaCrop({ x: 0, y: 0, w: 1, h: 1 }, nat.w, nat.h),
              );
            }}
          >
            Reset
          </button>
          <button
            type="button"
            className="rounded-md px-3 py-1.5 text-[12px] text-zinc-600 hover:bg-zinc-100"
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="button"
            className="rounded-md bg-teal-700 px-3 py-1.5 text-[12px] font-medium text-white hover:bg-teal-800"
            onClick={() => {
              const nat = naturalSize();
              const next = clampStorymapMediaCrop(crop, nat.w, nat.h);
              onApply(
                next.x <= 0.001 &&
                  next.y <= 0.001 &&
                  next.w >= 0.999 &&
                  next.h >= 0.999
                  ? null
                  : next,
              );
            }}
          >
            Apply crop
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function handleClass(h: Handle): string {
  switch (h) {
    case "n":
      return "top-0 left-1/2 -translate-x-1/2 -translate-y-1/2 cursor-n-resize";
    case "s":
      return "bottom-0 left-1/2 -translate-x-1/2 translate-y-1/2 cursor-s-resize";
    case "e":
      return "right-0 top-1/2 translate-x-1/2 -translate-y-1/2 cursor-e-resize";
    case "w":
      return "left-0 top-1/2 -translate-x-1/2 -translate-y-1/2 cursor-w-resize";
    case "ne":
      return "top-0 right-0 translate-x-1/2 -translate-y-1/2 cursor-ne-resize";
    case "nw":
      return "top-0 left-0 -translate-x-1/2 -translate-y-1/2 cursor-nw-resize";
    case "se":
      return "bottom-0 right-0 translate-x-1/2 translate-y-1/2 cursor-se-resize";
    case "sw":
      return "bottom-0 left-0 -translate-x-1/2 translate-y-1/2 cursor-sw-resize";
    default:
      return "";
  }
}
