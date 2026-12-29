"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { Map as MapIcon, Settings2 } from "lucide-react";

import {
  resolveCollectionBranding,
  type PublishedCollectionDocument,
  type PublishedCollectionItem,
} from "@/lib/published-map";

type Pub = {
  slug: string;
  title: string;
  projectId?: string | null;
  isOwner?: boolean;
  description?: string | null;
  author?: string | null;
  publishedAt?: string | null;
  updatedAt?: string | null;
  document: PublishedCollectionDocument;
};

function formatWhen(iso?: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function mapHref(item: PublishedCollectionItem): string {
  return `/m/${item.mapSlug}${item.mapVersion ? `?v=${item.mapVersion}` : ""}`;
}

export function PublishedCollectionViewer({ slug }: { slug: string }) {
  const [pub, setPub] = useState<Pub | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/map-collections/${slug}`);
        const data = await res.json();
        if (!res.ok) {
          if (!cancelled) {
            setError(
              typeof data?.detail === "string"
                ? data.detail
                : "Unable to load collection",
            );
            setPub(null);
          }
          return;
        }
        if (!cancelled) {
          setPub(data);
          setError(null);
        }
      } catch {
        if (!cancelled) setError("Unable to load collection");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [slug]);

  const doc = pub?.document;

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#f3f4f6] text-sm text-zinc-500">
        Loading collection…
      </main>
    );
  }

  if (error || !doc) {
    return (
      <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-6">
        <h1 className="text-xl font-semibold text-zinc-900">Unavailable</h1>
        <p className="mt-2 text-sm text-zinc-600">{error || "Not found"}</p>
      </main>
    );
  }

  const branding = resolveCollectionBranding(doc.branding);
  const accent = branding.accentColor || "#0f766e";
  const items = Array.isArray(doc.items) ? doc.items : [];
  const author =
    (typeof doc.author === "string" && doc.author.trim()) ||
    (typeof pub?.author === "string" && pub.author.trim()) ||
    null;
  const description =
    (typeof doc.description === "string" && doc.description.trim()) ||
    (typeof pub?.description === "string" && pub.description.trim()) ||
    null;
  const published = formatWhen(pub?.publishedAt);
  const updated = formatWhen(pub?.updatedAt);
  const manageHref = `/home/exports?tab=collections&slug=${encodeURIComponent(pub?.slug || slug)}&manage=1`;

  const metaBits: string[] = [];
  if (branding.showAuthor && author) metaBits.push(`By ${author}`);
  if (branding.showDates && published) metaBits.push(`Published ${published}`);
  if (branding.showDates && updated && updated !== published) {
    metaBits.push(`Updated ${updated}`);
  }
  if (branding.showMapCount) {
    metaBits.push(`${items.length} map${items.length === 1 ? "" : "s"}`);
  }

  const ownerControls = pub?.isOwner ? (
    <div className="flex shrink-0 flex-wrap items-center gap-2">
      <Link
        href={manageHref}
        className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[11px] font-medium ${
          branding.layout === "hero"
            ? "border border-white/30 bg-white/15 text-white backdrop-blur hover:bg-white/25"
            : "border border-zinc-200 bg-white text-zinc-800 hover:bg-zinc-50"
        }`}
      >
        <Settings2 className="size-3.5" strokeWidth={1.75} />
        Manage
      </Link>
      {pub.projectId ? (
        <Link
          href={`/project/${pub.projectId}`}
          className={`shrink-0 rounded-md px-3 py-1.5 text-[11px] font-medium ${
            branding.layout === "hero"
              ? "bg-white text-zinc-900 hover:bg-zinc-100"
              : "bg-zinc-900 text-white hover:bg-zinc-800"
          }`}
        >
          Edit in Geospatial Intelligence
        </Link>
      ) : null}
    </div>
  ) : null;

  return (
    <main
      className="min-h-screen"
      style={{
        background:
          branding.layout === "hero" ? "#f4f5f7" : "#eef0f3",
        // CSS variable for accent links inside map tiles
        ["--collection-accent" as string]: accent,
      }}
    >
      {branding.layout === "hero" ? (
        <HeroHeader
          title={doc.title}
          description={description}
          metaBits={metaBits}
          bannerUrl={branding.bannerImageUrl}
          logoUrl={branding.logoImageUrl}
          accent={accent}
          ownerControls={ownerControls}
        />
      ) : (
        <header className="border-b border-zinc-200 bg-white">
          {branding.bannerImageUrl ? (
            <div className="relative h-36 w-full overflow-hidden bg-zinc-100 sm:h-44">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={branding.bannerImageUrl}
                alt=""
                className="h-full w-full object-cover"
              />
              <div
                className="absolute inset-x-0 bottom-0 h-1"
                style={{ background: accent }}
              />
            </div>
          ) : (
            <div className="h-1 w-full" style={{ background: accent }} />
          )}
          <div className="mx-auto flex max-w-3xl items-start justify-between gap-4 px-4 py-5">
            <div className="flex min-w-0 items-start gap-3">
              {branding.logoImageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={branding.logoImageUrl}
                  alt=""
                  className="size-12 shrink-0 rounded-lg border border-zinc-200 object-cover"
                />
              ) : null}
              <div className="min-w-0">
                <p
                  className="text-[10px] font-semibold tracking-wide uppercase"
                  style={{ color: accent }}
                >
                  Map collection
                </p>
                <h1 className="mt-0.5 text-lg font-semibold text-zinc-900">
                  {doc.title}
                </h1>
                {description ? (
                  <p className="mt-1.5 text-sm leading-snug text-zinc-500">
                    {description}
                  </p>
                ) : null}
                {metaBits.length ? (
                  <p className="mt-2 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-zinc-400">
                    {metaBits.map((bit) => (
                      <span key={bit}>{bit}</span>
                    ))}
                  </p>
                ) : null}
              </div>
            </div>
            {ownerControls}
          </div>
        </header>
      )}

      <div
        className={`mx-auto px-4 py-6 ${
          branding.layout === "cards" || branding.layout === "hero"
            ? "max-w-4xl"
            : "max-w-2xl"
        }`}
      >
        {branding.layout === "cards" || branding.layout === "hero" ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {items.map((item) => (
              <Link
                key={item.mapSlug}
                href={mapHref(item)}
                className="group flex flex-col rounded-xl border border-zinc-200 bg-white p-4 shadow-sm transition hover:border-zinc-300 hover:shadow-md"
              >
                <span
                  className="mb-3 flex size-10 items-center justify-center rounded-lg text-white"
                  style={{ background: accent }}
                >
                  <MapIcon className="size-4" strokeWidth={1.75} />
                </span>
                <span className="text-sm font-semibold text-zinc-900 group-hover:underline">
                  {item.title || "Map"}
                </span>
                <span
                  className="mt-2 text-[11px] font-medium"
                  style={{ color: accent }}
                >
                  Open map →
                </span>
              </Link>
            ))}
          </div>
        ) : (
          <ul className="divide-y divide-zinc-200 overflow-hidden rounded-lg border border-zinc-200 bg-white shadow-sm">
            {items.map((item) => (
              <li key={item.mapSlug}>
                <Link
                  href={mapHref(item)}
                  className="flex items-center gap-3 px-4 py-3.5 hover:bg-zinc-50"
                >
                  <span
                    className="flex size-9 items-center justify-center rounded-md text-white"
                    style={{ background: `${accent}18`, color: accent }}
                  >
                    <MapIcon className="size-4" strokeWidth={1.75} />
                  </span>
                  <span className="min-w-0 flex-1 truncate text-sm font-medium text-zinc-900">
                    {item.title || "Map"}
                  </span>
                  <span
                    className="text-[11px] font-medium"
                    style={{ color: accent }}
                  >
                    Open
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {!items.length ? (
          <p className="rounded-lg border border-dashed border-zinc-200 bg-white px-4 py-8 text-center text-sm text-zinc-400">
            No maps in this collection.
          </p>
        ) : null}
      </div>
    </main>
  );
}

function HeroHeader({
  title,
  description,
  metaBits,
  bannerUrl,
  logoUrl,
  accent,
  ownerControls,
}: {
  title: string;
  description: string | null;
  metaBits: string[];
  bannerUrl?: string | null;
  logoUrl?: string | null;
  accent: string;
  ownerControls: ReactNode;
}) {
  return (
    <header className="relative overflow-hidden text-white">
      <div
        className="absolute inset-0"
        style={{
          background: bannerUrl
            ? undefined
            : `linear-gradient(135deg, ${accent} 0%, #1e293b 100%)`,
        }}
      >
        {bannerUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={bannerUrl}
            alt=""
            className="h-full w-full object-cover"
          />
        ) : null}
        <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/35 to-black/20" />
      </div>
      <div className="relative mx-auto flex max-w-4xl flex-col gap-6 px-4 py-10 sm:py-14">
        <div className="flex items-start justify-between gap-4">
          <div className="flex min-w-0 items-start gap-3">
            {logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={logoUrl}
                alt=""
                className="size-14 shrink-0 rounded-xl border border-white/30 bg-white/10 object-cover shadow-lg"
              />
            ) : null}
            <div className="min-w-0">
              <p className="text-[10px] font-semibold tracking-[0.14em] text-white/70 uppercase">
                Map collection
              </p>
              <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
                {title}
              </h1>
              {description ? (
                <p className="mt-2 max-w-2xl text-sm leading-relaxed text-white/80">
                  {description}
                </p>
              ) : null}
              {metaBits.length ? (
                <p className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-white/65">
                  {metaBits.map((bit) => (
                    <span key={bit}>{bit}</span>
                  ))}
                </p>
              ) : null}
            </div>
          </div>
          {ownerControls}
        </div>
      </div>
    </header>
  );
}
