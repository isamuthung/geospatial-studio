import type { FeatureCollection } from "geojson";

import { isTransientMapLoadError } from "@/lib/api-connection-error";
import { layerSurvivesBoardCleanup } from "@/lib/board-layer-cleanup";
import {
  formatClipErrorDetail,
  humanLayerMessage,
} from "@/lib/layer-lifecycle";
import { isSheetsDerivedLayerIds } from "@/lib/feature-ids";
import { sheetSessionIsLayerInspect } from "@/lib/sheet-document";
import type { Project, ProjectLayer } from "@/lib/projects";
import {
  applyMapPointSizeToStyle,
  isFactoryPointRadius,
  isSimplePointStyle,
  mapPointRadius,
  normalizeMapPointSizePreset,
} from "@/lib/map-point-size";
import type { LayerStyleSpec } from "@/lib/symbology-schema";
import {
  applyOpacityToStyle,
  defaultLayerStyle,
  migrateLegacyDefaultLayerStyle,
  opacityFromStyle,
} from "@/lib/symbology-schema";
import type {
  LayerBlock,
  MapBlock,
  MapStackEntry,
  WorkspaceSnapshot,
  WorkspaceTab,
} from "@/lib/workspace-board";
import {
  activeTab,
  createMapBlock,
  createMapBlockForSnapshot,
  emptyMapTab,
  isBoardBlockVisible,
  normalizeSnapshot,
} from "@/lib/workspace-board";

export type LayerGeojsonPayload = FeatureCollection & {
  status?: string;
  featureCount?: number;
  layerId?: string;
  displayTitle?: string;
  errorMessage?: string | null;
  errorCode?: string | null;
  empty?: boolean;
  /** Present for raster windows, which have no vector features. */
  coverageKind?: string | null;
  /** tiles when the map should draw vector tiles instead of this feature list. */
  displayMode?: string | null;
};

/** Skip a second PostGIS clip when the project layer already has features. */
export function clippedLayersReady(
  projectLayers: ProjectLayer[] | undefined,
  layerIds: string[],
): ProjectLayer[] | null {
  const byId = new Map((projectLayers || []).map((layer) => [layer.id, layer]));
  const ready: ProjectLayer[] = [];
  for (const id of layerIds) {
    const layer = byId.get(id);
    if (
      !layer ||
      (layer.status !== "clipped" && layer.status !== "ready") ||
      (layer.feature_count ?? 0) <= 0
    ) {
      return null;
    }
    ready.push(layer);
  }
  return ready.length === layerIds.length ? ready : null;
}

export async function refreshLiveLayerApi(
  projectId: string,
  layerId: string,
  signal?: AbortSignal,
): Promise<ProjectLayer> {
  const res = await fetch(
    `/api/projects/${projectId}/layers/${layerId}/refresh`,
    { method: "POST", signal },
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail =
      typeof data.detail === "string"
        ? data.detail
        : "Live refresh failed";
    throw new Error(detail);
  }
  return data as ProjectLayer;
}

export async function clipLayersApi(
  projectId: string,
  layerIds: string[],
  signal?: AbortSignal,
  mapBlockId?: string,
): Promise<{ layers: ProjectLayer[]; snapshot?: WorkspaceSnapshot }> {
  const res = await fetch(`/api/projects/${projectId}/layers/clip`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      layerIds,
      mapBlockId: mapBlockId || undefined,
    }),
    signal,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(formatClipErrorDetail(data.detail));
  }
  return {
    layers: data.layers as ProjectLayer[],
    snapshot: data.snapshot ? normalizeSnapshot(data.snapshot) : undefined,
  };
}

export async function fetchLayerGeojson(
  projectId: string,
  layerId: string,
  signal?: AbortSignal,
): Promise<LayerGeojsonPayload> {
  const res = await fetch(
    `/api/projects/${projectId}/layers/${layerId}/geojson`,
    { signal },
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = typeof data.detail === "string" ? data.detail : "";
    if (res.status === 502 || res.status === 503 || res.status === 504) {
      throw new Error(detail || "Failed to fetch");
    }
    throw new Error(detail || "GeoJSON failed");
  }
  return data as LayerGeojsonPayload;
}

const GEOJSON_LOAD_TIMEOUT_MS = 30_000;

/**
 * One reload or a restarting API should not stick an Error chip on the row.
 * A hung request is cut off so the rest of the stack can load. Connection
 * drops get a short retry; a timeout is left for the caller's later pass.
 */
export async function fetchLayerGeojsonResilient(
  projectId: string,
  layerId: string,
  signal?: AbortSignal,
): Promise<LayerGeojsonPayload> {
  const delays = [400, 1200];
  let last: unknown;
  for (let attempt = 0; attempt <= delays.length; attempt += 1) {
    if (signal?.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }
    const controller = new AbortController();
    const onAbort = () => controller.abort();
    signal?.addEventListener("abort", onAbort);
    const timer = setTimeout(() => controller.abort(), GEOJSON_LOAD_TIMEOUT_MS);
    try {
      return await fetchLayerGeojson(projectId, layerId, controller.signal);
    } catch (err) {
      if (signal?.aborted) throw err;
      const timedOut = controller.signal.aborted;
      const transient = timedOut || isTransientMapLoadError(err);
      last = transient
        ? new Error(timedOut ? "Failed to fetch" : err instanceof Error ? err.message : "Failed to fetch")
        : err;
      if (!transient || timedOut || attempt === delays.length) throw last;
      await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    }
  }
  throw last instanceof Error ? last : new Error("Failed to fetch");
}

/** Summarize clip results for toasts (empty / error / success). */
export function summarizeClipResult(layers: ProjectLayer[]): {
  ok: ProjectLayer[];
  empty: ProjectLayer[];
  errored: ProjectLayer[];
  message: string | null;
} {
  const ok = layers.filter(
    (l) => l.status !== "error" && (l.feature_count ?? 0) > 0,
  );
  const empty = layers.filter(
    (l) => l.status !== "error" && (l.feature_count ?? 0) === 0,
  );
  const errored = layers.filter((l) => l.status === "error");
  const parts: string[] = [];
  if (ok.length === 1) parts.push("1 layer clipped");
  else if (ok.length > 1) parts.push(`${ok.length} layers clipped`);
  if (empty.length === 1) {
    parts.push(
      `1 empty (no intersect): ${empty[0]!.display_title}`,
    );
  } else if (empty.length > 1) {
    parts.push(
      `${empty.length} empty (no intersect): ${empty
        .map((l) => l.display_title)
        .join(", ")}`,
    );
  }
  if (layers.some((l) => l.display_mode === "tiles")) {
    parts.push("Zoom in to see individual features");
  }
  if (errored.length) {
    parts.push(
      errored
        .map((l) => {
          const code = (l as { error_code?: string | null }).error_code;
          const human = humanLayerMessage(l.error_message);
          if (code && human) return `${code}: ${human}`;
          return human || code || l.display_title;
        })
        .join("; "),
    );
  }
  return {
    ok,
    empty,
    errored,
    message: parts.length ? parts.join(" · ") : null,
  };
}

