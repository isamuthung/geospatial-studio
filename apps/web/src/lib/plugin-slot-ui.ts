import type { SlotAssignment } from "@/lib/plugin-config";

export type SlotCheckStatus = "ok" | "warning" | "error" | "skipped";

export type SlotIndicator = "empty" | "incomplete" | "ready" | "error";

export function slotDisplayLabel(slot: { label: string; shortLabel?: string | null }): string {
  const short = slot.shortLabel?.trim();
  return short || slot.label;
}

export function searchSlotSources<T extends { name: string }>(sources: T[], query: string): T[] {
  const text = query.trim().toLowerCase();
  if (!text) return sources;
  return sources.filter((source) => source.name.toLowerCase().includes(text));
}

export function nextTypeaheadIndex(
  current: number,
  key: "ArrowDown" | "ArrowUp" | "Home" | "End",
  count: number,
): number {
  if (count <= 0) return -1;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  if (current < 0) return key === "ArrowDown" ? 0 : count - 1;
  const delta = key === "ArrowDown" ? 1 : -1;
  return (current + delta + count) % count;
}

/** Required roles without a field, plus category roles whose values are still open. */
export function rolesStillToSet(
  roles: { key: string; required: boolean; type: string }[],
  rows: Pick<SlotAssignment, "fieldMap">[],
  pendingValueRoleKeys: string[],
): number {
  const pending = new Set(pendingValueRoleKeys);
  let count = 0;
  for (const row of rows) {
    for (const role of roles) {
      const chosen = (row.fieldMap[role.key] || "").trim();
      if (!chosen) {
        if (role.required) count += 1;
        continue;
      }
      if (role.type === "category" && pending.has(role.key)) count += 1;
    }
  }
  return count;
}

export function slotIndicator(input: {
  hasLayer: boolean;
  rolesRemaining: number;
  checkStatus: SlotCheckStatus | null;
}): SlotIndicator {
  if (input.checkStatus === "error") return "error";
  if (!input.hasLayer) return "empty";
  if (input.rolesRemaining > 0) return "incomplete";
  return "ready";
}

export function slotChecksFromReport(
  plugin: unknown,
): Record<string, { status: SlotCheckStatus; messages: string[] }> {
  if (!plugin || typeof plugin !== "object") return {};
  const slots = (plugin as { slots?: unknown }).slots;
  if (!slots || typeof slots !== "object") return {};
  const out: Record<string, { status: SlotCheckStatus; messages: string[] }> = {};
  for (const [key, value] of Object.entries(slots)) {
    if (!value || typeof value !== "object") continue;
    const status = (value as { status?: unknown }).status;
    if (status !== "ok" && status !== "warning" && status !== "error" && status !== "skipped") continue;
    const raw = (value as { messages?: unknown }).messages;
    const messages = Array.isArray(raw) ? raw.filter((item): item is string => typeof item === "string") : [];
    out[key] = { status, messages };
  }
  return out;
}
