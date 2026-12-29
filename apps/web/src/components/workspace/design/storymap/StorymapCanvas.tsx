"use client";

import {
  useEffect,
  useRef,
  useState,
  createContext,
  useContext,
  type ComponentProps,
  type DragEvent,
  type PointerEvent as ReactPointerEvent,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import {
  ChevronDown,
  ChevronUp,
  Equal,
  Eye,
  EyeOff,
  GripVertical,
  ImageIcon,
  Info,
  Menu,
  Minus,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";

import { DesignMapEmbedPreview } from "@/components/workspace/design/DesignMapEmbedPreview";
import { FeatureInspectPopup } from "@/components/map/FeatureInspectPopup";
import { StorymapMapLegendControl } from "@/components/workspace/design/storymap/StorymapMapLegendControl";
import { FigureOrImagePreview } from "@/components/workspace/design/FigureOrImagePreview";
import { StorymapMediaPlaceholder } from "@/components/workspace/design/storymap/StorymapMediaPlaceholder";
import { StorymapMediaColumnHandle } from "@/components/workspace/design/storymap/StorymapMediaColumnHandle";
import { StorymapMapHeightHandle } from "@/components/workspace/design/storymap/StorymapMapHeightHandle";
import { StorymapRichTextField } from "@/components/workspace/design/storymap/StorymapRichTextField";
import { DesignTableGrid } from "@/components/workspace/design/DesignTableGrid";
import { ChartRenderer } from "@/components/workspace/charts/ChartRenderer";
import { useChartRows } from "@/components/workspace/charts/useChartRows";
import type {
  FeatureClickInfo,
  MapOverlay,
} from "@/components/workspace/WorkspaceMapView";
import { buildChartFromRows, rowsFromGeoJson } from "@/lib/chart-data";
import { downloadCsvForSource } from "@/lib/storymap-csv-chip";
import { correlationFieldPair } from "@/lib/chart-model";
import type {
  DesignAssetEmbedBlock,
  DesignMapEmbedBlock,
} from "@/lib/design-document";
import { createAssetEmbedBlock } from "@/lib/design-document";
import { resolveDesignChartRender } from "@/lib/design-embed-chart";
import { cameraFromStudyArea } from "@/lib/design-map-camera";
import type { DynamicTextContext } from "@/lib/design-variables";
import { resolveDynamicText } from "@/lib/design-variables";
import { isFigureEmbed, resolveFigureValue } from "@/lib/design-figure";
import { fontStack } from "@/lib/design-style";
import { applyInputClickSelect } from "@/lib/design-word-select";
import { fitCoverTitleToCard } from "@/lib/storymap-cover-title";
import { useNativeSpellcheck } from "@/lib/native-spellcheck";
import type { FeatureCollection } from "@/lib/layer-filter";
import { getProjectUploadBlob } from "@/lib/project-uploads";
import {
  storymapTheme,
  storymapCoverPanelColor,
  storymapCoverPanelOpacity,
  storymapCoverPanelBoxCss,
  storymapCoverDateLabel,
  storymapCoverShowAuthor,
  storymapCoverShowDate,
  storymapCoverShowSubtitle,
  resolvedStorymapType,
  storymapAlignedStyleRuns,
  storymapBodySizePt,
  storymapCreditsBodySizePt,
  storymapHeadingSizePt,
  defaultImmersiveConfig,
  isStorymapFullBleedKind,
  isStorymapFullBleedRow,
  STORYMAP_CONTENT_INSET_CLASS,
  STORYMAP_COVER_CARD_MIN_HEIGHT_CSS,
  STORYMAP_COVER_CARD_PAD_Y_CSS,
  STORYMAP_COVER_TITLE_SIZE_CSS,
  storymapCoverMetaSizePt,
  storymapCoverTitleAutoSize,
  STORYMAP_CREDITS_ENTRY_GAP_EM,
  STORYMAP_CREDITS_LINE_HEIGHT,
  canStorymapStackHorizontally,
  STORYMAP_MAX_STACKED_BLOCKS,
  storymapLayoutRows,
  placeStorymapBlock,
  canMoveStorymapBlock,
  storymapCiteHref,
  storymapCiteAnchorId,
  compactStorymapCreditsBlankLines,
  storymapCreditsColumns,
  storymapMediaCropImgStyle,
  storymapMediaCropIsActive,
  storymapRowColumnShares,
  storymapMapFrameAspect,
  storymapEmbedVisibleLayerIds,
  type StorymapCreditsColumns,
  type StorymapBlock,
  type StorymapBlockWidth,
  type StorymapDocument,
  type StorymapDropTarget,
  type StorymapMediaCrop,
  type StorymapEmbedRef,
  type StorymapImmersiveConfig,
  type StorymapImmersiveLayout,
  type StorymapSlide,
  type StorymapTextStyle,
} from "@/lib/storymap-document";
import { stackFromMap } from "@/lib/workspace-actions";
import type {
  ChartBlock,
  MapBlock,
  PlaceholderBlock,
  TableBlock,
} from "@/lib/workspace-board";
import { mapUsesCarto } from "@/lib/map-block-settings";

export type StorymapRenderContext = {
  embedMaps: MapBlock[];
  embedAssets: PlaceholderBlock[];
  mapOverlays?: MapOverlay[];
  studyArea?: Record<string, unknown> | null;
  showMapLabels?: boolean;
  hideOutsideStudyArea?: boolean;
  geojsonByLayer?: Record<string, FeatureCollection | undefined>;
  dynamicCtx: DynamicTextContext;
  projectId?: string;
  previewAssetRows?: Record<string, Record<string, unknown>[]>;
  /** Sheet / attribute-table column order keyed by projectLayerId. */
  csvColumnsByLayer?: Record<string, string[]>;
  mapAdjustBlockId?: string | null;
  /** Fit the study outline in this storymap map block's insertion. */
  fitStudyBlockId?: string | null;
  fitStudyNonce?: number;
  /**
   * `false` forces OpenFreeMap (static zip). Otherwise each map follows
   * `useCarto` (default on).
   */
  preferCarto?: boolean;
};

function widthClass(w?: StorymapBlockWidth, stacked?: boolean) {
  // Row inset (STORYMAP_CONTENT_INSET_CLASS) owns the 1280px page + ~1.5in
  // inner padding. Block width only further narrows content inside that column.
  if (stacked) return "w-full max-w-none";
  switch (w) {
    case "narrow":
      return "mx-auto w-full max-w-xl";
    case "wide":
      return "w-full max-w-none";
    case "full":
      return "w-full max-w-none";
    case "medium":
    default:
      return "w-full max-w-none";
  }
}

const DROP_ACCENT = "#0f766e";
const DROP_SOFT = "rgba(15, 118, 110, 0.42)";
const DROP_HOT = "rgba(15, 118, 110, 0.5)";
const CITATION_MEDIA_MIME = "application/x-si-citation-media";

function dragHasCitationMedia(event: DragEvent): boolean {
  return [...event.dataTransfer.types].includes(CITATION_MEDIA_MIME);
}

function overlayTitleForInspect(
  overlays: MapOverlay[] | undefined,
  info: FeatureClickInfo,
  map?: MapBlock | null,
): string | undefined {
  const ov =
    overlays?.find((o) => o.id === info.overlayId) ||
    overlays?.find((o) => o.projectLayerId === info.projectLayerId);
  if (ov?.title?.trim()) return ov.title.trim();
  const layerId = ov?.projectLayerId || info.projectLayerId;
  if (map && layerId) {
    const entry = stackFromMap(map).find((e) => e.projectLayerId === layerId);
    if (entry?.title?.trim()) return entry.title.trim();
  }
  return undefined;
}

/** Preview / published maps: click a feature for the workspace inspect card. */
function StorymapInspectableMap({
  children,
  overlays,
  mapBlock,
  enabled,
}: {
  children: (handlers: {
    onFeatureClick?: (info: FeatureClickInfo) => void;
    onFeatureMiss?: () => void;
  }) => ReactNode;
  overlays?: MapOverlay[];
  mapBlock?: MapBlock | null;
  enabled: boolean;
}) {
  const [inspect, setInspect] = useState<{
    properties: Record<string, unknown>;
    layerTitle?: string;
    cardTemplate?: MapOverlay["cardTemplate"];
  } | null>(null);

  if (!enabled) return <>{children({})}</>;

  return (
    <>
      {children({
        onFeatureClick: (info) => {
          const properties: Record<string, unknown> = {};
          for (const [k, v] of Object.entries(info.properties || {})) {
            if (!k.startsWith("__")) properties[k] = v;
          }
          const ov =
            overlays?.find((o) => o.id === info.overlayId) ||
            overlays?.find((o) => o.projectLayerId === info.projectLayerId);
          setInspect({
            properties,
            layerTitle: overlayTitleForInspect(overlays, info, mapBlock),
            cardTemplate: ov?.cardTemplate,
          });
        },
        onFeatureMiss: () => setInspect(null),
      })}
      <FeatureInspectPopup
        open={Boolean(inspect)}
        properties={inspect?.properties || null}
        layerTitle={inspect?.layerTitle}
        cardTemplate={inspect?.cardTemplate}
        onClose={() => setInspect(null)}
      />
    </>
  );
}

function wrapPickablePlaceholder(
  node: ReactNode,
  editing: boolean,
  onPickAsset?: () => void,
) {
  if (!editing || !onPickAsset) return node;
  return (
    <button
      type="button"
      className="block w-full text-left"
      onClick={(event) => {
        event.stopPropagation();
        onPickAsset();
      }}
    >
      {node}
    </button>
  );
}

function citationMediaIdFromDrop(event: DragEvent): string {
  return event.dataTransfer.getData(CITATION_MEDIA_MIME);
}

type DropHint = StorymapDropTarget;

function CaptionCiteMark({
  citationId,
  mark,
}: {
  citationId: string;
  mark: string;
}) {
  if (!mark.trim()) return null;
  return (
    <a
      href={storymapCiteHref(citationId)}
      className="shrink-0 text-[12px] underline text-inherit"
      title="Jump to Credits"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        document
          .getElementById(storymapCiteAnchorId(citationId))
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
      }}
    >
      {mark}
    </a>
  );
}

export function StorymapThemeVars({
  doc,
  children,
  className,
}: {
  doc: StorymapDocument;
  children: React.ReactNode;
  className?: string;
}) {
  const t = storymapTheme(doc.theme);
  const type = resolvedStorymapType(doc);
  const coverPanel = storymapCoverPanelColor(doc);
  return (
    <div
      className={className}
      style={
        {
          "--sm-bg": t.bg,
          "--sm-ink": t.ink,
          "--sm-muted": t.muted,
          "--sm-accent": t.accent,
          "--sm-cover-panel": coverPanel,
          "--sm-cover-text": t.coverText,
          "--sm-cover-muted": t.coverMuted,
          "--sm-cover-scrim": t.coverScrim,
          "--sm-display": fontStack(type.headingFontId),
          "--sm-heading-size": `${type.headingSize}pt`,
          "--sm-body": fontStack(type.bodyFontId),
          "--sm-body-size": `${type.bodySize}pt`,
          background: t.bg,
          color: t.ink,
        } as React.CSSProperties
      }
    >
      {children}
    </div>
  );
}

function textCss(
  style?: StorymapTextStyle | null,
  sizePt?: number,
): React.CSSProperties {
  if (!style && sizePt == null) return {};
  const css: React.CSSProperties = {};
  if (style?.fontFamily) css.fontFamily = fontStack(style.fontFamily);
  if (sizePt != null) css.fontSize = `${sizePt}pt`;
  else if (style?.fontSize) css.fontSize = `${style.fontSize}pt`;
  if (style?.fontWeight != null) {
    css.fontWeight = style.fontWeight as React.CSSProperties["fontWeight"];
  }
  if (style?.fontStyle) css.fontStyle = style.fontStyle;
  if (style?.textDecoration) css.textDecoration = style.textDecoration;
  if (style?.textAlign) css.textAlign = style.textAlign;
  if (style?.color) css.color = style.color;
  if (style?.highlight && style.highlight !== "#ffffff") {
    css.background = style.highlight;
  }
  if (style?.lineHeight != null) css.lineHeight = style.lineHeight;
  return css;
}

type StorymapMediaLightboxItem = {
  src: string;
  alt: string;
  crop: StorymapMediaCrop | null;
};

function StorymapMediaLightbox({
  item,
  onClose,
}: {
  item: StorymapMediaLightboxItem;
  onClose: () => void;
}) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  const crop =
    item.crop && storymapMediaCropIsActive(item.crop) ? item.crop : null;

  return createPortal(
    <div
      className="fixed inset-0 z-[200] flex cursor-zoom-out items-center justify-center p-4 sm:p-8"
      role="dialog"
      aria-modal="true"
      aria-label={item.alt || "Image"}
      onClick={onClose}
    >
      <div
        className="absolute inset-0 bg-zinc-950/45 backdrop-blur-md"
        aria-hidden
      />
      <div className="relative z-[1] flex max-h-[92vh] max-w-[96vw] items-center justify-center">
        {crop ? (
          <div
            className="relative overflow-hidden"
            style={{
              aspectRatio: String(crop.ratio),
              width: `min(96vw, calc(92vh * ${crop.ratio}))`,
              height: `min(92vh, calc(96vw / ${crop.ratio}))`,
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={item.src}
              alt={item.alt}
              decoding="async"
              draggable={false}
              style={storymapMediaCropImgStyle(crop)}
            />
          </div>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={item.src}
            alt={item.alt}
            decoding="async"
            draggable={false}
            className="max-h-[92vh] max-w-[96vw] object-contain"
            style={{ width: "auto", height: "auto" }}
          />
        )}
      </div>
    </div>,
    document.body,
  );
}

function CoverImage({
  media,
  projectId,
  className,
  frame = "fill",
  onPreview,
}: {
  media: StorymapBlock["media"];
  projectId?: string;
  className?: string;
  /** `natural` = Media blocks (width 100%, source ratio). Cover photos still `fill`. */
  frame?: "fill" | "natural";
  /** Preview / published: click opens the original image in a lightbox. */
  onPreview?: (item: StorymapMediaLightboxItem) => void;
}) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);

  useEffect(() => {
    let revoked: string | null = null;
    let cancelled = false;
    const id = window.setTimeout(() => {
      if (cancelled) return;
      if (!media?.fileId) return;
      void (async () => {
        const blob = await getProjectUploadBlob(media.fileId!);
        if (cancelled || !blob) return;
        const next = URL.createObjectURL(blob);
        revoked = next;
        setBlobUrl(next);
      })();
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
      if (revoked) URL.revokeObjectURL(revoked);
    };
  }, [media?.fileId, projectId]);

  if (media?.source === "stock" && !media.url && !media.fileId) {
    return (
      <div
        className={className}
        style={{
          background:
            "linear-gradient(135deg, #0f172a 0%, #0e7490 55%, #64748b 100%)",
        }}
      >
        <div className="flex h-full flex-col items-center justify-center gap-2 text-white/80">
          <ImageIcon className="size-8" />
          <span className="text-sm">{media.stockLabel || "Stock image"}</span>
          <span className="text-[10px] uppercase tracking-wider opacity-70">
            Placeholder
          </span>
        </div>
      </div>
    );
  }

  const src = blobUrl || media?.url;
  if (!src) return null;
  const crop =
    media && storymapMediaCropIsActive(media.crop) ? media.crop : null;
  const openPreview = onPreview
    ? () =>
        onPreview({
          src,
          alt: media?.alt || "",
          crop,
        })
    : undefined;
  const previewBind = openPreview
    ? {
        role: "button" as const,
        tabIndex: 0,
        title: "View larger",
        onClick: (e: { stopPropagation: () => void }) => {
          e.stopPropagation();
          openPreview();
        },
        onKeyDown: (e: { key: string; preventDefault: () => void; stopPropagation: () => void }) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            e.stopPropagation();
            openPreview();
          }
        },
      }
    : null;
  // eslint-disable-next-line @next/next/no-img-element
  const img = (
    <img
      src={src}
      alt={media?.alt || ""}
      decoding="async"
      className={crop ? "max-w-none" : className}
      style={crop ? storymapMediaCropImgStyle(crop) : undefined}
    />
  );
  if (!crop) {
    if (!previewBind) return img;
    return (
      <div className="w-full cursor-zoom-in" {...previewBind}>
        {img}
      </div>
    );
  }
  if (frame === "natural") {
    return (
      <div
        className={`relative w-full overflow-hidden ${
          openPreview ? "cursor-zoom-in" : ""
        }`}
        style={{ aspectRatio: String(crop.ratio) }}
        {...(previewBind || {})}
      >
        {img}
      </div>
    );
  }
  return <div className="absolute inset-0 overflow-hidden">{img}</div>;
}

