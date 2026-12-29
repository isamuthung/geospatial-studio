import type { PluginFormConfig } from "@/lib/plugin-config";
import type { PluginCatalogItem, PluginParameter } from "@/lib/plugins";

export type UiContentItem = {
  slots?: "required" | "optional" | string[];
  parameters?: string[];
  groups?: string[];
  section?: string;
  content?: UiContentItem[];
  presets?: boolean;
};

export type UiTabHint = {
  id: string;
  label: string;
  description?: string | null;
  columns?: number | null;
  content?: UiContentItem[];
};

export type UiPresetHint = {
  id: string;
  label: string;
  description?: string | null;
  parameters?: Record<string, unknown>;
};

export type FormBlock =
  | { type: "slots"; keys: string[]; columns: 1 | 2 }
  | { type: "parameters"; keys: string[]; columns: 1 | 2 }
  | { type: "section"; title: string; blocks: FormBlock[] }
  | { type: "presets" };

export type FormTab = {
  id: string;
  label: string;
  description: string | null;
  blocks: FormBlock[];
};

type LayoutSlot = { key: string; label: string; shortLabel?: string | null; required: boolean };
type LayoutParam = { key: string; group?: string | null };

const ITEM_KEYS = ["slots", "parameters", "groups", "section", "content"] as const;

function columnsFor(tabColumns: number | null | undefined, kind: "slots" | "parameters"): 1 | 2 {
  if (tabColumns === 1 || tabColumns === 2) return tabColumns;
  return kind === "parameters" ? 2 : 1;
}

function presentKeys(item: UiContentItem): string[] {
  const keys: string[] = ITEM_KEYS.filter((key) => item[key] != null);
  if (item.presets === true) keys.push("presets");
  return keys;
}

function explicitSets(tabs: UiTabHint[]): { slots: Set<string>; parameters: Set<string> } {
  const slots = new Set<string>();
  const parameters = new Set<string>();
  const walk = (items: UiContentItem[] | undefined, depth: number) => {
    for (const item of items || []) {
      if (typeof item.section === "string" && Array.isArray(item.content)) {
        if (depth === 0) walk(item.content, 1);
        continue;
      }
      if (presentKeys(item).length !== 1) continue;
      if (Array.isArray(item.slots)) item.slots.forEach((key) => slots.add(key));
      if (Array.isArray(item.parameters)) item.parameters.forEach((key) => parameters.add(key));
    }
  };
  for (const tab of tabs) walk(tab.content, 0);
  return { slots, parameters };
}

