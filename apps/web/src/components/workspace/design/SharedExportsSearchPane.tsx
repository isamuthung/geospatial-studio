"use client";

import { useEffect, useMemo, useState } from "react";
import {
  BarChart3,
  Loader2,
  Map as MapIcon,
  Search,
  Table2,
  X,
} from "lucide-react";

import type { MapBlock, PlaceholderBlock } from "@/lib/workspace-board";
import type { MapOverlay } from "@/components/workspace/WorkspaceMapView";
import { ExportAssetCardPreview } from "@/components/workspace/design/ExportAssetCardPreview";
import { exportKindTone } from "@/lib/export-kind-tones";

export type SharedExportKind = "map" | "chart" | "table";

export type SharedExportPick = {
  exportAssetId: string;
  projectId: string;
  projectName: string;
  blockId: string;
  kind: SharedExportKind;
  title: string;
  snapshot: { asset: unknown };
};

type LibraryAsset = {
  id: string;
  projectId: string;
  projectName: string;
  tabId: string;
  tabTitle?: string;
  blockId?: string;
  kind: string;
  title: string;
  description?: string | null;
  metadata?: Record<string, unknown>;
};

type LibraryProject = { id: string; name: string };

type Props = {
  open: boolean;
  onClose: () => void;
  onPick: (pick: SharedExportPick) => void;
  allowKinds?: SharedExportKind[];
  /** Prefill / emphasize this project in the filter list. */
  currentProjectId?: string;
  /** Group workspace — only load Exports from that Group’s shared projects. */
  title?: string;
  /** Optional subtitle under the dialog title. */
  hint?: string;
  /** Optional local board assets shown under “This Project”. */
  localMaps?: MapBlock[];
  localAssets?: PlaceholderBlock[];
  mapOverlays?: MapOverlay[];
  studyArea?: Record<string, unknown> | null;
  /**
   * Maps come only from Contents map cards (`localMaps`). Skip Exports
   * library maps so renamed / off-board / other-project remnants do not appear.
   */
  mapsFromBoardOnly?: boolean;
};

const KIND_META: Record<
  SharedExportKind,
  { label: string; icon: typeof MapIcon; tone: string }
> = {
  map: {
    label: exportKindTone("map").label,
    icon: MapIcon,
    tone: exportKindTone("map").chip,
  },
  chart: {
    label: exportKindTone("chart").label,
    icon: BarChart3,
    tone: exportKindTone("chart").chip,
  },
  table: {
    label: exportKindTone("table").label,
    icon: Table2,
    tone: exportKindTone("table").chip,
  },
};

function isEmbedKind(value: string): value is SharedExportKind {
  return value === "map" || value === "chart" || value === "table";
}

function previewLines(asset: LibraryAsset): string[] {
  const meta = asset.metadata || {};
  const lines: string[] = [];
  if (asset.kind === "map") {
    const layers = meta.layerCount;
    if (typeof layers === "number") lines.push(`${layers} layer${layers === 1 ? "" : "s"}`);
    if (meta.basemap) lines.push(String(meta.basemap));
  }
  if (asset.kind === "chart" && meta.chartType) {
    lines.push(String(meta.chartType));
  }
  if (asset.tabTitle) lines.push(String(asset.tabTitle));
  return lines.slice(0, 3);
}

