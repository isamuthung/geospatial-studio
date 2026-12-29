"use client";

import { useEffect, useState, type ReactNode } from "react";
import {
  ExternalLink,
  Image as ImageIcon,
  ImageOff,
  Upload,
} from "lucide-react";

import {
  DesignInspectorShell,
  type DesignInspectorMode,
} from "@/components/workspace/design/DesignInspectorShell";
import type { DesignAssetEmbedBlock } from "@/lib/design-document";
import {
  listProjectUploads,
  PROJECT_UPLOADS_CHANGED,
  type ProjectUploadEntry,
} from "@/lib/project-uploads";

type Props = {
  block: DesignAssetEmbedBlock;
  projectId: string;
  onChange: (patch: Partial<DesignAssetEmbedBlock>) => void;
  onClose: () => void;
  mode: DesignInspectorMode;
  onModeChange: (mode: DesignInspectorMode) => void;
  /** Open the image-only (or project) upload dialog. */
  onOpenUpload?: () => void;
  /** Open an existing upload in its own tab (icon on each row). */
  onOpenUploadTab?: (entry: ProjectUploadEntry) => void;
  /** Editor / Frame — set image as full-page background. */
  onToggleBackground?: () => void;
  additionalControls?: ReactNode;
  /** Softer copy when used from Design Editor Media. */
  mediaMode?: boolean;
  layout?: "overlay" | "push";
  allowFloating?: boolean;
};

/** Inspector to bind a Design image embed to a project upload. */
export function ImageEmbedInspector({
  block,
  projectId,
  onChange,
  onClose,
  mode,
  onModeChange,
  onOpenUpload,
  onOpenUploadTab,
  onToggleBackground,
  additionalControls,
  mediaMode = false,
  layout = "overlay",
  allowFloating = true,
}: Props) {
  const [images, setImages] = useState<ProjectUploadEntry[]>([]);
  const asBackground = Boolean(block.asBackground);

  useEffect(() => {
    function refresh() {
      setImages(
        listProjectUploads(projectId).filter((e) => e.kind === "image"),
      );
    }
    refresh();
    const onChanged = (e: Event) => {
      const detail = (e as CustomEvent<{ projectId?: string }>).detail;
      if (!detail?.projectId || detail.projectId === projectId) refresh();
    };
    window.addEventListener(PROJECT_UPLOADS_CHANGED, onChanged);
    window.addEventListener("focus", refresh);
    return () => {
      window.removeEventListener(PROJECT_UPLOADS_CHANGED, onChanged);
      window.removeEventListener("focus", refresh);
    };
  }, [projectId]);

  function bindImage(img: ProjectUploadEntry) {
    onChange({
      uploadFileId: img.id,
      sourceBlockId: img.id,
      title: img.filename,
      placeholder: false,
      placeholderHint: undefined,
    });
  }

  function clearFromPage() {
    onChange({
      uploadFileId: null,
      sourceBlockId: "media-placeholder",
      placeholder: true,
      placeholderHint: mediaMode
        ? "Upload or pick an image"
        : "Click to add image",
      asBackground: false,
      locked: false,
      frameBeforeBackground: null,
    });
  }

  return (
    <DesignInspectorShell
      title={mediaMode ? "Media Options" : "Image Options"}
      mode={mode}
      onModeChange={onModeChange}
      onClose={onClose}
      layout={layout}
      allowFloating={allowFloating}
    >
      <div className="space-y-3 text-[11px]">
        {onToggleBackground ? (
          <button
            type="button"
            onClick={onToggleBackground}
            className={`flex w-full items-center justify-center rounded-md border px-2 py-1.5 text-[11px] font-medium ${
              asBackground
                ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                : "border-zinc-200 text-zinc-700 hover:bg-zinc-50"
            }`}
          >
            {asBackground ? "Clear Background" : "Set as Background"}
          </button>
        ) : null}

        {block.uploadFileId ? (
          <button
            type="button"
            onClick={clearFromPage}
            className="inline-flex w-full items-center justify-center gap-1 rounded-md border border-zinc-200 px-2 py-1.5 text-[11px] text-zinc-600 hover:bg-zinc-50"
            title="Remove from this page — file stays in Uploads"
          >
            <ImageOff className="size-3" strokeWidth={2} />
            Remove from page
          </button>
        ) : null}

        {!images.length ? (
          <div className="rounded-md border border-dashed border-zinc-200 bg-zinc-50/70 px-3 py-4 text-center">
            <ImageIcon
              className="mx-auto size-5 text-zinc-300"
              strokeWidth={1.5}
            />
            <p className="mt-2 text-[11px] font-medium text-zinc-700">
              Upload an image
            </p>
            <p className="mt-1 text-[10px] leading-relaxed text-zinc-500">
              {mediaMode
                ? "Images only (PNG, JPEG, WebP, GIF). The file stays in Uploads; this frame shows it so you can resize and layer."
                : "Use Upload, then pick it here. Charts and tables have their own Insert options."}
            </p>
            {onOpenUpload ? (
              <button
                type="button"
                onClick={onOpenUpload}
                className="btn-accent mt-3"
              >
                <Upload className="size-3" strokeWidth={2} />
                Upload image
              </button>
            ) : null}
          </div>
        ) : (
          <>
            <p className="text-[10px] font-medium text-zinc-500">
              Uploads · project images
            </p>
            <ul className="no-scrollbar max-h-64 space-y-1 overflow-y-auto">
              {images.map((img) => {
                const selected = block.uploadFileId === img.id;
                return (
                  <li key={img.id}>
                    <div
                      className={`flex items-center gap-1 rounded-md border px-1.5 py-1 ${
                        selected
                          ? "border-[var(--accent)] bg-[var(--accent-soft)]"
                          : "border-zinc-200 bg-white"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => bindImage(img)}
                        className="flex min-w-0 flex-1 items-center gap-2 rounded px-1 py-1 text-left hover:bg-white/60"
                        title="Place in this media frame"
                      >
                        <ImageIcon
                          className="size-3.5 shrink-0 text-zinc-400"
                          strokeWidth={1.75}
                        />
                        <span className="min-w-0 flex-1 truncate font-medium text-zinc-800">
                          {img.filename}
                        </span>
                      </button>
                      {onOpenUploadTab ? (
                        <button
                          type="button"
                          onClick={() => onOpenUploadTab(img)}
                          className="shrink-0 rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
                          title="Open in tab"
                          aria-label={`Open ${img.filename}`}
                        >
                          <ExternalLink
                            className="size-3.5"
                            strokeWidth={1.75}
                          />
                        </button>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
            {onOpenUpload ? (
              <button
                type="button"
                onClick={onOpenUpload}
                className="inline-flex items-center gap-1 text-[10px] font-medium text-[var(--accent)] hover:underline"
              >
                <Upload className="size-3" strokeWidth={2} />
                Upload another
              </button>
            ) : null}
          </>
        )}
        {additionalControls}
      </div>
    </DesignInspectorShell>
  );
}
