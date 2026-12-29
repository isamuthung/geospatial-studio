"use client";

import { useState } from "react";
import { ChevronDown, X } from "lucide-react";

import { FieldRoleMapper } from "@/components/workspace/plugins/FieldRoleMapper";
import { InfoTip } from "@/components/workspace/plugins/InfoTip";
import { ParameterInput } from "@/components/workspace/plugins/ParameterInput";
import { LayerSearch } from "@/components/workspace/plugins/SlotPicker";
import { ValueMapper } from "@/components/workspace/plugins/ValueMapper";
import {
  sourceKey,
  sourcesForSlot,
  suggestField,
  suggestPluginProfile,
  type PluginFieldInfo,
  type PluginSourceOption,
  type SlotAssignment,
} from "@/lib/plugin-config";
import {
  defaultProfileOptions,
  fallbackProfile,
  orderedProfiles,
  prefixOk,
  profileById,
  proposePrefix,
  rolesFor,
} from "@/lib/plugin-profiles";
import { parameterShown } from "@/lib/plugin-ui-hints";
import { rolesStillToSet, slotDisplayLabel, type SlotCheckStatus } from "@/lib/plugin-slot-ui";
import type { PluginSlot } from "@/lib/plugins";

type Props = {
  projectId: string;
  pluginId: string;
  slot: PluginSlot;
  rows: SlotAssignment[];
  sources: PluginSourceOption[];
  fieldsBySource: Record<string, PluginFieldInfo[]>;
  valueIssues: Record<string, string | null>;
  check: { status: SlotCheckStatus; messages: string[] } | null;
  issues?: string[];
  onRows: (rows: SlotAssignment[]) => void;
  onPatch: (sourceId: string, patch: Partial<SlotAssignment>) => void;
  onField: (index: number, roleKey: string, fieldName: string) => void;
  onValue: (index: number, roleKey: string, value: string, canonical: string) => void;
  onIssue: (index: number, roleKey: string, issue: string | null) => void;
  onSearchFocus?: () => void;
};

