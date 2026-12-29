"use client";

import { useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ExternalLink, X } from "lucide-react";

import { RasterLegendEditor } from "@/components/workspace/RasterLegendEditor";
import { LAYER_DETAILS_TABS } from "@/lib/catalog-editor-tabs";

type Field = {
  name: string;
  alias: string;
  type: string;
  description?: string;
};

/** Show catalog and sample types as String, Number, Date, or Boolean. */
function displayFieldType(raw: string | undefined): string {
  const low = (raw || "")
    .trim()
    .toLowerCase()
    .replace(/^esrifieldtype/, "");
  if (!low) return "—";
  if (
    /int|double|single|float|decimal|number|numeric|real|oid/.test(low)
  ) {
    return "Number";
  }
  if (low.includes("date") || low.includes("time")) return "Date";
  if (low.includes("bool")) return "Boolean";
  if (low.includes("string") || low.includes("text") || low.includes("char")) {
    return "String";
  }
  return raw!.trim().charAt(0).toUpperCase() + raw!.trim().slice(1);
}

export type PublicInspect = {
  id: string;
  layerId: string;
  displayTitle: string;
  originalTitle: string | null;
  description: string | null;
  dimension: string | null;
  publisher: string | null;
  webPage: string | null;
  license?: string | null;
  datasetVersion?: string | null;
  citationTitle?: string | null;
  citationYear?: string | null;
  citationAccessed?: string | null;
  citationNote?: string | null;
  fields: Field[];
  studyBoundary: boolean;
  accessKind: string;
  featureCount?: number;
  apiServiceUrl?: string | null;
  dateDownloaded?: string | null;
  dataLastUpdated?: string | null;
  coverageKind?: string | null;
  rasterRows?: { Property?: string; Value?: string }[];
  /** Catalog visibility. Absent when the layer has no catalog source. */
  visibility?: "public" | "private" | string | null;
  /** Catalog folder path, when the source is filed. */
  folderName?: string | null;
};

type DetailsPane = "details" | "fields";

