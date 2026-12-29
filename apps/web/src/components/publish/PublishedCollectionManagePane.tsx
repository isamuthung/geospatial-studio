"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ImagePlus,
  Loader2,
  Save,
  Trash2,
  X,
} from "lucide-react";

import type { FloatingPaneGeometry } from "@/lib/workspace-board";
import { FloatingPaneWindow } from "@/components/workspace/FloatingPaneWindow";
import {
  DEFAULT_COLLECTION_BRANDING,
  imageFileToBrandingDataUrl,
  resolveCollectionBranding,
  type PublishedCollectionBranding,
  type PublishedCollectionDocument,
  type PublishedCollectionItem,
  type PublishedCollectionLayoutId,
} from "@/lib/published-map";

type Props = {
  open: boolean;
  publicationId: string;
  slug: string;
  title: string;
  description?: string | null;
  author?: string | null;
  document: PublishedCollectionDocument | Record<string, unknown> | null;
  onClose: () => void;
  onSaved?: () => void;
};

const DEFAULT_GEOM: FloatingPaneGeometry = {
  x: 80,
  y: 48,
  w: 460,
  h: 620,
};

const LAYOUTS: {
  id: PublishedCollectionLayoutId;
  title: string;
  desc: string;
}[] = [
  {
    id: "list",
    title: "List",
    desc: "Clean stacked list — best for a short set of maps.",
  },
  {
    id: "cards",
    title: "Cards",
    desc: "Responsive card grid with accent accents.",
  },
  {
    id: "hero",
    title: "Hero",
    desc: "Banner-first landing with maps below.",
  },
];

