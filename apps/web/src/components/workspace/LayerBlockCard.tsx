"use client";

import { useEffect, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Copy,
  Grid3x3,
  Layers,
  Link2,
  LocateFixed,
  Loader2,
  MoreVertical,
  RefreshCw,
  Pencil,
  ScrollText,
  Shuffle,
  Table2,
  Trash2,
} from "lucide-react";

import {
  BlockActionsMenu,
  type BlockMenuItem,
} from "@/components/workspace/BlockActionsMenu";
import { LiveBadge } from "@/components/catalog/LiveBadge";
import { LiveRefreshCaption } from "@/components/catalog/LiveRefreshCaption";
import type { LayerCondition } from "@/lib/layer-filter";
import {
  CHIP_CLASS,
  humanLayerMessage,
  layerLifecycleChip,
  resolveLayerTitle,
  shortChipLabel,
} from "@/lib/layer-lifecycle";
import { heldIngestPercent } from "@/lib/catalog-types";
import { isRasterProjectLayer, type ProjectLayer } from "@/lib/projects";
import { softenFootprintFill } from "@/lib/viewport-tiles";
import { boardCardZIndex, type LayerBlock } from "@/lib/workspace-board";
import { BOARD_BLOCK_SELECTED } from "@/lib/board-viewport";
import { CoordinateInfoDialog } from "@/components/workspace/LayerCoordinateDialogs";

type CatalogMeta = {
  fieldCount: number;
  featureCount: number | null;
  webPage: string | null;
  accessKind: string | null;
  publisher: string | null;
  description: string | null;
  ingestStatus: string | null;
  ingestPercent: number | null;
  coverageKind: string | null;
  rasterMode?: string | null;
};

type Props = {
  block: LayerBlock;
  selected: boolean;
  searchHit?: boolean;
  projectLayer?: ProjectLayer | null;
  menuOpen?: boolean;
  fields?: string[];
  matchCount?: number | null;
  onSelect: (shift: boolean) => void;
  onMenu?: () => void;
  onCloseMenu?: () => void;
  onTurnIntoMap?: () => void;
  onInspect?: () => void;
  onOpenTable?: () => void;
  onOpenChart?: () => void;
  onDerive?: () => void;
  onSavePrivate?: () => void;
  onRemove?: () => void;
  onDuplicate?: () => void;
  onRename?: () => void;
  onConditionChange?: (c: LayerCondition) => void;
  onRegisterApply?: () => void;
  registerBusy?: boolean;
  onToast?: (s: string) => void;
  onRefreshLive?: (layerId: string) => void;
  refreshLiveBusy?: boolean;
  projectId?: string | null;
  onMap?: boolean;
  clipBusy?: boolean;
  /** Parent draws the group box — hide this card's accent border. */
  suppressSelectionRing?: boolean;
  /** Footprint hue for a large dataset. Matches the box on the map. */
  footprint?: { fill: string; stroke: string } | null;
};

