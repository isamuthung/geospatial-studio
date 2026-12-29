"use client";

import { useEffect, useRef, useState } from "react";
import { BarChart3, Loader2, Map as MapIcon, Table2 } from "lucide-react";

import { ChartRenderer } from "@/components/workspace/charts/ChartRenderer";
import { DesignMapEmbedPreview } from "@/components/workspace/design/DesignMapEmbedPreview";
import type { MapOverlay } from "@/components/workspace/WorkspaceMapView";
import type { BuiltChart } from "@/lib/chart-data";
import type { ChartType } from "@/lib/chart-model";
import type { ChartBlock, MapBlock } from "@/lib/workspace-board";
import {
  exportKindPreviewGradient,
  exportKindTone,
} from "@/lib/export-kind-tones";

type Kind = "map" | "chart" | "table";

type Props = {
  kind: Kind;
  /** Remote export asset id, or local-* id. */
  assetId: string;
  isLocal: boolean;
  metadata?: Record<string, unknown>;
  /** Local board snapshot when available without fetching. */
  localSnapshot?: { asset: unknown } | null;
  mapOverlays?: MapOverlay[];
  studyArea?: Record<string, unknown> | null;
};

const cache = new Map<string, { asset: unknown }>();

function demoChart(type: ChartType): BuiltChart {
  const colors = ["#7c6bc7", "#0ea5e9", "#10b981", "#f59e0b", "#ef4444"];
  if (type === "scatter") {
    return {
      type,
      points: [
        { label: "a", value: 0, x: 1, y: 2, color: colors[0] },
        { label: "b", value: 0, x: 2, y: 3.2, color: colors[0] },
        { label: "c", value: 0, x: 3, y: 2.4, color: colors[0] },
        { label: "d", value: 0, x: 4, y: 4.1, color: colors[0] },
        { label: "e", value: 0, x: 5, y: 3.6, color: colors[0] },
      ],
      seriesLabels: ["Series"],
      error: null,
      xTitle: "",
      yTitle: "",
    };
  }
  if (type === "pie") {
    return {
      type,
      points: [
        { label: "A", value: 34, color: colors[0] },
        { label: "B", value: 22, color: colors[1] },
        { label: "C", value: 18, color: colors[2] },
        { label: "D", value: 26, color: colors[3] },
      ],
      seriesLabels: [],
      error: null,
      xTitle: "",
      yTitle: "",
    };
  }
  return {
    type: type === "histogram" ? "bar" : type,
    points: [
      { label: "A", value: 42, color: colors[0] },
      { label: "B", value: 68, color: colors[1] },
      { label: "C", value: 35, color: colors[2] },
      { label: "D", value: 81, color: colors[3] },
      { label: "E", value: 54, color: colors[4] },
    ],
    seriesLabels: ["Value"],
    error: null,
    xTitle: "",
    yTitle: "",
  };
}

function asMapBlock(asset: unknown): MapBlock | null {
  if (!asset || typeof asset !== "object") return null;
  const m = asset as MapBlock;
  if (m.type !== "map" && !("stack" in m || "overlayLayerIds" in m)) return null;
  return { ...m, type: "map", title: m.title || "Map" } as MapBlock;
}

function asChartBlock(asset: unknown): ChartBlock | null {
  if (!asset || typeof asset !== "object") return null;
  const c = asset as ChartBlock;
  if (c.type && c.type !== "chart") return null;
  return c;
}

function tableColumns(asset: unknown): string[] {
  if (!asset || typeof asset !== "object") return [];
  const t = asset as Record<string, unknown>;
  const cols = t.visibleColumns || t.columns || t.fields;
  if (Array.isArray(cols)) {
    return cols
      .map((c) =>
        typeof c === "string"
          ? c
          : c && typeof c === "object" && "name" in c
            ? String((c as { name: unknown }).name)
            : "",
      )
      .filter(Boolean)
      .slice(0, 5);
  }
  return [];
}

function chartTypeFrom(
  metadata: Record<string, unknown> | undefined,
  snapshot: { asset: unknown } | null,
): ChartType {
  const fromMeta = String(metadata?.chartType || "").toLowerCase();
  const chart = asChartBlock(snapshot?.asset);
  const fromSnap = String(chart?.chartType || "").toLowerCase();
  const raw = fromSnap || fromMeta || "bar";
  if (
    raw === "line" ||
    raw === "pie" ||
    raw === "scatter" ||
    raw === "area" ||
    raw === "histogram" ||
    raw === "bar"
  ) {
    return raw;
  }
  return "bar";
}

