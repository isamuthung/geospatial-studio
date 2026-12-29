"use client";

import {
  defaultImmersiveConfig,
  IMMERSIVE_LAYOUTS,
  IMMERSIVE_NAVS,
  type StorymapBlock,
  type StorymapEmbedKind,
  type StorymapEmbedRef,
  type StorymapImmersiveConfig,
} from "@/lib/storymap-document";
import type { MapBlock } from "@/lib/workspace-board";
import {
  ImmersiveLayoutThumb,
  LayoutLegend,
} from "@/components/workspace/design/storymap/StorymapLayoutWireframes";

export function ImmersiveSetupPanel({
  block,
  onPatch,
  onOpenPicker,
  activeSlideId,
  onSelectSlide,
  onStartMapAdjust,
  embedMaps = [],
}: {
  block: StorymapBlock;
  onPatch: (p: Partial<StorymapBlock>) => void;
  onOpenPicker: (
    kinds: StorymapEmbedKind[],
    opts?: { slideId?: string; swipeSide?: "left" | "right" },
  ) => void;
  activeSlideId?: string | null;
  onSelectSlide?: (id: string) => void;
  onStartMapAdjust?: () => void;
  embedMaps?: MapBlock[];
}) {
  const immersive: StorymapImmersiveConfig =
    block.immersive ||
    defaultImmersiveConfig(block.kind) || {
      layout: "dock-left",
      nav: "dots",
      panelSize: "medium",
    };

  function patchImmersive(patch: Partial<StorymapImmersiveConfig>) {
    onPatch({ immersive: { ...immersive, ...patch } });
  }

  return (
    <div className="space-y-4">
      <div>
        <p className="text-[9.5px] font-semibold text-teal-800/60 uppercase">
          1 · Layout
        </p>
        <p className="mt-0.5 mb-2 text-[10px] leading-snug text-zinc-500">
          Where the story text sits relative to the map.
        </p>
        <div className="grid grid-cols-2 gap-1.5">
          {IMMERSIVE_LAYOUTS.map((opt) => {
            const on = immersive.layout === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                title={opt.hint}
                onClick={() => patchImmersive({ layout: opt.id })}
                className={`rounded-md border p-1.5 text-left ${
                  on
                    ? "border-teal-600 bg-teal-50/80 ring-1 ring-teal-500"
                    : "border-zinc-200 bg-white hover:border-teal-300"
                }`}
              >
                <ImmersiveLayoutThumb layout={opt.id} />
                <span className="mt-1 block text-[10px] font-medium text-zinc-700">
                  {opt.label}
                </span>
              </button>
            );
          })}
        </div>
        <LayoutLegend />
        {(immersive.layout === "dock-left" ||
          immersive.layout === "dock-right" ||
          immersive.layout.startsWith("float")) && (
          <div className="mt-2 flex gap-1">
            {(["narrow", "medium", "wide"] as const).map((size) => (
              <button
                key={size}
                type="button"
                onClick={() => patchImmersive({ panelSize: size })}
                className={`flex-1 rounded border px-1 py-1 text-[9.5px] capitalize ${
                  immersive.panelSize === size
                    ? "border-teal-600 bg-teal-50 text-teal-900"
                    : "border-zinc-200 text-zinc-600 hover:bg-teal-50/50"
                }`}
              >
                {size}
              </button>
            ))}
          </div>
        )}
      </div>

      <div>
        <p className="text-[9.5px] font-semibold text-teal-800/60 uppercase">
          2 · Move through
        </p>
        <p className="mt-0.5 mb-2 text-[10px] leading-snug text-zinc-500">
          How readers advance between stops.
        </p>
        <div className="grid grid-cols-2 gap-1.5">
          {IMMERSIVE_NAVS.map((opt) => {
            const on = immersive.nav === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                title={opt.hint}
                onClick={() => patchImmersive({ nav: opt.id })}
                className={`rounded-md border px-2 py-1.5 text-left ${
                  on
                    ? "border-teal-600 bg-teal-50/80 ring-1 ring-teal-500"
                    : "border-zinc-200 bg-white hover:border-teal-300"
                }`}
              >
                <span className="block text-[10.5px] font-medium text-zinc-800">
                  {opt.label}
                </span>
                <span className="block text-[9.5px] leading-snug text-zinc-500">
                  {opt.hint}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <p className="text-[9.5px] font-semibold text-teal-800/60 uppercase">
          3 · Maps
        </p>
        <p className="mt-0.5 mb-2 text-[10px] leading-snug text-zinc-500">
          One shared map pans smoothly between slide views. Or give a slide its
          own map to hard-cut.
        </p>
        <button
          type="button"
          className="w-full rounded-md border border-dashed border-teal-300 bg-white py-2 text-[10.5px] font-medium text-teal-900 hover:bg-teal-50"
          onClick={() => onOpenPicker(["map"])}
        >
          {block.embedRef
            ? `Shared map: ${
                block.embedRef.title ||
                embedMaps.find((m) => m.id === block.embedRef!.blockId)
                  ?.title ||
                block.embedRef.blockId.slice(0, 8)
              }`
            : "Search from Exports"}
        </button>
      </div>

      <div className="space-y-2">
        <p className="text-[9.5px] font-semibold text-teal-800/60 uppercase">
          4 · Slides
        </p>
        {(block.slides || []).map((s, i) => {
          const inherits = !s.embedRef || s.embedRef.kind !== "map";
          const mapLabel = inherits
            ? "Shared map"
            : s.embedRef?.title ||
              embedMaps.find((m) => m.id === s.embedRef!.blockId)?.title ||
              "Slide map";
          const active = activeSlideId === s.id;
          return (
            <div
              key={s.id}
              className={`rounded border p-2 ${
                active
                  ? "border-teal-400 bg-teal-50/70 ring-1 ring-teal-300"
                  : "border-teal-100 bg-white"
              }`}
            >
              <button
                type="button"
                className="mb-1 text-[9px] font-semibold tracking-wide text-teal-800/70 uppercase"
                onClick={() => onSelectSlide?.(s.id)}
              >
                Slide {i + 1}
                {active ? " · editing" : ""}
              </button>
              <input
                value={s.title}
                onChange={(e) =>
                  onPatch({
                    slides: block.slides!.map((x) =>
                      x.id === s.id ? { ...x, title: e.target.value } : x,
                    ),
                  })
                }
                onFocus={() => onSelectSlide?.(s.id)}
                className="mb-1 w-full rounded bg-teal-50/50 px-1.5 py-1 text-[10.5px] outline-none"
                placeholder={`Slide ${i + 1} title`}
              />
              <textarea
                value={s.body}
                rows={2}
                onChange={(e) =>
                  onPatch({
                    slides: block.slides!.map((x) =>
                      x.id === s.id ? { ...x, body: e.target.value } : x,
                    ),
                  })
                }
                onFocus={() => onSelectSlide?.(s.id)}
                className="w-full resize-none rounded bg-teal-50/50 px-1.5 py-1 text-[10.5px] outline-none"
              />
              <div className="mt-1.5 flex flex-wrap gap-1">
                <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[9.5px] text-zinc-600">
                  {mapLabel}
                  {s.camera ? " · view set" : ""}
                </span>
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1">
                {!inherits ? (
                  <button
                    type="button"
                    className="rounded border border-teal-200 px-1.5 py-0.5 text-[10px] text-teal-800 hover:bg-teal-50"
                    onClick={() => {
                      onSelectSlide?.(s.id);
                      onPatch({
                        slides: block.slides!.map((x) =>
                          x.id === s.id ? { ...x, embedRef: null } : x,
                        ),
                      });
                    }}
                  >
                    Use shared map
                  </button>
                ) : null}
                <button
                  type="button"
                  className="rounded border border-teal-200 px-1.5 py-0.5 text-[10px] text-teal-800 hover:bg-teal-50"
                  onClick={() => {
                    onSelectSlide?.(s.id);
                    onOpenPicker(["map"], { slideId: s.id });
                  }}
                >
                  {inherits ? "Different map…" : "Change map…"}
                </button>
                <button
                  type="button"
                  className="rounded border border-teal-200 px-1.5 py-0.5 text-[10px] text-teal-800 hover:bg-teal-50"
                  onClick={() => {
                    onSelectSlide?.(s.id);
                    onStartMapAdjust?.();
                  }}
                >
                  Set view (Q)
                </button>
                {s.camera ? (
                  <button
                    type="button"
                    className="rounded border border-zinc-200 px-1.5 py-0.5 text-[10px] text-zinc-600 hover:bg-zinc-50"
                    onClick={() =>
                      onPatch({
                        slides: block.slides!.map((x) =>
                          x.id === s.id ? { ...x, camera: null } : x,
                        ),
                      })
                    }
                  >
                    Clear view
                  </button>
                ) : null}
              </div>
            </div>
          );
        })}
        <button
          type="button"
          className="w-full rounded border border-dashed border-teal-300 py-1 text-[10px] text-teal-800"
          onClick={() =>
            onPatch({
              slides: [
                ...(block.slides || []),
                {
                  id: `ss-${Math.random().toString(36).slice(2, 8)}`,
                  title: `Slide ${(block.slides?.length || 0) + 1}`,
                  body: "",
                  embedRef: null,
                  camera: null,
                },
              ],
            })
          }
        >
          + Add slide
        </button>
      </div>
    </div>
  );
}

export function SwipeSetupPanel({
  block,
  onPatch,
  onOpenPicker,
  onStartMapAdjust,
  embedMaps = [],
}: {
  block: StorymapBlock;
  onPatch: (p: Partial<StorymapBlock>) => void;
  onOpenPicker: (
    kinds: StorymapEmbedKind[],
    opts?: { slideId?: string; swipeSide?: "left" | "right" },
  ) => void;
  onStartMapAdjust?: (side: "left" | "right") => void;
  embedMaps?: MapBlock[];
}) {
  const swipe = block.swipe || {
    left: null,
    right: null,
    labelLeft: "Before",
    labelRight: "After",
  };

  function mapLabel(ref: StorymapEmbedRef | null | undefined) {
    if (!ref) return "Search from Exports…";
    return (
      ref.title ||
      embedMaps.find((m) => m.id === ref.blockId)?.title ||
      ref.blockId.slice(0, 8)
    );
  }

  function selectedMap(ref: StorymapEmbedRef | null | undefined) {
    if (!ref || ref.kind !== "map") return null;
    return embedMaps.find((map) => map.id === ref.blockId) || null;
  }

  function patchSide(
    side: "left" | "right",
    ref: StorymapEmbedRef | null,
  ) {
    onPatch({ swipe: { ...swipe, [side]: ref } });
  }

  function toggleLayer(
    side: "left" | "right",
    projectLayerId: string,
    visible: boolean,
  ) {
    const ref = swipe[side];
    const map = selectedMap(ref);
    if (!ref || !map) return;
    const current =
      ref.visibleLayerIds ||
      (map.stack || [])
        .filter((entry) => entry.visible)
        .map((entry) => entry.projectLayerId);
    const next = visible
      ? Array.from(new Set([...current, projectLayerId]))
      : current.filter((id) => id !== projectLayerId);
    patchSide(side, { ...ref, visibleLayerIds: next });
  }
  return (
    <div className="space-y-3">
      <div>
        <p className="text-[9.5px] font-semibold text-teal-800/60 uppercase">
          1 · Compare maps
        </p>
        <p className="mt-0.5 mb-2 text-[10px] leading-snug text-zinc-500">
          Readers drag a slider to compare two maps or images.
        </p>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            className="rounded-md border border-dashed border-teal-300 bg-white py-2 text-[10.5px] text-teal-900 hover:bg-teal-50"
            onClick={() =>
              onOpenPicker(["map", "image"], { swipeSide: "left" })
            }
          >
            Left
            <span className="mt-0.5 block truncate text-[9.5px] text-zinc-500">
              {mapLabel(block.swipe?.left)}
            </span>
          </button>
          <button
            type="button"
            className="rounded-md border border-dashed border-teal-300 bg-white py-2 text-[10.5px] text-teal-900 hover:bg-teal-50"
            onClick={() =>
              onOpenPicker(["map", "image"], { swipeSide: "right" })
            }
          >
            Right
            <span className="mt-0.5 block truncate text-[9.5px] text-zinc-500">
              {mapLabel(block.swipe?.right)}
            </span>
          </button>
        </div>
        <div className="mt-1.5 grid grid-cols-2 gap-1.5">
          {(["left", "right"] as const).map((side) => {
            const isMap = swipe[side]?.kind === "map";
            return (
              <button
                key={`view-${side}`}
                type="button"
                disabled={!isMap}
                className="rounded-md border border-teal-200 bg-teal-50 px-2 py-1.5 text-[10px] font-medium text-teal-900 hover:bg-teal-100 disabled:cursor-not-allowed disabled:border-zinc-200 disabled:bg-zinc-50 disabled:text-zinc-400"
                onClick={() => onStartMapAdjust?.(side)}
              >
                Set {side} view (Q)
              </button>
            );
          })}
        </div>
        {swipe.left?.kind === "map" ? (
          <button
            type="button"
            className="mt-1.5 w-full rounded-md border border-teal-200 bg-teal-50 px-2 py-1.5 text-[10px] font-medium text-teal-900 hover:bg-teal-100"
            onClick={() => {
              const map = selectedMap(swipe.left);
              patchSide("right", {
                ...swipe.left!,
                visibleLayerIds: map
                  ? (map.stack || [])
                      .filter((entry) => entry.visible)
                      .map((entry) => entry.projectLayerId)
                  : swipe.left!.visibleLayerIds,
              });
            }}
          >
            Use left map on both sides, then choose visible layers
          </button>
        ) : null}
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        {(["left", "right"] as const).map((side) => {
          const ref = swipe[side];
          const map = selectedMap(ref);
          if (!map) {
            return (
              <div
                key={side}
                className="rounded-md border border-dashed border-zinc-200 bg-white/60 px-2 py-3 text-center text-[9.5px] text-zinc-400"
              >
                Choose a map to set {side} layers
              </div>
            );
          }
          const visibleIds =
            ref?.visibleLayerIds ||
            (map.stack || [])
              .filter((entry) => entry.visible)
              .map((entry) => entry.projectLayerId);
          return (
            <div
              key={side}
              className="rounded-md border border-teal-100 bg-white p-2"
            >
              <p className="mb-1.5 text-[9px] font-semibold tracking-wide text-teal-800/70 uppercase">
                {side} visible layers
              </p>
              <div className="no-scrollbar max-h-32 space-y-1 overflow-y-auto">
                {(map.stack || []).map((entry) => (
                  <label
                    key={entry.projectLayerId}
                    className="flex cursor-pointer items-start gap-1.5 text-[9.5px] leading-tight text-zinc-600"
                  >
                    <input
                      type="checkbox"
                      className="accent-check mt-0.5"
                      checked={visibleIds.includes(entry.projectLayerId)}
                      onChange={(event) =>
                        toggleLayer(
                          side,
                          entry.projectLayerId,
                          event.target.checked,
                        )
                      }
                    />
                    <span>{entry.title || entry.projectLayerId}</span>
                  </label>
                ))}
                {!map.stack?.length ? (
                  <p className="text-[9.5px] text-zinc-400">
                    This map has no layer stack.
                  </p>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        <label className="block space-y-1">
          <span className="text-[10px] text-zinc-500">Left label</span>
          <input
            value={block.swipe?.labelLeft || ""}
            onChange={(e) =>
              onPatch({
                swipe: {
                  left: block.swipe?.left || null,
                  right: block.swipe?.right || null,
                  labelLeft: e.target.value,
                  labelRight: block.swipe?.labelRight,
                },
              })
            }
            className="w-full rounded border-0 bg-white px-1.5 py-1 text-[10.5px] outline-none ring-1 ring-teal-100"
          />
        </label>
        <label className="block space-y-1">
          <span className="text-[10px] text-zinc-500">Right label</span>
          <input
            value={block.swipe?.labelRight || ""}
            onChange={(e) =>
              onPatch({
                swipe: {
                  left: block.swipe?.left || null,
                  right: block.swipe?.right || null,
                  labelLeft: block.swipe?.labelLeft,
                  labelRight: e.target.value,
                },
              })
            }
            className="w-full rounded border-0 bg-white px-1.5 py-1 text-[10.5px] outline-none ring-1 ring-teal-100"
          />
        </label>
      </div>
      <label className="block space-y-1">
        <span className="text-[10px] text-zinc-500">Title</span>
        <input
          value={block.title}
          onChange={(e) => onPatch({ title: e.target.value })}
          className="w-full rounded border-0 bg-white px-1.5 py-1 text-[10.5px] outline-none ring-1 ring-teal-100"
        />
      </label>
    </div>
  );
}
