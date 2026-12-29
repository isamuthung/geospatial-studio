"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  BarChart3,
  Copy,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Layers3,
  Map as MapIcon,
  Pencil,
  Presentation,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Share2,
  Table2,
  WifiOff,
} from "lucide-react";

import { EmptyState, HomeTableSpinner } from "@/components/home/HomeChrome";
import { HomeDesignStage } from "@/components/home/HomeDesignStage";
import { OpeningProjectOverlay } from "@/components/home/OpeningProjectOverlay";
import { useHomeOpeningLock } from "@/components/home/useHomeOpeningLock";
import { PresentationExportCards } from "@/components/home/PresentationExportCards";
import { StorymapsLibraryClient } from "@/components/home/StorymapsLibraryClient";
import { VisualsExportCards } from "@/components/home/VisualsExportCards";
import { useHomeDesignFlow } from "@/components/home/useHomeDesignFlow";
import { PublishedCollectionManagePane } from "@/components/publish/PublishedCollectionManagePane";
import { PublishedMapManagePane } from "@/components/publish/PublishedMapManagePane";
import { SharePublicationDialog } from "@/components/publish/SharePublicationDialog";
import type {
  ExportsPrimaryTab,
  ExportsStorymapTab,
} from "@/lib/exports-library-nav";
import { exportKindTone } from "@/lib/export-kind-tones";
import { isDesignPreviewKind } from "@/lib/design-open";
import {
  exportsLoadingLabel,
  visualAssetHref,
} from "@/lib/exports-library-nav";
import type {
  PublishedCollectionDocument,
  PublishedMapDocument,
} from "@/lib/published-map";

type Filters = {
  project: string;
  status: string;
  visibility: string;
  q: string;
};

type AssetRow = {
  id: string;
  projectId: string;
  projectName: string;
  tabId: string;
  tabTitle?: string;
  blockId?: string;
  kind:
    | "map"
    | "chart"
    | "table"
    | "figure"
    | "frame"
    | "docs"
    | "presentation"
    | "visual_asset";
  title: string;
  description?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  metadata?: Record<string, unknown>;
};

type PublicationRow = {
  id: string;
  kind: "map" | "collection" | "hosted_layer";
  slug: string;
  title: string;
  description?: string | null;
  author?: string | null;
  status: "draft" | "published" | "offline";
  visibility: "private" | "unlisted" | "public";
  sourceAssetId?: string | null;
  projectId?: string | null;
  projectName?: string | null;
  publishedAt?: string | null;
  updatedAt?: string | null;
  path: string;
  version?: number | null;
  metadata?: Record<string, unknown>;
  document?: Record<string, unknown> | null;
};

type FileRow = {
  id: string;
  projectId?: string | null;
  sourceAssetId?: string | null;
  filename: string;
  contentType: string;
  byteSize: number;
  checksum: string;
  createdAt: string;
  metadata?: Record<string, unknown>;
};

type Payload = {
  projects: { id: string; name: string }[];
  assets: AssetRow[];
  publications: PublicationRow[];
  files: FileRow[];
};

type DisplayRow =
  | { type: "asset"; id: string; asset: AssetRow }
  | { type: "publication"; id: string; publication: PublicationRow }
  | { type: "file"; id: string; file: FileRow };

