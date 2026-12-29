"use client";

import { useRef, useState } from "react";
import { ExternalLink, Search, Upload, X } from "lucide-react";

import { saveProjectUpload } from "@/lib/project-uploads";
import type { StorymapMediaConfig } from "@/lib/storymap-document";

type StockImage = {
  id: string;
  title: string;
  url: string;
  thumbnail: string;
  creator: string;
  sourceUrl: string | null;
  license: "cc0" | "pdm";
  licenseUrl: string | null;
  attribution: string | null;
};

type Props = {
  open: boolean;
  onClose: () => void;
  value: StorymapMediaConfig | null | undefined;
  onChange: (media: StorymapMediaConfig | null) => void;
  projectId?: string;
  /** Dialog heading — defaults to Cover Image. */
  title?: string;
  /** Optional secondary action (e.g. board exports). */
  onSearchExports?: () => void;
  exportsLabel?: string;
};

export function StorymapCoverMediaDialog({
  open,
  onClose,
  value,
  onChange,
  projectId,
  title = "Cover Image",
  onSearchExports,
  exportsLabel = "Search from Exports",
}: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState<"upload" | "url" | "stock">("upload");
  const [urlDraft, setUrlDraft] = useState(value?.url || "");
  const [stockQuery, setStockQuery] = useState("");
  const [stockImages, setStockImages] = useState<StockImage[]>([]);
  const [stockLoading, setStockLoading] = useState(false);
  const [stockError, setStockError] = useState<string | null>(null);
  const [stockSearched, setStockSearched] = useState(false);

  if (!open) return null;

  async function onFile(file: File | null) {
    if (!file || !projectId) return;
    try {
      const entry = await saveProjectUpload({ projectId, file });
      onChange({
        source: "upload",
        fileId: entry.id,
        alt: file.name,
      });
      onClose();
    } catch {
      /* parent toasts if needed */
    }
  }

  async function searchStock() {
    const query = stockQuery.trim();
    if (!query) return;
    setStockLoading(true);
    setStockError(null);
    setStockSearched(true);
    try {
      const response = await fetch(
        `/api/stock-images?q=${encodeURIComponent(query)}`,
        { cache: "no-store" },
      );
      const payload = (await response.json()) as {
        images?: StockImage[];
        error?: string;
      };
      setStockImages(payload.images || []);
      if (!response.ok) {
        setStockError(payload.error || "Stock image search failed.");
      } else if (!(payload.images || []).length) {
        setStockError(null);
      }
    } catch {
      setStockImages([]);
      setStockError("Stock image search failed.");
    } finally {
      setStockLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/45 p-4">
      <div className="flex max-h-[85vh] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-teal-200/60 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-teal-100 bg-gradient-to-r from-teal-50 to-white px-4 py-3">
          <h2 className="text-sm font-semibold text-zinc-900">{title}</h2>
          <button
            type="button"
            className="rounded-md p-1 text-zinc-500 hover:bg-teal-50"
            onClick={onClose}
            aria-label="Close"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="flex gap-1 border-b border-zinc-100 px-3 pt-2">
          {(
            [
              ["upload", "Upload"],
              ["url", "URL"],
              ["stock", "Stock"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`rounded-t-md px-3 py-1.5 text-[11px] font-medium ${
                tab === id
                  ? "bg-teal-700 text-white"
                  : "text-zinc-600 hover:bg-teal-50"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto p-4">
          {tab === "upload" ? (
            <div className="space-y-3">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="flex w-full flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-teal-300 bg-teal-50/40 px-4 py-10 text-teal-800 hover:bg-teal-50"
              >
                <Upload className="size-7" strokeWidth={1.5} />
                <span className="text-sm font-medium">Upload image</span>
                <span className="text-[11px] text-teal-700/70">
                  JPG, PNG, WebP
                </span>
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => void onFile(e.target.files?.[0] || null)}
              />
              {!projectId ? (
                <p className="text-[11px] text-amber-700">
                  Project context required to store uploads.
                </p>
              ) : null}
            </div>
          ) : null}

          {tab === "url" ? (
            <div className="space-y-3">
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-zinc-600">
                  Image URL
                </span>
                <input
                  value={urlDraft}
                  onChange={(e) => setUrlDraft(e.target.value)}
                  placeholder="https://"
                  className="w-full rounded-md border border-teal-200 px-2 py-1.5 text-[12px] outline-none focus:border-teal-500"
                />
              </label>
              <button
                type="button"
                className="rounded-md bg-teal-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-teal-800"
                onClick={() => {
                  if (!urlDraft.trim()) return;
                  onChange({
                    source: "url",
                    url: urlDraft.trim(),
                    alt: "Cover image",
                  });
                  onClose();
                }}
              >
                Apply URL
              </button>
            </div>
          ) : null}

          {tab === "stock" ? (
            <div className="space-y-3">
              <form
                className="flex gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  void searchStock();
                }}
              >
                <div className="relative min-w-0 flex-1">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-zinc-400" />
                  <input
                    value={stockQuery}
                    onChange={(event) => setStockQuery(event.target.value)}
                    placeholder="Search public-domain images"
                    className="w-full rounded-md border border-zinc-200 py-1.5 pr-2 pl-8 text-[11px] outline-none focus:border-teal-500"
                  />
                </div>
                <button
                  type="submit"
                  disabled={!stockQuery.trim() || stockLoading}
                  className="rounded-md bg-teal-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  {stockLoading ? "Searching…" : "Search"}
                </button>
              </form>
              <div className="rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2 text-[10.5px] leading-relaxed text-zinc-600">
                Public-domain images from Openverse (CC0 / Public Domain Mark).
              </div>
              {stockError ? (
                <p className="text-[11px] text-red-600">{stockError}</p>
              ) : null}
              {!stockLoading &&
              stockSearched &&
              !stockImages.length &&
              !stockError ? (
                <p className="py-6 text-center text-[11px] text-zinc-400">
                  No public-domain images found for “{stockQuery.trim()}”.
                </p>
              ) : null}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {stockImages.map((image) => (
                  <button
                    key={image.id}
                    type="button"
                    onClick={() => {
                      onChange({
                        source: "stock",
                        stockId: image.id,
                        stockLabel: image.title,
                        stockCreator: image.creator,
                        stockSourceUrl: image.sourceUrl || undefined,
                        stockLicense: image.license,
                        stockLicenseUrl: image.licenseUrl || undefined,
                        stockAttribution: image.attribution || undefined,
                        alt: image.title,
                        url: image.url,
                      });
                      onClose();
                    }}
                    className="group overflow-hidden rounded-lg border border-zinc-200 text-left hover:border-teal-500"
                  >
                    {/* Openverse thumbnails are dynamic remote-provider URLs. */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={image.thumbnail}
                      alt=""
                      loading="lazy"
                      className="h-24 w-full bg-zinc-100 object-cover"
                    />
                    <div className="px-2 py-1.5">
                      <span className="block truncate text-[10.5px] font-medium text-zinc-700 group-hover:text-teal-800">
                        {image.title}
                      </span>
                      <span className="block truncate text-[9.5px] text-zinc-400">
                        {image.creator} · {image.license.toUpperCase()}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
              <a
                href="https://openverse.org/"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[10px] text-zinc-500 hover:text-teal-700"
              >
                Search powered by Openverse
                <ExternalLink className="size-3" />
              </a>
            </div>
          ) : null}
        </div>

        {onSearchExports ? (
          <div className="border-t border-zinc-100 px-4 py-2.5">
            <button
              type="button"
              className="w-full rounded-md border border-dashed border-teal-300 bg-white py-2 text-[11px] font-medium text-teal-900 hover:bg-teal-50"
              onClick={() => {
                onSearchExports();
                onClose();
              }}
            >
              {exportsLabel}
            </button>
          </div>
        ) : null}

        {value ? (
          <div className="flex items-center justify-between border-t border-zinc-100 px-4 py-2">
            <span className="truncate text-[10.5px] text-zinc-500">
              Current:{" "}
              {value.stockLabel ||
                value.alt ||
                value.source ||
                "image set"}
            </span>
            <button
              type="button"
              className="text-[11px] font-medium text-red-600 hover:underline"
              onClick={() => {
                onChange(null);
                onClose();
              }}
            >
              Remove
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
