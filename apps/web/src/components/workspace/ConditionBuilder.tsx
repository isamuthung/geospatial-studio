"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { createPortal } from "react-dom";

import { fieldLabel as resolveFieldLabel } from "@/lib/field-labels";
import type { LayerCondition, LayerFilterOp } from "@/lib/layer-filter";
import { emptyCondition } from "@/lib/layer-filter";

const OPS: { value: LayerFilterOp; label: string }[] = [
  { value: "eq", label: "=" },
  { value: "neq", label: "≠" },
  { value: "gt", label: ">" },
  { value: "gte", label: "≥" },
  { value: "lt", label: "<" },
  { value: "lte", label: "≤" },
  { value: "contains", label: "Contains" },
];

const MAX_SUGGESTIONS = 250;

/** Every menu that opens from a rule is this wide and this tall. */
const DROP_W = 240;
const DROP_MAX_H = 160;

const RULE_CONTROL =
  "flex h-7 min-w-0 items-center rounded border border-zinc-200 bg-white px-1.5 text-left text-[11px] text-zinc-800 outline-none hover:border-zinc-300 focus:border-zinc-400";

const DROP_MENU =
  "no-scrollbar fixed z-[9999] overflow-y-auto rounded-md border border-zinc-200 bg-white py-0.5 shadow-[0_4px_16px_rgba(24,24,27,0.08)]";

const DROP_ITEM =
  "block w-full truncate px-2 py-1 text-left text-[11px]";

/** A catalog alias that is really a sentence should not replace the field name. */
function descriptionAlias(alias: string | undefined): boolean {
  const text = alias?.trim() || "";
  if (!text) return false;
  return text.length > 48 || /[.!?]$/.test(text);
}

function menuTop(anchor: DOMRect): number {
  const below = anchor.bottom + 3;
  const above = anchor.top - 3 - DROP_MAX_H;
  if (below + DROP_MAX_H > window.innerHeight - 8 && above >= 8) return above;
  return below;
}

type FeatureLike = {
  properties?: Record<string, unknown> | null;
};

type Props = {
  condition: LayerCondition;
  fields: string[];
  /** Prefer alias labels in the field dropdown; values stay raw names. */
  fieldAliases?: Record<string, string>;
  useFieldAlias?: boolean;
  matchCount?: number | null;
  /** Override the default “N matches” label (e.g. “N features” before a field is chosen). */
  matchLabel?: string | null;
  /** Hover text for the match count, when the number is an estimate. */
  matchHint?: string | null;
  /** Features used to offer unique value suggestions for the selected field. */
  features?: FeatureLike[] | null;
  onChange: (c: LayerCondition) => void;
};

function uniqueValuesForField(
  features: FeatureLike[] | null | undefined,
  field: string,
): string[] {
  if (!field || !features?.length) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const feat of features) {
    const raw = feat.properties?.[field];
    if (raw == null || raw === "") continue;
    const s = String(raw);
    if (seen.has(s)) continue;
    seen.add(s);
    out.push(s);
    if (out.length >= MAX_SUGGESTIONS) break;
  }
  out.sort((a, b) => {
    const na = Number(a);
    const nb = Number(b);
    if (Number.isFinite(na) && Number.isFinite(nb) && a.trim() !== "" && b.trim() !== "") {
      return na - nb;
    }
    return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
  });
  return out;
}

