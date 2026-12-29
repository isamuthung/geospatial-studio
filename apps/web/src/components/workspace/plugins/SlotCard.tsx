"use client";

import { AnySlotList } from "@/components/workspace/plugins/AnySlotList";
import { FieldRoleMapper } from "@/components/workspace/plugins/FieldRoleMapper";
import { InfoTip } from "@/components/workspace/plugins/InfoTip";
import { ParameterInput } from "@/components/workspace/plugins/ParameterInput";
import { SlotPicker } from "@/components/workspace/plugins/SlotPicker";
import { ValueMapper } from "@/components/workspace/plugins/ValueMapper";
import {
  radiusText,
  sourceKey,
  type PluginFieldInfo,
  type PluginSourceOption,
  type SlotAssignment,
} from "@/lib/plugin-config";
import { rolesStillToSet, slotDisplayLabel, slotIndicator, type SlotCheckStatus } from "@/lib/plugin-slot-ui";
import { widgetFor } from "@/lib/plugin-ui-hints";
import type { PluginParameter, PluginSlot } from "@/lib/plugins";

type Props = {
  projectId: string;
  pluginId: string;
  slot: PluginSlot;
  rows: SlotAssignment[];
  sources: PluginSourceOption[];
  shareNote?: string;
  fieldsBySource: Record<string, PluginFieldInfo[]>;
  valueIssues: Record<string, string | null>;
  check: { status: SlotCheckStatus; messages: string[] } | null;
  issues?: string[];
  parameters: PluginParameter[];
  parameterValues: Record<string, unknown>;
  widgets?: Record<string, string>;
  /** Two-column tabs stack the label above the search. */
  stacked?: boolean;
  onRows: (rows: SlotAssignment[]) => void;
  onField: (index: number, roleKey: string, fieldName: string) => void;
  onValue: (index: number, roleKey: string, value: string, canonical: string) => void;
  onIssue: (index: number, roleKey: string, issue: string | null) => void;
  onParameter: (key: string, value: unknown) => void;
  onPatch?: (sourceId: string, patch: Partial<SlotAssignment>) => void;
  onSearchFocus?: () => void;
};

export function SlotCard({
  projectId,
  pluginId,
  slot,
  rows,
  sources,
  shareNote,
  fieldsBySource,
  valueIssues,
  check,
  issues = [],
  parameters,
  parameterValues,
  widgets,
  stacked = false,
  onRows,
  onField,
  onValue,
  onIssue,
  onParameter,
  onPatch,
  onSearchFocus,
}: Props) {
  if (slot.kind === "any" && onPatch) {
    return (
      <AnySlotList
        projectId={projectId}
        pluginId={pluginId}
        slot={slot}
        rows={rows}
        sources={sources}
        fieldsBySource={fieldsBySource}
        valueIssues={valueIssues}
        check={check}
        issues={issues}
        onRows={onRows}
        onPatch={onPatch}
        onField={onField}
        onValue={onValue}
        onIssue={onIssue}
        onSearchFocus={onSearchFocus}
      />
    );
  }
  const remaining = rows.reduce((sum, row, index) => {
    const pending = slot.fieldRoles
      .filter((role) => valueIssues[`${slot.key}:${index}:${role.key}`])
      .map((role) => role.key);
    return sum + rolesStillToSet(slot.fieldRoles, [row], pending);
  }, 0);
  const indicator = slotIndicator({
    hasLayer: rows.some((row) => Boolean(row.sourceId)),
    rolesRemaining: remaining,
    checkStatus: check?.status ?? null,
  });
  const noted = [...issues, ...(check?.messages || [])];
  const statusLabel = noted.length
    ? noted.join(" ")
    : indicator === "incomplete"
      ? "Needs mapping"
      : indicator === "ready"
        ? "Ready"
        : "Empty";
  const dot =
    indicator === "error"
      ? "bg-red-500"
      : indicator === "incomplete"
        ? "bg-amber-500"
        : indicator === "ready"
          ? "bg-emerald-500"
          : "bg-zinc-400";

  const heading = (
    <>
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
          <p className="text-[var(--pp-muted)]">
            {[slot.kind, slot.geometry, slot.isTarget ? "target" : null].filter(Boolean).join(" · ")}
          </p>
          <p className="text-[var(--pp-muted)]">{radiusText(slot.contextRadiusM)}</p>
          {slot.fieldRoles.length ? (
            <ul className="text-[var(--pp-muted)]">
              {slot.fieldRoles.map((role) => (
                <li key={role.key}>
                  {role.label} · {role.type}
                  {role.required ? " · required" : ""}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </InfoTip>
    </>
  );
  const status = (
    <span className="inline-flex size-5 shrink-0 items-center justify-center" title={statusLabel} aria-label={statusLabel}>
      <span className={`size-3 rounded-full ${dot}`} />
    </span>
  );

  return (
    <section className="rounded-md border border-[var(--pp-border)] bg-[var(--pp-card)] px-2.5 py-1.5">
      {stacked ? (
        <div>
          <div className="flex items-center gap-1">
            {heading}
            <span className="ml-auto">{status}</span>
          </div>
          <div className="mt-1.5">
            <SlotPicker slot={slot} sources={sources} assignments={rows} onChange={onRows} onSearchFocus={onSearchFocus} />
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-2">
          <div className="flex w-52 shrink-0 items-center gap-1">{heading}</div>
          <div className="min-w-0 flex-1">
            <SlotPicker slot={slot} sources={sources} assignments={rows} onChange={onRows} onSearchFocus={onSearchFocus} />
          </div>
          {status}
        </div>
      )}
      {shareNote ? <p className="mt-1 text-[12px] text-[var(--pp-amber)]">{shareNote}</p> : null}
      {rows.length > 0 && slot.fieldRoles.length > 0 ? (
        <details className="mt-2 border-t border-[var(--pp-border)] pt-2">
          <summary className="cursor-pointer text-[12px] font-medium text-[var(--pp-fg)]">
            Map Fields{remaining > 0 ? ` · ${remaining} to set` : ""}
          </summary>
          {rows.map((row, index) => (
            <div key={`${row.sourceKind}:${row.sourceId}:${index}`}>
              <FieldRoleMapper
                roles={slot.fieldRoles}
                fields={fieldsBySource[sourceKey(row)] || []}
                fieldMap={row.fieldMap}
                onChange={(roleKey, fieldName) => onField(index, roleKey, fieldName)}
              />
              {slot.fieldRoles.map((role) =>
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
          ))}
        </details>
      ) : null}
      {parameters.length ? (
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {parameters.map((parameter) => {
            const widget = widgetFor(parameter, widgets?.[parameter.key]);
            const wide = widget === "checks" || widget === "chips" || widget === "radio";
            return (
              <div key={parameter.key} className={wide ? "sm:col-span-2" : ""}>
                <ParameterInput
                  parameter={parameter}
                  value={
                    Object.prototype.hasOwnProperty.call(parameterValues, parameter.key)
                      ? parameterValues[parameter.key]
                      : parameter.default
                  }
                  widget={widget}
                  onChange={(value) => onParameter(parameter.key, value)}
                />
              </div>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}
