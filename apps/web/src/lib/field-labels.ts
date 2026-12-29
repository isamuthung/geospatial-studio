/**
 * Field display labels — catalog aliases when available, else humanized names.
 * Option values stay raw; only UI labels go through this helper.
 */

import { humanizeFieldName } from "@/lib/field-priority";

export type FieldAliasMap = Record<string, string> | null | undefined;

export function fieldLabel(
  name: string,
  aliases?: FieldAliasMap,
  opts?: {
    /** Default true. When false, always show the raw field name. */
    useAlias?: boolean;
    /** Append `(name)` after alias when they differ. */
    withName?: boolean;
  },
): string {
  const useAlias = opts?.useAlias !== false;
  if (!name) return name;
  if (!useAlias) return name;
  const alias = aliases?.[name]?.trim();
  if (alias && alias !== name) {
    if (opts?.withName) return `${alias} (${name})`;
    return alias;
  }
  // No catalog alias — still humanize archaic / joined keys (b_CWP_ZIP, etc.).
  const human = humanizeFieldName(name);
  return human || name;
}

/** Prefer alias when present and enabled; otherwise the source name. */
export function resolveFieldAliases(
  aliases: FieldAliasMap,
  useAlias: boolean | undefined,
): FieldAliasMap {
  if (useAlias === false) return null;
  return aliases || null;
}
