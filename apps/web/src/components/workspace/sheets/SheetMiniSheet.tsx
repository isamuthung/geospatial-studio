"use client";

import * as React from "react";
import { Trash2 } from "lucide-react";

import {
  sheetIsCoordinateField,
  sheetColumnReorderLocked,
  sheetOutputFieldIsProtected,
  isSheetFindMetricField,
  isSheetFindMetricSourceField,
  isSheetLookupField,
  isSheetSpatialWithinField,
  isSheetUniqueValuesField,
  orderedSheetOutputFields,
  type SheetOutputField,
  type SheetSession,
} from "@/lib/sheet-document";

const GHOST_ROWS = 8;
const COL_W = 128;
const PAD_COL_W = 40;
const PAD_COLS = 2;
const CORNER_W = 28;
const ACCENT_EDGE = "0 0 0 2px var(--accent)";

function FieldTag({
  session,
  field,
}: {
  session: SheetSession;
  field: SheetOutputField;
}) {
  const isPrimary = session.primaryFieldId === field.id;
  const isGeom = session.geometryFieldId === field.id;
  const isCoord = sheetIsCoordinateField(field, session);
  let recipe: React.ReactNode = null;
  if (isGeom || (isCoord && field.type === "geometry")) {
    recipe = (
      <span className="shrink-0 rounded bg-zinc-200 px-1 py-px text-[8px] font-bold tracking-wide text-zinc-600">
        Geom
      </span>
    );
  } else if (isCoord) {
    recipe = (
      <span className="shrink-0 rounded bg-zinc-200/80 px-1 py-px text-[8px] font-bold tracking-wide text-zinc-500">
        XY
      </span>
    );
  } else if (
    isSheetFindMetricField(field) ||
    isSheetFindMetricSourceField(field)
  ) {
    recipe = (
      <span className="shrink-0 rounded bg-sky-100 px-1 py-px text-[8px] font-bold tracking-wide text-sky-800">
        Find
      </span>
    );
  } else if (isSheetSpatialWithinField(field)) {
    recipe = (
      <span className="shrink-0 rounded bg-amber-100 px-1 py-px text-[8px] font-bold tracking-wide text-amber-800">
        Polygon
      </span>
    );
  } else if (isSheetLookupField(field)) {
    recipe = (
      <span className="shrink-0 rounded bg-violet-100 px-1 py-px text-[8px] font-bold tracking-wide text-violet-800">
        Table
      </span>
    );
  } else if (isSheetUniqueValuesField(session, field)) {
    recipe = (
      <span className="shrink-0 rounded bg-teal-100 px-1 py-px text-[8px] font-bold tracking-wide text-teal-800">
        Unique
      </span>
    );
  } else if (
    field.sources.length === 0 ||
    field.valueRule?.kind === "constant" ||
    field.valueRule?.kind === "manual" ||
    field.valueRule?.kind === "by_match_status"
  ) {
    recipe = (
      <span className="shrink-0 rounded bg-emerald-100 px-1 py-px text-[8px] font-bold tracking-wide text-emerald-800">
        Custom
      </span>
    );
  }
  return (
    <>
      {isPrimary ? (
        <span className="shrink-0 rounded bg-red-100 px-1 py-px text-[8px] font-bold tracking-wide text-red-700">
          Primary
        </span>
      ) : null}
      {recipe}
    </>
  );
}

