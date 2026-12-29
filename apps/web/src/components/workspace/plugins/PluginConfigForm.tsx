"use client";

import { Loader2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { InfoTip } from "@/components/workspace/plugins/InfoTip";
import { usePluginsEnabled } from "@/lib/use-plugins-enabled";
import { ParameterInput } from "@/components/workspace/plugins/ParameterInput";
import { DeleteRunDialog, PastRunDetail, PluginRunList } from "@/components/workspace/plugins/PluginRunSummary";
import { SlotCard } from "@/components/workspace/plugins/SlotCard";
import {
  checkPluginInputs,
  defaultPluginRunLabel,
  deletePluginRun,
  fetchPluginRun,
  fetchPluginRunRemoval,
  fetchPluginRuns,
  startPluginRun,
  cancelPluginRun,
  configFromPreset,
  dropMissingLayers,
  deleteNamedPluginPreset,
  droppedSettingsNotice,
  REMOVED_LAYER_TOAST,
  emptyPluginConfig,
  fetchPluginFields,
  fetchPluginPresets,
  fetchPluginSources,
  parameterIsActive,
  pluginFormIssues,
  pluginSlotIssues,
  saveLastPluginConfig,
  saveNamedPluginPreset,
  sharedSlotNotes,
  sourceKey,
  suggestField,
  type PluginCheckResult,
  type PluginFieldInfo,
  type PluginFormConfig,
  type PluginRunRemoval,
  type PluginRunStatus,
  type PluginPresetRow,
  type PluginSourceOption,
  type SlotAssignment,
} from "@/lib/plugin-config";
import { rolesFor } from "@/lib/plugin-profiles";
import { slotChecksFromReport, type SlotCheckStatus } from "@/lib/plugin-slot-ui";
import {
  blockHasVisibleParameters,
  layoutPluginForm,
  matchingPresetId,
  presetParameters,
  widgetFor,
  type FormBlock,
} from "@/lib/plugin-ui-hints";
import type { PluginCatalogItem, PluginParameter, PluginSlot } from "@/lib/plugins";

type Props = {
  projectId: string;
  projectLayerIds: string[];
  plugin: PluginCatalogItem;
};

function visibleParameters(
  plugin: PluginCatalogItem,
  config: PluginFormConfig,
  group: string,
): PluginParameter[] {
  return (plugin.manifest?.parameters || []).filter(
    (parameter) =>
      parameterIsActive(
        parameter,
        config,
        (plugin.manifest?.inputs || []).map((slot) => slot.key),
        plugin.manifest?.parameters || [],
      ) &&
      (parameter.group || "") === group,
  );
}

function namedParameterGroups(plugin: PluginCatalogItem): string[] {
  const slotKeys = new Set((plugin.manifest?.inputs || []).map((slot) => slot.key));
  const names: string[] = [];
  for (const parameter of plugin.manifest?.parameters || []) {
    const group = parameter.group || "";
    if (!group || slotKeys.has(group) || names.includes(group)) continue;
    names.push(group);
  }
  return names;
}

function ParameterGroup({
  parameters,
  values,
  widgets,
  columns = 2,
  onChange,
}: {
  parameters: PluginParameter[];
  values: Record<string, unknown>;
  widgets?: Record<string, string>;
  columns?: 1 | 2;
  onChange: (key: string, value: unknown) => void;
}) {
  if (!parameters.length) return null;
  const valueFor = (parameter: PluginParameter) =>
    Object.prototype.hasOwnProperty.call(values, parameter.key) ? values[parameter.key] : parameter.default;
  const chunks: Array<{ kind: "cards" | "fields"; items: PluginParameter[] }> = [];
  for (const parameter of parameters) {
    const card = widgetFor(parameter, widgets?.[parameter.key]) === "card_toggle";
    const last = chunks[chunks.length - 1];
    if (card && last?.kind === "cards") last.items.push(parameter);
    else if (!card && last?.kind === "fields") last.items.push(parameter);
    else chunks.push({ kind: card ? "cards" : "fields", items: [parameter] });
  }
  return (
    <div className="mt-2 space-y-2">
      {chunks.map((chunk) =>
        chunk.kind === "cards" ? (
          <div key={chunk.items.map((item) => item.key).join("-")} className="plugin-card-row">
            <div
              className="plugin-cards"
              style={{ gridTemplateColumns: `repeat(${chunk.items.length}, minmax(0, 1fr))` }}
            >
              {chunk.items.map((parameter) => (
                <ParameterInput
                  key={parameter.key}
                  parameter={parameter}
                  value={valueFor(parameter)}
                  widget="card_toggle"
                  onChange={(value) => onChange(parameter.key, value)}
                />
              ))}
            </div>
            <div className="plugin-cards-fallback">
              {chunk.items.map((parameter) => (
                <ParameterInput
                  key={parameter.key}
                  parameter={parameter}
                  value={valueFor(parameter)}
                  widget="toggle"
                  onChange={(value) => onChange(parameter.key, value)}
                />
              ))}
            </div>
          </div>
        ) : (
          <div
            key={chunk.items.map((item) => item.key).join("-")}
            className={`grid grid-cols-1 gap-x-3 gap-y-1.5 ${columns === 2 ? "sm:grid-cols-2" : ""}`}
          >
            {chunk.items.map((parameter) => {
              const widget = widgetFor(parameter, widgets?.[parameter.key]);
              const wide = widget === "checks" || widget === "chips" || widget === "radio";
              return (
                <div key={parameter.key} className={wide && columns === 2 ? "sm:col-span-2" : ""}>
                  <ParameterInput
                    parameter={parameter}
                    value={valueFor(parameter)}
                    widget={widget}
                    onChange={(value) => onChange(parameter.key, value)}
                  />
                </div>
              );
            })}
          </div>
        ),
      )}
    </div>
  );
}

function blockContainsPresets(block: FormBlock): boolean {
  if (block.type === "presets") return true;
  if (block.type === "section") return block.blocks.some(blockContainsPresets);
  return false;
}

function pruneBlock(block: FormBlock, visible: (key: string) => boolean): FormBlock[] {
  if (block.type === "section") {
    const inner = block.blocks.flatMap((child) => pruneBlock(child, visible));
    return inner.length ? [{ ...block, blocks: inner }] : [];
  }
  return blockHasVisibleParameters(block, visible) ? [block] : [];
}

function orderedSlots(plugin: PluginCatalogItem): PluginSlot[] {
  return [...(plugin.manifest?.inputs || [])].sort(
    (a, b) => Number(b.required) - Number(a.required) || a.label.localeCompare(b.label),
  );
}

function withSuggestions(
  plugin: PluginCatalogItem,
  config: PluginFormConfig,
  loaded: { key: string; fields: PluginFieldInfo[] }[],
): PluginFormConfig {
  const byKey = new Map(loaded.map((item) => [item.key, item.fields]));
  let changed = false;
  const slots = { ...config.slots };
  for (const slot of plugin.manifest?.inputs || []) {
    const rows = slots[slot.key];
    if (!rows) continue;
    const nextRows = rows.map((row) => {
      const fields = byKey.get(sourceKey(row));
      if (!fields) return row;
      const fieldMap = { ...row.fieldMap };
      let rowChanged = false;
      for (const role of rolesFor(slot, row.profile)) {
        if (fieldMap[role.key]) continue;
        const suggested = suggestField(role, fields);
        if (!suggested) continue;
        fieldMap[role.key] = suggested;
        rowChanged = true;
      }
      if (!rowChanged) return row;
      changed = true;
      return { ...row, fieldMap };
    });
    slots[slot.key] = nextRows;
  }
  return changed ? { ...config, slots } : config;
}

export function PluginConfigForm({ projectId, projectLayerIds, plugin }: Props) {
  const pluginsOn = usePluginsEnabled();
  const [sources, setSources] = useState<PluginSourceOption[]>([]);
  const [presets, setPresets] = useState<PluginPresetRow[]>([]);
  const [config, setConfig] = useState<PluginFormConfig>(() => emptyPluginConfig(plugin));
  const [fieldsBySource, setFieldsBySource] = useState<Record<string, PluginFieldInfo[]>>({});
  const [valueIssues, setValueIssues] = useState<Record<string, string | null>>({});
  const [hydrated, setHydrated] = useState(false);
  const [presetName, setPresetName] = useState("");
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ id: number; text: string; href: string | null } | null>(null);
  const [runId, setRunId] = useState<string | null>(null);
  const [runStatus, setRunStatus] = useState<PluginRunStatus | null>(null);
  const [runs, setRuns] = useState<PluginRunStatus[]>([]);
  const [pastId, setPastId] = useState<string | null>(null);
  const [pastDetail, setPastDetail] = useState<PluginRunStatus | null>(null);
  const watchId = useRef<string | null>(null);
  const removedNotice = useRef("");
  const seenLayerKey = useRef<string | null>(null);
  const [removal, setRemoval] = useState<{
    run: PluginRunStatus;
    preview: PluginRunRemoval | null;
    deleteLayers: boolean;
  } | null>(null);

  function showToast(text: string, href: string | null = null) {
    setToast({ id: Date.now(), text, href });
  }

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 6000);
    return () => window.clearTimeout(timer);
  }, [toast]);
  const [slotChecks, setSlotChecks] = useState<Record<string, { status: SlotCheckStatus; messages: string[] }> | null>(
    null,
  );
  const [tabId, setTabId] = useState<string | null>(null);
  const slots = orderedSlots(plugin);
  const slotShareNotes = sharedSlotNotes(
    slots.map((item) => ({ key: item.key, label: item.label })),
    config,
    sources,
  );

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void Promise.all([fetchPluginSources(projectId), fetchPluginPresets(projectId, plugin.id)])
        .then(([sourceRows, saved]) => {
          if (cancelled) return;
          setSources(sourceRows);
          setPresets(saved.presets || []);
          const loaded = configFromPreset(plugin, saved.last?.config);
          const pruned = dropMissingLayers(loaded.config, sourceRows);
          setConfig(pruned.config);
          if (pruned.dropped.length) showToast(REMOVED_LAYER_TOAST);
          else {
            const dropped = droppedSettingsNotice(loaded.dropped);
            if (dropped) showToast(dropped);
          }
          setHydrated(true);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          showToast(err instanceof Error ? err.message : "Could not load the configuration");
          setHydrated(true);
        });
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [projectId, plugin]);

  const layerKey = projectLayerIds.join("\n");

  useEffect(() => {
    if (!hydrated) return;
    if (seenLayerKey.current === null) {
      seenLayerKey.current = layerKey;
      return;
    }
    if (seenLayerKey.current === layerKey) return;
    seenLayerKey.current = layerKey;
    const gate = { cancelled: false };
    const timer = window.setTimeout(() => {
      void refreshProjectLayers(() => gate.cancelled);
    }, 0);
    return () => {
      gate.cancelled = true;
      window.clearTimeout(timer);
    };
  }, [hydrated, layerKey]);

  async function refreshProjectLayers(isCancelled: () => boolean = () => false) {
    const sourceRows = await fetchPluginSources(projectId);
    if (isCancelled()) return;
    setSources(sourceRows);
    setConfig((current) => {
      const pruned = dropMissingLayers(current, sourceRows);
      const mark = pruned.dropped.join("\n");
      if (mark && mark !== removedNotice.current) {
        removedNotice.current = mark;
        window.setTimeout(() => showToast(REMOVED_LAYER_TOAST), 0);
      } else if (!mark) {
        removedNotice.current = "";
      }
      return pruned.config;
    });
  }

  function configOnProject(): PluginFormConfig | null {
    const pruned = dropMissingLayers(config, sources);
    if (!pruned.dropped.length) return config;
    setConfig(pruned.config);
    showToast(REMOVED_LAYER_TOAST);
    return null;
  }

  useEffect(() => {
    if (!hydrated) return;
    const missing: SlotAssignment[] = [];
    const seen = new Set<string>();
    for (const slot of plugin.manifest?.inputs || []) {
      const needsFields =
        (slot.kind === "vector" && slot.fieldRoles.length > 0) || slot.kind === "any";
      if (!needsFields) continue;
      for (const row of config.slots[slot.key] || []) {
        const key = sourceKey(row);
        if (!row.sourceId || row.layerKind === "raster" || fieldsBySource[key] || seen.has(key)) continue;
        seen.add(key);
        missing.push(row);
      }
    }
    if (!missing.length) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void Promise.all(
        missing.map(async (row) => ({
          key: sourceKey(row),
          fields: await fetchPluginFields(projectId, row.sourceKind, row.sourceId),
        })),
      )
        .then((loaded) => {
        if (cancelled) return;
        setFieldsBySource((prev) => {
          const next = { ...prev };
          for (const item of loaded) next[item.key] = item.fields;
          return next;
        });
        setConfig((prev) => withSuggestions(plugin, prev, loaded));
      })
        .catch(() => undefined);
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [config, fieldsBySource, hydrated, plugin, projectId]);

  useEffect(() => {
    if (!hydrated) return;
    const timer = window.setTimeout(() => {
      void saveLastPluginConfig(projectId, plugin.id, config).catch(() => undefined);
    }, 800);
    return () => window.clearTimeout(timer);
  }, [config, hydrated, plugin.id, projectId]);

  const activeValueKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const slot of slots) {
      (config.slots[slot.key] || []).forEach((row, index) => {
        for (const role of rolesFor(slot, row.profile)) {
          if (role.type === "category" && row.fieldMap[role.key]) {
            keys.add(`${slot.key}:${index}:${role.key}`);
          }
        }
      });
    }
    return keys;
  }, [config.slots, slots]);

  const slotIssues = pluginSlotIssues(plugin, config, fieldsBySource);
  for (const [key, message] of Object.entries(valueIssues)) {
    if (!message) continue;
    const slotKey = key.split(":")[0];
    slotIssues[slotKey] = [...(slotIssues[slotKey] || []), message];
  }
  const issues = pluginFormIssues(
    plugin,
    config,
    fieldsBySource,
    [...activeValueKeys].map((key) => valueIssues[key] || "").filter(Boolean),
  );

  function forgetCheck() {
    setSlotChecks(null);
  }

  function patchSlotRow(slotKey: string, sourceId: string, patch: Partial<SlotAssignment>) {
    forgetCheck();
    setConfig((prev) => {
      const rows = prev.slots[slotKey] || [];
      if (!rows.some((row) => row.sourceId === sourceId)) return prev;
      return {
        ...prev,
        slots: {
          ...prev.slots,
          [slotKey]: rows.map((row) => (row.sourceId === sourceId ? { ...row, ...patch } : row)),
        },
      };
    });
  }

  function updateSlot(slotKey: string, rows: SlotAssignment[]) {
    forgetCheck();
    setConfig((prev) => ({ ...prev, slots: { ...prev.slots, [slotKey]: rows.filter((row) => row.sourceId) } }));
  }

  function updateField(slotKey: string, index: number, roleKey: string, fieldName: string) {
    forgetCheck();
    setConfig((prev) => {
      const rows = (prev.slots[slotKey] || []).map((row, rowIndex) => {
        if (rowIndex !== index) return row;
        return {
          ...row,
          fieldMap: { ...row.fieldMap, [roleKey]: fieldName },
          valueMap: { ...row.valueMap, [roleKey]: {} },
        };
      });
      return { ...prev, slots: { ...prev.slots, [slotKey]: rows } };
    });
  }

  function updateValue(slotKey: string, index: number, roleKey: string, value: string, canonical: string) {
    forgetCheck();
    setConfig((prev) => {
      const rows = (prev.slots[slotKey] || []).map((row, rowIndex) => {
        if (rowIndex !== index) return row;
        const current = { ...(row.valueMap[roleKey] || {}) };
        if (!canonical) delete current[value];
        else current[value] = canonical;
        return { ...row, valueMap: { ...row.valueMap, [roleKey]: current } };
      });
      return { ...prev, slots: { ...prev.slots, [slotKey]: rows } };
    });
  }

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void fetchPluginRuns(projectId, plugin.id)
        .then((rows) => {
          if (!cancelled) setRuns(rows);
        })
        .catch(() => undefined);
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [plugin.id, projectId, runStatus?.state]);

  useEffect(() => {
    if (!runId) return;
    let cancelled = false;
    let timer = 0;
    const tick = () => {
      void fetchPluginRun(projectId, plugin.id, runId)
        .then((row) => {
          if (cancelled) return;
          setRunStatus(row);
          setPastDetail((current) => (current?.id === row.id ? row : current));
          if (row.id === watchId.current && row.state === "succeeded") {
            watchId.current = null;
            showToast("Run finished.", row.resultsSite?.available ? row.resultsSite.openUrl : null);
          } else if (
            row.id === watchId.current &&
            (row.state === "failed" || row.state === "cancelled")
          ) {
            watchId.current = null;
            showToast(row.error?.message || row.message || "The run stopped.");
          }
          if (row.state === "queued" || row.state === "running") {
            timer = window.setTimeout(tick, 2000);
          }
        })
        .catch(() => undefined);
    };
    timer = window.setTimeout(tick, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [plugin.id, projectId, runId]);

  async function onRun() {
    const next = configOnProject();
    if (!next) return;
    const label = (next.runLabel || "").trim();
    const withLabel = label
      ? { ...next, runLabel: label.slice(0, 120) }
      : {
          ...next,
          runLabel: defaultPluginRunLabel(runs.length + 1),
        };
    setConfig((current) => ({ ...current, runLabel: withLabel.runLabel }));
    setBusy(true);
    try {
      const started = await startPluginRun(projectId, plugin.id, withLabel);
      watchId.current = started.id;
      setRunId(started.id);
      setRunStatus(started);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not start the run");
    } finally {
      setBusy(false);
    }
  }

  async function onCheck() {
    const next = configOnProject();
    if (!next) return;
    setBusy(true);
    try {
      const result: PluginCheckResult = await checkPluginInputs(projectId, plugin.id, next);
      setSlotChecks(slotChecksFromReport(result.plugin));
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not check the inputs");
    } finally {
      setBusy(false);
    }
  }

  async function onCancel() {
    if (!runId) return;
    setBusy(true);
    try {
      setRunStatus(await cancelPluginRun(projectId, plugin.id, runId));
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not cancel the run");
    } finally {
      setBusy(false);
    }
  }

  function loadSavedPreset(preset: PluginPresetRow) {
    const loaded = configFromPreset(plugin, preset.config);
    const pruned = dropMissingLayers(loaded.config, sources);
    forgetCheck();
    setConfig(pruned.config);
    if (pruned.dropped.length) showToast(REMOVED_LAYER_TOAST);
    else showToast(droppedSettingsNotice(loaded.dropped) || `Loaded “${preset.name}”.`);
  }

  async function onDeletePreset(preset: PluginPresetRow) {
    setBusy(true);
    try {
      await deleteNamedPluginPreset(projectId, plugin.id, preset.id);
      setPresets((prev) => prev.filter((row) => row.id !== preset.id));
      showToast(`Deleted “${preset.name}”.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not delete the preset");
    } finally {
      setBusy(false);
    }
  }

  async function onSavePreset() {
    const name = presetName.trim();
    if (!name) return;
    setBusy(true);
    try {
      const saved = await saveNamedPluginPreset(projectId, plugin.id, name, config);
      setPresets((prev) => {
        const rest = prev.filter((row) => row.id !== saved.id && row.name !== saved.name);
        return [...rest, saved].sort((a, b) => a.name.localeCompare(b.name));
      });
      setPresetName("");
      showToast(`Saved “${saved.name}”.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not save the preset");
    } finally {
      setBusy(false);
    }
  }

  function changeParameter(key: string, value: unknown) {
    forgetCheck();
    setConfig((prev) => ({ ...prev, parameters: { ...prev.parameters, [key]: value } }));
  }

  function slotCard(slot: PluginSlot, parameters: PluginParameter[], stacked = false) {
    return (
      <SlotCard
        key={slot.key}
        projectId={projectId}
        pluginId={plugin.id}
        slot={slot}
        rows={config.slots[slot.key] || []}
        sources={sources}
        shareNote={slotShareNotes[slot.key]}
        fieldsBySource={fieldsBySource}
        valueIssues={valueIssues}
        check={slotChecks?.[slot.key] ?? null}
        issues={slotIssues[slot.key] || []}
        parameters={parameters}
        parameterValues={config.parameters}
        widgets={plugin.manifest?.ui?.widgets}
        stacked={stacked}
        onRows={(next) => updateSlot(slot.key, next)}
        onPatch={(sourceId, patch) => patchSlotRow(slot.key, sourceId, patch)}
        onField={(index, roleKey, fieldName) => updateField(slot.key, index, roleKey, fieldName)}
        onValue={(index, roleKey, value, canonical) => updateValue(slot.key, index, roleKey, value, canonical)}
        onIssue={(index, roleKey, issue) => {
          const issueKey = `${slot.key}:${index}:${roleKey}`;
          setValueIssues((prev) => (prev[issueKey] === issue ? prev : { ...prev, [issueKey]: issue }));
        }}
        onParameter={changeParameter}
        onSearchFocus={() => void refreshProjectLayers()}
      />
    );
  }

  function renderBlock(block: FormBlock, key: string) {
    if (block.type === "section") {
      return (
        <section key={key} className="space-y-1.5">
          <h3 className="text-[13px] font-semibold text-[var(--pp-fg)]">{block.title}</h3>
          {block.blocks.map((child, index) => renderBlock(child, `${key}-${index}`))}
        </section>
      );
    }
    if (block.type === "presets") {
      return <div key={key}>{presetPicker()}</div>;
    }
    if (block.type === "slots") {
      return (
        <div key={key} className={block.columns === 2 ? "grid grid-cols-1 gap-2 sm:grid-cols-2" : "space-y-1.5"}>
          {block.keys.map((slotKey) => {
            const slot = slots.find((row) => row.key === slotKey);
            return slot ? slotCard(slot, [], block.columns === 2) : null;
          })}
        </div>
      );
    }
    const parameters = (plugin.manifest?.parameters || []).filter(
      (parameter) => block.keys.includes(parameter.key) && parameterVisible(parameter),
    );
    return (
      <ParameterGroup
        key={key}
        parameters={parameters}
        values={config.parameters}
        widgets={plugin.manifest?.ui?.widgets}
        columns={block.columns}
        onChange={changeParameter}
      />
    );
  }

  const slotKeys = slots.map((slot) => slot.key);
  function parameterVisible(parameter: PluginParameter) {
    return parameterIsActive(parameter, config, slotKeys, plugin.manifest?.parameters || []);
  }
  function presetPicker() {
    return (
      <div className="space-y-6">
        {manifestPresets.length ? (
          <section className="space-y-2">
            <h3 className="text-[13px] font-semibold text-[var(--pp-fg)]">Recipe</h3>
            <label className="flex items-center gap-2 text-[12px] text-[var(--pp-muted)]">
              Recipe
              <select
                aria-label="Recipe"
                value={activePreset || ""}
                onChange={(event) => {
                  const preset = manifestPresets.find((row) => row.id === event.target.value);
                  if (!preset) return;
                  forgetCheck();
                  setConfig((prev) => ({ ...prev, parameters: presetParameters(plugin, preset) }));
                }}
                className="h-8 rounded border border-[var(--pp-border)] bg-[var(--pp-card)] px-2 text-[13px] text-[var(--pp-fg)]"
              >
                <option value="">Custom</option>
                {manifestPresets.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {preset.label}
                  </option>
                ))}
              </select>
              {activePresetRow?.description ? (
                <InfoTip label="Recipe details">{activePresetRow.description}</InfoTip>
              ) : null}
            </label>
          </section>
        ) : null}
        <section className="space-y-2">
          <h3 className="text-[13px] font-semibold text-[var(--pp-fg)]">Saved Presets</h3>
          {presets.length ? (
            <ul className="divide-y divide-[var(--pp-border)] rounded-md border border-[var(--pp-border)] bg-[var(--pp-card)]">
              {presets.map((preset) => (
                <li key={preset.id} className="flex items-center gap-2 px-3 py-2">
                  <span className="min-w-0 flex-1 truncate text-[13px] text-[var(--pp-fg)]">{preset.name}</span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => loadSavedPreset(preset)}
                    className="h-8 rounded border border-[var(--pp-border)] bg-[var(--pp-card)] px-3 text-[12px] font-medium text-[var(--pp-fg)] disabled:opacity-50"
                  >
                    Load
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void onDeletePreset(preset)}
                    className="h-8 rounded border border-[var(--pp-border)] bg-[var(--pp-card)] px-3 text-[12px] font-medium text-[var(--pp-fg)] disabled:opacity-50"
                  >
                    Delete
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[12px] text-[var(--pp-muted)]">No saved presets.</p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={presetName}
              onChange={(event) => setPresetName(event.target.value)}
              placeholder="Preset Name"
              aria-label="Preset Name"
              className="h-8 rounded border border-[var(--pp-border)] bg-[var(--pp-card)] px-2 text-[13px] text-[var(--pp-fg)]"
            />
            <button
              type="button"
              disabled={busy || !presetName.trim()}
              onClick={() => void onSavePreset()}
              className="h-8 rounded border border-[var(--pp-border)] bg-[var(--pp-card)] px-3 text-[12px] font-medium text-[var(--pp-fg)] disabled:opacity-50"
            >
              Save Preset
            </button>
          </div>
        </section>
      </div>
    );
  }
  const formTabs = layoutPluginForm(slots, plugin.manifest?.parameters || [], plugin.manifest?.ui?.tabs);
  const manifestPresets = plugin.manifest?.ui?.presets || [];
  const activePreset = matchingPresetId(plugin, config, manifestPresets);
  const activePresetRow = manifestPresets.find((preset) => preset.id === activePreset);
  const visibleTabs = (formTabs || [])
    .map((tab) => ({
      ...tab,
      blocks: tab.blocks.flatMap((block) => pruneBlock(block, (parameterKey) => {
        const parameter = (plugin.manifest?.parameters || []).find((row) => row.key === parameterKey);
        return Boolean(parameter && parameterVisible(parameter));
      })),
    }))
    .filter((tab) => tab.blocks.length > 0);
  const activeTab = visibleTabs.find((tab) => tab.id === tabId) || visibleTabs[0] || null;
  const presetsPlaced = (formTabs || []).some((tab) => tab.blocks.some(blockContainsPresets));
  const ribbon = [
    ...(formTabs
      ? visibleTabs.map((tab) => ({ id: tab.id, label: tab.label, title: tab.description }))
      : [{ id: "__form", label: "Configuration", title: null as string | null }]),
    ...(presetsPlaced ? [] : [{ id: "__presets", label: "Presets", title: "Recipes and saved presets" }]),
    ...(pluginsOn ? [{ id: "__runs", label: "Past Runs", title: "Earlier runs" }] : []),
  ];
  const selectedRibbon = ribbon.find((tab) => tab.id === tabId) || ribbon[0];
  const showingPresets = selectedRibbon?.id === "__presets";
  const showingPast = selectedRibbon?.id === "__runs";
  const running = runStatus?.state === "queued" || runStatus?.state === "running";
  const progress = Math.max(0, Math.min(100, Math.round((runStatus?.progress || 0) * 100)));

  async function askDelete(run: PluginRunStatus) {
    setRemoval({ run, preview: null, deleteLayers: true });
    try {
      const preview = await fetchPluginRunRemoval(projectId, plugin.id, run.id);
      setRemoval((current) =>
        current && current.run.id === run.id ? { ...current, preview } : current,
      );
    } catch (err) {
      setRemoval(null);
      showToast(err instanceof Error ? err.message : "Could not prepare that delete");
    }
  }

  async function confirmDelete() {
    if (!removal?.preview) return;
    const maps = removal.preview.publishedMaps;
    setBusy(true);
    try {
      await deletePluginRun(projectId, plugin.id, removal.run.id, {
        deleteResultLayers: removal.deleteLayers,
        acknowledgePublishedMaps: removal.deleteLayers && maps.length > 0,
      });
      const removedId = removal.run.id;
      setRuns((current) => current.filter((row) => row.id !== removedId));
      setPastDetail((current) => (current?.id === removedId ? null : current));
      setPastId((current) => (current === removedId ? null : current));
      if (runId === removedId) {
        watchId.current = null;
        setRunId(null);
        setRunStatus(null);
      }
      setRemoval(null);
      showToast("Run deleted.");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not delete the run");
    } finally {
      setBusy(false);
    }
  }

  function openPast(run: PluginRunStatus) {
    setPastId(run.id);
    setPastDetail(run);
    void fetchPluginRun(projectId, plugin.id, run.id)
      .then((row) => setPastDetail((current) => (current?.id === run.id ? row : current)))
      .catch(() => undefined);
  }

  if (!hydrated) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 text-[13px] text-[var(--pp-muted)]">
        <Loader2 className="size-5 animate-spin" strokeWidth={1.75} />
        Loading Configuration
      </div>
    );
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-end justify-between gap-3 border-b border-[var(--pp-border)] bg-[var(--pp-bg)] pl-2 pr-3">
        <div role="tablist" className="flex min-w-0 flex-wrap">
          {ribbon.map((tab) => {
            const on = tab.id === selectedRibbon?.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={on}
                title={tab.title || undefined}
                onClick={() => setTabId(tab.id)}
                className={`-mb-px border-b-2 px-2.5 py-2 text-xs font-medium ${
                  on
                    ? "border-sky-600 text-[var(--pp-fg)]"
                    : "border-transparent text-[var(--pp-muted)] hover:text-[var(--pp-fg)]"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
        <div className="flex shrink-0 items-center gap-2 py-1">
          <label className="hidden min-w-0 items-center gap-1.5 sm:flex">
            <span className="shrink-0 text-[11px] text-[var(--pp-muted)]">Run Label</span>
            <input
              value={config.runLabel || ""}
              onChange={(event) =>
                setConfig((current) => ({
                  ...current,
                  runLabel: event.target.value.slice(0, 120),
                }))
              }
              placeholder={defaultPluginRunLabel(runs.length + 1)}
              aria-label="Run Label"
              disabled={busy || running}
              className="h-8 w-44 rounded border border-[var(--pp-border)] bg-[var(--pp-card)] px-2 text-[12px] text-[var(--pp-fg)] disabled:opacity-50"
            />
          </label>
          <button
            type="button"
            disabled={busy}
            onClick={() => void onCheck()}
            className="h-8 rounded border border-[var(--pp-border)] bg-[var(--pp-card)] px-3 text-[12px] font-medium text-[var(--pp-fg)] disabled:opacity-50"
          >
            Check Inputs
          </button>
          {running ? (
            <button
              type="button"
              disabled={busy || !runId}
              onClick={() => void onCancel()}
              className="h-8 rounded border border-[var(--pp-border)] bg-[var(--pp-card)] px-3 text-[12px] font-medium text-[var(--pp-fg)] disabled:opacity-50"
            >
              Cancel
            </button>
          ) : null}
          <button
            type="button"
            disabled={issues.length > 0 || busy || running}
            onClick={() => void onRun()}
            className="inline-flex h-8 items-center gap-1.5 rounded bg-[var(--pp-fg)] px-3 text-[12px] font-medium text-[var(--pp-bg)] disabled:opacity-50"
          >
            {running ? <Loader2 className="size-3.5 animate-spin" strokeWidth={1.75} /> : null}
            Run
          </button>
        </div>
      </div>
      {running ? (
        <div
          className="h-0.5 bg-zinc-200"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress}
        >
          <div className="h-full bg-sky-600" style={{ width: `${progress}%` }} />
        </div>
      ) : null}
      <div className="no-scrollbar relative min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {showingPast ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[14rem_minmax(0,1fr)]">
            <PluginRunList runs={runs} selectedId={pastId} onSelect={openPast} onDelete={(run) => void askDelete(run)} />
            {pastDetail ? (
              <PastRunDetail run={pastDetail} projectId={projectId} pluginId={plugin.id} />
            ) : (
              <p className="text-[12px] text-[var(--pp-muted)]">Select a run.</p>
            )}
          </div>
        ) : showingPresets ? (
          presetPicker()
        ) : formTabs ? (
          activeTab ? (
            <div className="space-y-2">
              {activeTab.blocks.map((block, index) => renderBlock(block, String(index)))}
            </div>
          ) : null
        ) : (
          <>
            <div className="space-y-3">
              {slots.map((slot) => slotCard(slot, visibleParameters(plugin, config, slot.key)))}
            </div>
            {namedParameterGroups(plugin).map((group) => (
              <section key={group}>
                <h3 className="text-[13px] font-semibold text-[var(--pp-fg)]">{group}</h3>
                <ParameterGroup
                  parameters={visibleParameters(plugin, config, group)}
                  values={config.parameters}
                  widgets={plugin.manifest?.ui?.widgets}
                  onChange={changeParameter}
                />
              </section>
            ))}
            {visibleParameters(plugin, config, "").length ? (
              <section>
                <h3 className="text-[13px] font-semibold text-[var(--pp-fg)]">Parameters</h3>
                <ParameterGroup
                  parameters={visibleParameters(plugin, config, "")}
                  values={config.parameters}
                  widgets={plugin.manifest?.ui?.widgets}
                  onChange={changeParameter}
                />
              </section>
            ) : null}
          </>
        )}

        {removal ? (
          <DeleteRunDialog
            preview={removal.preview}
            deleteLayers={removal.deleteLayers}
            busy={busy}
            onDeleteLayers={(deleteLayers) =>
              setRemoval((current) => (current ? { ...current, deleteLayers } : current))
            }
            onCancel={() => setRemoval(null)}
            onConfirm={() => void confirmDelete()}
          />
        ) : null}
        {toast ? (
          <div
            role="status"
            className="sticky bottom-2 z-20 flex items-center justify-between gap-3 rounded-md border border-[var(--pp-border)] bg-[var(--pp-card)] px-3 py-2 text-[12px] text-[var(--pp-fg)] shadow-lg"
          >
            <span>{toast.text}</span>
            {toast.href ? (
              <a className="shrink-0 font-medium text-sky-700 underline" href={toast.href} target="_blank" rel="noreferrer">
                Open Results Map
              </a>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
