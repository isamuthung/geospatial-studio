"use client";

import { usePathname, useSearchParams } from "next/navigation";

import { PageHeader, Subtabs } from "@/components/home/HomeChrome";
import {
  homeCatalogTabLabel,
  normalizeHomeCatalogTab,
  useHomeCatalogTab,
} from "@/components/home/HomeCatalogTab";
import { useHomeNavTransition } from "@/components/home/HomeNavTransition";
import { homeRouteChrome } from "@/lib/home-section-chrome";
import { isNavActive } from "@/lib/home-nav";

/** Persistent Home title + ribbons. Tab switches reuse this chrome. */
export function HomeSectionFrame() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { pendingHref } = useHomeNavTransition();
  const pending =
    pendingHref && !isNavActive(pathname, pendingHref) ? pendingHref : null;
  const path = pending ? pending.split("?")[0] : pathname;
  const pendingSearch = pending
    ? new URLSearchParams(pending.split("?")[1] || "")
    : null;
  const chrome = homeRouteChrome(path, pendingSearch || searchParams);
  const catalogUrlTab = path.startsWith("/home/catalog")
    ? (pendingSearch || searchParams).get("tab")
    : null;
  const catalogTab = useHomeCatalogTab(catalogUrlTab);

  if (!chrome.title && chrome.ribbons.length === 0) return null;

  return (
    <div>
      {chrome.title ? (
        <PageHeader
          title={chrome.title}
        />
      ) : null}
      {chrome.ribbons.map((ribbon, i) => {
        const isCatalog = ribbon.basePath === "/home/catalog";
        return (
          <Subtabs
            key={`${ribbon.basePath}:${ribbon.param || "tab"}:${i}`}
            tabs={ribbon.tabs}
            active={
              isCatalog ? homeCatalogTabLabel(catalogTab.active) : ribbon.active
            }
            basePath={ribbon.basePath}
            param={ribbon.param}
            query={ribbon.query}
            className={ribbon.className}
            onTabClick={
              isCatalog
                ? (slug) => catalogTab.select(normalizeHomeCatalogTab(slug))
                : undefined
            }
          />
        );
      })}
    </div>
  );
}
