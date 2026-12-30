"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import type { MapOverlay } from "@/components/workspace/WorkspaceMapView";
import type { LegendOptions } from "@/lib/design-map-chrome";
import { chromeBoxAlignClass } from "@/lib/design-map-chrome";
import { fontStack } from "@/lib/design-style";
import { useLatestRef } from "@/lib/use-latest-ref";
import { SizeLegendRows } from "@/components/map/SizeLegendRows";
import {
  buildMapLegendEntry,
  buildRasterMapLegendEntry,
  buildRasterRampLegend,
  legendFromRasterPalette,
  type MapLegendEntry,
} from "@/lib/map-legend";
import { defaultLayerStyle } from "@/lib/symbology-schema";
import { stackFromMap } from "@/lib/workspace-actions";
import type { MapBlock } from "@/lib/workspace-board";

type Props = {
  mapBlock?: MapBlock | null;
  mapTitle?: string;
  variant?: string;
  options?: Partial<LegendOptions>;
  overlays?: MapOverlay[];
  /** Storymap insertion overlay; unset uses the map card stack. */
  visibleLayerIds?: string[] | null;
  fieldAliasesByLayer?: Record<string, Record<string, string>>;
  useFieldAlias?: boolean;
  /**
   * Uniformly scale the legend to fill its frame. The selection box then
   * hugs the painted legend — resize changes size, not empty margin.
   */
  scaleToFrame?: boolean;
  /** Frame pages grow the legend to its text instead of shrinking the type. */
  hugGrow?: boolean;
  onVisualSize?: (width: number, height: number) => void;
  projectId?: string;
};

function LegendFrameFit({
  enabled,
  onVisualSize,
  minScale = 0,
  children,
}: {
  enabled?: boolean;
  onVisualSize?: (width: number, height: number) => void;
  minScale?: number;
  children: ReactNode;
}) {
  const outerRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const onVisualSizeRef = useLatestRef(onVisualSize);

  useEffect(() => {
    if (!enabled) return;
    const outer = outerRef.current;
    const inner = innerRef.current;
    if (!outer || !inner) return;
    let timer = 0;
    const update = () => {
      const ow = outer.clientWidth;
      const oh = outer.clientHeight;
      const iw = inner.offsetWidth;
      const ih = inner.offsetHeight;
      if (iw < 2 || ih < 2 || ow < 2 || oh < 2) return;
      const next = Math.min(ow / iw, oh / ih);
      const fitted = Number.isFinite(next) && next > 0 ? Math.min(1, next) : 1;
      const safe = Math.max(minScale, fitted);
      if (minScale >= 1) {
        const fits = ih * safe <= oh + 2 && iw * safe <= ow + 2;
        outer.setAttribute("data-design-legend-fit", fits ? "1" : "0");
      } else {
        outer.removeAttribute("data-design-legend-fit");
      }
      window.setTimeout(() => {
        setScale(safe);
        onVisualSizeRef.current?.(Math.ceil(iw * safe), Math.ceil(ih * safe));
      }, 0);
    };
    const ro = new ResizeObserver(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(update, 0);
    });
    ro.observe(outer);
    ro.observe(inner);
    timer = window.setTimeout(update, 0);
    return () => {
      ro.disconnect();
      window.clearTimeout(timer);
    };
  }, [enabled, minScale, onVisualSizeRef]);

  if (!enabled) return children;
  return (
    <div ref={outerRef} className="h-full w-full overflow-hidden">
      <div
        ref={innerRef}
        className="w-max"
        style={{
          transform: `scale(${scale})`,
          transformOrigin: "top left",
        }}
      >
        {children}
      </div>
    </div>
  );
}

/** The map's layers, top one first, whatever order they were loaded in. */
function overlaysForMap(
  mapBlock: MapBlock | null | undefined,
  overlays: MapOverlay[],
  visibleLayerIds?: string[] | null,
): MapOverlay[] {
  const found = overlaysOnMap(mapBlock, overlays, visibleLayerIds);
  const order = new Map(
    (mapBlock ? stackFromMap(mapBlock) : []).map(
      (s, i) => [s.projectLayerId, i] as const,
    ),
  );
  const at = (o: MapOverlay) => order.get(o.projectLayerId || "") ?? order.size;
  return [...found].sort((a, b) => at(a) - at(b));
}

