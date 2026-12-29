"use client";

import { useMemo, useState } from "react";

import { ConditionBuilder } from "@/components/workspace/ConditionBuilder";
import {
  DesignInspectorShell,
  type DesignInspectorMode,
} from "@/components/workspace/design/DesignInspectorShell";
import type { DesignAssetEmbedBlock } from "@/lib/design-document";
import {
  figureLookFromBlock,
  type FigureAggregation,
  type FigureDerive,
} from "@/lib/design-figure";
import { fieldLabel } from "@/lib/field-labels";
import { suggestExcludeValues } from "@/lib/layer-symbology";
import { toNumber } from "@/lib/chart-model";
import {
  emptyCondition,
  inferFieldsFromGeoJson,
  type FeatureCollection,
} from "@/lib/layer-filter";

export type FigureLayerOption = {
  id: string;
  title: string;
  fields: string[];
  fieldAliases?: Record<string, string> | null;
};

type Props = {
  block: DesignAssetEmbedBlock;
  onChange: (patch: Partial<DesignAssetEmbedBlock>) => void;
  onClose: () => void;
  mode: DesignInspectorMode;
  onModeChange: (mode: DesignInspectorMode) => void;
  layers?: FigureLayerOption[];
  geojsonByLayer?: Record<string, FeatureCollection | undefined>;
  useFieldAlias?: boolean;
  /**
   * Product name in the inspector chrome.
   * Frame/Presentation → "Figure"; Docs/Storymap → "Dynamic Text".
   */
  productLabel?: "Figure" | "Dynamic Text";
  layout?: "overlay" | "push";
  allowFloating?: boolean;
};

type FigurePaneTab = "setup" | "customize";

