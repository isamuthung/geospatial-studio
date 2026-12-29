import type { PluginFieldRole, PluginProfile, PluginSlot } from "./plugins";

const PREFIX = /^[a-z][a-z0-9_]{0,15}$/;
const VECTOR = new Set(["polygon", "line", "point"]);

export type LayerShape = {
  kind: "vector" | "raster";
  geometry?: string | null;
};

export function prefixOk(value: string): boolean {
  return PREFIX.test(value);
}

/** A free prefix from a layer name. `taken` includes reserved prefixes. */
export function derivePrefix(name: string, taken: Set<string>): string {
  let text = (name || "").toLowerCase().replace(/[^a-z0-9]+/g, "_");
  text = text.replace(/^[^a-z]+/, "").replace(/^_+|_+$/g, "");
  if (!text) text = "layer";
  text = text.slice(0, 16).replace(/_+$/, "") || "layer";
  if (!taken.has(text) && prefixOk(text)) return text;
  for (let number = 2; number < 1000; number += 1) {
    const suffix = `_${number}`;
    const base = text.slice(0, 16 - suffix.length).replace(/_+$/, "") || "l";
    const candidate = `${base}${suffix}`.slice(0, 16);
    if (!taken.has(candidate) && prefixOk(candidate)) return candidate;
  }
  return "layer";
}

export function proposePrefix(name: string, defaultPrefix: string | null | undefined, taken: Set<string>): string {
  if (defaultPrefix && prefixOk(defaultPrefix) && !taken.has(defaultPrefix)) return defaultPrefix;
  return derivePrefix(name, taken);
}

export function acceptKinds(layer: LayerShape): Set<string> {
  if (layer.kind === "raster") return new Set(["raster_continuous", "raster_categorical"]);
  if (layer.geometry && VECTOR.has(layer.geometry)) return new Set([layer.geometry]);
  return new Set(VECTOR);
}

export function profileAccepts(profile: PluginProfile, layer: LayerShape): boolean {
  const wanted = acceptKinds(layer);
  return (profile.accepts || []).some((kind) => wanted.has(kind));
}

export function profilesForLayer(slot: PluginSlot, layer: LayerShape): PluginProfile[] {
  return (slot.profiles || []).filter((profile) => profileAccepts(profile, layer));
}

export function fallbackProfile(slot: PluginSlot, layer: LayerShape): PluginProfile | null {
  const kinds = acceptKinds(layer);
  const profiles = slot.profiles || [];
  const marked = profiles.find(
    (profile) =>
      profileAccepts(profile, layer) && (profile.fallbackFor || []).some((kind) => kinds.has(kind)),
  );
  return marked || profiles.find((profile) => profileAccepts(profile, layer)) || null;
}

/** Alternatives first, then the selected profile, then any other profile that accepts the layer. */
export function orderedProfiles(
  slot: PluginSlot,
  layer: LayerShape,
  alternatives: string[],
  selected: string,
): PluginProfile[] {
  const accepting = profilesForLayer(slot, layer);
  const byId = new Map(accepting.map((profile) => [profile.id, profile]));
  const ordered: PluginProfile[] = [];
  for (const id of alternatives) {
    const profile = byId.get(id);
    if (profile && !ordered.includes(profile)) ordered.push(profile);
  }
  const chosen = byId.get(selected);
  if (chosen && !ordered.includes(chosen)) ordered.push(chosen);
  for (const profile of accepting) {
    if (!ordered.includes(profile)) ordered.push(profile);
  }
  return ordered;
}

export function profileById(slot: PluginSlot, id: string | null | undefined): PluginProfile | null {
  if (!id) return null;
  return (slot.profiles || []).find((profile) => profile.id === id) || null;
}

export function rolesFor(
  slot: PluginSlot,
  profileId: string | null | undefined,
): PluginFieldRole[] {
  if (slot.kind !== "any") return slot.fieldRoles;
  return profileById(slot, profileId)?.fieldRoles || [];
}

export function defaultProfileOptions(profile: PluginProfile | null): Record<string, unknown> {
  const options: Record<string, unknown> = {};
  for (const parameter of profile?.parameters || []) {
    options[parameter.key] =
      parameter.default ??
      (parameter.type === "boolean" ? false : parameter.type === "int_list" || parameter.type === "enum_list" ? [] : "");
  }
  return options;
}
