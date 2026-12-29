"use client";

import { type ReactNode } from "react";

import type { DesignMapChromeBlock } from "@/lib/design-document";
import {
  type CreditsOptions,
  type LegendOptions,
  type NorthOptions,
  type ScaleOptions,
  type ChromeHAlign,
  type ChromeVAlign,
  mapChromeLabel,
  variantsFor,
} from "@/lib/design-map-chrome";
import { DESIGN_FONTS } from "@/lib/design-style";
import type { MapBlock } from "@/lib/workspace-board";
import { stackFromMap } from "@/lib/workspace-actions";
import { NorthArrowGlyph } from "@/components/workspace/design/NorthArrowGlyph";
import {
  DesignInspectorShell,
  type DesignInspectorMode,
} from "@/components/workspace/design/DesignInspectorShell";

type Props = {
  block: DesignMapChromeBlock;
  embedMaps: MapBlock[];
  onChange: (patch: Partial<DesignMapChromeBlock>) => void;
  onChangeOptions: (options: Record<string, unknown>) => void;
  /** When switching legend to Individual — spawn one chrome per stack layer. */
  onExpandIndividualLegends?: () => void;
  onClose: () => void;
  mode: DesignInspectorMode;
  onModeChange: (mode: DesignInspectorMode) => void;
};