/** Inspector for Figure / data-driven Dynamic Text embeds (stats). */
export function FigureEmbedInspector({
  block,
  onChange,
  onClose,
  mode,
  onModeChange,
  layers = [],
  geojsonByLayer = {},
  useFieldAlias = true,
  productLabel = "Figure",
  layout = "overlay",
  allowFloating = true,
}: Props) {
  const [paneTab, setPaneTab] = useState<FigurePaneTab>("setup");
  const [excludeDraft, setExcludeDraft] = useState("");
  const look = figureLookFromBlock(block);
  const figureMode = block.figureMode || "static";
  const derive: FigureDerive = block.figureDerive || {
    kind: "extreme",
    which: "max",
    valueField: "",
    displayField: null,
    condition: emptyCondition(),
  };

  const activeLayer =
    layers.find((l) => l.id === derive.projectLayerId) || layers[0] || null;

  const fields = useMemo(() => {
    if (!activeLayer) return [];
    const fromGeo = inferFieldsFromGeoJson(
      geojsonByLayer[activeLayer.id],
    );
    return fromGeo.length ? fromGeo : activeLayer.fields;
  }, [activeLayer, geojsonByLayer]);

  const numericFields = useMemo(() => {
    const fc = activeLayer ? geojsonByLayer[activeLayer.id] : null;
    if (!fc?.features?.length) return fields;
    return fields.filter((f) =>
      fc.features.some((feat) =>
        Number.isFinite(
          Number((feat.properties as Record<string, unknown> | null)?.[f]),
        ),
      ),
    );
  }, [fields, activeLayer, geojsonByLayer]);

  function labelFor(name: string) {
    return fieldLabel(name, activeLayer?.fieldAliases, {
      useAlias: useFieldAlias,
    });
  }

  function patchDerive(patch: Partial<FigureDerive>) {
    onChange({
      figureMode: "derived",
      figureDerive: { ...derive, ...patch },
    });
  }

  const excludeValues = (derive.excludeValues || []).filter((n) =>
    Number.isFinite(n),
  );

  function commitExcludes(next: number[]) {
    patchDerive({
      excludeValues: [...new Set(next.filter((n) => Number.isFinite(n)))].sort(
        (a, b) => a - b,
      ),
    });
  }

  function addExcludeValue() {
    const n = Number(excludeDraft.trim());
    if (!Number.isFinite(n)) return;
    if (excludeValues.includes(n)) {
      setExcludeDraft("");
      return;
    }
    commitExcludes([...excludeValues, n]);
    setExcludeDraft("");
  }

  function suggestExcludes() {
    const field = derive.valueField || "";
    const fc = activeLayer ? geojsonByLayer[activeLayer.id] : null;
    const sample: number[] = [];
    for (const feat of (fc?.features || []).slice(0, 4000)) {
      const props = (feat.properties || {}) as Record<string, unknown>;
      const n = field ? toNumber(props[field]) : null;
      if (n != null) sample.push(n);
    }
    const suggested = suggestExcludeValues(sample);
    if (!suggested.length) return;
    commitExcludes([...excludeValues, ...suggested]);
  }

  const excludeChips = (
    <div className="space-y-1 rounded-md border border-zinc-200 bg-white px-2 py-1.5">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <p className="text-[10px] font-medium tracking-wide text-zinc-500 uppercase">
          Exclude values
        </p>
        <button
          type="button"
          className="text-[10px] font-medium text-[var(--accent)] hover:underline"
          onClick={suggestExcludes}
        >
          Suggest outliers
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-1">
        <button
          type="button"
          onClick={() =>
            patchDerive({ excludeBlank: !derive.excludeBlank })
          }
          className={`inline-flex items-center gap-0.5 rounded-full border px-1.5 py-0.5 text-[10px] ${
            derive.excludeBlank
              ? "border-amber-300 bg-amber-50 text-amber-900"
              : "border-dashed border-zinc-300 text-zinc-500"
          }`}
        >
          blank
          {derive.excludeBlank ? " ×" : " +"}
        </button>
        {excludeValues.map((v) => (
          <button
            key={`ex-${v}`}
            type="button"
            onClick={() =>
              commitExcludes(excludeValues.filter((x) => x !== v))
            }
            className="inline-flex items-center gap-0.5 rounded-full border border-zinc-200 px-1.5 py-0.5 text-[10px] tabular-nums text-zinc-700 hover:border-red-200 hover:text-red-700"
          >
            {v}
            <span aria-hidden>×</span>
          </button>
        ))}
        <input
          type="number"
          value={excludeDraft}
          onChange={(e) => setExcludeDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addExcludeValue();
            }
          }}
          placeholder="−999"
          className="w-[4.5rem] rounded border border-zinc-200 px-1 py-0.5 text-[10px] tabular-nums"
          aria-label="Add exclude value"
        />
        <button
          type="button"
          className="rounded border border-zinc-200 px-1.5 py-0.5 text-[10px] font-medium text-zinc-600"
          onClick={addExcludeValue}
        >
          Add
        </button>
      </div>
    </div>
  );

  return (
    <DesignInspectorShell
      title={productLabel}
      mode={mode}
      onModeChange={onModeChange}
      onClose={onClose}
      layout={layout}
      allowFloating={allowFloating}
    >
      <div className="space-y-3 text-[11px]">
        <div className="flex gap-1 rounded-md bg-zinc-100 p-0.5">
          {(
            [
              ["setup", "Setup"],
              ["customize", "Customize"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setPaneTab(id)}
              className={`flex-1 rounded px-2 py-1.5 text-[10px] font-medium ${
                paneTab === id
                  ? "bg-white text-zinc-900 shadow-sm"
                  : "text-zinc-500 hover:text-zinc-700"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {paneTab === "setup" ? (
          <div className="space-y-3">
            <label className="block space-y-1">
              <span className="text-[10px] text-zinc-500">Label (optional)</span>
              <input
                value={block.variableLabel || ""}
                onChange={(e) => onChange({ variableLabel: e.target.value })}
                className="h-8 w-full rounded-md border border-zinc-200 px-2 text-[11px] outline-none focus:border-zinc-400"
                placeholder="e.g. Highest capacity plant"
              />
            </label>

            <div className="flex gap-1 rounded-md bg-zinc-100 p-0.5">
              {(
                [
                  ["static", "Static"],
                  ["derived", "Derived"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => onChange({ figureMode: id })}
                  className={`flex-1 rounded px-2 py-1.5 text-[10px] font-medium ${
                    figureMode === id
                      ? "bg-white text-zinc-900 shadow-sm"
                      : "text-zinc-500 hover:text-zinc-700"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {figureMode === "static" ? (
              <label className="block space-y-1">
                <span className="text-[10px] text-zinc-500">
                  Value (text, number, or {"{{token}}"})
                </span>
                <input
                  value={block.variableValue || ""}
                  onChange={(e) => onChange({ variableValue: e.target.value })}
                  className="h-8 w-full rounded-md border border-zinc-200 px-2 text-[11px] outline-none focus:border-zinc-400"
                  placeholder="12,480"
                />
              </label>
            ) : (
              <div className="space-y-2 rounded-md border border-zinc-200 bg-zinc-50/50 p-2">
                {!layers.length ? (
                  <p className="text-[10px] text-amber-800">
                    Clip a layer to the study area to derive a figure from data.
                  </p>
                ) : (
                  <>
                    <label className="block space-y-1">
                      <span className="text-[10px] text-zinc-500">Layer</span>
                      <select
                        value={derive.projectLayerId || activeLayer?.id || ""}
                        onChange={(e) =>
                          patchDerive({
                            projectLayerId: e.target.value,
                            valueField: "",
                            displayField: null,
                          })
                        }
                        className="h-8 w-full rounded-md border border-zinc-200 bg-white px-2 text-[11px]"
                      >
                        {layers.map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.title}
                          </option>
                        ))}
                      </select>
                    </label>

                    <div className="flex flex-wrap gap-1 rounded-md bg-white p-0.5 ring-1 ring-zinc-200">
                      {(
                        [
                          ["aggregate", "Aggregate"],
                          ["count", "Count"],
                          ["extreme", "Extreme"],
                          ["condition", "Filter"],
                        ] as const
                      ).map(([id, label]) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() =>
                            patchDerive({
                              kind: id,
                              ...(id === "aggregate"
                                ? {
                                    aggregation:
                                      derive.aggregation || "count",
                                  }
                                : {}),
                            })
                          }
                          className={`flex-1 rounded px-1.5 py-1 text-[10px] font-medium ${
                            derive.kind === id
                              ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                              : "text-zinc-500 hover:text-zinc-700"
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>

                    {derive.kind === "aggregate" ? (
                      <div className="space-y-2">
                        <p className="text-[10px] leading-snug text-zinc-500">
                          Count, sum, mean, min, or max from the clipped layer
                          {productLabel === "Figure"
                            ? " (updates per Workflow study area)."
                            : "."}
                        </p>
                        <label className="block space-y-1">
                          <span className="text-[10px] text-zinc-500">
                            Measure
                          </span>
                          <select
                            value={derive.aggregation || "count"}
                            onChange={(e) =>
                              patchDerive({
                                aggregation: e.target
                                  .value as FigureAggregation,
                              })
                            }
                            className="h-8 w-full rounded-md border border-zinc-200 bg-white px-2 text-[11px]"
                          >
                            <option value="count">Count</option>
                            <option value="sum">Sum</option>
                            <option value="mean">Mean</option>
                            <option value="median">Median</option>
                            <option value="mode">Mode</option>
                            <option value="min">Min</option>
                            <option value="max">Max</option>
                            <option value="range">Range</option>
                            <option value="stdev">Stdev</option>
                            <option value="variance">Variance</option>
                            <option value="quartiles">Quartiles</option>
                            <option value="unique">Unique</option>
                            <option value="blanks">Blanks</option>
                            <option value="filled_pct">% filled</option>
                            <option value="most_common">Most common</option>
                            <option value="avg_length">Avg length</option>
                          </select>
                        </label>
                        {(derive.aggregation || "count") !== "count" ? (
                          <label className="block space-y-1">
                            <span className="text-[10px] text-zinc-500">
                              Field
                            </span>
                            <select
                              value={derive.valueField || ""}
                              onChange={(e) =>
                                patchDerive({ valueField: e.target.value })
                              }
                              className="h-8 w-full rounded-md border border-zinc-200 bg-white px-2 text-[11px]"
                            >
                              <option value="">Select Field…</option>
                              {(numericFields.length
                                ? numericFields
                                : fields
                              ).map((f) => (
                                <option key={f} value={f}>
                                  {labelFor(f)}
                                </option>
                              ))}
                            </select>
                          </label>
                        ) : null}
                        {excludeChips}
                      </div>
                    ) : derive.kind === "count" ? (
                      <div className="space-y-2">
                        <p className="text-[10px] leading-snug text-zinc-500">
                          Shows how many features are in the clipped layer
                          {productLabel === "Figure"
                            ? " (updates per Workflow study area)."
                            : "."}{" "}
                          Optional filter narrows the count.
                        </p>
                        <ConditionBuilder
                          condition={derive.condition || emptyCondition()}
                          fields={fields}
                          fieldAliases={activeLayer?.fieldAliases || undefined}
                          useFieldAlias={useFieldAlias}
                          features={
                            activeLayer
                              ? geojsonByLayer[activeLayer.id]?.features
                              : undefined
                          }
                          onChange={(c) => patchDerive({ condition: c })}
                        />
                      </div>
                    ) : derive.kind === "extreme" ? (
                      <div className="grid grid-cols-2 gap-1.5">
                        <label className="col-span-2 block space-y-1">
                          <span className="text-[10px] text-zinc-500">
                            Rank by field
                          </span>
                          <select
                            value={derive.valueField || ""}
                            onChange={(e) =>
                              patchDerive({ valueField: e.target.value })
                            }
                            className="h-8 w-full rounded-md border border-zinc-200 bg-white px-2 text-[11px]"
                          >
                            <option value="">Select Field…</option>
                            {(numericFields.length ? numericFields : fields).map(
                              (f) => (
                                <option key={f} value={f}>
                                  {labelFor(f)}
                                </option>
                              ),
                            )}
                          </select>
                        </label>
                        <label className="block space-y-1">
                          <span className="text-[10px] text-zinc-500">Pick</span>
                          <select
                            value={derive.which || "max"}
                            onChange={(e) =>
                              patchDerive({
                                which: e.target.value as "max" | "min",
                              })
                            }
                            className="h-8 w-full rounded-md border border-zinc-200 bg-white px-2 text-[11px]"
                          >
                            <option value="max">Highest</option>
                            <option value="min">Lowest</option>
                          </select>
                        </label>
                        <label className="block space-y-1">
                          <span className="text-[10px] text-zinc-500">
                            Show field
                          </span>
                          <select
                            value={derive.displayField || ""}
                            onChange={(e) =>
                              patchDerive({
                                displayField: e.target.value || null,
                              })
                            }
                            className="h-8 w-full rounded-md border border-zinc-200 bg-white px-2 text-[11px]"
                          >
                            <option value="">Same as rank field</option>
                            {fields.map((f) => (
                              <option key={f} value={f}>
                                {labelFor(f)}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                    ) : (
                      <>
                        <ConditionBuilder
                          condition={derive.condition || emptyCondition()}
                          fields={fields}
                          fieldAliases={activeLayer?.fieldAliases || undefined}
                          useFieldAlias={useFieldAlias}
                          features={
                            activeLayer
                              ? geojsonByLayer[activeLayer.id]?.features
                              : undefined
                          }
                          onChange={(c) => patchDerive({ condition: c })}
                        />
                        <label className="block space-y-1">
                          <span className="text-[10px] text-zinc-500">
                            Display field (first match)
                          </span>
                          <select
                            value={derive.displayField || derive.valueField || ""}
                            onChange={(e) =>
                              patchDerive({
                                displayField: e.target.value || null,
                                valueField: e.target.value,
                              })
                            }
                            className="h-8 w-full rounded-md border border-zinc-200 bg-white px-2 text-[11px]"
                          >
                            <option value="">Select Field…</option>
                            {fields.map((f) => (
                              <option key={f} value={f}>
                                {labelFor(f)}
                              </option>
                            ))}
                          </select>
                        </label>
                      </>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-2">
            <label className="block text-[9px] text-zinc-500">
              Size {look.fontSize}px
              <input
                type="range"
                min={12}
                max={72}
                value={look.fontSize}
                onChange={(e) =>
                  onChange({ figureFontSize: Number(e.target.value) })
                }
                className="accent-range accent-range-fill mt-0.5 cursor-pointer"
              />
            </label>
            <label className="block text-[9px] text-zinc-500">
              Transparency {Math.round((1 - look.opacity) * 100)}%
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round((1 - look.opacity) * 100)}
                onChange={(e) =>
                  onChange({
                    figureOpacity: 1 - Number(e.target.value) / 100,
                  })
                }
                className="accent-range accent-range-fill mt-0.5 cursor-pointer"
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <span className="text-[10px] text-zinc-500">Value color</span>
                <input
                  type="color"
                  value={look.color}
                  onChange={(e) => onChange({ figureColor: e.target.value })}
                  className="h-8 w-full cursor-pointer rounded border border-zinc-200 bg-white p-0.5"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[10px] text-zinc-500">Label color</span>
                <input
                  type="color"
                  value={look.labelColor}
                  onChange={(e) =>
                    onChange({ figureLabelColor: e.target.value })
                  }
                  className="h-8 w-full cursor-pointer rounded border border-zinc-200 bg-white p-0.5"
                />
              </label>
            </div>
            <label className="block space-y-1">
              <span className="text-[10px] text-zinc-500">Align</span>
              <select
                value={look.align}
                onChange={(e) =>
                  onChange({
                    figureAlign: e.target.value as "left" | "center" | "right",
                  })
                }
                className="h-8 w-full rounded-md border border-zinc-200 bg-white px-2 text-[11px]"
              >
                <option value="left">Left</option>
                <option value="center">Center</option>
                <option value="right">Right</option>
              </select>
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-[11px] text-zinc-700">
              <input
                type="checkbox"
                className="accent-check size-3"
                checked={look.wrap}
                onChange={(e) => onChange({ figureWrap: e.target.checked })}
              />
              Wrap text to frame
            </label>
            <label className="block space-y-1">
              <span className="text-[10px] text-zinc-500">Weight</span>
              <select
                value={String(look.fontWeight)}
                onChange={(e) =>
                  onChange({ figureFontWeight: Number(e.target.value) })
                }
                className="h-8 w-full rounded-md border border-zinc-200 bg-white px-2 text-[11px]"
              >
                <option value="400">Regular</option>
                <option value="500">Medium</option>
                <option value="600">Semibold</option>
                <option value="700">Bold</option>
              </select>
            </label>
          </div>
        )}
      </div>
    </DesignInspectorShell>
  );
}