function dedupeStack(stack: MapStackEntry[]): MapStackEntry[] {
  const seen = new Set<string>();
  const out: MapStackEntry[] = [];
  for (const entry of stack) {
    if (!entry.projectLayerId || seen.has(entry.projectLayerId)) continue;
    seen.add(entry.projectLayerId);
    out.push(entry);
  }
  return out;
}

function mapOwnerTab(
  snap: WorkspaceSnapshot,
  targetMapId?: string,
): WorkspaceTab {
  if (targetMapId) {
    const owner = snap.tabs.find((tab) =>
      tab.mapBlocks.some((map) => map.id === targetMapId),
    );
    if (owner) return owner;
  }
  return activeTab(snap);
}

/**
 * Put layer rows on the map stack immediately, before the clip request returns.
 * Board cards hide while their id is on a stack. Returns ids that were not
 * already on that map, so a failed clip can take only those rows back off.
 * ``supersedeIds`` are other project layers of the same source; they come off
 * this map so the name is not listed twice.
 */
export function stageLayersOnMap(
  snap: WorkspaceSnapshot,
  layers: { projectLayerId: string; title: string }[],
  targetMapId?: string,
  supersedeIds?: string[],
): { snap: WorkspaceSnapshot; addedIds: string[] } {
  if (!layers.length) return { snap, addedIds: [] };
  const tab = mapOwnerTab(snap, targetMapId);
  let maps = [...tab.mapBlocks];
  if (!maps.length) maps = [createMapBlockForSnapshot(snap, 0)];
  const found = targetMapId
    ? maps.findIndex((m) => m.id === targetMapId)
    : 0;
  const mapIdx = found >= 0 ? found : 0;
  const map = { ...maps[mapIdx]! };
  const drop = new Set(supersedeIds || []);
  const stack: MapStackEntry[] = dedupeStack(
    (map.stack || []).filter((entry) => !drop.has(entry.projectLayerId)),
  );
  const addedIds: string[] = [];
  for (const layer of layers) {
    if (!layer.projectLayerId) continue;
    if (stack.some((s) => s.projectLayerId === layer.projectLayerId)) continue;
    stack.push({
      projectLayerId: layer.projectLayerId,
      visible: true,
      title: layer.title.trim() || "Layer",
    });
    addedIds.push(layer.projectLayerId);
  }
  const superseded = (map.stack || []).some((entry) =>
    drop.has(entry.projectLayerId),
  );
  if (!addedIds.length && !superseded) return { snap, addedIds: [] };
  map.stack = stack;
  map.overlayLayerIds = stack.map((s) => s.projectLayerId);
  maps[mapIdx] = map;
  const stackIds = stack.map((s) => s.projectLayerId);
  return {
    addedIds,
    snap: normalizeSnapshot({
      ...snap,
      activeMapBlockId: map.id,
      mapUi: {
        ...(snap.mapUi || {
          layerStyles: {},
          highlightedFeatureIndicesByLayer: {},
        }),
        stackOrder: stackIds,
      },
      tabs: snap.tabs.map((t) =>
        t.id === tab.id ? { ...t, mapBlocks: maps } : t,
      ),
    }),
  };
}

/** Drop optimistic stack rows after a clip error. Leaves rows that were already there. */
export function unstageLayersFromMap(
  snap: WorkspaceSnapshot,
  projectLayerIds: string[],
  targetMapId?: string,
): WorkspaceSnapshot {
  if (!projectLayerIds.length) return snap;
  const drop = new Set(projectLayerIds);
  const ownerId = targetMapId ? mapOwnerTab(snap, targetMapId).id : snap.activeTabId;
  return normalizeSnapshot({
    ...snap,
    tabs: snap.tabs.map((tab) => {
      const maps = tab.mapBlocks.map((m) => {
        const targeted = targetMapId
          ? m.id === targetMapId
          : tab.id === ownerId &&
            m.id === (snap.activeMapBlockId || tab.mapBlocks[0]?.id);
        if (!targeted) return m;
        const stack = dedupeStack(
          (m.stack || []).filter((s) => !drop.has(s.projectLayerId)),
        );
        if (stack.length === (m.stack || []).length) return m;
        return {
          ...m,
          stack,
          overlayLayerIds: stack.map((s) => s.projectLayerId),
        };
      });
      return { ...tab, mapBlocks: maps };
    }),
  });
}

function stackTitle(layer: ProjectLayer): string {
  return (
    (layer.display_title && layer.display_title.trim()) ||
    layer.catalog_layer_id ||
    "Layer"
  );
}

function upsertStackLayer(
  stack: MapStackEntry[],
  layer: ProjectLayer,
): MapStackEntry[] {
  const next = dedupeStack(stack);
  const title = stackTitle(layer);
  const i = next.findIndex((s) => s.projectLayerId === layer.id);
  if (i < 0) {
    next.push({ projectLayerId: layer.id, visible: true, title });
    return next;
  }
  next[i] = {
    ...next[i]!,
    title,
    visible: next[i]!.visible !== false,
  };
  return next;
}

