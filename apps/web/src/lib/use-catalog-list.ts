"use client";

import { useEffect, useMemo, useSyncExternalStore } from "react";

import {
  loadCatalogList,
  peekCatalogList,
  subscribeCatalogList,
  type CatalogListSnapshot,
} from "@/lib/catalog-list-cache";

const EMPTY: CatalogListSnapshot<unknown> = {
  data: [],
  error: null,
  status: "idle",
};

/**
 * Subscribe to a cached catalog/JSON list. Shows last rows immediately;
 * a placeholder only appears when this key has never loaded.
 */
export function useCatalogList<T extends { id: string }>(
  key: string,
  url: string | null,
  refreshKey = 0,
): CatalogListSnapshot<T> & { loading: boolean } {
  const subscribe = useMemo(
    () => (onStoreChange: () => void) => subscribeCatalogList(key, onStoreChange),
    [key],
  );
  const getSnapshot = useMemo(
    () => () => peekCatalogList<T>(key),
    [key],
  );
  const snapshot = useSyncExternalStore(
    subscribe,
    getSnapshot,
    () => EMPTY as CatalogListSnapshot<T>,
  );

  useEffect(() => {
    if (!url) return;
    const id = window.setTimeout(() => {
      void loadCatalogList<T>(key, url, { force: refreshKey > 0 }).catch(
        () => undefined,
      );
    }, 0);
    return () => window.clearTimeout(id);
  }, [key, url, refreshKey]);

  return {
    ...snapshot,
    loading:
      snapshot.data.length === 0 &&
      snapshot.status !== "ready" &&
      snapshot.status !== "error",
  };
}
