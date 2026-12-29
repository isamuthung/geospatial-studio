"use client";

import { useEffect, useState, type ReactNode } from "react";

import {
  DesignInspectorShell,
  type DesignInspectorMode,
} from "@/components/workspace/design/DesignInspectorShell";
import type {
  DesignShapeBlock,
  DesignShapeKind,
  DesignSlide,
  DesignSlideBanner,
  DesignSlideChromePatch,
  DesignSlideLogo,
  DesignSlideLogoCorner,
} from "@/lib/design-document";
import {
  listProjectUploads,
  PROJECT_UPLOADS_CHANGED,
  type ProjectUploadEntry,
} from "@/lib/project-uploads";

type Scope = "this" | "all";
type SlidePaneTab = "background" | "logo" | "banner" | "shapes";

type Props = {
  projectId: string;
  slide: DesignSlide | null;
  selectedShape: DesignShapeBlock | null;
  mode: DesignInspectorMode;
  onModeChange: (mode: DesignInspectorMode) => void;
  onClose: () => void;
  onApplyChrome: (patch: DesignSlideChromePatch, scope: Scope) => void;
  onPlaceShape: (shape: DesignShapeKind) => void;
  onChangeShape: (patch: Partial<DesignShapeBlock>) => void;
  onOpenUpload?: () => void;
};

const TABS: { id: SlidePaneTab; label: string }[] = [
  { id: "background", label: "Background" },
  { id: "logo", label: "Logo" },
  { id: "banner", label: "Banner" },
  { id: "shapes", label: "Shapes" },
];

const SHAPES: { id: DesignShapeKind; label: string }[] = [
  { id: "rect", label: "Rectangle" },
  { id: "ellipse", label: "Ellipse" },
  { id: "triangle", label: "Triangle" },
  { id: "line", label: "Line" },
];

const CORNERS: { id: DesignSlideLogoCorner; label: string }[] = [
  { id: "tl", label: "Top left" },
  { id: "tr", label: "Top right" },
  { id: "bl", label: "Bottom left" },
  { id: "br", label: "Bottom right" },
];

function Row({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="shrink-0 text-[10.5px] text-zinc-500">{label}</span>
      <div className="flex min-w-0 flex-1 justify-end">{children}</div>
    </div>
  );
}