export function MapChromeInspector({
  block,
  embedMaps,
  onChange,
  onChangeOptions,
  onExpandIndividualLegends,
  onClose,
  mode,
  onModeChange,
}: Props) {
  const variants = variantsFor(block.chrome);
  const opts = block.chromeOptions || {};

  function patchOpts(patch: Record<string, unknown>) {
    onChangeOptions({ ...opts, ...patch });
  }

  return (
    <DesignInspectorShell
      title={mapChromeLabel(block.chrome)}
      mode={mode}
      onModeChange={onModeChange}
      onClose={onClose}
    >
      <div className="space-y-3">
        <Row label="Map">
          <select
            value={block.mapBlockId}
            onChange={(e) => onChange({ mapBlockId: e.target.value })}
            className="w-32 rounded border-0 bg-zinc-100/80 px-1.5 py-1 text-[10.5px] outline-none"
          >
            {embedMaps.map((m) => (
              <option key={m.id} value={m.id}>
                {m.title}
              </option>
            ))}
          </select>
        </Row>

        {block.chrome === "north-arrow" ? (
          <div className="space-y-1.5">
            <p className="text-[10.5px] text-zinc-500">Variant</p>
            <div className="grid grid-cols-4 gap-1.5">
              {variants.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  title={v.label}
                  onClick={() => onChange({ variant: v.id })}
                  className={`flex h-14 flex-col items-center justify-center rounded-md border px-1 ${
                    (block.variant || "classic") === v.id ||
                    (block.variant === "compass" && v.id === "rose") ||
                    (block.variant === "minimal" && v.id === "fine") ||
                    (block.variant === "ornate" && v.id === "classic")
                      ? "border-[var(--accent)] bg-[var(--accent-soft)]"
                      : "border-zinc-200 bg-zinc-50 hover:border-zinc-300"
                  }`}
                >
                  <div className="h-9 w-7">
                    <NorthArrowGlyph variant={v.id} />
                  </div>
                  <span className="mt-0.5 text-[8px] text-zinc-500">{v.label}</span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <Row label="Variant">
            <select
              value={block.variant}
              onChange={(e) => onChange({ variant: e.target.value })}
              className="w-32 rounded border-0 bg-zinc-100/80 px-1.5 py-1 text-[10.5px] outline-none"
            >
              {variants.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>
          </Row>
        )}

        <LayoutOptionsForm
          opts={opts}
          patch={patchOpts}
          defaultTransparent={block.chrome !== "legend"}
        />

        <div className="border-t border-zinc-100 pt-2">
          {block.chrome === "legend" ? (
            <LegendOptionsForm
              opts={opts as Partial<LegendOptions>}
              patch={patchOpts}
              embedMaps={embedMaps}
              mapBlockId={block.mapBlockId}
              onExpandIndividualLegends={onExpandIndividualLegends}
            />
          ) : null}
          {block.chrome === "scale-bar" ? (
            <ScaleOptionsForm opts={opts as Partial<ScaleOptions>} patch={patchOpts} />
          ) : null}
          {block.chrome === "north-arrow" ? (
            <NorthOptionsForm opts={opts as Partial<NorthOptions>} patch={patchOpts} />
          ) : null}
          {block.chrome === "credits" ? (
            <CreditsOptionsForm opts={opts as Partial<CreditsOptions>} patch={patchOpts} />
          ) : null}
        </div>
      </div>
    </DesignInspectorShell>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-[10.5px] text-zinc-500">{label}</span>
      {children}
    </div>
  );
}

function LayoutOptionsForm({
  opts,
  patch,
  defaultTransparent = true,
}: {
  opts: Record<string, unknown>;
  patch: (p: Record<string, unknown>) => void;
  defaultTransparent?: boolean;
}) {
  return (
    <div className="space-y-2 border-t border-zinc-100 pt-2">
      <p className="text-[10px] font-medium tracking-wide text-zinc-400 uppercase">
        Layout
      </p>
      <Row label="Horizontal">
        <select
          value={(opts.alignment as string) || "left"}
          onChange={(e) =>
            patch({ alignment: e.target.value as ChromeHAlign })
          }
          className="w-32 rounded border-0 bg-zinc-100/80 px-1.5 py-1 text-[10.5px] outline-none"
        >
          <option value="left">Left</option>
          <option value="center">Center</option>
          <option value="right">Right</option>
        </select>
      </Row>
      <Row label="Vertical">
        <select
          value={(opts.verticalAlign as string) || "bottom"}
          onChange={(e) =>
            patch({ verticalAlign: e.target.value as ChromeVAlign })
          }
          className="w-32 rounded border-0 bg-zinc-100/80 px-1.5 py-1 text-[10.5px] outline-none"
        >
          <option value="top">Top</option>
          <option value="middle">Middle</option>
          <option value="bottom">Bottom</option>
        </select>
      </Row>
      <Row label="Transparent">
        <input
          type="checkbox"
          className="accent-check"
          checked={
            typeof opts.transparent === "boolean"
              ? opts.transparent
              : defaultTransparent
          }
          onChange={(e) => patch({ transparent: e.target.checked })}
        />
      </Row>
    </div>
  );
}

function LegendOptionsForm({
  opts,
  patch,
  embedMaps,
  mapBlockId,
  onExpandIndividualLegends,
}: {
  opts: Partial<LegendOptions>;
  patch: (p: Partial<LegendOptions>) => void;
  embedMaps: MapBlock[];
  mapBlockId: string;
  onExpandIndividualLegends?: () => void;
}) {
  const map =
    embedMaps.find((m) => m.id === mapBlockId) || embedMaps[0] || null;
  const layers = map
    ? stackFromMap(map).map((s) => ({
        id: s.projectLayerId,
        title: s.title || s.projectLayerId,
      }))
    : [];
  const scope = opts.legendScope === "layer" ? "layer" : "combined";
  const overrides = opts.layerTitleOverrides || {};

  return (
    <div className="space-y-2">
      <Row label="Layers">
        <select
          value={scope}
          onChange={(e) => {
            const next = e.target.value as "combined" | "layer";
            if (next === "layer") {
              if (onExpandIndividualLegends) {
                onExpandIndividualLegends();
                return;
              }
              patch({
                legendScope: "layer",
                layerId: opts.layerId || layers[0]?.id || "",
              });
              return;
            }
            patch({ legendScope: "combined" });
          }}
          className="w-32 rounded border-0 bg-zinc-100/80 px-1.5 py-1 text-[10.5px] outline-none"
        >
          <option value="combined">Combined</option>
          <option value="layer">Individual</option>
        </select>
      </Row>
      {scope === "layer" ? (
        <Row label="Layer">
          <select
            value={opts.layerId || layers[0]?.id || ""}
            onChange={(e) => patch({ layerId: e.target.value })}
            className="w-32 rounded border-0 bg-zinc-100/80 px-1.5 py-1 text-[10.5px] outline-none"
          >
            {layers.map((l) => (
              <option key={l.id} value={l.id}>
                {l.title}
              </option>
            ))}
          </select>
        </Row>
      ) : (
        <Row label="Layer Titles">
          <input
            type="checkbox"
            className="accent-check"
            checked={opts.showLayerTitles !== false}
            onChange={(e) => patch({ showLayerTitles: e.target.checked })}
          />
        </Row>
      )}
      {layers.length > 0 ? (
        <div className="space-y-1 rounded bg-zinc-50/80 px-1.5 py-1.5">
          <p className="text-[8px] font-medium tracking-wide text-zinc-400 uppercase">
            Custom layer labels
          </p>
          {layers.map((l) => (
            <label key={l.id} className="block space-y-0.5">
              <span className="truncate text-[9px] text-zinc-500">{l.title}</span>
              <input
                value={overrides[l.id] ?? ""}
                placeholder={l.title}
                onChange={(e) =>
                  patch({
                    layerTitleOverrides: {
                      ...overrides,
                      [l.id]: e.target.value,
                    },
                  })
                }
                className="w-full rounded border-0 bg-white px-1.5 py-1 text-[10.5px] outline-none ring-1 ring-zinc-200/80"
              />
            </label>
          ))}
        </div>
      ) : null}
      <Row label="Show Title">
        <input
          type="checkbox"
          className="accent-check"
          checked={opts.showTitle === true}
          onChange={(e) => patch({ showTitle: e.target.checked })}
        />
      </Row>
      {opts.showTitle === true ? (
        <Row label="Title">
          <input
            value={opts.title ?? "Legend"}
            onChange={(e) => patch({ title: e.target.value })}
            className="w-32 rounded border-0 bg-zinc-100/80 px-1.5 py-1 text-[10.5px] outline-none"
          />
        </Row>
      ) : null}
      <Row label="Content Size">
        <input
          type="number"
          min={8}
          max={28}
          value={opts.contentSize ?? 11}
          onChange={(e) =>
            patch({ contentSize: Number(e.target.value) || 8 })
          }
          onBlur={(e) =>
            patch({
              contentSize: Math.min(
                28,
                Math.max(8, Number(e.target.value) || 11),
              ),
            })
          }
          className="w-16 rounded border-0 bg-zinc-100/80 px-1.5 py-1 text-[10.5px] outline-none"
        />
      </Row>
      <Row label="Bivariate Matrix">
        <input
          type="checkbox"
          className="accent-check"
          checked={opts.preferBivariate ?? true}
          onChange={(e) => patch({ preferBivariate: e.target.checked })}
        />
      </Row>
      <Row label="Show Axes">
        <input
          type="checkbox"
          className="accent-check"
          checked={opts.showAxes ?? true}
          onChange={(e) => patch({ showAxes: e.target.checked })}
        />
      </Row>
      <Row label="Show Low">
        <input
          type="checkbox"
          className="accent-check"
          checked={opts.showLowHigh ?? true}
          onChange={(e) => patch({ showLowHigh: e.target.checked })}
        />
      </Row>
      <Row label="Cell Size">
        <input
          type="number"
          min={8}
          max={72}
          value={opts.cellSize ?? 14}
          onChange={(e) => patch({ cellSize: Number(e.target.value) || 8 })}
          onBlur={(e) =>
            patch({
              cellSize: Math.min(
                72,
                Math.max(8, Number(e.target.value) || 14),
              ),
            })
          }
          className="w-16 rounded border-0 bg-zinc-100/80 px-1.5 py-1 text-[10.5px] outline-none"
        />
      </Row>
      <Row label="Labels Only On Export">
        <input
          type="checkbox"
          className="accent-check"
          checked={opts.labelsOnlyExport ?? false}
          onChange={(e) => patch({ labelsOnlyExport: e.target.checked })}
        />
      </Row>
    </div>
  );
}

function ScaleOptionsForm({
  opts,
  patch,
}: {
  opts: Partial<ScaleOptions>;
  patch: (p: Partial<ScaleOptions>) => void;
}) {
  return (
    <Row label="Units">
      <select
        value={opts.units ?? "auto"}
        onChange={(e) =>
          patch({ units: e.target.value as ScaleOptions["units"] })
        }
        className="w-32 rounded border-0 bg-zinc-100/80 px-1.5 py-1 text-[10.5px] outline-none"
      >
        <option value="auto">Auto</option>
        <option value="miles">Miles</option>
        <option value="kilometers">Kilometers</option>
        <option value="meters">Meters</option>
      </select>
    </Row>
  );
}

function NorthOptionsForm({
  opts,
  patch,
}: {
  opts: Partial<NorthOptions>;
  patch: (p: Partial<NorthOptions>) => void;
}) {
  return (
    <Row label="Size">
      <input
        type="number"
        min={24}
        max={96}
        value={opts.size ?? 44}
        onChange={(e) => patch({ size: Number(e.target.value) || 44 })}
        className="w-16 rounded border-0 bg-zinc-100/80 px-1.5 py-1 text-[10.5px] outline-none"
      />
    </Row>
  );
}

function CreditsOptionsForm({
  opts,
  patch,
}: {
  opts: Partial<CreditsOptions>;
  patch: (p: Partial<CreditsOptions>) => void;
}) {
  return (
    <div className="space-y-2">
      <textarea
        value={opts.text ?? "© OpenFreeMap · © OpenStreetMap"}
        onChange={(e) => patch({ text: e.target.value })}
        rows={2}
        className="w-full resize-none rounded border-0 bg-zinc-100/80 px-1.5 py-1 text-[10.5px] outline-none"
      />
      <Row label="Font">
        <select
          value={opts.fontFamily ?? "serif"}
          onChange={(e) => patch({ fontFamily: e.target.value })}
          className="w-32 rounded border-0 bg-zinc-100/80 px-1.5 py-1 text-[10.5px] outline-none"
        >
          {DESIGN_FONTS.map((f) => (
            <option key={f.id} value={f.id}>
              {f.label}
            </option>
          ))}
        </select>
      </Row>
      <Row label="Size">
        <input
          type="number"
          min={6}
          max={48}
          step={1}
          value={opts.fontSize ?? 8}
          onChange={(e) => {
            const n = Number(e.target.value);
            if (!Number.isFinite(n)) return;
            patch({ fontSize: Math.min(48, Math.max(6, n)) });
          }}
          className="w-16 rounded border-0 bg-zinc-100/80 px-1.5 py-1 text-[10.5px] outline-none"
        />
      </Row>
      <Row label="Color">
        <input
          type="color"
          value={opts.color ?? "#3f3f46"}
          onChange={(e) => patch({ color: e.target.value })}
          className="size-5 cursor-pointer rounded border border-zinc-200"
        />
      </Row>
      <div className="flex items-center gap-3">
        <label className="inline-flex items-center gap-1 text-[10.5px] text-zinc-600">
          <input
            type="checkbox"
            className="accent-check"
            checked={opts.italic ?? false}
            onChange={(e) => patch({ italic: e.target.checked })}
          />
          Italic
        </label>
        <label className="inline-flex items-center gap-1 text-[10.5px] text-zinc-600">
          <input
            type="checkbox"
            className="accent-check"
            checked={opts.bold ?? false}
            onChange={(e) => patch({ bold: e.target.checked })}
          />
          Bold
        </label>
      </div>
    </div>
  );
}