function overlaysOnMap(
  mapBlock: MapBlock | null | undefined,
  overlays: MapOverlay[],
  visibleLayerIds?: string[] | null,
): MapOverlay[] {
  const stackVis = mapBlock
    ? new Set(
        visibleLayerIds != null
          ? visibleLayerIds
          : stackFromMap(mapBlock)
              .filter((s) => s.visible !== false)
              .map((s) => s.projectLayerId),
      )
    : null;
  const visible = overlays.filter((o) => {
    if (o.kind === "markers") return false;
    if (stackVis && o.projectLayerId) {
      return stackVis.has(o.projectLayerId);
    }
    return o.visible !== false;
  });
  if (!mapBlock) return visible;
  const tagged = visible.filter((o) => o.mapBlockId === mapBlock.id);
  if (tagged.length) return tagged;
  const anyTagged = visible.some((o) => o.mapBlockId);
  const ids = new Set(
    stackFromMap(mapBlock).map((s) => s.projectLayerId).filter(Boolean),
  );
  if (!ids.size) return anyTagged ? [] : visible;
  const untagged = visible.filter(
    (o) =>
      !o.mapBlockId && o.projectLayerId && ids.has(o.projectLayerId),
  );
  if (untagged.length) return untagged;
  if (anyTagged) return [];
  const filtered = visible.filter(
    (o) => o.projectLayerId && ids.has(o.projectLayerId),
  );
  return filtered.length ? filtered : [];
}

function layerDisplayTitle(
  ov: MapOverlay,
  mapBlock: MapBlock | null | undefined,
  overrides?: Record<string, string>,
): string {
  const id = ov.projectLayerId || "";
  const override = id && overrides?.[id]?.trim();
  if (override) return override;
  if (ov.title?.trim()) return ov.title.trim();
  if (id && mapBlock) {
    const stackTitle = stackFromMap(mapBlock).find(
      (s) => s.projectLayerId === id,
    )?.title;
    if (stackTitle?.trim()) return stackTitle.trim();
  }
  return id || "Layer";
}

/** Two-way color key. The X field grows to the right and the Y field grows upward. */
function BivariateKey({
  data,
  cell,
  fontSize,
  showAxes,
  showLowHigh,
}: {
  data: Extract<MapLegendEntry, { kind: "bivariate" }>;
  cell: number;
  fontSize: number;
  showAxes: boolean;
  showLowHigh: boolean;
}) {
  const word = showLowHigh ? "Higher " : "";
  return (
    <div className="flex items-stretch gap-2">
      <div
        className="grid shrink-0 gap-px"
        style={{
          gridTemplateColumns: `repeat(${data.classesX}, ${cell}px)`,
          gridTemplateRows: `repeat(${data.classesY}, ${cell}px)`,
        }}
      >
        {Array.from({ length: data.classesY }, (_, row) =>
          Array.from({ length: data.classesX }, (_, xi) => (
            <div
              key={`${xi}-${row}`}
              style={{
                width: cell,
                height: cell,
                background:
                  data.colors[(data.classesY - 1 - row) * data.classesX + xi] ||
                  "#ccc",
              }}
            />
          )),
        )}
      </div>
      {showAxes ? (
        <div
          className="flex min-w-0 flex-col justify-between leading-tight text-zinc-600"
          style={{ fontSize }}
        >
          <span>{`↑ ${word}${axisLabel(data.fieldY, showLowHigh)}`}</span>
          <span>{`→ ${word}${axisLabel(data.fieldX, showLowHigh)}`}</span>
        </div>
      ) : null}
    </div>
  );
}