/** Merge clipped layers into a Map block stack; consume successful Layer blocks. */
export function applyTurnIntoMap(
  snap: WorkspaceSnapshot,
  clipped: ProjectLayer[],
  _layerBlocks: LayerBlock[],
  targetMapId?: string,
): WorkspaceSnapshot {
  const attached = clipped.filter(
    (l) => l.status !== "error" && (l.feature_count ?? 0) > 0,
  );
  const empty = clipped.filter(
    (l) => l.status !== "error" && (l.feature_count ?? 0) === 0,
  );
  const failed = clipped.filter((l) => l.status === "error");
  // Only the card just placed leaves the board. Other layers, including a
  // derived layer that shares a catalog source, stay on the map and the board.
  const ordinary = [...attached, ...empty].filter(
    (l) => !isFilterDerivedLayer(l),
  );
  const consumeIds = new Set(ordinary.map((l) => l.id));
  const failedIds = new Set(failed.map((l) => l.id));
  const statusById = Object.fromEntries(clipped.map((l) => [l.id, l.status]));
  const place = [...attached, ...empty];
  const owner = mapOwnerTab(snap, targetMapId);
  let stackIds: string[] = [];

  const tabs = snap.tabs.map((tab) => {
    let maps: MapBlock[] = tab.mapBlocks.map((m) => ({
      ...m,
      stack: dedupeStack([...(m.stack || [])]),
    }));
    if (!maps.length && tab.id === owner.id && !targetMapId) {
      maps = [createMapBlockForSnapshot(snap, 0)];
    }
    const targetIdx = targetMapId
      ? maps.findIndex((m) => m.id === targetMapId)
      : tab.id === owner.id
        ? 0
        : -1;
    if (targetIdx >= 0) {
      const map = { ...maps[targetIdx]! };
      let stack = dedupeStack([...(map.stack || [])]);
      for (const layer of place) stack = upsertStackLayer(stack, layer);
      map.stack = stack;
      map.overlayLayerIds = stack.map((s) => s.projectLayerId);
      maps[targetIdx] = map;
      stackIds = stack.map((s) => s.projectLayerId);
    }
    // The placed catalog card leaves the board. Filter cards and every other
    // layer stay, even when they share a catalog source.
    const nextLayers = tab.layerBlocks
      .filter((b) => {
        const plid = b.projectLayerId || "";
        if (!plid) return true;
        if (b.kind === "filter" || b.derivedLayerId) return true;
        if (consumeIds.has(plid)) return false;
        return true;
      })
      .map((b) => {
        const plid = b.projectLayerId || "";
        if (plid && failedIds.has(plid)) {
          return { ...b, status: "error" as const, showOnMap: false };
        }
        if (plid && statusById[plid]) {
          return { ...b, status: statusById[plid] };
        }
        return b;
      });
    return { ...tab, mapBlocks: maps, layerBlocks: nextLayers };
  });

  return normalizeSnapshot({
    ...snap,
    activeMapBlockId:
      place.length && targetMapId ? targetMapId : snap.activeMapBlockId,
    mapUi: {
      ...(snap.mapUi || {
        layerStyles: {},
        highlightedFeatureIndicesByLayer: {},
      }),
      // Keep recipe / legacy readers in sync; paint order uses map.stack.
      stackOrder: stackIds.length ? stackIds : snap.mapUi?.stackOrder,
    },
    tabs,
  });
}

/**
 * Automatic board cleanup must not delete a project layer.
 *
 * A layer the user added, a plug-in input, and a layer saved in a plug-in
 * preset often have no map card yet. Missing from the board is not a delete.
 * The user still removes a layer from Contents or its card, which records the
 * id and deletes that row on purpose.
 */
export function layerSurvivesOrphanPrune(layer: {
  dimension?: string | null;
  layer_key?: string | null;
  catalog_layer_id?: string | null;
  catalog_source_id?: string | null;
  id?: string;
}): boolean {
  return layerSurvivesBoardCleanup({
    id: layer.id || "",
    dimension: layer.dimension,
    layer_key: layer.layer_key,
    catalog_layer_id: layer.catalog_layer_id,
    catalog_source_id: layer.catalog_source_id,
  });
}

const LAYER_KEY_UUID =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/** Derived, overlap, and service layers whose key still names a removed layer. */
export function layerIdsDerivedFrom(
  layers: { id: string; layer_key?: string | null }[],
  removedIds: Iterable<string>,
): string[] {
  const gone = new Set(
    [...removedIds].map((id) => id.toLowerCase()).filter(Boolean),
  );
  const extra: string[] = [];
  let grew = true;
  while (grew) {
    grew = false;
    for (const layer of layers) {
      const id = layer.id.toLowerCase();
      if (!id || gone.has(id)) continue;
      const key = (layer.layer_key || "").toLowerCase();
      if (!key) continue;
      const refs = key.match(LAYER_KEY_UUID) || [];
      if (!refs.some((ref) => gone.has(ref))) continue;
      gone.add(id);
      extra.push(layer.id);
      grew = true;
    }
  }
  return extra;
}

function projectLayerStillExists(
  id: string | null | undefined,
  liveProjectLayerIds: Set<string>,
): boolean {
  if (!id || id.startsWith("pending:") || id.startsWith("__")) return true;
  return liveProjectLayerIds.has(id);
}

/** Drop cards and map rows whose project layer was already deleted. */
export function pruneMissingLayerCards(
  snap: WorkspaceSnapshot,
  liveProjectLayerIds: Set<string>,
): WorkspaceSnapshot {
  if (!liveProjectLayerIds.size) return snap;
  let changed = false;
  const tabs = snap.tabs.map((tab) => {
    const layerBlocks = tab.layerBlocks.filter((block) => {
      const id = block.derivedLayerId || block.projectLayerId;
      if (projectLayerStillExists(id, liveProjectLayerIds)) return true;
      changed = true;
      return false;
    });
    const mapBlocks = tab.mapBlocks.map((block) => {
      // An analysis stack is the block's layer list. A refresh that has not
      // caught up with a new result must not wipe it. Delete still goes
      // through forgetProjectLayerInSnapshot.
      if (block.kind === "analysis") return block;
      const stack = (block.stack || []).filter((entry) => {
        if (projectLayerStillExists(entry.projectLayerId, liveProjectLayerIds)) {
          return true;
        }
        changed = true;
        return false;
      });
      const overlayLayerIds = (block.overlayLayerIds || []).filter((id) => {
        if (projectLayerStillExists(id, liveProjectLayerIds)) return true;
        changed = true;
        return false;
      });
      if (
        stack.length === (block.stack || []).length &&
        overlayLayerIds.length === (block.overlayLayerIds || []).length
      ) {
        return block;
      }
      return { ...block, stack, overlayLayerIds };
    });
    if (
      layerBlocks.length === tab.layerBlocks.length &&
      mapBlocks.every((block, index) => block === tab.mapBlocks[index])
    ) {
      return tab;
    }
    return { ...tab, layerBlocks, mapBlocks };
  });
  let next: WorkspaceSnapshot = changed ? { ...snap, tabs } : snap;
  const missing = new Set<string>();
  for (const tab of [...(next.tabs || []), ...(next.libraryTabs || [])]) {
    if (tab.type === "clean-ai" && tab.cleanAi) {
      const sources = tab.cleanAi.sources || [];
      const kind = tab.cleanAi.join?.kind;
      if (sources.length === 1 && (!kind || kind === "none")) {
        const id = sources[0]?.projectLayerId || "";
        if (id && !projectLayerStillExists(id, liveProjectLayerIds)) missing.add(id);
      }
    }
    if (tab.type === "attribute-table" && tab.attributeTableId) {
      const table = (next.attributeTables || []).find(
        (item) => item.id === tab.attributeTableId,
      );
      const id = table?.projectLayerId || "";
      if (id && !projectLayerStillExists(id, liveProjectLayerIds)) missing.add(id);
    }
  }
  for (const id of missing) {
    const forgotten = forgetProjectLayerInSnapshot(next, id);
    if (forgotten !== next) {
      next = forgotten;
      changed = true;
    }
  }
  if (!changed) return snap;
  return normalizeSnapshot(next);
}