export function ExportAssetCardPreview({
  kind,
  assetId,
  isLocal,
  metadata,
  localSnapshot,
  mapOverlays = [],
  studyArea = null,
}: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [fetched, setFetched] = useState<{ asset: unknown } | null>(
    () => cache.get(assetId) || null,
  );
  const [loading, setLoading] = useState(false);
  const snapshot = localSnapshot || fetched;

  useEffect(() => {
    if (!localSnapshot) return;
    cache.set(assetId, localSnapshot);
  }, [assetId, localSnapshot]);

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    let cancelled = false;
    const io = new IntersectionObserver(
      (entries) => {
        if (!cancelled && entries.some((e) => e.isIntersecting)) {
          setVisible(true);
        }
      },
      { rootMargin: "80px" },
    );
    io.observe(el);
    return () => {
      cancelled = true;
      io.disconnect();
    };
  }, []);

  useEffect(() => {
    if (!visible || isLocal || snapshot || assetId.startsWith("local-")) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/exports/library/${assetId}/content`);
        if (!res.ok) return;
        const data = (await res.json()) as { snapshot?: { asset: unknown } };
        if (cancelled || !data.snapshot) return;
        cache.set(assetId, data.snapshot);
        setFetched(data.snapshot);
      } catch {
        /* keep decorative fallback */
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [visible, isLocal, snapshot, assetId]);

  const mapBlock = kind === "map" ? asMapBlock(snapshot?.asset) : null;
  const columns = kind === "table" ? tableColumns(snapshot?.asset) : [];
  const chartType = chartTypeFrom(metadata, snapshot);

  return (
    <div
      ref={rootRef}
      className="relative h-32 w-full overflow-hidden bg-zinc-100"
    >
      {kind === "map" && mapBlock ? (
        <DesignMapEmbedPreview
          mapBlock={mapBlock}
          studyArea={studyArea}
          overlays={
            isLocal
              ? mapOverlays.filter(
                  (o) => !o.mapBlockId || o.mapBlockId === mapBlock.id,
                )
              : []
          }
          interactive={false}
          className="absolute inset-0 h-full w-full"
        />
      ) : kind === "chart" ? (
        <div className="absolute inset-0 flex items-center justify-center bg-[linear-gradient(160deg,#f8f5ff_0%,#fafafa_70%)] p-2">
          <ChartRenderer
            chart={demoChart(chartType)}
            width={220}
            height={110}
            hideChrome
            className="opacity-95"
          />
        </div>
      ) : kind === "table" ? (
        <div className="absolute inset-0 bg-[linear-gradient(160deg,#f0faf4_0%,#fafafa_70%)] p-3">
          <div className="h-full overflow-hidden rounded-md border border-emerald-100/80 bg-white/90 shadow-sm">
            <div className="grid grid-cols-3 gap-px border-b border-emerald-50 bg-emerald-50/80 px-2 py-1.5">
              {(columns.length ? columns : ["Field A", "Field B", "Field C"])
                .slice(0, 3)
                .map((c) => (
                  <span
                    key={c}
                    className="truncate text-[8px] font-semibold tracking-wide text-emerald-800 uppercase"
                  >
                    {c}
                  </span>
                ))}
            </div>
            {[0, 1, 2].map((row) => (
              <div
                key={row}
                className="grid grid-cols-3 gap-px border-b border-zinc-50 px-2 py-1.5 last:border-0"
              >
                {[0, 1, 2].map((col) => (
                  <span
                    key={col}
                    className="h-1.5 rounded bg-zinc-200/80"
                    style={{ width: `${70 - row * 8 - col * 5}%` }}
                  />
                ))}
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div
          className={`absolute inset-0 flex items-center justify-center ${exportKindPreviewGradient(kind)}`}
        >
          {kind === "map" ? (
            <MapIcon
              className={`size-7 ${exportKindTone("map").iconMuted}`}
              strokeWidth={1.5}
            />
          ) : kind === "chart" ? (
            <BarChart3
              className={`size-7 ${exportKindTone("chart").iconMuted}`}
              strokeWidth={1.5}
            />
          ) : (
            <Table2
              className={`size-7 ${exportKindTone("table").iconMuted}`}
              strokeWidth={1.5}
            />
          )}
        </div>
      )}

      {loading ? (
        <div className="absolute inset-0 flex items-center justify-center bg-white/40">
          <Loader2 className="size-4 animate-spin text-zinc-400" strokeWidth={1.75} />
        </div>
      ) : null}
    </div>
  );
}