function ValueSuggestInput({
  value,
  options,
  onChange,
}: {
  value: string;
  options: string[];
  onChange: (v: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [pos, setPos] = useState<{
    top: number;
    left: number;
    width: number;
  } | null>(null);

  const filtered = useMemo(() => {
    const q = value.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => o.toLowerCase().includes(q));
  }, [options, value]);

  function place() {
    const el = inputRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const width = DROP_W;
    const left = Math.min(
      Math.max(8, r.left),
      Math.max(8, window.innerWidth - width - 8),
    );
    setPos({
      top: menuTop(r),
      left,
      width,
    });
  }

  function openList() {
    if (!options.length) return;
    place();
    setOpen(true);
    setActive(-1);
  }

  useEffect(() => {
    if (!open) return;
    function onScrollOrResize() {
      place();
    }
    function onPointerDown(e: MouseEvent) {
      const t = e.target as Node;
      if (inputRef.current?.contains(t) || listRef.current?.contains(t)) return;
      setOpen(false);
    }
    window.addEventListener("scroll", onScrollOrResize, true);
    window.addEventListener("resize", onScrollOrResize);
    document.addEventListener("mousedown", onPointerDown);
    return () => {
      window.removeEventListener("scroll", onScrollOrResize, true);
      window.removeEventListener("resize", onScrollOrResize);
      document.removeEventListener("mousedown", onPointerDown);
    };
  }, [open]);

  function pick(v: string) {
    onChange(v);
    setOpen(false);
    inputRef.current?.focus();
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (!open || !filtered.length) {
      if (e.key === "ArrowDown" && options.length) {
        e.preventDefault();
        openList();
      }
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => (i + 1) % filtered.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => (i <= 0 ? filtered.length - 1 : i - 1));
    } else if (e.key === "Enter" && active >= 0) {
      e.preventDefault();
      pick(filtered[active]!);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
    }
  }

  useEffect(() => {
    if (active < 0 || !listRef.current) return;
    const item = listRef.current.children[active] as HTMLElement | undefined;
    item?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const showMenu = open && pos && filtered.length > 0;

  return (
    <div className="relative min-w-0 flex-1">
      <input
        ref={inputRef}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          if (options.length) {
            place();
            setOpen(true);
            setActive(-1);
          }
        }}
        onFocus={openList}
        onKeyDown={onKeyDown}
        placeholder="Value"
        autoComplete="off"
        className={`${RULE_CONTROL} w-full`}
      />
      {showMenu
        ? createPortal(
            <ul
              ref={listRef}
              role="listbox"
              className={DROP_MENU}
              style={{
                top: pos.top,
                left: pos.left,
                width: pos.width,
                maxHeight: DROP_MAX_H,
              }}
            >
              {filtered.map((opt, idx) => (
                <li key={`${opt}-${idx}`} role="option" aria-selected={idx === active}>
                  <button
                    type="button"
                    className={`${DROP_ITEM} ${
                      idx === active
                        ? "bg-[var(--accent-soft)] text-zinc-900"
                        : "text-zinc-700 hover:bg-zinc-50"
                    }`}
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setActive(idx)}
                    onClick={() => pick(opt)}
                  >
                    {opt}
                  </button>
                </li>
              ))}
              {options.length >= MAX_SUGGESTIONS ? (
                <li className="border-t border-zinc-100 px-2 py-1 text-[9px] text-zinc-400">
                  Showing first {MAX_SUGGESTIONS} unique values
                </li>
              ) : null}
            </ul>,
            document.body,
          )
        : null}
    </div>
  );
}

function RuleMenu({
  value,
  options,
  placeholder,
  onChange,
  className,
}: {
  value: string;
  options: { value: string; label: string; title?: string }[];
  placeholder: string;
  onChange: (v: string) => void;
  className?: string;
}) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const current = options.find((opt) => opt.value === value);

  function place() {
    const el = buttonRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const left = Math.min(
      Math.max(8, r.left),
      Math.max(8, window.innerWidth - DROP_W - 8),
    );
    setPos({ top: menuTop(r), left });
  }

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: MouseEvent) {
      const t = e.target as Node;
      if (buttonRef.current?.contains(t) || listRef.current?.contains(t)) return;
      setOpen(false);
    }
    function onReflow() {
      place();
    }
    window.addEventListener("scroll", onReflow, true);
    window.addEventListener("resize", onReflow);
    document.addEventListener("mousedown", onPointerDown);
    return () => {
      window.removeEventListener("scroll", onReflow, true);
      window.removeEventListener("resize", onReflow);
      document.removeEventListener("mousedown", onPointerDown);
    };
  }, [open]);

  return (
    <div className={className}>
      <button
        ref={buttonRef}
        type="button"
        className={`${RULE_CONTROL} w-full`}
        onClick={() => {
          if (open) {
            setOpen(false);
            return;
          }
          if (!options.length) return;
          place();
          setOpen(true);
        }}
      >
        <span className="min-w-0 flex-1 truncate">
          {current?.label || placeholder}
        </span>
      </button>
      {open && pos && options.length
        ? createPortal(
            <ul
              ref={listRef}
              role="listbox"
              className={DROP_MENU}
              style={{ top: pos.top, left: pos.left, width: DROP_W, maxHeight: DROP_MAX_H }}
            >
              {options.map((opt) => (
                <li key={opt.value || "__empty"} role="option" aria-selected={opt.value === value}>
                  <button
                    type="button"
                    title={opt.title || opt.label}
                    className={`${DROP_ITEM} ${
                      opt.value === value
                        ? "bg-[var(--accent-soft)] text-zinc-900"
                        : "text-zinc-700 hover:bg-zinc-50"
                    }`}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      onChange(opt.value);
                      setOpen(false);
                    }}
                  >
                    {opt.label}
                  </button>
                </li>
              ))}
            </ul>,
            document.body,
          )
        : null}
    </div>
  );
}