/**
 * Attach a project layer to a map block anywhere in the project
 * (any tab). Used by Search AI Export as Layer and similar flows.
 */
export function attachProjectLayerToMapBlock(
  snap: WorkspaceSnapshot,
  layer: Pick<
    ProjectLayer,
    "id" | "display_title" | "feature_count" | "status"
  >,
  targetMapBlockId: string,
): WorkspaceSnapshot {
  const title =
    (layer.display_title && layer.display_title.trim()) ||
    "Layer";
  let found = false;
  const tabs = snap.tabs.map((tab) => {
    const idx = (tab.mapBlocks || []).findIndex(
      (m) => m.id === targetMapBlockId,
    );
    if (idx < 0) return tab;
    found = true;
    const maps = [...tab.mapBlocks];
    const map = { ...maps[idx]! };
    const stack: MapStackEntry[] = [...(map.stack || [])];
    if (!stack.some((s) => s.projectLayerId === layer.id)) {
      stack.push({
        projectLayerId: layer.id,
        visible: true,
        title,
      });
    } else {
      const i = stack.findIndex((s) => s.projectLayerId === layer.id);
      if (i >= 0) {
        stack[i] = {
          ...stack[i]!,
          title,
          visible: stack[i]!.visible !== false,
        };
      }
    }
    map.stack = stack;
    map.overlayLayerIds = stack.map((s) => s.projectLayerId);
    maps[idx] = map;
    return { ...tab, mapBlocks: maps };
  });
  if (!found) return snap;
  return normalizeSnapshot({
    ...snap,
    tabs,
    activeMapBlockId: targetMapBlockId,
  });
}

export function mergeProjectLayers(
  project: Project,
  updated: ProjectLayer[],
): Project {
  const byId = new Map((project.layers || []).map((l) => [l.id, l]));
  for (const l of updated) byId.set(l.id, l);
  const layers = Array.from(byId.values());
  return { ...project, layers, layer_count: layers.length };
}

export function stackFromMap(map: MapBlock): MapStackEntry[] {
  if (map.stack?.length) return map.stack;
  return (map.overlayLayerIds || []).map((id) => ({
    projectLayerId: id,
    visible: true,
  }));
}

function usableWorkspaceTitle(title: string | null | undefined): string | null {
  const name = (title || "").trim();
  if (name.length <= 1 || name === "(" || name === ")") return null;
  return name;
}

/**
 * Names the workspace is showing for each project layer.
 * A layer card wins over a map-stack label. The project catalog title is not included.
 */
export function workspaceLayerTitles(
  snapshot: Pick<WorkspaceSnapshot, "tabs" | "libraryTabs">,
): Map<string, string> {
  const stacks = new Map<string, string>();
  const cards = new Map<string, string>();
  const tabs = [...(snapshot.tabs || []), ...(snapshot.libraryTabs || [])];
  for (const tab of tabs) {
    for (const map of tab.mapBlocks || []) {
      for (const entry of stackFromMap(map)) {
        const name = usableWorkspaceTitle(entry.title);
        if (name && entry.projectLayerId) stacks.set(entry.projectLayerId, name);
      }
    }
    for (const block of tab.layerBlocks || []) {
      if (block.boardCopy) continue;
      const name = usableWorkspaceTitle(block.title);
      const id = block.projectLayerId || block.derivedLayerId || null;
      if (name && id) cards.set(id, name);
    }
  }
  const titles = new Map(stacks);
  for (const [id, name] of cards) titles.set(id, name);
  return titles;
}

/** Map tab that currently owns this MapBlock id. */
export function findTabOwningMapBlock(
  snap: WorkspaceSnapshot,
  mapBlockId: string | null | undefined,
): WorkspaceTab | null {
  if (!mapBlockId) return null;
  return (
    snap.tabs.find(
      (t) => t.type === "map" && t.mapBlocks.some((m) => m.id === mapBlockId),
    ) || null
  );
}

/** Map tab that has this project layer on a stack or floating/derived LayerBlock. */
export function findTabOwningProjectLayer(
  snap: WorkspaceSnapshot,
  projectLayerId: string | null | undefined,
): WorkspaceTab | null {
  if (!projectLayerId) return null;
  for (const t of snap.tabs) {
    if (t.type !== "map") continue;
    for (const m of t.mapBlocks) {
      if (stackFromMap(m).some((e) => e.projectLayerId === projectLayerId)) {
        return t;
      }
    }
  }
  return (
    snap.tabs.find(
      (t) =>
        t.type === "map" &&
        t.layerBlocks.some(
          (b) =>
            b.projectLayerId === projectLayerId ||
            b.derivedLayerId === projectLayerId,
        ),
    ) || null
  );
}

/**
 * Board assets (charts, tables, derived cards) belong on the Map tab that owns
 * the acted-on map/layer — not the first map tab in the strip.
 */
export function resolveBoardAssetTab(
  snap: WorkspaceSnapshot,
  opts?: {
    mapBlockId?: string | null;
    projectLayerId?: string | null;
  },
): WorkspaceTab {
  return (
    findTabOwningMapBlock(snap, opts?.mapBlockId) ||
    findTabOwningProjectLayer(snap, opts?.projectLayerId) ||
    findTabOwningMapBlock(snap, snap.activeMapBlockId) ||
    snap.tabs.find((t) => t.type === "map" && t.id === snap.activeTabId) ||
    snap.tabs.find((t) => t.type === "map") ||
    activeTab(snap)
  );
}

/** Prefer the map that holds the layer; else active map on that tab; else first. */
export function resolveMapBlockForLayer(
  tab: WorkspaceTab,
  projectLayerId: string | null | undefined,
  preferredMapBlockId?: string | null,
): MapBlock | null {
  if (preferredMapBlockId) {
    const preferred = tab.mapBlocks.find((m) => m.id === preferredMapBlockId);
    if (preferred) return preferred;
  }
  if (projectLayerId) {
    const onStack = tab.mapBlocks.find((m) =>
      stackFromMap(m).some((e) => e.projectLayerId === projectLayerId),
    );
    if (onStack) return onStack;
  }
  return tab.mapBlocks[0] || null;
}

