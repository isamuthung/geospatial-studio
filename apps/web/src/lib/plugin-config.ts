import { parameterShown } from "@/lib/plugin-ui-hints";
import { prefixOk, profileAccepts, rolesFor } from "@/lib/plugin-profiles";
import type { PluginCatalogItem, PluginFieldRole, PluginParameter, PluginSlot } from "@/lib/plugins";
import { keepProjectLayers } from "@/lib/plugin-project-layers";

export { REMOVED_LAYER_TOAST } from "@/lib/plugin-project-layers";

export const IGNORE_VALUE = "__ignore__";

export type PluginSourceOption = {
  sourceKind: "project_layer" | "catalog_source";
  sourceId: string;
  name: string;
  kind: "vector" | "raster";
  geometry: "point" | "line" | "polygon" | "mixed" | null;
  featureCount: number | null;
  rasterWidth: number | null;
  rasterHeight: number | null;
};

export type PluginFieldInfo = { name: string; type: string };

export type SlotAssignment = {
  sourceKind: "project_layer" | "catalog_source";
  sourceId: string;
  fieldMap: Record<string, string>;
  valueMap: Record<string, Record<string, string>>;
  /** Set for an `any` slot entry so the job file matches the layer. */
  layerKind?: "vector" | "raster";
  geometry?: string | null;
  profile?: string;
  prefix?: string;
  options?: Record<string, unknown>;
  /** Other profiles the plug-in suggested, most likely first. */
  alternatives?: string[];
};

export type PluginFormConfig = {
  slots: Record<string, SlotAssignment[]>;
  parameters: Record<string, unknown>;
  /** Optional label for this run; result layers become "{label} · {output}". */
  runLabel?: string;
};

/** Default Past Runs / layer prefix when the user leaves Run Label blank. */
export function defaultPluginRunLabel(runIndex: number, when: Date = new Date()): string {
  const hour12 = when.getHours() % 12 || 12;
  const suffix = when.getHours() >= 12 ? "p" : "a";
  const timeBit = `${when.toLocaleString(undefined, { month: "short" })} ${when.getDate()}, ${hour12}:${String(when.getMinutes()).padStart(2, "0")}${suffix}`;
  return `Run ${Math.max(1, runIndex)} · ${timeBit}`;
}

/** One line per slot when a layer is also chosen in a different slot. */
export function sharedSlotNotes(
  slots: { key: string; label: string }[],
  config: PluginFormConfig,
  sources: { sourceKind: string; sourceId: string; name: string }[],
): Record<string, string> {
  const notes: Record<string, string> = {};
  for (const slot of slots) {
    const lines: string[] = [];
    for (const row of config.slots[slot.key] || []) {
      if (!row.sourceId) continue;
      const others = slots.filter((other) => {
        if (other.key === slot.key) return false;
        return (config.slots[other.key] || []).some(
          (item) => item.sourceKind === row.sourceKind && item.sourceId === row.sourceId,
        );
      });
      if (!others.length) continue;
      const source = sources.find(
        (item) => item.sourceKind === row.sourceKind && item.sourceId === row.sourceId,
      );
      const label = source?.name || "This layer";
      const where = others.map((item) => item.label).join(" and ");
      const line = `${label} is also used for ${where}.`;
      if (!lines.includes(line)) lines.push(line);
    }
    if (lines.length) notes[slot.key] = lines.join(" ");
  }
  return notes;
}

export type PluginPresetRow = {
  id: string;
  name: string;
  isAutosave: boolean;
  config: PluginFormConfig;
  updatedAt: string | null;
};

export type PluginCheckResult = {
  ok: boolean;
  issues: string[];
  note: string | null;
  /** ValidationReport from the plug-in, including per-slot status. Null when the form never reached it. */
  plugin: { slots?: Record<string, { status?: string; messages?: string[] }> } | null;
};

function slotsOf(plugin: PluginCatalogItem): PluginSlot[] {
  return plugin.manifest?.inputs || [];
}

function parametersOf(plugin: PluginCatalogItem): PluginParameter[] {
  return plugin.manifest?.parameters || [];
}

