/** Wait for fonts, images, layout, and MapLibre maps before Design/workflow export. */

/** A tiled layer that is still fetching may use the whole wait, not the short default. */
export const LARGE_LAYER_EXPORT_MS = 90_000;

export type TileLoadSnapshot = {
  total: number;
  loaded: number;
  pending: number;
  failed: number;
};

type TileLike = {
  state?: string;
  tileID?: { key?: string };
  _siRetried?: boolean;
};

type TileManagerLike = {
  _source?: { type?: string };
  _inViewTiles?: { getAllTiles?: () => TileLike[] };
  _reloadTile?: (id: string, state: string) => void;
};

type ExportMap = {
  isStyleLoaded(): boolean | void;
  areTilesLoaded(): boolean;
  loaded(): boolean;
  triggerRepaint(): void;
  style?: { tileManagers?: Record<string, TileManagerLike> };
};

const TILE_SOURCE_TYPES = new Set(["vector", "raster", "geojson"]);

export function snapshotTiles(tiles: Iterable<TileLike>): TileLoadSnapshot {
  const snapshot: TileLoadSnapshot = { total: 0, loaded: 0, pending: 0, failed: 0 };
  for (const tile of tiles) {
    snapshot.total += 1;
    if (tile.state === "loaded") snapshot.loaded += 1;
    // The first error is still in flight: it is retried once before it counts as a failure.
    else if (tile.state === "errored" && tile._siRetried) snapshot.failed += 1;
    else snapshot.pending += 1;
  }
  return snapshot;
}

export function mergeSnapshots(parts: TileLoadSnapshot[]): TileLoadSnapshot {
  return parts.reduce(
    (sum, part) => ({
      total: sum.total + part.total,
      loaded: sum.loaded + part.loaded,
      pending: sum.pending + part.pending,
      failed: sum.failed + part.failed,
    }),
    { total: 0, loaded: 0, pending: 0, failed: 0 },
  );
}

/** Ask each failed tile for one more request. A second failure stays failed. */
export function retryFailedTiles(
  tiles: TileLike[],
  reload: (tile: TileLike) => void,
): void {
  for (const tile of tiles) {
    if (tile.state !== "errored" || tile._siRetried) continue;
    tile._siRetried = true;
    reload(tile);
  }
}

export function tileProgressLabel(snapshot: TileLoadSnapshot): string | null {
  if (snapshot.total === 0 || snapshot.pending === 0) return null;
  return `Loading map tiles ${snapshot.loaded} of ${snapshot.total}`;
}

export function tileFailureMessage(snapshot: TileLoadSnapshot): string | null {
  if (snapshot.failed > 0 && snapshot.pending === 0) {
    const noun = snapshot.failed === 1 ? "tile" : "tiles";
    return `A map layer failed to load (${snapshot.failed} ${noun}).`;
  }
  if (snapshot.pending > 0) {
    return "A map layer did not finish loading.";
  }
  return null;
}

export type LegendLoadSnapshot = {
  total: number;
  pending: number;
  failed: number;
};

const EMPTY_LEGENDS: LegendLoadSnapshot = { total: 0, pending: 0, failed: 0 };

/** Legends marked loading, or a frame legend that has not grown to its text. */
export function snapshotLegends(root: ParentNode): LegendLoadSnapshot {
  const snapshot: LegendLoadSnapshot = { total: 0, pending: 0, failed: 0 };
  for (const el of root.querySelectorAll<HTMLElement>("[data-design-legend-status]")) {
    snapshot.total += 1;
    const status = el.getAttribute("data-design-legend-status");
    if (status === "failed") snapshot.failed += 1;
    else if (status === "loading") snapshot.pending += 1;
  }
  for (const el of root.querySelectorAll<HTMLElement>("[data-design-legend-fit]")) {
    if (el.getAttribute("data-design-legend-fit") === "0") snapshot.pending += 1;
  }
  return snapshot;
}

export function legendProgressLabel(legends: LegendLoadSnapshot): string | null {
  if (legends.pending === 0) return null;
  return "Loading map legend";
}

export function legendFailureMessage(legends: LegendLoadSnapshot): string | null {
  if (legends.failed > 0 && legends.pending === 0) {
    return "A map legend failed to load.";
  }
  if (legends.pending > 0) return "A map legend did not finish loading.";
  return null;
}

/** Still-loading tiles or legends extend the wait up to 90 seconds. */
export function exportWaitLimitMs(
  baseTimeoutMs: number,
  snapshot: TileLoadSnapshot,
  legends: LegendLoadSnapshot = EMPTY_LEGENDS,
): number {
  const tilesBusy =
    snapshot.total > 0 && (snapshot.pending > 0 || snapshot.failed > 0);
  const legendsBusy = legends.pending > 0 || legends.failed > 0;
  if (tilesBusy || legendsBusy) {
    return Math.max(baseTimeoutMs, LARGE_LAYER_EXPORT_MS);
  }
  return baseTimeoutMs;
}

function tileKey(tile: TileLike): string | null {
  const id = tile.tileID as { key?: string } | string | undefined;
  if (!id) return null;
  return typeof id === "string" ? id : id.key || null;
}