export function SheetMiniSheet({
  session,
  selectedIds,
  onSelect,
  onReorder,
  onRemoveSelected,
  onPadColumn,
}: {
  session: SheetSession;
  selectedIds: string[];
  onSelect: (
    id: string,
    e?: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean },
  ) => void;
  onReorder: (fromId: string, toId: string) => void;
  onRemoveSelected: () => void;
  onPadColumn: () => void;
}) {
  const fields = orderedSheetOutputFields(session);
  const selectedSet = new Set(selectedIds);
  const [dragField, setDragField] = React.useState<string | null>(null);
  const [dropTarget, setDropTarget] = React.useState<string | null>(null);
  const rootRef = React.useRef<HTMLDivElement | null>(null);
  const canDelete = selectedIds.some((id) => {
    const field = session.outputFields.find((f) => f.id === id);
    return field && !sheetOutputFieldIsProtected(field, session);
  });

  return (
    <div
      ref={rootRef}
      tabIndex={0}
      aria-label="Sheets column schematic"
      className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-white outline-none"
      onKeyDown={(e) => {
        const tag = (e.target as HTMLElement).tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
        if ((e.key === "Delete" || e.key === "Backspace") && canDelete) {
          e.preventDefault();
          onRemoveSelected();
        }
      }}
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-zinc-200 px-2 py-1">
        <p className="text-[10px] font-semibold tracking-wide text-zinc-400 uppercase">
          Columns
        </p>
        <button
          type="button"
          disabled={!canDelete}
          title="Delete"
          aria-label="Delete selected columns"
          onClick={onRemoveSelected}
          className="inline-flex size-6 items-center justify-center rounded text-zinc-400 hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-30"
        >
          <Trash2 className="size-3.5" strokeWidth={1.75} />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto p-2">
        <table
          className="border-collapse text-left"
          style={{
            minWidth:
              CORNER_W + fields.length * COL_W + PAD_COLS * PAD_COL_W,
          }}
        >
          <thead>
            <tr>
              <th
                className="sticky left-0 z-20 border border-zinc-200 bg-zinc-50 px-1 py-1 text-center text-[9px] font-semibold text-zinc-400"
                style={{ width: CORNER_W, minWidth: CORNER_W }}
              >
                #
              </th>
              {fields.map((f) => {
                const selected = selectedSet.has(f.id);
                const locked = sheetColumnReorderLocked(f, session);
                return (
                  <th
                    key={f.id}
                    title={f.alias || f.name || undefined}
                    draggable={!locked}
                    onDragStart={(e) => {
                      if (locked) {
                        e.preventDefault();
                        return;
                      }
                      setDragField(f.id);
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData("text/plain", f.id);
                    }}
                    onDragOver={(e) => {
                      if (locked) return;
                      e.preventDefault();
                      e.dataTransfer.dropEffect = "move";
                      setDropTarget(f.id);
                    }}
                    onDragLeave={() => {
                      setDropTarget((cur) => (cur === f.id ? null : cur));
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      const from =
                        e.dataTransfer.getData("text/plain") || dragField;
                      if (from) onReorder(from, f.id);
                      setDragField(null);
                      setDropTarget(null);
                    }}
                    onDragEnd={() => {
                      setDragField(null);
                      setDropTarget(null);
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      rootRef.current?.focus();
                      onSelect(f.id, {
                        shiftKey: e.shiftKey,
                        ctrlKey: e.ctrlKey,
                        metaKey: e.metaKey,
                      });
                    }}
                    className={`relative ${locked ? "cursor-pointer" : "cursor-grab"} border border-zinc-200 bg-white px-1.5 py-1 align-bottom text-[11px] font-semibold text-zinc-800 ${
                      dropTarget === f.id ? "bg-[var(--accent-soft)]" : ""
                    }`}
                    style={{
                      width: COL_W,
                      minWidth: COL_W,
                      maxWidth: COL_W,
                      boxShadow: selected ? ACCENT_EDGE : undefined,
                    }}
                  >
                    <span className="block truncate">{f.alias || f.name}</span>
                    <span className="mt-0.5 flex items-center gap-0.5">
                      <FieldTag session={session} field={f} />
                    </span>
                  </th>
                );
              })}
              {Array.from({ length: PAD_COLS }, (_, i) => (
                <th
                  key={`pad-${i}`}
                  title="Add Column"
                  onClick={() => {
                    rootRef.current?.focus();
                    onPadColumn();
                  }}
                  className="cursor-pointer border border-dashed border-zinc-200 bg-zinc-50/80 px-1 py-1 text-center text-[10px] font-semibold text-zinc-400 hover:border-[var(--accent)] hover:text-[var(--accent)]"
                  style={{ width: PAD_COL_W, minWidth: PAD_COL_W }}
                >
                  +
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: GHOST_ROWS }, (_, row) => (
              <tr key={row}>
                <td
                  className="sticky left-0 z-10 border border-zinc-200 bg-zinc-50 px-1 py-1.5 text-center text-[9px] text-zinc-300"
                  style={{ width: CORNER_W, minWidth: CORNER_W }}
                >
                  {row + 1}
                </td>
                {fields.map((f) => (
                  <td
                    key={f.id}
                    className="border border-zinc-200 bg-white"
                    style={{
                      width: COL_W,
                      minWidth: COL_W,
                      height: 22,
                      boxShadow: selectedSet.has(f.id)
                        ? "inset 2px 0 0 var(--accent)"
                        : undefined,
                    }}
                  />
                ))}
                {Array.from({ length: PAD_COLS }, (_, i) => (
                  <td
                    key={`pad-body-${i}`}
                    className="border border-dashed border-zinc-200 bg-zinc-50/40"
                    style={{ width: PAD_COL_W, minWidth: PAD_COL_W, height: 22 }}
                  />
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-[10px] leading-snug text-zinc-400">
          Schema only — cell values live in Spreadsheet. Drag headers to
          reorder.
        </p>
      </div>
    </div>
  );
}