function MediaAttribution({
  media,
}: {
  media: StorymapBlock["media"];
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onDoc(e: Event) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", onDoc);
    return () => document.removeEventListener("pointerdown", onDoc);
  }, [open]);

  if (!media?.stockLicense) return null;
  const text = `${media.stockLabel || "Image"}${
    media.stockCreator ? ` — ${media.stockCreator}` : ""
  } · ${media.stockLicense.toUpperCase()}`;
  const href = media.stockSourceUrl || media.stockLicenseUrl || undefined;

  return (
    <div
      ref={rootRef}
      className="pointer-events-none absolute right-2 bottom-2 z-10"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="pointer-events-auto flex flex-row-reverse items-center rounded-lg border border-zinc-200/90 bg-white p-0.5 shadow-md">
        <button
          type="button"
          aria-expanded={open}
          aria-label="Image credit"
          title="Image credit"
          onClick={(e) => {
            e.stopPropagation();
            setOpen((v) => !v);
          }}
          className={`flex size-7 shrink-0 items-center justify-center rounded-md text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 ${
            open ? "bg-zinc-100 text-zinc-900" : ""
          }`}
        >
          <Info className="size-3.5" strokeWidth={1.75} />
        </button>
        <div
          className={`overflow-hidden transition-all duration-300 ease-out ${
            open
              ? "max-w-[min(18rem,70vw)] opacity-100"
              : "max-w-0 opacity-0"
          }`}
        >
          <p className="whitespace-nowrap px-2 py-1 text-[9px] leading-tight tracking-wide text-zinc-500">
            {href ? (
              <a
                href={href}
                target="_blank"
                rel="noreferrer"
                className="underline-offset-2 hover:underline"
                title={media.stockAttribution || text}
              >
                {text}
              </a>
            ) : (
              <span title={media.stockAttribution || text}>{text}</span>
            )}
          </p>
        </div>
      </div>
    </div>
  );
}

function resolveMap(
  ref: StorymapEmbedRef | null | undefined,
  maps: MapBlock[],
): MapBlock | null {
  if (!ref || ref.kind !== "map") return null;
  const local = maps.find((m) => m.id === ref.blockId);
  if (local) return local;
  const snapshot = ref.snapshot as { asset?: unknown } | null | undefined;
  const asset = snapshot?.asset;
  if (
    asset &&
    typeof asset === "object" &&
    "id" in asset &&
    (asset as { id?: unknown }).id === ref.blockId
  ) {
    return asset as MapBlock;
  }
  return null;
}

function StorymapLiveChart({
  board,
  embed,
  width,
  height,
  previewRows,
  projectId,
  geojson,
  layerStyle = null,
}: {
  board: ChartBlock;
  embed?: DesignAssetEmbedBlock | null;
  width: number;
  height: number;
  previewRows?: Record<string, unknown>[] | null;
  projectId?: string;
  geojson?: FeatureCollection | undefined;
  layerStyle?: import("@/lib/symbology-schema").LayerStyleSpec | null;
}) {
  const { rows, ready } = useChartRows({
    projectId,
    projectLayerId: board.projectLayerId,
    geojson,
    previewRows:
      previewRows ?? (board.snapshotRows?.length ? board.snapshotRows : null),
  });
  const { chartType, config, style } = resolveDesignChartRender(board, embed, {
    layerStyle,
    previewRows: rows,
  });
  const built = buildChartFromRows(rows, chartType, config, style);
  return (
    <ChartRenderer
      chart={built}
      style={style}
      loading={!ready && !rows.length}
      width={Math.max(120, width - 16)}
      height={Math.max(80, height - 36)}
    />
  );
}

function StorymapLiveTable({
  board,
  embed,
  previewRows,
  geojson,
}: {
  board: TableBlock;
  embed?: DesignAssetEmbedBlock | null;
  previewRows?: Record<string, unknown>[] | null;
  geojson?: FeatureCollection | undefined;
}) {
  const rows =
    previewRows?.length
      ? previewRows
      : board.snapshotRows?.length
        ? board.snapshotRows
        : geojson?.features?.length
          ? rowsFromGeoJson(geojson)
          : [];
  return (
    <DesignTableGrid
      rows={rows}
      embed={embed}
      columnFields={board.visibleFields}
      layout={board.layout === "property" ? "property" : "grid"}
      propertyOrientation={board.propertyOrientation}
    />
  );
}

function AssetShell({
  refData,
  designEmbed,
  placeholderFor,
  storyBlockId,
  mapSurfaceId,
  ctx,
  height = 320,
  onCameraCommit,
  cameraOverride,
  animateCamera = false,
  mapInstanceKey,
  editing = false,
  onPickAsset,
  fill = "fixed",
  aspect = 16 / 9,
}: {
  refData?: StorymapEmbedRef | null;
  designEmbed?: StorymapBlock["designEmbed"];
  placeholderFor?: "map" | "chart" | "table" | "image";
  storyBlockId?: string;
  /** Unique map surface within a block (for example, either side of Swipe). */
  mapSurfaceId?: string;
  ctx: StorymapRenderContext;
  height?: number;
  onCameraCommit?: (camera: DesignMapEmbedBlock["camera"]) => void;
  /** Slide-level camera takes precedence over designEmbed.camera */
  cameraOverride?: DesignMapEmbedBlock["camera"] | null;
  animateCamera?: boolean;
  /** Remount map when this changes (different board map). */
  mapInstanceKey?: string;
  editing?: boolean;
  /** Empty-slot click — open the map / asset picker. */
  onPickAsset?: () => void;
  /** Side-by-side rows use a CSS aspect-ratio frame (default 16:9). */
  fill?: "fixed" | "video";
  /** CSS width/height ratio when `fill` is `video`. */
  aspect?: number;
}) {
  const mapEmbed =
    designEmbed?.type === "map-embed"
      ? (designEmbed as DesignMapEmbedBlock)
      : null;
  const assetEmbed =
    designEmbed?.type === "asset-embed"
      ? (designEmbed as DesignAssetEmbedBlock)
      : null;

  if (mapEmbed || (refData && refData.kind === "map")) {
    const mapId =
      (refData?.kind === "map" ? refData.blockId : null) ||
      mapEmbed?.mapBlockId;
    const map =
      (mapId
        ? ctx.embedMaps.find((m) => m.id === mapId)
        : null) || resolveMap(refData, ctx.embedMaps);
    if (!map) {
      return wrapPickablePlaceholder(
        <StorymapMediaPlaceholder
          kind="map"
          height={fill === "video" ? undefined : height}
          className={fill === "video" ? "aspect-video w-full" : undefined}
          style={
            fill === "video" ? { aspectRatio: String(aspect) } : undefined
          }
          showCue={editing}
          label={
            refData?.title
              ? `Map unavailable · ${refData.title}`
              : editing
                ? "Select Map Asset"
                : undefined
          }
        />,
        editing,
        onPickAsset,
      );
    }
    const swipeSurface = Boolean(mapSurfaceId?.includes(":swipe-"));
    const visibleLayerIds = swipeSurface
      ? refData?.visibleLayerIds
      : storymapEmbedVisibleLayerIds(
          refData?.visibleLayerIds,
          stackFromMap(map).map((entry) => entry.projectLayerId),
        );
    const adjustingId = mapSurfaceId || storyBlockId;
    const adjusting =
      Boolean(adjustingId) && ctx.mapAdjustBlockId === adjustingId;
    const camera =
      cameraOverride ||
      refData?.camera ||
      mapEmbed?.camera ||
      cameraFromStudyArea(ctx.studyArea || null, {
        width: 640,
        height: fill === "video" ? Math.round(640 / Math.max(0.4, aspect)) : height,
      });
    const inspectEnabled = adjusting || !editing;
    return (
      <div
        className={`relative overflow-hidden rounded-sm border ${
          adjusting ? "border-teal-500 ring-2 ring-teal-400/40" : "border-zinc-200/80"
        } ${fill === "video" ? "aspect-video w-full" : ""}`}
        style={
          fill === "video" ? { aspectRatio: String(aspect) } : { height }
        }
      >
        <div className="absolute inset-0">
        <StorymapInspectableMap
          overlays={ctx.mapOverlays}
          mapBlock={map}
          enabled={inspectEnabled}
        >
          {(handlers) => (
            <DesignMapEmbedPreview
              key={mapInstanceKey || map.id}
              mapBlock={map}
              camera={camera}
              studyArea={ctx.studyArea}
              overlays={ctx.mapOverlays}
              visibleLayerIds={visibleLayerIds}
              showLabels={ctx.showMapLabels}
              hideOutsideStudyArea={ctx.hideOutsideStudyArea}
              interactive={inspectEnabled}
              onCameraCommit={editing ? onCameraCommit : undefined}
              onFeatureClick={handlers.onFeatureClick}
              onFeatureMiss={handlers.onFeatureMiss}
              animateCamera={animateCamera}
              preferCarto={
                ctx.preferCarto === false ? false : mapUsesCarto(map)
              }
              fitStudyNonce={
                storyBlockId && ctx.fitStudyBlockId === storyBlockId
                  ? ctx.fitStudyNonce
                  : undefined
              }
              className="h-full w-full"
            />
          )}
        </StorymapInspectableMap>
        </div>
        {editing && adjusting ? (
          <div className="pointer-events-none absolute inset-x-0 top-2 z-20 flex justify-center px-2">
            <span className="rounded-full bg-teal-800/90 px-2.5 py-1 text-[10px] font-medium text-white shadow-sm">
              Adjusting view · Q or Esc to finish
            </span>
          </div>
        ) : null}
        <StorymapMapLegendControl
          mapBlock={map}
          overlays={ctx.mapOverlays}
          visibleLayerIds={visibleLayerIds}
        />
      </div>
    );
  }

  if (assetEmbed) {
    const source = ctx.embedAssets.find((a) => a.id === assetEmbed.sourceBlockId);
    if (assetEmbed.kind === "stats" || assetEmbed.kind === "snapshot") {
      return (
        <div
          className="overflow-hidden border border-zinc-200 bg-white"
          style={{ height: Math.min(height, assetEmbed.kind === "stats" ? 160 : height) }}
        >
          <FigureOrImagePreview
            block={assetEmbed}
            dynamicCtx={ctx.dynamicCtx}
            geojsonByLayer={ctx.geojsonByLayer}
          />
        </div>
      );
    }

    if (assetEmbed.kind === "chart") {
      const chartSource =
        source && "chartType" in source
          ? (source as ChartBlock)
          : null;
      const previewRows =
        ctx.previewAssetRows?.[assetEmbed.sourceBlockId] || null;
      return (
        <div
          className="flex flex-col overflow-hidden border border-zinc-200 bg-white"
          style={{ height }}
        >
          {assetEmbed.showTitle !== false ? (
            <div className="border-b border-zinc-100 px-3 py-1.5 text-[11px] font-medium text-zinc-500">
              {assetEmbed.title ||
                (chartSource?.chartConfig?.meta?.kind === "correlation"
                  ? correlationFieldPair(chartSource.chartConfig.meta)
                  : source && "title" in source
                    ? source.title
                    : null) ||
                refData?.title ||
                "Chart"}
            </div>
          ) : null}
          <div className="flex flex-1 items-center justify-center overflow-hidden p-2">
            {chartSource ? (
              <StorymapLiveChart
                board={chartSource}
                embed={assetEmbed}
                width={640}
                height={height}
                previewRows={previewRows}
                projectId={ctx.projectId}
                geojson={ctx.geojsonByLayer?.[chartSource.projectLayerId]}
                layerStyle={
                  ctx.mapOverlays?.find(
                    (ov) =>
                      ov.projectLayerId === chartSource.projectLayerId &&
                      ov.style,
                  )?.style || null
                }
              />
            ) : (
              <StorymapMediaPlaceholder
                kind="data"
                className="h-full w-full border-0"
                showCue={editing}
                label={editing ? "Chart data unavailable" : undefined}
              />
            )}
          </div>
        </div>
      );
    }

    if (assetEmbed.kind === "table") {
      const tableSource =
        source && "type" in source && (source as { type?: string }).type === "table"
          ? (source as TableBlock)
          : null;
      const previewRows =
        ctx.previewAssetRows?.[assetEmbed.sourceBlockId] || null;
      return (
        <div
          className="flex flex-col overflow-hidden border border-zinc-200 bg-white"
          style={{ height }}
        >
          {assetEmbed.showTitle !== false ? (
            <div className="border-b border-zinc-100 px-3 py-1.5 text-[11px] font-medium text-zinc-500">
              {assetEmbed.title ||
                (source && "title" in source ? source.title : null) ||
                refData?.title ||
                "Table"}
            </div>
          ) : null}
          <div className="flex-1 overflow-auto p-2">
            {tableSource ? (
              <StorymapLiveTable
                board={tableSource}
                embed={assetEmbed}
                previewRows={previewRows}
                geojson={ctx.geojsonByLayer?.[tableSource.projectLayerId]}
              />
            ) : (
              <StorymapMediaPlaceholder
                kind="data"
                className="h-full w-full border-0"
                showCue={editing}
                label={editing ? "Table data unavailable" : undefined}
              />
            )}
          </div>
        </div>
      );
    }

    return (
      <div
        className="flex flex-col overflow-hidden rounded border border-zinc-200 bg-white"
        style={{ height }}
      >
        <div className="border-b border-zinc-100 px-3 py-1.5 text-[11px] font-medium text-zinc-500">
          {(source && "title" in source ? source.title : null) ||
            refData?.title ||
            assetEmbed.kind}
        </div>
        <div className="flex flex-1 items-center justify-center p-4 text-[12px] text-zinc-400">
          Board asset embed
          {source && "title" in source ? ` · ${source.title}` : ""}
        </div>
      </div>
    );
  }

  if (!refData) {
    const kindHint =
      placeholderFor === "map" || designEmbed?.type === "map-embed"
        ? "map"
        : placeholderFor === "chart" ||
            (designEmbed?.type === "asset-embed" &&
              (designEmbed as DesignAssetEmbedBlock).kind === "chart")
          ? "data"
          : placeholderFor === "table" ||
              (designEmbed?.type === "asset-embed" &&
                (designEmbed as DesignAssetEmbedBlock).kind === "table")
            ? "data"
            : "media";
    const emptyLabel =
      placeholderFor === "map"
        ? "Select Map Asset"
        : placeholderFor === "chart"
          ? "Select a chart asset"
          : placeholderFor === "table"
            ? "Select a table asset"
            : placeholderFor === "image"
              ? "Select an image asset"
              : undefined;
    return wrapPickablePlaceholder(
      <StorymapMediaPlaceholder
        kind={kindHint === "map" ? "map" : kindHint === "data" ? "data" : "media"}
        height={fill === "video" ? undefined : height}
        className={fill === "video" ? "aspect-video w-full" : undefined}
        style={
          fill === "video" ? { aspectRatio: String(aspect) } : undefined
        }
        showCue={editing}
        label={editing ? emptyLabel : undefined}
      />,
      editing,
      onPickAsset,
    );
  }

  const source = ctx.embedAssets.find((a) => a.id === refData.blockId);
  const kind =
    refData.kind === "chart"
      ? "chart"
      : refData.kind === "table"
        ? "table"
        : refData.kind === "figure"
          ? "stats"
          : "snapshot";
  const embed = createAssetEmbedBlock(kind, refData.blockId, {
    x: 0,
    y: 0,
    width: 640,
    height,
  }) as DesignAssetEmbedBlock;

  if (kind === "stats" || kind === "snapshot") {
    return (
      <div
        className="overflow-hidden rounded border border-zinc-200 bg-white"
        style={{ height: Math.min(height, 160) }}
      >
        <FigureOrImagePreview
          block={embed}
          dynamicCtx={ctx.dynamicCtx}
          geojsonByLayer={ctx.geojsonByLayer}
        />
      </div>
    );
  }

  if (kind === "chart" && source && "chartType" in source) {
    const chartSource = source as ChartBlock;
    return (
      <div
        className="flex flex-col overflow-hidden rounded border border-zinc-200 bg-white"
        style={{ height }}
      >
        <div className="border-b border-zinc-100 px-3 py-1.5 text-[11px] font-medium text-zinc-500">
          {embed.title ||
            (chartSource.chartConfig?.meta?.kind === "correlation"
              ? correlationFieldPair(chartSource.chartConfig.meta)
              : source && "title" in source
                ? source.title
                : null) ||
            refData.title ||
            "Chart"}
        </div>
        <div className="flex flex-1 items-center justify-center overflow-hidden p-2">
          <StorymapLiveChart
            board={chartSource}
            embed={embed}
            width={640}
            height={height}
            previewRows={ctx.previewAssetRows?.[refData.blockId] || null}
            projectId={ctx.projectId}
            geojson={ctx.geojsonByLayer?.[chartSource.projectLayerId]}
            layerStyle={
              ctx.mapOverlays?.find(
                (ov) =>
                  ov.projectLayerId === chartSource.projectLayerId && ov.style,
              )?.style || null
            }
          />
        </div>
      </div>
    );
  }

  if (kind === "table" && source && (source as { type?: string }).type === "table") {
    const tableSource = source as TableBlock;
    return (
      <div
        className="flex flex-col overflow-hidden rounded border border-zinc-200 bg-white"
        style={{ height }}
      >
        <div className="border-b border-zinc-100 px-3 py-1.5 text-[11px] font-medium text-zinc-500">
          {embed.title ||
            (source && "title" in source ? source.title : null) ||
            refData.title ||
            "Table"}
        </div>
        <div className="flex-1 overflow-auto p-2">
          <StorymapLiveTable
            board={tableSource}
            embed={embed}
            previewRows={ctx.previewAssetRows?.[refData.blockId] || null}
            geojson={ctx.geojsonByLayer?.[tableSource.projectLayerId]}
          />
        </div>
      </div>
    );
  }

  return (
    <div
      className="flex flex-col overflow-hidden rounded border border-zinc-200 bg-white"
      style={{ height }}
    >
      <div className="border-b border-zinc-100 px-3 py-1.5 text-[11px] font-medium text-zinc-500">
        {(source && "title" in source ? source.title : null) ||
          refData.title ||
          refData.kind}
      </div>
      <div className="flex flex-1 items-center justify-center p-4 text-[12px] text-zinc-400">
        {kind === "chart" ? "Chart embed" : "Table embed"}
        {source && "title" in source ? ` · ${source.title}` : ""}
      </div>
    </div>
  );
}

