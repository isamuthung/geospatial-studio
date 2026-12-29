"use client";

import { useEffect, useState } from "react";

import type { DesignAssetEmbedBlock } from "@/lib/design-document";
import {
  figureLookFromBlock,
  isFigureEmbed,
  resolveFigureValue,
} from "@/lib/design-figure";
import type { DynamicTextContext } from "@/lib/design-variables";
import { resolveDynamicText } from "@/lib/design-variables";
import type { FeatureCollection } from "@/lib/layer-filter";
import { getProjectUploadBlob } from "@/lib/project-uploads";

/** Shared canvas preview for Figure (stats/variable) and Image (snapshot) embeds. */
export function FigureOrImagePreview({
  block,
  dynamicCtx,
  geojsonByLayer = {},
  boardFigure,
}: {
  block: DesignAssetEmbedBlock;
  dynamicCtx: DynamicTextContext;
  geojsonByLayer?: Record<string, FeatureCollection | undefined>;
  /** When Design links a board FigureBlock, prefer its live derive. */
  boardFigure?: {
    figureDerive?: import("@/lib/design-figure").FigureDerive;
    label?: string;
  } | null;
}) {
  if (isFigureEmbed(block)) {
    const look = figureLookFromBlock(block);
    const liveBlock: DesignAssetEmbedBlock =
      boardFigure?.figureDerive
        ? {
            ...block,
            figureMode: "derived",
            figureDerive: boardFigure.figureDerive,
            variableLabel:
              (block.variableLabel || "").trim() ||
              boardFigure.label ||
              block.variableLabel,
          }
        : block;
    const value = resolveFigureValue(liveBlock, {
      dynamicResolve: (raw) => resolveDynamicText(raw, dynamicCtx),
      geojsonByLayer,
    });
    const label = (liveBlock.variableLabel || "").trim();
    return (
      <div
        className="flex h-full w-full flex-col justify-center px-2 py-1"
        style={{
          opacity: look.opacity,
          textAlign: look.align,
          alignItems:
            look.align === "left"
              ? "flex-start"
              : look.align === "right"
                ? "flex-end"
                : "center",
        }}
      >
        {label ? (
          <p
            className="text-[10px] font-medium tracking-wide uppercase"
            style={{
              color: look.labelColor,
              whiteSpace: look.wrap ? "normal" : "nowrap",
              overflow: look.wrap ? "visible" : "hidden",
              textOverflow: look.wrap ? undefined : "ellipsis",
              maxWidth: "100%",
            }}
          >
            {label}
          </p>
        ) : null}
        <p
          className="leading-tight tracking-tight"
          style={{
            color: look.color,
            fontSize: look.fontSize,
            fontWeight: look.fontWeight,
            whiteSpace: look.wrap ? "normal" : "nowrap",
            overflow: look.wrap ? "visible" : "hidden",
            textOverflow: look.wrap ? undefined : "ellipsis",
            wordBreak: look.wrap ? "break-word" : undefined,
            maxWidth: "100%",
            marginTop: label ? 2 : 0,
          }}
        >
          {value || "—"}
        </p>
      </div>
    );
  }

  if (block.kind === "snapshot") {
    return (
      <ImagePreview
        uploadFileId={block.uploadFileId || null}
        remoteSrc={block.remoteSrc || null}
        objectFit={block.asBackground ? "cover" : "contain"}
      />
    );
  }

  return (
    <div className="text-[10.5px] text-zinc-400">Board asset embed</div>
  );
}

function ImagePreview({
  uploadFileId,
  remoteSrc = null,
  objectFit = "contain",
}: {
  uploadFileId: string | null;
  remoteSrc?: string | null;
  objectFit?: "contain" | "cover";
}) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let revoked: string | null = null;
    let cancelled = false;
    const id = window.setTimeout(() => {
      if (remoteSrc && !uploadFileId) {
        setUrl(remoteSrc);
        return;
      }
      if (!uploadFileId) {
        setUrl(null);
        return;
      }
      (async () => {
        const blob = await getProjectUploadBlob(uploadFileId);
        if (cancelled) return;
        if (!blob) {
          setUrl(remoteSrc || null);
          return;
        }
        const next = URL.createObjectURL(blob);
        revoked = next;
        setUrl(next);
      })();
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
      if (revoked) URL.revokeObjectURL(revoked);
    };
  }, [uploadFileId, remoteSrc]);

  if (!uploadFileId && !remoteSrc) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-1 border border-dashed border-zinc-300 bg-zinc-50/50 px-3 text-center text-[11px] text-zinc-400">
        <span className="font-medium text-zinc-500">Media</span>
        <span>Upload or pick an image</span>
      </div>
    );
  }

  if (!url) {
    return (
      <div className="flex h-full w-full items-center justify-center text-[10px] text-zinc-400">
        Loading image…
      </div>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={url}
      alt=""
      className={`h-full w-full pointer-events-none select-none ${
        objectFit === "cover" ? "object-cover" : "object-contain"
      }`}
      draggable={false}
    />
  );
}
