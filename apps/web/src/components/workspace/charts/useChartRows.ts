"use client";

import { useEffect, useState } from "react";

import { rowsFromGeoJson } from "@/lib/chart-data";
import { fetchLayerRows } from "@/lib/layer-rows";

type GeoLike = {
  features?: { properties?: Record<string, unknown> | null }[];
} | null;

export type ChartRowsState = {
  rows: Record<string, unknown>[];
  /** True once the sync source is applied or the attributes fetch settles. */
  ready: boolean;
};

/**
 * Shared row source for board charts and Design chart embeds.
 * Prefer workflow preview rows, then live geojson, then attributes API.
 */
export function useChartRows(opts: {
  projectId?: string | null;
  projectLayerId?: string | null;
  geojson?: GeoLike | undefined;
  /** When non-null (incl. []), skip fetch — used by workflow preview. */
  previewRows?: Record<string, unknown>[] | null;
}): ChartRowsState {
  const { projectId, projectLayerId, geojson, previewRows = null } = opts;
  const syncReady =
    previewRows != null || Boolean(geojson?.features?.length) || !projectId || !projectLayerId;
  const [rows, setRows] = useState<Record<string, unknown>[]>(
    () => previewRows || (geojson?.features?.length ? rowsFromGeoJson(geojson) : []),
  );
  const [ready, setReady] = useState(syncReady);

  useEffect(() => {
    let cancelled = false;
    const id = window.setTimeout(() => {
      if (previewRows != null) {
        setRows(previewRows);
        setReady(true);
        return;
      }
      if (geojson?.features?.length) {
        setRows(rowsFromGeoJson(geojson));
        setReady(true);
        return;
      }
      if (!projectId || !projectLayerId) {
        setRows([]);
        setReady(true);
        return;
      }
      setReady(false);
      (async () => {
        const all = await fetchLayerRows(projectId, projectLayerId).catch(() => []);
        if (cancelled) return;
        setRows(all);
        setReady(true);
      })();
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
    // Use feature count (not geojson identity) so parent re-renders don't refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- geojson?.features?.length is the sync key
  }, [
    projectId,
    projectLayerId,
    previewRows,
    geojson?.features?.length,
  ]);

  return { rows, ready };
}
