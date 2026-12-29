"use client";

import type { PluginFieldInfo } from "@/lib/plugin-config";
import type { PluginFieldRole } from "@/lib/plugins";

type Props = {
  roles: PluginFieldRole[];
  fields: PluginFieldInfo[];
  fieldMap: Record<string, string>;
  onChange: (roleKey: string, fieldName: string) => void;
};

export function FieldRoleMapper({ roles, fields, fieldMap, onChange }: Props) {
  if (!roles.length) return null;
  return (
    <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
      {roles.map((role) => (
        <label key={role.key} className="block text-[12px] text-[var(--pp-muted)]">
          <span className="mb-1 flex h-5 items-center gap-1">
            <span className="truncate">{role.label}</span>
            {role.required ? (
              <span className="text-red-600" aria-label="required">
                *
              </span>
            ) : null}
          </span>
          <select
            value={fieldMap[role.key] || ""}
            onChange={(event) => onChange(role.key, event.target.value)}
            className="h-8 w-full rounded border border-[var(--pp-border)] bg-[var(--pp-card)] px-2 text-[13px] text-[var(--pp-fg)]"
          >
            <option value="">Choose a Field</option>
            {fields.map((field) => (
              <option key={field.name} value={field.name}>
                {field.name}
              </option>
            ))}
          </select>
        </label>
      ))}
    </div>
  );
}