export function SharedExportsSearchPane({
  open,
  onClose,
  onPick,
  allowKinds = ["map", "chart", "table"],
  currentProjectId,
  title = "Search from Exports",
  hint,
  localMaps = [],
  localAssets = [],
  mapOverlays = [],
  studyArea = null,
  mapsFromBoardOnly = false,
}: Props) {
  const [assets, setAssets] = useState<LibraryAsset[]>([]);
  const [projects, setProjects] = useState<LibraryProject[]>([]);
  const [loading, setLoading] = useState(false);
  const [pickingId, setPickingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [kindFilter, setKindFilter] = useState<"all" | SharedExportKind>("all");
  const [projectFilter, setProjectFilter] = useState<string>("all");

  const allowKey = allowKinds.join(",");
  const mapOnlyBoard =
    mapsFromBoardOnly && allowKinds.length === 1 && allowKinds[0] === "map";

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const allowed = new Set(
      allowKey.split(",").filter(Boolean) as SharedExportKind[],
    );
    const skipLibrary =
      mapsFromBoardOnly && allowed.size === 1 && allowed.has("map");
    (async () => {
      setLoading(true);
      setError(null);
      if (skipLibrary) {
        setAssets([]);
        setProjects([]);
        setLoading(false);
        return;
      }
      try {
        const query = new URLSearchParams();
        const res = await fetch(
          `/api/exports/library${query.size ? `?${query}` : ""}`,
        );
        if (!res.ok) {
          if (!cancelled) {
            setAssets([]);
            setProjects([]);
            setError("Could not load Exports.");
          }
          return;
        }
        const data = (await res.json()) as {
          assets?: LibraryAsset[];
          projects?: LibraryProject[];
        };
        if (cancelled) return;
        setAssets(
          (data.assets || []).filter((a) => {
            if (!isEmbedKind(a.kind) || !allowed.has(a.kind)) return false;
            if (mapsFromBoardOnly && a.kind === "map") return false;
            return true;
          }),
        );
        setProjects(data.projects || []);
      } catch {
        if (!cancelled) {
          setAssets([]);
          setProjects([]);
          setError("Could not load Exports.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, allowKey, mapsFromBoardOnly]);

  useEffect(() => {
    if (!open) {
      const id = window.setTimeout(() => {
        setQ("");
        setKindFilter("all");
        setProjectFilter("all");
        setPickingId(null);
        setError(null);
      }, 0);
      return () => window.clearTimeout(id);
    }
  }, [open]);

  const localRows: LibraryAsset[] = useMemo(() => {
    const rows: LibraryAsset[] = [];
    if (allowKinds.includes("map")) {
      for (const m of localMaps) {
        rows.push({
          id: `local-map-${m.id}`,
          projectId: currentProjectId || "",
          projectName: "This Project",
          tabId: "",
          blockId: m.id,
          kind: "map",
          title: m.title || "Map",
          metadata: {
            layerCount: Array.isArray(m.stack)
              ? m.stack.length
              : Array.isArray(m.overlayLayerIds)
                ? m.overlayLayerIds.length
                : 0,
            basemap: m.basemap,
            local: true,
          },
        });
      }
    }
    for (const a of localAssets) {
      if (a.type === "chart" && allowKinds.includes("chart")) {
        rows.push({
          id: `local-chart-${a.id}`,
          projectId: currentProjectId || "",
          projectName: "This Project",
          tabId: "",
          blockId: a.id,
          kind: "chart",
          title: ("title" in a ? a.title : null) || "Chart",
          metadata: {
            chartType: "chartType" in a ? a.chartType : undefined,
            local: true,
          },
        });
      }
      if (a.type === "table" && allowKinds.includes("table")) {
        rows.push({
          id: `local-table-${a.id}`,
          projectId: currentProjectId || "",
          projectName: "This Project",
          tabId: "",
          blockId: a.id,
          kind: "table",
          title: ("title" in a ? a.title : null) || "Table",
          metadata: { local: true },
        });
      }
    }
    return rows;
  }, [localMaps, localAssets, allowKinds, currentProjectId]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const pool =
      projectFilter === "local"
        ? localRows
        : projectFilter === "all"
          ? [
              ...localRows,
              ...assets.filter(
                (a) =>
                  !(
                    currentProjectId &&
                    a.projectId === currentProjectId &&
                    localRows.some((l) => l.blockId === a.blockId && l.kind === a.kind)
                  ),
              ),
            ]
          : assets.filter((a) => a.projectId === projectFilter);

    return pool.filter((a) => {
      if (!isEmbedKind(a.kind)) return false;
      if (kindFilter !== "all" && a.kind !== kindFilter) return false;
      if (!needle) return true;
      const hay = `${a.title} ${a.projectName} ${a.tabTitle || ""} ${a.kind}`.toLowerCase();
      return hay.includes(needle);
    });
  }, [assets, localRows, q, kindFilter, projectFilter, currentProjectId]);

  async function pickAsset(asset: LibraryAsset) {
    if (!isEmbedKind(asset.kind) || !asset.blockId) return;
    const isLocal = Boolean(asset.metadata?.local) || asset.id.startsWith("local-");

    if (isLocal) {
      let snapshotAsset: unknown = null;
      if (asset.kind === "map") {
        snapshotAsset = localMaps.find((m) => m.id === asset.blockId) || null;
      } else {
        snapshotAsset = localAssets.find((a) => a.id === asset.blockId) || null;
      }
      if (!snapshotAsset) {
        setError("That board asset is no longer available.");
        return;
      }
      onPick({
        exportAssetId: asset.id,
        projectId: asset.projectId || currentProjectId || "",
        projectName: asset.projectName,
        blockId: asset.blockId,
        kind: asset.kind,
        title: asset.title,
        snapshot: { asset: snapshotAsset },
      });
      onClose();
      return;
    }

    setPickingId(asset.id);
    setError(null);
    try {
      const res = await fetch(`/api/exports/library/${asset.id}/content`);
      const data = (await res.json().catch(() => null)) as
        | {
            id?: string;
            projectId?: string;
            projectName?: string;
            blockId?: string;
            kind?: string;
            title?: string;
            snapshot?: { asset: unknown };
            detail?: string;
          }
        | null;
      if (!res.ok || !data?.snapshot || !data.blockId || !isEmbedKind(data.kind || "")) {
        setError(
          typeof data?.detail === "string"
            ? data.detail
            : "Could not load that asset.",
        );
        return;
      }
      onPick({
        exportAssetId: data.id || asset.id,
        projectId: data.projectId || asset.projectId,
        projectName: data.projectName || asset.projectName,
        blockId: data.blockId,
        kind: data.kind as SharedExportKind,
        title: data.title || asset.title,
        snapshot: data.snapshot,
      });
      onClose();
    } catch {
      setError("Could not load that asset.");
    } finally {
      setPickingId(null);
    }
  }

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-zinc-950/45 p-4 backdrop-blur-[2px]">
      <div
        className="flex w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-2xl"
        style={{ height: "min(720px, calc(100vh - 3rem))" }}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-zinc-100 px-5 py-4">
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold tracking-tight text-zinc-900">
              {title}
            </h2>
            <p className="mt-0.5 text-[11px] text-zinc-500">
              {hint ||
                (mapOnlyBoard
                  ? "Map cards from this project's Contents."
                  : mapsFromBoardOnly
                    ? "Maps from this project's Contents. Charts and tables from Exports."
                    : "Maps, charts, and tables from your projects.")}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
            aria-label="Close"
          >
            <X className="size-4" strokeWidth={1.75} />
          </button>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-zinc-100 px-5 py-3">
          <div className="relative min-w-[220px] flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-zinc-400"
              strokeWidth={1.75}
            />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search by name…"
              className="w-full rounded-lg border border-zinc-200 py-2 pr-3 pl-8 text-[12px] text-zinc-900 outline-none focus:border-zinc-400"
              autoFocus
            />
          </div>
          {mapOnlyBoard ? null : (
            <>
              <select
                value={kindFilter}
                onChange={(e) =>
                  setKindFilter(e.target.value as "all" | SharedExportKind)
                }
                className="rounded-lg border border-zinc-200 bg-white px-2.5 py-2 text-[11px] text-zinc-700 outline-none"
              >
                <option value="all">All Types</option>
                {allowKinds.map((k) => (
                  <option key={k} value={k}>
                    {KIND_META[k].label}
                  </option>
                ))}
              </select>
              <select
                value={projectFilter}
                onChange={(e) => setProjectFilter(e.target.value)}
                className="max-w-[220px] rounded-lg border border-zinc-200 bg-white px-2.5 py-2 text-[11px] text-zinc-700 outline-none"
              >
                <option value="all">All Projects</option>
                {localRows.length ? (
                  <option value="local">This Project (Board)</option>
                ) : null}
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {currentProjectId === p.id ? " · Current" : ""}
                  </option>
                ))}
              </select>
            </>
          )}
        </div>

        <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {loading ? (
            <div className="flex h-full min-h-[240px] flex-col items-center justify-center gap-2 text-zinc-400">
              <Loader2 className="size-5 animate-spin" strokeWidth={1.75} />
              <p className="text-[12px]">Loading Exports…</p>
            </div>
          ) : error && filtered.length === 0 ? (
            <p className="py-16 text-center text-[12px] text-zinc-500">{error}</p>
          ) : filtered.length === 0 ? (
            <p className="py-16 text-center text-[12px] text-zinc-500">
              {mapOnlyBoard
                ? localMaps.length === 0
                  ? "No map cards in Contents. Add a map block on the board first."
                  : "No matching maps."
                : "No matching maps, charts, or tables."}
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {filtered.map((asset) => {
                if (!isEmbedKind(asset.kind)) return null;
                const lines = previewLines(asset);
                const busy = pickingId === asset.id;
                const isLocal =
                  Boolean(asset.metadata?.local) ||
                  asset.id.startsWith("local-");
                let localSnapshot: { asset: unknown } | null = null;
                if (isLocal && asset.blockId) {
                  if (asset.kind === "map") {
                    const m = localMaps.find((x) => x.id === asset.blockId);
                    if (m) localSnapshot = { asset: m };
                  } else {
                    const a = localAssets.find((x) => x.id === asset.blockId);
                    if (a) localSnapshot = { asset: a };
                  }
                }
                return (
                  <button
                    key={`${asset.id}:${asset.blockId}`}
                    type="button"
                    disabled={Boolean(pickingId)}
                    onClick={() => void pickAsset(asset)}
                    className="group flex cursor-pointer flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white text-left transition hover:border-zinc-400 hover:shadow-md disabled:cursor-wait disabled:opacity-70"
                  >
                    <div className="relative">
                      <ExportAssetCardPreview
                        kind={asset.kind}
                        assetId={asset.id}
                        isLocal={isLocal}
                        metadata={asset.metadata}
                        localSnapshot={localSnapshot}
                        mapOverlays={mapOverlays}
                        studyArea={studyArea}
                      />
                      <div
                        className={`absolute top-2 left-2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-semibold ring-1 backdrop-blur-sm ${KIND_META[asset.kind].tone}`}
                      >
                        {(() => {
                          const Icon = KIND_META[asset.kind].icon;
                          return <Icon className="size-3" strokeWidth={1.75} />;
                        })()}
                        {KIND_META[asset.kind].label}
                      </div>
                      {busy ? (
                        <Loader2
                          className="absolute right-3 bottom-3 size-4 animate-spin text-zinc-500"
                          strokeWidth={1.75}
                        />
                      ) : null}
                    </div>
                    <div className="flex min-h-0 flex-1 flex-col gap-1 px-3.5 py-3">
                      <p className="truncate text-[12.5px] font-semibold text-zinc-900 group-hover:text-zinc-950">
                        {asset.title}
                      </p>
                      <p className="truncate text-[10.5px] text-zinc-500">
                        {asset.projectName}
                      </p>
                      {lines.length ? (
                        <p className="mt-auto line-clamp-2 text-[10px] leading-snug text-zinc-400">
                          {lines.join(" · ")}
                        </p>
                      ) : (
                        <p className="mt-auto text-[10px] text-zinc-400">
                          Select to insert
                        </p>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
          {error && filtered.length > 0 ? (
            <p className="mt-3 text-center text-[11px] text-rose-600">{error}</p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