function tilesOnMap(map: object): { tile: TileLike; reload: () => void }[] {
  const managers = (
    map as { style?: { tileManagers?: Record<string, TileManagerLike> } }
  ).style?.tileManagers;
  if (!managers) return [];
  const found: { tile: TileLike; reload: () => void }[] = [];
  for (const manager of Object.values(managers)) {
    const type = manager._source?.type;
    if (!type || !TILE_SOURCE_TYPES.has(type)) continue;
    const tiles = manager._inViewTiles?.getAllTiles?.() ?? [];
    for (const tile of tiles) {
      found.push({
        tile,
        reload: () => {
          const key = tileKey(tile);
          if (key && manager._reloadTile) manager._reloadTile(key, "expired");
        },
      });
    }
  }
  return found;
}

export function inspectMaps(maps: readonly object[]): TileLoadSnapshot {
  const parts: TileLoadSnapshot[] = [];
  for (const map of maps) {
    const entries = tilesOnMap(map);
    const tiles = entries.map((entry) => entry.tile);
    parts.push(snapshotTiles(tiles));
    retryFailedTiles(tiles, (tile) =>
      entries.find((entry) => entry.tile === tile)?.reload(),
    );
  }
  return mergeSnapshots(parts);
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

export async function waitForExportReady(
  node: HTMLElement,
  timeoutMs = 12_000,
  onProgress?: (label: string | null) => void,
): Promise<void> {
  const started = performance.now();
  const fonts = document.fonts;
  const images = Array.from(node.querySelectorAll("img"));

  const fontReady = fonts?.ready ?? Promise.resolve();
  const imageReady = Promise.all(
    images.map(async (image) => {
      if (!image.complete) {
        await new Promise<void>((resolve, reject) => {
          image.addEventListener("load", () => resolve(), { once: true });
          image.addEventListener(
            "error",
            () => reject(new Error(`Image failed: ${image.src}`)),
            { once: true },
          );
        });
      }
      if (typeof image.decode === "function") {
        await image.decode().catch(() => undefined);
      }
    }),
  );

  await Promise.race([
    Promise.all([fontReady, imageReady]),
    new Promise<never>((_, reject) =>
      window.setTimeout(
        () =>
          reject(
            new Error(
              `Export readiness timed out after ${timeoutMs}ms (fonts/images)`,
            ),
          ),
        timeoutMs,
      ),
    ),
  ]);

  const mapHosts = Array.from(node.querySelectorAll<HTMLElement>(".maplibregl-map"));
  const maps = mapHosts
    .map(
      (host) =>
        (host as HTMLElement & { __siMapLibreMap?: ExportMap }).__siMapLibreMap,
    )
    .filter((map): map is ExportMap => Boolean(map));

  let stableFrames = 0;
  let lastLabel: string | null = null;
  let legendSnapshot = snapshotLegends(node);
  while (performance.now() < started + LARGE_LAYER_EXPORT_MS) {
    await nextFrame();
    const snapshot = inspectMaps(maps);
    legendSnapshot = snapshotLegends(node);
    const label =
      tileProgressLabel(snapshot) || legendProgressLabel(legendSnapshot);
    if (label !== lastLabel) {
      lastLabel = label;
      onProgress?.(label);
    }
    const limit = exportWaitLimitMs(timeoutMs, snapshot, legendSnapshot);
    const elapsed = performance.now() - started;
    const idleMarkers = Array.from(
      node.querySelectorAll<HTMLElement>("[data-design-map-preview]"),
    );
    const mapsIdle =
      idleMarkers.length === 0 ||
      idleMarkers.every((el) => el.getAttribute("data-map-idle") === "1");
    const mapsReady =
      maps.length === 0 ||
      maps.every(
        (map) => map.isStyleLoaded() && map.areTilesLoaded() && map.loaded(),
      );
    if (!mapsReady) {
      for (const map of maps) map.triggerRepaint();
    }
    const canvasesReady = Array.from(node.querySelectorAll("canvas")).every(
      (canvas) => canvas.width > 0 && canvas.height > 0,
    );
    const assetMarkers = Array.from(
      node.querySelectorAll<HTMLElement>("[data-design-asset-ready]"),
    );
    const assetsReady =
      assetMarkers.length === 0 ||
      assetMarkers.every((el) => el.getAttribute("data-design-asset-ready") === "1");
    const tilesDone =
      snapshot.total > 0 && snapshot.pending === 0 && snapshot.failed === 0;
    const legendsDone =
      legendSnapshot.pending === 0 && legendSnapshot.failed === 0;
    const quietMap =
      snapshot.total === 0 && mapsIdle && mapsReady && canvasesReady && assetsReady;
    stableFrames =
      (tilesDone || quietMap) && legendsDone && canvasesReady && assetsReady
        ? stableFrames + 1
        : 0;
    if (stableFrames >= 2) {
      onProgress?.(null);
      return;
    }
    const tilesFailed = snapshot.pending === 0 && snapshot.failed > 0;
    const legendsFailed =
      legendSnapshot.pending === 0 && legendSnapshot.failed > 0;
    if (tilesFailed || legendsFailed) {
      onProgress?.(null);
      throw new Error(
        tileFailureMessage(snapshot) ||
          legendFailureMessage(legendSnapshot) ||
          "A map layer failed to load.",
      );
    }
    if (elapsed >= limit) break;
  }

  const snapshot = inspectMaps(maps);
  legendSnapshot = snapshotLegends(node);
  onProgress?.(null);
  for (const el of node.querySelectorAll<HTMLElement>("[data-design-map-preview]")) {
    if (el.getAttribute("data-map-idle") !== "1") {
      el.setAttribute("data-map-warning", "1");
    }
  }
  throw new Error(
    tileFailureMessage(snapshot) ||
      legendFailureMessage(legendSnapshot) ||
      `Export readiness timed out after ${timeoutMs}ms (maps/layout)`,
  );
}
