import { BarChart3, Download, Eye, Table2 } from "lucide-react";

import { exportKindTone } from "@/lib/export-kind-tones";
import { visualKindLabel } from "@/lib/exports-library-nav";

export type VisualsExportCard = {
  id: string;
  projectId: string;
  projectName: string;
  tabId: string;
  blockId?: string;
  title: string;
  updatedAt?: string | null;
  metadata?: Record<string, unknown>;
};

function formatWhen(value?: string | null): string | null {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function visualToneKind(metadata?: Record<string, unknown>) {
  const kind = String(metadata?.kind || "").toLowerCase();
  const viz = String(metadata?.viz || "").toLowerCase();
  if (kind === "table" || viz === "table") return "table" as const;
  if (kind === "stats") return "figure" as const;
  return "chart" as const;
}

export function VisualsExportCards({
  assets,
  onPreview,
  onExport,
}: {
  assets: VisualsExportCard[];
  onPreview: (asset: VisualsExportCard) => void;
  onExport: (asset: VisualsExportCard) => void;
}) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {assets.map((asset) => {
        const kind = visualToneKind(asset.metadata);
        const tone = exportKindTone(kind);
        const label = visualKindLabel(asset.metadata);
        const when = formatWhen(asset.updatedAt);
        const Icon = kind === "table" ? Table2 : BarChart3;
        return (
          <article
            key={asset.id}
            className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm"
          >
            <button
              type="button"
              onClick={() => onPreview(asset)}
              className="group relative block aspect-video w-full overflow-hidden bg-zinc-950 text-left"
              aria-label={`Preview ${asset.title}`}
            >
              <div
                className={`absolute inset-[8%] rounded-md border ${tone.well} ${tone.swatch}`}
              >
                <div className="flex h-full flex-col justify-between px-3 py-4">
                  <span className="line-clamp-2 text-[13px] font-semibold text-zinc-800">
                    {asset.title}
                  </span>
                  <span
                    className={`flex items-center gap-1.5 text-[10px] font-medium ${tone.icon}`}
                  >
                    <Icon className="size-3" />
                    {label}
                  </span>
                </div>
              </div>
              <span className="absolute inset-0 flex items-center justify-center bg-black/0 opacity-0 transition group-hover:bg-black/35 group-hover:opacity-100">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-[11px] font-semibold text-zinc-900 shadow">
                  <Eye className="size-3" />
                  Preview
                </span>
              </span>
            </button>
            <div className="px-3 py-3">
              <h3 className="truncate text-[13px] font-semibold text-zinc-900">
                {asset.title}
              </h3>
              <p className="mt-0.5 truncate text-[11px] text-zinc-500">
                {label} · {asset.projectName}
                {when ? ` · ${when}` : ""}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => onPreview(asset)}
                  className="inline-flex items-center gap-1.5 rounded border border-zinc-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50"
                >
                  <Eye className="size-3" />
                  Preview
                </button>
                <button
                  type="button"
                  onClick={() => onExport(asset)}
                  className="inline-flex items-center gap-1.5 rounded border border-zinc-900 bg-zinc-900 px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-zinc-800"
                >
                  <Download className="size-3" />
                  Export
                </button>
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}
