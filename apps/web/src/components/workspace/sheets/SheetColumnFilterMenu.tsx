"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import {
  ArrowDownAZ,
  ArrowUpAZ,
  Check,
  ChevronDown,
  Columns2,
  EyeOff,
  Pencil,
  Search,
  Trash2,
} from "lucide-react";

import {
  clampMenuBox,
  menuAnchorFromEl,
  type MenuAnchor,
} from "@/components/workspace/sheets/useAnchoredMenuPos";

import {
  SHEET_FILTER_CONDITION_OPTIONS,
  emptySheetColumnFilter,
  filterConditionValueCount,
  formatSheetFilterValueLabel,
  type SheetColumnFilterState,
  type SheetFilterConditionOp,
} from "@/lib/sheet-column-filter";
import { styleTitleCase } from "@/lib/style-title-case";

type SortDir = "asc" | "desc" | null;

type Props = {
  fieldId: string;
  /** Already collected. Prefer `loadUniqueValues` so opening the menu does not scan. */
  uniqueValues?: string[];
  /** Distinct values for this column. Called only after Filter By Values is opened. */
  loadUniqueValues?: () => string[];
  applied: SheetColumnFilterState | null;
  /** Sort currently applied to THIS column (null when another/no column is sorted). */
  sortDir: SortDir;
  /**
   * Save: apply the drafted sort + filter together. This is the only moment
   * heavy work (re-sort / re-filter) happens — choosing options stays instant.
   */
  onApply: (filter: SheetColumnFilterState | null, sortDir: SortDir) => void;
  onClose: () => void;
  /** Column actions run immediately and close the menu. Omit to hide the row. */
  onInsertLeft?: () => void;
  onInsertRight?: () => void;
  onRename?: () => void;
  onHide?: () => void;
  onDelete?: () => void;
  /** Viewport point to hang under (typically the trigger center / bottom). */
  anchor?: MenuAnchor;
  /** When set, the menu centers on this control and stays on screen. */
  anchorRef?: RefObject<HTMLElement | null>;
};

const rowBtn =
  "flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12px] text-zinc-800 hover:bg-zinc-50 disabled:text-zinc-300 disabled:hover:bg-transparent";
const linkBtn =
  "text-[11px] font-medium text-[var(--accent)] hover:underline disabled:text-zinc-300 disabled:no-underline";