export function emptyPluginConfig(plugin: PluginCatalogItem): PluginFormConfig {
  const parameters: Record<string, unknown> = {};
  for (const param of parametersOf(plugin)) {
    if (param.type === "enum_list") {
      const raw = param.default;
      parameters[param.key] = Array.isArray(raw) ? raw : raw == null || raw === "" ? [] : [raw];
      continue;
    }
    parameters[param.key] =
      param.default ??
      (param.type === "boolean" ? false : param.type === "int_list" ? "" : "");
  }
  return { slots: {}, parameters, runLabel: "" };
}

export function configFromPreset(
  plugin: PluginCatalogItem,
  raw: unknown,
): { config: PluginFormConfig; dropped: string[] } {
  const base = emptyPluginConfig(plugin);
  const dropped: string[] = [];
  if (!raw || typeof raw !== "object") return { config: base, dropped };
  const record = raw as {
    slots?: unknown;
    parameters?: unknown;
    outputs?: unknown;
    runLabel?: unknown;
  };
  const knownSlots = new Set(slotsOf(plugin).map((slot) => slot.key));
  const slots: Record<string, SlotAssignment[]> = {};
  if (record.slots && typeof record.slots === "object") {
    for (const key of Object.keys(record.slots as Record<string, unknown>)) {
      if (!knownSlots.has(key)) dropped.push(key);
    }
    for (const slot of slotsOf(plugin)) {
      const rows = (record.slots as Record<string, unknown>)[slot.key];
      if (!Array.isArray(rows)) continue;
      const parsed = rows
        .map((row) => parseAssignment(row))
        .filter((row): row is SlotAssignment => row !== null);
      if (parsed.length) slots[slot.key] = slot.multiple ? parsed : parsed.slice(0, 1);
    }
  }
  const knownParameters = new Set(parametersOf(plugin).map((param) => param.key));
  const parameters = { ...base.parameters };
  if (record.parameters && typeof record.parameters === "object") {
    const saved = record.parameters as Record<string, unknown>;
    for (const key of Object.keys(saved)) {
      if (!knownParameters.has(key)) dropped.push(key);
    }
    for (const param of parametersOf(plugin)) {
      if (param.key in saved) parameters[param.key] = saved[param.key];
    }
  }
  const knownOutputs = new Set((plugin.manifest?.outputs || []).map((output) => output.key));
  const outputKeys = outputNames(record.outputs);
  for (const key of outputKeys) {
    if (!knownOutputs.has(key)) dropped.push(key);
  }
  const runLabel =
    typeof record.runLabel === "string" ? record.runLabel.slice(0, 120) : base.runLabel || "";
  return { config: { slots, parameters, runLabel }, dropped };
}

function outputNames(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.filter((item): item is string => typeof item === "string" && item.trim() !== "");
  }
  if (raw && typeof raw === "object") return Object.keys(raw as Record<string, unknown>);
  return [];
}

export const DROPPED_SETTINGS_TOAST = "Some saved settings no longer apply";

export function droppedSettingsNotice(dropped: string[]): string | null {
  if (!dropped.length) return null;
  return DROPPED_SETTINGS_TOAST;
}

function parseAssignment(row: unknown): SlotAssignment | null {
  if (!row || typeof row !== "object") return null;
  const item = row as SlotAssignment;
  if (item.sourceKind !== "project_layer" && item.sourceKind !== "catalog_source") return null;
  if (!item.sourceId) return null;
  const layerKind = item.layerKind === "raster" || item.layerKind === "vector" ? item.layerKind : undefined;
  return {
    sourceKind: item.sourceKind,
    sourceId: item.sourceId,
    fieldMap: item.fieldMap && typeof item.fieldMap === "object" ? item.fieldMap : {},
    valueMap: item.valueMap && typeof item.valueMap === "object" ? item.valueMap : {},
    layerKind,
    geometry: typeof item.geometry === "string" ? item.geometry : null,
    profile: typeof item.profile === "string" ? item.profile : undefined,
    prefix: typeof item.prefix === "string" ? item.prefix : undefined,
    options: item.options && typeof item.options === "object" ? item.options : undefined,
    alternatives: Array.isArray(item.alternatives)
      ? item.alternatives.filter((entry): entry is string => typeof entry === "string")
      : undefined,
  };
}

