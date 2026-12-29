"use client";

import { InfoTip } from "@/components/workspace/plugins/InfoTip";
import { widgetFor, type PluginWidget } from "@/lib/plugin-ui-hints";
import type { PluginParameter } from "@/lib/plugins";

type Props = {
  parameter: PluginParameter;
  value: unknown;
  onChange: (value: unknown) => void;
  widget?: PluginWidget;
};

function displayLabel(parameter: PluginParameter): string {
  const short = parameter.shortLabel?.trim();
  return short || parameter.label;
}

const inputClass =
  "h-8 w-full rounded border border-[var(--pp-border)] bg-[var(--pp-card)] px-2 text-[13px] text-[var(--pp-fg)] outline-none focus:border-[var(--pp-fg)]";

function FieldLabel({ parameter }: { parameter: PluginParameter }) {
  return (
    <span className="mb-1 flex h-5 items-center gap-1 text-[12px] text-[var(--pp-muted)]">
      <span className="truncate" title={parameter.label}>
        {displayLabel(parameter)}
      </span>
      {parameter.help ? <InfoTip label={`${parameter.label} details`}>{parameter.help}</InfoTip> : null}
    </span>
  );
}

function Help({ parameter }: { parameter: PluginParameter }) {
  if (!parameter.help) return null;
  return <InfoTip label={`${parameter.label} details`}>{parameter.help}</InfoTip>;
}

