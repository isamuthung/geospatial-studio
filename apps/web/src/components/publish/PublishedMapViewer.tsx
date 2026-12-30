"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Eye,
  EyeOff,
  Info,
  Layers3,
  AppWindow,
  Maximize2,
  PanelLeftClose,
  PanelRight,
  Ruler,
  Share2,
  Table2,
  X,
} from "lucide-react";

import { ClassListMapLegend, BivariateMapLegend } from "@/components/map/BivariateMapLegend";
import { FeatureInspectPopup } from "@/components/map/FeatureInspectPopup";
import { SharePublicationDialog } from "@/components/publish/SharePublicationDialog";
import { AttributeTablePanel } from "@/components/workspace/AttributeTablePanel";
import {
  DesignMapEmbedPreview,
  type DesignMapEmbedHandle,
} from "@/components/workspace/design/DesignMapEmbedPreview";
import type {
  FeatureClickInfo,
  MapOverlay,
} from "@/components/workspace/WorkspaceMapView";
import {
  boundsFromGeoJson,
  cameraFromStudyArea,
  type DesignMapCamera,
} from "@/lib/design-map-camera";
import { SizeLegendRows } from "@/components/map/SizeLegendRows";
import { buildMapLegendEntry } from "@/lib/map-legend";
import { chooseScaleBar } from "@/lib/map-scale";
import {
  collectOverlayFields,
  filterPublishedProperties,
  localAttrTableFromOverlay,
  overlayDisplayTitle,
  resolvePublishedViewer,
  type PublishedMapDocument,
  type PublishedMapOverlay,
} from "@/lib/published-map";
import type { MapBlock } from "@/lib/workspace-board";
import { mapUsesCarto } from "@/lib/map-block-settings";
import type { FeatureCollection } from "@/lib/layer-filter";

type Pub = {
  slug: string;
  title: string;
  description?: string | null;
  author?: string | null;
  projectId?: string | null;
  projectName?: string | null;
  publishedAt?: string;
  updatedAt?: string;
  version?: number;
  isOwner?: boolean;
  document: PublishedMapDocument;
};