/** Compact blocky layer card with expandable metadata. */
export function LayerBlockCard({
  block,
  selected,
  searchHit,
  projectLayer,
  menuOpen,
  fields = [],
  matchCount = null,
  onSelect,
  onMenu,
  onCloseMenu,
  onTurnIntoMap,
  onInspect,
  onOpenTable,
  onOpenChart,
  onDerive,
  onRemove,
  onDuplicate,
  onRename,
  onConditionChange,
  onRegisterApply,
  registerBusy,
  onToast,
  onRefreshLive,
  refreshLiveBusy = false,
  projectId = null,
  onMap = false,
  clipBusy = false,
  suppressSelectionRing = false,
  footprint = null,
}: Props) {
  const [detailsOpen, setDetailsOpen] = useState(Boolean(block.detailsOpen));
  const [coordOpen, setCoordOpen] = useState(false);
  const [catalogMeta, setCatalogMeta] = useState<CatalogMeta | null>(null);
  const [metaLoading, setMetaLoading] = useState(false);
  const [isLive, setIsLive] = useState(Boolean(projectLayer?.is_live));
  const isFilter = block.kind === "filter";
  const isRaster =
    isRasterProjectLayer(projectLayer) || catalogMeta?.coverageKind === "raster";
  const glyphBg = isRaster
    ? "bg-teal-50 text-teal-800"
    : "bg-[var(--accent-soft)] text-[var(--accent)]";
  const needsRegister = isFilter && !block.derivedLayerId && !block.projectLayerId;
  const isClipped =
    (block.status === "clipped" || isFilter) &&
    (projectLayer?.feature_count ?? 0) > 0;
  const sourceId =
    projectLayer?.catalog_source_id || block.sourceId || null;

  function applyInspectPayload(data: Record<string, unknown>) {
    const progress =
      data.ingestProgress && typeof data.ingestProgress === "object"
        ? (data.ingestProgress as { percent?: unknown })
        : null;
    const rawPercent = progress?.percent;
    setCatalogMeta({
      fieldCount: Array.isArray(data.fields) ? data.fields.length : 0,
      featureCount:
        typeof data.featureCount === "number" ? data.featureCount : null,
      webPage:
        (typeof data.webPage === "string" && data.webPage) ||
        (typeof data.apiServiceUrl === "string" && data.apiServiceUrl) ||
        null,
      accessKind: typeof data.accessKind === "string" ? data.accessKind : null,
      publisher: typeof data.publisher === "string" ? data.publisher : null,
      description:
        typeof data.description === "string" ? data.description : null,
      ingestStatus:
        typeof data.ingestStatus === "string" ? data.ingestStatus : null,
      ingestPercent: heldIngestPercent(
        sourceId || block.id,
        typeof data.ingestStatus === "string" ? data.ingestStatus : null,
        typeof rawPercent === "number" ? rawPercent : null,
      ),
      coverageKind:
        typeof data.coverageKind === "string" ? data.coverageKind : null,
      rasterMode: typeof data.rasterMode === "string" ? data.rasterMode : null,
    });
    setIsLive(Boolean(data.isLive) || Boolean(projectLayer?.is_live));
  }

  useEffect(() => {
    const id = window.setTimeout(() => {
      setIsLive(Boolean(projectLayer?.is_live));
    }, 0);
    return () => window.clearTimeout(id);
  }, [projectLayer?.is_live]);

  useEffect(() => {
    if (!detailsOpen) return;
    let cancelled = false;
    const id = window.setTimeout(() => {
      if (!sourceId) {
        setCatalogMeta(null);
        return;
      }
      setMetaLoading(true);
      void (async () => {
        try {
          const res = await fetch(`/api/catalog/sources/${sourceId}/inspect`);
          const data = (await res.json().catch(() => ({}))) as Record<
            string,
            unknown
          >;
          if (cancelled || !res.ok) return;
          applyInspectPayload(data);
        } finally {
          if (!cancelled) setMetaLoading(false);
        }
      })();
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
  }, [detailsOpen, sourceId, projectLayer?.is_live]);

  const entries =
    projectLayer?.feature_count != null
      ? projectLayer.feature_count
      : catalogMeta?.featureCount;

  const chip = layerLifecycleChip({
    block,
    projectLayer,
    onMap,
    clipBusy,
    catalogIngestStatus: catalogMeta?.ingestStatus,
    catalogFeatureCount: catalogMeta?.featureCount,
    catalogCoverageKind: catalogMeta?.coverageKind,
  });
  const title = resolveLayerTitle(projectLayer, block);
  const chipText = shortChipLabel(chip);

  const menuItems: BlockMenuItem[] = [
    {
      label: "Metadata",
      icon: <ScrollText className="size-3.5" strokeWidth={1.75} />,
      onClick: () => onInspect?.(),
    },
    {
      label: "Coordinate System",
      icon: <LocateFixed className="size-3.5" strokeWidth={1.75} />,
      disabled: !projectId || !projectLayer?.id,
      disabledReason: "Clip this layer before reading its coordinate system",
      onClick: () => {
        onCloseMenu?.();
        setCoordOpen(true);
      },
    },
    ...(chip.status === "error" && catalogMeta?.ingestStatus !== "error"
      ? [
          {
            label: "Retry Clip",
            icon: <Loader2 className="size-3.5" strokeWidth={1.75} />,
            onClick: () => onTurnIntoMap?.(),
          } satisfies BlockMenuItem,
        ]
      : []),
    ...(isRaster
      ? []
      : [
          {
            label: "Derive Layer",
            icon: <Shuffle className="size-3.5" strokeWidth={1.75} />,
            disabled: !isClipped && !block.projectLayerId && !block.sourceLayerId,
            disabledReason: "Clip Layer First To Derive",
            onClick: () => onDerive?.(),
          } satisfies BlockMenuItem,
        ]),
    ...(isRaster
      ? []
      : [
          {
            label: "Attribute Table",
            icon: <Table2 className="size-3.5" strokeWidth={1.75} />,
            onClick: () => onOpenTable?.(),
          } satisfies BlockMenuItem,
        ]),
    {
      label: "Duplicate",
      icon: <Copy className="size-3.5" strokeWidth={1.75} />,
      section: "transforms",
      onClick: () => onDuplicate?.(),
    },
    {
      label: "Rename",
      icon: <Pencil className="size-3.5" strokeWidth={1.75} />,
      section: "transforms",
      onClick: () => onRename?.(),
    },
    {
      label: "Delete",
      icon: <Trash2 className="size-3.5" strokeWidth={1.75} />,
      section: "destructive",
      danger: true,
      onClick: () => onRemove?.(),
    },
  ];

  // Prefetch ingest status for chip even when details closed
  useEffect(() => {
    if (!sourceId || catalogMeta) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(`/api/catalog/sources/${sourceId}/inspect`);
        const data = (await res.json().catch(() => ({}))) as Record<
          string,
          unknown
        >;
        if (cancelled || !res.ok) return;
        applyInspectPayload(data);
      } catch {
        /* ignore */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [sourceId, projectLayer?.is_live, catalogMeta]);

  const layerId = projectLayer?.id || null;
  return (
    <>
    <div
      role="button"
      tabIndex={0}
      data-layer-card={block.id}
      data-board-block={block.id}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect(e.shiftKey);
        }
      }}
      className={`absolute flex min-w-[320px] cursor-grab flex-col rounded-md border text-left shadow-sm active:cursor-grabbing ${
        footprint ? "" : isFilter ? "bg-[#faf8ff]" : "bg-white"
      } ${
        selected && !suppressSelectionRing
          ? BOARD_BLOCK_SELECTED
          : isFilter
            ? "border-[var(--accent-muted)] hover:border-[var(--accent)]"
            : "border-zinc-300 hover:border-zinc-400"
      } ${searchHit ? "ring-2 ring-amber-300" : ""}`}
      style={{
        left: block.x,
        top: block.y,
        width: detailsOpen ? 360 : 340,
        zIndex: boardCardZIndex(block.z, selected || menuOpen),
        backgroundColor: footprint ? softenFootprintFill(footprint.fill) : undefined,
        boxShadow: footprint ? `inset 3px 0 0 ${footprint.stroke}` : undefined,
      }}
    >
      <div className="flex items-start gap-1.5 px-2.5 py-2">
        <span
          className={`mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-sm ${footprint ? "" : glyphBg}`}
          style={
            footprint
              ? {
                  backgroundColor: footprint.fill,
                  color: footprint.stroke,
                  boxShadow: `inset 0 0 0 1px ${footprint.stroke}`,
                }
              : undefined
          }
          title={footprint ? "Same color as the footprint on the map" : undefined}
        >
          {isFilter ? (
            <Shuffle className="size-3.5" strokeWidth={1.75} />
          ) : isRaster ? (
            <Grid3x3 className="size-3.5" strokeWidth={1.75} />
          ) : (
            <Layers className="size-3.5" strokeWidth={1.75} />
          )}
        </span>
        <span className="flex min-w-0 flex-1 items-center gap-1">
          <span
            title={title}
            className="min-w-0 text-[12px] font-semibold leading-snug text-zinc-900 [display:-webkit-box] [-webkit-box-orient:vertical] [-webkit-line-clamp:2] overflow-hidden"
          >
            {title}
          </span>
          {isLive ? <LiveBadge className="shrink-0" /> : null}
          {isLive ? (
            <LiveRefreshCaption
              at={projectLayer?.catalog_last_refreshed_at}
              className="shrink-0"
            />
          ) : null}
          {isLive && onRefreshLive && projectLayer?.id ? (
            <button
              type="button"
              data-interactive
              title="Pull latest live data and re-clip"
              disabled={refreshLiveBusy}
              className="flex size-6 shrink-0 items-center justify-center rounded-md text-zinc-400 hover:bg-white/70 hover:text-zinc-700 disabled:opacity-50"
              onClick={(e) => {
                e.stopPropagation();
                onRefreshLive(projectLayer.id);
              }}
            >
              {refreshLiveBusy ? (
                <Loader2 className="size-3 animate-spin" />
              ) : (
                <RefreshCw className="size-3" strokeWidth={1.75} />
              )}
            </button>
          ) : null}
        </span>
        {/* Status lives in expanded details — avoid misleading compact chips like "On Map N". */}
        {(clipBusy ||
        chip.status === "clipping" ||
        chip.status === "error" ||
        chip.status === "needs_ingest") ? (
          <span
            title={chip.detail || chip.label}
            className={`mt-0.5 inline-flex shrink-0 items-center gap-0.5 rounded border px-1.5 py-0.5 text-[9px] font-semibold tracking-wide ${CHIP_CLASS[chip.tone]}`}
          >
            {clipBusy || chip.status === "clipping" ? (
              <Loader2 className="size-2.5 animate-spin" />
            ) : null}
            {chipText}
          </span>
        ) : null}
        <button
          type="button"
          data-interactive
          title={detailsOpen ? "Collapse details" : "Expand details"}
          className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md text-zinc-400 hover:bg-white/70 hover:text-zinc-700"
          onClick={(e) => {
            e.stopPropagation();
            setDetailsOpen((v) => !v);
          }}
        >
          {detailsOpen ? (
            <ChevronDown className="size-3.5" strokeWidth={1.75} />
          ) : (
            <ChevronRight className="size-3.5" strokeWidth={1.75} />
          )}
        </button>
        <div className="relative mt-0.5">
          <button
            type="button"
            data-interactive
            data-layer-menu-btn
            className="flex size-7 items-center justify-center rounded-md text-zinc-400 hover:bg-white/70 hover:text-zinc-700"
            onClick={(e) => {
              e.stopPropagation();
              onMenu?.();
            }}
          >
            <MoreVertical className="size-3.5" strokeWidth={1.75} />
          </button>
          <BlockActionsMenu
            open={Boolean(menuOpen)}
            onClose={() => onCloseMenu?.()}
            items={menuItems}
            onToast={onToast}
          />
        </div>
      </div>

      {detailsOpen ? (
        <div
          data-interactive
          className="border-t border-zinc-200 px-2.5 py-2"
          onClick={(e) => e.stopPropagation()}
        >
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-[10px]">
            <Meta label="Status" value={chip.label} />
            <Meta label="Dimension" value={block.dimension || "—"} />
            <Meta label="Layer ID" value={block.layerId || "—"} mono />
            <Meta
              label="Kind"
              value={
                isFilter
                  ? "Derived / Filter"
                  : isRaster
                    ? catalogMeta?.rasterMode === "live"
                      ? "Live Raster"
                      : "Raster"
                    : "Catalog"
              }
            />
            {isRaster ? (
              <Meta label="Coverage" value="Grid" />
            ) : (
              <Meta
                label="Fields"
                value={
                  metaLoading
                    ? "…"
                    : catalogMeta
                      ? String(catalogMeta.fieldCount)
                      : fields.length
                        ? String(fields.length)
                        : "—"
                }
              />
            )}
            <Meta
              label={isRaster ? "Window" : "Entries"}
              value={
                isRaster
                  ? isClipped
                    ? "Study Area"
                    : chip.status === "empty_clip"
                      ? "Empty"
                      : "—"
                  : entries != null
                    ? Number(entries).toLocaleString()
                    : metaLoading
                      ? "…"
                      : "—"
              }
            />
            {catalogMeta?.accessKind ? (
              <Meta label="Access" value={catalogMeta.accessKind.toUpperCase()} />
            ) : null}
            <Meta
              label="Clipped"
              value={
                projectLayer?.clipped_at
                  ? new Date(projectLayer.clipped_at).toLocaleString()
                  : "—"
              }
            />
            {block.kind === "filter" && block.condition ? (
              <Meta
                label="How Made"
                value={`${block.condition.combine.toUpperCase()} · ${block.condition.rules.filter((r) => r.field).length} rule(s)`}
              />
            ) : null}
            {projectLayer?.citation_publisher || projectLayer?.citation_title || projectLayer?.citation_note ? (
              <Meta
                label="Citation"
                value={[
                  projectLayer?.citation_title,
                  projectLayer?.citation_publisher,
                  projectLayer?.citation_version || projectLayer?.citation_year,
                  projectLayer?.citation_note,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              />
            ) : catalogMeta?.publisher ? (
              <Meta label="Publisher" value={catalogMeta.publisher} />
            ) : null}
            {projectLayer?.citation_url ? (
              <Meta label="Source" value={projectLayer.citation_url} />
            ) : null}
            {(() => {
              const errHint = humanLayerMessage(projectLayer?.error_message);
              return errHint ? <Meta label="Error" value={errHint} /> : null;
            })()}
          </dl>

          {catalogMeta?.webPage ? (
            <a
              href={catalogMeta.webPage}
              target="_blank"
              rel="noreferrer"
              className="mt-2 block truncate text-[10px] text-[var(--accent)] hover:underline"
              title={catalogMeta.webPage}
            >
              Access page
            </a>
          ) : null}

            {catalogMeta?.description ? (
            <p className="mt-1.5 line-clamp-3 text-[10px] leading-snug text-zinc-500">
              {catalogMeta.description}
            </p>
          ) : null}

          {isFilter && block.sourceLayerId ? (
            <p className="mt-2 flex flex-wrap items-center gap-1 text-[10px] text-zinc-500">
              <Link2 className="size-3 shrink-0 text-[var(--accent)]" strokeWidth={1.75} />
              Derived From ·{" "}
              <span className="font-medium text-zinc-700">
                {block.sourceTitle || "Source Layer"}
              </span>
              {block.condition?.rules?.filter((r) => r.field).length
                ? ` · ${block.condition.rules.filter((r) => r.field).length} Condition(s)`
                : ""}
              {" · "}
              <button
                type="button"
                className="font-medium text-[var(--accent)] hover:underline"
                onClick={() => onDerive?.()}
              >
                Edit Conditions
              </button>
            </p>
          ) : null}

          {isFilter && onConditionChange ? (
            <div className="mt-2 border-t border-zinc-200 pt-2">
              <p className="mb-1 text-[10px] text-zinc-400">
                Use Derive Pane To Edit Rules — Create Happens There.
              </p>
              {needsRegister && onRegisterApply ? (
                <button
                  type="button"
                  disabled={registerBusy}
                  onClick={onRegisterApply}
                  className="btn-accent mt-1 w-full disabled:opacity-50"
                >
                  {registerBusy ? "Registering…" : "Create Layer"}
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
    {coordOpen && projectId && layerId ? (
      <CoordinateInfoDialog
        projectId={projectId}
        layerId={layerId}
        title={title}
        onClose={() => setCoordOpen(false)}
      />
    ) : null}
    </>
  );
}

function Meta({
  label,
  value,
  mono,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <>
      <dt className="text-zinc-400">{label}</dt>
      <dd
        className={`truncate text-zinc-700 capitalize ${mono ? "font-mono text-[9px] normal-case" : ""}`}
        title={value}
      >
        {value}
      </dd>
    </>
  );
}
