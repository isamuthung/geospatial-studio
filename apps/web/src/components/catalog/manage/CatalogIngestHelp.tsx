"use client";

import { X } from "lucide-react";

/** How Adding Data Works — compact Info panel. */
export function CatalogIngestHelp({ onClose }: { onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6">
      <button
        type="button"
        aria-label="Close"
        className="absolute inset-0 bg-zinc-900/30 backdrop-blur-[1px]"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        className="relative w-full max-w-lg overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-xl"
      >
        <header className="flex items-start justify-between gap-3 border-b border-zinc-100 px-4 py-3">
          <div>
            <p className="text-[10px] font-medium tracking-[0.14em] text-zinc-400 uppercase">
              Catalog
            </p>
            <h2 className="text-base font-semibold text-zinc-950">
              How Adding Data Works
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-zinc-200 p-1.5 text-zinc-600 hover:bg-zinc-50"
            aria-label="Close"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </header>
        <div className="space-y-3 px-4 py-3 text-xs text-zinc-600">
          <ol className="list-decimal space-y-2 pl-4">
            <li>
              <strong className="text-zinc-900">Add A Source</strong>: drop a
              file, or paste a link to an ArcGIS feature layer.
            </li>
            <li>
              <strong className="text-zinc-900">It Loads In The Background</strong>:
              the data is copied into your own database. You can keep working,
              or cancel the load.
            </li>
            <li>
              <strong className="text-zinc-900">It Is Ready To Use</strong>: the
              source shows a feature count and appears in Add Layer and New
              Project.
            </li>
            <li>
              <strong className="text-zinc-900">Projects Keep Their Own Copy</strong>:
              adding a source to a project cuts it to the study area. The
              source in the Catalog does not change.
            </li>
          </ol>
        </div>
      </div>
    </div>
  );
}