const StorymapSpellCheckContext = createContext(true);
const StorymapCiteUiContext = createContext<{
  highlight: boolean;
  onCitationDrop?: (
    citationId: string,
    blockId: string,
    caret: number,
  ) => void;
  onCitationMediaDrop?: (citationId: string, afterBlockId: string) => void;
}>({ highlight: false });
const StorymapCsvCtx = createContext<StorymapRenderContext | null>(null);

function StorymapRichBody(
  props: Omit<ComponentProps<typeof StorymapRichTextField>, "spellCheck">,
) {
  const spellCheckEnabled = useContext(StorymapSpellCheckContext);
  const citeUi = useContext(StorymapCiteUiContext);
  const csvCtx = useContext(StorymapCsvCtx);
  return (
    <StorymapRichTextField
      {...props}
      spellCheck={spellCheckEnabled}
      highlightCitations={citeUi.highlight}
      onCitationDrop={citeUi.onCitationDrop}
      onCitationMediaDrop={citeUi.onCitationMediaDrop}
      onCsvChipClick={
        csvCtx
          ? (sourceId) =>
              downloadCsvForSource(sourceId, {
                assets: csvCtx.embedAssets,
                maps: csvCtx.embedMaps,
                previewAssetRows: csvCtx.previewAssetRows,
                geojsonByLayer: csvCtx.geojsonByLayer,
                csvColumnsByLayer: csvCtx.csvColumnsByLayer,
              })
          : undefined
      }
    />
  );
}

function fitTextarea(el: HTMLTextAreaElement | null) {
  if (!el) return;
  // Cover titles must shrink when auto-fit drops the font — locking min-height
  // to the current box left a tall empty field under the text.
  if (el.hasAttribute("data-storymap-cover-title")) {
    el.style.minHeight = "0px";
    el.style.height = "0px";
    el.style.height = `${el.scrollHeight}px`;
    el.style.minHeight = "";
    return;
  }
  // Lock current height while measuring so `height: auto` does not collapse
  // the field (that flash scrolled the whole Storymap stage).
  const locked = el.offsetHeight;
  el.style.minHeight = `${locked}px`;
  el.style.height = "auto";
  const next = el.scrollHeight;
  el.style.height = `${next}px`;
  el.style.minHeight = "";
}

function EditableField({
  value,
  multiline,
  editing,
  className,
  style,
  placeholder,
  minHeight,
  onChange,
  onFocusEdit,
  dataStorymapHeading,
  dataStorymapCoverMeta,
  dataStorymapCoverTitle,
  dataStorymapCoverSubtitle,
}: {
  value: string;
  multiline?: boolean;
  editing?: boolean;
  className?: string;
  style?: React.CSSProperties;
  placeholder?: string;
  /** Textarea floor. Cover titles use a single-line floor so they grow with wrap. */
  minHeight?: string;
  onChange?: (v: string) => void;
  onFocusEdit?: () => void;
  /** Focus target when Backspace at start of the body field. */
  dataStorymapHeading?: string;
  dataStorymapCoverMeta?: "author" | "date";
  dataStorymapCoverTitle?: boolean;
  dataStorymapCoverSubtitle?: boolean;
}) {
  const spellCheckEnabled = useContext(StorymapSpellCheckContext);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const wrapStyle: React.CSSProperties | undefined = multiline
    ? {
        whiteSpace: "pre-wrap",
        overflowWrap: "break-word",
        wordBreak: "break-word",
      }
    : undefined;

  useEffect(() => {
    if (!multiline || !editing || !onChange) return;
    const id = window.setTimeout(() => fitTextarea(taRef.current), 0);
    return () => window.clearTimeout(id);
  }, [value, multiline, editing, onChange, className, style]);

  if (!editing || !onChange) {
    if (!value) return null;
    return (
      <div
        className={className}
        style={{ ...wrapStyle, ...style }}
        {...(dataStorymapCoverTitle ? { "data-storymap-cover-title": "" } : null)}
        {...(dataStorymapCoverSubtitle
          ? { "data-storymap-cover-subtitle": "" }
          : null)}
      >
        {value}
      </div>
    );
  }
  if (multiline) {
    return (
      <textarea
        ref={taRef}
        value={value}
        rows={1}
        placeholder={placeholder}
        spellCheck={spellCheckEnabled !== false}
        lang="en-US"
        data-storymap-heading={dataStorymapHeading}
        data-storymap-cover-meta={dataStorymapCoverMeta}
        {...(dataStorymapCoverTitle ? { "data-storymap-cover-title": "" } : null)}
        {...(dataStorymapCoverSubtitle
          ? { "data-storymap-cover-subtitle": "" }
          : null)}
        onChange={(e) => {
          onChange(e.target.value);
          fitTextarea(e.target);
        }}
        onMouseDown={(e) => {
          if (e.detail >= 3) e.preventDefault();
        }}
        onMouseUp={(e) => {
          if (e.detail >= 2) {
            e.preventDefault();
            applyInputClickSelect(e.currentTarget, e);
          }
        }}
        onClick={(e) => {
          e.stopPropagation();
          if (e.detail >= 2) {
            e.preventDefault();
            applyInputClickSelect(e.currentTarget, e);
          }
        }}
        onFocus={() => {
          onFocusEdit?.();
          fitTextarea(taRef.current);
        }}
        className={`${className || ""} w-full min-w-0 resize-none overflow-hidden border-0 bg-transparent outline-none ring-0`}
        style={{
          ...wrapStyle,
          ...style,
          // Grow with wrapped lines (supported browsers); JS fit handles the rest.
          ...( { fieldSizing: "content" } as React.CSSProperties),
          minHeight: minHeight || "3em",
        }}
      />
    );
  }
  return (
    <input
      value={value}
      placeholder={placeholder}
      spellCheck={spellCheckEnabled !== false}
      lang="en-US"
      data-storymap-heading={dataStorymapHeading}
      data-storymap-cover-meta={dataStorymapCoverMeta}
      {...(dataStorymapCoverTitle ? { "data-storymap-cover-title": "" } : null)}
      {...(dataStorymapCoverSubtitle
        ? { "data-storymap-cover-subtitle": "" }
        : null)}
      onChange={(e) => onChange(e.target.value)}
      onMouseDown={(e) => {
        if (e.detail >= 3) e.preventDefault();
      }}
      onMouseUp={(e) => {
        if (e.detail >= 2) {
          e.preventDefault();
          applyInputClickSelect(e.currentTarget, e);
        }
      }}
      onClick={(e) => {
        e.stopPropagation();
        if (e.detail >= 2) {
          e.preventDefault();
          applyInputClickSelect(e.currentTarget, e);
        }
      }}
      onFocus={() => onFocusEdit?.()}
      className={`${className || ""} w-full border-0 bg-transparent outline-none`}
      style={style}
    />
  );
}

