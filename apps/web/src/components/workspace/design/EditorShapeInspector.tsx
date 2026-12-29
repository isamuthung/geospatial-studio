"use client";

import { ArrowDown, ArrowUp } from "lucide-react";

import {
  DesignInspectorShell,
  type DesignInspectorMode,
} from "@/components/workspace/design/DesignInspectorShell";
import type { DesignShapeBlock } from "@/lib/design-document";

type Props = {
  block: DesignShapeBlock;
  onChange: (patch: Partial<DesignShapeBlock>) => void;
  onClose: () => void;
  mode: DesignInspectorMode;
  onModeChange: (mode: DesignInspectorMode) => void;
  onMoveLayer: (dir: "up" | "down" | "front" | "back") => void;
};

/** Inspector for Editor shapes — fill, opacity, label, and stack order. */
export function EditorShapeInspector({
  block,
  onChange,
  onClose,
  mode,
  onModeChange,
  onMoveLayer,
}: Props) {
  const opacityPct = Math.round((block.opacity ?? 1) * 100);

  return (
    <DesignInspectorShell
      title="Shape Options"
      mode={mode}
      onModeChange={onModeChange}
      onClose={onClose}
    >
      <div className="space-y-3 text-[11px]">
        <label className="block space-y-1">
          <span className="text-[10px] font-medium text-zinc-500">Fill</span>
          <input
            type="color"
            value={block.fill || "#c4b5fd"}
            disabled={block.shape === "line"}
            onChange={(e) => onChange({ fill: e.target.value })}
            className="h-8 w-full cursor-pointer rounded border border-zinc-200 bg-white"
          />
        </label>
        <label className="block space-y-1">
          <span className="text-[10px] font-medium text-zinc-500">Stroke</span>
          <input
            type="color"
            value={block.stroke || "#7c6bc7"}
            onChange={(e) => onChange({ stroke: e.target.value })}
            className="h-8 w-full cursor-pointer rounded border border-zinc-200 bg-white"
          />
        </label>
        <label className="block space-y-1">
          <span className="text-[10px] font-medium text-zinc-500">
            Opacity · {opacityPct}%
          </span>
          <input
            type="range"
            min={5}
            max={100}
            value={opacityPct}
            onChange={(e) =>
              onChange({ opacity: Number(e.target.value) / 100 })
            }
            className="w-full"
          />
        </label>
        {block.shape === "rect" ? (
          <label className="block space-y-1">
            <span className="text-[10px] font-medium text-zinc-500">
              Corner radius
            </span>
            <input
              type="number"
              min={0}
              max={120}
              value={block.cornerRadius ?? 0}
              onChange={(e) =>
                onChange({ cornerRadius: Math.max(0, Number(e.target.value) || 0) })
              }
              className="w-full rounded-md border border-zinc-200 px-2 py-1.5"
            />
          </label>
        ) : null}
        {block.shape !== "line" ? (
          <>
            <label className="block space-y-1">
              <span className="text-[10px] font-medium text-zinc-500">
                Text in shape
              </span>
              <textarea
                rows={2}
                value={block.label || ""}
                onChange={(e) => onChange({ label: e.target.value })}
                placeholder="Optional label"
                className="w-full resize-none rounded-md border border-zinc-200 px-2 py-1.5"
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <span className="text-[10px] font-medium text-zinc-500">
                  Size
                </span>
                <input
                  type="number"
                  min={8}
                  max={72}
                  value={block.labelFontSize ?? 14}
                  onChange={(e) =>
                    onChange({
                      labelFontSize: Math.max(8, Number(e.target.value) || 14),
                    })
                  }
                  className="w-full rounded-md border border-zinc-200 px-2 py-1.5"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[10px] font-medium text-zinc-500">
                  Color
                </span>
                <input
                  type="color"
                  value={block.labelColor || "#18181b"}
                  onChange={(e) => onChange({ labelColor: e.target.value })}
                  className="h-8 w-full cursor-pointer rounded border border-zinc-200 bg-white"
                />
              </label>
            </div>
          </>
        ) : null}

        <div className="space-y-1.5 border-t border-zinc-100 pt-2">
          <p className="text-[10px] font-medium text-zinc-500">Layer order</p>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              className="inline-flex items-center justify-center gap-1 rounded-md border border-zinc-200 px-2 py-1.5 hover:bg-zinc-50"
              onClick={() => onMoveLayer("up")}
            >
              <ArrowUp className="size-3" strokeWidth={2} />
              Move Up
            </button>
            <button
              type="button"
              className="inline-flex items-center justify-center gap-1 rounded-md border border-zinc-200 px-2 py-1.5 hover:bg-zinc-50"
              onClick={() => onMoveLayer("down")}
            >
              <ArrowDown className="size-3" strokeWidth={2} />
              Move Down
            </button>
            <button
              type="button"
              className="rounded-md border border-zinc-200 px-2 py-1.5 hover:bg-zinc-50"
              onClick={() => onMoveLayer("front")}
            >
              Bring to Front
            </button>
            <button
              type="button"
              className="rounded-md border border-zinc-200 px-2 py-1.5 hover:bg-zinc-50"
              onClick={() => onMoveLayer("back")}
            >
              Send to Back
            </button>
          </div>
        </div>
      </div>
    </DesignInspectorShell>
  );
}
