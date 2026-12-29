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
import { usePathname } from "next/navigation";

import { isHomeRedirectPath } from "@/lib/home-section-chrome";
import { isNavActive } from "@/lib/home-nav";

type HomeNavContextValue = {
  pendingHref: string | null;
  begin: (href: string) => void;
};

const HomeNavContext = createContext<HomeNavContextValue>({
  pendingHref: null,
  begin: () => {},
});

export function useHomeNavTransition(): HomeNavContextValue {
  return useContext(HomeNavContext);
}

export function HomeNavProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [pendingHref, setPendingHref] = useState<string | null>(null);

  useEffect(() => {
    const id = window.setTimeout(() => setPendingHref(null), 0);
    return () => window.clearTimeout(id);
  }, [pathname]);

  const begin = useCallback(
    (href: string) => {
      if (isNavActive(pathname, href)) return;
      setPendingHref(href);
    },
    [pathname],
  );

  const value = useMemo(
    () => ({ pendingHref, begin }),
    [pendingHref, begin],
  );

  return (
    <HomeNavContext.Provider value={value}>{children}</HomeNavContext.Provider>
  );
}

/** Redirect aliases only — keep-alive tabs live in HomeTabPanels. */
export function HomeMainPane({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { pendingHref } = useHomeNavTransition();
  const path = (pendingHref || pathname).split("?")[0];
  if (isHomeRedirectPath(path)) return children;
  return null;
}
