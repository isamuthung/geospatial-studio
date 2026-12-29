"use client";

import { useMemo } from "react";

import { NorthArrowGlyph } from "@/components/workspace/design/NorthArrowGlyph";
import {
  chromeBoxAlignClass,
  type CreditsOptions,
  type NorthOptions,
  type ScaleOptions,
} from "@/lib/design-map-chrome";
import { fontStack, designFontSizeCssPx } from "@/lib/design-style";
import { chooseScaleBar, type ScaleUnits } from "@/lib/map-scale";
import { useProjectFormat } from "@/components/workspace/ProjectFormatContext";
import type { DesignFontId, DesignMapChromeKind } from "@/lib/design-document";

type Camera = { center: [number, number]; zoom: number } | null | undefined;

type Props = {
  kind: Exclude<DesignMapChromeKind, "legend">;
  variant?: string;
  options?: Record<string, unknown>;
  mapTitle?: string;
  /** Bound map-embed camera — drives live scale. */
  camera?: Camera;
  /** Frame width in design px (scale bar max length). */
  frameWidth?: number;
};

function layoutOf(opts: Record<string, unknown> | undefined) {
  return {
    alignment: (opts?.alignment as "left" | "center" | "right") || "left",
    verticalAlign: (opts?.verticalAlign as "top" | "middle" | "bottom") || "bottom",
    transparent: opts?.transparent !== false,
  };
}

/** North arrow / scale bar / credits — layout + cartographic graphics. */
export function MapChromeRender({
  kind,
  variant,
  options = {},
  mapTitle,
  camera,
  frameWidth = 160,
}: Props) {
  const layout = layoutOf(options);
  const shell = chromeBoxAlignClass(layout.alignment, layout.verticalAlign);
  const pad = layout.transparent ? "p-0.5" : "p-1.5";
  const surface = layout.transparent
    ? "bg-transparent"
    : "rounded border border-zinc-200/90 bg-white/95 shadow-sm";

  return (
    <div className={`${shell} ${pad} ${surface}`}>
      {kind === "north-arrow" ? (
        <NorthPreview opts={options as Partial<NorthOptions>} variant={variant} />
      ) : kind === "scale-bar" ? (
        <ScalePreview
          opts={options as Partial<ScaleOptions>}
          variant={variant}
          camera={camera}
          frameWidth={frameWidth}
          transparent={layout.transparent}
        />
      ) : (
        <CreditsPreview
          opts={options as Partial<CreditsOptions>}
          variant={variant}
          mapTitle={mapTitle}
        />
      )}
    </div>
  );
}

function NorthPreview({
  opts,
  variant,
}: {
  opts: Partial<NorthOptions>;
  variant?: string;
}) {
  const size = Math.min(96, Math.max(24, opts.size ?? 44));
  return (
    <div style={{ width: Math.round(size * 0.72), height: Math.round(size) }}>
      <NorthArrowGlyph variant={variant || "classic"} size={size} />
    </div>
  );
}

function ScalePreview({
  opts,
  variant,
  camera,
  frameWidth,
  transparent,
}: {
  opts: Partial<ScaleOptions>;
  variant?: string;
  camera: Camera;
  frameWidth: number;
  transparent: boolean;
}) {
  const { measurementSystem } = useProjectFormat();
  const units = (opts.units || "auto") as ScaleUnits;
  const style = variant || "bar";

  const scale = useMemo(() => {
    const lat = camera?.center?.[1] ?? 37.5;
    const zoom = camera?.zoom ?? 10;
    const pad = transparent ? 4 : 16;
    const maxBar = Math.max(32, frameWidth - pad);
    return chooseScaleBar(maxBar, lat, zoom, units, measurementSystem);
  }, [camera, frameWidth, units, transparent, measurementSystem]);

  const barW = scale.widthPx;
  const labelCls = "text-[11px] leading-none tracking-wide text-zinc-700";

  if (style === "line") {
    return (
      <div className="flex flex-col gap-0.5" style={{ width: barW }}>
        <div className="relative h-2.5 w-full">
          <div className="absolute top-1/2 right-0 left-0 h-px -translate-y-1/2 bg-zinc-800" />
          <div className="absolute top-0 left-0 h-full w-px bg-zinc-800" />
          <div className="absolute top-0 right-0 h-full w-px bg-zinc-800" />
        </div>
        <div className={`flex justify-between ${labelCls}`}>
          <span>0</span>
          <span>{scale.label}</span>
        </div>
      </div>
    );
  }

  if (style === "hollow") {
    return (
      <div className="flex flex-col gap-0.5" style={{ width: barW }}>
        <div className="h-2 w-full border border-zinc-800 bg-transparent" />
        <div className={`flex justify-between ${labelCls}`}>
          <span>0</span>
          <span>{scale.label}</span>
        </div>
      </div>
    );
  }

  if (style === "dual") {
    return (
      <div className="flex flex-col gap-0.5" style={{ width: barW }}>
        <SegmentedBar width={barW} segments={4} />
        <div className={`flex justify-between ${labelCls}`}>
          <span>0</span>
          <span>{scale.label}</span>
        </div>
        <div className="h-1.5 w-full border border-zinc-700 bg-white" />
        <div className="flex justify-between text-[11px] leading-none text-zinc-600">
          <span>0</span>
          <span>{scale.secondaryLabel}</span>
        </div>
      </div>
    );
  }

  // Classic alternating bar
  return (
    <div className="flex flex-col gap-0.5" style={{ width: barW }}>
      <SegmentedBar width={barW} segments={4} />
      <div className={`flex justify-between ${labelCls}`}>
        <span>0</span>
        <span>{scale.label}</span>
      </div>
    </div>
  );
}

function SegmentedBar({ width, segments }: { width: number; segments: number }) {
  const n = Math.max(2, segments);
  return (
    <div
      className="flex h-2 w-full overflow-hidden border border-zinc-800"
      style={{ width }}
    >
      {Array.from({ length: n }, (_, i) => (
        <div
          key={i}
          className="h-full flex-1"
          style={{ background: i % 2 === 0 ? "#27272a" : "#fafafa" }}
        />
      ))}
    </div>
  );
}

function CreditsPreview({
  opts,
  variant,
  mapTitle,
}: {
  opts: Partial<CreditsOptions>;
  variant?: string;
  mapTitle?: string;
}) {
  const text =
    (opts.text && opts.text.trim()) || "© OpenFreeMap · © OpenStreetMap";
  const stack = fontStack((opts.fontFamily as DesignFontId) || "serif");
  /** Stored as points — convert so inspector Size changes are visible. */
  const sizePx = designFontSizeCssPx(opts.fontSize ?? 8, 8);
  const color = opts.color || "#3f3f46";
  const italic = opts.italic ?? false;
  const bold = opts.bold ?? false;
  const corner = variant === "corner";
  const block = variant === "block";

  return (
    <p
      className={`max-w-full overflow-visible whitespace-normal break-words ${corner ? "text-right" : ""} ${
        block ? "leading-snug" : "leading-tight"
      }`}
      style={{
        fontFamily: stack,
        fontSize: `${sizePx}px`,
        color,
        fontStyle: italic ? "italic" : "normal",
        fontWeight: bold ? 600 : 400,
      }}
      title={mapTitle ? `${text} · ${mapTitle}` : text}
    >
      {text}
    </p>
  );
}