export function SheetColumnFilterMenu({
  fieldId,
  uniqueValues,
  loadUniqueValues,
  applied,
  sortDir,
  onApply,
  onClose,
  onInsertLeft,
  onInsertRight,
  onRename,
  onHide,
  onDelete,
  anchor,
  anchorRef,
}: Props) {
  const [conditionOpen, setConditionOpen] = useState(false);
  const [valuesOpen, setValuesOpen] = useState(false);
  const [listedValues, setListedValues] = useState<string[] | null>(null);
  const [search, setSearch] = useState("");
  // Drafted sort — not applied until Save, and clicking the active direction
  // again clears it (so removing a sort is a single click → highlight off).
  const [draftSort, setDraftSort] = useState<SortDir>(sortDir);
  const [draft, setDraft] = useState<SheetColumnFilterState>(() =>
    applied && applied.fieldId === fieldId
      ? {
          ...applied,
          excludedValues: [...applied.excludedValues],
        }
      : emptySheetColumnFilter(fieldId),
  );

  const valueCount = filterConditionValueCount(draft.conditionOp);
  const knownValues = listedValues ?? uniqueValues ?? [];
  const q = search.trim().toLowerCase();
  const visibleValues = useMemo(
    () =>
      knownValues.filter((value) =>
        formatSheetFilterValueLabel(value).toLowerCase().includes(q),
      ),
    [knownValues, q],
  );

  const loadRef = useRef(loadUniqueValues);
  const passedValuesRef = useRef(uniqueValues);
  useEffect(() => {
    loadRef.current = loadUniqueValues;
    passedValuesRef.current = uniqueValues;
  });
  useEffect(() => {
    if (!valuesOpen || listedValues != null) return;
    const timer = window.setTimeout(() => {
      const load = loadRef.current;
      setListedValues(load ? load() : (passedValuesRef.current ?? []));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [valuesOpen, listedValues]);
  const excluded = new Set(draft.excludedValues);
  const visibleChecked = visibleValues.filter((value) => !excluded.has(value)).length;
  const allVisibleChecked =
    visibleValues.length > 0 && visibleChecked === visibleValues.length;

  function patch(next: Partial<SheetColumnFilterState>) {
    setDraft((prev) => ({ ...prev, ...next, fieldId }));
  }

  function toggleValue(value: string) {
    setDraft((prev) => {
      const has = prev.excludedValues.includes(value);
      return {
        ...prev,
        fieldId,
        excludedValues: has
          ? prev.excludedValues.filter((v) => v !== value)
          : [...prev.excludedValues, value],
      };
    });
  }

  function selectVisible(include: boolean) {
    setDraft((prev) => {
      const next = new Set(prev.excludedValues);
      for (const value of visibleValues) {
        if (include) next.delete(value);
        else next.add(value);
      }
      return { ...prev, fieldId, excludedValues: [...next] };
    });
  }

  function commit() {
    const next: SheetColumnFilterState = {
      ...draft,
      fieldId,
      excludedValues:
        listedValues == null && !uniqueValues
          ? draft.excludedValues
          : draft.excludedValues.filter((value) => knownValues.includes(value)),
    };
    onApply(next, draftSort);
    onClose();
  }

  const hasColumnActions = Boolean(
    onInsertLeft || onInsertRight || onRename || onHide || onDelete,
  );

  const rootRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const place = () => {
      const live = anchorRef?.current
        ? menuAnchorFromEl(anchorRef.current)
        : anchor;
      if (!live) return;
      const next = clampMenuBox(
        live,
        { width: el.offsetWidth, height: el.offsetHeight },
        { align: "center", offsetY: 4 },
      );
      el.style.left = `${next.left}px`;
      el.style.top = `${next.top}px`;
      el.style.visibility = "visible";
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(el);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [anchor?.x, anchor?.y, anchorRef]);

  const node = (
    <div
      ref={rootRef}
      data-filter-menu=""
      data-sheets-draft=""
      className="fixed z-[200] w-[min(100vw,18.5rem)] max-w-[calc(100vw-1rem)] overflow-hidden rounded border border-zinc-200 bg-white text-left shadow-lg"
      style={{ left: 8, top: 8, visibility: "hidden" }}
    >
      <button
        type="button"
        onClick={() => setDraftSort((cur) => (cur === "asc" ? null : "asc"))}
        className={rowBtn}
      >
        <ArrowDownAZ
          className={`size-3.5 shrink-0 ${
            draftSort === "asc" ? "text-[var(--accent)]" : "text-zinc-500"
          }`}
          strokeWidth={1.75}
        />
        <span className={draftSort === "asc" ? "font-medium text-[var(--accent)]" : ""}>
          Sort A to Z
        </span>
      </button>
      <button
        type="button"
        onClick={() => setDraftSort((cur) => (cur === "desc" ? null : "desc"))}
        className={rowBtn}
      >
        <ArrowUpAZ
          className={`size-3.5 shrink-0 ${
            draftSort === "desc" ? "text-[var(--accent)]" : "text-zinc-500"
          }`}
          strokeWidth={1.75}
        />
        <span className={draftSort === "desc" ? "font-medium text-[var(--accent)]" : ""}>
          Sort Z to A
        </span>
      </button>

      <div className="border-t border-zinc-200" />

      <button
        type="button"
        onClick={() => setConditionOpen((v) => !v)}
        className={`${rowBtn} justify-between`}
        aria-expanded={conditionOpen}
      >
        <span>{styleTitleCase("Filter by condition")}</span>
        <ChevronDown
          className={`size-3.5 shrink-0 text-zinc-400 transition-transform ${
            conditionOpen ? "" : "-rotate-90"
          }`}
          strokeWidth={2}
        />
      </button>
      {conditionOpen ? (
        <div className="space-y-2 px-3 pb-2.5">
          <select
            value={draft.conditionOp}
            onChange={(e) =>
              patch({
                conditionOp: e.target.value as SheetFilterConditionOp,
              })
            }
            className="w-full rounded border border-zinc-200 bg-white px-2 py-1 text-[11px] text-zinc-800 outline-none focus:border-[var(--accent)]"
          >
            <option value="none">None</option>
            <optgroup label="Text">
              {SHEET_FILTER_CONDITION_OPTIONS.filter((o) => o.group === "text").map(
                (o) => (
                  <option key={o.op} value={o.op}>
                    {o.label}
                  </option>
                ),
              )}
            </optgroup>
            <optgroup label="Number">
              {SHEET_FILTER_CONDITION_OPTIONS.filter((o) => o.group === "number").map(
                (o) => (
                  <option key={o.op} value={o.op}>
                    {o.label}
                  </option>
                ),
              )}
            </optgroup>
          </select>
          {valueCount >= 1 ? (
            <input
              value={draft.conditionValue}
              onChange={(e) => patch({ conditionValue: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === "Enter") commit();
              }}
              placeholder={draft.conditionOp === "between" ? "From" : "Value"}
              className="w-full rounded border border-zinc-200 px-2 py-1 text-[11px] outline-none focus:border-[var(--accent)]"
            />
          ) : null}
          {valueCount >= 2 ? (
            <input
              value={draft.conditionValue2}
              onChange={(e) => patch({ conditionValue2: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === "Enter") commit();
              }}
              placeholder="To"
              className="w-full rounded border border-zinc-200 px-2 py-1 text-[11px] outline-none focus:border-[var(--accent)]"
            />
          ) : null}
        </div>
      ) : null}

      <div className="border-t border-zinc-200" />

      <button
        type="button"
        onClick={() => setValuesOpen((v) => !v)}
        className={`${rowBtn} justify-between`}
        aria-expanded={valuesOpen}
      >
        <span>{styleTitleCase("Filter by values")}</span>
        <ChevronDown
          className={`size-3.5 shrink-0 text-zinc-400 transition-transform ${
            valuesOpen ? "" : "-rotate-90"
          }`}
          strokeWidth={2}
        />
      </button>
      {valuesOpen ? (
        <div className="px-3 pb-2.5">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                className={linkBtn}
                disabled={!visibleValues.length || allVisibleChecked}
                onClick={() => selectVisible(true)}
              >
                Select all {visibleValues.length}
              </button>
              <button
                type="button"
                className={linkBtn}
                disabled={!visibleValues.length || visibleChecked === 0}
                onClick={() => selectVisible(false)}
              >
                Clear
              </button>
            </div>
            <span className="shrink-0 text-[11px] text-zinc-500">
              Displaying {visibleValues.length}
            </span>
          </div>
          <label className="relative mb-1.5 block">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search values"
              className="w-full rounded border border-zinc-200 py-1 pr-7 pl-2 text-[11px] outline-none focus:border-[var(--accent)]"
            />
            <Search
              className="pointer-events-none absolute top-1/2 right-2 size-3 -translate-y-1/2 text-zinc-400"
              strokeWidth={2}
            />
          </label>
          <ul className="max-h-40 overflow-auto [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
            {listedValues == null && !uniqueValues ? (
              <li className="px-1 py-2 text-[11px] text-zinc-400">Loading…</li>
            ) : visibleValues.length === 0 ? (
              <li className="px-1 py-2 text-[11px] text-zinc-400">No values</li>
            ) : (
              visibleValues.map((value) => {
                const checked = !excluded.has(value);
                const label = formatSheetFilterValueLabel(value);
                return (
                  <li key={value || "__blank"}>
                    <button
                      type="button"
                      onClick={() => toggleValue(value)}
                      className="flex w-full items-center gap-2 rounded px-1 py-1 text-left text-[12px] text-zinc-800 hover:bg-zinc-50"
                    >
                      <span className="flex size-3.5 shrink-0 items-center justify-center">
                        <Check
                          className={`size-3 ${
                            checked
                              ? "text-[var(--accent)]"
                              : "text-transparent"
                          }`}
                          strokeWidth={2.5}
                        />
                      </span>
                      <span
                        className={
                          value
                            ? "min-w-0 truncate"
                            : "min-w-0 truncate text-zinc-500 italic"
                        }
                      >
                        {label}
                      </span>
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        </div>
      ) : null}

      {hasColumnActions ? (
        <>
          <div className="border-t border-zinc-200" />
          {onInsertLeft ? (
            <button type="button" onClick={onInsertLeft} className={rowBtn}>
              <Columns2 className="size-3.5 shrink-0 text-zinc-500" strokeWidth={1.75} />
              <span>Insert column left</span>
            </button>
          ) : null}
          {onInsertRight ? (
            <button type="button" onClick={onInsertRight} className={rowBtn}>
              <Columns2 className="size-3.5 shrink-0 text-zinc-500" strokeWidth={1.75} />
              <span>Insert column right</span>
            </button>
          ) : null}
          {onRename ? (
            <button type="button" onClick={onRename} className={rowBtn}>
              <Pencil className="size-3.5 shrink-0 text-zinc-500" strokeWidth={1.75} />
              <span>Rename column</span>
            </button>
          ) : null}
          {onHide ? (
            <button type="button" onClick={onHide} className={rowBtn}>
              <EyeOff className="size-3.5 shrink-0 text-zinc-500" strokeWidth={1.75} />
              <span>Hide column</span>
            </button>
          ) : null}
          {onDelete ? (
            <button
              type="button"
              onClick={onDelete}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12px] text-rose-600 hover:bg-rose-50"
            >
              <Trash2 className="size-3.5 shrink-0" strokeWidth={1.75} />
              <span>Delete column</span>
            </button>
          ) : null}
        </>
      ) : null}

      <div className="flex items-center justify-end gap-1.5 border-t border-zinc-200 px-3 py-2">
        <button
          type="button"
          onClick={onClose}
          className="rounded border border-zinc-200 px-2.5 py-1 text-[11px] font-semibold text-[var(--accent)] hover:bg-zinc-50"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={commit}
          className="rounded bg-[var(--accent)] px-3 py-1 text-[11px] font-semibold text-white hover:opacity-90"
        >
          Save
        </button>
      </div>
    </div>
  );
  if (typeof document === "undefined") return node;
  return createPortal(node, document.body);
}