function IntroductionBlock({
  block,
  doc,
  ctx,
  editing,
  onPatch,
  onDocPatch,
  onCameraCommit,
  onFocusEdit,
}: {
  block: StorymapBlock;
  doc: StorymapDocument;
  ctx: StorymapRenderContext;
  editing?: boolean;
  onPatch?: (p: Partial<StorymapBlock>) => void;
  onDocPatch?: (p: Partial<StorymapDocument>) => void;
  onCameraCommit?: (camera: DesignMapEmbedBlock["camera"]) => void;
  onFocusEdit?: () => void;
}) {
  const title = editing
    ? block.title || doc.title
    : resolveDynamicText(block.title || doc.title, ctx.dynamicCtx);
  const subtitleRaw =
    typeof block.body === "string" ? block.body : doc.subtitle || "";
  const subtitle = editing
    ? subtitleRaw
    : resolveDynamicText(subtitleRaw, ctx.dynamicCtx);
  const layout = doc.coverLayout;
  const align = block.textStyle?.textAlign || "center";
  const hasCoverMedia = Boolean(
    block.media?.url ||
      block.media?.fileId ||
      block.media?.source === "stock",
  );
  const hasMap = Boolean(block.embedRef?.kind === "map");
  /** Title stack sits on the photo — need a solid panel + light type. */
  const onPhoto =
    hasCoverMedia &&
    layout !== "split-media" &&
    layout !== "split-text";
  const coverType =
    onPhoto || layout === "overlay" || layout === "transparent"
      ? "var(--sm-cover-text)"
      : undefined;
  const coverMuted =
    onPhoto || layout === "transparent" || layout === "overlay"
      ? "var(--sm-cover-muted)"
      : "var(--sm-muted)";
  const showTitlePanel =
    (onPhoto && layout !== "transparent") ||
    (layout === "overlay" && !hasCoverMedia);
  const panelOpacity = storymapCoverPanelOpacity(doc);
  const coverDate = storymapCoverShowDate(doc)
    ? storymapCoverDateLabel(doc)
    : "";
  const showSubtitle =
    storymapCoverShowSubtitle(doc) &&
    (Boolean(editing) || Boolean(subtitleRaw.trim()));
  const showAuthor =
    storymapCoverShowAuthor(doc) && (Boolean(editing) || Boolean(doc.author));
  const titleSize = block.titleStyle?.fontSize;
  const authorSize = storymapCoverMetaSizePt(doc.coverAuthorStyle?.fontSize);
  const dateSize = storymapCoverMetaSizePt(doc.coverDateStyle?.fontSize);
  const autoTitleSize = storymapCoverTitleAutoSize(doc);
  const coverCardRef = useRef<HTMLDivElement>(null);
  const onPatchRef = useRef(onPatch);
  const titleStyleRef = useRef(block.titleStyle);

  useEffect(() => {
    onPatchRef.current = onPatch;
    titleStyleRef.current = block.titleStyle;
  });

  useEffect(() => {
    if (!autoTitleSize || !onPatchRef.current) return;
    const card = coverCardRef.current;
    let timer = 0;
    function run() {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const cardEl = coverCardRef.current;
        const titleEl = cardEl?.querySelector(
          "[data-storymap-cover-title]",
        ) as HTMLElement | null;
        const patch = onPatchRef.current;
        if (!cardEl || !titleEl || !patch) return;
        const fitted = fitCoverTitleToCard(titleEl, cardEl);
        if (fitted == null) return;
        const cur = titleStyleRef.current?.fontSize;
        if (cur != null && Math.abs(cur - fitted) < 0.5) return;
        patch({
          titleStyle: { ...(titleStyleRef.current || {}), fontSize: fitted },
        });
      }, 0);
    }
    run();
    const ro = typeof ResizeObserver !== "undefined" && card
      ? new ResizeObserver(run)
      : null;
    if (ro && card) ro.observe(card);
    return () => {
      window.clearTimeout(timer);
      ro?.disconnect();
    };
  }, [
    title,
    autoTitleSize,
    showSubtitle,
    showAuthor,
    coverDate,
    block.titleStyle?.fontFamily,
    align,
  ]);

  const textStack = (
    <div
      className={`relative z-[1] flex min-h-[inherit] w-full flex-col justify-center px-8 py-32 md:px-14 md:py-40 ${
        align === "left"
          ? "items-start text-left"
          : align === "right"
            ? "items-end text-right"
            : "items-center text-center"
      }`}
    >
      <div
        ref={coverCardRef}
        data-storymap-cover-card=""
        className={`${
          align === "left"
            ? "mr-auto"
            : align === "right"
              ? "ml-auto"
              : "mx-auto"
        } flex max-w-3xl flex-col justify-center ${
          onPhoto && layout !== "transparent"
            ? "rounded-xl px-6 shadow-xl backdrop-blur-md"
            : layout === "overlay" && !hasCoverMedia
              ? "rounded-xl px-6 backdrop-blur-sm"
              : ""
        }`}
        style={{
          minHeight: STORYMAP_COVER_CARD_MIN_HEIGHT_CSS,
          paddingTop: STORYMAP_COVER_CARD_PAD_Y_CSS,
          paddingBottom: STORYMAP_COVER_CARD_PAD_Y_CSS,
          ...storymapCoverPanelBoxCss(align),
          ...(layout === "transparent" && hasCoverMedia
            ? { textShadow: "0 2px 18px rgba(0,0,0,0.85)" }
            : showTitlePanel
              ? {
                  background: `color-mix(in srgb, var(--sm-cover-panel) ${panelOpacity}%, transparent)`,
                }
              : {}),
        }}
      >
        <EditableField
          editing={editing}
          multiline
          minHeight="1.15em"
          value={title}
          placeholder="Title"
          onChange={(v) => onPatch?.({ title: v })}
          onFocusEdit={onFocusEdit}
          dataStorymapHeading={block.id}
          dataStorymapCoverTitle
          className="w-full min-w-0 font-semibold tracking-tight"
          style={{
            ...textCss(block.titleStyle),
            fontFamily: block.titleStyle?.fontFamily
              ? fontStack(block.titleStyle.fontFamily)
              : "var(--sm-display)",
            ...(titleSize
              ? {}
              : { fontSize: STORYMAP_COVER_TITLE_SIZE_CSS }),
            lineHeight: block.titleStyle?.lineHeight ?? 1.12,
            color: block.titleStyle?.color || block.textStyle?.color || coverType,
            textAlign: align,
          }}
        />
        {showSubtitle ? (
        <EditableField
          editing={editing}
          multiline
          value={subtitle}
          placeholder="Subtitle"
          onChange={(v) => onPatch?.({ body: v })}
          onFocusEdit={onFocusEdit}
          dataStorymapCoverSubtitle
          className={`mt-4 w-full text-base ${
            align === "center" ? "max-w-xl" : "max-w-2xl"
          } ${
            align === "left"
              ? "mr-auto"
              : align === "right"
                ? "ml-auto"
                : "mx-auto"
          }`}
          style={{
            fontFamily: "var(--sm-body)",
            fontSize: "var(--sm-body-size)",
            ...textCss(
              block.textStyle,
              storymapBodySizePt(
                block.textStyle?.fontSize,
                resolvedStorymapType(doc).bodySize,
              ),
            ),
            color: coverMuted,
            textAlign: align,
          }}
        />
        ) : null}
        {showAuthor ? (
          <EditableField
            editing={editing}
            value={doc.author}
            placeholder="Author name"
            onChange={(v) => onDocPatch?.({ author: v })}
            onFocusEdit={onFocusEdit}
            dataStorymapCoverMeta="author"
            className="mt-6 w-full font-medium"
            style={{
              ...textCss(doc.coverAuthorStyle, authorSize),
              color: doc.coverAuthorStyle?.color || coverMuted,
              textAlign: align,
            }}
          />
        ) : null}
        {coverDate ? (
          editing ? (
            <div
              tabIndex={0}
              data-storymap-cover-meta="date"
              onFocus={() => onFocusEdit?.()}
              onClick={(e) => {
                e.stopPropagation();
                (e.currentTarget as HTMLElement).focus();
              }}
              className={`w-full cursor-text font-medium outline-none ${
                showAuthor ? "mt-1.5" : "mt-6"
              }`}
              style={{
                ...textCss(doc.coverDateStyle, dateSize),
                color: doc.coverDateStyle?.color || coverMuted,
                textAlign: align,
              }}
            >
              {coverDate}
            </div>
          ) : (
            <p
              className={`font-medium ${showAuthor ? "mt-1.5" : "mt-6"}`}
              style={{
                ...textCss(doc.coverDateStyle, dateSize),
                color: doc.coverDateStyle?.color || coverMuted,
                textAlign: align,
              }}
            >
              {coverDate}
            </p>
          )
        ) : null}
      </div>
    </div>
  );

  const coverBg =
    hasCoverMedia ? (
      <div className="absolute inset-0">
        <CoverImage
          media={block.media}
          projectId={ctx.projectId}
          className="h-full w-full object-cover"
        />
        {layout !== "transparent" ? (
          <div
            className="absolute inset-0"
            style={{
              background: `linear-gradient(
                180deg,
                color-mix(in srgb, var(--sm-cover-scrim) 55%, transparent) 0%,
                color-mix(in srgb, var(--sm-cover-scrim) 40%, transparent) 45%,
                color-mix(in srgb, var(--sm-cover-scrim) 68%, transparent) 100%
              )`,
            }}
          />
        ) : (
          <div
            className="absolute inset-0"
            style={{
              background:
                "color-mix(in srgb, var(--sm-cover-scrim) 30%, transparent)",
            }}
          />
        )}
        <MediaAttribution media={block.media} />
      </div>
    ) : hasMap ? (
      <div className="absolute inset-0 opacity-40">
        <AssetShell
          refData={block.embedRef}
          designEmbed={block.designEmbed}
          storyBlockId={block.id}
          ctx={ctx}
          height={800}
          onCameraCommit={onCameraCommit}
          editing={editing}
        />
      </div>
    ) : layout === "minimal" ||
      layout === "overlay" ||
      layout === "transparent" ? (
      null
    ) : (
      <div
        className="absolute inset-0 bg-[#eef0f2]"
        aria-hidden
      />
    );

  if (
    layout === "full-bleed" ||
    layout === "overlay" ||
    layout === "transparent"
  ) {
    return (
      <section
        id={`sm-${block.id}`}
        className="relative flex min-h-[max(680px,100svh)] flex-col justify-center overflow-hidden"
        style={{
          color:
            hasCoverMedia || layout === "overlay"
              ? "var(--sm-cover-text)"
              : "var(--sm-ink)",
          background:
            !hasCoverMedia && layout === "overlay"
              ? "linear-gradient(180deg, var(--sm-cover-scrim) 0%, var(--sm-cover-panel) 100%)"
              : undefined,
        }}
      >
        {coverBg}
        {textStack}
      </section>
    );
  }

  if (
    (layout === "split-media" || layout === "split-text") &&
    (hasCoverMedia || hasMap)
  ) {
    const mediaPane = (
      <div className="relative min-h-[240px] bg-zinc-100">
        {hasCoverMedia ? (
          <>
            <CoverImage
              media={block.media}
              projectId={ctx.projectId}
              className="absolute inset-0 h-full w-full object-cover"
            />
            <MediaAttribution media={block.media} />
          </>
        ) : (
          <AssetShell
            refData={block.embedRef}
            designEmbed={block.designEmbed}
            storyBlockId={block.id}
            ctx={ctx}
            height={480}
            onCameraCommit={onCameraCommit}
            editing={editing}
          />
        )}
      </div>
    );
    const textPane = (
      <div className="flex flex-col justify-center">{textStack}</div>
    );
    return (
      <section
        id={`sm-${block.id}`}
        className="grid min-h-[max(620px,88svh)] grid-cols-1 md:grid-cols-2"
      >
        {layout === "split-media" ? (
          <>
            {mediaPane}
            {textPane}
          </>
        ) : (
          <>
            {textPane}
            {mediaPane}
          </>
        )}
      </section>
    );
  }

  return (
    <section
      id={`sm-${block.id}`}
      className="relative flex min-h-[max(640px,92svh)] flex-col justify-center overflow-hidden border-b border-zinc-200/60"
    >
      {coverBg}
      {textStack}
    </section>
  );
}

/** Resolve the effective map + camera for an immersive slide. */
function resolveImmersiveSlide(
  block: StorymapBlock,
  slide: StorymapSlide | undefined,
): {
  embedRef: StorymapEmbedRef | null;
  camera: DesignMapEmbedBlock["camera"] | null;
  mapBlockId: string | null;
  inheritsMap: boolean;
} {
  const slideRef = slide?.embedRef || null;
  const inheritsMap = !slideRef || slideRef.kind !== "map";
  const embedRef =
    (slideRef?.kind === "map" ? slideRef : null) ||
    (block.embedRef?.kind === "map" ? block.embedRef : null) ||
    null;
  const mapBlockId = embedRef?.kind === "map" ? embedRef.blockId : null;
  const designCam =
    block.designEmbed?.type === "map-embed" &&
    (block.designEmbed as DesignMapEmbedBlock).mapBlockId === mapBlockId
      ? (block.designEmbed as DesignMapEmbedBlock).camera
      : null;
  const camera = slide?.camera || designCam || null;
  return { embedRef, camera, mapBlockId, inheritsMap };
}

function panelWidthClass(
  size: StorymapImmersiveConfig["panelSize"],
): string {
  switch (size) {
    case "narrow":
      return "md:w-[min(280px,34%)]";
    case "wide":
      return "md:w-[min(440px,48%)]";
    case "medium":
    default:
      return "md:w-[min(360px,40%)]";
  }
}

function ImmersiveNavControls({
  slides,
  idx,
  nav,
  kindLabel,
  onGo,
}: {
  slides: StorymapSlide[];
  idx: number;
  nav: StorymapImmersiveConfig["nav"];
  kindLabel: string;
  onGo: (i: number) => void;
}) {
  if (slides.length < 2) return null;

  if (nav === "tabs") {
    return (
      <div className="no-scrollbar flex gap-1.5 overflow-x-auto border-b border-zinc-100 bg-white/90 px-3 py-2">
        {slides.map((s, i) => (
          <button
            key={s.id}
            type="button"
            onClick={() => onGo(i)}
            className={`shrink-0 rounded-full border px-3 py-1 text-[11px] ${
              i === idx
                ? "border-teal-700 bg-teal-700 text-white"
                : "border-teal-200 text-teal-800 hover:bg-teal-50"
            }`}
          >
            {s.title || `Stop ${i + 1}`}
          </button>
        ))}
      </div>
    );
  }

  if (nav === "arrows") {
    return (
      <div className="flex items-center justify-between gap-2 border-t border-teal-900/20 bg-teal-950 px-3 py-2">
        <button
          type="button"
          className="rounded bg-teal-800 px-2 py-1 text-[11px] text-teal-100 hover:bg-teal-700 disabled:opacity-40"
          disabled={idx <= 0}
          onClick={() => onGo(idx - 1)}
        >
          Previous
        </button>
        <span className="text-[10px] text-teal-200/80">
          {idx + 1} / {slides.length}
        </span>
        <button
          type="button"
          className="rounded bg-teal-800 px-2 py-1 text-[11px] text-teal-100 hover:bg-teal-700 disabled:opacity-40"
          disabled={idx >= slides.length - 1}
          onClick={() => onGo(idx + 1)}
        >
          Next
        </button>
      </div>
    );
  }

  if (nav === "rail") {
    return null; // rendered beside content
  }

  // dots (default)
  return (
    <div className="flex items-center gap-2 border-t border-teal-900/20 bg-teal-950 px-3 py-2">
      <span className="text-[10px] font-semibold tracking-wide text-teal-200/80 uppercase">
        {kindLabel}
      </span>
      <div className="no-scrollbar flex gap-1.5 overflow-x-auto">
        {slides.map((s, i) => (
          <button
            key={s.id}
            type="button"
            onClick={() => onGo(i)}
            className={`min-w-[2rem] rounded px-2 py-1 text-[10px] ${
              i === idx
                ? "bg-teal-500 text-white"
                : "bg-teal-900 text-teal-100 hover:bg-teal-800"
            }`}
          >
            {i + 1}
          </button>
        ))}
      </div>
    </div>
  );
}

function ImmersiveNarrative({
  slide,
  block,
  slides,
  editing,
  onPatch,
  compact,
}: {
  slide: StorymapSlide | undefined;
  block: StorymapBlock;
  slides: StorymapSlide[];
  editing?: boolean;
  onPatch?: (p: Partial<StorymapBlock>) => void;
  compact?: boolean;
}) {
  return (
    <>
      <EditableField
        editing={editing}
        value={slide?.title || block.title}
        onChange={(v) => {
          if (!slide || !onPatch) return;
          onPatch({
            slides: slides.map((s) =>
              s.id === slide.id ? { ...s, title: v } : s,
            ),
          });
        }}
        className={compact ? "text-lg font-semibold" : "text-xl font-semibold"}
        style={{ fontFamily: "var(--sm-display)", fontSize: "var(--sm-heading-size)" }}
      />
      <EditableField
        editing={editing}
        multiline
        value={slide?.body || block.body}
        onChange={(v) => {
          if (!slide || !onPatch) return;
          onPatch({
            slides: slides.map((s) =>
              s.id === slide.id ? { ...s, body: v } : s,
            ),
          });
        }}
        className={`mt-3 leading-relaxed ${compact ? "" : "flex-1"}`}
        style={{ color: "var(--sm-muted)", fontFamily: "var(--sm-body)", fontSize: "var(--sm-body-size)" }}
      />
    </>
  );
}

