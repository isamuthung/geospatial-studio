import type { PluginParameter, PluginSlot, PluginUi } from "@/lib/plugins";

export type ParameterGroup = {
  id: string;
  label: string;
  parameters: PluginParameter[];
};

type Content = NonNullable<PluginUi["tabs"]>[number]["content"];

function walk(items: Content, keys: Set<string>, groups: Set<string>) {
  for (const item of items || []) {
    if (!item || typeof item !== "object") continue;
    if (Array.isArray(item.parameters)) {
      for (const key of item.parameters) {
        if (typeof key === "string") keys.add(key);
      }
    }
    if (Array.isArray(item.groups)) {
      for (const group of item.groups) {
        if (typeof group === "string") groups.add(group);
      }
    }
    if (Array.isArray(item.content)) walk(item.content, keys, groups);
  }
}

function groupsByField(parameters: PluginParameter[], idPrefix: string): ParameterGroup[] {
  const order: string[] = [];
  const buckets = new Map<string, PluginParameter[]>();
  for (const parameter of parameters) {
    const label = parameter.group?.trim() || "General";
    if (!buckets.has(label)) {
      buckets.set(label, []);
      order.push(label);
    }
    buckets.get(label)?.push(parameter);
  }
  return order.map((label) => ({
    id: `${idPrefix}${label.toLowerCase().replace(/\s+/g, "-")}`,
    label,
    parameters: buckets.get(label) || [],
  }));
}

/** Parameter rows for Home, grouped the way the manifest's tabs place them. */
export function parameterGroups(
  parameters: PluginParameter[],
  tabs: PluginUi["tabs"] | null | undefined,
): ParameterGroup[] {
  if (!parameters.length) return [];
  if (!tabs?.length) return groupsByField(parameters, "group-");
  const used = new Set<string>();
  const sections: ParameterGroup[] = [];
  for (const tab of tabs) {
    const keys = new Set<string>();
    const groups = new Set<string>();
    walk(tab.content, keys, groups);
    const rows = parameters.filter((parameter) => {
      if (used.has(parameter.key)) return false;
      return keys.has(parameter.key) || (parameter.group != null && groups.has(parameter.group));
    });
    for (const row of rows) used.add(row.key);
    if (rows.length) sections.push({ id: tab.id, label: tab.label, parameters: rows });
  }
  const rest = parameters.filter((parameter) => !used.has(parameter.key));
  if (rest.length) {
    const leftovers = groupsByField(rest, "more-");
    if (leftovers.length === 1 && leftovers[0]?.label === "General") {
      sections.push({ id: "more", label: "More", parameters: rest });
    } else {
      sections.push(...leftovers);
    }
  }
  return sections;
}

export function slotKindLabel(slot: Pick<PluginSlot, "kind" | "geometry">): string {
  const geometry = (slot.geometry || "").toLowerCase();
  if (geometry === "point") return "Point";
  if (geometry === "polygon") return "Polygon";
  if (geometry === "line" || geometry === "linestring") return "Line";
  const kind = (slot.kind || "").toLowerCase();
  if (kind === "raster") return "Raster";
  if (kind === "vector") return "Vector";
  if (kind === "any") return "Any";
  if (kind === "point") return "Point";
  if (kind === "polygon") return "Polygon";
  if (!kind) return "Any";
  return kind.charAt(0).toUpperCase() + kind.slice(1);
}

export function defaultText(value: unknown): string {
  if (value == null || value === "") return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) {
    return value.length ? value.map((item) => String(item)).join(", ") : "—";
  }
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

export function outputKindLabel(kind: string, geometry: string | null): string {
  return slotKindLabel({ kind, geometry });
}
