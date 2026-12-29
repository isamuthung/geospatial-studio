"use client";

import dynamic from "next/dynamic";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState, type ReactNode } from "react";

import { HomeTableSpinner, tabSlug } from "@/components/home/HomeChrome";
import { HomeProjectsPanel } from "@/components/home/HomeProjectsPanel";
import { PluginsHome } from "@/components/home/PluginsHome";
import { useHomeNavTransition } from "@/components/home/HomeNavTransition";
import type { TemplatesSection } from "@/components/home/TemplatesLibraryClient";
import {
  parseExportsPrimary,
  parseExportsStorymapTab,
} from "@/lib/exports-library-nav";
import { homePanelKey, type HomePanelKey } from "@/lib/home-section-chrome";
import { usePluginsEnabled } from "@/lib/use-plugins-enabled";
import type { LibraryTemplateScope } from "@/lib/template-library";

const CatalogPageClient = dynamic(
  () =>
    import("@/components/home/CatalogPageClient").then(
      (m) => m.CatalogPageClient,
    ),
  { ssr: false, loading: () => <HomeTableSpinner /> },
);

const ExportsLibraryClient = dynamic(
  () =>
    import("@/components/home/ExportsLibraryClient").then(
      (m) => m.ExportsLibraryClient,
    ),
  { ssr: false, loading: () => <HomeTableSpinner /> },
);

const TemplatesLibraryClient = dynamic(
  () =>
    import("@/components/home/TemplatesLibraryClient").then(
      (m) => m.TemplatesLibraryClient,
    ),
  { ssr: false, loading: () => <HomeTableSpinner /> },
);

const StyleLibraryPanel = dynamic(
  () =>
    import("@/components/home/style/StyleLibraryPanel").then(
      (m) => m.StyleLibraryPanel,
    ),
  { ssr: false, loading: () => <HomeTableSpinner /> },
);

const WorkflowLibraryClient = dynamic(
  () =>
    import("@/components/home/WorkflowLibraryClient").then(
      (m) => m.WorkflowLibraryClient,
    ),
  { ssr: false, loading: () => <HomeTableSpinner /> },
);

const WARM_KEYS: HomePanelKey[] = [
  "exports",
  "catalog",
  "style",
  "templates",
];

function Slot({
  active,
  children,
}: {
  active: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className={active ? undefined : "hidden"}
      ref={(el) => {
        if (!el) return;
        if (active) el.removeAttribute("inert");
        else el.setAttribute("inert", "");
      }}
    >
      {children}
    </div>
  );
}

function parseTemplateScope(raw: string | undefined): LibraryTemplateScope {
  const s = (raw || "public").toLowerCase();
  if (s === "private") return s;
  return "public";
}

function parseTemplateSection(raw: string | undefined): TemplatesSection {
  const s = tabSlug(raw || "frame");
  if (s === "docs" || s === "presentation" || s === "storymap") {
    return s;
  }
  return "frame";
}

function parseStyleKind(raw: string | undefined): "palettes" | "points" | "polygons" {
  const s = tabSlug(raw || "palettes");
  if (s === "points" || s === "polygons") return s;
  return "palettes";
}

function HomeCatalogBody() {
  return <CatalogPageClient />;
}

function HomeExportsBody() {
  const searchParams = useSearchParams();
  const tab = parseExportsPrimary(
    searchParams.get("tab"),
    searchParams.get("design"),
  );
  const storymapTab = parseExportsStorymapTab(searchParams.get("sm"));
  return (
    <ExportsLibraryClient
      tab={tab}
      storymapTab={storymapTab}
      initialFilters={{
        project: searchParams.get("project") || "all",
        status: searchParams.get("status") || "all",
        visibility: searchParams.get("visibility") || "all",
        q: searchParams.get("q") || "",
      }}
      initialAddMap={searchParams.get("addMap") || undefined}
      initialSlug={searchParams.get("slug") || undefined}
      initialManage={
        searchParams.get("manage") === "1" ||
        searchParams.get("manage") === "true"
      }
    />
  );
}

function HomeTemplatesBody() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const sectionRaw = tabSlug(searchParams.get("section") || "frame");

  useEffect(() => {
    if (sectionRaw !== "style") return;
    const t = window.setTimeout(() => {
      router.replace("/home/style");
    }, 0);
    return () => window.clearTimeout(t);
  }, [sectionRaw, router]);

  if (sectionRaw === "style") {
    return <HomeTableSpinner />;
  }

  return (
    <TemplatesLibraryClient
      scope={parseTemplateScope(searchParams.get("tab") || undefined)}
      section={parseTemplateSection(searchParams.get("section") || undefined)}
    />
  );
}

function HomeStyleBody() {
  const searchParams = useSearchParams();
  return (
    <StyleLibraryPanel
      kind={parseStyleKind(searchParams.get("kind") || undefined)}
    />
  );
}

/** Visited Home sections stay mounted so sidebar switches reuse the last frame. */
export function HomeTabPanels() {
  const pluginsOn = usePluginsEnabled();
  const pathname = usePathname();
  const { pendingHref } = useHomeNavTransition();
  const dest = homePanelKey(pendingHref || pathname);
  const [seen, setSeen] = useState<ReadonlySet<HomePanelKey>>(
    () => new Set([dest]),
  );

  useEffect(() => {
    const mark = window.setTimeout(() => {
      setSeen((prev) => {
        if (prev.has(dest)) return prev;
        const next = new Set(prev);
        next.add(dest);
        return next;
      });
    }, 0);
    return () => window.clearTimeout(mark);
  }, [dest]);

  useEffect(() => {
    let cancelled = false;
    let i = 0;
    let timer = 0;
    const warmNext = () => {
      if (cancelled || i >= WARM_KEYS.length) return;
      const key = WARM_KEYS[i];
      i += 1;
      setSeen((prev) => {
        if (prev.has(key)) return prev;
        const next = new Set(prev);
        next.add(key);
        return next;
      });
      timer = window.setTimeout(warmNext, 280);
    };
    timer = window.setTimeout(warmNext, 800);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  const mounted = (key: HomePanelKey) => seen.has(key) || key === dest;

  return (
    <>
      {mounted("projects") ? (
        <Slot active={dest === "projects"}>
          <HomeProjectsPanel />
        </Slot>
      ) : null}
      {mounted("exports") ? (
        <Slot active={dest === "exports"}>
          <Suspense fallback={<HomeTableSpinner />}>
            <HomeExportsBody />
          </Suspense>
        </Slot>
      ) : null}
      {mounted("catalog") ? (
        <Slot active={dest === "catalog"}>
          <Suspense fallback={<HomeTableSpinner />}>
            <HomeCatalogBody />
          </Suspense>
        </Slot>
      ) : null}
      {mounted("style") ? (
        <Slot active={dest === "style"}>
          <Suspense fallback={<HomeTableSpinner />}>
            <HomeStyleBody />
          </Suspense>
        </Slot>
      ) : null}
      {mounted("templates") ? (
        <Slot active={dest === "templates"}>
          <Suspense fallback={<HomeTableSpinner />}>
            <HomeTemplatesBody />
          </Suspense>
        </Slot>
      ) : null}
      {mounted("workflows") ? (
        <Slot active={dest === "workflows"}>
          <WorkflowLibraryClient />
        </Slot>
      ) : null}
      {pluginsOn && mounted("plugins") ? (
        <Slot active={dest === "plugins"}>
          <PluginsHome />
        </Slot>
      ) : null}
    </>
  );
}