/** Project layer ids currently on any map stack in a tab. */
export function projectLayerIdsOnMapStacks(tab: {
  mapBlocks?: MapBlock[];
}): Set<string> {
  const ids = new Set<string>();
  for (const map of tab.mapBlocks || []) {
    for (const entry of stackFromMap(map)) {
      if (entry.projectLayerId) ids.add(entry.projectLayerId);
    }
  }
  return ids;
}

/** Map stacks across every tab — Dataset AI fill uses the layer you can see. */
export function projectLayerIdsOnAllMapStacks(
  snapshot: Pick<WorkspaceSnapshot, "tabs" | "boardRemovedIds">,
): Set<string> {
  const removed = new Set(snapshot.boardRemovedIds || []);
  const ids = new Set<string>();
  for (const tab of snapshot.tabs || []) {
    for (const map of tab.mapBlocks || []) {
      if (removed.has(map.id)) continue;
      for (const entry of stackFromMap(map)) {
        if (entry.projectLayerId) ids.add(entry.projectLayerId);
      }
    }
  }
  return ids;
}

/** A saved attribute filter. It shares the source catalog id but is its own layer. */
export function isFilterDerivedLayer(
  layer?: {
    dimension?: string | null;
    catalog_layer_id?: string | null;
    layer_key?: string | null;
  } | null,
): boolean {
  if (!layer) return false;
  if ((layer.layer_key || "").startsWith("filter:")) return true;
  return (layer.catalog_layer_id || "").startsWith("derived-filter-");
}

export function isDerivedAnalysisLayer(
  layer?: {
    dimension?: string | null;
    catalog_layer_id?: string | null;
    layer_key?: string | null;
  } | null,
): boolean {
  if (!layer) return false;
  if ((layer.dimension || "") === "derived") return true;
  if ((layer.catalog_layer_id || "").startsWith("derived-")) return true;
  return (layer.layer_key || "").startsWith("overlap:");
}

function tabInspectsOnlyLayer(tab: WorkspaceTab, layerId: string): boolean {
  if (tab.type !== "clean-ai" || !tab.cleanAi) return false;
  const sources = tab.cleanAi.sources || [];
  if (sources.length !== 1 || sources[0]?.projectLayerId !== layerId) return false;
  const kind = tab.cleanAi.join?.kind;
  return !kind || kind === "none";
}

function stripOtherBlocks(
  tab: WorkspaceTab,
  layerId: string,
): WorkspaceTab["otherBlocks"] {
  const next: WorkspaceTab["otherBlocks"] = [];
  for (const block of tab.otherBlocks || []) {
    if ("projectLayerId" in block && block.projectLayerId === layerId) continue;
    if (block.type !== "analysis-results") {
      next.push(block);
      continue;
    }
    const removedLayer = block.matchedLayerId === layerId;
    if (
      !removedLayer &&
      block.onlyALayerId !== layerId &&
      block.onlyBLayerId !== layerId
    ) {
      next.push(block);
      continue;
    }
    const summary =
      removedLayer && block.run
        ? block.run.summary.includes("removed from the project")
          ? block.run.summary
          : `${block.run.summary} The layer was removed from the project.`
        : block.run?.summary;
    next.push({
      ...block,
      matchedLayerId: removedLayer ? "" : block.matchedLayerId,
      onlyALayerId: block.onlyALayerId === layerId ? "" : block.onlyALayerId,
      onlyBLayerId: block.onlyBLayerId === layerId ? "" : block.onlyBLayerId,
      run:
        block.run && removedLayer
          ? {
              ...block.run,
              outcome: "empty",
              summary: summary || block.run.summary,
            }
          : block.run,
    });
  }
  return next;
}

function otherBlocksMentionLayer(
  blocks: WorkspaceTab["otherBlocks"],
  layerId: string,
): boolean {
  for (const block of blocks || []) {
    if ("projectLayerId" in block && block.projectLayerId === layerId) return true;
    if (
      block.type === "analysis-results" &&
      (block.matchedLayerId === layerId ||
        block.onlyALayerId === layerId ||
        block.onlyBLayerId === layerId)
    ) {
      return true;
    }
  }
  return false;
}

function stripLayerFromTab(tab: WorkspaceTab, layerId: string): WorkspaceTab {
  const prevLayers = tab.layerBlocks || [];
  const layerBlocks = prevLayers.filter(
    (block) =>
      block.projectLayerId !== layerId && block.derivedLayerId !== layerId,
  );
  let mapsChanged = false;
  const mapBlocks = (tab.mapBlocks || []).map((map) => {
    const hadStack = stackFromMap(map).some(
      (entry) => entry.projectLayerId === layerId,
    );
    const hadOverlay = (map.overlayLayerIds || []).includes(layerId);
    const hadPanel = map.analysisPanel?.resultLayerId === layerId;
    if (!hadStack && !hadOverlay && !hadPanel) return map;
    mapsChanged = true;
    const stack = stackFromMap(map).filter(
      (entry) => entry.projectLayerId !== layerId,
    );
    const panel = map.analysisPanel;
    return {
      ...map,
      stack,
      overlayLayerIds: (map.overlayLayerIds || []).filter((id) => id !== layerId),
      analysisPanel:
        panel && hadPanel ? { ...panel, resultLayerId: "" } : panel,
    };
  });
  const otherChanged = otherBlocksMentionLayer(tab.otherBlocks, layerId);
  if (
    layerBlocks.length === prevLayers.length &&
    !mapsChanged &&
    !otherChanged
  ) {
    return tab;
  }
  return {
    ...tab,
    layerBlocks: layerBlocks.length === prevLayers.length ? tab.layerBlocks : layerBlocks,
    mapBlocks: mapsChanged ? mapBlocks : tab.mapBlocks,
    otherBlocks: otherChanged ? stripOtherBlocks(tab, layerId) : tab.otherBlocks,
  };
}

/**
 * Drop a project layer from maps, layer cards, tables, and inspect sheets.
 * An analysis record stays, with its layer button cleared, so the run is still visible.
 */
function tabIsAttributeTableForLayer(
  tab: WorkspaceTab,
  snapshot: WorkspaceSnapshot,
  layerId: string,
): boolean {
  if (sheetSessionIsLayerInspect(tab.cleanAi, layerId)) return true;
  if (tab.type !== "attribute-table" || !tab.attributeTableId) return false;
  const table = (snapshot.attributeTables || []).find(
    (item) => item.id === tab.attributeTableId,
  );
  return table?.projectLayerId === layerId;
}