function ImmersiveBlock({
  block,
  ctx,
  editing,
  onPatch,
  onCameraCommit,
  onActiveSlideChange,
}: {
  block: StorymapBlock;
  ctx: StorymapRenderContext;
  editing?: boolean;
  onPatch?: (p: Partial<StorymapBlock>) => void;
  onCameraCommit?: (camera: DesignMapEmbedBlock["camera"]) => void;
  onActiveSlideChange?: (slideId: string | null) => void;
}) {
  const slides = block.slides || [];
  const [idx, setIdx] = useState(0);
  const slide = slides[idx] || slides[0];
  const resolved = resolveImmersiveSlide(block, slide);
  const immersive =
    block.immersive || defaultImmersiveConfig(block.kind) || {
      layout: "dock-left" as StorymapImmersiveLayout,
      nav: "dots" as const,
      panelSize: "medium" as const,
    };
  const layout = immersive.layout;
  const nav = immersive.nav;
  const designForMap =
    resolved.mapBlockId &&
    block.designEmbed?.type === "map-embed" &&
    (block.designEmbed as DesignMapEmbedBlock).mapBlockId ===
      resolved.mapBlockId
      ? block.designEmbed
      : resolved.inheritsMap
        ? block.designEmbed
        : null;

  useEffect(() => {
    onActiveSlideChange?.(slide?.id || null);
  }, [slide?.id, onActiveSlideChange]);

  function goTo(next: number) {
    setIdx(Math.max(0, Math.min(slides.length - 1, next)));
  }

  const mapPane = (
    <AssetShell
      refData={resolved.embedRef}
      designEmbed={designForMap}
      placeholderFor="map"
      storyBlockId={block.id}
      ctx={ctx}
      height={layout === "stack" ? 320 : 420}
      cameraOverride={resolved.camera}
      animateCamera
      mapInstanceKey={resolved.mapBlockId || "empty"}
      onCameraCommit={onCameraCommit}
      editing={editing}
    />
  );

  const kindLabel =
    block.kind === "map-tour"
      ? "Map Tour"
      : block.kind === "timeline"
        ? "Timeline"
        : "Sidecar";

  const floatCard = (
    <div
      className={`no-scrollbar pointer-events-auto max-h-[70%] w-[min(100%,320px)] overflow-y-auto border border-white/40 bg-white/95 p-5 shadow-lg backdrop-blur ${
        immersive.panelSize === "wide"
          ? "md:w-[min(100%,400px)]"
          : immersive.panelSize === "narrow"
            ? "md:w-[min(100%,260px)]"
            : ""
      }`}
    >
      <ImmersiveNarrative
        slide={slide}
        block={block}
        slides={slides}
        editing={editing}
        onPatch={onPatch}
        compact
      />
      {nav === "arrows" && slides.length > 1 ? (
        <div className="mt-4 flex items-center justify-between gap-2">
          <button
            type="button"
            className="rounded border border-teal-200 px-2 py-1 text-[11px] text-teal-800 disabled:opacity-40"
            disabled={idx <= 0}
            onClick={() => goTo(idx - 1)}
          >
            Prev
          </button>
          <span className="text-[10px] text-zinc-400">
            {idx + 1}/{slides.length}
          </span>
          <button
            type="button"
            className="rounded border border-teal-200 px-2 py-1 text-[11px] text-teal-800 disabled:opacity-40"
            disabled={idx >= slides.length - 1}
            onClick={() => goTo(idx + 1)}
          >
            Next
          </button>
        </div>
      ) : null}
    </div>
  );

  const dockPanel = (
    <aside
      className={`flex flex-col border-zinc-100 bg-gradient-to-b from-teal-50/50 to-white p-6 ${panelWidthClass(immersive.panelSize)} ${
        layout === "dock-right"
          ? "border-t md:border-t-0 md:border-l"
          : "border-b md:border-r md:border-b-0"
      }`}
    >
      <ImmersiveNarrative
        slide={slide}
        block={block}
        slides={slides}
        editing={editing}
        onPatch={onPatch}
      />
      {slides.length > 1 && (nav === "arrows" || nav === "dots") ? (
        <div className="mt-4 flex items-center gap-2">
          <button
            type="button"
            className="rounded border border-teal-200 p-1 text-teal-700 hover:bg-teal-50"
            onClick={() => goTo(idx - 1)}
          >
            <ChevronUp className="size-4" />
          </button>
          <button
            type="button"
            className="rounded border border-teal-200 p-1 text-teal-700 hover:bg-teal-50"
            onClick={() => goTo(idx + 1)}
          >
            <ChevronDown className="size-4" />
          </button>
          <span className="text-[11px] text-zinc-400">
            {idx + 1} / {slides.length}
          </span>
          {resolved.inheritsMap && slide?.camera ? (
            <span className="ml-auto text-[10px] text-teal-700/80">
              View set
            </span>
          ) : null}
        </div>
      ) : null}
    </aside>
  );

  const rail = nav === "rail" && slides.length > 1 ? (
    <nav className="no-scrollbar flex max-h-[420px] w-36 shrink-0 flex-col gap-1 overflow-y-auto border-r border-teal-100 bg-teal-50/40 p-2">
      {slides.map((s, i) => (
        <button
          key={s.id}
          type="button"
          onClick={() => goTo(i)}
          className={`rounded px-2 py-1.5 text-left text-[11px] leading-snug ${
            i === idx
              ? "bg-teal-700 text-white"
              : "text-teal-900 hover:bg-teal-100"
          }`}
        >
          {s.title || `Slide ${i + 1}`}
        </button>
      ))}
    </nav>
  ) : null;

  let body: ReactNode;

  if (layout === "stack") {
    body = (
      <div className="flex flex-col">
        {nav === "tabs" ? (
          <ImmersiveNavControls
            slides={slides}
            idx={idx}
            nav={nav}
            kindLabel={kindLabel}
            onGo={goTo}
          />
        ) : null}
        <div className="flex">
          {rail}
          <div className="min-w-0 flex-1 space-y-3 p-4">
            <ImmersiveNarrative
              slide={slide}
              block={block}
              slides={slides}
              editing={editing}
              onPatch={onPatch}
            />
            <div className="overflow-hidden rounded border border-zinc-200">
              {mapPane}
            </div>
          </div>
        </div>
        {nav !== "tabs" && nav !== "rail" ? (
          <ImmersiveNavControls
            slides={slides}
            idx={idx}
            nav={nav}
            kindLabel={kindLabel}
            onGo={goTo}
          />
        ) : null}
      </div>
    );
  } else if (
    layout === "float-left" ||
    layout === "float-right" ||
    layout === "float-center"
  ) {
    body = (
      <div className="relative min-h-[420px]">
        {nav === "tabs" ? (
          <div className="absolute inset-x-0 top-0 z-20">
            <ImmersiveNavControls
              slides={slides}
              idx={idx}
              nav={nav}
              kindLabel={kindLabel}
              onGo={goTo}
            />
          </div>
        ) : null}
        <div className="absolute inset-0">{mapPane}</div>
        <div
          className={`pointer-events-none absolute inset-0 z-10 flex p-4 md:p-6 ${
            layout === "float-right"
              ? "items-center justify-end"
              : layout === "float-center"
                ? "items-center justify-center"
                : "items-center justify-start"
          } ${nav === "tabs" ? "pt-14" : ""}`}
        >
          {floatCard}
        </div>
        {nav !== "tabs" && nav !== "rail" ? (
          <div className="absolute inset-x-0 bottom-0 z-20">
            <ImmersiveNavControls
              slides={slides}
              idx={idx}
              nav={nav}
              kindLabel={kindLabel}
              onGo={goTo}
            />
          </div>
        ) : null}
        {rail ? (
          <div className="absolute top-3 left-3 z-20 max-h-[70%] overflow-hidden border border-white/50 bg-white/95 shadow">
            {rail}
          </div>
        ) : null}
      </div>
    );
  } else {
    // dock-left / dock-right
    body = (
      <div className="flex flex-col">
        {nav === "tabs" ? (
          <ImmersiveNavControls
            slides={slides}
            idx={idx}
            nav={nav}
            kindLabel={kindLabel}
            onGo={goTo}
          />
        ) : null}
        <div className="flex min-h-[420px] flex-col md:flex-row">
          {rail}
          {layout === "dock-right" ? (
            <>
              <div className="relative min-h-[280px] min-w-0 flex-1">
                {mapPane}
              </div>
              {dockPanel}
            </>
          ) : (
            <>
              {dockPanel}
              <div className="relative min-h-[280px] min-w-0 flex-1">
                {mapPane}
              </div>
            </>
          )}
        </div>
        {nav !== "tabs" && nav !== "rail" ? (
          <ImmersiveNavControls
            slides={slides}
            idx={idx}
            nav={nav}
            kindLabel={kindLabel}
            onGo={goTo}
          />
        ) : null}
      </div>
    );
  }

  return (
    <div
      className="overflow-hidden border border-teal-200/50 bg-white shadow-sm"
    >
      {body}
    </div>
  );
}

function SwipeBlock({
  block,
  ctx,
  editing = false,
  onCameraCommit,
}: {
  block: StorymapBlock;
  ctx: StorymapRenderContext;
  editing?: boolean;
  onCameraCommit?: (
    camera: DesignMapEmbedBlock["camera"],
    surface?: "swipe-left" | "swipe-right",
  ) => void;
}) {
  const [pos, setPos] = useState(50);
  const sceneRef = useRef<HTMLDivElement>(null);
  const left = block.swipe?.left || null;
  const right = block.swipe?.right || null;

  function updateFromPointer(clientX: number) {
    const rect = sceneRef.current?.getBoundingClientRect();
    if (!rect?.width) return;
    setPos(
      Math.min(95, Math.max(5, ((clientX - rect.left) / rect.width) * 100)),
    );
  }

  return (
    <div
      ref={sceneRef}
      className="relative h-[min(76vh,680px)] min-h-[440px] w-full overflow-hidden bg-zinc-100 shadow-sm"
    >
      <div className="absolute inset-0">
        <AssetShell
          refData={right}
          placeholderFor="map"
          storyBlockId={block.id}
          mapSurfaceId={`${block.id}:swipe-right`}
          ctx={ctx}
          height={680}
          editing={editing}
          mapInstanceKey={`swipe-right:${right?.blockId || "empty"}`}
          onCameraCommit={(camera) =>
            onCameraCommit?.(camera, "swipe-right")
          }
        />
      </div>
      <div
        className="absolute inset-0 overflow-hidden"
        style={{ width: `${pos}%` }}
      >
        <div
          className="h-full"
          style={{ width: `${10000 / Math.max(pos, 1)}%` }}
        >
          <AssetShell
            refData={left}
            placeholderFor="map"
            storyBlockId={block.id}
            mapSurfaceId={`${block.id}:swipe-left`}
            ctx={ctx}
            height={680}
            editing={editing}
            mapInstanceKey={`swipe-left:${left?.blockId || "empty"}`}
            onCameraCommit={(camera) =>
              onCameraCommit?.(camera, "swipe-left")
            }
          />
        </div>
      </div>

      <span className="pointer-events-none absolute top-4 left-4 z-20 rounded-sm bg-zinc-950/75 px-2.5 py-1 text-[10px] font-semibold tracking-wide text-white uppercase shadow-sm backdrop-blur">
        {block.swipe?.labelLeft || "Left"}
      </span>
      <span className="pointer-events-none absolute top-4 right-4 z-20 rounded-sm bg-zinc-950/75 px-2.5 py-1 text-[10px] font-semibold tracking-wide text-white uppercase shadow-sm backdrop-blur">
        {block.swipe?.labelRight || "Right"}
      </span>

      <div
        role="slider"
        tabIndex={0}
        aria-label="Compare left and right maps"
        aria-valuemin={5}
        aria-valuemax={95}
        aria-valuenow={Math.round(pos)}
        draggable={false}
        className="absolute inset-y-0 z-30 w-8 -translate-x-1/2 cursor-ew-resize touch-none outline-none"
        style={{ left: `${pos}%` }}
        onPointerDown={(event) => {
          event.preventDefault();
          event.stopPropagation();
          event.currentTarget.setPointerCapture(event.pointerId);
          updateFromPointer(event.clientX);
        }}
        onPointerMove={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.preventDefault();
            event.stopPropagation();
            updateFromPointer(event.clientX);
          }
        }}
        onPointerUp={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
          }
        }}
        onPointerCancel={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
          }
        }}
        onDragStart={(event) => {
          event.preventDefault();
          event.stopPropagation();
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft") {
            event.preventDefault();
            setPos((value) => Math.max(5, value - 2));
          } else if (event.key === "ArrowRight") {
            event.preventDefault();
            setPos((value) => Math.min(95, value + 2));
          }
        }}
      >
        <div className="pointer-events-none absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-white shadow-[0_0_0_1px_rgba(0,0,0,0.2)]" />
        <div className="pointer-events-none absolute top-1/2 left-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center gap-0.5 rounded-sm border border-white bg-white px-1 py-1 shadow-[0_1px_6px_rgba(0,0,0,0.28)]">
          <span className="block h-2.5 w-1 rounded-[1px] bg-zinc-700" />
          <span className="block h-2.5 w-1 rounded-[1px] bg-zinc-700" />
        </div>
      </div>
    </div>
  );
}

function SidecarBlock(props: {
  block: StorymapBlock;
  ctx: StorymapRenderContext;
  editing?: boolean;
  onPatch?: (p: Partial<StorymapBlock>) => void;
  onCameraCommit?: (
    camera: DesignMapEmbedBlock["camera"],
    surface?: "swipe-left" | "swipe-right",
  ) => void;
  onActiveSlideChange?: (slideId: string | null) => void;
}) {
  return <ImmersiveBlock {...props} />;
}

function TimelineBlock(props: {
  block: StorymapBlock;
  ctx: StorymapRenderContext;
  editing?: boolean;
  onPatch?: (p: Partial<StorymapBlock>) => void;
  onCameraCommit?: (
    camera: DesignMapEmbedBlock["camera"],
    surface?: "swipe-left" | "swipe-right",
  ) => void;
  onActiveSlideChange?: (slideId: string | null) => void;
}) {
  return <ImmersiveBlock {...props} />;
}

