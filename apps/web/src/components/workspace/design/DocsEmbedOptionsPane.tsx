"use client";

import { useState } from "react";

import {
  DesignInspectorShell,
  type DesignInspectorMode,
} from "@/components/workspace/design/DesignInspectorShell";
import type { DesignBlock, DesignFontId, DesignTextWrap } from "@/lib/design-document";
import {
  DESIGN_DPI,
  DOCS_EMBED_BREAK_WIDTH_RATIO,
  normalizeDocsEmbedFlow,
  suggestDocsEmbedWrapWidth,
} from "@/lib/design-document";
import { DESIGN_FONTS, DESIGN_FONT_SIZE_PRESETS } from "@/lib/design-style";

type Props = {
  block: Extract<
    DesignBlock,
    { type: "map-embed" | "asset-embed" | "map-chrome" }
  >;
  mode: DesignInspectorMode;
  onModeChange: (mode: DesignInspectorMode) => void;
  onClose: () => void;
  onChange: (patch: Record<string, unknown>) => void;
  /** @deprecated Accordion sections removed — kept for call-site compat. */
  initialSection?: "size" | "wrap" | "caption" | "adjust";
  maxWidthPx: number;
};

function pxToIn(px: number) {
  return Math.round((px / DESIGN_DPI) * 100) / 100;
}
function inToPx(inches: number) {
  return Math.round(inches * DESIGN_DPI);
}

