"use client";

import { useEffect, useState } from "react";
import {
  Check,
  Copy,
  ExternalLink,
  Globe,
  Layers3,
  Loader2,
  Plus,
} from "lucide-react";

import { StaticRepoExportPane } from "@/components/publish/StaticRepoExportPane";
import type { MapOverlay } from "@/components/workspace/WorkspaceMapView";
import {
  buildMapStaticPublication,
  downloadStaticSiteZip,
  fetchExportLodByLayer,
} from "@/lib/static-site-export";
import { FixedCenterPane } from "@/components/ui/FixedCenterPane";
import {
  buildPublishedMapDocument,
  newPublishSlug,
  slimPublishedMapDocumentForTransport,
  type PublishedShareVisibility,
} from "@/lib/published-map";
import { publishedMapManageHref } from "@/lib/published-map-nav";
import type { MapBlock } from "@/lib/workspace-board";

type PublishedMapResult = {
  id?: string;
  slug: string;
  path: string;
  title: string;
  publishedAt?: string;
};

type CollectionRow = {
  id: string;
  slug: string;
  title: string;
  visibility: PublishedShareVisibility;
  path?: string;
};

type CollectionMode = null | "new" | "add";

type Props = {
  open: boolean;
  onClose: () => void;
  mapBlock: MapBlock;
  overlays: MapOverlay[];
  projectId?: string | null;
  projectName?: string | null;
  groupId?: string | null;
  studyArea?: Record<string, unknown> | null;
  showMapLabels?: boolean;
  hideOutsideStudyArea?: boolean;
  initialSlug?: string | null;
  onToast?: (msg: string) => void;
  layerInspectById?: Record<
    string,
    {
      displayField?: string | null;
      fieldAliases?: Record<string, string> | null;
    }
  >;
};