export function ConditionBuilder({
  condition,
  fields,
  fieldAliases,
  useFieldAlias = true,
  matchCount,
  matchLabel,
  matchHint,
  features,
  onChange,
}: Props) {
  const c = condition?.rules?.length ? condition : emptyCondition();

  const ruleFieldsKey = c.rules.map((r) => r.field).join("\0");

  const valuesByField = useMemo(() => {
    const map: Record<string, string[]> = {};
    if (!features?.length) return map;
    for (const f of ruleFieldsKey.split("\0")) {
      if (!f || map[f]) continue;
      map[f] = uniqueValuesForField(features, f);
    }
    return map;
  }, [features, ruleFieldsKey]);

  function patchRule(i: number, patch: Partial<(typeof c.rules)[0]>) {
    const rules = c.rules.map((r, idx) => (idx === i ? { ...r, ...patch } : r));
    onChange({ ...c, rules });
  }

  function fieldOption(name: string): { value: string; label: string; title?: string } {
    const nameLabel = resolveFieldLabel(name, null);
    const alias = useFieldAlias ? fieldAliases?.[name]?.trim() : "";
    if (alias && descriptionAlias(alias)) {
      return { value: name, label: nameLabel, title: alias };
    }
    const label = resolveFieldLabel(name, fieldAliases, { useAlias: useFieldAlias });
    return {
      value: name,
      label,
      title: label !== name ? name : undefined,
    };
  }

  return (
    <div className="space-y-2 text-[11px]">
      <div className="flex items-center gap-2">
        {c.rules.length > 1 ? (
          <>
            <span className="text-zinc-500">Match</span>
            <select
              value={c.combine}
              onChange={(e) =>
                onChange({ ...c, combine: e.target.value as "and" | "or" })
              }
              className="rounded border border-zinc-200 bg-white px-1.5 py-0.5 text-zinc-800"
            >
              <option value="and">All Rules (AND)</option>
              <option value="or">Any Rule (OR)</option>
            </select>
          </>
        ) : null}
        {matchCount != null || matchLabel ? (
          <span className="ml-auto font-medium text-sky-700" title={matchHint || undefined}>
            {matchLabel ??
              `${matchCount} match${matchCount === 1 ? "" : "es"}`}
          </span>
        ) : null}
      </div>
      {c.rules.map((rule, i) => (
        <div key={i} className="flex items-center gap-1">
          <RuleMenu
            className="min-w-0 flex-[1.4]"
            value={rule.field}
            placeholder="Field…"
            options={fields.map((f) => fieldOption(f))}
            onChange={(field) => patchRule(i, { field })}
          />
          <RuleMenu
            className="w-14 shrink-0"
            value={rule.op}
            placeholder="="
            options={OPS.map((o) => ({ value: o.value, label: o.label }))}
            onChange={(op) => patchRule(i, { op: op as LayerFilterOp })}
          />
          <ValueSuggestInput
            value={rule.value}
            options={rule.field ? valuesByField[rule.field] || [] : []}
            onChange={(v) => patchRule(i, { value: v })}
          />
          {i > 0 ? (
            <button
              type="button"
              className="rounded px-1 text-zinc-400 hover:bg-zinc-100 hover:text-red-600"
              onClick={() => {
                const rules = c.rules.filter((_, idx) => idx !== i);
                onChange({
                  ...c,
                  combine: rules.length > 1 ? c.combine : "and",
                  rules,
                });
              }}
              aria-label="Remove rule"
            >
              ×
            </button>
          ) : null}
        </div>
      ))}
      <button
        type="button"
        className="rounded border border-zinc-200 bg-white px-2 py-1 text-zinc-600 hover:bg-zinc-50"
        onClick={() =>
          onChange({
            ...c,
            rules: [...c.rules, { field: "", op: "eq", value: "" }],
          })
        }
      >
        Add Rule
      </button>
    </div>
  );
}
