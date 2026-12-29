"use client";

import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

export type HomeOpeningLock = {
  name: string;
  id?: string;
};

function isHomePath(pathname: string): boolean {
  return (
    pathname === "/home" ||
    pathname.startsWith("/home/") ||
    pathname === "/onboarding"
  );
}

/**
 * "Opening Project" cover while Home routes into a project.
 * Next.js can restore the Home client tree on Back with the lock still on,
 * which left a full-screen overlay and a pointer-events lock. Clear on
 * Back, bfcache show, remount, and when Home is visible again.
 */
export function useHomeOpeningLock() {
  const pathname = usePathname();
  const [opening, setOpening] = useState<HomeOpeningLock | null>(null);
  const sawProject = useRef(false);

  const clear = useCallback(() => {
    setOpening(null);
  }, []);

  const start = useCallback((name: string, id?: string) => {
    setOpening({ name, id });
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setOpening(null);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const drop = () => {
      window.setTimeout(() => setOpening(null), 0);
    };
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) drop();
    };
    window.addEventListener("popstate", drop);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      window.removeEventListener("popstate", drop);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (pathname.startsWith("/project/")) {
        sawProject.current = true;
        return;
      }
      if (sawProject.current && isHomePath(pathname)) {
        sawProject.current = false;
        setOpening(null);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [pathname]);

  return {
    opening,
    name: opening?.name ?? null,
    id: opening?.id ?? null,
    locked: Boolean(opening),
    start,
    clear,
  };
}