/** Drop layers that are not on the project anymore. Catalog picks are not offered. */
export function dropMissingLayers(
  config: PluginFormConfig,
  sources: PluginSourceOption[],
): { config: PluginFormConfig; dropped: string[] } {
  const names = new Map(sources.map((source) => [`${source.sourceKind}:${source.sourceId}`, source.name]));
  const dropped: string[] = [];
  const slots: Record<string, SlotAssignment[]> = {};
  for (const [key, rows] of Object.entries(config.slots)) {
    const pruned = keepProjectLayers(rows, sources);
    for (const id of pruned.removed) {
      const row = rows.find((item) => item.sourceId === id);
      dropped.push(names.get(`${row?.sourceKind}:${id}`) || id);
    }
    if (pruned.kept.length) slots[key] = pruned.kept;
  }
  return { config: { ...config, slots }, dropped };
}

export function suggestField(role: PluginFieldRole, fields: PluginFieldInfo[]): string {
  for (const hint of role.suggest || []) {
    const hit = fields.find((field) => field.name.toLowerCase() === hint.toLowerCase());
    if (hit) return hit.name;
  }
  return "";
}

export function sourceKey(row: { sourceKind: string; sourceId: string }): string {
  return `${row.sourceKind}:${row.sourceId}`;
}

export function sourcesForSlot(slot: PluginSlot, sources: PluginSourceOption[]): PluginSourceOption[] {
  const project = sources.filter((source) => source.sourceKind === "project_layer");
  if (slot.kind === "any") {
    return project.filter((source) =>
      (slot.profiles || []).some((profile) =>
        profileAccepts(profile, { kind: source.kind, geometry: source.geometry }),
      ),
    );
  }
  return project.filter((source) => {
    if (slot.kind === "raster") return source.kind === "raster";
    if (source.kind !== "vector") return false;
    if (!slot.geometry || !source.geometry || source.geometry === "mixed") return true;
    return source.geometry === slot.geometry;
  });
}

export function parameterIsActive(
  parameter: PluginParameter,
  config: PluginFormConfig,
  slotKeys?: Iterable<string>,
  all?: PluginParameter[],
): boolean {
  const known = slotKeys ? new Set(slotKeys) : undefined;
  const slotHasLayer = (slot: string) => (config.slots[slot] || []).some((row) => Boolean(row.sourceId));
  if (parameter.visibleWhen?.length && all) {
    return parameterShown(parameter, all, config.parameters, slotHasLayer, known);
  }
  if (!parameter.dependsOn) return true;
  if (known && !known.has(parameter.dependsOn)) return true;
  return slotHasLayer(parameter.dependsOn);
}

export function radiusText(radius: number | null): string {
  if (radius == null) return "Context uses the project study area.";
  return `Context radius ${radius} m.`;
}

export function sourceDetail(source: PluginSourceOption): string {
  if (source.kind === "raster" && source.rasterWidth && source.rasterHeight) {
    return `${source.rasterWidth}×${source.rasterHeight}`;
  }
  if (source.featureCount != null) {
    return `${source.featureCount.toLocaleString()} features`;
  }
  return source.geometry || source.kind;
}

function parseIntList(value: unknown): number[] | null {
  if (Array.isArray(value)) {
    if (value.every((item) => typeof item === "number" && Number.isInteger(item))) {
      return value as number[];
    }
    return null;
  }
  if (typeof value !== "string") return null;
  const parts = value.split(",").map((part) => part.trim()).filter(Boolean);
  if (!parts.length) return value.trim() ? null : [];
  if (parts.some((part) => !/^-?\d+$/.test(part))) return null;
  return parts.map((part) => Number(part));
}

