"use client";

import { useEffect, useState } from "react";

import { fetchPluginValues, IGNORE_VALUE, type SlotAssignment } from "@/lib/plugin-config";
import type { PluginFieldRole } from "@/lib/plugins";

type Props = {
  projectId: string;
  assignment: SlotAssignment;
  role: PluginFieldRole;
  fieldName: string;
  onChange: (value: string, canonical: string) => void;
  onIssue: (issue: string | null) => void;
};

export function ValueMapper({ projectId, assignment, role, fieldName, onChange, onIssue }: Props) {
  const [values, setValues] = useState<{ value: string; count: number }[] | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const categories = role.categories || [];
  const mapping = assignment.valueMap[role.key] || {};

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setValues(null);
      setError(null);
      void fetchPluginValues(projectId, assignment.sourceKind, assignment.sourceId, fieldName)
        .then((result) => {
          if (cancelled) return;
          setValues(result.values);
          setTruncated(result.truncated);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          setError(err instanceof Error ? err.message : "Could not load values");
          setValues([]);
        });
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [projectId, assignment.sourceKind, assignment.sourceId, fieldName]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (error) {
        onIssue(error);
        return;
      }
      if (values === null) {
        onIssue(`Loading values for ${role.label}.`);
        return;
      }
      const pending = values.some((row) => {
        const chosen = mapping[row.value];
        return !chosen || (!categories.includes(chosen) && chosen !== IGNORE_VALUE);
      });
      if (pending) onIssue(`Map each ${role.label} value, or choose Ignore.`);
      else onIssue(null);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [values, error, mapping, role.label, categories, onIssue]);

  if (values === null) {
    return <p className="mt-2 text-[12px] text-[var(--pp-muted)]">Loading values for {role.label}.</p>;
  }
  if (error) return <p className="mt-2 text-[12px] text-[var(--pp-fg)]">{error}</p>;
  if (!values.length) return null;

  return (
    <div className="mt-2 space-y-1">
      <p className="text-[12px] font-medium text-[var(--pp-fg)]">{role.label} values</p>
      {truncated ? (
        <p className="text-[12px] text-[var(--pp-muted)]">Showing the 500 most common values.</p>
      ) : null}
      {values.map((row) => (
        <label key={row.value} className="flex h-8 items-center gap-2 text-[12px] text-[var(--pp-fg)]">
          <span className="min-w-0 flex-1 truncate">
            {row.value} <span className="text-[var(--pp-muted)]">({row.count})</span>
          </span>
          <select
            value={mapping[row.value] || ""}
            onChange={(event) => onChange(row.value, event.target.value)}
            className="h-8 max-w-[11rem] rounded border border-[var(--pp-border)] bg-[var(--pp-card)] px-1 text-[12px] text-[var(--pp-fg)]"
          >
            <option value="">Choose</option>
            {categories.map((category) => (
              <option key={category} value={category}>
                {category}
              </option>
            ))}
            <option value={IGNORE_VALUE}>Ignore</option>
          </select>
        </label>
      ))}
    </div>
  );
}
