"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

export type HomeCatalogTabId = "public" | "private";

const DEFAULT = {
  optimistic: null as HomeCatalogTabId | null,
  select: (_tab: HomeCatalogTabId) => {},
  clear: () => {},
};

const HomeCatalogTabContext = createContext(DEFAULT);

export function normalizeHomeCatalogTab(raw: string | null | undefined): HomeCatalogTabId {
  return raw === "from-projects" ? "private" : "public";
}

export function homeCatalogTabLabel(tab: HomeCatalogTabId): string {
  if (tab === "private") return "From Projects";
  return "Library";
}

export function HomeCatalogTabProvider({ children }: { children: ReactNode }) {
  const [optimistic, setOptimistic] = useState<HomeCatalogTabId | null>(null);

  const select = useCallback((tab: HomeCatalogTabId) => {
    setOptimistic(tab);
  }, []);

  const clear = useCallback(() => {
    setOptimistic(null);
  }, []);

  const value = useMemo(
    () => ({ optimistic, select, clear }),
    [optimistic, select, clear],
  );

  return (
    <HomeCatalogTabContext.Provider value={value}>
      {children}
    </HomeCatalogTabContext.Provider>
  );
}

/** Instant tab switch — does not wait for the URL or a fetch. */
export function useHomeCatalogTab(urlTab: string | null | undefined): {
  active: HomeCatalogTabId;
  select: (tab: HomeCatalogTabId) => void;
} {
  const { optimistic, select, clear } = useContext(HomeCatalogTabContext);
  const fromUrl = normalizeHomeCatalogTab(urlTab);
  const active = optimistic ?? fromUrl;

  useEffect(() => {
    if (!optimistic || optimistic !== fromUrl) return;
    const id = window.setTimeout(() => clear(), 0);
    return () => window.clearTimeout(id);
  }, [optimistic, fromUrl, clear]);

  return { active, select };
}