function badge(source: PluginSourceOption | undefined, row: SlotAssignment): string {
  const raw = source?.geometry || source?.kind || row.geometry || row.layerKind || "layer";
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

export function AnySlotList({
  projectId,
  pluginId,
  slot,
  rows,
  sources,
  fieldsBySource,
  valueIssues,
  check,
  issues = [],
  onRows,
  onPatch,
  onField,
  onValue,
  onIssue,
  onSearchFocus,
}: Props) {
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const options = sourcesForSlot(slot, sources);
  const chosen = new Set(rows.map((row) => row.sourceId));
  const available = options.filter((item) => !chosen.has(item.sourceId));
  const slotError = check?.status === "error";

  async function addLayer(source: PluginSourceOption) {
    const taken = new Set<string>([
      ...(slot.reservedPrefixes || []),
      ...rows.map((row) => (row.prefix || "").trim()).filter(Boolean),
    ]);
    const shape = { kind: source.kind, geometry: source.geometry };
    const fallback = fallbackProfile(slot, shape);
    const row: SlotAssignment = {
      sourceKind: "project_layer",
      sourceId: source.sourceId,
      layerKind: source.kind,
      geometry: source.geometry,
      profile: fallback?.id || "",
      prefix: proposePrefix(source.name, fallback?.defaultPrefix, taken),
      options: defaultProfileOptions(fallback),
      fieldMap: {},
      valueMap: {},
    };
    onRows([...rows, row]);
    setAdding(false);
    setOpen((prev) => ({ ...prev, [source.sourceId]: true }));
    let suggestion = null;
    try {
      suggestion = await suggestPluginProfile(projectId, pluginId, {
        slot: slot.key,
        sourceId: source.sourceId,
        takenPrefixes: [...taken],
      });
    } catch {
      suggestion = null;
    }
    if (!suggestion) return;
    const profile = profileById(slot, suggestion.profile) || fallback;
    onPatch(source.sourceId, {
      profile: suggestion.profile || row.profile,
      prefix: suggestion.prefix || row.prefix,
      options: { ...defaultProfileOptions(profile), ...(suggestion.options || {}) },
      fieldMap: suggestion.fieldMap || {},
      valueMap: suggestion.valueMap || {},
      alternatives: suggestion.alternatives || [],
    });
  }

  function changeProfile(row: SlotAssignment, profileId: string) {
    const profile = profileById(slot, profileId);
    const fields = fieldsBySource[sourceKey(row)] || [];
    const fieldMap: Record<string, string> = {};
    for (const role of profile?.fieldRoles || []) {
      const suggested = suggestField(role, fields);
      if (suggested) fieldMap[role.key] = suggested;
    }
    onPatch(row.sourceId, {
      profile: profileId,
      options: defaultProfileOptions(profile),
      fieldMap,
      valueMap: {},
    });
  }

  return (
    <section className="rounded-md border border-[var(--pp-border)] bg-[var(--pp-card)] px-2.5 py-1.5">
      <div className="flex items-center gap-1">
        <h3 className="min-w-0 truncate text-[13px] font-medium text-[var(--pp-fg)]" title={slot.label}>
          {slotDisplayLabel(slot)}
        </h3>
        {slot.required ? (
          <span className="text-red-600" aria-label="required">
            *
          </span>
        ) : null}
        <InfoTip label={`${slotDisplayLabel(slot)} details`}>
          <div className="space-y-1">
            {slot.description ? <p>{slot.description}</p> : null}
            <p className="text-[var(--pp-muted)]">Any number of project layers. Each one uses a profile and a prefix.</p>
          </div>
        </InfoTip>
        <span
          className="ml-auto inline-flex size-5 items-center justify-center"
          title={[...issues, ...(check?.messages || [])].join(" ") || (rows.length ? "Ready" : "Empty")}
        >
          <span className={`size-3 rounded-full ${slotError ? "bg-red-500" : rows.length ? "bg-emerald-500" : "bg-zinc-400"}`} />
        </span>
      </div>
      <ul className="mt-2 space-y-2">
        {rows.map((row, index) => {
          const source = sources.find((item) => item.sourceKind === row.sourceKind && item.sourceId === row.sourceId);
          const shape = { kind: row.layerKind || source?.kind || "vector", geometry: row.geometry ?? source?.geometry };
          const roles = rolesFor(slot, row.profile);
          const pending = roles.filter((role) => valueIssues[`${slot.key}:${index}:${role.key}`]).map((role) => role.key);
          const remaining = rolesStillToSet(roles, [row], pending);
          const prefixBad = !prefixOk((row.prefix || "").trim());
          const rowNotes = issues.filter((message) => message.includes(`layer ${index + 1}`));
          const expanded = Boolean(open[row.sourceId]);
          const profile = profileById(slot, row.profile);
          const choices = orderedProfiles(slot, shape, row.alternatives || [], row.profile || "");
          const values = row.options || {};
          return (
            <li key={row.sourceId} className="rounded border border-[var(--pp-border)] px-2 py-1.5">
              <div className="flex items-center gap-1.5">
                <span className="min-w-0 flex-1 truncate text-[13px] text-[var(--pp-fg)]" title={source?.name || row.sourceId}>
                  {source?.name || "Layer"}
                </span>
                <span className="shrink-0 rounded bg-[var(--pp-hover)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--pp-muted)]">
                  {badge(source, row)}
                </span>
                <select
                  aria-label={`Profile for ${source?.name || "layer"}`}
                  value={row.profile || ""}
                  onChange={(event) => changeProfile(row, event.target.value)}
                  className="h-7 max-w-40 rounded border border-[var(--pp-border)] bg-[var(--pp-card)] px-1 text-[12px] text-[var(--pp-fg)]"
                >
                  {choices.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.shortLabel || item.label}
                    </option>
                  ))}
                </select>
                <input
                  aria-label={`Prefix for ${source?.name || "layer"}`}
                  aria-invalid={prefixBad}
                  value={row.prefix || ""}
                  onChange={(event) => onPatch(row.sourceId, { prefix: event.target.value.trim().toLowerCase() })}
                  className={`h-7 w-24 rounded border bg-[var(--pp-card)] px-1.5 text-[12px] text-[var(--pp-fg)] ${
                    prefixBad ? "border-red-400" : "border-[var(--pp-border)]"
                  }`}
                />
                <span
                  className="inline-flex size-5 items-center justify-center"
                  title={rowNotes.join(" ") || (prefixBad || remaining ? "Needs mapping" : "Ready")}
                >
                  <span className={`size-2.5 rounded-full ${prefixBad || remaining ? "bg-amber-500" : "bg-emerald-500"}`} />
                </span>
                <button
                  type="button"
                  aria-expanded={expanded}
                  aria-label={`${expanded ? "Collapse" : "Expand"} ${source?.name || "layer"}`}
                  onClick={() => setOpen((prev) => ({ ...prev, [row.sourceId]: !prev[row.sourceId] }))}
                  className="inline-flex size-6 items-center justify-center rounded text-[var(--pp-muted)] hover:bg-[var(--pp-hover)]"
                >
                  <ChevronDown className={`size-3.5 transition-transform ${expanded ? "rotate-180" : ""}`} />
                </button>
                <button
                  type="button"
                  aria-label={`Remove ${source?.name || "layer"}`}
                  onClick={() => onRows(rows.filter((item) => item.sourceId !== row.sourceId))}
                  className="inline-flex size-6 items-center justify-center rounded text-[var(--pp-muted)] hover:bg-[var(--pp-hover)]"
                >
                  <X className="size-3.5" />
                </button>
              </div>
              {expanded ? (
                <div className="mt-2 border-t border-[var(--pp-border)] pt-2">
                  {profile?.help ? <p className="mb-2 text-[12px] text-[var(--pp-muted)]">{profile.help}</p> : null}
                  {(profile?.parameters || []).some((parameter) =>
                    parameterShown(parameter, profile?.parameters || [], values, () => true),
                  ) ? (
                    <div className="grid grid-cols-1 gap-x-3 gap-y-1.5 sm:grid-cols-2">
                      {(profile?.parameters || []).map((parameter) =>
                        parameterShown(parameter, profile?.parameters || [], values, () => true) ? (
                          <ParameterInput
                            key={parameter.key}
                            parameter={parameter}
                            value={
                              Object.prototype.hasOwnProperty.call(values, parameter.key)
                                ? values[parameter.key]
                                : parameter.default
                            }
                            onChange={(value) => onPatch(row.sourceId, { options: { ...values, [parameter.key]: value } })}
                          />
                        ) : null,
                      )}
                    </div>
                  ) : null}
                  <FieldRoleMapper
                    roles={roles}
                    fields={fieldsBySource[sourceKey(row)] || []}
                    fieldMap={row.fieldMap}
                    onChange={(roleKey, fieldName) => onField(index, roleKey, fieldName)}
                  />
                  {roles.map((role) =>
                    role.type === "category" && row.fieldMap[role.key] ? (
                      <ValueMapper
                        key={`${role.key}:${row.fieldMap[role.key]}`}
                        projectId={projectId}
                        assignment={row}
                        role={role}
                        fieldName={row.fieldMap[role.key]}
                        onChange={(value, canonical) => onValue(index, role.key, value, canonical)}
                        onIssue={(issue) => onIssue(index, role.key, issue)}
                      />
                    ) : null,
                  )}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      {adding ? (
        <div className="mt-2">
          <LayerSearch
            slotLabel={`Add a layer to ${slot.label}`}
            selected={null}
            options={available}
            onSelect={(source) => void addLayer(source)}
            onClear={() => setAdding(false)}
            onFocus={onSearchFocus}
          />
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="mt-2 text-[12px] font-medium text-[var(--pp-fg)] underline underline-offset-2"
        >
          Add Layer
        </button>
      )}
    </section>
  );
}