export function ExportsLibraryClient({
  tab,
  storymapTab = "unpublished",
  initialFilters,
  initialAddMap,
  initialSlug,
  initialManage,
}: {
  tab: ExportsPrimaryTab;
  storymapTab?: ExportsStorymapTab;
  initialFilters: Filters;
  initialAddMap?: string;
  initialSlug?: string;
  initialManage?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const designFlow = useHomeDesignFlow();
  const [payload, setPayload] = useState<Payload | null>(null);
  const [search, setSearch] = useState(initialFilters.q);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [share, setShare] = useState<PublicationRow | null>(null);
  const [managePub, setManagePub] = useState<PublicationRow | null>(null);
  const [collectionOpen, setCollectionOpen] = useState(
    tab === "collections" && Boolean(initialAddMap),
  );
  const visualLock = useHomeOpeningLock();

  async function load() {
    const query = new URLSearchParams();
    if (initialFilters.project !== "all")
      query.set("projectId", initialFilters.project);
    if (initialFilters.status !== "all")
      query.set("status", initialFilters.status);
    if (initialFilters.visibility !== "all")
      query.set("visibility", initialFilters.visibility);
    if (initialFilters.q) query.set("q", initialFilters.q);
    if (tab === "published-maps") query.set("type", "published_map");
    else if (tab === "collections") query.set("type", "collection");
    else if (tab === "visual-assets") query.set("type", "visual_asset");
    else if (tab === "presentation") query.set("type", "presentation");
    else if (tab === "frame" || tab === "docs") query.set("type", tab);
    try {
      const response = await fetch(`/api/exports/library?${query}`);
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(
          data.detail || `Could not load ${exportsLoadingLabel(tab)}`,
        );
      }
      setPayload({
        projects: Array.isArray(data.projects) ? data.projects : [],
        assets: Array.isArray(data.assets) ? data.assets : [],
        publications: Array.isArray(data.publications)
          ? data.publications
          : [
              ...(data.publishedMaps || []),
              ...(data.collections || []),
              ...(data.hostedLayers || []),
            ],
        files: Array.isArray(data.files) ? data.files : [],
      });
      setError(null);
    } catch (cause) {
      setPayload({ projects: [], assets: [], publications: [], files: [] });
      setError(
        cause instanceof Error
          ? cause.message
          : `Could not load ${exportsLoadingLabel(tab)}`,
      );
    }
  }

  const libraryQueryKey = `${tab}:${initialFilters.project}:${initialFilters.status}:${initialFilters.visibility}:${initialFilters.q}`;

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
    // Keep-alive: refetch when ribbons or filters change, do not remount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [libraryQueryKey]);

  function updateFilter(name: keyof Filters, value: string) {
    const next = new URLSearchParams(searchParams.toString());
    if (!value || value === "all") next.delete(name);
    else next.set(name, value);
    router.replace(`${pathname}?${next}`);
  }

  const rows = useMemo<DisplayRow[]>(() => {
    if (!payload) return [];
    const assets = payload.assets.map((asset) => ({
      type: "asset" as const,
      id: `asset:${asset.id}`,
      asset,
    }));
    const publications = payload.publications.map((publication) => ({
      type: "publication" as const,
      id: `publication:${publication.id}`,
      publication,
    }));
    if (tab === "all") return [...assets, ...publications];
    if (tab === "presentation") {
      return assets.filter((row) => row.asset.kind === "presentation");
    }
    if (tab === "frame" || tab === "docs") {
      return assets.filter((row) => row.asset.kind === tab);
    }
    if (tab === "published-maps")
      return publications.filter((row) => row.publication.kind === "map");
    if (tab === "collections")
      return publications.filter((row) => row.publication.kind === "collection");
    if (tab === "visual-assets") {
      return assets.filter((row) => row.asset.kind === "visual_asset");
    }
    return [];
  }, [payload, tab]);

  const selected =
    (selectedId ? rows.find((row) => row.id === selectedId) : null) ||
    rows[0] ||
    null;

  useEffect(() => {
    if (!payload || !initialSlug) return;
    const match = rows.find(
      (row) =>
        row.type === "publication" && row.publication.slug === initialSlug,
    );
    if (match) {
      const t = window.setTimeout(() => {
        setSelectedId(match.id);
        if (
          initialManage &&
          match.type === "publication" &&
          (match.publication.kind === "map" ||
            match.publication.kind === "collection")
        ) {
          void openManage(match.publication);
        }
      }, 0);
      return () => window.clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payload, initialSlug, initialManage, rows.length]);

  const projects = useMemo(() => {
    if (!payload) return [];
    const names = new Map<string, string>();
    for (const project of payload.projects) names.set(project.id, project.name);
    for (const asset of payload.assets)
      names.set(asset.projectId, asset.projectName);
    for (const publication of payload.publications) {
      if (publication.projectId && publication.projectName)
        names.set(publication.projectId, publication.projectName);
    }
    return [...names].sort((a, b) => a[1].localeCompare(b[1]));
  }, [payload]);

  async function publicationAction(
    publication: PublicationRow,
    action: "offline" | "restore" | "rotate-link",
  ) {
    setBusy(publication.id);
    try {
      const response = await fetch(
        `/api/exports/publications/${publication.id}/${action}`,
        { method: "POST" },
      );
      if (!response.ok) throw new Error("Action failed");
      await load();
    } catch {
      setError("The publication could not be updated.");
    } finally {
      setBusy(null);
    }
  }


  async function fetchPublicationDetail(
    publication: PublicationRow,
  ): Promise<PublicationRow | null> {
    try {
      const response = await fetch(
        `/api/exports/publications/${publication.id}`,
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(
          typeof data.detail === "string"
            ? data.detail
            : "Could not load publication",
        );
      }
      return {
        ...publication,
        ...data,
        id: String(data.id || publication.id),
        kind: data.kind || publication.kind,
        slug: data.slug || publication.slug,
        title: data.title || publication.title,
        path: data.path || publication.path,
        document:
          data.document && typeof data.document === "object"
            ? data.document
            : null,
      } as PublicationRow;
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not load publication details",
      );
      return null;
    }
  }

  async function openManage(publication: PublicationRow) {
    setBusy(publication.id);
    setError(null);
    const detail = await fetchPublicationDetail(publication);
    setBusy(null);
    if (!detail) return;
    setManagePub(detail);
  }

  async function createHostedLayer(publication: PublicationRow) {
    setBusy(publication.id);
    setError(null);
    const detail =
      publication.document != null
        ? publication
        : await fetchPublicationDetail(publication);
    if (!detail?.document) {
      setBusy(null);
      setError("Republish this map before creating a Hosted Layer.");
      return;
    }
    const slug = `layer-${crypto.randomUUID().slice(0, 8)}`;
    try {
      const response = await fetch(
        `/api/exports/publish/hosted_layer/${slug}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            document: {
              ...detail.document,
              title: detail.title,
            },
            sourceAssetId: detail.sourceAssetId,
            metadata: {
              projectId: detail.projectId,
              projectName: detail.projectName,
              sourceMapPublicationId: detail.id,
            },
          }),
        },
      );
      if (!response.ok) throw new Error("Hosted Layer could not be created");
      await load();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Hosted Layer could not be created",
      );
    } finally {
      setBusy(null);
    }
  }

  if (tab === "storymap") {
    return (
      <>
        <StorymapsLibraryClient
          tab={storymapTab}
          onPreview={(row) =>
            designFlow.openPreview({
              projectId: row.projectId,
              projectName: row.projectName,
              tabId: row.tabId,
              title: row.title,
              kind: "storymap",
            })
          }
          onEdit={(row) =>
            designFlow.edit({
              projectId: row.projectId,
              tabId: row.tabId,
              projectName: row.projectName,
            })
          }
        />
        <HomeDesignStage
          target={designFlow.stage}
          onClose={() => designFlow.setStage(null)}
          onEdit={designFlow.edit}
        />
        <OpeningProjectOverlay
          name={visualLock.name || designFlow.opening}
          onCancel={() => {
            visualLock.clear();
            designFlow.clearOpening();
          }}
        />
      </>
    );
  }

  const loading = !payload;

  const searchPlaceholder =
    tab === "published-maps"
      ? "Search published maps…"
      : tab === "collections"
        ? "Search collections…"
        : tab === "visual-assets"
          ? "Search visuals…"
          : tab === "presentation"
            ? "Search presentations…"
            : tab === "frame"
              ? "Search frames…"
              : tab === "docs"
                ? "Search docs…"
                : "Search exports…";

  const emptyTitle =
    tab === "published-maps"
      ? "No published maps match these filters"
      : tab === "collections"
        ? "No collections match these filters"
        : tab === "visual-assets"
          ? "No visuals match these filters"
          : tab === "presentation"
            ? "No presentations match these filters"
            : tab === "frame"
              ? "No frames match these filters"
              : tab === "docs"
                ? "No docs match these filters"
                : "No exports match these filters";

  return (
    <>
      {error ? (
        <div className="mb-3 border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-700">
          {error}
        </div>
      ) : null}
      {loading ? (
        <HomeTableSpinner />
      ) : (
      <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <form
          className="relative w-full max-w-xs"
          onSubmit={(event) => {
            event.preventDefault();
            updateFilter("q", search.trim());
          }}
        >
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-zinc-400" />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={searchPlaceholder}
            disabled={loading}
            className="w-full rounded-md border border-zinc-200 bg-white py-1.5 pr-3 pl-8 text-[11px] outline-none focus:border-zinc-400 disabled:opacity-70"
          />
        </form>
        <FilterSelect
          value={initialFilters.project}
          onChange={(value) => updateFilter("project", value)}
          disabled={loading}
        >
          <option value="all">All Projects</option>
          {projects.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </FilterSelect>
        {tab === "presentation" ? null : (
          <>
            <FilterSelect
              value={initialFilters.status}
              onChange={(value) => updateFilter("status", value)}
              disabled={loading}
            >
              <option value="all">All Statuses</option>
              <option value="draft">Draft</option>
              <option value="published">Published</option>
              <option value="offline">Offline</option>
            </FilterSelect>
          </>
        )}
        {tab === "collections" ? (
          <button
            type="button"
            onClick={() => setCollectionOpen(true)}
            disabled={loading}
            className="ml-auto inline-flex items-center gap-1.5 rounded bg-zinc-900 px-3 py-1.5 text-[11px] font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
          >
            <Plus className="size-3.5" /> New Collection
          </button>
        ) : null}
      </div>

      {!rows.length ? (
        <EmptyState
          title={emptyTitle}
          actionLabel="Open Projects"
          actionHref="/home"
        />
      ) : tab === "presentation" ? (
        <PresentationExportCards
          assets={rows.flatMap((row) =>
            row.type === "asset" ? [row.asset] : [],
          )}
          onPresent={(asset) =>
            designFlow.openPresent({
              projectId: asset.projectId,
              projectName: asset.projectName,
              tabId: asset.tabId,
              title: asset.title,
              kind: "presentation",
            })
          }
          onEdit={(asset) =>
            designFlow.edit({
              projectId: asset.projectId,
              tabId: asset.tabId,
              projectName: asset.projectName,
            })
          }
        />
      ) : tab === "visual-assets" ? (
        <VisualsExportCards
          assets={rows.flatMap((row) =>
            row.type === "asset" ? [row.asset] : [],
          )}
          onPreview={(asset) => {
            if (visualLock.locked) return;
            visualLock.start(asset.projectName, asset.projectId);
            router.push(
              visualAssetHref(
                asset.projectId,
                asset.tabId,
                asset.blockId || asset.id,
              ),
            );
          }}
          onExport={(asset) => {
            if (visualLock.locked) return;
            visualLock.start(asset.projectName, asset.projectId);
            router.push(
              visualAssetHref(
                asset.projectId,
                asset.tabId,
                asset.blockId || asset.id,
              ),
            );
          }}
        />
      ) : (
        <div className="flex min-h-[480px] overflow-hidden rounded-lg border border-zinc-200 bg-white">
          <aside className="w-[310px] shrink-0 border-r border-zinc-100">
            <div className="border-b border-zinc-100 px-3 py-2 text-[11px] text-zinc-500">
              {rows.length} {rows.length === 1 ? "item" : "items"}
            </div>
            <div className="no-scrollbar max-h-[620px] overflow-y-auto p-2">
              {rows.map((row) => (
                <div
                  key={row.id}
                  className={`mb-0.5 flex w-full items-center gap-1 rounded-md ${
                    selected?.id === row.id
                      ? "bg-zinc-100"
                      : "hover:bg-zinc-50"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedId(row.id)}
                    className="flex min-w-0 flex-1 items-center gap-2.5 px-2.5 py-2 text-left"
                  >
                    <span
                      className={`flex size-8 shrink-0 items-center justify-center rounded border ${rowWellClass(row)}`}
                    >
                      {rowIcon(row)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12px] font-medium text-zinc-800">
                        {rowTitle(row)}
                      </span>
                      <span className="block truncate text-[10px] text-zinc-400">
                        {rowSubtitle(row)}
                      </span>
                    </span>
                  </button>
                  {row.type === "publication" &&
                  (row.publication.kind === "map" ||
                    row.publication.kind === "collection") ? (
                    <button
                      type="button"
                      title={
                        row.publication.kind === "collection"
                          ? "Manage Collection"
                          : "Manage Publish"
                      }
                      onClick={() => {
                        setSelectedId(row.id);
                        void openManage(row.publication);
                      }}
                      className="mr-1.5 flex size-7 shrink-0 items-center justify-center rounded-md text-zinc-400 hover:bg-white hover:text-zinc-800"
                    >
                      <Settings2 className="size-3.5" />
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          </aside>
          <section className="min-w-0 flex-1 bg-[#fafbfc] p-6">
            {selected?.type === "asset" ? (
              <AssetDetail
                asset={selected.asset}
                onPresent={() =>
                  designFlow.openPresent({
                    projectId: selected.asset.projectId,
                    projectName: selected.asset.projectName,
                    tabId: selected.asset.tabId,
                    title: selected.asset.title,
                    kind: selected.asset.kind,
                  })
                }
                onPreview={() =>
                  designFlow.openPreview({
                    projectId: selected.asset.projectId,
                    projectName: selected.asset.projectName,
                    tabId: selected.asset.tabId,
                    title: selected.asset.title,
                    kind: selected.asset.kind,
                  })
                }
                onEdit={() =>
                  designFlow.edit({
                    projectId: selected.asset.projectId,
                    tabId: selected.asset.tabId,
                    projectName: selected.asset.projectName,
                  })
                }
              />
            ) : selected?.type === "publication" ? (
              <PublicationDetail
                publication={selected.publication}
                busy={busy === selected.publication.id}
                onShare={() => setShare(selected.publication)}
                onManage={() => void openManage(selected.publication)}
                onAction={(action) =>
                  void publicationAction(selected.publication, action)
                }
                onCreateHosted={() =>
                  void createHostedLayer(selected.publication)
                }
              />
            ) : selected?.type === "file" ? (
              <FileDetail file={selected.file} />
            ) : null}
          </section>
        </div>
      )}
      </>
      )}
      <SharePublicationDialog
        open={Boolean(share)}
        onClose={() => setShare(null)}
        title={share ? `Share ${share.title}` : "Share"}
        path={share?.path || "/"}
        kindLabel={share?.kind.replace("_", " ") || "publication"}
      />
      {managePub?.kind === "map" ? (
        <PublishedMapManagePane
          open
          publicationId={managePub.id}
          slug={managePub.slug}
          title={managePub.title}
          description={managePub.description}
          document={
            (managePub.document as PublishedMapDocument | null) || null
          }
          onClose={() => setManagePub(null)}
          onSaved={() => void load()}
        />
      ) : null}
      {managePub?.kind === "collection" ? (
        <PublishedCollectionManagePane
          open
          publicationId={managePub.id}
          slug={managePub.slug}
          title={managePub.title}
          description={managePub.description}
          author={managePub.author}
          document={
            (managePub.document as PublishedCollectionDocument | null) || null
          }
          onClose={() => setManagePub(null)}
          onSaved={() => void load()}
        />
      ) : null}
      <CollectionComposer
        open={collectionOpen}
        maps={(payload?.publications || []).filter(
          (publication) => publication.kind === "map",
        )}
        draftMaps={(payload?.assets || []).filter((asset) => asset.kind === "map")}
        initialMapSlug={initialAddMap}
        onClose={() => setCollectionOpen(false)}
        onPublished={async () => {
          setCollectionOpen(false);
          await load();
        }}
      />
      <HomeDesignStage
        target={designFlow.stage}
        onClose={() => designFlow.setStage(null)}
        onEdit={designFlow.edit}
      />
      <OpeningProjectOverlay
        name={visualLock.name || designFlow.opening}
        onCancel={() => {
          visualLock.clear();
          designFlow.clearOpening();
        }}
      />
    </>
  );
}