export function SourceInspectPopup({
  data,
  onClose,
  footer = null,
  busy = false,
  onEdit,
  projectId = null,
  projectLayerId = null,
}: {
  data: PublicInspect;
  onClose: () => void;
  footer?: ReactNode;
  busy?: boolean;
  /** When set, dataset and field descriptions can be typed in this pane. */
  onEdit?: (next: PublicInspect) => void;
  /** Project layer that opened Metadata. Catalog inspect omits these. */
  projectId?: string | null;
  projectLayerId?: string | null;
}) {
  const [pane, setPane] = useState<DetailsPane>("details");
  const raster = data.coverageKind === "raster";
  const fieldCount = data.fields?.length ?? 0;
  const entries =
    typeof data.featureCount === "number" ? data.featureCount : null;
  const accessUrl = data.webPage || data.apiServiceUrl || null;
  const upstreamUrl = data.apiServiceUrl || data.webPage || null;
  const publishedRaw =
    data.dataLastUpdated?.trim() || data.dateDownloaded?.trim() || "";
  let publishedLabel = "";
  if (publishedRaw) {
    const d = new Date(publishedRaw);
    publishedLabel = !Number.isNaN(d.getTime())
      ? d.toLocaleDateString(undefined, {
          year: "numeric",
          month: "short",
          day: "numeric",
        })
      : publishedRaw;
  }

  if (typeof document === "undefined") return null;

  return createPortal(
    <div className="fixed inset-0 z-[400] flex items-center justify-center p-4 sm:p-6">
      <button
        type="button"
        aria-label="Close"
        className="absolute inset-0 bg-zinc-900/45 backdrop-blur-[1px]"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        className="relative flex h-[min(92vh,800px)] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-2xl"
      >
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-zinc-100 px-5 py-4">
          <div className="min-w-0 flex-1">
            {onEdit && data.visibility === "private" ? (
              <input
                value={data.displayTitle}
                aria-label="Dataset title"
                onChange={(e) =>
                  onEdit({ ...data, displayTitle: e.target.value })
                }
                className="w-full truncate rounded-md bg-transparent text-base font-semibold text-zinc-950 outline-none focus:bg-zinc-50"
              />
            ) : (
              <h2 className="truncate text-base font-semibold text-zinc-950">
                {data.displayTitle}
              </h2>
            )}
            {data.visibility === "public" || data.visibility === "private" ? (
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium text-zinc-600">
                  {data.visibility === "private" ? "Private" : "Public"}
                </span>
                <span className="text-[10px] text-zinc-500">
                  {data.folderName?.trim() || "No Folder"}
                </span>
              </div>
            ) : null}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {upstreamUrl ? (
              <a
                href={upstreamUrl}
                target="_blank"
                rel="noreferrer"
                title="Open upstream"
                aria-label="Open upstream"
                className="inline-flex items-center justify-center rounded-md border border-zinc-200 p-1.5 text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
              >
                <ExternalLink className="size-3.5" />
              </a>
            ) : (
              <span
                title="No upstream link"
                className="inline-flex items-center justify-center rounded-md border border-zinc-100 p-1.5 text-zinc-300"
              >
                <ExternalLink className="size-3.5" />
              </span>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-zinc-200 p-1.5 text-zinc-600 hover:bg-zinc-50"
              aria-label="Close"
            >
              <X className="size-3.5" />
            </button>
          </div>
        </header>

        <div className="no-scrollbar flex shrink-0 gap-0 overflow-x-auto border-b border-zinc-200 px-2 sm:px-4">
          {LAYER_DETAILS_TABS.map((t) => {
            const Icon = t.Icon;
            const active = pane === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setPane(t.id)}
                className={`inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3.5 py-2.5 text-xs font-medium transition-colors ${
                  active
                    ? "border-[var(--accent)] text-[var(--accent)]"
                    : "border-transparent text-zinc-500 hover:text-zinc-800"
                }`}
              >
                <Icon className="size-3.5" strokeWidth={1.75} aria-hidden />
                {raster && t.id === "fields" ? "Legend" : t.label}
              </button>
            );
          })}
        </div>

        <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-5 py-4 text-xs">
          {pane === "details" ? (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-2">
                <StatCard
                  label={raster ? "Kind" : "Fields"}
                  value={raster ? "Raster" : String(fieldCount)}
                />
                <StatCard
                  label={raster ? "Grid" : "Entries"}
                  value={
                    raster
                      ? "Coverage"
                      : entries != null
                        ? entries.toLocaleString()
                        : "—"
                  }
                />
                <StatCard
                  label="Access"
                  value={(data.accessKind || "—").toUpperCase()}
                />
              </div>

              {data.publisher || data.citationTitle || data.citationNote || data.webPage ? (
                <div>
                  <p className="mb-1 text-[10px] font-medium tracking-wide text-zinc-400 uppercase">
                    Citation
                  </p>
                  <p className="text-zinc-800">
                    {[
                      data.citationTitle && data.citationTitle !== data.displayTitle
                        ? data.citationTitle
                        : null,
                      data.publisher,
                      data.datasetVersion || data.citationYear,
                    ]
                      .filter(Boolean)
                      .join(" · ") || "Source"}
                  </p>
                  {data.webPage ? (
                    <a
                      href={data.webPage}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-0.5 block truncate text-[var(--accent)] underline"
                    >
                      {data.webPage}
                    </a>
                  ) : null}
                  {data.citationAccessed ? (
                    <p className="mt-0.5 text-zinc-500">Accessed {data.citationAccessed}</p>
                  ) : null}
                  {data.license ? (
                    <p className="mt-0.5 text-zinc-500">{data.license}</p>
                  ) : null}
                  {data.citationNote ? (
                    <p className="mt-0.5 text-zinc-500">{data.citationNote}</p>
                  ) : null}
                </div>
              ) : null}

              {publishedLabel ? (
                <p>
                  <span className="text-zinc-400">Published · </span>
                  <span className="text-zinc-800">{publishedLabel}</span>
                </p>
              ) : null}

              <div>
                <p className="mb-1 text-[10px] font-medium tracking-wide text-zinc-400 uppercase">
                  Dataset Description
                </p>
                {onEdit ? (
                  <textarea
                    value={data.description || ""}
                    placeholder="No Description Yet"
                    rows={4}
                    onChange={(e) =>
                      onEdit({ ...data, description: e.target.value })
                    }
                    className="w-full resize-y rounded-md border border-zinc-200 bg-white px-2.5 py-2 text-xs leading-relaxed text-zinc-800 outline-none placeholder:text-zinc-400 focus:border-zinc-400"
                  />
                ) : data.description ? (
                  <p className="leading-relaxed text-zinc-600">
                    {data.description}
                  </p>
                ) : (
                  <p className="text-zinc-400">No Description Yet</p>
                )}
              </div>

              {accessUrl ? (
                <div>
                  <p className="mb-1 text-[10px] font-medium tracking-wide text-zinc-400 uppercase">
                    Access page
                  </p>
                  <div className="flex items-start gap-2">
                    <a
                      href={accessUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="min-w-0 flex-1 break-all text-sky-700 hover:underline"
                    >
                      {accessUrl}
                    </a>
                    <a
                      href={accessUrl}
                      target="_blank"
                      rel="noreferrer"
                      title="Open access page in new tab"
                      aria-label="Open access page in new tab"
                      className="inline-flex size-7 shrink-0 items-center justify-center rounded-md border border-zinc-200 text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
                    >
                      <ExternalLink className="size-3.5" strokeWidth={1.75} />
                    </a>
                  </div>
                </div>
              ) : (
                <p className="text-zinc-400">No access page linked.</p>
              )}
            </div>
          ) : (
            <div>
              {raster ? (
                <>
                  <RasterLegendEditor
                    sourceId={data.id}
                    projectId={projectId}
                    projectLayerId={projectLayerId}
                  />
                  {(data.rasterRows || []).length > 0 ? (
                    <details className="mt-4">
                      <summary className="cursor-pointer text-[11px] font-medium text-zinc-500">
                        Grid Stats
                      </summary>
                      <div className="mt-2 overflow-hidden rounded-md border border-zinc-200">
                        <table className="w-full text-left text-[11px]">
                          <tbody>
                            {(data.rasterRows || []).map((row, index) => (
                              <tr
                                key={`${row.Property || index}`}
                                className="border-t border-zinc-100 first:border-t-0"
                              >
                                <td className="px-2.5 py-1.5 font-medium text-zinc-800">
                                  {row.Property || ""}
                                </td>
                                <td className="px-2.5 py-1.5 text-zinc-700">
                                  {row.Value || "—"}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </details>
                  ) : null}
                </>
              ) : (
              <>
              <p className="mb-1.5 font-medium text-zinc-800">
                Fields{fieldCount ? ` · ${fieldCount}` : ""}
              </p>
              {fieldCount === 0 ? (
                <p className="text-zinc-400">No Field Descriptions Yet</p>
              ) : (
                <ul className="divide-y divide-zinc-100">
                  {data.fields.map((f) => {
                    const alias =
                      f.alias && f.alias !== f.name ? f.alias : null;
                    return (
                      <li key={f.name} className="py-3">
                        <div className="flex items-baseline justify-between gap-3">
                          <p className="min-w-0 truncate text-[12px]">
                            <span className="font-medium text-zinc-900">
                              {alias || f.name}
                            </span>
                            {alias ? (
                              <span className="ml-2 font-mono text-[10px] text-zinc-400">
                                {f.name}
                              </span>
                            ) : null}
                          </p>
                          <span className="shrink-0 text-[10px] font-medium text-zinc-500">
                            {displayFieldType(f.type)}
                          </span>
                        </div>
                        {onEdit ? (
                          <textarea
                            value={f.description || ""}
                            placeholder="No Description Yet"
                            aria-label={`${f.name} description`}
                            rows={2}
                            onChange={(e) => {
                              const description = e.target.value;
                              onEdit({
                                ...data,
                                fields: data.fields.map((field) =>
                                  field.name === f.name
                                    ? { ...field, description }
                                    : field,
                                ),
                              });
                            }}
                            className="mt-1.5 w-full resize-y rounded-md bg-zinc-50 px-2 py-1.5 text-[12px] leading-relaxed text-zinc-800 outline-none placeholder:text-zinc-400 focus:bg-white focus:ring-1 focus:ring-zinc-200"
                          />
                        ) : (
                          <p className="mt-1.5 whitespace-pre-wrap text-[12px] leading-relaxed text-zinc-600">
                            {f.description?.trim() || (
                              <span className="text-zinc-400">
                                No Description Yet
                              </span>
                            )}
                          </p>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
              </>
              )}
            </div>
          )}
        </div>

        {footer ? (
          <footer className="flex shrink-0 items-center justify-between gap-2 border-t border-zinc-100 px-5 py-3">
            <div className="min-w-0">{footer}</div>
            {busy ? (
              <span className="text-[10px] text-zinc-400">Working…</span>
            ) : null}
          </footer>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2.5">
      <p className="text-[10px] font-medium tracking-wide text-zinc-400 uppercase">
        {label}
      </p>
      <p className="mt-0.5 text-sm font-semibold text-zinc-900">{value}</p>
    </div>
  );
}