export function forgetProjectLayerInSnapshot(
  snapshot: WorkspaceSnapshot,
  layerId: string,
): WorkspaceSnapshot {
  if (!layerId) return snapshot;
  const keepTab = (tab: WorkspaceTab) =>
    !tabInspectsOnlyLayer(tab, layerId) &&
    !tabIsAttributeTableForLayer(tab, snapshot, layerId);
  const prevTabs = snapshot.tabs || [];
  const prevLibrary = snapshot.libraryTabs || [];
  const tabs = prevTabs.filter(keepTab).map((tab) => stripLayerFromTab(tab, layerId));
  const libraryTabs = prevLibrary
    .filter(keepTab)
    .map((tab) => stripLayerFromTab(tab, layerId));
  const prevTables = snapshot.attributeTables || [];
  const attributeTables = prevTables.filter(
    (table) => table.projectLayerId !== layerId,
  );
  const tabsSame =
    tabs.length === prevTabs.length && tabs.every((tab, index) => tab === prevTabs[index]);
  const librarySame =
    libraryTabs.length === prevLibrary.length &&
    libraryTabs.every((tab, index) => tab === prevLibrary[index]);
  const tablesSame = attributeTables.length === prevTables.length;
  const removed = snapshot.removedProjectLayerIds || [];
  if (tabsSame && librarySame && tablesSame && removed.includes(layerId)) {
    return snapshot;
  }
  const nextTabs = tabs.length ? tabs : [emptyMapTab()];
  const alive = new Set([...nextTabs, ...libraryTabs].map((tab) => tab.id));
  const activeTabId = alive.has(snapshot.activeTabId)
    ? snapshot.activeTabId
    : nextTabs[0]!.id;
  return {
    ...snapshot,
    tabs: nextTabs,
    libraryTabs,
    activeTabId,
    removedProjectLayerIds: removed.includes(layerId)
      ? removed
      : [...removed, layerId],
    attributeTables: tablesSame ? snapshot.attributeTables : attributeTables,
  };
}

/** Remove a map card, the layers on it, and the attribute tables for those layers. */
export function deleteMapBlockFromSnapshot(
  snapshot: WorkspaceSnapshot,
  mapId: string,
): WorkspaceSnapshot {
  const layerIds = new Set<string>();
  for (const tab of [...snapshot.tabs, ...(snapshot.libraryTabs || [])]) {
    const map = (tab.mapBlocks || []).find((block) => block.id === mapId);
    if (!map) continue;
    for (const entry of stackFromMap(map)) {
      if (entry.projectLayerId) layerIds.add(entry.projectLayerId);
    }
    if (map.analysisPanel?.resultLayerId) layerIds.add(map.analysisPanel.resultLayerId);
  }
  let next = snapshot;
  for (const layerId of layerIds) {
    next = forgetProjectLayerInSnapshot(next, layerId);
  }
  const drop = (tab: WorkspaceTab): WorkspaceTab => {
    if (!(tab.mapBlocks || []).some((block) => block.id === mapId)) return tab;
    return {
      ...tab,
      mapBlocks: tab.mapBlocks.filter((block) => block.id !== mapId),
      otherBlocks: (tab.otherBlocks || []).filter(
        (block) =>
          !(block.type === "analysis-results" && block.mapBlockId === mapId),
      ),
    };
  };
  const tabs = next.tabs.map(drop);
  return {
    ...next,
    tabs: tabs.length ? tabs : [emptyMapTab()],
    libraryTabs: (next.libraryTabs || []).map(drop),
    activeMapBlockId:
      next.activeMapBlockId === mapId
        ? tabs.find((tab) => tab.id === next.activeTabId)?.mapBlocks[0]?.id ||
          null
        : next.activeMapBlockId,
    boardRemovedIds: (next.boardRemovedIds || []).filter((id) => id !== mapId),
  };
}

/** Layers still on a visible map, board Layer card, or Sheets output — citations, Dataset AI pickers. */
export function projectLayerIdsInWorkspace(
  snapshot: Pick<WorkspaceSnapshot, "tabs" | "libraryTabs" | "boardRemovedIds">,
): Set<string> {
  const removed = new Set(snapshot.boardRemovedIds || []);
  const ids = new Set<string>();
  for (const tab of [...(snapshot.tabs || []), ...(snapshot.libraryTabs || [])]) {
    for (const map of tab.mapBlocks || []) {
      if (removed.has(map.id)) continue;
      for (const entry of stackFromMap(map)) {
        if (entry.projectLayerId) ids.add(entry.projectLayerId);
      }
      if (map.analysisPanel?.resultLayerId) ids.add(map.analysisPanel.resultLayerId);
    }
    for (const b of tab.layerBlocks || []) {
      if (removed.has(b.id)) continue;
      if (b.projectLayerId) ids.add(b.projectLayerId);
      if (b.derivedLayerId) ids.add(b.derivedLayerId);
    }
    for (const b of tab.otherBlocks || []) {
      if (removed.has(b.id)) continue;
      if (
        "projectLayerId" in b &&
        typeof b.projectLayerId === "string" &&
        b.projectLayerId
      ) {
        ids.add(b.projectLayerId);
      }
    }
    const session = tab.cleanAi;
    if (session) {
      if (session.outputLayerId) ids.add(session.outputLayerId);
      for (const sheet of session.sheets || []) {
        if (sheet.outputLayerId) ids.add(sheet.outputLayerId);
      }
      for (const s of session.sources || []) {
        if (s.projectLayerId) ids.add(s.projectLayerId);
      }
      for (const f of session.outputFields || []) {
        const rule = f.valueRule;
        if (!rule) continue;
        if (rule.kind === "spatial_within" && rule.polygonLayerId) {
          ids.add(rule.polygonLayerId);
        }
        if (rule.kind === "lookup" && rule.lookupLayerId) {
          ids.add(rule.lookupLayerId);
        }
      }
    }
  }
  return ids;
}

/** Catalog clips Dataset AI can look up even when the layer is not on a map. */
export function isDatasetAiLookupLayer(layer: {
  catalog_source_id?: string | null;
  catalog_layer_id?: string | null;
}): boolean {
  const key = (layer.catalog_layer_id || "").toLowerCase();
  if (key.startsWith("derived-") || isSheetsDerivedLayerIds(key, null)) return false;
  return Boolean(layer.catalog_source_id);
}