function CollectionComposer({
  open,
  maps: initialMaps,
  draftMaps,
  initialMapSlug,
  onClose,
  onPublished,
}: {
  open: boolean;
  maps: PublicationRow[];
  draftMaps: AssetRow[];
  initialMapSlug?: string;
  onClose: () => void;
  onPublished: () => Promise<void>;
}) {
  const [title, setTitle] = useState("New Collection");
  const [description, setDescription] = useState("");
  const [author, setAuthor] = useState("");
  const [maps, setMaps] = useState(initialMaps);
  const [mapsLoading, setMapsLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const id = window.setTimeout(() => {
      if (cancelled) return;
      if (initialMaps.length) {
        setMaps(initialMaps);
        return;
      }
      setMapsLoading(true);
      void (async () => {
        try {
          const response = await fetch(
            "/api/exports/library?type=published_map",
          );
          const data = await response.json().catch(() => ({}));
          if (!response.ok || cancelled) return;
          const pubs = Array.isArray(data.publications)
            ? data.publications
            : [];
          setMaps(
            pubs.filter(
              (row: PublicationRow) => row.kind === "map",
            ) as PublicationRow[],
          );
        } finally {
          if (!cancelled) setMapsLoading(false);
        }
      })();
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
    // initialMaps identity changes each render; length is enough for All vs Collections.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialMaps.length]);

  const choices = useMemo(
    () => [
      ...maps.map((map) => ({
        key: `publication:${map.id}`,
        title: map.title,
        published: true as const,
        map,
      })),
      ...draftMaps
        .filter((asset) => !maps.some((map) => map.sourceAssetId === asset.id))
        .map((asset) => ({
          key: `asset:${asset.id}`,
          title: asset.title,
          published: false as const,
          asset,
        })),
    ],
    [draftMaps, maps],
  );
  const [selected, setSelected] = useState<string[]>(() => {
    const match = maps.find((map) => map.slug === initialMapSlug);
    return match ? [`publication:${match.id}`] : [];
  });
  const visibility = "unlisted" as const;
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!open) return null;

  function move(id: string, delta: -1 | 1) {
    setSelected((current) => {
      const index = current.indexOf(id);
      const target = index + delta;
      if (index < 0 || target < 0 || target >= current.length) return current;
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  async function publish() {
    if (!title.trim() || !selected.length) {
      setError("Add a title and at least one map.");
      return;
    }
    setPublishing(true);
    setError(null);
    try {
    const slug = `collection-${crypto.randomUUID().slice(0, 8)}`;
    const selectedChoices = selected
      .map((key) => choices.find((choice) => choice.key === key))
      .filter((choice): choice is (typeof choices)[number] => Boolean(choice));
    const preparedItems = await Promise.all(
      selectedChoices.map(async (choice) => {
        if (choice.published) {
          return {
            publicationId: choice.map.id,
            slug: choice.map.slug,
            title: choice.map.title,
          };
        }
        const mapSlug = `map-${crypto.randomUUID().slice(0, 8)}`;
        return {
          document: await buildDraftMapDocument(choice.asset, visibility),
          sourceAssetId: choice.asset.id,
          slug: mapSlug,
          title: choice.asset.title,
          metadata: {
            projectId: choice.asset.projectId,
            projectName: choice.asset.projectName,
          },
        };
      }),
    );
    const response = await fetch(
      `/api/exports/collections/${slug}/publish`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          document: {
            version: 1,
            title: title.trim(),
            description: description.trim() || undefined,
            author: author.trim() || undefined,
            items: preparedItems.map((item) => ({
              mapSlug: item.slug,
              title: item.title,
            })),
            share: {
              visibility,
              requireSiSignIn: false,
              showInSearch: false,
            },
            capturedAt: new Date().toISOString(),
          },
          items: preparedItems,
        }),
      },
    );
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      setError(data.detail || "Collection could not be published.");
      setPublishing(false);
      return;
    }
    setPublishing(false);
    await onPublished();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Collection could not be published.",
      );
      setPublishing(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[210] flex items-center justify-center bg-black/40 p-4"
      onClick={onClose}
    >
      <div
        className="max-h-[88vh] w-full max-w-xl overflow-y-auto rounded-lg bg-white shadow-xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="border-b border-zinc-100 px-5 py-4">
          <h2 className="text-base font-semibold text-zinc-900">
            Create Collection
          </h2>
          <p className="mt-1 text-[11px] text-zinc-500">
            Selected maps are pinned to their current immutable versions.
          </p>
        </div>
        <div className="space-y-4 p-5">
          <input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Collection title"
            className="w-full rounded border border-zinc-200 px-3 py-2 text-sm outline-none focus:border-zinc-400"
          />
          <textarea
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="Description"
            rows={3}
            className="w-full resize-none rounded border border-zinc-200 px-3 py-2 text-xs outline-none focus:border-zinc-400"
          />
          <input
            value={author}
            onChange={(event) => setAuthor(event.target.value)}
            placeholder="Author name (optional)"
            className="w-full rounded border border-zinc-200 px-3 py-2 text-xs outline-none focus:border-zinc-400"
          />
          <div>
            <p className="mb-2 text-[10px] font-semibold tracking-wide text-zinc-400 uppercase">
              Maps and menu order
            </p>
            {mapsLoading ? (
              <p className="mb-2 text-[11px] text-zinc-400">Loading maps…</p>
            ) : null}
            <div className="space-y-1">
              {choices.map((choice) => {
                const index = selected.indexOf(choice.key);
                return (
                  <div
                    key={choice.key}
                    className="flex items-center gap-2 rounded border border-zinc-200 px-3 py-2"
                  >
                    <input
                      type="checkbox"
                      checked={index >= 0}
                      onChange={(event) =>
                        setSelected((current) =>
                          event.target.checked
                            ? [...current, choice.key]
                            : current.filter((id) => id !== choice.key),
                        )
                      }
                    />
                    <span className="min-w-0 flex-1 truncate text-[12px] text-zinc-800">
                      {choice.title}
                      {!choice.published ? (
                        <span className="ml-1 text-[9px] font-normal text-amber-600">
                          Draft · freezes on publish
                        </span>
                      ) : null}
                    </span>
                    {index >= 0 ? (
                      <>
                        <span className="text-[10px] text-zinc-400">
                          {index + 1}
                        </span>
                        <button
                          type="button"
                          onClick={() => move(choice.key, -1)}
                          aria-label="Move map up"
                          className="p-1 text-zinc-400 hover:text-zinc-800"
                        >
                          <ChevronUp className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => move(choice.key, 1)}
                          aria-label="Move map down"
                          className="p-1 text-zinc-400 hover:text-zinc-800"
                        >
                          <ChevronDown className="size-3.5" />
                        </button>
                      </>
                    ) : null}
                  </div>
                );
              })}
              {!choices.length ? (
                <p className="rounded border border-dashed border-zinc-200 px-3 py-6 text-center text-xs text-zinc-400">
                  Publish a map first, then add it here.
                </p>
              ) : null}
            </div>
          </div>
          {error ? <p className="text-[11px] text-red-600">{error}</p> : null}
        </div>
        <div className="flex justify-end gap-2 border-t border-zinc-100 px-5 py-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-zinc-200 px-3 py-1.5 text-[11px] text-zinc-700"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={publishing}
            onClick={() => void publish()}
            className="rounded bg-zinc-900 px-3 py-1.5 text-[11px] font-medium text-white disabled:opacity-50"
          >
            {publishing ? "Publishing…" : "Publish Collection"}
          </button>
        </div>
      </div>
    </div>
  );
}

async function buildDraftMapDocument(
  asset: AssetRow,
  visibility: PublicationRow["visibility"],
): Promise<Record<string, unknown>> {
  const workspaceResponse = await fetch(
    `/api/projects/${asset.projectId}/workspace`,
  );
  const workspace = await workspaceResponse.json().catch(() => ({}));
  if (!workspaceResponse.ok)
    throw new Error(`Could not read ${asset.title} from its project.`);
  const snapshot = workspace.snapshot || {};
  const tabs = [...(snapshot.tabs || []), ...(snapshot.libraryTabs || [])];
  const tab = tabs.find((value: { id?: string }) => value.id === asset.tabId);
  const mapBlock = (tab?.mapBlocks || []).find(
    (value: { id?: string }) => value.id === asset.blockId,
  );
  if (!mapBlock) throw new Error(`Map "${asset.title}" is no longer available.`);
  const stack = Array.isArray(mapBlock.stack) ? mapBlock.stack : [];
  const overlays = await Promise.all(
    stack.map(
      async (
        entry: { projectLayerId?: string; visible?: boolean },
        index: number,
      ) => {
        if (!entry.projectLayerId) return null;
        const response = await fetch(
          `/api/projects/${asset.projectId}/layers/${entry.projectLayerId}/geojson`,
        );
        const result = await response.json().catch(() => ({}));
        if (!response.ok) return null;
        const data =
          result?.type === "FeatureCollection"
            ? result
            : result?.geojson?.type === "FeatureCollection"
              ? result.geojson
              : { type: "FeatureCollection", features: [] };
        const style = mapBlock.layerStyles?.[entry.projectLayerId] || {};
        return {
          id: `published-${index}-${entry.projectLayerId}`,
          data,
          color: style.color || style.fillColor,
          visible: entry.visible ?? true,
          projectLayerId: entry.projectLayerId,
          mapBlockId: mapBlock.id,
          style,
        };
      },
    ),
  );
  return {
    version: 1,
    title: asset.title,
    sourceMapBlockId: mapBlock.id,
    mapBlock,
    overlays: overlays.filter(Boolean),
    studyArea: snapshot.studyArea || null,
    showMapLabels: Boolean(snapshot.mapUi?.showLabels),
    hideOutsideStudyArea: Boolean(snapshot.mapUi?.hideOutsideStudyArea),
    keepLive: false,
    camera: snapshot.mapCamera || null,
    share: {
      visibility,
      requireSiSignIn: false,
      showInSearch: false,
    },
    capturedAt: new Date().toISOString(),
  };
}

function FilterSelect({
  value,
  onChange,
  children,
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
  disabled?: boolean;
}) {
  return (
    <select
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
      className="rounded-md border border-zinc-200 bg-white px-2 py-1.5 text-[11px] text-zinc-700 outline-none disabled:opacity-70"
    >
      {children}
    </select>
  );
}

function AssetDetail({
  asset,
  onPresent,
  onPreview,
  onEdit,
}: {
  asset: AssetRow;
  onPresent: () => void;
  onPreview: () => void;
  onEdit: () => void;
}) {
  const tone = exportKindTone(asset.kind);
  const design = isDesignPreviewKind(asset.kind);
  return (
    <DetailShell
      icon={assetIcon(asset.kind)}
      iconWell={tone.well}
      eyebrow="Source asset"
      title={asset.title}
      badges={[{ label: tone.label, tone: tone.chip }]}
    >
      <Meta label="Project" value={asset.projectName} />
      <Meta label="Created" value={formatWhen(asset.createdAt)} />
      <Meta label="Source modified" value={formatWhen(asset.updatedAt)} />
      <Meta
        label="Layers / blocks"
        value={String(
          asset.metadata?.layerCount ?? asset.metadata?.blockCount ?? "?",
        )}
      />
      <div className="mt-5 flex flex-wrap gap-2">
        {asset.kind === "presentation" ? (
          <ActionButton
            label="Present"
            icon={<Presentation className="size-3" />}
            onClick={onPresent}
            primary
          />
        ) : design ? (
          <ActionButton
            label="Preview"
            icon={<Eye className="size-3" />}
            onClick={onPreview}
          />
        ) : (
          <LinkButton
            href={`/project/${asset.projectId}?designTab=${encodeURIComponent(asset.tabId)}&asset=${encodeURIComponent(asset.blockId || "")}`}
            label="Preview"
          />
        )}
        {design ? (
          <ActionButton
            label="Edit"
            icon={<Pencil className="size-3" />}
            onClick={onEdit}
          />
        ) : (
          <LinkButton href={`/project/${asset.projectId}`} label="Open Project" />
        )}
        {asset.kind === "map" ? (
          <>
            <LinkButton
                  href={`/project/${asset.projectId}?publishMap=${encodeURIComponent(asset.blockId || "")}`}
                  label="Export Map"
            />
            <LinkButton
              href={`/project/${asset.projectId}?hostMap=${encodeURIComponent(asset.blockId || "")}`}
              label="Create Hosted Layer"
            />
          </>
        ) : null}
      </div>
    </DetailShell>
  );
}

function PublicationDetail({
  publication,
  busy,
  onShare,
  onManage,
  onAction,
  onCreateHosted,
}: {
  publication: PublicationRow;
  busy: boolean;
  onShare: () => void;
  onManage: () => void;
  onAction: (action: "offline" | "restore" | "rotate-link") => void;
  onCreateHosted: () => void;
}) {
  const isHosted = publication.kind === "hosted_layer";
  const isMap = publication.kind === "map";
  const isCollection = publication.kind === "collection";
  const base = publication.path;
  const tone = exportKindTone(publication.kind);
  return (
    <DetailShell
      icon={
        publication.kind === "map" ? (
          <MapIcon className="size-5" />
        ) : (
          <Layers3 className="size-5" />
        )
      }
      iconWell={tone.well}
      eyebrow={publication.kind.replace("_", " ")}
      title={publication.title}
      badges={[
        { label: tone.label, tone: tone.chip },
        { label: publication.status },
        { label: `v${publication.version || 1}` },
      ]}
    >
      <Meta label="Project" value={publication.projectName || "?"} />
      <Meta label="Published" value={formatWhen(publication.publishedAt)} />
      <Meta label="Updated" value={formatWhen(publication.updatedAt)} />
      {publication.description ? (
        <Meta label="Description" value={publication.description} />
      ) : null}
      <div className="mt-5 flex flex-wrap gap-2">
        <LinkButton
          href={publication.path}
          label="Open in new tab"
          external
          primary={!isHosted && !isMap && !isCollection}
        />
        {isMap || isCollection ? (
          <ActionButton
            onClick={onManage}
            icon={<Settings2 />}
            label={isCollection ? "Manage Collection" : "Manage Publish"}
            primary
          />
        ) : null}
        {isHosted ? (
          <LinkButton href={publication.path} label="Open Docs" external />
        ) : null}
        <ActionButton onClick={onShare} icon={<Share2 />} label="Share" />
        <ActionButton
          disabled={busy}
          onClick={() =>
            onAction(publication.status === "offline" ? "restore" : "offline")
          }
          icon={publication.status === "offline" ? <RefreshCw /> : <WifiOff />}
          label={publication.status === "offline" ? "Restore" : "Take Offline"}
        />
        {isHosted && publication.visibility === "unlisted" ? (
          <ActionButton
            disabled={busy}
            onClick={() => onAction("rotate-link")}
            icon={<RefreshCw />}
            label="Rotate Link"
          />
        ) : null}
        {publication.kind === "map" ? (
          <ActionButton
            disabled={busy}
            onClick={onCreateHosted}
            icon={<Layers3 />}
            label="Create Hosted Layer"
          />
        ) : null}
        {publication.projectId ? (
          <LinkButton
            href={`/project/${publication.projectId}`}
            label="Open Source"
          />
        ) : null}
      </div>
      {isHosted ? <HostedDocs base={base} /> : null}
    </DetailShell>
  );
}

function HostedDocs({ base }: { base: string }) {
  const urls = [
    ["Manifest", `${base}/manifest`],
    ["MapLibre style", `${base}/style.json`],
    ["Vector tiles", `${base}/tiles/{z}/{x}/{y}.mvt`],
    ["GeoJSON", `${base}/data.geojson`],
  ];
  return (
    <div className="mt-6 border-t border-zinc-200 pt-5">
      <h3 className="text-[11px] font-semibold text-zinc-800">Service URLs</h3>
      <div className="mt-2 space-y-2">
        {urls.map(([label, url]) => (
          <div key={label} className="flex items-center border border-zinc-200 bg-white">
            <span className="w-28 shrink-0 border-r border-zinc-100 px-2 py-2 text-[10px] text-zinc-500">
              {label}
            </span>
            <code className="min-w-0 flex-1 truncate px-2 text-[10px] text-zinc-700">
              {url}
            </code>
            <button
              type="button"
              onClick={() => void navigator.clipboard.writeText(url)}
              className="border-l border-zinc-100 p-2 text-zinc-400 hover:text-zinc-800"
              aria-label={`Copy ${label}`}
            >
              <Copy className="size-3.5" />
            </button>
          </div>
        ))}
      </div>
      <pre className="mt-3 overflow-x-auto bg-zinc-900 p-3 text-[10px] text-zinc-100">
        {`map.addSource("hosted", {\n  type: "vector",\n  tiles: ["${base}/tiles/{z}/{x}/{y}.mvt"]\n});`}
      </pre>
    </div>
  );
}

function FileDetail({ file }: { file: FileRow }) {
  const tone = exportKindTone("file");
  return (
    <DetailShell
      icon={<Download className="size-5" />}
      iconWell={tone.well}
      eyebrow="Downloadable file"
      title={file.filename}
      badges={[
        { label: tone.label, tone: tone.chip },
        { label: file.contentType },
      ]}
    >
      <Meta label="Size" value={formatBytes(file.byteSize)} />
      <Meta label="Created" value={formatWhen(file.createdAt)} />
      <Meta label="Checksum" value={file.checksum.slice(0, 16) + "?"} />
      <div className="mt-5">
        <LinkButton
          href={`/api/exports/files/${file.id}/download`}
          label="Download"
          external
        />
      </div>
    </DetailShell>
  );
}

function DetailShell({
  icon,
  iconWell = "border-zinc-200 bg-white text-zinc-600",
  eyebrow,
  title,
  badges,
  children,
}: {
  icon: ReactNode;
  iconWell?: string;
  eyebrow: string;
  title: string;
  badges: { label: string; tone?: string }[];
  children: ReactNode;
}) {
  return (
    <div className="mx-auto max-w-2xl">
      <div className="flex items-start gap-3">
        <span
          className={`flex size-11 items-center justify-center rounded-md border [&_svg]:size-5 ${iconWell}`}
        >
          {icon}
        </span>
        <div className="min-w-0">
          <p className="text-[10px] font-medium tracking-wide text-zinc-400 uppercase">
            {eyebrow}
          </p>
          <h2 className="truncate text-lg font-semibold text-zinc-900">{title}</h2>
          <div className="mt-1 flex flex-wrap gap-1">
            {badges.map((badge) => (
              <span
                key={badge.label}
                className={
                  badge.tone
                    ? `inline-flex items-center rounded-full px-2 py-0.5 text-[9px] font-semibold ring-1 ${badge.tone}`
                    : "rounded-full border border-zinc-200 bg-white px-2 py-0.5 text-[9px] font-medium text-zinc-500"
                }
              >
                {badge.label}
              </span>
            ))}
          </div>
        </div>
      </div>
      <div className="mt-5 rounded-lg border border-zinc-200 bg-white p-4">
        {children}
      </div>
    </div>
  );
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex border-b border-zinc-100 py-2 last:border-0">
      <span className="w-36 shrink-0 text-[10px] text-zinc-400">{label}</span>
      <span className="min-w-0 break-all text-[11px] text-zinc-700">{value}</span>
    </div>
  );
}