export function MapPublishDialog({
  open,
  onClose,
  mapBlock,
  overlays,
  projectId,
  projectName,
  groupId,
  studyArea,
  showMapLabels,
  hideOutsideStudyArea,
  initialSlug,
  onToast,
  layerInspectById,
}: Props) {
  const [title, setTitle] = useState(mapBlock.title || "Map");
  const [description, setDescription] = useState("");
  const [slug] = useState(() => initialSlug || newPublishSlug("map"));
  const [publishing, setPublishing] = useState(false);
  const [exportingZip, setExportingZip] = useState(false);
  const [exportPane, setExportPane] = useState<"publish" | "repo">("publish");
  const [published, setPublished] = useState<PublishedMapResult | null>(null);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const [collectionMode, setCollectionMode] = useState<CollectionMode>(null);
  const [collTitle, setCollTitle] = useState("New Collection");
  const [collDescription, setCollDescription] = useState("");
  const [collAuthor, setCollAuthor] = useState("");
  const [collections, setCollections] = useState<CollectionRow[]>([]);
  const [collectionsLoading, setCollectionsLoading] = useState(false);
  const [selectedCollectionSlug, setSelectedCollectionSlug] = useState<
    string | null
  >(null);
  const [collectionBusy, setCollectionBusy] = useState(false);
  const [collectionError, setCollectionError] = useState<string | null>(null);
  const [collectionResult, setCollectionResult] = useState<{
    path: string;
    title: string;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    const id = window.setTimeout(() => {
      setTitle(mapBlock.title || "Map");
    }, 0);
    return () => window.clearTimeout(id);
  }, [open, mapBlock.id, mapBlock.title]);

  const absoluteUrl = published
    ? typeof window !== "undefined"
      ? new URL(published.path, window.location.origin).toString()
      : published.path
    : null;

  const manageHref = published
    ? publishedMapManageHref({ slug: published.slug, groupId })
    : null;

  function formatApiDetail(data: unknown, fallback: string): string {
    if (!data || typeof data !== "object") return fallback;
    const detail = (data as { detail?: unknown }).detail;
    if (typeof detail === "string" && detail.trim()) return detail;
    if (Array.isArray(detail)) {
      const parts = detail
        .map((item) => {
          if (typeof item === "string") return item;
          if (item && typeof item === "object") {
            const row = item as { msg?: string; loc?: unknown[] };
            const where = Array.isArray(row.loc)
              ? row.loc.filter((x) => typeof x === "string").join(".")
              : "";
            return row.msg
              ? where
                ? `${where}: ${row.msg}`
                : row.msg
              : null;
          }
          return null;
        })
        .filter(Boolean);
      if (parts.length) return parts.join("; ");
    }
    if (detail && typeof detail === "object") {
      const msg = (detail as { msg?: string; message?: string }).msg
        || (detail as { message?: string }).message;
      if (typeof msg === "string" && msg.trim()) return msg;
    }
    const message = (data as { message?: string }).message;
    if (typeof message === "string" && message.trim()) return message;
    return fallback;
  }

  async function publish() {
    setPublishing(true);
    setCollectionResult(null);
    setPublishError(null);
    try {
      const document = slimPublishedMapDocumentForTransport(
        buildPublishedMapDocument({
          title,
          description,
          mapBlock,
          overlays,
          studyArea,
          showMapLabels,
          hideOutsideStudyArea,
          keepLive: false,
          layerInspectById,
          share: {
            visibility: "unlisted",
            requireSiSignIn: false,
            showInSearch: false,
          },
        }),
      );
      const res = await fetch(`/api/maps/${slug}/publish`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          document,
          projectId: projectId || null,
          projectName: projectName || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const message = formatApiDetail(
          data,
          `Publish Failed — HTTP ${res.status}`,
        );
        setPublishError(message);
        onToast?.(message);
        return;
      }
      const outSlug = String(data.slug || slug);
      const path = `/m/${outSlug}`;
      setPublished({
        id: typeof data.id === "string" ? data.id : undefined,
        slug: outSlug,
        path,
        title: String(data.title || title),
        publishedAt:
          typeof data.publishedAt === "string" ? data.publishedAt : undefined,
      });
      setCollectionMode(null);
      setPublishError(null);
      onToast?.(`Published — ${path}`);
    } catch (cause) {
      const message =
        cause instanceof Error
          ? `Publish Failed — ${cause.message}`
          : "Publish Failed — Network Error";
      setPublishError(message);
      onToast?.(message);
    } finally {
      setPublishing(false);
    }
  }

  async function exportStaticZip(opts?: { cartoApiKey?: string }) {
    if (exportingZip) return;
    setExportingZip(true);
    try {
      const exportByLayer = projectId
        ? await fetchExportLodByLayer(
            projectId,
            overlays.map((overlay) => overlay.projectLayerId),
          )
        : {};
      const exportOverlays = overlays.map((overlay) => {
        const data =
          overlay.projectLayerId && exportByLayer[overlay.projectLayerId];
        return data ? { ...overlay, data } : overlay;
      });
      const document = buildPublishedMapDocument({
        title,
        description,
        mapBlock,
        overlays: exportOverlays as MapOverlay[],
        studyArea,
        showMapLabels,
        hideOutsideStudyArea,
        keepLive: false,
        layerInspectById,
        share: {
          visibility: "unlisted",
          requireSiSignIn: false,
          showInSearch: false,
        },
      });
      const publication = buildMapStaticPublication(document, opts);
      const { byteLength } = downloadStaticSiteZip(publication);
      if (byteLength > 40 * 1024 * 1024) {
        onToast?.("Zip downloaded — file is large because map data is included");
      } else {
        onToast?.("Downloaded static map zip");
      }
    } catch (cause) {
      onToast?.(
        cause instanceof Error
          ? `Could Not Build Zip — ${cause.message}`
          : "Could Not Build Zip — Try Again",
      );
    } finally {
      setExportingZip(false);
    }
  }

  async function copyLink() {
    if (!absoluteUrl) return;
    try {
      await navigator.clipboard.writeText(absoluteUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      onToast?.("Could not copy link");
    }
  }

  async function loadCollections() {
    setCollectionsLoading(true);
    setCollectionError(null);
    try {
      const res = await fetch("/api/exports/library?type=collection");
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || "Could not load collections");
      const pubs = Array.isArray(data.publications)
        ? data.publications
        : Array.isArray(data.collections)
          ? data.collections
          : [];
      const rows: CollectionRow[] = pubs
        .filter(
          (p: { kind?: string }) => !p.kind || p.kind === "collection",
        )
        .map(
          (p: {
            id: string;
            slug: string;
            title: string;
            visibility?: PublishedShareVisibility;
            path?: string;
          }) => ({
            id: p.id,
            slug: p.slug,
            title: p.title,
            visibility: p.visibility || "unlisted",
            path: p.path || `/c/${p.slug}`,
          }),
        );
      setCollections(rows);
      if (rows.length && !selectedCollectionSlug) {
        setSelectedCollectionSlug(rows[0]!.slug);
      }
    } catch (e) {
      setCollectionError(
        e instanceof Error ? e.message : "Could not load collections",
      );
    } finally {
      setCollectionsLoading(false);
    }
  }

  function openCollectionMode(mode: "new" | "add") {
    setCollectionMode(mode);
    setCollectionResult(null);
    setCollectionError(null);
    if (mode === "new") {
      setCollTitle(`${published?.title || title} Collection`);
      setCollDescription("");
      setCollAuthor("");
    } else {
      void loadCollections();
    }
  }

  async function publishNewCollection() {
    if (!published) return;
    if (!collTitle.trim()) {
      setCollectionError("Add A Collection Title.");
      return;
    }
    setCollectionBusy(true);
    setCollectionError(null);
    try {
      const collSlug = newPublishSlug("mc");
      const res = await fetch(`/api/map-collections/${collSlug}/publish`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          document: {
            version: 1,
            title: collTitle.trim(),
            description: collDescription.trim() || undefined,
            author: collAuthor.trim() || undefined,
            items: [
              {
                mapSlug: published.slug,
                title: published.title,
              },
            ],
            share: {
              visibility: "unlisted",
              requireSiSignIn: false,
              showInSearch: false,
            },
            capturedAt: new Date().toISOString(),
          },
          projectId: projectId || null,
          projectName: projectName || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setCollectionError(
          typeof data?.detail === "string"
            ? data.detail
            : "Collection Could Not Be Published.",
        );
        return;
      }
      const path = `/c/${data.slug || collSlug}`;
      setCollectionResult({
        path,
        title: String(data.title || collTitle),
      });
      setCollectionMode(null);
      onToast?.(`Collection Published — ${path}`);
    } catch {
      setCollectionError("Collection Could Not Be Published.");
    } finally {
      setCollectionBusy(false);
    }
  }

  async function addToExistingCollection() {
    if (!published || !selectedCollectionSlug) return;
    setCollectionBusy(true);
    setCollectionError(null);
    try {
      const existingRes = await fetch(
        `/api/map-collections/${selectedCollectionSlug}`,
      );
      const existing = await existingRes.json().catch(() => ({}));
      if (!existingRes.ok) {
        setCollectionError(
          typeof existing?.detail === "string"
            ? existing.detail
            : "Could Not Load Collection.",
        );
        return;
      }
      const doc = existing.document || {};
      const prevItems: { mapSlug: string; title?: string }[] = Array.isArray(
        doc.items,
      )
        ? doc.items.filter(
            (item: { mapSlug?: string }) =>
              item && typeof item.mapSlug === "string",
          )
        : [];
      if (prevItems.some((item) => item.mapSlug === published.slug)) {
        setCollectionError("This Map Is Already In That Collection.");
        return;
      }
      const nextItems = [
        ...prevItems.map((item) => ({
          mapSlug: item.mapSlug,
          title: item.title || "Map",
        })),
        { mapSlug: published.slug, title: published.title },
      ];
      const res = await fetch(
        `/api/map-collections/${selectedCollectionSlug}/publish`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            document: {
              version: 1,
              title: String(doc.title || existing.title || "Collection"),
              description:
                (typeof doc.description === "string" && doc.description) ||
                existing.description ||
                undefined,
              author:
                (typeof doc.author === "string" && doc.author) ||
                existing.author ||
                undefined,
              items: nextItems,
              share: {
                visibility: existing.visibility || "unlisted",
                requireSiSignIn: Boolean(existing.requireSiSignIn),
                showInSearch: Boolean(existing.showInSearch),
              },
              capturedAt: new Date().toISOString(),
            },
            projectId: projectId || existing.projectId || null,
            projectName: projectName || existing.projectName || null,
          }),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setCollectionError(
          typeof data?.detail === "string"
            ? data.detail
            : "Could Not Update Collection.",
        );
        return;
      }
      const path = `/c/${data.slug || selectedCollectionSlug}`;
      setCollectionResult({
        path,
        title: String(data.title || doc.title || "Collection"),
      });
      setCollectionMode(null);
      onToast?.(`Added To Collection — ${path}`);
    } catch {
      setCollectionError("Could Not Update Collection.");
    } finally {
      setCollectionBusy(false);
    }
  }

  if (!open) return null;

  return (
    <FixedCenterPane
      title="Publish Map"
      icon={<Globe className="size-4 text-zinc-500" strokeWidth={1.75} />}
      onClose={onClose}
      footer={
        exportPane === "publish" ? (
          <>
            <button
              type="button"
              className="rounded-lg border border-zinc-200 px-2.5 py-1.5 text-[11px] text-zinc-600 hover:bg-zinc-50"
              onClick={onClose}
            >
              Close
            </button>
            <button
              type="button"
              disabled={publishing}
              className="rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-white disabled:opacity-50"
              style={{ background: "var(--accent-gradient)" }}
              onClick={() => void publish()}
            >
              {publishing
                ? "Publishing…"
                : published
                  ? "Update Publish"
                  : "Publish"}
            </button>
          </>
        ) : undefined
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-1 rounded-md border border-zinc-200 bg-zinc-50 p-0.5">
          {(
            [
              ["publish", "Publish"],
              ["repo", "Export as Website"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setExportPane(id)}
              className={`rounded px-1.5 py-1.5 text-[11px] font-semibold ${
                exportPane === id
                  ? "bg-white text-zinc-900 shadow-sm"
                  : "text-zinc-500 hover:text-zinc-800"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="space-y-3">
          {exportPane === "repo" ? (
            <StaticRepoExportPane
              kind="map"
              busy={exportingZip}
              onToast={onToast}
              onDownload={(opts) => void exportStaticZip(opts)}
            />
          ) : (
            <>
          {published ? (
            <div className="space-y-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2.5">
              <div className="flex items-center gap-1.5">
                <Check
                  className="size-3.5 shrink-0 text-emerald-600"
                  strokeWidth={2.25}
                />
                <p className="text-[11px] font-semibold text-emerald-800">
                  Published Successfully
                </p>
              </div>
              <p className="truncate text-[10px] text-emerald-700/80">
                {published.title}
                {published.publishedAt
                  ? ` · ${new Date(published.publishedAt).toLocaleString()}`
                  : null}
              </p>
              <code className="block truncate rounded border border-emerald-200/80 bg-white/80 px-2 py-1 font-mono text-[10px] text-zinc-700">
                {absoluteUrl}
              </code>
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                <a
                  href={published.path}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex flex-1 items-center justify-center gap-1 rounded-md px-2.5 py-1.5 text-[10px] font-semibold text-white"
                  style={{ background: "var(--accent-gradient)" }}
                >
                  Open In New Tab
                  <ExternalLink className="size-3" strokeWidth={2} />
                </a>
                <a
                  href={manageHref || "/home/exports?tab=published-maps"}
                  className="inline-flex items-center justify-center gap-1 rounded-md border border-emerald-200 bg-white px-2.5 py-1.5 text-[10px] font-medium text-zinc-700 hover:bg-zinc-50"
                >
                  {groupId ? "Manage In Group" : "Manage Publish"}
                </a>
                <button
                  type="button"
                  onClick={() => void copyLink()}
                  className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-white px-2 py-1.5 text-[10px] font-medium text-zinc-700 hover:bg-zinc-50"
                >
                  <Copy className="size-3" />
                  {copied ? "Copied" : "Copy Link"}
                </button>
              </div>
            </div>
          ) : null}

          {publishError ? (
            <div className="space-y-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5">
              <p className="text-[11px] font-semibold text-red-800">
                Publish Failed
              </p>
              <p className="break-words font-mono text-[10px] leading-snug text-red-700/90">
                {publishError}
              </p>
              <p className="text-[9px] leading-snug text-red-600/70">
                The Standalone Link Will Not Work Until Publish Succeeds. Check
                The Message Above, Then Try Publish Again.
              </p>
            </div>
          ) : null}

          <label className="block">
            <span className="mb-1 block text-[10px] font-medium text-zinc-500">
              Title
            </span>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-[11px] text-zinc-900 outline-none focus:border-[var(--accent)]"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-[10px] font-medium text-zinc-500">
              Description
            </span>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
              placeholder="Optional — Shown On The Published Map"
              className="w-full resize-none rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-[11px] text-zinc-900 outline-none focus:border-[var(--accent)]"
            />
          </label>

          <p className="text-[9px] leading-snug text-zinc-400">
            The page opens at{" "}
            <span className="font-mono text-zinc-600">/m/{slug}</span> while this
            app is running. To put the map online, export it as a website and
            upload the files to any static host, such as GitHub Pages.
          </p>

          {publishing ? (
            <div className="flex items-center gap-2 rounded-lg border border-[var(--accent)]/25 bg-[var(--accent-soft)] px-2.5 py-1.5 text-[10px] text-[var(--accent)]">
              <Loader2 className="size-3.5 animate-spin" />
              Publishing Standalone Browser Map…
            </div>
          ) : null}

          {published ? (
            <div className="space-y-2 rounded-lg border border-zinc-200 bg-zinc-50/80 p-2.5">
              <p className="text-[9px] font-semibold tracking-wide text-zinc-400 uppercase">
                Collections
              </p>
              <p className="text-[10px] leading-snug text-zinc-500">
                Link This Map Into A Clean Lobby Page With Other Published Maps.
              </p>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => openCollectionMode("new")}
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[10px] font-medium ${
                    collectionMode === "new"
                      ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                      : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
                  }`}
                >
                  <Plus className="size-3" />
                  Start New Collection
                </button>
                <button
                  type="button"
                  onClick={() => openCollectionMode("add")}
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[10px] font-medium ${
                    collectionMode === "add"
                      ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                      : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
                  }`}
                >
                  <Layers3 className="size-3" />
                  Add To Collection
                </button>
              </div>

              {collectionMode === "new" ? (
                <div className="space-y-2 border-t border-zinc-200 pt-2">
                  <input
                    value={collTitle}
                    onChange={(e) => setCollTitle(e.target.value)}
                    placeholder="Collection Title"
                    className="w-full rounded-lg border border-zinc-200 px-2 py-1.5 text-[11px] outline-none focus:border-[var(--accent)]"
                  />
                  <textarea
                    value={collDescription}
                    onChange={(e) => setCollDescription(e.target.value)}
                    placeholder="Short Description (Optional)"
                    rows={2}
                    className="w-full resize-none rounded-lg border border-zinc-200 px-2 py-1.5 text-[11px] outline-none focus:border-[var(--accent)]"
                  />
                  <input
                    value={collAuthor}
                    onChange={(e) => setCollAuthor(e.target.value)}
                    placeholder="Author Name (Optional)"
                    className="w-full rounded-lg border border-zinc-200 px-2 py-1.5 text-[11px] outline-none focus:border-[var(--accent)]"
                  />
                  <button
                    type="button"
                    disabled={collectionBusy}
                    onClick={() => void publishNewCollection()}
                    className="flex w-full items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-white disabled:opacity-50"
                    style={{ background: "var(--accent-gradient)" }}
                  >
                    {collectionBusy ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : null}
                    Publish Collection
                  </button>
                </div>
              ) : null}

              {collectionMode === "add" ? (
                <div className="space-y-2 border-t border-zinc-200 pt-2">
                  {collectionsLoading ? (
                    <p className="flex items-center gap-1.5 text-[10px] text-zinc-500">
                      <Loader2 className="size-3 animate-spin" />
                      Loading Collections…
                    </p>
                  ) : collections.length ? (
                    <select
                      value={selectedCollectionSlug || ""}
                      onChange={(e) =>
                        setSelectedCollectionSlug(e.target.value || null)
                      }
                      className="w-full rounded-lg border border-zinc-200 bg-white px-2 py-1.5 text-[11px]"
                    >
                      {collections.map((c) => (
                        <option key={c.id} value={c.slug}>
                          {c.title}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <p className="text-[10px] text-zinc-500">
                      No Collections Yet — Start A New One Instead.
                    </p>
                  )}
                  <button
                    type="button"
                    disabled={
                      collectionBusy ||
                      !selectedCollectionSlug ||
                      !collections.length
                    }
                    onClick={() => void addToExistingCollection()}
                    className="flex w-full items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-white disabled:opacity-50"
                    style={{ background: "var(--accent-gradient)" }}
                  >
                    {collectionBusy ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : null}
                    Add Map To Collection
                  </button>
                </div>
              ) : null}

              {collectionError ? (
                <p className="text-[10px] text-red-600">{collectionError}</p>
              ) : null}

              {collectionResult ? (
                <div className="space-y-1.5 rounded-lg border border-[var(--accent)]/25 bg-[var(--accent-soft)]/50 px-2.5 py-2">
                  <p className="text-[10px] font-semibold text-[var(--accent)]">
                    Collection Ready · {collectionResult.title}
                  </p>
                  <a
                    href={collectionResult.path}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[10px] font-medium text-[var(--accent)] hover:underline"
                  >
                    Open Collection In New Tab
                    <ExternalLink className="size-3" />
                  </a>
                </div>
              ) : null}
            </div>
          ) : null}
            </>
          )}
        </div>
      </div>
    </FixedCenterPane>
  );
}
