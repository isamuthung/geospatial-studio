import {
  exportsPrimaryLabel,
  exportsStorymapLabel,
  parseExportsPrimary,
  parseExportsStorymapTab,
} from "@/lib/exports-library-nav";
function tabSlug(label: string): string {
  return label.toLowerCase().replace(/\s+/g, "-");
}

export type HomeRibbon = {
  tabs: string[];
  active: string;
  basePath: string;
  param?: string;
  query?: Record<string, string | undefined>;
  className?: string;
};

export type HomeRouteChrome = {
  title: string;
  ribbons: HomeRibbon[];
};

type SearchLike = { get(name: string): string | null } | null;

function q(params: SearchLike, key: string): string | undefined {
  const v = params?.get(key);
  return v || undefined;
}

/** Shared Home title + ribbons — layout and pages must use this, not a second fake frame. */
export function homeRouteChrome(
  pathname: string,
  search: SearchLike,
): HomeRouteChrome {
  const path = pathname.split("?")[0] || pathname;

  if (path === "/home" || path === "/home/new" || path.startsWith("/home/archived")) {
    return { title: "Projects", ribbons: [] };
  }
  if (path.startsWith("/home/exports")) {
    const tab = parseExportsPrimary(search?.get("tab"), search?.get("design"));
    const storymapTab = parseExportsStorymapTab(search?.get("sm"));
    const filters = {
      project: q(search, "project"),
      status: q(search, "status"),
      visibility: q(search, "visibility"),
      q: q(search, "q"),
    };
    const ribbons: HomeRibbon[] = [
      {
        tabs: [
          "All",
          "Frame",
          "Docs",
          "Presentation",
          "Storymap",
          "Visuals",
          "Published Maps",
          "Collections",
        ],
        active: exportsPrimaryLabel(tab),
        basePath: "/home/exports",
        param: "tab",
        query: {
          sm: tab === "storymap" ? storymapTab : undefined,
          ...filters,
        },
      },
    ];
    if (tab === "storymap") {
      ribbons.push({
        tabs: ["Unpublished", "Published"],
        active: exportsStorymapLabel(storymapTab),
        basePath: "/home/exports",
        param: "sm",
        query: {
          tab: "storymap",
          project: filters.project,
          q: filters.q,
        },
        className: "mb-4",
      });
    }
    return { title: "Exports", ribbons };
  }
  if (path.startsWith("/home/catalog")) {
    const active =
      search?.get("tab") === "from-projects" ? "From Projects" : "Library";
    return {
      title: "Catalog",
      ribbons: [
        {
          tabs: ["Library", "From Projects"],
          active,
          basePath: "/home/catalog",
        },
      ],
    };
  }
  if (path.startsWith("/home/templates")) {
    const scopeRaw = (search?.get("tab") || "public").toLowerCase();
    const scope = scopeRaw === "private" ? "Private" : "Public";
    const sectionRaw = tabSlug(search?.get("section") || "frame");
    const section =
      sectionRaw === "docs"
        ? "Docs"
        : sectionRaw === "presentation"
          ? "Presentation"
          : sectionRaw === "storymap"
            ? "Storymap"
            : "Frame";
    const scopeSlug = scope.toLowerCase();
    const sectionSlug = tabSlug(section);
    return {
      title: "Templates",
      ribbons: [
        {
          tabs: ["Public", "Private"],
          active: scope,
          basePath: "/home/templates",
          param: "tab",
          query: { section: sectionSlug },
        },
        {
          tabs: ["Frame", "Docs", "Presentation", "Storymap"],
          active: section,
          basePath: "/home/templates",
          param: "section",
          query: { tab: scopeSlug },
          className: "mb-4",
        },
      ],
    };
  }
  if (path.startsWith("/home/style")) {
    const kindRaw = tabSlug(search?.get("kind") || "palettes");
    const kind =
      kindRaw === "points"
        ? "Points"
        : kindRaw === "polygons"
          ? "Polygons"
          : "Palettes";
    return {
      title: "Style",
      ribbons: [
        {
          tabs: ["Palettes", "Points", "Polygons"],
          active: kind,
          basePath: "/home/style",
          param: "kind",
          className: "mb-4",
        },
      ],
    };
  }
  if (path.startsWith("/home/workflows")) {
    return { title: "Workflows", ribbons: [] };
  }
  if (path.startsWith("/home/plugins")) {
    return { title: "Plug-Ins", ribbons: [] };
  }
  return { title: "Home", ribbons: [] };
}

export function homeRouteFrame(pathname: string): {
  title: string;
  tabs?: string[];
} {
  const chrome = homeRouteChrome(pathname, null);
  return {
    title: chrome.title,
    tabs: chrome.ribbons[0]?.tabs,
  };
}

export const HOME_PANEL_KEYS = [
  "projects",
  "exports",
  "catalog",
  "style",
  "templates",
  "workflows",
  "plugins",
] as const;

export type HomePanelKey = (typeof HOME_PANEL_KEYS)[number];

/** Aliases that only exist to redirect — still render the page slot. */
export function isHomeRedirectPath(pathname: string): boolean {
  const path = pathname.split("?")[0] || pathname;
  return (
    path.startsWith("/home/storymaps") ||
    path.startsWith("/home/new") ||
    path.startsWith("/home/intelligence") ||
    path.startsWith("/home/archived") ||
    path.startsWith("/home/documentation")
  );
}

/** Stable keep-alive slot for a Home URL. */
export function homePanelKey(pathname: string): HomePanelKey {
  const path = pathname.split("?")[0] || pathname;
  if (path.startsWith("/home/exports") || path.startsWith("/home/storymaps")) {
    return "exports";
  }
  if (path.startsWith("/home/catalog")) return "catalog";
  if (path.startsWith("/home/style")) return "style";
  if (path.startsWith("/home/templates")) return "templates";
  if (path.startsWith("/home/workflows")) return "workflows";
  if (path.startsWith("/home/plugins")) return "plugins";
  return "projects";
}