export function DocsEmbedOptionsPane({
  block,
  mode,
  onModeChange,
  onClose,
  onChange,
  maxWidthPx,
}: Props) {
  const isLegend = block.type === "map-chrome" && block.chrome === "legend";
  const [lockAspect, setLockAspect] = useState(true);
  const aspectLocked = isLegend || lockAspect;
  const isImage =
    block.type === "asset-embed" && block.kind === "snapshot";
  const isMap = block.type === "map-embed";
  const isChart = block.type === "asset-embed" && block.kind === "chart";
  const isTable = block.type === "asset-embed" && block.kind === "table";

  const title = isMap
    ? "Map Options"
    : isImage
      ? "Image Options"
      : isChart
        ? "Chart Options"
        : isTable
          ? "Table Options"
          : "Object Options";

  const w = block.frame.width || 320;
  const h = block.frame.height || 200;
  const aspect = w / Math.max(1, h);
  const showCaption = block.showCaption !== false;
  const captionFont = (block.captionFontFamily || "arial") as DesignFontId;
  const captionSize = block.captionFontSize ?? 10;
  const flow = normalizeDocsEmbedFlow(block.textWrap);

  function setSize(nextW: number, nextH: number) {
    onChange({
      frame: {
        ...block.frame,
        width: Math.max(80, Math.min(maxWidthPx, Math.round(nextW))),
        height: Math.max(60, Math.round(nextH)),
      },
    });
  }

  return (
    <DesignInspectorShell
      title={title}
      mode={mode}
      onModeChange={onModeChange}
      onClose={onClose}
    >
      <div className="space-y-4 p-3 text-[11px] text-zinc-700">
        <section className="space-y-2">
          <p className="text-[10px] font-semibold tracking-wide text-zinc-500 uppercase">
            Size
          </p>
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-[10px] text-zinc-500">
              Width
              <div className="relative mt-0.5">
                <input
                  type="number"
                  step={0.05}
                  min={0.5}
                  value={pxToIn(w)}
                  onChange={(e) => {
                    const nextW = inToPx(Number(e.target.value) || 1);
                    setSize(nextW, aspectLocked ? nextW / aspect : h);
                  }}
                  className="w-full rounded-md border border-zinc-200 bg-white py-1.5 pr-7 pl-2 text-[11px] outline-none focus:border-zinc-400"
                />
                <span className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-[10px] text-zinc-400">
                  in
                </span>
              </div>
            </label>
            <label className="block text-[10px] text-zinc-500">
              Height
              <div className="relative mt-0.5">
                <input
                  type="number"
                  step={0.05}
                  min={0.4}
                  value={pxToIn(h)}
                  onChange={(e) => {
                    const nextH = inToPx(Number(e.target.value) || 1);
                    setSize(aspectLocked ? nextH * aspect : w, nextH);
                  }}
                  className="w-full rounded-md border border-zinc-200 bg-white py-1.5 pr-7 pl-2 text-[11px] outline-none focus:border-zinc-400"
                />
                <span className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-[10px] text-zinc-400">
                  in
                </span>
              </div>
            </label>
          </div>
          {isLegend ? (
            <p className="text-[10px] leading-snug text-zinc-500">
              Legend size stays proportional — the box hugs the painted legend.
            </p>
          ) : (
          <label className="flex cursor-pointer items-center gap-2 text-[11px] text-zinc-700">
            <input
              type="checkbox"
              checked={lockAspect}
              onChange={(e) => setLockAspect(e.target.checked)}
              className="size-3.5 rounded border-zinc-300 accent-[var(--accent)]"
            />
            Lock aspect ratio
          </label>
          )}
        </section>

        <section className="space-y-2">
          <p className="text-[10px] font-semibold tracking-wide text-zinc-500 uppercase">
            Text flow
          </p>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => onChange({ textWrap: "break" satisfies DesignTextWrap })}
              className={`rounded-md border px-2 py-2 text-left ${
                flow === "break"
                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300"
              }`}
            >
              <span className="block text-[11px] font-semibold">Break</span>
              <span className="mt-0.5 block text-[9px] leading-snug opacity-80">
                Text above and below only — drag to position
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                const patch: Record<string, unknown> = {
                  textWrap: "wrap" satisfies DesignTextWrap,
                };
                // Wide Break-sized embeds leave no side column — auto-narrow for Wrap.
                if (w >= maxWidthPx * DOCS_EMBED_BREAK_WIDTH_RATIO) {
                  const nextW = Math.min(
                    maxWidthPx,
                    suggestDocsEmbedWrapWidth(maxWidthPx),
                  );
                  const scale = nextW / Math.max(1, w);
                  patch.frame = {
                    ...block.frame,
                    width: nextW,
                    height: Math.max(60, Math.round(h * scale)),
                  };
                }
                onChange(patch);
              }}
              className={`rounded-md border px-2 py-2 text-left ${
                flow === "wrap"
                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300"
              }`}
            >
              <span className="block text-[11px] font-semibold">Wrap</span>
              <span className="mt-0.5 block text-[9px] leading-snug opacity-80">
                Text flows around — drag left or right
              </span>
            </button>
          </div>
        </section>

        <section className="space-y-2">
          <p className="text-[10px] font-semibold tracking-wide text-zinc-500 uppercase">
            Caption
          </p>
          <label className="flex cursor-pointer items-center gap-2 text-[11px] text-zinc-700">
            <input
              type="checkbox"
              checked={showCaption}
              onChange={(e) => onChange({ showCaption: e.target.checked })}
              className="size-3.5 rounded border-zinc-300 accent-[var(--accent)]"
            />
            Show caption
          </label>
          {showCaption ? (
            <div className="space-y-2">
              <label className="block text-[10px] text-zinc-500">
                Caption text
                <input
                  type="text"
                  value={block.caption || ""}
                  placeholder={
                    isMap
                      ? "Map title"
                      : isChart
                        ? "Chart"
                        : isTable
                          ? "Table"
                          : "Caption"
                  }
                  onChange={(e) => onChange({ caption: e.target.value })}
                  className="mt-0.5 w-full rounded-md border border-zinc-200 bg-white px-2 py-1.5 text-[11px] outline-none focus:border-zinc-400"
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="block text-[10px] text-zinc-500">
                  Font
                  <select
                    value={captionFont}
                    onChange={(e) =>
                      onChange({
                        captionFontFamily: e.target.value as DesignFontId,
                      })
                    }
                    className="mt-0.5 w-full rounded-md border border-zinc-200 bg-white px-2 py-1.5 text-[11px] outline-none"
                    style={{
                      fontFamily:
                        DESIGN_FONTS.find((f) => f.id === captionFont)?.stack ||
                        undefined,
                    }}
                  >
                    {DESIGN_FONTS.map((f) => (
                      <option
                        key={f.id}
                        value={f.id}
                        style={{ fontFamily: f.stack }}
                      >
                        {f.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-[10px] text-zinc-500">
                  Size
                  <select
                    value={captionSize}
                    onChange={(e) =>
                      onChange({ captionFontSize: Number(e.target.value) })
                    }
                    className="mt-0.5 w-full rounded-md border border-zinc-200 bg-white px-2 py-1.5 text-[11px] outline-none"
                  >
                    {DESIGN_FONT_SIZE_PRESETS.map((n) => (
                      <option key={n} value={n}>
                        {n} pt
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex cursor-pointer items-center gap-2 text-[11px] text-zinc-700">
                  <input
                    type="checkbox"
                    checked={block.captionItalic !== false}
                    onChange={(e) =>
                      onChange({ captionItalic: e.target.checked })
                    }
                    className="size-3.5 rounded border-zinc-300 accent-[var(--accent)]"
                  />
                  Italic
                </label>
                <label className="flex items-center gap-1.5 text-[10px] text-zinc-500">
                  Color
                  <input
                    type="color"
                    value={block.captionColor || "#71717a"}
                    onChange={(e) => onChange({ captionColor: e.target.value })}
                    className="h-6 w-8 cursor-pointer rounded border border-zinc-200 bg-white p-0.5"
                    title="Caption color"
                  />
                </label>
              </div>
            </div>
          ) : null}
        </section>

        {isImage ? (
          <p className="text-[10px] leading-snug text-zinc-400">
            Drag to place anywhere; text flows around. Resize with the corner
            grips. Double-click for options.
          </p>
        ) : (
          <p className="text-[10px] leading-snug text-zinc-400">
            Drag to place · ↑↓ reorder · resize corners · double-click or Options
            for caption/size. New embeds break text at the caret.
          </p>
        )}
      </div>
    </DesignInspectorShell>
  );
}