/** "Pollution burden" reads "Higher pollution burden"; field codes keep their case. */
function axisLabel(name: string, lower: boolean): string {
  return lower && /^[A-Z][a-z]+( |$)/.test(name)
    ? name[0]!.toLowerCase() + name.slice(1)
    : name;
}

function entriesFromOverlays(
  overlays: MapOverlay[],
  mapBlock: MapBlock | null | undefined,
  opts: {
    preferBivariate: boolean;
    legendScope: "combined" | "layer";
    layerId?: string;
    layerTitleOverrides?: Record<string, string>;
    fieldAliasesByLayer?: Record<string, Record<string, string>>;
    useFieldAlias?: boolean;
  },
): MapLegendEntry[] {
  let scoped = overlays;
  if (opts.legendScope === "layer") {
    const id = opts.layerId;
    if (!id) return [];
    scoped = overlays.filter((o) => o.projectLayerId === id);
  }

  const out: MapLegendEntry[] = [];
  for (const ov of scoped) {
    if (ov.kind === "raster" && ov.projectLayerId) {
      const layerTitle = layerDisplayTitle(ov, mapBlock, opts.layerTitleOverrides);
      const rampLegend = buildRasterRampLegend({
        layerId: ov.projectLayerId,
        layerTitle,
        ramp: mapBlock?.rasterRamp?.[ov.projectLayerId],
      });
      if (rampLegend) {
        out.push(rampLegend);
        continue;
      }
      const rasterLegend = buildRasterMapLegendEntry({
        layerId: ov.projectLayerId,
        layerTitle,
        lineage: ov.lineage,
      });
      if (rasterLegend && !rasterLegend.legendHidden) {
        out.push(rasterLegend);
        continue;
      }
    }
    if (!ov.projectLayerId || !ov.style) continue;
    const mode = ov.style.renderMode || ov.style.mode;
    // Prefer classified legends; include simple only when single-layer scope.
    if (
      opts.legendScope === "combined" &&
      mode !== "graduated" &&
      mode !== "categorical" &&
      mode !== "bivariate"
    ) {
      continue;
    }
    if (opts.preferBivariate === false && mode === "bivariate") {
      // Still include as list-style summary via builder when not preferring matrix-only path.
    }
    const built = buildMapLegendEntry({
      layerId: ov.projectLayerId,
      layerTitle: layerDisplayTitle(ov, mapBlock, opts.layerTitleOverrides),
      style: ov.style,
      features: ov.data?.features || [],
      fieldAliases: opts.fieldAliasesByLayer?.[ov.projectLayerId],
      useFieldAlias: opts.useFieldAlias,
    });
    if (!built || built.legendHidden) continue;
    out.push(built);
  }

  if (!out.length && opts.legendScope === "combined") {
    // Fallback: simple swatches for remaining visible layers.
    for (const ov of scoped) {
      if (!ov.projectLayerId) continue;
      const built = buildMapLegendEntry({
        layerId: ov.projectLayerId,
        layerTitle: layerDisplayTitle(ov, mapBlock, opts.layerTitleOverrides),
        style:
          ov.style ||
          (() => {
            const base = defaultLayerStyle("fill");
            return {
              ...base,
              simple: {
                ...base.simple,
                fillColor: ov.color || base.simple.fillColor,
              },
            };
          })(),
        features: ov.data?.features || [],
        fieldAliases: opts.fieldAliasesByLayer?.[ov.projectLayerId],
        useFieldAlias: opts.useFieldAlias,
      });
      if (built && !built.legendHidden) out.push(built);
    }
  }

  return out;
}