export function PublishedMapViewer({
  slug,
  version,
}: {
  slug: string;
  version?: string;
}) {
  const mapApiRef = useRef<DesignMapEmbedHandle | null>(null);
  const [pub, setPub] = useState<Pub | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [panelOpen, setPanelOpen] = useState(true);
  const [shareOpen, setShareOpen] = useState(false);
  const [visibility, setVisibility] = useState<Record<string, boolean>>({});
  const [tableDocked, setTableDocked] = useState(false);
  const [legendUiVisible, setLegendUiVisible] = useState(false);
  const [legendIndex, setLegendIndex] = useState(0);
  const [creditsOpen, setCreditsOpen] = useState(false);
  const [scaleVisible, setScaleVisible] = useState(false);
  const [liveCamera, setLiveCamera] = useState<DesignMapCamera | null>(null);
  const [inspect, setInspect] = useState<{
    overlayId: string;
    properties: Record<string, unknown>;
  } | null>(null);
  const [tableOverlayId, setTableOverlayId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch(
          `/api/maps/${slug}${version ? `?version=${encodeURIComponent(version)}` : ""}`,
        );
        const data = await response.json();
        if (!response.ok) {
          const detail = data?.detail;
          const message =
            typeof detail === "string"
              ? detail
              : Array.isArray(detail)
                ? detail
                    .map((item: { msg?: string }) => item?.msg)
                    .filter(Boolean)
                    .join("; ") || `Unable to load map (${response.status})`
                : `Unable to load map (${response.status})`;
          throw new Error(message);
        }
        if (!cancelled) {
          setPub(data);
          setError(null);
        }
      } catch (cause) {
        if (!cancelled)
          setError(cause instanceof Error ? cause.message : "Unable to load map");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [slug, version]);

  const document = pub?.document;
  const mapBlock = (document?.mapBlock || null) as MapBlock | null;
  const viewer = resolvePublishedViewer(document?.viewer);
  const paneLeft = viewer.paneSide === "left";

  /** Prefer framing the study area over any stored/global default camera. */
  const studyCamera = document?.studyArea
    ? cameraFromStudyArea(
        document.studyArea,
        { width: 1280, height: 800 },
        { padding: 72, maxZoom: 14 },
      )
    : null;

  const initialCamera = studyCamera || document?.camera || null;

  useEffect(() => {
    const id = window.setTimeout(() => setLiveCamera(initialCamera), 0);
    return () => window.clearTimeout(id);
  }, [initialCamera?.center?.[0], initialCamera?.center?.[1], initialCamera?.zoom]);

  const scaleBar = useMemo(() => {
    const cam = liveCamera || initialCamera;
    const lat = cam?.center?.[1] ?? 37.5;
    const zoom = cam?.zoom ?? 10;
    return chooseScaleBar(120, lat, zoom, "auto");
  }, [liveCamera, initialCamera]);

  /** Stack layers only — marker decorations are not separate Layers rows. */
  const layerListOverlays = useMemo(
    () => (document?.overlays || []).filter((o) => o.kind !== "markers"),
    [document?.overlays],
  );

  const overlays: MapOverlay[] = document?.overlays
    ? document.overlays.map((overlay) => ({
        id: overlay.id,
        data: overlay.data as MapOverlay["data"],
        color: overlay.color,
        visible: visibility[overlay.id] ?? overlay.visible ?? true,
        projectLayerId: overlay.projectLayerId,
        mapBlockId: overlay.mapBlockId,
        style: overlay.style,
        kind: overlay.kind,
        vectorMinZoom: overlay.vectorMinZoom,
        vectorMaxZoom: overlay.vectorMaxZoom,
        vectorTiles: overlay.vectorTiles,
        vectorGeometry: overlay.vectorGeometry,
        tileMinZoom: overlay.tileMinZoom,
        vectorAttributes: overlay.vectorAttributes,
        markerStyle: overlay.markerStyle,
        title: overlay.title,
      }))
    : [];

  const legendEntries = useMemo(() => {
    const entries = [];
    for (const ov of overlays) {
      if (ov.kind === "markers" || !ov.visible || !ov.projectLayerId || !ov.style)
        continue;
      const built = buildMapLegendEntry({
        layerId: ov.projectLayerId,
        layerTitle: overlayDisplayTitle(ov, mapBlock, 0),
        style: ov.style,
        features: ov.data?.features || [],
      });
      if (built && !built.legendHidden) entries.push(built);
    }
    return entries;
  }, [overlays, mapBlock]);

  const activeLegend =
    legendEntries[
      Math.min(Math.max(0, legendIndex), Math.max(0, legendEntries.length - 1))
    ] || null;

  useEffect(() => {
    if (legendIndex >= legendEntries.length) {
      const id = window.setTimeout(
        () => setLegendIndex(Math.max(0, legendEntries.length - 1)),
        0,
      );
      return () => window.clearTimeout(id);
    }
  }, [legendIndex, legendEntries.length]);

  const showMapLegend =
    (viewer.legendPlacement === "map" || viewer.legendPlacement === "both") &&
    legendUiVisible &&
    Boolean(activeLegend);
  const showPaneLegend =
    viewer.legendPlacement === "pane" || viewer.legendPlacement === "both";

  const paneVisible = panelOpen && !tableDocked;
  /** Shift map chrome clear of the open left details pane. */
  const mapChromeInset =
    paneLeft && paneVisible
      ? "left-[calc(min(340px,88vw)+0.75rem)]"
      : paneLeft && !tableDocked
        ? "left-12"
        : "left-3";
  const mapLegendInset =
    paneLeft && paneVisible
      ? "!left-[calc(min(340px,88vw)+0.5rem)]"
      : paneLeft && !tableDocked
        ? "!left-10"
        : undefined;

  const overlayById = useMemo(() => {
    const map = new Map<string, PublishedMapOverlay>();
    for (const ov of document?.overlays || []) map.set(ov.id, ov);
    return map;
  }, [document?.overlays]);

  const inspectOverlay = inspect
    ? overlayById.get(inspect.overlayId) || null
    : null;
  const tableOverlay = tableOverlayId
    ? overlayById.get(tableOverlayId) || null
    : null;
  const tableLocal = tableOverlay
    ? localAttrTableFromOverlay(tableOverlay)
    : null;

  function fitPublishedBounds(
    geom: unknown,
    opts?: { maxZoom?: number; padding?: number },
  ) {
    const bbox = boundsFromGeoJson(geom);
    if (!bbox) return;
    mapApiRef.current?.fitBounds(bbox, {
      padding: opts?.padding ?? 72,
      maxZoom: opts?.maxZoom ?? 16,
    });
  }

  /** Same as workspace Fit Map: frame the study area plus visible layers. */
  function fitPublishedContent() {
    const features: unknown[] = [];
    if (document?.studyArea) features.push(document.studyArea);
    for (const overlay of overlays) {
      if (overlay.visible === false) continue;
      if (overlay.data) features.push(overlay.data);
    }
    if (!features.length) return;
    fitPublishedBounds({ features }, { padding: 48, maxZoom: 12 });
  }

  function openTableForOverlay(overlayId: string) {
    setTableOverlayId(overlayId);
    setTableDocked(false);
    setInspect(null);
  }

  function closePublishedTable() {
    setTableOverlayId(null);
    if (tableDocked) {
      setTableDocked(false);
      setPanelOpen(true);
    }
  }

  function dockPublishedTable() {
    const overlay = tableOverlayId
      ? overlayById.get(tableOverlayId) || null
      : null;
    setTableDocked(true);
    setPanelOpen(false);
    setInspect(null);
    if (overlay?.data) {
      window.setTimeout(
        () => fitPublishedBounds(overlay.data, { maxZoom: 14 }),
        80,
      );
    }
  }

  function onFeatureClick(info: FeatureClickInfo) {
    const ov =
      (info.overlayId && overlayById.get(info.overlayId)) ||
      document?.overlays.find(
        (o) =>
          o.projectLayerId === info.projectLayerId && o.kind !== "markers",
      ) ||
      document?.overlays.find((o) => o.projectLayerId === info.projectLayerId);
    if (!ov || ov.inspect?.enabled === false) return;
    const filtered = ov.inspect?.cardTemplate
      ? Object.fromEntries(
          Object.entries(info.properties || {}).filter(
            ([key]) => !key.startsWith("__"),
          ),
        )
      : filterPublishedProperties(info.properties, ov.inspect);
    setInspect({ overlayId: ov.id, properties: filtered });
  }

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-zinc-100 text-sm text-zinc-500">
        Loading map…
      </main>
    );
  }
  if (error || !pub || !document || !mapBlock) {
    return (
      <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-6">
        <h1 className="text-xl font-semibold text-zinc-900">Unavailable</h1>
        <p className="mt-2 text-sm text-zinc-600">{error || "Not found"}</p>
      </main>
    );
  }

  const description =
    pub.description || document.description || null;
  const mapTitle = pub.title || document.title || mapBlock.title || "Map";
  const authorName = publishedAuthorName(
    pub.author || document.author || null,
  );

  const tableTitle = tableOverlay
    ? overlayDisplayTitle(
        tableOverlay,
        mapBlock,
        document.overlays.indexOf(tableOverlay),
      )
    : "Attribute table";

  const tablePanel =
    tableOverlay && tableLocal ? (
      <AttributeTablePanel
        open
        projectId={pub.projectId || "published"}
        projectLayerId={tableOverlay.projectLayerId || tableOverlay.id}
        title={tableTitle}
        placement="fill"
        geometry={{ x: 0, y: 0, w: 900, h: 420 }}
        localData={tableLocal}
        geojson={tableOverlay.data as FeatureCollection}
        fieldAliases={tableOverlay.inspect?.fieldAliases}
        hidePlacementChrome
        hideVisualize
        hideViews
        publishedToolbar
        onPlacementChange={() => undefined}
        onGeometryChange={() => undefined}
        onClose={closePublishedTable}
        onRowSelect={() => undefined}
        onActiveRowDetail={(detail) => {
          if (!tableDocked || !detail || !tableOverlay?.data) return;
          const fromRow = Number(detail.properties.__feature_index);
          const feature =
            Number.isFinite(fromRow) && fromRow >= 0
              ? tableOverlay.data.features?.[fromRow]
              : tableOverlay.data.features?.[detail.index];
          if (feature) fitPublishedBounds(feature, { maxZoom: 16 });
        }}
      />
    ) : null;

  return (
    <main className="relative flex h-dvh overflow-hidden bg-zinc-100">
      <div className="relative min-h-0 min-w-0 flex-1">
      <DesignMapEmbedPreview
        ref={mapApiRef}
        mapBlock={mapBlock}
        camera={initialCamera}
        studyArea={document.studyArea}
        overlays={overlays}
        visibleLayerIds={overlays
          .filter(
            (overlay) =>
              overlay.visible !== false && Boolean(overlay.projectLayerId),
          )
          .map((overlay) => overlay.projectLayerId as string)}
        showLabels={document.showMapLabels}
        hideOutsideStudyArea={document.hideOutsideStudyArea}
        interactive
        preferCarto={mapUsesCarto(mapBlock)}
        onFeatureClick={onFeatureClick}
        onFeatureMiss={() => setInspect(null)}
        onCameraChange={setLiveCamera}
        className="h-full w-full"
      />

      {viewer.showZoom ? (
        <div className="absolute top-3 right-3 z-20 flex flex-col overflow-hidden rounded-lg border border-zinc-200 bg-white shadow-md">
          <button
            type="button"
            title="Zoom in"
            onClick={() => mapApiRef.current?.zoomIn()}
            className="flex size-8 items-center justify-center text-sm font-medium text-zinc-700 hover:bg-zinc-50"
          >
            +
          </button>
          <div className="h-px bg-zinc-200" />
          <button
            type="button"
            title="Zoom out"
            onClick={() => mapApiRef.current?.zoomOut()}
            className="flex size-8 items-center justify-center text-sm font-medium text-zinc-700 hover:bg-zinc-50"
          >
            −
          </button>
          <div className="h-px bg-zinc-200" />
          <button
            type="button"
            title="Fit Map"
            onClick={fitPublishedContent}
            className="flex size-8 items-center justify-center text-zinc-700 hover:bg-zinc-50"
          >
            <Maximize2 className="size-3.5" strokeWidth={1.75} />
          </button>
        </div>
      ) : null}

      {(viewer.showCredits ||
        viewer.showRuler ||
        ((viewer.legendPlacement === "map" ||
          viewer.legendPlacement === "both") &&
          legendEntries.length > 0)) && (
        <div
          className={`pointer-events-none absolute bottom-3 z-20 flex items-end gap-2 transition-[left] duration-200 ${mapChromeInset}`}
        >
          <div className="pointer-events-auto flex items-center gap-0.5 rounded-lg border border-zinc-200/90 bg-white p-0.5 shadow-md">
            {viewer.showCredits ? (
              <button
                type="button"
                title="Credits"
                onClick={() => setCreditsOpen((v) => !v)}
                className={`flex size-7 items-center justify-center rounded-md text-zinc-600 hover:bg-zinc-100 ${
                  creditsOpen ? "bg-zinc-100 text-zinc-900" : ""
                }`}
              >
                <Info className="size-3.5" strokeWidth={1.75} />
              </button>
            ) : null}
            {viewer.showRuler ? (
              <button
                type="button"
                title={scaleVisible ? "Hide scale" : "Show scale"}
                onClick={() => setScaleVisible((v) => !v)}
                className={`flex size-7 items-center justify-center rounded-md text-zinc-600 hover:bg-zinc-100 ${
                  scaleVisible ? "bg-zinc-100 text-zinc-900" : ""
                }`}
              >
                <Ruler className="size-3.5" strokeWidth={1.75} />
              </button>
            ) : null}
            {(viewer.legendPlacement === "map" ||
              viewer.legendPlacement === "both") &&
            legendEntries.length > 0 ? (
              <button
                type="button"
                title={legendUiVisible ? "Hide legend" : "Show legend"}
                onClick={() => setLegendUiVisible((v) => !v)}
                className={`flex size-7 items-center justify-center rounded-md text-zinc-600 hover:bg-zinc-100 ${
                  legendUiVisible ? "bg-zinc-100 text-zinc-900" : ""
                }`}
              >
                <Layers3 className="size-3.5" strokeWidth={1.75} />
              </button>
            ) : null}
          </div>
          {viewer.showCredits && creditsOpen ? (
            <div className="pointer-events-auto max-w-[220px] rounded-lg border border-zinc-200 bg-white px-2.5 py-2 text-[10px] leading-snug text-zinc-600 shadow-md">
              © OpenFreeMap · © OpenStreetMap. Layer attribution remains with original
              data providers.
            </div>
          ) : null}
          {viewer.showRuler && scaleVisible ? (
            <div className="pointer-events-none rounded-md border border-zinc-200 bg-white/95 px-2 py-1.5 shadow">
              <div
                className="flex flex-col gap-0.5"
                style={{ width: scaleBar.widthPx }}
              >
                <div className="flex h-2 w-full overflow-hidden border border-zinc-800">
                  {[0, 1, 2, 3].map((i) => (
                    <div
                      key={i}
                      className="h-full flex-1"
                      style={{
                        background: i % 2 === 0 ? "#18181b" : "#fff",
                      }}
                    />
                  ))}
                </div>
                <div className="flex justify-between text-[9px] leading-none tracking-wide text-zinc-600">
                  <span>0</span>
                  <span>{scaleBar.label}</span>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      )}

      {showMapLegend && activeLegend?.kind === "bivariate" ? (
        <BivariateMapLegend
          fieldX={activeLegend.fieldX}
          fieldY={activeLegend.fieldY}
          classesX={activeLegend.classesX}
          classesY={activeLegend.classesY}
          colors={activeLegend.colors}
          title={activeLegend.title}
          visible
          className={mapLegendInset}
          pager={
            legendEntries.length > 1
              ? {
                  index: legendIndex,
                  total: legendEntries.length,
                  layerTitle: activeLegend.layerTitle,
                  onPrev: () =>
                    setLegendIndex(
                      (i) =>
                        (i - 1 + legendEntries.length) % legendEntries.length,
                    ),
                  onNext: () =>
                    setLegendIndex((i) => (i + 1) % legendEntries.length),
                }
              : undefined
          }
        />
      ) : showMapLegend && activeLegend?.kind === "list" ? (
        <ClassListMapLegend
          title={activeLegend.title}
          items={activeLegend.items}
              sizes={activeLegend.sizes}
              sizesTitle={activeLegend.sizesTitle}
          visible
          className={mapLegendInset}
          pager={
            legendEntries.length > 1
              ? {
                  index: legendIndex,
                  total: legendEntries.length,
                  layerTitle: activeLegend.layerTitle,
                  onPrev: () =>
                    setLegendIndex(
                      (i) =>
                        (i - 1 + legendEntries.length) % legendEntries.length,
                    ),
                  onNext: () =>
                    setLegendIndex((i) => (i + 1) % legendEntries.length),
                }
              : undefined
          }
        />
      ) : null}

      {paneVisible ? (
      <aside
        className={`absolute inset-y-0 z-20 border-zinc-200 bg-white/96 shadow-xl backdrop-blur ${
          paneLeft ? "left-0 border-r" : "right-0 border-l"
        } w-[min(340px,88vw)]`}
      >
        <div className="flex h-full min-h-0 flex-col">
        <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto p-4">
          <div className="flex items-start gap-2">
            <h1 className="min-w-0 flex-1 text-[17px] leading-snug font-semibold text-zinc-900">
              {mapTitle}
            </h1>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShareOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-3 py-1.5 text-[11px] font-medium text-white hover:bg-zinc-800"
            >
              <Share2 className="size-3.5" strokeWidth={1.75} />
              Share
            </button>
          </div>
          <div className="mt-3 space-y-3">
              {viewer.metadata.description && description ? (
                <p className="text-sm leading-6 text-zinc-600">{description}</p>
              ) : null}
              <dl className="divide-y divide-zinc-100 border-y border-zinc-100">
                {viewer.metadata.author ? (
                  <Detail label="Author" value={authorName} />
                ) : null}
                {viewer.metadata.published ? (
                  <Detail
                    label="Published"
                    value={formatDate(pub.publishedAt)}
                  />
                ) : null}
                {viewer.metadata.dataModified ? (
                  <Detail
                    label="Date Updated"
                    value={formatDate(pub.updatedAt)}
                  />
                ) : null}
              </dl>
              {showPaneLegend && activeLegend ? (
                <div className="rounded-lg border border-zinc-200 bg-zinc-50/80 p-2.5">
                  <p className="mb-2 text-[9px] font-semibold tracking-wide text-zinc-400 uppercase">
                    Legend
                  </p>
                  {activeLegend.kind === "list" ? (
                    <>
                    <ul className="space-y-1">
                      {activeLegend.items.slice(0, 12).map((item) => (
                        <li
                          key={`${item.label}-${item.color}`}
                          className="flex items-center gap-2 text-[10px] text-zinc-600"
                        >
                          <span
                            className="size-2.5 shrink-0 rounded-sm border border-black/10"
                            style={{ background: item.color }}
                          />
                          {item.label}
                        </li>
                      ))}
                    </ul>
                    <SizeLegendRows
                      title={activeLegend.sizesTitle}
                      rows={activeLegend.sizes}
                      fontSize={10}
                    />
                    </>
                  ) : (
                    <p className="text-[10px] text-zinc-500">
                      {activeLegend.title}
                    </p>
                  )}
                </div>
              ) : null}
            </div>

          <div className="mt-5">
            <div className="flex items-center gap-2 text-[10px] font-semibold tracking-wide text-zinc-400 uppercase">
              <Layers3 className="size-3.5" />
              <span>Layers</span>
            </div>
            <div className="mt-2 space-y-1">
              {layerListOverlays.map((overlay, index) => {
                const enabled =
                  visibility[overlay.id] ?? overlay.visible ?? true;
                const title = overlayDisplayTitle(overlay, mapBlock, index);
                return (
                  <div
                    key={overlay.id}
                    className="rounded-md border border-zinc-200/80 bg-white"
                  >
                    <div className="flex items-center gap-1 px-1.5 py-1.5">
                      <span className="line-clamp-2 min-w-0 flex-1 py-0.5 text-[11px] leading-snug font-medium text-zinc-800">
                        {title}
                      </span>
                      <button
                        type="button"
                        title={enabled ? "Hide layer" : "Show layer"}
                        onClick={() =>
                          setVisibility((current) => ({
                            ...current,
                            [overlay.id]: !enabled,
                          }))
                        }
                        className={`flex size-7 shrink-0 items-center justify-center rounded-md ${
                          enabled
                            ? "text-zinc-700 hover:bg-zinc-100"
                            : "text-zinc-300 hover:bg-zinc-50"
                        }`}
                      >
                        {enabled ? (
                          <Eye className="size-3.5" strokeWidth={1.75} />
                        ) : (
                          <EyeOff className="size-3.5" strokeWidth={1.75} />
                        )}
                      </button>
                      {overlay.kind !== "markers" &&
                      overlay.inspect?.enabled !== false ? (
                        <button
                          type="button"
                          title="Attribute table"
                          onClick={() => openTableForOverlay(overlay.id)}
                          className="flex size-7 shrink-0 items-center justify-center text-zinc-400 hover:text-zinc-700"
                        >
                          <Table2 className="size-3.5" />
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
        <div className="shrink-0 border-t border-zinc-200 px-2 py-1.5">
          <button
            type="button"
            onClick={() => setPanelOpen(false)}
            className="inline-flex size-8 items-center justify-center rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800"
            aria-label="Collapse details"
          >
            <PanelLeftClose className="size-4" strokeWidth={1.75} />
          </button>
        </div>
        </div>
      </aside>
      ) : !tableDocked ? (
      <aside
        className={`absolute inset-y-0 z-20 flex w-10 flex-col border-zinc-200 bg-white/96 ${
          paneLeft ? "left-0 border-r" : "right-0 border-l"
        }`}
      >
        <div className="min-h-0 flex-1" />
        <div className="shrink-0 border-t border-zinc-200 px-1 py-1.5">
          <button
            type="button"
            onClick={() => setPanelOpen(true)}
            className="inline-flex size-8 items-center justify-center rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800"
            aria-label="Expand details"
          >
            <PanelLeftClose
              className={`size-4 ${paneLeft ? "rotate-180" : ""}`}
              strokeWidth={1.75}
            />
          </button>
        </div>
      </aside>
      ) : null}
      <SharePublicationDialog
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        title={`Share ${pub.title}`}
        path={`/m/${slug}`}
        kindLabel="map"
        copyOnly
      />

      <div className="pointer-events-none absolute inset-0 z-30">
        <FeatureInspectPopup
          open={Boolean(inspect && inspectOverlay)}
          placement="bottom-right"
          properties={inspect?.properties || null}
          layerTitle={
            inspectOverlay
              ? overlayDisplayTitle(
                  inspectOverlay,
                  mapBlock,
                  document.overlays.indexOf(inspectOverlay),
                )
              : undefined
          }
          displayField={inspectOverlay?.inspect?.displayField}
          fieldAliases={inspectOverlay?.inspect?.fieldAliases}
          cardTemplate={inspectOverlay?.inspect?.cardTemplate}
          visibleFields={
            inspectOverlay?.inspect?.visibleFields ??
            inspectOverlay?.inspect?.allFields ??
            null
          }
          previewLimit={12}
          onClose={() => setInspect(null)}
          onViewAllAttributes={
            inspectOverlay
              ? () => openTableForOverlay(inspectOverlay.id)
              : undefined
          }
        />
      </div>

      </div>

      {tableDocked && tablePanel ? (
        <section className="flex h-full w-1/2 min-w-0 flex-col border-l border-zinc-200 bg-white">
          <PublishedTableChrome
            title={tableTitle}
            showDock={false}
            showUndock
            onUndock={() => {
              setTableDocked(false);
              setPanelOpen(true);
            }}
            onClose={closePublishedTable}
          />
          <div className="min-h-0 flex-1">{tablePanel}</div>
        </section>
      ) : null}

      {!tableDocked && tablePanel ? (
        <div
          className="absolute inset-0 z-40 flex items-center justify-center bg-zinc-900/45 px-6 py-3"
          onClick={closePublishedTable}
        >
          <div
            className="flex h-[min(94vh,72rem)] w-[min(94vw,76rem)] max-w-none flex-col overflow-hidden rounded-xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <PublishedTableChrome
              title={tableTitle}
              showDock
              onDock={dockPublishedTable}
              onClose={closePublishedTable}
            />
            <div className="min-h-0 flex-1">{tablePanel}</div>
          </div>
        </div>
      ) : null}
    </main>
  );
}

function PublishedTableChrome({
  title,
  showDock,
  showUndock,
  onDock,
  onUndock,
  onClose,
}: {
  title: string;
  showDock: boolean;
  showUndock?: boolean;
  onDock?: () => void;
  onUndock?: () => void;
  onClose: () => void;
}) {
  return (
    <div className="flex shrink-0 items-center gap-2 border-b border-zinc-200 px-3 py-2">
      <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-zinc-800">
        {title}
      </span>
      {showUndock ? (
        <button
          type="button"
          title="Undock"
          onClick={onUndock}
          className="inline-flex size-7 items-center justify-center rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800"
        >
          <AppWindow className="size-3.5" strokeWidth={1.75} />
        </button>
      ) : null}
      {showDock ? (
        <button
          type="button"
          title="Dock to the right"
          onClick={onDock}
          className="inline-flex size-7 items-center justify-center rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800"
        >
          <PanelRight className="size-3.5" strokeWidth={1.75} />
        </button>
      ) : null}
      <button
        type="button"
        title="Close"
        onClick={onClose}
        className="inline-flex size-7 items-center justify-center rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800"
      >
        <X className="size-3.5" strokeWidth={1.75} />
      </button>
    </div>
  );
}

const PLACEHOLDER_AUTHORS = new Set([
  "geospatial intelligence user",
  "geospatial-intelligence user",
  // Back-compat: maps authored before the Geospatial rename.
  "spatial intelligence user",
  "spatial-intelligence user",
]);

function publishedAuthorName(author?: string | null): string {
  const name = (author || "").trim();
  if (name && !PLACEHOLDER_AUTHORS.has(name.toLowerCase())) return name;
  return "—";
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-2.5 text-[11px]">
      <dt className="shrink-0 text-zinc-400">{label}</dt>
      <dd className="min-w-0 text-right text-zinc-700">{value}</dd>
    </div>
  );
}

function formatDate(value?: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleDateString(undefined, { dateStyle: "medium" });
}
