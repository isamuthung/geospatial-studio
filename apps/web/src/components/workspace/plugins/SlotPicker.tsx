"use client";

import { useId, useState } from "react";

import {
  sourceDetail,
  sourcesForSlot,
  type PluginSourceOption,
  type SlotAssignment,
} from "@/lib/plugin-config";
import { nextTypeaheadIndex, searchSlotSources } from "@/lib/plugin-slot-ui";
import type { PluginSlot } from "@/lib/plugins";

type Props = {
  slot: PluginSlot;
  sources: PluginSourceOption[];
  assignments: SlotAssignment[];
  onChange: (next: SlotAssignment[]) => void;
  onSearchFocus?: () => void;
};

const inputClass =
  "h-8 w-full rounded border border-[var(--pp-border)] bg-[var(--pp-card)] px-2 text-[13px] text-[var(--pp-fg)] outline-none focus:border-[var(--pp-fg)]";

function assignmentOf(source: PluginSourceOption): SlotAssignment {
  return {
    sourceKind: source.sourceKind,
    sourceId: source.sourceId,
    fieldMap: {},
    valueMap: {},
  };
}

export function LayerSearch({
  slotLabel,
  selected,
  options,
  onSelect,
  onClear,
  onFocus,
}: {
  slotLabel: string;
  selected: PluginSourceOption | null;
  options: PluginSourceOption[];
  onSelect: (source: PluginSourceOption) => void;
  onClear: () => void;
  onFocus?: () => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const listId = useId();
  const query = draft ?? "";
  const matches = !open ? [] : draft === null ? options : searchSlotSources(options, query);
  const text = draft ?? selected?.name ?? "";

  function choose(source: PluginSourceOption) {
    onSelect(source);
    setDraft(null);
    setOpen(false);
    setActive(-1);
  }

  return (
    <div className="relative">
      <input
        role="combobox"
        aria-label={slotLabel}
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-autocomplete="list"
        value={text}
        placeholder="Search Layers"
        onChange={(event) => {
          const next = event.target.value;
          setOpen(true);
          setDraft(next);
          if (!next.trim()) onClear();
          const found = searchSlotSources(options, next);
          setActive(found.length ? 0 : -1);
        }}
        onKeyDown={(event) => {
          const key = event.key;
          if (!open && key !== "Escape") return;
          if (key === "ArrowDown" || key === "ArrowUp" || key === "Home" || key === "End") {
            event.preventDefault();
            setActive((current) => nextTypeaheadIndex(current, key, matches.length));
            return;
          }
          if (event.key === "Enter") {
            event.preventDefault();
            const pick = matches[active] || matches[0];
            if (pick) choose(pick);
            return;
          }
          if (event.key === "Escape") {
            setDraft(null);
            setOpen(false);
            setActive(-1);
          }
        }}
        onFocus={(event) => {
          setOpen(true);
          setDraft(null);
          setActive(options.length ? 0 : -1);
          onFocus?.();
          event.currentTarget.select();
        }}
        onBlur={() => {
          window.setTimeout(() => {
            setDraft(null);
            setOpen(false);
            setActive(-1);
          }, 0);
        }}
        className={inputClass}
      />
      {open ? (
        <div
          id={listId}
          role="listbox"
          className="absolute left-0 right-0 top-9 z-20 max-h-48 overflow-auto rounded-md border border-[var(--pp-border)] bg-[var(--pp-card)] py-1 shadow-lg"
        >
          {matches.length === 0 ? (
            <p className="px-2 py-1.5 text-[12px] text-[var(--pp-muted)]">
              Add catalog data to the project to use it here.
            </p>
          ) : (
            matches.map((source, index) => {
              const rawKind = source.geometry || source.kind;
              const badge = rawKind.charAt(0).toUpperCase() + rawKind.slice(1);
              return (
                <button
                  key={`${source.sourceKind}:${source.sourceId}`}
                  type="button"
                  role="option"
                  aria-selected={index === active}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => choose(source)}
                  className={`flex w-full items-center gap-2 px-2 py-1.5 text-left text-[13px] ${
                    index === active ? "bg-[var(--pp-hover)]" : ""
                  }`}
                >
                  <span className="min-w-0 flex-1 truncate">{source.name}</span>
                  <span className="shrink-0 rounded bg-[var(--pp-hover)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--pp-muted)]">
                    {badge}
                  </span>
                  <span className="shrink-0 text-[11px] tabular-nums text-[var(--pp-muted)]">
                    {source.featureCount != null ? source.featureCount.toLocaleString() : sourceDetail(source)}
                  </span>
                </button>
              );
            })
          )}
        </div>
      ) : null}
    </div>
  );
}

export function SlotPicker({ slot, sources, assignments, onChange, onSearchFocus }: Props) {
  const options = sourcesForSlot(slot, sources);
  const [extra, setExtra] = useState(false);
  const rows = slot.multiple ? assignments : assignments.slice(0, 1);
  const showEmpty = !slot.multiple ? rows.length === 0 : extra || rows.length === 0;
  const searches: Array<SlotAssignment | null> = showEmpty ? [...rows, null] : rows;
  const chosen = new Set(assignments.map((row) => `${row.sourceKind}:${row.sourceId}`));

  function replaceAt(index: number, source: PluginSourceOption | null) {
    if (!source) {
      onChange(assignments.filter((_, itemIndex) => itemIndex !== index));
      return;
    }
    const next = assignments.slice();
    const created = assignmentOf(source);
    if (index >= next.length) next.push(created);
    else next[index] = created;
    setExtra(false);
    onChange(slot.multiple ? next : next.slice(0, 1));
  }

  return (
    <div className="space-y-2">
      {searches.map((row, index) => {
        const selected =
          options.find((item) => item.sourceKind === row?.sourceKind && item.sourceId === row?.sourceId) || null;
        const available = options.filter((item) => {
          const id = `${item.sourceKind}:${item.sourceId}`;
          return !chosen.has(id) || id === (row ? `${row.sourceKind}:${row.sourceId}` : "");
        });
        return (
          <LayerSearch
            key={`${row?.sourceKind || "none"}:${row?.sourceId || "empty"}:${index}`}
            slotLabel={slot.label}
            selected={selected}
            options={available}
            onSelect={(source) => replaceAt(index, source)}
            onClear={() => replaceAt(index, null)}
            onFocus={onSearchFocus}
          />
        );
      })}
      {slot.multiple && !extra && assignments.length > 0 ? (
        <button
          type="button"
          onClick={() => setExtra(true)}
          className="text-[12px] font-medium text-[var(--pp-fg)] underline underline-offset-2"
        >
          Add Layer
        </button>
      ) : null}
    </div>
  );
}
