import { Pencil, Presentation } from "lucide-react";

import { exportKindTone } from "@/lib/export-kind-tones";

export type PresentationExportCard = {
  id: string;
  projectId: string;
  projectName: string;
  tabId: string;
  title: string;
  updatedAt?: string | null;
  metadata?: Record<string, unknown>;
};

function slideCount(meta?: Record<string, unknown>): number | null {
  const n = meta?.slideCount;
  if (typeof n === "number" && Number.isFinite(n) && n > 0) return n;
  return null;
}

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

export function PresentationExportCards({
  assets,
  onPresent,
  onEdit,
}: {
  assets: PresentationExportCard[];
  onPresent: (asset: PresentationExportCard) => void;
  onEdit: (asset: PresentationExportCard) => void;
}) {
  const tone = exportKindTone("presentation");
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {assets.map((asset) => {
        const slides = slideCount(asset.metadata);
        const when = formatWhen(asset.updatedAt);
        return (
          <article
            key={asset.id}
            className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm"
          >
            <button
              type="button"
              onClick={() => onPresent(asset)}
              className="group relative block aspect-video w-full overflow-hidden bg-zinc-950 text-left"
              aria-label={`Present ${asset.title}`}
            >
              <div
                className={`absolute inset-[8%] rounded-md border ${tone.well} ${tone.swatch}`}
              >
                <div className="absolute inset-x-0 top-0 h-1.5 bg-pink-200/80" />
                <div className="flex h-full flex-col justify-between px-3 py-4">
                  <span className="line-clamp-2 text-[13px] font-semibold text-zinc-800">
                    {asset.title}
                  </span>
                  <span className="flex items-center gap-1.5 text-[10px] font-medium text-pink-600">
                    <Presentation className="size-3" />
                    16:9
                    {slides != null ? ` · ${slides} slides` : null}
                  </span>
                </div>
              </div>
              <span className="absolute inset-0 flex items-center justify-center bg-black/0 opacity-0 transition group-hover:bg-black/35 group-hover:opacity-100">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-[11px] font-semibold text-zinc-900 shadow">
                  <Presentation className="size-3" />
                  Present
                </span>
              </span>
            </button>
            <div className="px-3 py-3">
              <h3 className="truncate text-[13px] font-semibold text-zinc-900">
                {asset.title}
              </h3>
              <p className="mt-0.5 truncate text-[11px] text-zinc-500">
                {asset.projectName}
                {when ? ` · ${when}` : ""}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => onPresent(asset)}
                  className="inline-flex items-center gap-1.5 rounded border border-zinc-900 bg-zinc-900 px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-zinc-800"
                >
                  <Presentation className="size-3" />
                  Present
                </button>
                <button
                  type="button"
                  onClick={() => onEdit(asset)}
                  className="inline-flex items-center gap-1.5 rounded border border-zinc-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50"
                >
                  <Pencil className="size-3" />
                  Edit
                </button>
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}
