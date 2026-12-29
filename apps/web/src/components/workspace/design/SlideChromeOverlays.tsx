"use client";

import { useEffect, useState, type CSSProperties } from "react";

import type {
  DesignShapeBlock,
  DesignSlide,
  DesignSlideLogoCorner,
} from "@/lib/design-document";
import { getProjectUploadBlob } from "@/lib/project-uploads";

/** Resolve a project upload to an object URL; revokes on change/unmount. */
export function useUploadObjectUrl(
  uploadFileId: string | null | undefined,
): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let revoked: string | null = null;
    let cancelled = false;
    const id = window.setTimeout(() => {
      if (!uploadFileId) {
        setUrl(null);
        return;
      }
      (async () => {
        const blob = await getProjectUploadBlob(uploadFileId);
        if (cancelled) return;
        if (!blob) {
          setUrl(null);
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
  }, [uploadFileId]);
  return url;
}

function logoStyle(
  corner: DesignSlideLogoCorner,
  margin: number,
  width: number,
): CSSProperties {
  const base: CSSProperties = {
    position: "absolute",
    width,
    height: "auto",
    maxHeight: "30%",
    objectFit: "contain",
    pointerEvents: "none",
    zIndex: 40,
  };
  if (corner === "tl") return { ...base, top: margin, left: margin };
  if (corner === "tr") return { ...base, top: margin, right: margin };
  if (corner === "bl") return { ...base, bottom: margin, left: margin };
  return { ...base, bottom: margin, right: margin };
}

/** Non-interactive slide chrome: background image, banner, corner logo. */
export function SlideChromeOverlays({
  slide,
  pageW,
  pageH,
  layer = "all",
}: {
  slide: DesignSlide | null | undefined;
  pageW: number;
  pageH: number;
  /** background = image only; foreground = banner + logo; all = everything */
  layer?: "background" | "foreground" | "all";
}) {
  const bgUrl = useUploadObjectUrl(
    layer === "foreground" ? null : slide?.backgroundImage,
  );
  const logoUrl = useUploadObjectUrl(
    layer === "background" ? null : slide?.logo?.uploadFileId,
  );
  const bannerUrl = useUploadObjectUrl(
    layer === "background" ? null : slide?.banner?.uploadFileId,
  );

  if (!slide) return null;

  const showBg = layer === "all" || layer === "background";
  const showFg = layer === "all" || layer === "foreground";

  return (
    <>
      {showBg && bgUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={bgUrl}
          alt=""
          className="pointer-events-none absolute inset-0 z-0 object-cover"
          style={{ width: pageW, height: pageH }}
          draggable={false}
        />
      ) : null}

      {showFg && slide.banner ? (
        <div
          className="pointer-events-none absolute right-0 left-0 z-[60]"
          style={{
            top: slide.banner.position === "top" ? 0 : undefined,
            bottom: slide.banner.position === "bottom" ? 0 : undefined,
            height: slide.banner.height,
            background: slide.banner.color || "#7c6bc7",
            opacity: slide.banner.opacity ?? 1,
            overflow: "hidden",
          }}
        >
          {bannerUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={bannerUrl}
              alt=""
              className="h-full w-full object-cover"
              draggable={false}
            />
          ) : null}
        </div>
      ) : null}

      {showFg && slide.logo && logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={logoUrl}
          alt=""
          style={{
            ...logoStyle(
              slide.logo.corner,
              slide.logo.margin,
              slide.logo.width,
            ),
            opacity: slide.logo.opacity ?? 1,
            zIndex: 61,
          }}
          draggable={false}
        />
      ) : null}
    </>
  );
}

export function ShapeBlockPreview({ block }: { block: DesignShapeBlock }) {
  const opacity = block.opacity ?? 1;
  const stroke = block.stroke || "#7c6bc7";
  const strokeWidth = block.strokeWidth ?? 1.5;
  const fill = block.fill || "#c4b5fd";
  const w = Math.max(1, block.frame.width);
  const h = Math.max(1, block.frame.height);
  const label = (block.label || "").trim();
  const labelNode = label ? (
    <div
      className="pointer-events-none absolute inset-0 flex items-center px-2"
      style={{
        justifyContent:
          block.labelAlign === "left"
            ? "flex-start"
            : block.labelAlign === "right"
              ? "flex-end"
              : "center",
        color: block.labelColor || "#18181b",
        fontSize: block.labelFontSize ?? 14,
        fontWeight: block.labelFontWeight ?? 600,
        textAlign: block.labelAlign || "center",
        lineHeight: 1.2,
        wordBreak: "break-word",
      }}
    >
      <span className="max-w-full">{label}</span>
    </div>
  ) : null;

  if (block.shape === "line") {
    return (
      <svg
        width="100%"
        height="100%"
        viewBox={`0 0 ${w} ${h}`}
        className="block"
        style={{ opacity }}
      >
        <line
          x1={2}
          y1={h / 2}
          x2={w - 2}
          y2={h / 2}
          stroke={stroke}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
        />
      </svg>
    );
  }

  if (block.shape === "ellipse") {
    return (
      <div className="relative h-full w-full" style={{ opacity }}>
        <svg
          width="100%"
          height="100%"
          viewBox={`0 0 ${w} ${h}`}
          className="block absolute inset-0"
        >
          <ellipse
            cx={w / 2}
            cy={h / 2}
            rx={Math.max(1, w / 2 - strokeWidth)}
            ry={Math.max(1, h / 2 - strokeWidth)}
            fill={fill}
            stroke={stroke}
            strokeWidth={strokeWidth}
          />
        </svg>
        {labelNode}
      </div>
    );
  }

  if (block.shape === "triangle") {
    const pad = strokeWidth;
    const points = `${w / 2},${pad} ${w - pad},${h - pad} ${pad},${h - pad}`;
    return (
      <div className="relative h-full w-full" style={{ opacity }}>
        <svg
          width="100%"
          height="100%"
          viewBox={`0 0 ${w} ${h}`}
          className="block absolute inset-0"
        >
          <polygon
            points={points}
            fill={fill}
            stroke={stroke}
            strokeWidth={strokeWidth}
            strokeLinejoin="round"
          />
        </svg>
        {labelNode}
      </div>
    );
  }

  const r = Math.min(block.cornerRadius ?? 0, Math.min(w, h) / 2);
  return (
    <div
      className="relative h-full w-full"
      style={{
        opacity,
        background: fill,
        border: `${strokeWidth}px solid ${stroke}`,
        borderRadius: r,
        boxSizing: "border-box",
      }}
    >
      {labelNode}
    </div>
  );
}