export function pluginSlotIssues(
  plugin: PluginCatalogItem,
  config: PluginFormConfig,
  fieldsBySource: Record<string, PluginFieldInfo[] | undefined>,
): Record<string, string[]> {
  const bySlot: Record<string, string[]> = {};
  const add = (key: string, message: string) => {
    const list = bySlot[key] || [];
    list.push(message);
    bySlot[key] = list;
  };
  const slots = [...slotsOf(plugin)].sort((a, b) => Number(b.required) - Number(a.required));
  const seenPrefixes = new Set<string>();
  for (const slot of slots) {
    const rows = config.slots[slot.key] || [];
    if (slot.required && rows.length === 0) add(slot.key, `${slot.label} needs a layer.`);
    if (!slot.multiple && rows.length > 1) add(slot.key, `${slot.label} accepts one layer.`);
    if (slot.kind === "any") {
      const reserved = new Set(slot.reservedPrefixes || []);
      rows.forEach((row, index) => {
        const where = `${slot.label} layer ${index + 1}`;
        const profile = (slot.profiles || []).find((item) => item.id === row.profile);
        const shape = { kind: row.layerKind || "vector", geometry: row.geometry };
        if (!profile || !profileAccepts(profile, shape)) {
          add(slot.key, `${where} needs a profile for this layer.`);
        }
        const prefix = (row.prefix || "").trim();
        if (!prefixOk(prefix) || reserved.has(prefix) || seenPrefixes.has(prefix)) {
          add(slot.key, `${where} needs a unique prefix of lowercase letters, numbers, and underscores.`);
        } else {
          seenPrefixes.add(prefix);
        }
        const fields = fieldsBySource[sourceKey(row)];
        for (const role of rolesFor(slot, row.profile)) {
          const chosen = row.fieldMap[role.key] || "";
          if (role.required && !chosen) add(slot.key, `${role.label} on ${where} needs a field.`);
          else if (chosen && fields && !fields.some((field) => field.name === chosen)) {
            add(slot.key, `${role.label} on ${where} is mapped to a field that is not on this layer.`);
          }
        }
      });
      continue;
    }
    if (slot.kind !== "vector") continue;
    for (const row of rows) {
      const fields = fieldsBySource[sourceKey(row)];
      for (const role of slot.fieldRoles) {
        const chosen = row.fieldMap[role.key] || "";
        if (role.required && !chosen) {
          add(slot.key, `${role.label} on ${slot.label} needs a field.`);
          continue;
        }
        if (!chosen) continue;
        if (fields && !fields.some((field) => field.name === chosen)) {
          add(slot.key, `${role.label} on ${slot.label} is mapped to a field that is not on this layer.`);
        }
      }
    }
  }
  const slotKeys = slotsOf(plugin).map((slot) => slot.key);
  for (const param of parametersOf(plugin)) {
    if (!parameterIsActive(param, config, slotKeys)) continue;
    if (!(param.key in config.parameters)) continue;
    const value = config.parameters[param.key];
    const note = (message: string) => add(`param:${param.key}`, message);
    if (param.type === "integer") {
      if (typeof value !== "number" || !Number.isInteger(value)) note(`${param.label} must be a whole number.`);
      else rangeIssue(param.label, value, param.min, param.max).forEach(note);
    } else if (param.type === "number") {
      if (typeof value !== "number" || Number.isNaN(value)) note(`${param.label} must be a number.`);
      else rangeIssue(param.label, value, param.min, param.max).forEach(note);
    } else if (param.type === "boolean" && typeof value !== "boolean") {
      note(`${param.label} must be on or off.`);
    } else if (param.type === "enum" && !(param.options || []).includes(value)) {
      note(`${param.label} must be one of the listed choices.`);
    } else if (param.type === "enum_list") {
      const allowed = new Set((param.options || []).map((option) => String(option)));
      if (!Array.isArray(value) || value.some((item) => !allowed.has(String(item)))) {
        note(`${param.label} must use the listed choices.`);
      }
    } else if (param.type === "int_list") {
      const parsed = parseIntList(value);
      if (parsed === null) note(`${param.label} must be whole numbers separated by commas.`);
      else {
        for (const item of parsed) rangeIssue(`${param.label} (${item})`, item, param.min, param.max).forEach(note);
      }
    }
  }
  return bySlot;
}