function ScopeToggle({
  value,
  onChange,
}: {
  value: Scope;
  onChange: (v: Scope) => void;
}) {
  return (
    <div className="inline-flex rounded-md bg-zinc-100 p-0.5">
      {(
        [
          ["this", "This slide"],
          ["all", "All slides"],
        ] as const
      ).map(([id, label]) => (
        <button
          key={id}
          type="button"
          onClick={() => onChange(id)}
          className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
            value === id
              ? "bg-white text-zinc-900 shadow-sm"
              : "text-zinc-500 hover:text-zinc-700"
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function ImageSelect({
  images,
  value,
  onChange,
  emptyHint,
  onOpenUpload,
}: {
  images: ProjectUploadEntry[];
  value: string | null | undefined;
  onChange: (id: string | null) => void;
  emptyHint: string;
  onOpenUpload?: () => void;
}) {
  if (!images.length) {
    return (
      <div className="w-full rounded-md border border-dashed border-zinc-200 bg-zinc-50/70 px-2 py-2 text-center">
        <p className="text-[10px] text-zinc-500">{emptyHint}</p>
        {onOpenUpload ? (
          <button
            type="button"
            onClick={onOpenUpload}
            className="mt-1.5 text-[10px] font-medium text-[var(--accent)] hover:underline"
          >
            Open upload
          </button>
        ) : null}
      </div>
    );
  }
  return (
    <select
      value={value || ""}
      onChange={(e) => onChange(e.target.value || null)}
      className="w-full max-w-[160px] rounded border-0 bg-zinc-100/80 px-1.5 py-1 text-[10.5px] outline-none"
    >
      <option value="">None</option>
      {images.map((img) => (
        <option key={img.id} value={img.id}>
          {img.filename}
        </option>
      ))}
    </select>
  );
}

export function SlideDesignPane({
  projectId,
  slide,
  selectedShape,
  mode,
  onModeChange,
  onClose,
  onApplyChrome,
  onPlaceShape,
  onChangeShape,
  onOpenUpload,
}: Props) {
  const [scope, setScope] = useState<Scope>("this");
  const [paneTab, setPaneTab] = useState<SlidePaneTab>("background");
  const [images, setImages] = useState<ProjectUploadEntry[]>([]);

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

  useEffect(() => {
    if (selectedShape) {
      const id = window.setTimeout(() => setPaneTab("shapes"), 0);
      return () => window.clearTimeout(id);
    }
  }, [selectedShape?.id]);

  const logo = slide?.logo ?? null;
  const banner = slide?.banner ?? null;

  function patchLogo(next: Partial<DesignSlideLogo> | null) {
    if (next === null) {
      onApplyChrome({ logo: null }, scope);
      return;
    }
    const base: DesignSlideLogo = logo || {
      uploadFileId: images[0]?.id || "",
      corner: "tr",
      margin: 16,
      width: 72,
      opacity: 1,
    };
    if (!base.uploadFileId && next.uploadFileId === undefined) return;
    onApplyChrome({ logo: { ...base, ...next } }, scope);
  }

  function patchBanner(next: Partial<DesignSlideBanner> | null) {
    if (next === null) {
      onApplyChrome({ banner: null }, scope);
      return;
    }
    const base: DesignSlideBanner = banner || {
      position: "top",
      height: 48,
      color: "#7c6bc7",
      uploadFileId: null,
      opacity: 1,
    };
    onApplyChrome({ banner: { ...base, ...next } }, scope);
  }

  return (
    <DesignInspectorShell
      title="Slide Design"
      mode={mode}
      onModeChange={onModeChange}
      onClose={onClose}
    >
      <div className="space-y-3 text-[11px]">
        <Row label="Apply to">
          <ScopeToggle value={scope} onChange={setScope} />
        </Row>

        <div className="flex gap-0.5 rounded-md bg-zinc-100 p-0.5">
          {TABS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              onClick={() => setPaneTab(id)}
              className={`min-w-0 flex-1 truncate rounded px-1 py-1.5 text-[10px] font-medium ${
                paneTab === id
                  ? "bg-white text-zinc-900 shadow-sm"
                  : "text-zinc-500 hover:text-zinc-700"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {paneTab === "background" ? (
          <div className="space-y-3">
            <Row label="Color">
              <div className="flex items-center gap-1.5">
                <input
                  type="color"
                  value={slide?.backgroundColor || "#ffffff"}
                  onChange={(e) =>
                    onApplyChrome({ backgroundColor: e.target.value }, scope)
                  }
                  className="size-5 cursor-pointer rounded border border-zinc-200"
                />
                <button
                  type="button"
                  className="text-[10px] text-zinc-400 hover:text-zinc-700"
                  onClick={() =>
                    onApplyChrome({ backgroundColor: null }, scope)
                  }
                >
                  Clear
                </button>
              </div>
            </Row>
            <div className="space-y-1.5">
              <span className="text-[10.5px] text-zinc-500">Image</span>
              <ImageSelect
                images={images}
                value={slide?.backgroundImage}
                onChange={(id) =>
                  onApplyChrome({ backgroundImage: id }, scope)
                }
                emptyHint="Upload an image to use as a slide background."
                onOpenUpload={onOpenUpload}
              />
            </div>
            {slide?.backgroundImage ? (
              <button
                type="button"
                className="text-[10px] text-zinc-400 hover:text-zinc-700"
                onClick={() => onApplyChrome({ backgroundImage: null }, scope)}
              >
                Remove background image
              </button>
            ) : null}
          </div>
        ) : null}

        {paneTab === "logo" ? (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <span className="text-[10.5px] text-zinc-500">Image</span>
              <ImageSelect
                images={images}
                value={logo?.uploadFileId}
                onChange={(id) => {
                  if (!id) patchLogo(null);
                  else patchLogo({ uploadFileId: id });
                }}
                emptyHint="Upload a logo image first."
                onOpenUpload={onOpenUpload}
              />
            </div>
            {logo ? (
              <>
                <Row label="Corner">
                  <select
                    value={logo.corner}
                    onChange={(e) =>
                      patchLogo({
                        corner: e.target.value as DesignSlideLogoCorner,
                      })
                    }
                    className="w-28 rounded border-0 bg-zinc-100/80 px-1.5 py-1 text-[10.5px] outline-none"
                  >
                    {CORNERS.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </Row>
                <Row label="Margin">
                  <input
                    type="number"
                    min={0}
                    max={120}
                    value={logo.margin}
                    onChange={(e) =>
                      patchLogo({ margin: Number(e.target.value) || 0 })
                    }
                    className="w-16 rounded border-0 bg-zinc-100/80 px-1.5 py-0.5 text-right text-[10.5px]"
                  />
                </Row>
                <Row label="Width">
                  <input
                    type="number"
                    min={24}
                    max={320}
                    value={logo.width}
                    onChange={(e) =>
                      patchLogo({ width: Number(e.target.value) || 24 })
                    }
                    className="w-16 rounded border-0 bg-zinc-100/80 px-1.5 py-0.5 text-right text-[10.5px]"
                  />
                </Row>
                <Row label="Opacity">
                  <input
                    type="range"
                    min={0.1}
                    max={1}
                    step={0.05}
                    value={logo.opacity ?? 1}
                    onChange={(e) =>
                      patchLogo({ opacity: Number(e.target.value) })
                    }
                    className="accent-range w-24"
                  />
                </Row>
                <button
                  type="button"
                  className="text-[10px] text-rose-500 hover:underline"
                  onClick={() => patchLogo(null)}
                >
                  Remove logo
                </button>
              </>
            ) : null}
          </div>
        ) : null}

        {paneTab === "banner" ? (
          <div className="space-y-3">
            <Row label="Enable">
              <button
                type="button"
                className="rounded-md bg-zinc-100 px-2 py-1 text-[10px] font-medium text-zinc-700 hover:bg-zinc-200"
                onClick={() =>
                  banner
                    ? patchBanner(null)
                    : patchBanner({
                        position: "top",
                        height: 48,
                        color: "#7c6bc7",
                      })
                }
              >
                {banner ? "Remove" : "Add banner"}
              </button>
            </Row>
            {banner ? (
              <>
                <Row label="Position">
                  <select
                    value={banner.position}
                    onChange={(e) =>
                      patchBanner({
                        position: e.target.value as "top" | "bottom",
                      })
                    }
                    className="w-24 rounded border-0 bg-zinc-100/80 px-1.5 py-1 text-[10.5px] outline-none"
                  >
                    <option value="top">Top</option>
                    <option value="bottom">Bottom</option>
                  </select>
                </Row>
                <Row label="Height">
                  <input
                    type="number"
                    min={16}
                    max={200}
                    value={banner.height}
                    onChange={(e) =>
                      patchBanner({ height: Number(e.target.value) || 16 })
                    }
                    className="w-16 rounded border-0 bg-zinc-100/80 px-1.5 py-0.5 text-right text-[10.5px]"
                  />
                </Row>
                <Row label="Color">
                  <input
                    type="color"
                    value={banner.color || "#7c6bc7"}
                    onChange={(e) => patchBanner({ color: e.target.value })}
                    className="size-5 cursor-pointer rounded border border-zinc-200"
                  />
                </Row>
                <div className="space-y-1.5">
                  <span className="text-[10.5px] text-zinc-500">Image</span>
                  <ImageSelect
                    images={images}
                    value={banner.uploadFileId}
                    onChange={(id) => patchBanner({ uploadFileId: id })}
                    emptyHint="Optional banner image."
                    onOpenUpload={onOpenUpload}
                  />
                </div>
                <Row label="Opacity">
                  <input
                    type="range"
                    min={0.1}
                    max={1}
                    step={0.05}
                    value={banner.opacity ?? 1}
                    onChange={(e) =>
                      patchBanner({ opacity: Number(e.target.value) })
                    }
                    className="accent-range w-24"
                  />
                </Row>
              </>
            ) : null}
          </div>
        ) : null}

        {paneTab === "shapes" ? (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-1">
              {SHAPES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => onPlaceShape(s.id)}
                  className="rounded-md border border-zinc-200 bg-white px-2 py-1.5 text-[10.5px] font-medium text-zinc-700 hover:border-[var(--accent)]/40 hover:bg-[var(--accent-soft)]/40"
                >
                  {s.label}
                </button>
              ))}
            </div>
            <p className="text-[10px] leading-relaxed text-zinc-400">
              Click a shape, then drag on the slide to place it.
            </p>

            {selectedShape ? (
              <div className="space-y-2 rounded-md border border-zinc-100 bg-zinc-50/60 p-2">
                <p className="text-[9px] font-semibold tracking-wide text-zinc-400 uppercase">
                  Selected shape
                </p>
                <Row label="Fill">
                  <input
                    type="color"
                    value={selectedShape.fill || "#c4b5fd"}
                    disabled={selectedShape.shape === "line"}
                    onChange={(e) => onChangeShape({ fill: e.target.value })}
                    className="size-5 cursor-pointer rounded border border-zinc-200 disabled:opacity-40"
                  />
                </Row>
                <Row label="Stroke">
                  <input
                    type="color"
                    value={selectedShape.stroke || "#7c6bc7"}
                    onChange={(e) => onChangeShape({ stroke: e.target.value })}
                    className="size-5 cursor-pointer rounded border border-zinc-200"
                  />
                </Row>
                <Row label="Stroke W">
                  <input
                    type="number"
                    min={0}
                    max={24}
                    step={0.5}
                    value={selectedShape.strokeWidth ?? 1.5}
                    onChange={(e) =>
                      onChangeShape({
                        strokeWidth: Number(e.target.value) || 0,
                      })
                    }
                    className="w-14 rounded border-0 bg-white px-1.5 py-0.5 text-right text-[10.5px]"
                  />
                </Row>
                {selectedShape.shape === "rect" ? (
                  <Row label="Radius">
                    <input
                      type="number"
                      min={0}
                      max={80}
                      value={selectedShape.cornerRadius ?? 0}
                      onChange={(e) =>
                        onChangeShape({
                          cornerRadius: Number(e.target.value) || 0,
                        })
                      }
                      className="w-14 rounded border-0 bg-white px-1.5 py-0.5 text-right text-[10.5px]"
                    />
                  </Row>
                ) : null}
                <Row label="Opacity">
                  <input
                    type="range"
                    min={0.1}
                    max={1}
                    step={0.05}
                    value={selectedShape.opacity ?? 1}
                    onChange={(e) =>
                      onChangeShape({ opacity: Number(e.target.value) })
                    }
                    className="accent-range w-24"
                  />
                </Row>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </DesignInspectorShell>
  );
}