function isSimpleLayerRow(section: MapLegendEntry): boolean {
  return (
    section.kind === "list" &&
    section.items.length === 1 &&
    !section.sizes &&
    section.items[0]?.label === section.layerTitle
  );
}
export function DesignLegendPreview({
  mapBlock,
  mapTitle,
  variant = "stacked",
  options = {},
  overlays = [],
  visibleLayerIds,
  fieldAliasesByLayer,
  useFieldAlias = true,
  scaleToFrame = false,
  hugGrow = false,
  onVisualSize,
  projectId,
}: Props) {
  const opts: Partial<LegendOptions> = options;
  const textAlign =
    opts.alignment === "center"
      ? "items-center text-center"
      : opts.alignment === "right"
        ? "items-end text-right"
        : "items-start text-left";
  const boxAlign = chromeBoxAlignClass(
    opts.alignment ?? "left",
    opts.verticalAlign ?? "top",
    !scaleToFrame,
  );
  const contentSize = Math.min(28, Math.max(hugGrow ? 13 : 8, opts.contentSize ?? 11));
  const legendType = Math.max(hugGrow ? 12 : 8, contentSize - 1);
  const showTitle = opts.showTitle === true;
  const showAxes = opts.showAxes !== false;
  const showLowHigh = opts.showLowHigh !== false;
  const cell = Math.min(72, Math.max(8, opts.cellSize ?? 14));
  const preferBivariate = opts.preferBivariate !== false;
  const transparent = opts.transparent === true;
  const legendScope = opts.legendScope === "layer" ? "layer" : "combined";
  const showLayerTitles =
    legendScope === "combined" && opts.showLayerTitles !== false;

  const catalogEntries = useMemo(() => {
    const scoped = overlaysForMap(mapBlock, overlays, visibleLayerIds);
    return entriesFromOverlays(scoped, mapBlock, {
      preferBivariate,
      legendScope,
      layerId: opts.layerId,
      layerTitleOverrides: opts.layerTitleOverrides,
      fieldAliasesByLayer,
      useFieldAlias,
    });
  }, [
    mapBlock,
    overlays,
    visibleLayerIds,
    preferBivariate,
    legendScope,
    opts.layerId,
    opts.layerTitleOverrides,
    fieldAliasesByLayer,
    useFieldAlias,
  ]);
  const [paletteEntries, setPaletteEntries] = useState<MapLegendEntry[]>([]);
  const [legendFetch, setLegendFetch] = useState<{
    key: string;
    status: "ready" | "failed";
  } | null>(null);
  const rasterKey = useMemo(() => {
    if (catalogEntries.length || !projectId) return "";
    // A stored terrain ramp has no catalog legend. Sampled cells still supply
    // the labeled gradient, so those layers stay in this key.
    return overlaysForMap(mapBlock, overlays, visibleLayerIds)
      .filter((ov) => ov.kind === "raster" && ov.projectLayerId)
      .map(
        (ov) =>
          `${ov.projectLayerId}:${layerDisplayTitle(ov, mapBlock, opts.layerTitleOverrides)}`,
      )
      .join("|");
  }, [
    catalogEntries.length,
    projectId,
    mapBlock,
    overlays,
    visibleLayerIds,
    opts.layerTitleOverrides,
  ]);
  const legendStatus: "loading" | "ready" | "failed" = !rasterKey
    ? "ready"
    : legendFetch?.key === rasterKey
      ? legendFetch.status
      : "loading";

  useEffect(() => {
    if (!rasterKey || !projectId) return;
    let cancelled = false;
    const timers: number[] = [];
    const parts = rasterKey.split("|").filter(Boolean);
    async function loadPart(part: string): Promise<MapLegendEntry | null> {
      const splitAt = part.indexOf(":");
      const layerId = part.slice(0, splitAt);
      const title = part.slice(splitAt + 1) || "Layer";
      let lastError: unknown = null;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          const res = await fetch(
            `/api/projects/${projectId}/layers/${layerId}/raster-colors`,
          );
          if (!res.ok) throw new Error(String(res.status));
          const data = (await res.json()) as {
            palette?: { color?: string; value?: string }[];
          };
          const palette = data.palette || [];
          const entry = legendFromRasterPalette({
            layerId,
            layerTitle: title,
            palette,
          });
          if (!entry && palette.length > 0) {
            throw new Error("legend");
          }
          return entry;
        } catch (err) {
          lastError = err;
        }
      }
      throw lastError instanceof Error ? lastError : new Error("legend");
    }
    void Promise.all(
      parts.map((part) =>
        loadPart(part).then(
          (entry) => entry,
          () => "failed" as const,
        ),
      ),
    ).then((rows) => {
      const failed = rows.some((row) => row === "failed");
      const next: MapLegendEntry[] = [];
      for (const row of rows) if (row && row !== "failed") next.push(row);
      const timer = window.setTimeout(() => {
        if (cancelled) return;
        setPaletteEntries(next);
        setLegendFetch({ key: rasterKey, status: failed ? "failed" : "ready" });
      }, 0);
      timers.push(timer);
    });
    return () => {
      cancelled = true;
      for (const timer of timers) window.clearTimeout(timer);
    };
  }, [rasterKey, projectId]);

  const entries = catalogEntries.length ? catalogEntries : paletteEntries;

  const primary = entries[0] || null;
  const title =
    (opts.title && opts.title.trim()) ||
    (legendScope === "layer"
      ? primary?.title || primary?.layerTitle
      : null) ||
    (mapTitle ? `Legend · ${mapTitle}` : "Legend");

  const boxed =
    !transparent &&
    (variant === "boxed" || variant === "compact" || variant === "stacked");
  const horizontal = variant === "horizontal";
  const compact = variant === "compact";

  const surface = transparent
    ? "bg-transparent p-0.5"
    : boxed
      ? "rounded border border-zinc-200 bg-white/95 p-2 shadow-sm"
      : "bg-transparent p-1";

  // Single bivariate matrix when preferring bivariate and exactly one bivariate entry
  // (or layer scope pointing at bivariate).
  const bivariateOnly =
    preferBivariate &&
    entries.length === 1 &&
    entries[0]?.kind === "bivariate"
      ? entries[0]
      : preferBivariate &&
          legendScope === "layer" &&
          primary?.kind === "bivariate"
        ? primary
        : null;

  if (bivariateOnly) {
    const data = bivariateOnly;
    return (
      <div className="h-full w-full min-h-0 min-w-0" data-design-legend-status={legendStatus}>
      <LegendFrameFit enabled={scaleToFrame} minScale={hugGrow ? 1 : 0} onVisualSize={onVisualSize}>
      <div className={`${boxAlign}`}>
        <div
          className={`flex flex-col overflow-hidden ${textAlign} ${surface}`}
          style={{ fontSize: contentSize }}
        >
          {showTitle ? (
            <p
              className="mb-1.5 w-full whitespace-normal break-words font-semibold text-zinc-700"
              style={{ fontSize: Math.max(8, contentSize - 1) }}
              title={title}
            >
              {title}
            </p>
          ) : null}
          <BivariateKey
            data={data}
            cell={cell}
            fontSize={Math.max(8, contentSize - 1)}
            showAxes={showAxes}
            showLowHigh={showLowHigh}
          />
        </div>
      </div>
      </LegendFrameFit>
      </div>
    );
  }

  const sections = entries.length
    ? entries
    : null;

  if (!sections) {
    // Fill the authored legend frame — do not scale or hug empty copy.
    return (
      <div
        className={`flex h-full w-full min-h-0 min-w-0 items-center justify-center overflow-hidden ${surface}`}
        style={{ fontSize: contentSize }}
        data-design-legend-status={legendStatus}
      >
        <p
          className="px-1.5 text-center leading-snug text-zinc-400"
          style={{ fontSize: Math.max(8, contentSize - 1) }}
        >
          The legend appears once the layers load.
        </p>
      </div>
    );
  }

  return (
    <div className="h-full w-full min-h-0 min-w-0" data-design-legend-status={legendStatus}>
    <LegendFrameFit enabled={scaleToFrame} minScale={hugGrow ? 1 : 0} onVisualSize={onVisualSize}>
    <div className={`${boxAlign}`}>
      <div
        className={`flex flex-col overflow-hidden ${textAlign} ${surface}`}
        style={{
          fontSize: legendType,
          fontFamily: fontStack("sans"),
          maxWidth: hugGrow ? 300 : undefined,
        }}
      >
        {showTitle ? (
          <p
            className="mb-1 w-full whitespace-normal break-words font-semibold tracking-wide text-zinc-400 uppercase"
            style={{ fontSize: Math.max(8, contentSize - 2) }}
          >
            {title}
          </p>
        ) : null}
        <div className={horizontal ? "flex flex-wrap gap-x-4 gap-y-2" : compact ? "space-y-1" : "space-y-2"}>
          {sections.map((section, si) => (
            <div key={`${section.layerId}-${si}`} className="min-w-0">
              {showLayerTitles &&
              sections.length > 1 &&
              !isSimpleLayerRow(section) ? (
                <p
                  className="mb-0.5 whitespace-normal break-words font-semibold text-zinc-700"
                  style={{ fontSize: Math.max(8, contentSize - 1), maxWidth: 260 }}
                  title={section.layerTitle}
                >
                  {section.layerTitle}
                </p>
              ) : null}
              {section.kind === "bivariate" ? (
                <p
                  className="mb-0.5 whitespace-normal break-words text-zinc-500"
                  style={{ fontSize: Math.max(8, contentSize - 2), maxWidth: 260 }}
                >
                  {section.title}
                </p>
              ) : !showLayerTitles && section.title && sections.length === 1 ? (
                <p
                  className="mb-0.5 whitespace-normal break-words font-medium text-zinc-600"
                  style={{ fontSize: Math.max(8, contentSize - 1), maxWidth: 260 }}
                >
                  {section.title}
                </p>
              ) : showLayerTitles &&
                section.kind === "list" &&
                section.title &&
                section.title !== section.layerTitle ? (
                <p
                  className="mb-0.5 whitespace-normal break-words text-zinc-500"
                  style={{ fontSize: Math.max(8, contentSize - 2), maxWidth: 260 }}
                >
                  {section.title}
                </p>
              ) : null}
              {section.kind === "bivariate" ? (
                <BivariateKey
                  data={section}
                  cell={Math.max(8, cell - 2)}
                  fontSize={Math.max(8, contentSize - 2)}
                  showAxes={showAxes}
                  showLowHigh={showLowHigh}
                />
              ) : section.kind === "gradient" ? (
                <div className="flex items-stretch gap-2" style={{ minHeight: 108, width: hugGrow ? 260 : 168 }}>
                  <div
                    className="w-3 shrink-0 rounded-sm border border-zinc-300"
                    style={{
                      background: `linear-gradient(to top, ${section.stops.join(", ")})`,
                    }}
                  />
                  <div
                    className="flex min-w-0 flex-1 flex-col justify-between text-zinc-800"
                    style={{ fontSize: legendType }}
                  >
                    {[...section.labels].reverse().map((label, i) => (
                      <span key={`${label}-${i}`} className="leading-tight">
                        {label}
                      </span>
                    ))}
                  </div>
                </div>
              ) : (
                <div
                  className={
                    horizontal
                      ? "flex flex-wrap items-center gap-x-3 gap-y-1"
                      : "space-y-1"
                  }
                >
                  {section.items.slice(0, 24).map((it, i) => (
                    <div
                      key={`${it.label}-${i}`}
                      className={`flex items-start gap-1.5 ${
                        compact ? "font-semibold text-zinc-800" : "text-zinc-800"
                      }`}
                      style={{ fontSize: legendType }}
                    >
                      <span
                        className={`mt-0.5 size-2.5 shrink-0 ${
                          compact ? "rounded-full" : "rounded-sm"
                        }`}
                        style={{ background: it.color }}
                      />
                      <span className="min-w-0 whitespace-normal break-words leading-tight">
                        {it.label}
                      </span>
                    </div>
                  ))}
                  <SizeLegendRows
                    title={section.sizesTitle}
                    rows={section.sizes}
                    fontSize={Math.max(8, contentSize - 2)}
                  />
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
    </LegendFrameFit>
    </div>
  );
}