export function pluginFormIssues(
  plugin: PluginCatalogItem,
  config: PluginFormConfig,
  fieldsBySource: Record<string, PluginFieldInfo[] | undefined>,
  valueIssues: string[],
): string[] {
  return [...Object.values(pluginSlotIssues(plugin, config, fieldsBySource)).flat(), ...valueIssues.filter(Boolean)];
}

function rangeIssue(label: string, value: number, min: number | null, max: number | null): string[] {
  if (min != null && value < min) return [`${label} must be at least ${min}.`];
  if (max != null && value > max) return [`${label} must be at most ${max}.`];
  return [];
}

async function readJson<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => null)) as T | { detail?: string } | null;
  if (!res.ok) {
    const detail = data && typeof data === "object" && "detail" in data ? data.detail : null;
    throw new Error(typeof detail === "string" ? detail : "The plug-in request failed");
  }
  return data as T;
}

export async function fetchPluginSources(projectId: string): Promise<PluginSourceOption[]> {
  const res = await fetch(`/api/projects/${projectId}/plugins/sources`);
  const data = await readJson<PluginSourceOption[]>(res);
  return Array.isArray(data) ? data : [];
}

export type ProfileSuggestion = {
  profile: string;
  prefix: string;
  fieldMap: Record<string, string>;
  valueMap: Record<string, Record<string, string>>;
  options: Record<string, unknown>;
  alternatives: string[];
  reasons: string[];
  fallback: boolean;
};

export async function suggestPluginProfile(
  projectId: string,
  pluginId: string,
  body: { slot: string; sourceId: string; takenPrefixes: string[] },
): Promise<ProfileSuggestion> {
  const res = await fetch(`/api/projects/${projectId}/plugins/${pluginId}/profiles/suggest`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sourceKind: "project_layer", ...body }),
  });
  return readJson(res);
}

export async function fetchPluginFields(
  projectId: string,
  sourceKind: string,
  sourceId: string,
): Promise<PluginFieldInfo[]> {
  const params = new URLSearchParams({ sourceKind, sourceId });
  const res = await fetch(`/api/projects/${projectId}/plugins/fields?${params}`);
  const data = await readJson<PluginFieldInfo[]>(res);
  return Array.isArray(data) ? data : [];
}

export async function fetchPluginValues(
  projectId: string,
  sourceKind: string,
  sourceId: string,
  field: string,
): Promise<{ values: { value: string; count: number }[]; truncated: boolean }> {
  const params = new URLSearchParams({ sourceKind, sourceId, field });
  const res = await fetch(`/api/projects/${projectId}/plugins/values?${params}`);
  return readJson(res);
}

export async function fetchPluginPresets(
  projectId: string,
  pluginId: string,
): Promise<{ last: PluginPresetRow | null; presets: PluginPresetRow[] }> {
  const res = await fetch(`/api/projects/${projectId}/plugins/${pluginId}/presets`);
  return readJson(res);
}

export async function saveLastPluginConfig(
  projectId: string,
  pluginId: string,
  config: PluginFormConfig,
): Promise<void> {
  const res = await fetch(`/api/projects/${projectId}/plugins/${pluginId}/presets/last`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ config }),
  });
  await readJson(res);
}

export async function saveNamedPluginPreset(
  projectId: string,
  pluginId: string,
  name: string,
  config: PluginFormConfig,
): Promise<PluginPresetRow> {
  const res = await fetch(`/api/projects/${projectId}/plugins/${pluginId}/presets`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, config }),
  });
  return readJson(res);
}

export async function deleteNamedPluginPreset(
  projectId: string,
  pluginId: string,
  presetId: string,
): Promise<void> {
  const res = await fetch(`/api/projects/${projectId}/plugins/${pluginId}/presets/${presetId}`, {
    method: "DELETE",
  });
  await readJson(res);
}

