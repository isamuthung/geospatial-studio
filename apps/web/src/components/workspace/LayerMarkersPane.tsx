"use client";

import { Loader2, MapPin, Plus, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { ConditionBuilder } from "@/components/workspace/ConditionBuilder";
import { FloatingPaneWindow } from "@/components/workspace/FloatingPaneWindow";
import { fieldLabel } from "@/lib/field-labels";
import {
  countMatching,
  emptyCondition,
  inferFieldsFromGeoJson,
  usableRules,
  type FeatureCollection,
} from "@/lib/layer-filter";
import {
  emptyMarkerRule,
  emptyMarkersConfig,
  featuresForMarkerRule,
  MARKER_COLOR_PRESETS,
  MARKER_ICON_OPTIONS,
  type LayerMarkerRule,
  type LayerMarkersConfig,
  type MarkerIconKind,
} from "@/lib/layer-markers";
import type { FloatingPaneGeometry } from "@/lib/workspace-board";

export type LayerMarkersSession = {
  mapBlockId: string;
  projectLayerId: string;
  layerTitle: string;
  fieldAliases?: Record<string, string> | null;
};

type Props = {
  session: LayerMarkersSession;
  geometry: FloatingPaneGeometry;
  onGeometryChange: (g: FloatingPaneGeometry) => void;
  sourceGeojson: FeatureCollection | null | undefined;
  config: LayerMarkersConfig;
  fields?: string[];
  useFieldAlias?: boolean;
  busy?: boolean;
  onClose: () => void;
  onChange: (next: LayerMarkersConfig) => void;
};

function numericFieldsFromFc(
  fc: FeatureCollection | null | undefined,
  fields: string[],
): string[] {
  if (!fc?.features?.length) return fields;
  return fields.filter((f) =>
    fc.features.some((feat) => {
      const n = Number((feat.properties as Record<string, unknown> | null)?.[f]);
      return Number.isFinite(n);
    }),
  );
}

/** Floating pane to add / edit condition or extreme markers for a stack layer. */
export function LayerMarkersPane({
  session,
  geometry,
  onGeometryChange,
  sourceGeojson,
  config,
  fields: fieldsProp,
  useFieldAlias = true,
  busy,
  onClose,
  onChange,
}: Props) {
  const [activeRuleId, setActiveRuleId] = useState<string | null>(
    config.rules[0]?.id || null,
  );

  const fields = useMemo(() => {
    const fromGeo = inferFieldsFromGeoJson(sourceGeojson);
    if (fromGeo.length) return fromGeo;
    return fieldsProp || [];
  }, [sourceGeojson, fieldsProp]);

  const numericFields = useMemo(
    () => numericFieldsFromFc(sourceGeojson, fields),
    [sourceGeojson, fields],
  );

  useEffect(() => {
    const id = window.setTimeout(() => {
      if (!config.rules.length) {
        setActiveRuleId(null);
        return;
      }
      if (!activeRuleId || !config.rules.some((r) => r.id === activeRuleId)) {
        setActiveRuleId(config.rules[0]!.id);
      }
    }, 0);
    return () => window.clearTimeout(id);
  }, [config.rules, activeRuleId]);

  const activeRule =
    config.rules.find((r) => r.id === activeRuleId) || config.rules[0] || null;

  function patchConfig(patch: Partial<LayerMarkersConfig>) {
    onChange({ ...config, ...patch });
  }

  function patchRule(ruleId: string, patch: Partial<LayerMarkerRule>) {
    onChange({
      ...config,
      rules: config.rules.map((r) =>
        r.id === ruleId ? { ...r, ...patch } : r,
      ),
    });
  }

  function addRule() {
    const rule = emptyMarkerRule({
      title: `Marker ${config.rules.length + 1}`,
      extreme: {
        field: numericFields[0] || fields[0] || "",
        which: "max",
        limit: 1,
      },
    });
    onChange({ ...config, rules: [...config.rules, rule] });
    setActiveRuleId(rule.id);
  }

  function removeRule(ruleId: string) {
    const next = config.rules.filter((r) => r.id !== ruleId);
    onChange({ ...config, rules: next });
    setActiveRuleId(next[0]?.id || null);
  }

  const matchPreview = useMemo(() => {
    if (!activeRule || !sourceGeojson) return 0;
    if (activeRule.mode === "condition") {
      return usableRules(activeRule.condition).length
        ? countMatching(sourceGeojson, activeRule.condition)
        : 0;
    }
    return featuresForMarkerRule(sourceGeojson, activeRule).length;
  }, [activeRule, sourceGeojson]);

  function labelFor(name: string) {
    return fieldLabel(name, session.fieldAliases, { useAlias: useFieldAlias });
  }

  return (
    <FloatingPaneWindow
      title="Add Marker"
      open
      geometry={geometry}
      onGeometryChange={onGeometryChange}
      onClose={onClose}
      paneId="layer-markers"
      minW={380}
      minH={460}
      headerEnd={
        <button
          type="button"
          title="Close"
          className="rounded-md p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
          onClick={onClose}
        >
          <X className="size-3.5" strokeWidth={1.75} />
        </button>
      }
    >
      <div className="flex h-full min-h-0 flex-col">
        <div className="shrink-0 border-b border-zinc-100 px-3 py-2">
          <div className="flex items-center gap-1.5">
            <MapPin
              className="size-3.5 shrink-0 text-[var(--accent)]"
              strokeWidth={1.75}
            />
            <p className="min-w-0 flex-1 truncate text-[12px] font-semibold text-zinc-900">
              {session.layerTitle}
            </p>
          </div>
          <p className="mt-0.5 pl-5 text-[10px] text-zinc-500">
            Place markers on features by condition or extreme value.
          </p>
        </div>

        <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-3 py-2.5">
          <label className="mb-2 flex cursor-pointer items-center gap-2 text-[11px] text-zinc-700">
            <input
              type="checkbox"
              className="accent-check size-3"
              checked={config.visible !== false}
              onChange={(e) => patchConfig({ visible: e.target.checked })}
            />
            Show markers on map
          </label>

          <div className="mb-2 flex items-center gap-1.5">
            <p className="text-[10px] font-semibold tracking-wide text-zinc-400 uppercase">
              Markers
            </p>
            <button
              type="button"
              className="ml-auto inline-flex items-center gap-1 rounded border border-zinc-200 bg-white px-1.5 py-0.5 text-[10px] text-zinc-700 hover:bg-zinc-50"
              onClick={addRule}
            >
              <Plus className="size-3" strokeWidth={2} />
              Add
            </button>
          </div>

          {!config.rules.length ? (
            <div className="rounded-md border border-dashed border-zinc-200 bg-zinc-50/60 px-3 py-4 text-center">
              <p className="text-[11px] text-zinc-600">No markers yet</p>
              <button
                type="button"
                className="btn-accent mt-2"
                onClick={addRule}
              >
                <Plus className="size-3" strokeWidth={2} />
                Add marker
              </button>
            </div>
          ) : (
            <ul className="mb-3 space-y-1">
              {config.rules.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    onClick={() => setActiveRuleId(r.id)}
                    className={`flex w-full items-center gap-2 rounded-md border px-2 py-1.5 text-left text-[11px] ${
                      activeRule?.id === r.id
                        ? "border-[var(--accent)] bg-[var(--accent-soft)]"
                        : "border-zinc-200 bg-white hover:bg-zinc-50"
                    }`}
                  >
                    <span
                      className="size-2.5 shrink-0 rounded-full"
                      style={{ background: r.style.color }}
                    />
                    <span className="min-w-0 flex-1 truncate font-medium text-zinc-800">
                      {r.title}
                    </span>
                    <span className="shrink-0 text-[9px] text-zinc-400">
                      {r.mode === "extreme" ? "Extreme" : "Filter"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {activeRule ? (
            <div className="space-y-2.5 rounded-md border border-zinc-200 bg-white p-2.5">
              <div className="flex items-start gap-2">
                <label className="min-w-0 flex-1 text-[9px] font-medium text-zinc-500">
                  Name
                  <input
                    value={activeRule.title}
                    onChange={(e) =>
                      patchRule(activeRule.id, { title: e.target.value })
                    }
                    className="mt-0.5 w-full rounded border border-zinc-200 px-1.5 py-1 text-[11px] text-zinc-800 outline-none focus:border-zinc-400"
                  />
                </label>
                <button
                  type="button"
                  title="Remove marker"
                  className="mt-4 rounded p-1 text-zinc-400 hover:bg-red-50 hover:text-red-600"
                  onClick={() => removeRule(activeRule.id)}
                >
                  <Trash2 className="size-3.5" strokeWidth={1.75} />
                </button>
              </div>

              <label className="flex cursor-pointer items-center gap-2 text-[11px] text-zinc-700">
                <input
                  type="checkbox"
                  className="accent-check size-3"
                  checked={activeRule.enabled !== false}
                  onChange={(e) =>
                    patchRule(activeRule.id, { enabled: e.target.checked })
                  }
                />
                Enabled
              </label>

              <div className="flex gap-1 rounded-md bg-zinc-100 p-0.5">
                {(
                  [
                    ["extreme", "Extreme value"],
                    ["condition", "Filter rules"],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => patchRule(activeRule.id, { mode: id })}
                    className={`flex-1 rounded px-2 py-1 text-[10px] font-medium ${
                      activeRule.mode === id
                        ? "bg-white text-zinc-900 shadow-sm"
                        : "text-zinc-500 hover:text-zinc-700"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {activeRule.mode === "extreme" ? (
                <div className="grid grid-cols-2 gap-1.5">
                  <label className="col-span-2 text-[9px] font-medium text-zinc-500">
                    Field
                    <select
                      value={activeRule.extreme.field}
                      onChange={(e) =>
                        patchRule(activeRule.id, {
                          extreme: {
                            ...activeRule.extreme,
                            field: e.target.value,
                          },
                        })
                      }
                      className="mt-0.5 w-full rounded border border-zinc-200 bg-white px-1.5 py-1 text-[11px]"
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
                  <label className="text-[9px] font-medium text-zinc-500">
                    Pick
                    <select
                      value={activeRule.extreme.which}
                      onChange={(e) =>
                        patchRule(activeRule.id, {
                          extreme: {
                            ...activeRule.extreme,
                            which: e.target.value as "max" | "min",
                          },
                        })
                      }
                      className="mt-0.5 w-full rounded border border-zinc-200 bg-white px-1.5 py-1 text-[11px]"
                    >
                      <option value="max">Highest</option>
                      <option value="min">Lowest</option>
                    </select>
                  </label>
                  <label className="text-[9px] font-medium text-zinc-500">
                    Count
                    <input
                      type="number"
                      min={1}
                      max={50}
                      value={activeRule.extreme.limit}
                      onChange={(e) =>
                        patchRule(activeRule.id, {
                          extreme: {
                            ...activeRule.extreme,
                            limit: Math.max(
                              1,
                              Math.min(50, Number(e.target.value) || 1),
                            ),
                          },
                        })
                      }
                      className="mt-0.5 w-full rounded border border-zinc-200 px-1.5 py-1 text-[11px]"
                    />
                  </label>
                </div>
              ) : (
                <ConditionBuilder
                  condition={activeRule.condition || emptyCondition()}
                  fields={fields}
                  fieldAliases={session.fieldAliases || undefined}
                  useFieldAlias={useFieldAlias}
                  matchCount={matchPreview}
                  features={sourceGeojson?.features}
                  onChange={(c) =>
                    patchRule(activeRule.id, { condition: c })
                  }
                />
              )}

              <p className="text-[10px] font-medium text-sky-700">
                {matchPreview} feature{matchPreview === 1 ? "" : "s"} marked
              </p>

              <div className="border-t border-zinc-100 pt-2">
                <p className="mb-1.5 text-[10px] font-semibold tracking-wide text-zinc-400 uppercase">
                  Look
                </p>
                <label className="block text-[9px] font-medium text-zinc-500">
                  Icon
                  <div className="mt-0.5 flex flex-wrap gap-1">
                    {MARKER_ICON_OPTIONS.map((o) => (
                      <button
                        key={o.id}
                        type="button"
                        onClick={() =>
                          patchRule(activeRule.id, {
                            style: {
                              ...activeRule.style,
                              icon: o.id as MarkerIconKind,
                            },
                          })
                        }
                        className={`rounded border px-2 py-1 text-[10px] ${
                          activeRule.style.icon === o.id
                            ? "border-[var(--accent)] bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
                            : "border-zinc-200 text-zinc-600 hover:bg-zinc-50"
                        }`}
                      >
                        {o.label}
                      </button>
                    ))}
                  </div>
                </label>

                <label className="mt-2 block text-[9px] font-medium text-zinc-500">
                  Color
                  <div className="mt-0.5 flex flex-wrap items-center gap-1">
                    {MARKER_COLOR_PRESETS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        title={c}
                        onClick={() =>
                          patchRule(activeRule.id, {
                            style: { ...activeRule.style, color: c },
                          })
                        }
                        className={`size-5 rounded-full border-2 ${
                          activeRule.style.color === c
                            ? "border-zinc-900"
                            : "border-transparent"
                        }`}
                        style={{ background: c }}
                      />
                    ))}
                    <input
                      type="color"
                      value={activeRule.style.color}
                      onChange={(e) =>
                        patchRule(activeRule.id, {
                          style: {
                            ...activeRule.style,
                            color: e.target.value,
                          },
                        })
                      }
                      className="ml-1 h-5 w-7 cursor-pointer rounded border border-zinc-200 bg-white p-0"
                    />
                  </div>
                </label>

                <label className="mt-2 block text-[9px] font-medium text-zinc-500">
                  Outline
                  <div className="mt-0.5 flex items-center gap-2">
                    <input
                      type="color"
                      value={activeRule.style.outlineColor || "#ffffff"}
                      onChange={(e) =>
                        patchRule(activeRule.id, {
                          style: {
                            ...activeRule.style,
                            outlineColor: e.target.value,
                          },
                        })
                      }
                      className="h-5 w-7 cursor-pointer rounded border border-zinc-200 bg-white p-0"
                    />
                    <input
                      type="range"
                      min={0}
                      max={4}
                      step={0.5}
                      value={activeRule.style.outlineWidth ?? 2}
                      onChange={(e) =>
                        patchRule(activeRule.id, {
                          style: {
                            ...activeRule.style,
                            outlineWidth: Number(e.target.value),
                          },
                        })
                      }
                      className="flex-1 accent-range accent-range-fill cursor-pointer"
                    />
                  </div>
                </label>

                <label className="mt-2 block text-[9px] font-medium text-zinc-500">
                  Size
                  <input
                    type="range"
                    min={14}
                    max={48}
                    value={activeRule.style.size}
                    onChange={(e) =>
                      patchRule(activeRule.id, {
                        style: {
                          ...activeRule.style,
                          size: Number(e.target.value),
                        },
                      })
                    }
                    className="mt-1 w-full accent-range accent-range-fill cursor-pointer"
                  />
                </label>

                <label className="mt-2 block text-[9px] font-medium text-zinc-500">
                  Label field
                  <select
                    value={activeRule.style.labelField || ""}
                    onChange={(e) =>
                      patchRule(activeRule.id, {
                        style: {
                          ...activeRule.style,
                          labelField: e.target.value || null,
                        },
                      })
                    }
                    className="mt-0.5 w-full rounded border border-zinc-200 bg-white px-1.5 py-1 text-[11px]"
                  >
                    <option value="">None</option>
                    {fields.map((f) => (
                      <option key={f} value={f}>
                        {labelFor(f)}
                      </option>
                    ))}
                  </select>
                </label>

                {activeRule.style.labelField ? (
                  <div className="mt-2 space-y-2 rounded border border-zinc-100 bg-zinc-50/80 px-2 py-1.5">
                    <label className="flex items-center justify-between gap-2 text-[9px] font-medium text-zinc-500">
                      Label bubble
                      <input
                        type="checkbox"
                        className="accent-check"
                        checked={activeRule.style.labelBubble !== false}
                        onChange={(e) =>
                          patchRule(activeRule.id, {
                            style: {
                              ...activeRule.style,
                              labelBubble: e.target.checked,
                            },
                          })
                        }
                      />
                    </label>
                    <label className="block text-[9px] font-medium text-zinc-500">
                      Text color
                      <input
                        type="color"
                        value={activeRule.style.labelColor || "#18181b"}
                        onChange={(e) =>
                          patchRule(activeRule.id, {
                            style: {
                              ...activeRule.style,
                              labelColor: e.target.value,
                            },
                          })
                        }
                        className="mt-0.5 h-7 w-full cursor-pointer rounded border border-zinc-200 bg-white"
                      />
                    </label>
                    {activeRule.style.labelBubble !== false ? (
                      <label className="block text-[9px] font-medium text-zinc-500">
                        Bubble color
                        <input
                          type="color"
                          value={activeRule.style.labelBubbleColor || "#ffffff"}
                          onChange={(e) =>
                            patchRule(activeRule.id, {
                              style: {
                                ...activeRule.style,
                                labelBubbleColor: e.target.value,
                              },
                            })
                          }
                          className="mt-0.5 h-7 w-full cursor-pointer rounded border border-zinc-200 bg-white"
                        />
                      </label>
                    ) : (
                      <label className="block text-[9px] font-medium text-zinc-500">
                        Halo width
                        <input
                          type="range"
                          min={0}
                          max={6}
                          step={0.25}
                          value={activeRule.style.labelHaloWidth ?? 1.5}
                          onChange={(e) =>
                            patchRule(activeRule.id, {
                              style: {
                                ...activeRule.style,
                                labelHaloWidth: Number(e.target.value),
                              },
                            })
                          }
                          className="mt-1 w-full accent-range accent-range-fill cursor-pointer"
                        />
                      </label>
                    )}
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}

          {!sourceGeojson?.features?.length ? (
            <p className="mt-2 text-[10px] text-amber-800">
              Clip this layer to the study area so markers can read features.
            </p>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-zinc-100 px-3 py-2">
          <button
            type="button"
            className="rounded-md border border-zinc-200 px-3 py-1.5 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50"
            disabled={busy}
            onClick={onClose}
          >
            Done
          </button>
          {busy ? (
            <Loader2 className="size-3.5 animate-spin text-zinc-400" />
          ) : null}
        </div>
      </div>
    </FloatingPaneWindow>
  );
}

export const DEFAULT_MARKERS_GEOM: FloatingPaneGeometry = {
  x: 120,
  y: 80,
  w: 400,
  h: 560,
};

export { emptyMarkersConfig };