export function StorymapBlockView({
  block,
  doc,
  ctx,
  editing,
  onPatch,
  onDocPatch,
  onCameraCommit,
  onActiveSlideChange,
  stacked,
  canvasEditing,
  onFocusEdit,
  onPickImageMedia,
  onPickMapAsset,
  onPreviewMedia,
}: {
  block: StorymapBlock;
  doc: StorymapDocument;
  ctx: StorymapRenderContext;
  editing?: boolean;
  onPatch?: (p: Partial<StorymapBlock>) => void;
  onDocPatch?: (p: Partial<StorymapDocument>) => void;
  onCameraCommit?: (
    camera: DesignMapEmbedBlock["camera"],
    surface?: "swipe-left" | "swipe-right",
  ) => void;
  onActiveSlideChange?: (slideId: string | null) => void;
  /** True when this block shares a horizontal row with neighbors. */
  stacked?: boolean;
  /** Storymap editor is open (even if this block isn't the active selection). */
  canvasEditing?: boolean;
  onFocusEdit?: () => void;
  onPickImageMedia?: () => void;
  onPickMapAsset?: () => void;
  onPreviewMedia?: (item: StorymapMediaLightboxItem) => void;
}) {
  const type = resolvedStorymapType(doc);
  if (
    !editing &&
    block.kind === "text" &&
    !(block.titleVisible !== false && (block.title || "").trim()) &&
    !(block.body || "").trim()
  ) {
    return null;
  }
  if (block.kind === "introduction") {
    return (
      <IntroductionBlock
        block={block}
        doc={doc}
        ctx={ctx}
        editing={editing}
        onPatch={onPatch}
        onDocPatch={onDocPatch}
        onCameraCommit={onCameraCommit}
        onFocusEdit={onFocusEdit}
      />
    );
  }

  if (block.kind === "separator") {
    const divider = block.divider || {
      color: "#d4d4d8",
      style: "solid" as const,
      thickness: 1,
      width: 100,
    };
    return (
      <div
        id={`sm-${block.id}`}
        className={`flex justify-center px-6 py-6 ${widthClass(
          isStorymapFullBleedKind(block.kind) ? "full" : block.width,
          stacked,
        )}`}
      >
        <hr
          className="m-0"
          style={{
            width: `${divider.width}%`,
            border: 0,
            borderTopColor: divider.color,
            borderTopStyle: divider.style,
            borderTopWidth:
              divider.style === "double"
                ? Math.max(3, divider.thickness)
                : divider.thickness,
          }}
        />
      </div>
    );
  }

  if (block.kind === "credits") {
    if (!doc.showCredits && !canvasEditing) return null;
    if (!doc.showCredits && canvasEditing) {
      return (
        <div
          id={`sm-${block.id}`}
          className="w-full border-t border-dashed border-zinc-200 px-6 py-4"
        >
          <p className="text-[12px] text-zinc-400">
            Credits are hidden on the published page. Turn them on in the
            Credits pane.
          </p>
        </div>
      );
    }
    const creditsPt = storymapCreditsBodySizePt(
      block.textStyle?.fontSize,
      type.bodySize,
    );
    const creditsFlow = compactStorymapCreditsBlankLines(
      block.body,
      storymapAlignedStyleRuns(block, creditsPt),
    );
    const cols = storymapCreditsColumns(doc);
    return (
      <footer
        id={`sm-${block.id}`}
        className="w-full border-t border-zinc-200 px-6 py-12"
      >
        <EditableField
          editing={editing}
          value={block.title || "Credits"}
          onChange={(v) => onPatch?.({ title: v })}
          onFocusEdit={onFocusEdit}
          dataStorymapHeading={block.id}
          className="text-lg font-semibold"
          style={{
            fontFamily: "var(--sm-display)",
            fontSize: "var(--sm-heading-size)",
            ...textCss(block.titleStyle),
            textAlign: cols > 1 ? "center" : block.titleStyle?.textAlign,
          }}
        />
        <StorymapRichBody
          blockId={block.id}
          editing={editing}
          value={creditsFlow.body}
          styleRuns={creditsFlow.styleRuns}
          placeholder="Data sources and attribution."
          citationAnchors
          onChange={
            onPatch
              ? (next) =>
                  onPatch({
                    body: next.body,
                    styleRuns: next.styleRuns,
                  })
              : undefined
          }
          onFocusEdit={onFocusEdit}
          className="sm-rt-credits mt-3"
          style={{
            fontFamily: "var(--sm-body)",
            fontSize: `${creditsPt}pt`,
            ...textCss(block.textStyle, creditsPt),
            color: block.textStyle?.color || "var(--sm-ink)",
            lineHeight:
              block.textStyle?.lineHeight ?? STORYMAP_CREDITS_LINE_HEIGHT,
            textAlign: "left",
            columnCount: cols,
            columnGap: cols > 1 ? "1.75rem" : undefined,
            ["--sm-credits-gap" as string]: `${STORYMAP_CREDITS_ENTRY_GAP_EM}em`,
          }}
        />
      </footer>
    );
  }

  const inner = (() => {
    switch (block.kind) {
      case "text": {
        const showHeading =
          block.titleVisible !== false &&
          (Boolean(editing) || Boolean((block.title || "").trim()));
        return (
          <div>
            <StorymapRichBody
              blockId={block.id}
              editing={editing}
              value={block.body}
              heading={
                showHeading
                  ? {
                      value: block.title || "",
                      placeholder: editing ? "New Heading" : "",
                      style: {
                        fontFamily: "var(--sm-display)",
                        fontSize: `${storymapHeadingSizePt(
                          block.titleStyle?.fontSize,
                          type.headingSize,
                        )}pt`,
                        fontWeight: block.titleStyle?.fontWeight ?? 600,
                        color: block.titleStyle?.color,
                        textAlign: block.textStyle?.textAlign || "left",
                        lineHeight: block.titleStyle?.lineHeight ?? 1.25,
                        ...textCss(
                          block.titleStyle,
                          storymapHeadingSizePt(
                            block.titleStyle?.fontSize,
                            type.headingSize,
                          ),
                        ),
                      },
                    }
                  : undefined
              }
              styleRuns={storymapAlignedStyleRuns(
                block,
                type.bodySize,
                type.headingSize,
              )}
              placeholder={editing ? "New Paragraph..." : undefined}
              bodyVisible={block.bodyVisible !== false}
              onChange={
                onPatch
                  ? (next) =>
                      onPatch({
                        body: next.body,
                        styleRuns: next.styleRuns,
                        ...(next.title !== undefined
                          ? { title: next.title }
                          : null),
                        ...(next.titleVisible !== undefined
                          ? { titleVisible: next.titleVisible }
                          : null),
                        ...(next.bodyVisible !== undefined
                          ? { bodyVisible: next.bodyVisible }
                          : null),
                      })
                  : undefined
              }
              onFocusEdit={onFocusEdit}
              className="leading-relaxed"
              style={{
                fontFamily: "var(--sm-body)",
                fontSize: `${storymapBodySizePt(
                  block.textStyle?.fontSize,
                  type.bodySize,
                )}pt`,
                color: "var(--sm-ink)",
                // Align / line-height are block-level so empty ghost text moves too.
                // Font/color/size stay on selection styleRuns only.
                textAlign: block.textStyle?.textAlign || "left",
                lineHeight: block.textStyle?.lineHeight,
              }}
            />
          </div>
        );
      }
      case "figure": {
        const designFigure =
          block.designEmbed?.type === "asset-embed" &&
          isFigureEmbed(block.designEmbed)
            ? block.designEmbed
            : null;
        const displayValue = designFigure
          ? resolveFigureValue(designFigure, {
              dynamicResolve: (raw) => resolveDynamicText(raw, ctx.dynamicCtx),
              geojsonByLayer: ctx.geojsonByLayer,
            })
          : resolveDynamicText(block.figure?.value || "—", ctx.dynamicCtx);
        const displayLabel = designFigure
          ? designFigure.variableLabel || ""
          : resolveDynamicText(block.figure?.label || "", ctx.dynamicCtx);
        const accent =
          designFigure?.figureColor ||
          block.figure?.color ||
          "var(--sm-accent)";
        return editing && !designFigure ? (
          <div className="space-y-2 text-center">
            <input
              value={block.figure?.value || ""}
              onChange={(e) =>
                onPatch?.({
                  figure: {
                    value: e.target.value,
                    label: block.figure?.label || "",
                    color: block.figure?.color,
                  },
                })
              }
              onClick={(e) => e.stopPropagation()}
              className="w-full border-0 bg-transparent text-center text-5xl font-semibold outline-none"
              style={{
                color: accent,
                fontFamily: "var(--sm-display)",
              }}
              placeholder="—"
            />
            <input
              value={block.figure?.label || ""}
              onChange={(e) =>
                onPatch?.({
                  figure: {
                    value: block.figure?.value || "",
                    label: e.target.value,
                    color: block.figure?.color,
                  },
                })
              }
              onClick={(e) => e.stopPropagation()}
              className="w-full border-0 bg-transparent text-center text-sm outline-none"
              style={{ color: "var(--sm-muted)" }}
              placeholder="Label"
            />
          </div>
        ) : (
          <div className="text-center">
            <p
              className="text-5xl font-semibold tracking-tight"
              style={{
                color: accent,
                fontFamily: "var(--sm-display)",
                fontSize: designFigure?.figureFontSize
                  ? `${designFigure.figureFontSize}px`
                  : undefined,
              }}
            >
              {displayValue}
            </p>
            {displayLabel ? (
              <p className="mt-2 text-sm" style={{ color: "var(--sm-muted)" }}>
                {displayLabel}
              </p>
            ) : null}
            {editing && designFigure ? (
              <p className="mt-2 text-[10px] text-zinc-400">
                Use Config to set From Data (count, extreme, or filter).
              </p>
            ) : null}
          </div>
        );
      }
      case "map":
      case "chart":
      case "table": {
        const caption = block.caption || {
          visible: true,
          text: block.body || "",
          style: null,
        };
        // Don't reserve empty title/caption shells — they shift media down
        // beside neighbors (especially in side-by-side rows).
        const showTitle =
          block.titleVisible !== false && Boolean((block.title || "").trim());
        const showCaption =
          caption.visible && Boolean((caption.text || "").trim());
        const edgePad =
          !stacked && block.width === "full" ? "px-8" : undefined;
        return (
          <div
            className={
              stacked && !showTitle
                ? "flex h-full min-h-0 flex-col justify-start"
                : undefined
            }
          >
            {showTitle ? (
              <EditableField
                editing={editing}
                value={block.title}
                onChange={(v) => onPatch?.({ title: v })}
                className={`mb-3 text-lg font-semibold ${edgePad || ""}`}
                style={{ fontFamily: "var(--sm-display)", fontSize: "var(--sm-heading-size)" }}
              />
            ) : null}
            <div className="relative overflow-visible" data-storymap-map-frame="">
              <AssetShell
                refData={block.embedRef}
                designEmbed={block.designEmbed}
                placeholderFor={block.kind}
                storyBlockId={block.id}
                ctx={ctx}
                height={block.kind === "map" ? 560 : 300}
                fill={block.kind === "map" ? "video" : "fixed"}
                aspect={
                  block.kind === "map" ? storymapMapFrameAspect(block) : undefined
                }
                onCameraCommit={onCameraCommit}
                editing={editing}
                onPickAsset={
                  block.kind === "map" && editing ? onPickMapAsset : undefined
                }
              />
            </div>
            {showCaption ? (
              <EditableField
                editing={editing}
                multiline
                value={caption.text}
                placeholder="Caption"
                onChange={(text) =>
                  onPatch?.({
                    caption: {
                      ...caption,
                      text,
                    },
                  })
                }
                className={`mt-2 ${edgePad || ""}`}
                style={{
                  color: "var(--sm-muted)",
                  fontFamily: caption.style?.fontFamily
                    ? fontStack(caption.style.fontFamily)
                    : "var(--sm-body)",
                  fontSize: caption.style?.fontSize
                    ? `${caption.style.fontSize}pt`
                    : "12px",
                  textAlign: caption.style?.textAlign || "left",
                }}
              />
            ) : null}
          </div>
        );
      }
      case "image": {
        const caption = block.caption || {
          visible: true,
          text: block.body || "",
          style: null,
        };
        const showTitle =
          block.titleVisible !== false && Boolean((block.title || "").trim());
        const showCaption =
          caption.visible && Boolean((caption.text || "").trim());
        const showCiteMark = Boolean(
          block.citationId &&
            (block.citationMark || "").trim() &&
            block.citationMarkVisible !== false,
        );
        const hasMedia = Boolean(
          block.media?.url ||
            block.media?.fileId ||
            block.media?.source === "stock",
        );
        return (
          <div
            className={
              stacked && !showTitle
                ? "flex h-full min-h-0 flex-col justify-center"
                : undefined
            }
          >
            {showTitle ? (
              <EditableField
                editing={editing}
                value={block.title}
                onChange={(v) => onPatch?.({ title: v })}
                className="mb-3 text-lg font-semibold"
                style={{ fontFamily: "var(--sm-display)", fontSize: "var(--sm-heading-size)" }}
              />
            ) : null}
            {hasMedia ? (
              <div
                className={`relative min-w-0 w-full overflow-hidden rounded border border-zinc-200/80 ${
                  editing && onPickImageMedia
                    ? "cursor-pointer"
                    : !editing && onPreviewMedia
                      ? "cursor-zoom-in"
                      : ""
                }`}
                title={
                  editing && onPickImageMedia
                    ? "Choose or change image"
                    : !editing && onPreviewMedia
                      ? "View larger"
                      : undefined
                }
                role={editing && onPickImageMedia ? "button" : undefined}
                tabIndex={editing && onPickImageMedia ? 0 : undefined}
                onClick={
                  editing && onPickImageMedia
                    ? (e) => {
                        e.stopPropagation();
                        onPickImageMedia();
                      }
                    : undefined
                }
                onKeyDown={
                  editing && onPickImageMedia
                    ? (e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          e.stopPropagation();
                          onPickImageMedia();
                        }
                      }
                    : undefined
                }
              >
                <CoverImage
                  media={block.media}
                  projectId={ctx.projectId}
                  frame="natural"
                  className="block h-auto w-full"
                  onPreview={!editing ? onPreviewMedia : undefined}
                />
                <MediaAttribution media={block.media} />
              </div>
            ) : block.embedRef || block.designEmbed ? (
              <AssetShell
                refData={block.embedRef}
                designEmbed={block.designEmbed}
                placeholderFor="image"
                storyBlockId={block.id}
                ctx={ctx}
                height={300}
                editing={editing}
              />
            ) : (
              <button
                type="button"
                className="block w-full text-left"
                disabled={!editing || !onPickImageMedia}
                onClick={(e) => {
                  e.stopPropagation();
                  onPickImageMedia?.();
                }}
              >
                <StorymapMediaPlaceholder
                  kind="media"
                  className="aspect-video w-full"
                  showCue={editing}
                  label={
                    editing
                      ? "Select an image — upload, link, or stock"
                      : undefined
                  }
                />
              </button>
            )}
            {showCaption || showCiteMark ? (
              <div
                className="mt-2 flex items-baseline gap-1.5"
                onClick={(e) => e.stopPropagation()}
              >
                {showCaption ? (
                  <EditableField
                    editing={editing}
                    multiline
                    value={caption.text}
                    placeholder="Caption"
                    onChange={(text) =>
                      onPatch?.({
                        caption: {
                          ...caption,
                          text,
                        },
                      })
                    }
                    className="min-w-0 flex-1"
                    style={{
                      color: "var(--sm-muted)",
                      fontFamily: caption.style?.fontFamily
                        ? fontStack(caption.style.fontFamily)
                        : "var(--sm-body)",
                      fontSize: caption.style?.fontSize
                        ? `${caption.style.fontSize}pt`
                        : "12px",
                      textAlign: caption.style?.textAlign || "left",
                    }}
                  />
                ) : (
                  <span className="min-w-0 flex-1" />
                )}
                {showCiteMark ? (
                  <CaptionCiteMark
                    citationId={block.citationAnchorId || block.citationId!}
                    mark={block.citationMark || ""}
                  />
                ) : null}
              </div>
            ) : null}
          </div>
        );
      }
      case "video":
      case "audio":
      case "embed":
        return (
          <div>
            {(block.title || editing) && (
              <EditableField
                editing={editing}
                value={block.title}
                onChange={(v) => onPatch?.({ title: v })}
                className="mb-3 text-lg font-semibold"
              />
            )}
            {block.media?.url ? (
              block.kind === "audio" ? (
                <audio controls className="w-full" src={block.media.url} />
              ) : block.kind === "video" ? (
                <video
                  controls
                  className="w-full border border-zinc-200"
                  src={block.media.url}
                />
              ) : (
                <iframe
                  title={block.title || "Embed"}
                  src={block.media.url}
                  className="h-[360px] w-full border border-zinc-200"
                />
              )
            ) : (
              <StorymapMediaPlaceholder
                kind="media"
                height={160}
                showCue={editing}
                label={
                  editing ? "Add a media URL in the block pane" : undefined
                }
              />
            )}
          </div>
        );
      case "sidecar":
        return (
          <SidecarBlock
            block={block}
            ctx={ctx}
            editing={editing}
            onPatch={onPatch}
            onCameraCommit={onCameraCommit}
            onActiveSlideChange={onActiveSlideChange}
          />
        );
      case "map-tour":
        return (
          <SidecarBlock
            block={block}
            ctx={ctx}
            editing={editing}
            onPatch={onPatch}
            onCameraCommit={onCameraCommit}
            onActiveSlideChange={onActiveSlideChange}
          />
        );
      case "swipe":
        return (
          <SwipeBlock
            block={block}
            ctx={ctx}
            editing={editing}
            onCameraCommit={onCameraCommit}
          />
        );
      case "timeline":
        return (
          <TimelineBlock
            block={block}
            ctx={ctx}
            editing={editing}
            onPatch={onPatch}
            onCameraCommit={onCameraCommit}
            onActiveSlideChange={onActiveSlideChange}
          />
        );
      default:
        return null;
    }
  })();

  return (
    <section
      id={`sm-${block.id}`}
      className={`relative z-0 ${
        block.kind === "swipe"
          ? "scroll-mt-12 px-0 pt-4 pb-3"
          : stacked
            ? "flex h-full scroll-mt-12 flex-col px-0 pt-4 pb-2"
            : block.width === "full"
              ? "scroll-mt-14 px-0 pt-5 pb-3"
              : "scroll-mt-14 px-8 pt-5 pb-3"
      } ${widthClass(
        isStorymapFullBleedKind(block.kind) ? "full" : block.width,
        stacked,
      )}`}
    >
      {inner}
    </section>
  );
}