export function PublishedCollectionManagePane({
  open,
  publicationId,
  slug,
  title: initialTitle,
  description: initialDescription,
  author: initialAuthor,
  document: rawDocument,
  onClose,
  onSaved,
}: Props) {
  const document = (rawDocument || {}) as PublishedCollectionDocument;
  const [localGeom, setLocalGeom] = useState(DEFAULT_GEOM);
  const [title, setTitle] = useState(initialTitle);
  const [description, setDescription] = useState(initialDescription || "");
  const [author, setAuthor] = useState(initialAuthor || "");
  const [branding, setBranding] = useState<PublishedCollectionBranding>(
    resolveCollectionBranding(document.branding),
  );
  const [items, setItems] = useState<PublishedCollectionItem[]>(
    Array.isArray(document.items) ? [...document.items] : [],
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [mediaBusy, setMediaBusy] = useState<"banner" | "logo" | null>(null);
  const bannerInputRef = useRef<HTMLInputElement>(null);
  const logoInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const id = window.setTimeout(() => {
      setTitle(initialTitle);
      setDescription(initialDescription || document.description || "");
      setAuthor(initialAuthor || document.author || "");
      setBranding(resolveCollectionBranding(document.branding));
      setItems(Array.isArray(document.items) ? [...document.items] : []);
      setError(null);
      setSavedMsg(null);
    }, 0);
    return () => window.clearTimeout(id);
  }, [
    open,
    publicationId,
    initialTitle,
    initialDescription,
    initialAuthor,
    document,
  ]);

  function patchBranding(patch: Partial<PublishedCollectionBranding>) {
    setBranding((prev) => ({ ...prev, ...patch }));
  }

  async function onPickImage(
    kind: "banner" | "logo",
    file: File | null | undefined,
  ) {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("Choose an image file (PNG or JPEG)");
      return;
    }
    setMediaBusy(kind);
    setError(null);
    try {
      const dataUrl = await imageFileToBrandingDataUrl(file, {
        maxWidth: kind === "banner" ? 1600 : 512,
        maxHeight: kind === "banner" ? 640 : 512,
        quality: 0.84,
      });
      patchBranding(
        kind === "banner"
          ? { bannerImageUrl: dataUrl }
          : { logoImageUrl: dataUrl },
      );
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not process image",
      );
    } finally {
      setMediaBusy(null);
    }
  }

  function moveItem(index: number, dir: -1 | 1) {
    const next = index + dir;
    if (next < 0 || next >= items.length) return;
    setItems((prev) => {
      const copy = [...prev];
      const tmp = copy[index]!;
      copy[index] = copy[next]!;
      copy[next] = tmp;
      return copy;
    });
  }

  async function save() {
    setSaving(true);
    setError(null);
    setSavedMsg(null);
    try {
      const nextDocument = {
        title: title.trim() || initialTitle,
        description: description.trim() || null,
        author: author.trim() || null,
        branding: {
          layout: branding.layout || DEFAULT_COLLECTION_BRANDING.layout,
          accentColor:
            branding.accentColor || DEFAULT_COLLECTION_BRANDING.accentColor,
          bannerImageUrl: branding.bannerImageUrl || null,
          logoImageUrl: branding.logoImageUrl || null,
          showAuthor: branding.showAuthor !== false,
          showDates: branding.showDates !== false,
          showMapCount: branding.showMapCount !== false,
        },
        items: items.map((it) => ({
          mapSlug: it.mapSlug,
          mapVersion: it.mapVersion,
          title: (it.title || "").trim() || it.mapSlug,
          sourceMapBlockId: it.sourceMapBlockId,
        })),
      };
      const res = await fetch(`/api/exports/publications/${publicationId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: nextDocument.title,
          description: nextDocument.description,
          author: nextDocument.author,
          document: nextDocument,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          typeof data.detail === "string"
            ? data.detail
            : "Could not save collection settings",
        );
      }
      setSavedMsg("Saved");
      onSaved?.();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not save collection settings",
      );
    } finally {
      setSaving(false);
    }
  }

  const accent = branding.accentColor || DEFAULT_COLLECTION_BRANDING.accentColor;

  return (
    <FloatingPaneWindow
      title="Manage Collection"
      open={open}
      geometry={localGeom}
      onGeometryChange={setLocalGeom}
      onClose={onClose}
      paneId={`manage-collection-${slug}`}
      minW={360}
      minH={420}
      headerEnd={
        <button
          type="button"
          title="Close"
          className="inline-flex size-6 items-center justify-center rounded text-zinc-400 hover:bg-zinc-100 hover:text-zinc-800"
          onClick={onClose}
        >
          <X className="size-3.5" strokeWidth={1.75} />
        </button>
      }
    >
      <div className="flex h-full min-h-0 flex-col">
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-3 py-3">
          <p className="text-[10px] leading-snug text-zinc-500">
            Configure the public landing page at{" "}
            <span className="font-mono text-zinc-700">/c/{slug}</span>. Maps
            stay frozen links — this only changes how the lobby looks.
          </p>

          <section className="space-y-2">
            <h3 className="text-[10px] font-semibold tracking-wide text-zinc-400 uppercase">
              Identity
            </h3>
            <label className="block text-[10px] font-medium text-zinc-500">
              Title
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="mt-1 w-full rounded-md border border-zinc-200 px-2 py-1.5 text-[12px] text-zinc-900"
              />
            </label>
            <label className="block text-[10px] font-medium text-zinc-500">
              Description
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={3}
                className="mt-1 w-full resize-y rounded-md border border-zinc-200 px-2 py-1.5 text-[12px] text-zinc-900"
                placeholder="What this collection covers…"
              />
            </label>
            <label className="block text-[10px] font-medium text-zinc-500">
              Author credit
              <input
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
                className="mt-1 w-full rounded-md border border-zinc-200 px-2 py-1.5 text-[12px] text-zinc-900"
                placeholder="Optional display name"
              />
            </label>
          </section>

          <section className="space-y-2">
            <h3 className="text-[10px] font-semibold tracking-wide text-zinc-400 uppercase">
              Layout
            </h3>
            <div className="grid gap-1.5">
              {LAYOUTS.map((opt) => {
                const active = (branding.layout || "list") === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => patchBranding({ layout: opt.id })}
                    className={`rounded-lg border px-2.5 py-2 text-left transition ${
                      active
                        ? "border-zinc-900 bg-zinc-50"
                        : "border-zinc-200 hover:border-zinc-300"
                    }`}
                  >
                    <span className="block text-[12px] font-medium text-zinc-900">
                      {opt.title}
                    </span>
                    <span className="mt-0.5 block text-[10px] text-zinc-500">
                      {opt.desc}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="space-y-2">
            <h3 className="text-[10px] font-semibold tracking-wide text-zinc-400 uppercase">
              Branding
            </h3>
            <label className="flex items-center justify-between gap-3 text-[11px] text-zinc-700">
              Accent color
              <input
                type="color"
                value={accent}
                onChange={(e) => patchBranding({ accentColor: e.target.value })}
                className="h-8 w-12 cursor-pointer rounded border border-zinc-200 bg-white p-0.5"
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <MediaSlot
                label="Banner"
                hint="Wide image behind the hero"
                url={branding.bannerImageUrl}
                busy={mediaBusy === "banner"}
                onPick={() => bannerInputRef.current?.click()}
                onClear={() => patchBranding({ bannerImageUrl: null })}
              />
              <MediaSlot
                label="Logo"
                hint="Shown next to the title"
                url={branding.logoImageUrl}
                busy={mediaBusy === "logo"}
                onPick={() => logoInputRef.current?.click()}
                onClear={() => patchBranding({ logoImageUrl: null })}
              />
            </div>
            <input
              ref={bannerInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                void onPickImage("banner", e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            <input
              ref={logoInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                void onPickImage("logo", e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            <div className="space-y-1.5 rounded-md border border-zinc-100 bg-zinc-50/80 px-2 py-2">
              {(
                [
                  ["showAuthor", "Show author"],
                  ["showDates", "Show published / updated"],
                  ["showMapCount", "Show map count"],
                ] as const
              ).map(([key, label]) => (
                <label
                  key={key}
                  className="flex items-center gap-2 text-[11px] text-zinc-700"
                >
                  <input
                    type="checkbox"
                    checked={branding[key] !== false}
                    onChange={(e) => patchBranding({ [key]: e.target.checked })}
                    className="accent-[var(--accent)]"
                  />
                  {label}
                </label>
              ))}
            </div>
          </section>

          <section className="space-y-2">
            <h3 className="text-[10px] font-semibold tracking-wide text-zinc-400 uppercase">
              Maps ({items.length})
            </h3>
            <ul className="space-y-1.5">
              {items.map((item, index) => (
                <li
                  key={`${item.mapSlug}-${index}`}
                  className="rounded-md border border-zinc-200 bg-white px-2 py-1.5"
                >
                  <div className="flex items-center gap-1">
                    <input
                      value={item.title}
                      onChange={(e) => {
                        const value = e.target.value;
                        setItems((prev) =>
                          prev.map((it, i) =>
                            i === index ? { ...it, title: value } : it,
                          ),
                        );
                      }}
                      className="min-w-0 flex-1 rounded border border-transparent bg-transparent px-1 py-0.5 text-[12px] font-medium text-zinc-900 hover:border-zinc-200 focus:border-zinc-300"
                    />
                    <button
                      type="button"
                      title="Move up"
                      disabled={index === 0}
                      onClick={() => moveItem(index, -1)}
                      className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 disabled:opacity-30"
                    >
                      <ArrowUp className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Move down"
                      disabled={index === items.length - 1}
                      onClick={() => moveItem(index, 1)}
                      className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 disabled:opacity-30"
                    >
                      <ArrowDown className="size-3.5" />
                    </button>
                  </div>
                  <p className="mt-0.5 truncate px-1 font-mono text-[9px] text-zinc-400">
                    /m/{item.mapSlug}
                    {item.mapVersion ? `?v=${item.mapVersion}` : ""}
                  </p>
                </li>
              ))}
              {!items.length ? (
                <li className="rounded-md border border-dashed border-zinc-200 px-3 py-4 text-center text-[11px] text-zinc-400">
                  No maps in this collection yet.
                </li>
              ) : null}
            </ul>
          </section>

          {error ? (
            <p className="text-[10px] text-red-600">{error}</p>
          ) : null}
          {savedMsg ? (
            <p className="text-[10px] text-emerald-600">{savedMsg}</p>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center justify-end gap-1.5 border-t border-zinc-100 px-3 py-2">
          <a
            href={`/c/${slug}`}
            target="_blank"
            rel="noopener noreferrer"
            className="mr-auto rounded-lg border border-zinc-200 px-2.5 py-1.5 text-[11px] text-zinc-600 hover:bg-zinc-50"
          >
            Open Collection
          </a>
          <button
            type="button"
            className="rounded-lg border border-zinc-200 px-2.5 py-1.5 text-[11px] text-zinc-600 hover:bg-zinc-50"
            onClick={onClose}
          >
            Close
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void save()}
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-white disabled:opacity-50"
            style={{ background: accent }}
          >
            {saving ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Save className="size-3.5" />
            )}
            Save
          </button>
        </div>
      </div>
    </FloatingPaneWindow>
  );
}

function MediaSlot({
  label,
  hint,
  url,
  busy,
  onPick,
  onClear,
}: {
  label: string;
  hint: string;
  url?: string | null;
  busy: boolean;
  onPick: () => void;
  onClear: () => void;
}) {
  return (
    <div className="rounded-lg border border-zinc-200 bg-white p-2">
      <div className="flex items-center justify-between gap-1">
        <span className="text-[10px] font-medium text-zinc-600">{label}</span>
        {url ? (
          <button
            type="button"
            onClick={onClear}
            className="rounded p-0.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
            title={`Remove ${label.toLowerCase()}`}
          >
            <Trash2 className="size-3" />
          </button>
        ) : null}
      </div>
      <button
        type="button"
        disabled={busy}
        onClick={onPick}
        className="mt-1.5 flex h-16 w-full items-center justify-center overflow-hidden rounded-md border border-dashed border-zinc-200 bg-zinc-50 text-zinc-400 hover:border-zinc-300 hover:bg-zinc-100 disabled:opacity-60"
      >
        {busy ? (
          <Loader2 className="size-4 animate-spin" />
        ) : url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={url} alt="" className="h-full w-full object-cover" />
        ) : (
          <span className="inline-flex flex-col items-center gap-0.5 text-[9px]">
            <ImagePlus className="size-3.5" />
            Upload
          </span>
        )}
      </button>
      <p className="mt-1 text-[9px] leading-snug text-zinc-400">{hint}</p>
    </div>
  );
}