/**
 * Floating board cards are mutually exclusive with map-stack membership.
 * Filter/derived blocks stay in layerBlocks (for conditions + Workflow) but
 * must not render on the board while their layer is on a map.
 */
export function isFloatingLayerAttachedToMap(
  block: Pick<LayerBlock, "projectLayerId" | "derivedLayerId" | "boardCopy">,
  onMapIds: Set<string>,
): boolean {
  if (block.boardCopy) return false;
  if (block.projectLayerId && onMapIds.has(block.projectLayerId)) return true;
  if (block.derivedLayerId && onMapIds.has(block.derivedLayerId)) return true;
  return false;
}

/** Per-map symbology only — never blend another map’s (or legacy global) styles. */
export function resolveMapLayerStyles(
  map: MapBlock | null | undefined,
  _mapUi?: { layerStyles?: Record<string, LayerStyleSpec> } | null,
): Record<string, LayerStyleSpec> {
  void _mapUi;
  const out: Record<string, LayerStyleSpec> = {};
  for (const [id, st] of Object.entries(map?.layerStyles || {})) {
    out[id] = migrateLegacyDefaultLayerStyle(st);
  }
  return out;
}

export function styleForMapLayer(
  map: MapBlock | null | undefined,
  _mapUi: { layerStyles?: Record<string, LayerStyleSpec> } | null | undefined,
  projectLayerId: string,
): LayerStyleSpec | undefined {
  void _mapUi;
  const st = map?.layerStyles?.[projectLayerId];
  return st ? migrateLegacyDefaultLayerStyle(st) : undefined;
}

export function resolveMapBlockOpacity(
  map: MapBlock | null | undefined,
  mapUi: { blockOpacity?: Record<string, number> } | null | undefined,
  projectLayerId: string,
): number | undefined {
  if (map?.blockOpacity && projectLayerId in map.blockOpacity) {
    return map.blockOpacity[projectLayerId];
  }
  // Legacy shared opacity until the map card gets its own bag.
  return mapUi?.blockOpacity?.[projectLayerId];
}

/**
 * Styles for symbology UI, with map-stack opacity folded into fill/stroke
 * so both controls show the same value.
 */
export function resolveMapLayerStylesWithOpacity(
  map: MapBlock | null | undefined,
  mapUi: {
    layerStyles?: Record<string, LayerStyleSpec>;
    blockOpacity?: Record<string, number>;
  } | null | undefined,
): Record<string, LayerStyleSpec> {
  const styles = resolveMapLayerStyles(map, mapUi);
  const out: Record<string, LayerStyleSpec> = {};
  for (const [id, style] of Object.entries(styles)) {
    const op = resolveMapBlockOpacity(map, mapUi, id);
    out[id] =
      op != null
        ? applyOpacityToStyle(style, op)
        : { ...style, opacityMultiplier: 1 };
  }
  return out;
}

/** Prefer map-stack opacity, else symbology fill/stroke opacity. */
export function resolveLayerOpacity(
  map: MapBlock | null | undefined,
  mapUi: { blockOpacity?: Record<string, number> } | null | undefined,
  projectLayerId: string,
  style?: LayerStyleSpec | null,
): number {
  const fromBlock = resolveMapBlockOpacity(map, mapUi, projectLayerId);
  if (fromBlock != null) return fromBlock;
  if (style) return opacityFromStyle(style);
  return 1;
}

export function writeMapBlockOpacity(
  snapshot: WorkspaceSnapshot,
  mapBlockId: string | null,
  layerId: string,
  opacity: number,
): WorkspaceSnapshot {
  if (!mapBlockId) {
    const mapUi = snapshot.mapUi || {
      layerStyles: {},
      highlightedFeatureIndicesByLayer: {},
    };
    return {
      ...snapshot,
      mapUi: {
        ...mapUi,
        blockOpacity: {
          ...(mapUi.blockOpacity || {}),
          [layerId]: opacity,
        },
      },
    };
  }
  let found = false;
  const tabs = snapshot.tabs.map((t) => ({
    ...t,
    mapBlocks: t.mapBlocks.map((m) => {
      if (m.id !== mapBlockId) return m;
      found = true;
      return {
        ...m,
        blockOpacity: {
          ...(m.blockOpacity || {}),
          [layerId]: opacity,
        },
      };
    }),
  }));
  if (!found) {
    const mapUi = snapshot.mapUi || {
      layerStyles: {},
      highlightedFeatureIndicesByLayer: {},
    };
    return {
      ...snapshot,
      mapUi: {
        ...mapUi,
        blockOpacity: {
          ...(mapUi.blockOpacity || {}),
          [layerId]: opacity,
        },
      },
    };
  }
  return { ...snapshot, tabs };
}

/**
 * Set opacity in both places (map-stack slider + symbology style) so they stay in sync.
 */
export function writeLayerOpacity(
  snapshot: WorkspaceSnapshot,
  mapBlockId: string | null,
  layerId: string,
  opacity: number,
  studyAreaLayerId = "__study_area__",
  geometryHint: LayerStyleSpec["geometry"] = "fill",
): WorkspaceSnapshot {
  const mapUi = snapshot.mapUi || {
    layerStyles: {},
    highlightedFeatureIndicesByLayer: {},
  };
  const map =
    mapBlockId != null
      ? snapshot.tabs
          .flatMap((t) => t.mapBlocks)
          .find((m) => m.id === mapBlockId)
      : null;
  const styles = map?.layerStyles || mapUi.layerStyles || {};
  const base =
    styles[layerId] ||
    (layerId === studyAreaLayerId
      ? mapUi.layerStyles?.[layerId]
      : undefined) ||
    defaultLayerStyle(geometryHint);
  const style = applyOpacityToStyle(base, opacity);
  const withStyle = writeMapLayerStyle(
    snapshot,
    mapBlockId,
    layerId,
    style,
    studyAreaLayerId,
  );
  return writeMapBlockOpacity(withStyle, mapBlockId, layerId, opacity);
}

/** Write a simple-point radius onto the named layers of one map card. */
export function writeSimplePointRadiusOnMap(
  snapshot: WorkspaceSnapshot,
  mapBlockId: string,
  radius: number,
  layerIds: string[],
  studyAreaLayerId = "__study_area__",
): WorkspaceSnapshot {
  let next = snapshot;
  const map = snapshot.tabs
    .flatMap((t) => t.mapBlocks || [])
    .find((m) => m.id === mapBlockId);
  const styles = resolveMapLayerStyles(map, snapshot.mapUi);
  for (const layerId of layerIds) {
    if (!layerId || layerId === studyAreaLayerId) continue;
    const base = styles[layerId] || defaultLayerStyle("circle");
    const updated = applyMapPointSizeToStyle(base, radius, { forcePoints: true });
    if (
      updated === base &&
      base.simple.radius === radius &&
      !base.simple.radiusByZoom
    ) {
      continue;
    }
    next = writeMapLayerStyleSynced(
      next,
      mapBlockId,
      layerId,
      updated,
      studyAreaLayerId,
    );
  }
  return next;
}