function LinkButton({
  href,
  label,
  external,
  primary,
}: {
  href: string;
  label: string;
  external?: boolean;
  primary?: boolean;
}) {
  const cls = primary
    ? "inline-flex items-center gap-1.5 rounded border border-zinc-900 bg-zinc-900 px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-zinc-800"
    : "inline-flex items-center gap-1.5 rounded border border-zinc-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50";
  if (external) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" className={cls}>
        {label} <ExternalLink className="size-3" />
      </a>
    );
  }
  return (
    <Link href={href} className={cls}>
      {label}
    </Link>
  );
}

function ActionButton({
  label,
  icon,
  onClick,
  disabled,
  primary,
}: {
  label: string;
  icon: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  primary?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={
        primary
          ? "inline-flex items-center gap-1.5 rounded bg-zinc-900 px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-zinc-800 disabled:opacity-50 [&_svg]:size-3"
          : "inline-flex items-center gap-1.5 rounded border border-zinc-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50 [&_svg]:size-3"
      }
    >
      {icon} {label}
    </button>
  );
}

function rowTitle(row: DisplayRow) {
  if (row.type === "asset") return row.asset.title;
  if (row.type === "publication") return row.publication.title;
  return row.file.filename;
}

function rowSubtitle(row: DisplayRow) {
  if (row.type === "asset")
    return `${row.asset.projectName} · ${exportKindTone(row.asset.kind).label}`;
  if (row.type === "publication")
    return `${exportKindTone(row.publication.kind).label} · ${row.publication.status}`;
  return `${formatBytes(row.file.byteSize)} · file`;
}