export function ParameterInput({ parameter, value, onChange, widget }: Props) {
  const chosen = widget || widgetFor(parameter, null);
  const label = displayLabel(parameter);

  if (chosen === "card_toggle") {
    const on = value === true;
    return (
      <div
        className={`flex h-9 w-full items-center gap-1 rounded-md border px-2 ${
          on ? "border-sky-600 bg-sky-50" : "border-[var(--pp-border)] bg-[var(--pp-card)]"
        }`}
      >
        <button
          type="button"
          aria-pressed={on}
          onClick={() => onChange(!on)}
          className="min-w-0 flex-1 truncate text-left text-[13px] font-medium text-[var(--pp-fg)]"
          title={parameter.label}
        >
          {label}
        </button>
        {parameter.help ? <InfoTip label={`${parameter.label} details`}>{parameter.help}</InfoTip> : null}
      </div>
    );
  }

  if (chosen === "toggle") {
    const on = value === true;
    return (
      <div className="flex h-8 w-full items-center gap-2 text-[13px] text-[var(--pp-fg)]">
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label={parameter.label}
          onClick={() => onChange(!on)}
          className="flex min-w-0 items-center gap-2 text-left"
        >
          <span className={`relative h-4 w-7 shrink-0 rounded-full ${on ? "bg-emerald-500" : "bg-zinc-400"}`}>
            <span className={`absolute top-0.5 size-3 rounded-full bg-white ${on ? "left-3.5" : "left-0.5"}`} />
          </span>
          <span className="truncate" title={parameter.label}>
            {label}
          </span>
        </button>
        <Help parameter={parameter} />
      </div>
    );
  }

  if (chosen === "radio") {
    return (
      <fieldset className="min-h-8 text-[13px] text-[var(--pp-fg)]">
        <legend className="flex items-center gap-1 text-[12px] text-[var(--pp-muted)]">
          <span title={parameter.label}>{label}</span>
          <Help parameter={parameter} />
        </legend>
        <div className="mt-1 flex min-h-8 flex-wrap items-center gap-3">
          {(parameter.options || []).map((option) => {
            const key = String(option);
            return (
              <label key={key} className="flex h-8 items-center gap-1.5">
                <input
                  type="radio"
                  name={parameter.key}
                  checked={value === option || String(value) === key}
                  onChange={() => onChange(option)}
                  className="size-4"
                />
                {key}
              </label>
            );
          })}
        </div>
      </fieldset>
    );
  }

  if (chosen === "chips") {
    const selected = new Set((Array.isArray(value) ? value : []).map((item) => String(item)));
    return (
      <fieldset className="text-[13px] text-[var(--pp-fg)]">
        <legend className="flex items-center gap-1 text-[12px] text-[var(--pp-muted)]">
          <span title={parameter.label}>{label}</span>
          <Help parameter={parameter} />
        </legend>
        <div className="mt-1 flex min-h-8 flex-wrap items-center gap-1.5">
          {(parameter.options || []).map((option) => {
            const key = String(option);
            const on = selected.has(key);
            return (
              <button
                key={key}
                type="button"
                aria-pressed={on}
                onClick={() => {
                  const current = Array.isArray(value) ? [...value] : [];
                  onChange(
                    on
                      ? current.filter((item) => String(item) !== key)
                      : current.some((item) => String(item) === key)
                        ? current
                        : [...current, option],
                  );
                }}
                className={`h-8 rounded-full border px-3 text-[12px] ${
                  on
                    ? "border-[var(--pp-fg)] bg-[var(--pp-fg)] text-[var(--pp-bg)]"
                    : "border-[var(--pp-border)] bg-[var(--pp-card)] text-[var(--pp-fg)]"
                }`}
              >
                {key}
              </button>
            );
          })}
        </div>
      </fieldset>
    );
  }

  if (chosen === "slider") {
    const numeric = typeof value === "number" ? value : parameter.min ?? 0;
    return (
      <label className="block text-[var(--pp-fg)]">
        <FieldLabel parameter={parameter} />
        <span className="flex h-8 items-center gap-2">
          <input
            type="range"
            min={parameter.min ?? undefined}
            max={parameter.max ?? undefined}
            step={parameter.type === "integer" ? 1 : "any"}
            value={numeric}
            onChange={(event) => {
              const next = Number(event.target.value);
              onChange(parameter.type === "integer" ? Math.round(next) : next);
            }}
            className="h-8 min-w-0 flex-1"
          />
          <input
            type="number"
            min={parameter.min ?? undefined}
            max={parameter.max ?? undefined}
            step={parameter.type === "integer" ? 1 : "any"}
            value={numeric}
            onChange={(event) => {
              const next = event.target.value;
              if (next === "") {
                onChange(next);
                return;
              }
              const parsed = parameter.type === "integer" ? Number.parseInt(next, 10) : Number(next);
              onChange(Number.isNaN(parsed) ? next : parsed);
            }}
            className="h-8 w-20 rounded border border-[var(--pp-border)] bg-[var(--pp-card)] px-2 text-[13px] text-[var(--pp-fg)]"
          />
        </span>
      </label>
    );
  }

  if (parameter.type === "boolean") {
    return (
      <label className="flex h-8 items-center gap-2 text-[13px] text-[var(--pp-fg)]">
        <input
          type="checkbox"
          checked={value === true}
          onChange={(event) => onChange(event.target.checked)}
          className="size-4"
        />
        <span className="truncate" title={parameter.label}>
          {label}
        </span>
        <Help parameter={parameter} />
      </label>
    );
  }

  if (parameter.type === "enum_list") {
    const selected = new Set((Array.isArray(value) ? value : []).map((item) => String(item)));
    return (
      <fieldset className="text-[13px] text-[var(--pp-fg)]">
        <legend className="flex items-center gap-1 text-[12px] text-[var(--pp-muted)]">
          <span title={parameter.label}>{displayLabel(parameter)}</span>
          <Help parameter={parameter} />
        </legend>
        <div className="mt-1 grid grid-cols-1 gap-1 sm:grid-cols-2">
          {(parameter.options || []).map((option) => {
            const key = String(option);
            return (
              <label key={key} className="flex h-8 items-center gap-2">
                <input
                  type="checkbox"
                  checked={selected.has(key)}
                  onChange={(event) => {
                    const current = Array.isArray(value) ? [...value] : [];
                    if (event.target.checked) {
                      if (!current.some((item) => String(item) === key)) current.push(option);
                      onChange(current);
                    } else {
                      onChange(current.filter((item) => String(item) !== key));
                    }
                  }}
                  className="size-4"
                />
                {key}
              </label>
            );
          })}
        </div>
      </fieldset>
    );
  }

  if (parameter.type === "enum") {
    return (
      <label className="block text-[var(--pp-fg)]">
        <FieldLabel parameter={parameter} />
        <select
          value={value == null ? "" : String(value)}
          onChange={(event) => {
            const match = (parameter.options || []).find((option) => String(option) === event.target.value);
            onChange(match === undefined ? event.target.value : match);
          }}
          className={inputClass}
        >
          {(parameter.options || []).map((option) => (
            <option key={String(option)} value={String(option)}>
              {String(option)}
            </option>
          ))}
        </select>
      </label>
    );
  }

  const text =
    parameter.type === "int_list"
      ? Array.isArray(value)
        ? value.join(", ")
        : String(value ?? "")
      : value == null
        ? ""
        : String(value);

  return (
    <label className="block text-[var(--pp-fg)]">
      <FieldLabel parameter={parameter} />
      <input
        type={parameter.type === "integer" || parameter.type === "number" ? "number" : "text"}
        value={text}
        min={parameter.min ?? undefined}
        max={parameter.max ?? undefined}
        step={parameter.type === "integer" ? 1 : "any"}
        onChange={(event) => {
          const next = event.target.value;
          if (parameter.type === "int_list" || next === "") {
            onChange(next);
            return;
          }
          const parsed = parameter.type === "integer" ? Number.parseInt(next, 10) : Number(next);
          onChange(Number.isNaN(parsed) ? next : parsed);
        }}
        className={inputClass}
      />
    </label>
  );
}