/**
 * One-shot: copy the map chrome Tiny–Huge preset into factory point radii so
 * existing maps keep their on-screen size after paint stops overwriting style.
 */
export function bakeFactoryPointRadiiFromPresets(
  snapshot: WorkspaceSnapshot,
): WorkspaceSnapshot {
  let next = snapshot;
  let changed = false;
  for (const tab of snapshot.tabs) {
    for (const map of tab.mapBlocks || []) {
      const radius = mapPointRadius(
        normalizeMapPointSizePreset(map.pointSizePreset),
      );
      const styles = resolveMapLayerStyles(map, snapshot.mapUi);
      const ids: string[] = [];
      for (const [id, st] of Object.entries(styles)) {
        if (!isSimplePointStyle(st)) continue;
        if (!isFactoryPointRadius(st.simple.radius)) continue;
        if (st.simple.radius === radius && !st.simple.radiusByZoom) continue;
        ids.push(id);
      }
      if (!ids.length) continue;
      changed = true;
      next = writeSimplePointRadiusOnMap(next, map.id, radius, ids);
    }
  }
  return changed ? next : snapshot;
}

/** Persist symbology and mirror opacity onto the map-stack opacity bag. */
export function writeMapLayerStyleSynced(
  snapshot: WorkspaceSnapshot,
  mapBlockId: string | null,
  layerId: string,
  style: LayerStyleSpec,
  studyAreaLayerId = "__study_area__",
): WorkspaceSnapshot {
  const normalized = {
    ...style,
    opacityMultiplier: 1,
  };
  const withStyle = writeMapLayerStyle(
    snapshot,
    mapBlockId,
    layerId,
    normalized,
    studyAreaLayerId,
  );
  return writeMapBlockOpacity(
    withStyle,
    mapBlockId,
    layerId,
    opacityFromStyle(normalized),
  );
}

/**
 * One-time: copy legacy global mapUi.layerStyles onto map cards that have no bag yet,
 * so each map becomes an independent editable object afterward.
 */
export function ensurePerMapLayerStyles(
  snapshot: WorkspaceSnapshot,
  studyAreaLayerId = "__study_area__",
): WorkspaceSnapshot {
  const global = { ...(snapshot.mapUi?.layerStyles || {}) };
  delete global[studyAreaLayerId];
  const globalOpacity = { ...(snapshot.mapUi?.blockOpacity || {}) };
  let changed = false;
  const tabs = snapshot.tabs.map((t) => ({
    ...t,
    mapBlocks: t.mapBlocks.map((m) => {
      let next = m;
      if (m.layerStyles === undefined) {
        changed = true;
        next = {
          ...next,
          layerStyles: structuredClone(global),
        };
      }
      if (m.blockOpacity === undefined && Object.keys(globalOpacity).length) {
        changed = true;
        next = {
          ...next,
          blockOpacity: { ...globalOpacity },
        };
      }
      return next;
    }),
  }));
  return changed ? { ...snapshot, tabs } : snapshot;
}

export function cloneLayerStylesBag(
  styles: Record<string, LayerStyleSpec> | undefined | null,
): Record<string, LayerStyleSpec> | undefined {
  if (!styles) return undefined;
  const keys = Object.keys(styles);
  if (!keys.length) return undefined;
  return structuredClone(styles);
}

/** Prefer persisted activeMapBlockId (any map tab), then selection, then first visible map. */
export function resolveActiveMapBlock(
  snapshot: WorkspaceSnapshot,
  selectedIds?: Set<string> | null,
): MapBlock | null {
  const mapTabs = snapshot.tabs.filter((t) => t.type === "map");
  const allMaps = mapTabs.flatMap((t) => t.mapBlocks);
  const visible = allMaps.filter((m) => isBoardBlockVisible(snapshot, m.id));
  const pool = visible.length ? visible : allMaps;

  if (snapshot.activeMapBlockId) {
    const hit = pool.find((m) => m.id === snapshot.activeMapBlockId);
    if (hit) return hit;
  }
  if (selectedIds?.size) {
    for (const id of selectedIds) {
      const hit = pool.find((m) => m.id === id);
      if (hit) return hit;
    }
  }
  const activeTabMaps =
    mapTabs.find((t) => t.id === snapshot.activeTabId)?.mapBlocks || [];
  const activeVisible = activeTabMaps.filter((m) =>
    isBoardBlockVisible(snapshot, m.id),
  );
  return activeVisible[0] || pool[0] || null;
}

/** Map cards in the current selection (analysis-results attachments are not maps). */
export function selectedMapBlocks(
  mapBlocks: MapBlock[] | undefined,
  selectedIds?: Set<string> | null,
): MapBlock[] {
  if (!selectedIds?.size || !mapBlocks?.length) return [];
  return mapBlocks.filter((m) => selectedIds.has(m.id));
}

/** Write symbology onto a specific map card (study-area stays global via mapUi). */
export function writeMapLayerStyle(
  snapshot: WorkspaceSnapshot,
  mapBlockId: string | null,
  layerId: string,
  style: LayerStyleSpec,
  studyAreaLayerId = "__study_area__",
): WorkspaceSnapshot {
  const mapUi = snapshot.mapUi || {
    layerStyles: {},
    highlightedFeatureIndicesByLayer: {},
  };
  if (layerId === studyAreaLayerId || !mapBlockId) {
    return {
      ...snapshot,
      mapUi: {
        ...mapUi,
        layerStyles: {
          ...(mapUi.layerStyles || {}),
          [layerId]: style,
        },
      },
    };
  }
  let found = false;
  const tabs = snapshot.tabs.map((t) => ({
    ...t,
    mapBlocks: t.mapBlocks.map((m) => {
      if (m.id !== mapBlockId) return m;
      found = true;
      return {
        ...m,
        layerStyles: {
          ...(m.layerStyles || {}),
          [layerId]: style,
        },
      };
    }),
  }));
  if (!found) {
    return {
      ...snapshot,
      mapUi: {
        ...mapUi,
        layerStyles: {
          ...(mapUi.layerStyles || {}),
          [layerId]: style,
        },
      },
    };
  }
  return { ...snapshot, tabs };
}