function rowWellClass(row: DisplayRow) {
  if (row.type === "asset") return exportKindTone(row.asset.kind).well;
  if (row.type === "publication")
    return exportKindTone(row.publication.kind).well;
  return exportKindTone("file").well;
}

function rowIcon(row: DisplayRow) {
  if (row.type === "asset") return assetIcon(row.asset.kind);
  if (row.type === "publication")
    return row.publication.kind === "map" ? (
      <MapIcon className="size-4" />
    ) : (
      <Layers3 className="size-4" />
    );
  return <Download className="size-4" />;
}

function assetIcon(kind: AssetRow["kind"]) {
  if (kind === "map") return <MapIcon className="size-4" />;
  if (kind === "chart") return <BarChart3 className="size-4" />;
  if (kind === "table") return <Table2 className="size-4" />;
  if (kind === "presentation") return <Presentation className="size-4" />;
  if (kind === "frame") return <Layers3 className="size-4" />;
  if (kind === "figure") return <BarChart3 className="size-4" />;
  if (kind === "visual_asset") return <BarChart3 className="size-4" />;
  return <FileText className="size-4" />;
}

function formatWhen(value?: string | null) {
  if (!value) return "?";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "?"
    : date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function formatBytes(value: number) {
  if (!Number.isFinite(value) || value <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const index = Math.min(Math.floor(Math.log(value) / Math.log(1024)), 3);
  return `${(value / 1024 ** index).toFixed(index ? 1 : 0)} ${units[index]}`;
}