/** Tabs from ui hints. Null keeps the contract 0.2 layout. Unplaced slots and parameters go on More. */
export function layoutPluginForm(
  slots: LayoutSlot[],
  parameters: LayoutParam[],
  tabs: UiTabHint[] | null | undefined,
): FormTab[] | null {
  if (!tabs?.length) return null;
  const slotByKey = new Map(slots.map((slot) => [slot.key, slot]));
  const paramByKey = new Map(parameters.map((parameter) => [parameter.key, parameter]));
  const explicit = explicitSets(tabs);
  const placedSlots = new Set<string>();
  const placedParams = new Set<string>();

  function takeSlots(spec: UiContentItem["slots"], columns: 1 | 2): FormBlock | null {
    const keys: string[] = [];
    if (spec === "required" || spec === "optional") {
      for (const slot of slots) {
        if (slot.required !== (spec === "required")) continue;
        if (explicit.slots.has(slot.key) || placedSlots.has(slot.key)) continue;
        placedSlots.add(slot.key);
        keys.push(slot.key);
      }
    } else if (Array.isArray(spec)) {
      for (const key of spec) {
        if (!slotByKey.has(key) || placedSlots.has(key)) continue;
        placedSlots.add(key);
        keys.push(key);
      }
    }
    return keys.length ? { type: "slots", keys, columns } : null;
  }

  function takeParameters(spec: string[] | undefined, columns: 1 | 2): FormBlock | null {
    const keys: string[] = [];
    for (const key of spec || []) {
      if (!paramByKey.has(key) || placedParams.has(key)) continue;
      placedParams.add(key);
      keys.push(key);
    }
    return keys.length ? { type: "parameters", keys, columns } : null;
  }

  function takeGroups(names: string[] | undefined, columns: 1 | 2): FormBlock[] {
    const blocks: FormBlock[] = [];
    for (const name of names || []) {
      const keys = parameters
        .filter((parameter) => (parameter.group || "") === name)
        .map((parameter) => parameter.key)
        .filter((key) => !explicit.parameters.has(key) && !placedParams.has(key));
      keys.forEach((key) => placedParams.add(key));
      if (!keys.length) continue;
      const slot = slotByKey.get(name);
      const title = slot ? (slot.shortLabel?.trim() || slot.label) : name;
      blocks.push({ type: "section", title, blocks: [{ type: "parameters", keys, columns }] });
    }
    return blocks;
  }

  let presetsPlaced = false;

  function walk(items: UiContentItem[] | undefined, depth: number, columns: number | null | undefined): FormBlock[] {
    const blocks: FormBlock[] = [];
    for (const item of items || []) {
      if (typeof item.section === "string" && Array.isArray(item.content)) {
        if (depth > 0) continue;
        const inner = walk(item.content, 1, columns);
        if (inner.length) blocks.push({ type: "section", title: item.section, blocks: inner });
        continue;
      }
      if (presentKeys(item).length !== 1) continue;
      if (item.slots != null) {
        const block = takeSlots(item.slots, columnsFor(columns, "slots"));
        if (block) blocks.push(block);
      } else if (item.parameters) {
        const block = takeParameters(item.parameters, columnsFor(columns, "parameters"));
        if (block) blocks.push(block);
      } else if (item.groups) {
        blocks.push(...takeGroups(item.groups, columnsFor(columns, "parameters")));
      } else if (item.presets === true && !presetsPlaced) {
        presetsPlaced = true;
        blocks.push({ type: "presets" });
      }
    }
    return blocks;
  }

  const formTabs: FormTab[] = [];
  for (const tab of tabs) {
    if (!tab.id || !tab.label) continue;
    const blocks = walk(tab.content, 0, tab.columns);
    if (!blocks.length) continue;
    formTabs.push({
      id: tab.id,
      label: tab.label,
      description: tab.description?.trim() || null,
      blocks,
    });
  }

  const leftoverSlots = slots.map((slot) => slot.key).filter((key) => !placedSlots.has(key));
  const leftoverParams = parameters.map((parameter) => parameter.key).filter((key) => !placedParams.has(key));
  const more: FormBlock[] = [];
  if (leftoverSlots.length) more.push({ type: "slots", keys: leftoverSlots, columns: 1 });
  if (leftoverParams.length) {
    const groups: string[] = [];
    for (const key of leftoverParams) {
      const group = paramByKey.get(key)?.group || "";
      if (group && !groups.includes(group)) groups.push(group);
    }
    more.push(...takeGroups(groups, 2));
    const ungrouped = leftoverParams.filter((key) => !placedParams.has(key));
    if (ungrouped.length) more.push({ type: "parameters", keys: ungrouped, columns: 2 });
  }
  if (more.length) {
    formTabs.push({ id: "__more", label: "More", description: null, blocks: more });
  }
  return formTabs.length ? formTabs : null;
}

export type PluginWidget =
  | "select"
  | "radio"
  | "chips"
  | "toggle"
  | "checkbox"
  | "slider"
  | "number"
  | "checks"
  | "text"
  | "card_toggle";

export function widgetFor(parameter: PluginParameter, hint: string | null | undefined): PluginWidget {
  const numeric = parameter.type === "integer" || parameter.type === "number";
  const fits: Record<string, boolean> = {
    select: parameter.type === "enum",
    radio: parameter.type === "enum",
    chips: parameter.type === "enum_list",
    toggle: parameter.type === "boolean",
    card_toggle: parameter.type === "boolean",
    slider: numeric && parameter.min != null && parameter.max != null,
    number: numeric,
  };
  if (hint && fits[hint]) return hint as PluginWidget;
  if (parameter.type === "enum") return "select";
  if (parameter.type === "enum_list") return "checks";
  if (parameter.type === "boolean") return "checkbox";
  if (numeric) return "number";
  return "text";
}

function valuesEqual(left: unknown, right: unknown): boolean {
  if (Array.isArray(left) || Array.isArray(right)) {
    return JSON.stringify(left ?? []) === JSON.stringify(right ?? []);
  }
  return left === right;
}