export type PluginReportSummary = {
  counts: Record<string, number>;
  warnings: Array<{ code: string; message: string; count: number | null }>;
  metrics: Array<{ name: string; value: string }>;
  modelVersion: string | null;
  fields: Array<{
    layer: string;
    name: string;
    type: string | null;
    units: string | null;
    description: string;
  }>;
  rasters: Array<{
    key: string;
    band: string | null;
    units: string | null;
    nodata: number | null;
    description: string;
  }>;
  styleNotes: string[];
  inputsMissing: string[];
  skipReasons: Record<string, number>;
};

export type PluginResultsSite = {
  available: boolean;
  label: string;
  containsPropertyData: boolean;
  shared: boolean;
  openUrl: string;
  shareUrl: string | null;
};

export type PluginRunStatus = {
  id: string;
  state: string;
  phase: string | null;
  progress: number;
  message: string | null;
  jobId: string | null;
  error: { code?: string; message?: string } | null;
  phases: Array<{ phase: string; progress: number; message: string; at: string }>;
  outputLayerIds: string[];
  layers: Array<{
    id: string;
    title: string;
    featureCount: number;
    catalogLayerId: string;
    kind?: string | null;
    units?: string | null;
    crs?: string | null;
  }>;
  runLabel?: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  report: PluginReportSummary | null;
  resultsSite?: PluginResultsSite | null;
};

export async function startPluginRun(
  projectId: string,
  pluginId: string,
  config: PluginFormConfig,
): Promise<PluginRunStatus> {
  const res = await fetch(`/api/projects/${projectId}/plugins/${pluginId}/runs`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ config }),
  });
  return readJson(res);
}

export async function fetchPluginRuns(
  projectId: string,
  pluginId: string,
): Promise<PluginRunStatus[]> {
  const res = await fetch(`/api/projects/${projectId}/plugins/${pluginId}/runs`);
  const data = await readJson<PluginRunStatus[]>(res);
  return Array.isArray(data) ? data : [];
}

export async function cancelPluginRun(
  projectId: string,
  pluginId: string,
  runId: string,
): Promise<PluginRunStatus> {
  const res = await fetch(`/api/projects/${projectId}/plugins/${pluginId}/runs/${runId}/cancel`, {
    method: "POST",
  });
  return readJson(res);
}

export async function sharePluginSite(
  projectId: string,
  pluginId: string,
  runId: string,
  acknowledgePropertyData: boolean,
): Promise<{ shareUrl: string | null; sharedBy: string; sharedAt: string; containsPropertyData: boolean }> {
  const res = await fetch(`/api/projects/${projectId}/plugins/${pluginId}/runs/${runId}/site/share`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ acknowledgePropertyData }),
  });
  return readJson(res);
}

export async function fetchPluginRun(
  projectId: string,
  pluginId: string,
  runId: string,
): Promise<PluginRunStatus> {
  const res = await fetch(`/api/projects/${projectId}/plugins/${pluginId}/runs/${runId}`);
  return readJson(res);
}

export type PluginRunRemoval = {
  inProgress: boolean;
  resultLayerCount: number;
  publishedMaps: string[];
  jobFolder: string;
  hasBundle: boolean;
  hasSite: boolean;
  hasShare: boolean;
};

export async function fetchPluginRunRemoval(
  projectId: string,
  pluginId: string,
  runId: string,
): Promise<PluginRunRemoval> {
  const res = await fetch(`/api/projects/${projectId}/plugins/${pluginId}/runs/${runId}/removal`);
  return readJson(res);
}

export async function deletePluginRun(
  projectId: string,
  pluginId: string,
  runId: string,
  body: { deleteResultLayers: boolean; acknowledgePublishedMaps: boolean },
): Promise<void> {
  const res = await fetch(`/api/projects/${projectId}/plugins/${pluginId}/runs/${runId}`, {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { detail?: string } | null;
    throw new Error(data?.detail || "Could not delete the run");
  }
}

export async function checkPluginInputs(
  projectId: string,
  pluginId: string,
  config: PluginFormConfig,
): Promise<PluginCheckResult> {
  const res = await fetch(`/api/projects/${projectId}/plugins/${pluginId}/check`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ config }),
  });
  return readJson(res);
}