export function StorymapCanvas({
  doc,
  ctx,
  editing,
  selectedId,
  onSelect,
  onEdit,
  onTextFocus,
  onDelete,
  onAddAfter,
  onPatchBlock,
  onDocPatch,
  onCameraCommit,
  onActiveSlideChange,
  onReorder,
  onMoveBlock,
  onPickImageMedia,
  onPickMapAsset,
  onShowCreditsChange,
  onCreditsColumnsChange,
  spellCheckEnabled = true,
  highlightCitations = false,
  onCitationDrop,
  onCitationMediaDrop,
}: {
  doc: StorymapDocument;
  ctx: StorymapRenderContext;
  editing?: boolean;
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  onEdit?: (id: string) => void;
  /** Fired when an editable text field is focused so the type ribbon opens. */
  onTextFocus?: (id: string) => void;
  onDelete?: (id: string) => void;
  onAddAfter?: (afterId: string) => void;
  onPatchBlock?: (id: string, patch: Partial<StorymapBlock>) => void;
  onDocPatch?: (p: Partial<StorymapDocument>) => void;
  onCameraCommit?: (
    blockId: string,
    camera: DesignMapEmbedBlock["camera"],
    surface?: "swipe-left" | "swipe-right",
  ) => void;
  onActiveSlideChange?: (blockId: string, slideId: string | null) => void;
  onReorder?: (next: StorymapDocument) => void;
  onMoveBlock?: (id: string, dir: -1 | 1) => void;
  /** Open Upload / URL / Stock dialog for an image block. */
  onPickImageMedia?: (blockId: string) => void;
  /** Open the map picker for an empty or bound Map block. */
  onPickMapAsset?: (blockId: string) => void;
  /** Toggle whether Credits appear on the published page. */
  onShowCreditsChange?: (show: boolean) => void;
  onCreditsColumnsChange?: (columns: StorymapCreditsColumns) => void;
  /** Project setting — browser spell check. Default true. */
  spellCheckEnabled?: boolean;
  /** Amber-highlight every inserted quote + in-text mark. */
  highlightCitations?: boolean;
  /** Drag a citation card onto a text block (same as Insert). */
  onCitationDrop?: (
    citationId: string,
    blockId: string,
    caret: number,
  ) => void;
  /** Drag a media citation onto teal drop bars (new image block). */
  onCitationMediaDrop?: (
    citationId: string,
    target: StorymapDropTarget,
  ) => void;
}) {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropHint, setDropHint] = useState<DropHint | null>(null);
  const [citeMediaOver, setCiteMediaOver] = useState(false);
  const [mediaLightbox, setMediaLightbox] =
    useState<StorymapMediaLightboxItem | null>(null);
  const draggingIdRef = useRef<string | null>(null);
  const dropHintRef = useRef<DropHint | null>(null);
  const canvasRootRef = useRef<HTMLDivElement | null>(null);
  useNativeSpellcheck(canvasRootRef, spellCheckEnabled !== false);
  const pointerDragRef = useRef<{
    id: string;
    pointerId: number;
    x0: number;
    y0: number;
    armed: boolean;
  } | null>(null);
  const rows = storymapLayoutRows(doc.blocks);

  function armDropHint(hint: DropHint | null) {
    dropHintRef.current = hint;
    setDropHint(hint);
  }

  useEffect(() => {
    function clearDragChrome() {
      draggingIdRef.current = null;
      dropHintRef.current = null;
      setDraggingId(null);
      setDropHint(null);
      setCiteMediaOver(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") clearDragChrome();
    }
    window.addEventListener("dragend", clearDragChrome);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("dragend", clearDragChrome);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  function setDragging(id: string | null) {
    draggingIdRef.current = id;
    setDraggingId(id);
  }

  /** Hit-test in viewport space so Fit/CSS `zoom` does not break reorder. */
  function hintFromClientPoint(clientX: number, clientY: number): DropHint | null {
    const root = canvasRootRef.current;
    if (!root) return null;
    const dragId = draggingIdRef.current;
    const blockEls = Array.from(
      root.querySelectorAll<HTMLElement>("[data-storymap-block]"),
    );
    for (const el of blockEls) {
      const id = el.getAttribute("data-storymap-block");
      if (!id || id === dragId) continue;
      const r = el.getBoundingClientRect();
      if (
        clientX < r.left ||
        clientX > r.right ||
        clientY < r.top ||
        clientY > r.bottom
      ) {
        continue;
      }
      const target = doc.blocks.find((b) => b.id === id);
      const rowIndex = Number(
        el.closest("[data-storymap-row]")?.getAttribute("data-storymap-row"),
      );
      const yRel = r.height > 0 ? (clientY - r.top) / r.height : 0.5;
      const xRel = r.width > 0 ? (clientX - r.left) / r.width : 0.5;
      if (target && canDropBeside(target) && yRel > 0.22 && yRel < 0.78) {
        if (xRel < 0.28) {
          return { kind: "beside", targetId: id, side: "before" };
        }
        if (xRel > 0.72) {
          return { kind: "beside", targetId: id, side: "after" };
        }
      }
      if (Number.isFinite(rowIndex) && rowIndex >= 0) {
        if (yRel < 0.28) {
          return { kind: "between-rows", beforeRowIndex: rowIndex };
        }
        return { kind: "between-rows", beforeRowIndex: rowIndex + 1 };
      }
    }
    const rowEls = Array.from(
      root.querySelectorAll<HTMLElement>("[data-storymap-row]"),
    );
    if (!rowEls.length) return null;
    for (let i = 0; i < rowEls.length; i += 1) {
      const r = rowEls[i]!.getBoundingClientRect();
      if (clientY < r.top + r.height / 2) {
        return { kind: "between-rows", beforeRowIndex: i };
      }
    }
    return { kind: "between-rows", beforeRowIndex: rowEls.length };
  }

  function autoScrollCanvas(clientY: number) {
    const scroller = canvasRootRef.current?.closest(
      "[data-storymap-scroll]",
    );
    if (!(scroller instanceof HTMLElement)) return;
    const r = scroller.getBoundingClientRect();
    const edge = 48;
    if (clientY < r.top + edge) scroller.scrollTop -= 18;
    else if (clientY > r.bottom - edge) scroller.scrollTop += 18;
  }

  function onGripPointerDown(
    event: ReactPointerEvent<HTMLElement>,
    blockId: string,
  ) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    pointerDragRef.current = {
      id: blockId,
      pointerId: event.pointerId,
      x0: event.clientX,
      y0: event.clientY,
      armed: false,
    };
    draggingIdRef.current = blockId;
  }

  function onGripPointerMove(event: ReactPointerEvent<HTMLElement>) {
    const drag = pointerDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dist = Math.hypot(event.clientX - drag.x0, event.clientY - drag.y0);
    if (!drag.armed) {
      if (dist < 5) return;
      drag.armed = true;
      setDraggingId(drag.id);
    }
    event.preventDefault();
    autoScrollCanvas(event.clientY);
    armDropHint(hintFromClientPoint(event.clientX, event.clientY));
  }

  function onGripPointerUp(event: ReactPointerEvent<HTMLElement>) {
    const drag = pointerDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    pointerDragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (!drag.armed) {
      draggingIdRef.current = null;
      return;
    }
    applyDrop(dropHintRef.current, drag.id);
    setDragging(null);
    armDropHint(null);
  }

  function onGripPointerCancel(event: ReactPointerEvent<HTMLElement>) {
    const drag = pointerDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    pointerDragRef.current = null;
    setDragging(null);
    armDropHint(null);
  }

  function applyDrop(hint: DropHint | null, dragId: string | null) {
    if (!hint || !dragId || !onReorder) return;
    onReorder(placeStorymapBlock(doc, dragId, hint));
    setDragging(null);
    armDropHint(null);
  }

  /** Prefer the glowing target so a drop still lands if release is on the bar edge. */
  function commitDrop(event: DragEvent, fallback?: DropHint | null) {
    event.preventDefault();
    event.stopPropagation();
    const hint = dropHintRef.current ?? fallback ?? null;
    if (tryCitationMediaDrop(event, hint)) return;
    applyDrop(
      hint,
      draggingIdRef.current ||
        event.dataTransfer.getData("text/storymap-block") ||
        null,
    );
  }

  function armBetweenRows(event: DragEvent, beforeRowIndex: number) {
    event.preventDefault();
    event.stopPropagation();
    if (dragHasCitationMedia(event)) {
      event.dataTransfer.dropEffect = "copy";
      armDropHint({ kind: "between-rows", beforeRowIndex });
      return;
    }
    if (!draggingIdRef.current) return;
    event.dataTransfer.dropEffect = "move";
    armDropHint({ kind: "between-rows", beforeRowIndex });
  }

  function tryCitationMediaDrop(event: DragEvent, hint: DropHint | null): boolean {
    if (!hint || !onCitationMediaDrop) return false;
    const mediaId = citationMediaIdFromDrop(event);
    if (!mediaId) return false;
    onCitationMediaDrop(mediaId, hint);
    setCiteMediaOver(false);
    armDropHint(null);
    return true;
  }

  function canDropBeside(target: StorymapBlock): boolean {
    const dragId = draggingId;
    if (!dragId || dragId === target.id) return false;
    const dragged = doc.blocks.find((block) => block.id === dragId);
    if (
      !dragged ||
      !canStorymapStackHorizontally(dragged.kind) ||
      !canStorymapStackHorizontally(target.kind)
    ) {
      return false;
    }
    const targetRow = rows.find((row) =>
      row.some((block) => block.id === target.id),
    );
    const occupiedAfterMove = (targetRow || []).filter(
      (block) => block.id !== dragId,
    ).length;
    return occupiedAfterMove < STORYMAP_MAX_STACKED_BLOCKS;
  }

  function canDropMediaBeside(target: StorymapBlock): boolean {
    if (!citeMediaOver || !onCitationMediaDrop) return false;
    if (target.kind === "introduction" || target.kind === "credits") {
      return false;
    }
    if (!canStorymapStackHorizontally(target.kind)) return false;
    const targetRow = rows.find((row) =>
      row.some((block) => block.id === target.id),
    );
    return (targetRow?.length || 0) < STORYMAP_MAX_STACKED_BLOCKS;
  }

  function renderBlockChrome(block: StorymapBlock, stacked: boolean) {
    const selected = selectedId === block.id;
    const protectedFromDelete = block.kind === "introduction";
    const fixedPosition =
      block.kind === "introduction" || block.kind === "credits";
    const fullBleed = isStorymapFullBleedKind(block.kind);
    const canMoveUp =
      !fixedPosition && canMoveStorymapBlock(doc, block.id, -1);
    const canMoveDown =
      !fixedPosition && canMoveStorymapBlock(doc, block.id, 1);
    const showBesideZones =
      (Boolean(draggingId) && canDropBeside(block)) ||
      canDropMediaBeside(block);
    const rowIndex = rows.findIndex((row) =>
      row.some((entry) => entry.id === block.id),
    );
    const showRowEdgeZones =
      rowIndex >= 0 &&
      draggingId !== block.id &&
      (Boolean(draggingId) || citeMediaOver);

    return (
      <div
        key={block.id}
        className={`group/block relative min-w-0 ${
          stacked ? "flex h-full flex-1 flex-col" : "w-full"
        } ${
          fullBleed ? "w-full" : ""
        } ${
          selected || draggingId === block.id ? "z-50" : "z-0"
        }`}
      >
        {editing ? (
          <div
            className={`absolute top-0 left-0 z-50 -translate-y-[calc(100%+2px)] transition-opacity ${
              selected || draggingId === block.id
                ? "pointer-events-auto opacity-100"
                : "pointer-events-none opacity-0"
            }`}
            // Bridge so the mouse can travel from the block into the ribbon
            // without falling through to the previous row (e.g. Introduction).
            style={{ paddingBottom: 6, marginBottom: -6 }}
            onMouseDown={(e) => {
              // Keep this block selected while engaging the ribbon.
              e.stopPropagation();
              onSelect?.(block.id);
            }}
          >
            <div
              className="pointer-events-auto flex items-center gap-0.5 rounded-full border border-teal-200 bg-white px-1.5 py-1 shadow-md"
              onMouseDown={(e) => e.stopPropagation()}
            >
              {!fixedPosition ? (
                <span
                  className="relative z-10 cursor-grab touch-none select-none rounded p-1 text-teal-700 active:cursor-grabbing"
                  title="Drag to reorder — drop on a glowing bar between blocks"
                  role="button"
                  aria-label="Drag to reorder"
                  onPointerDown={(e) => onGripPointerDown(e, block.id)}
                  onPointerMove={onGripPointerMove}
                  onPointerUp={onGripPointerUp}
                  onPointerCancel={onGripPointerCancel}
                >
                  <GripVertical className="size-4" />
                </span>
              ) : null}
              {!fixedPosition && onMoveBlock ? (
                <>
                  <button
                    type="button"
                    disabled={!canMoveUp}
                    className="rounded p-0.5 text-teal-800 disabled:opacity-30 hover:enabled:bg-teal-50"
                    title="Move up (side-by-side: right → left → above)"
                    onClick={(e) => {
                      e.stopPropagation();
                      onMoveBlock(block.id, -1);
                    }}
                  >
                    <ChevronUp className="size-3.5" strokeWidth={2.25} />
                  </button>
                  <button
                    type="button"
                    disabled={!canMoveDown}
                    className="rounded p-0.5 text-teal-800 disabled:opacity-30 hover:enabled:bg-teal-50"
                    title="Move down (side-by-side: left → right → below)"
                    onClick={(e) => {
                      e.stopPropagation();
                      onMoveBlock(block.id, 1);
                    }}
                  >
                    <ChevronDown className="size-3.5" strokeWidth={2.25} />
                  </button>
                </>
              ) : null}
              <span className="px-1 text-[9px] font-semibold tracking-wide text-teal-800/80 uppercase">
                {block.kind === "separator" ? "divider" : block.kind}
              </span>
              {block.kind === "credits" ? (
                <>
                <button
                  type="button"
                  aria-pressed={doc.showCredits}
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10.5px] font-medium ${
                    doc.showCredits
                      ? "bg-teal-700 text-white hover:bg-teal-800"
                      : "border border-teal-200 bg-white text-teal-800 hover:bg-teal-50"
                  }`}
                  title={
                    doc.showCredits
                      ? "Credits visible on published page — click to hide"
                      : "Credits hidden on published page — click to show"
                  }
                  onClick={(e) => {
                    e.stopPropagation();
                    onShowCreditsChange?.(!doc.showCredits);
                  }}
                >
                  {doc.showCredits ? (
                    <Eye className="size-3" strokeWidth={2} />
                  ) : (
                    <EyeOff className="size-3" strokeWidth={2} />
                  )}
                  {doc.showCredits ? "Shown" : "Hidden"}
                </button>
                {([1, 2, 3] as const).map((n) => {
                  const Icon = n === 1 ? Minus : n === 2 ? Equal : Menu;
                  const on = storymapCreditsColumns(doc) === n;
                  return (
                    <button
                      key={n}
                      type="button"
                      aria-pressed={on}
                      title={
                        n === 1
                          ? "Single column"
                          : n === 2
                            ? "Two columns"
                            : "Three columns"
                      }
                      aria-label={
                        n === 1
                          ? "Single column"
                          : n === 2
                            ? "Two columns"
                            : "Three columns"
                      }
                      className={`rounded-full p-1.5 ${
                        on
                          ? "bg-teal-700 text-white hover:bg-teal-800"
                          : "text-zinc-500 hover:bg-teal-50 hover:text-teal-800"
                      }`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onCreditsColumnsChange?.(n);
                      }}
                    >
                      <Icon className="size-3.5" strokeWidth={2} />
                    </button>
                  );
                })}
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 rounded-full bg-teal-700 px-2.5 py-1 text-[10.5px] font-medium text-white hover:bg-teal-800"
                    title="Edit block"
                    onClick={(e) => {
                      e.stopPropagation();
                      onEdit?.(block.id);
                    }}
                  >
                    <Pencil className="size-3" />
                    Edit
                  </button>
                  {onAddAfter ? (
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 rounded-full border border-teal-200 bg-white px-2.5 py-1 text-[10.5px] font-medium text-teal-800 hover:bg-teal-50"
                      title="Add a block (opens Add)"
                      onClick={(e) => {
                        e.stopPropagation();
                        onAddAfter(block.id);
                      }}
                    >
                      <Plus className="size-3" strokeWidth={2.25} />
                      Add
                    </button>
                  ) : null}
                </>
              )}
              {!protectedFromDelete ? (
                <button
                  type="button"
                  className="rounded-full p-1.5 text-zinc-500 hover:bg-red-50 hover:text-red-600"
                  title="Delete"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDelete?.(block.id);
                  }}
                >
                  <Trash2 className="size-3.5" />
                </button>
              ) : null}
            </div>
          </div>
        ) : null}

          <div
            className={`relative overflow-visible ${stacked ? "flex min-h-0 flex-1 flex-col" : ""} ${
              editing && selected
                ? "ring-2 ring-teal-600/70 ring-offset-2"
                : ""
            } ${draggingId === block.id ? "opacity-40" : ""}`}
            onClick={() => onSelect?.(block.id)}
          >
          {showRowEdgeZones ? (
            <>
              <div
                className="absolute inset-x-0 top-0 z-[35] h-[28%] min-h-[2.5rem]"
                onDragOver={(event) => armBetweenRows(event, rowIndex)}
                onDrop={(event) =>
                  commitDrop(event, {
                    kind: "between-rows",
                    beforeRowIndex: rowIndex,
                  })
                }
              />
              <div
                className="absolute inset-x-0 bottom-0 z-[35] h-[28%] min-h-[2.5rem]"
                onDragOver={(event) => armBetweenRows(event, rowIndex + 1)}
                onDrop={(event) =>
                  commitDrop(event, {
                    kind: "between-rows",
                    beforeRowIndex: rowIndex + 1,
                  })
                }
              />
            </>
          ) : null}
          {showBesideZones ? (
            <>
              <div
                className="absolute top-[28%] bottom-[28%] left-0 z-30 w-[28%] min-w-[3rem]"
                onDragOver={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  if (dragHasCitationMedia(event)) {
                    if (!canDropMediaBeside(block)) return;
                    event.dataTransfer.dropEffect = "copy";
                    armDropHint({
                      kind: "beside",
                      targetId: block.id,
                      side: "before",
                    });
                    return;
                  }
                  if (!canDropBeside(block)) return;
                  event.dataTransfer.dropEffect = "move";
                  armDropHint({
                    kind: "beside",
                    targetId: block.id,
                    side: "before",
                  });
                }}
                onDrop={(event) => {
                  commitDrop(event, {
                    kind: "beside",
                    targetId: block.id,
                    side: "before",
                  });
                }}
              >
                <div
                  className="absolute inset-y-3 left-1 w-1.5 rounded-full transition-all"
                  style={{
                    background:
                      dropHint?.kind === "beside" &&
                      dropHint.targetId === block.id &&
                      dropHint.side === "before"
                        ? DROP_ACCENT
                        : DROP_SOFT,
                    boxShadow:
                      dropHint?.kind === "beside" &&
                      dropHint.targetId === block.id &&
                      dropHint.side === "before"
                        ? `0 0 0 3px ${DROP_HOT}`
                        : undefined,
                    width:
                      dropHint?.kind === "beside" &&
                      dropHint.targetId === block.id &&
                      dropHint.side === "before"
                        ? 8
                        : 5,
                  }}
                  title="Drop to place on the left"
                />
              </div>
              <div
                className="absolute top-[28%] bottom-[28%] right-0 z-30 w-[28%] min-w-[3rem]"
                onDragOver={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  if (dragHasCitationMedia(event)) {
                    if (!canDropMediaBeside(block)) return;
                    event.dataTransfer.dropEffect = "copy";
                    armDropHint({
                      kind: "beside",
                      targetId: block.id,
                      side: "after",
                    });
                    return;
                  }
                  if (!canDropBeside(block)) return;
                  event.dataTransfer.dropEffect = "move";
                  armDropHint({
                    kind: "beside",
                    targetId: block.id,
                    side: "after",
                  });
                }}
                onDrop={(event) => {
                  commitDrop(event, {
                    kind: "beside",
                    targetId: block.id,
                    side: "after",
                  });
                }}
              >
                <div
                  className="absolute inset-y-3 right-1 w-1.5 rounded-full transition-all"
                  style={{
                    background:
                      dropHint?.kind === "beside" &&
                      dropHint.targetId === block.id &&
                      dropHint.side === "after"
                        ? DROP_ACCENT
                        : DROP_SOFT,
                    boxShadow:
                      dropHint?.kind === "beside" &&
                      dropHint.targetId === block.id &&
                      dropHint.side === "after"
                        ? `0 0 0 3px ${DROP_HOT}`
                        : undefined,
                    width:
                      dropHint?.kind === "beside" &&
                      dropHint.targetId === block.id &&
                      dropHint.side === "after"
                        ? 8
                        : 5,
                  }}
                  title="Drop to place on the right"
                />
              </div>
            </>
          ) : null}

          <StorymapBlockView
            block={block}
            doc={doc}
            ctx={ctx}
            editing={Boolean(editing)}
            stacked={stacked}
            canvasEditing={Boolean(editing)}
            onPatch={
              onPatchBlock ? (p) => onPatchBlock(block.id, p) : undefined
            }
            onDocPatch={onDocPatch}
            onFocusEdit={() => {
              onSelect?.(block.id);
              onTextFocus?.(block.id);
            }}
            onCameraCommit={
              onCameraCommit
                ? (camera, surface) =>
                    onCameraCommit(block.id, camera, surface)
                : undefined
            }
            onActiveSlideChange={
              onActiveSlideChange
                ? (slideId) => onActiveSlideChange(block.id, slideId)
                : undefined
            }
            onPickImageMedia={
              block.kind === "image" && onPickImageMedia
                ? () => onPickImageMedia(block.id)
                : undefined
            }
            onPickMapAsset={
              block.kind === "map" && onPickMapAsset
                ? () => onPickMapAsset(block.id)
                : undefined
            }
            onPreviewMedia={
              !editing ? (item) => setMediaLightbox(item) : undefined
            }
          />
          {block.kind === "map" && selected && onPatchBlock ? (
            <StorymapMapHeightHandle
              onAspect={(frameAspect) =>
                onPatchBlock(block.id, { frameAspect })
              }
            />
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <>
    <StorymapSpellCheckContext.Provider value={spellCheckEnabled}>
    <StorymapCsvCtx.Provider value={ctx}>
    <StorymapCiteUiContext.Provider
      value={{
        highlight: highlightCitations,
        onCitationDrop,
        onCitationMediaDrop: onCitationMediaDrop
          ? (citationId, afterBlockId) =>
              onCitationMediaDrop(citationId, {
                kind: "beside",
                targetId: afterBlockId,
                side: "after",
              })
          : undefined,
      }}
    >
    <div
      ref={canvasRootRef}
      spellCheck={spellCheckEnabled !== false}
      lang="en-US"
      className="min-h-full"
      onDragOverCapture={(e) => {
        if (draggingIdRef.current) {
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
          return;
        }
        if (dragHasCitationMedia(e) && onCitationMediaDrop) {
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
          if (!citeMediaOver) setCiteMediaOver(true);
        }
      }}
      onDragLeave={(e) => {
        const next = e.relatedTarget as Node | null;
        // Null relatedTarget is common during HTML5 drag — keep the glowing target.
        if (!next || e.currentTarget.contains(next)) return;
        setCiteMediaOver(false);
        armDropHint(null);
      }}
      onDropCapture={(e) => {
        if (!dropHintRef.current) return;
        commitDrop(e);
      }}
    >
    <StorymapThemeVars doc={doc} className="min-h-full">
      {draggingId || citeMediaOver ? (
        <div
          className={`sticky top-0 z-40 border-b px-4 py-1.5 text-center text-[11px] font-medium ${
            citeMediaOver
              ? "border-teal-200 bg-teal-50 text-teal-900"
              : "border-violet-200 bg-violet-50 text-violet-900"
          }`}
        >
          {citeMediaOver
            ? "Drop on a teal bar beside a block, or on a horizontal bar for a new row"
            : "Drop on a teal side bar to place beside · drop on a horizontal bar for a new row"}
        </div>
      ) : null}
      {rows.map((row, rowIndex) => {
        const stacked = row.length > 1;
        const fullBleedRow = isStorymapFullBleedRow(row);
        const afterIntro =
          rowIndex === 1 && rows[0]?.some((b) => b.kind === "introduction");
        const shares = stacked ? storymapRowColumnShares(row) : null;

        return (
          <div
            key={`row-${row.map((b) => b.id).join("-")}`}
            className={afterIntro ? "mt-4" : undefined}
          >
            {editing ? (
              <PurpleRowDrop
                active={
                  dropHint?.kind === "between-rows" &&
                  dropHint.beforeRowIndex === rowIndex
                }
                visible={Boolean(draggingId) || citeMediaOver}
                label={
                  rowIndex === 0
                    ? "Drop for full-width row"
                    : "Drop between blocks"
                }
                onDragOver={(e) => armBetweenRows(e, rowIndex)}
                onDrop={(e) =>
                  commitDrop(e, {
                    kind: "between-rows",
                    beforeRowIndex: rowIndex,
                  })
                }
              />
            ) : null}

            <div
              data-storymap-row={rowIndex}
              className={`${
                fullBleedRow ? "w-full" : STORYMAP_CONTENT_INSET_CLASS
              } ${
                stacked
                  ? "sm-story-stacked flex flex-col gap-0 md:flex-row md:items-stretch"
                  : ""
              }`}
            >
              {row.map((block, colIndex) => {
                const showColumnSplit =
                  Boolean(editing) &&
                  stacked &&
                  (block.kind === "image" || block.kind === "map") &&
                  selectedId === block.id &&
                  draggingId !== block.id &&
                  Boolean(onDocPatch);
                const edgePad =
                  !stacked
                    ? ""
                    : colIndex === 0
                      ? "px-8 md:pr-2"
                      : colIndex === row.length - 1
                        ? "px-8 md:pl-2"
                        : "px-8 md:px-2";
                return (
                <div
                  key={block.id}
                  data-storymap-block={block.id}
                  data-presence-focus={selectedId === block.id ? "1" : undefined}
                  className={`sm-story-cell ${edgePad}`}
                  style={
                    shares
                      ? ({
                          ["--sm-col"]: String(shares[colIndex]),
                        } as CSSProperties)
                      : undefined
                  }
                >
                  {renderBlockChrome(block, stacked)}
                  {showColumnSplit && colIndex > 0 ? (
                    <StorymapMediaColumnHandle
                      mediaId={block.id}
                      side="before"
                      doc={doc}
                      onDocPatch={onDocPatch!}
                    />
                  ) : null}
                  {showColumnSplit && colIndex < row.length - 1 ? (
                    <StorymapMediaColumnHandle
                      mediaId={block.id}
                      side="after"
                      doc={doc}
                      onDocPatch={onDocPatch!}
                    />
                  ) : null}
                </div>
                );
              })}
            </div>
          </div>
        );
      })}

      {editing ? (
        <PurpleRowDrop
          active={
            dropHint?.kind === "between-rows" &&
            dropHint.beforeRowIndex === rows.length
          }
          visible={Boolean(draggingId) || citeMediaOver}
          label="Drop at end"
          onDragOver={(e) => armBetweenRows(e, rows.length)}
          onDrop={(e) =>
            commitDrop(e, {
              kind: "between-rows",
              beforeRowIndex: rows.length,
            })
          }
        />
      ) : null}
    </StorymapThemeVars>
    </div>
    </StorymapCiteUiContext.Provider>
    </StorymapCsvCtx.Provider>
    </StorymapSpellCheckContext.Provider>
    {mediaLightbox ? (
      <StorymapMediaLightbox
        item={mediaLightbox}
        onClose={() => setMediaLightbox(null)}
      />
    ) : null}
    </>
  );
}

function PurpleRowDrop({
  active,
  visible,
  label,
  onDragOver,
  onDrop,
}: {
  active: boolean;
  visible: boolean;
  label?: string;
  onDragOver: (e: DragEvent) => void;
  onDrop: (e: DragEvent) => void;
}) {
  return (
    <div
      className={`relative flex items-center justify-center ${
        visible || active
          ? "z-40 -my-3 h-14 pointer-events-auto"
          : "z-20 h-2 pointer-events-none"
      }`}
      onDragOver={onDragOver}
      onDrop={onDrop}
    >
      {visible || active ? (
        <div
          className={`pointer-events-none flex w-full flex-col items-center gap-0.5 ${STORYMAP_CONTENT_INSET_CLASS}`}
          title={label || "Drop to place as full-width row"}
        >
          <div
            className="w-full rounded-full transition-all"
            style={{
              height: active ? 6 : 3,
              background: active ? DROP_ACCENT : DROP_SOFT,
              boxShadow: active ? `0 0 0 4px ${DROP_HOT}` : undefined,
            }}
          />
          {active && label ? (
            <span className="text-[9px] font-semibold tracking-wide text-violet-800 uppercase">
              {label}
            </span>
          ) : null}
        </div>
      ) : (
        <div className="h-full w-full" onDragOver={onDragOver} onDrop={onDrop} />
      )}
    </div>
  );
}