function defaultParameters(plugin: PluginCatalogItem): Record<string, unknown> {
  const next: Record<string, unknown> = {};
  for (const parameter of plugin.manifest?.parameters || []) {
    if (parameter.type === "enum_list") {
      const raw = parameter.default;
      next[parameter.key] = Array.isArray(raw) ? raw : raw == null || raw === "" ? [] : [raw];
      continue;
    }
    next[parameter.key] =
      parameter.default ?? (parameter.type === "boolean" ? false : parameter.type === "int_list" ? "" : "");
  }
  return next;
}

export function presetParameters(plugin: PluginCatalogItem, preset: UiPresetHint): Record<string, unknown> {
  const next = defaultParameters(plugin);
  const byKey = new Map((plugin.manifest?.parameters || []).map((parameter) => [parameter.key, parameter]));
  for (const [key, value] of Object.entries(preset.parameters || {})) {
    const parameter = byKey.get(key);
    if (!parameter || !presetValueFits(parameter, value)) continue;
    next[key] = value;
  }
  return next;
}

function presetValueFits(parameter: PluginParameter, value: unknown): boolean {
  if (parameter.type === "boolean") return typeof value === "boolean";
  if (parameter.type === "integer") return typeof value === "number" && Number.isInteger(value) && inRange(value, parameter);
  if (parameter.type === "number") return typeof value === "number" && !Number.isNaN(value) && inRange(value, parameter);
  if (parameter.type === "enum") return (parameter.options || []).some((option) => option === value);
  if (parameter.type === "enum_list") {
    if (!Array.isArray(value)) return false;
    const allowed = new Set((parameter.options || []).map((option) => String(option)));
    const seen = new Set<string>();
    return value.every((item) => {
      const key = String(item);
      if (!allowed.has(key) || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }
  return true;
}

function inRange(value: number, parameter: PluginParameter): boolean {
  if (parameter.min != null && value < parameter.min) return false;
  if (parameter.max != null && value > parameter.max) return false;
  return true;
}

export function matchingPresetId(
  plugin: PluginCatalogItem,
  config: PluginFormConfig,
  presets: UiPresetHint[],
): string | null {
  for (const preset of presets) {
    const resolved = presetParameters(plugin, preset);
    const same = Object.keys(resolved).every((key) => valuesEqual(resolved[key], config.parameters[key]));
    if (same) return preset.id;
  }
  return null;
}

export function blockHasVisibleParameters(
  block: FormBlock,
  visible: (key: string) => boolean,
): boolean {
  if (block.type === "presets") return true;
  if (block.type === "slots") return block.keys.length > 0;
  if (block.type === "parameters") return block.keys.some(visible);
  return block.blocks.some((child) => blockHasVisibleParameters(child, visible));
}

function sameScalar(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (typeof left === "boolean" || typeof right === "boolean" || left == null || right == null) return false;
  return String(left) === String(right);
}

function conditionHolds(
  condition: { equals?: unknown; in?: unknown[]; includes?: unknown },
  value: unknown,
): boolean {
  if ("equals" in condition) return sameScalar(value, condition.equals);
  if ("in" in condition && Array.isArray(condition.in)) return condition.in.some((choice) => sameScalar(value, choice));
  if ("includes" in condition) {
    const items = Array.isArray(value) ? value : [];
    return items.some((item) => sameScalar(item, condition.includes));
  }
  return false;
}

/** False when depends_on has no layer, or any visible_when condition is false, including a hidden parent. */
export function parameterShown(
  parameter: PluginParameter,
  parameters: PluginParameter[],
  values: Record<string, unknown>,
  slotHasLayer: (slotKey: string) => boolean,
  knownSlots?: Set<string>,
  stack?: Set<string>,
): boolean {
  if (parameter.dependsOn && !(knownSlots && !knownSlots.has(parameter.dependsOn)) && !slotHasLayer(parameter.dependsOn)) {
    return false;
  }
  const conditions = parameter.visibleWhen || [];
  if (!conditions.length) return true;
  const visiting = stack ?? new Set<string>();
  if (visiting.has(parameter.key)) return false;
  const byKey = new Map(parameters.map((item) => [item.key, item]));
  visiting.add(parameter.key);
  try {
    for (const condition of conditions) {
      const other = byKey.get(condition.param);
      if (!other || !parameterShown(other, parameters, values, slotHasLayer, knownSlots, visiting)) return false;
      const value = Object.prototype.hasOwnProperty.call(values, other.key) ? values[other.key] : other.default;
      if (!conditionHolds(condition, value)) return false;
    }
    return true;
  } finally {
    visiting.delete(parameter.key);
  }
}
