"use client";

import { ExternalLink } from "lucide-react";
import type { ReactNode } from "react";

import type { DesignAssetEmbedBlock } from "@/lib/design-document";
import {
  DesignInspectorShell,
  type DesignInspectorMode,
} from "@/components/workspace/design/DesignInspectorShell";

type Props = {
  block: DesignAssetEmbedBlock;
  onChange: (patch: Partial<DesignAssetEmbedBlock>) => void;
  onClose: () => void;
  onToast: (msg: string) => void;
  mode: DesignInspectorMode;
  onModeChange: (mode: DesignInspectorMode) => void;
  additionalControls?: ReactNode;
  /** Field names from the live/snapshot table for width sliders. */
  columnFields?: string[];
  layout?: "overlay" | "push";
  allowFloating?: boolean;
};

const FONT_OPTIONS = [
  "Arial",
  "Georgia",
  "Times New Roman",
  "Courier New",
  "Verdana",
  "Trebuchet MS",
];

function FieldLabel({ children }: { children: ReactNode }) {
  return <span className="mb-1 block text-[10.5px] text-zinc-500">{children}</span>;
}

function ToggleRow({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-[10.5px] text-zinc-500">{label}</span>
      <input
        type="checkbox"
        className="accent-check"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
    </div>
  );
}

export function TableEmbedInspector({
  block,
  onChange,
  onClose,
  onToast,
  mode,
  onModeChange,
  additionalControls,
  columnFields = [],
  layout = "overlay",
  allowFloating = true,
}: Props) {
  const widths = block.columnWidths || {};
  const catalog =
    columnFields.length > 0
      ? columnFields
      : Object.keys(widths);
  const visible =
    block.visibleColumns?.length
      ? block.visibleColumns.filter((f) => catalog.includes(f) || !catalog.length)
      : catalog;
  const fields = visible;

  function setWidth(field: string, weight: number) {
    onChange({
      columnWidths: {
        ...widths,
        [field]: Math.max(0.25, Math.min(4, weight)),
      },
    });
  }

  function toggleColumn(field: string, on: boolean) {
    const base = block.visibleColumns?.length
      ? [...block.visibleColumns]
      : [...catalog];
    const next = on
      ? catalog.filter((f) => base.includes(f) || f === field)
      : base.filter((f) => f !== field);
    if (!next.length) {
      onToast("Keep at least one column");
      return;
    }
    onChange({
      visibleColumns: next,
      columnsCap: next.length,
    });
  }


  return (
    <DesignInspectorShell
      title="Table Options"
      mode={mode}
      onModeChange={onModeChange}
      onClose={onClose}
      layout={layout}
      allowFloating={allowFloating}
    >
      <div className="space-y-3">
        <ToggleRow
          label="Show Label"
          checked={block.showTitle ?? true}
          onChange={(v) => onChange({ showTitle: v })}
        />
        {block.showTitle !== false ? (
          <label className="block">
            <FieldLabel>Label</FieldLabel>
            <input
              value={block.title ?? ""}
              placeholder="Use source label"
              onChange={(e) => onChange({ title: e.target.value })}
              className="w-full rounded border-0 bg-zinc-100/80 px-1.5 py-1 text-[10.5px] outline-none"
            />
          </label>
        ) : null}

        <ToggleRow
          label="Numbered Rows"
          checked={block.showRowNumbers ?? true}
          onChange={(v) => onChange({ showRowNumbers: v })}
        />

        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <FieldLabel>Max Columns</FieldLabel>
            <input
              type="number"
              min={1}
              max={48}
              value={block.columnsCap ?? (catalog.length || 6)}
              onChange={(e) =>
                onChange({
                  columnsCap: Math.max(
                    1,
                    Math.min(48, Number(e.target.value) || 6),
                  ),
                })
              }
              className="w-full rounded border-0 bg-zinc-100/80 px-1.5 py-1 text-[10.5px] outline-none"
            />
          </label>
          <label className="block">
            <FieldLabel>Max Rows</FieldLabel>
            <input
              type="number"
              min={1}
              max={50}
              value={block.rowsCap ?? 12}
              onChange={(e) =>
                onChange({
                  rowsCap: Math.max(
                    1,
                    Math.min(50, Number(e.target.value) || 12),
                  ),
                })
              }
              className="w-full rounded border-0 bg-zinc-100/80 px-1.5 py-1 text-[10.5px] outline-none"
            />
          </label>
        </div>

        {catalog.length > 0 ? (
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <p className="text-[10.5px] font-medium text-zinc-600">
                Show Columns
              </p>
              <div className="flex gap-1">
                <button
                  type="button"
                  className="text-[9px] font-medium text-[var(--accent)] hover:underline"
                  onClick={() =>
                    onChange({
                      visibleColumns: [...catalog],
                      columnsCap: catalog.length,
                    })
                  }
                >
                  All
                </button>
                <button
                  type="button"
                  className="text-[9px] font-medium text-zinc-500 hover:underline"
                  onClick={() => {
                    const first = catalog[0];
                    if (!first) return;
                    onChange({ visibleColumns: [first], columnsCap: 1 });
                  }}
                >
                  None
                </button>
              </div>
            </div>
            <div className="no-scrollbar max-h-36 space-y-0.5 overflow-y-auto rounded border border-zinc-100 p-1">
              {catalog.map((f) => (
                <label
                  key={f}
                  className="flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 hover:bg-zinc-50"
                >
                  <input
                    type="checkbox"
                    className="size-3 accent-[var(--accent)]"
                    checked={visible.includes(f)}
                    onChange={(e) => toggleColumn(f, e.target.checked)}
                  />
                  <span className="min-w-0 truncate text-[10px] text-zinc-800">
                    {f}
                  </span>
                </label>
              ))}
            </div>
          </div>
        ) : null}

        {fields.length > 0 ? (
          <div>
            <p className="mb-1.5 text-[10.5px] font-medium text-zinc-600">
              Column Widths
            </p>
            <div className="space-y-1.5">
              {fields.map((f) => (
                <label key={f} className="block">
                  <span className="mb-0.5 block truncate text-[10px] text-zinc-500">
                    {f}
                  </span>
                  <input
                    type="range"
                    min={0.25}
                    max={3}
                    step={0.25}
                    value={widths[f] ?? 1}
                    onChange={(e) => setWidth(f, Number(e.target.value))}
                    className="w-full accent-[var(--accent)]"
                  />
                </label>
              ))}
            </div>
          </div>
        ) : (
          <p className="text-[10px] leading-snug text-zinc-400">
            Column width sliders appear once the table has data.
          </p>
        )}

        <div className="rounded-md border border-zinc-100 bg-zinc-50/80 p-2">
          <p className="mb-2 text-[10.5px] font-medium text-zinc-600">
            Header
          </p>
          <div className="space-y-2">
            <label className="block">
              <FieldLabel>Font</FieldLabel>
              <select
                value={block.headerFontFamily || "Arial"}
                onChange={(e) => onChange({ headerFontFamily: e.target.value })}
                className="w-full rounded border-0 bg-white px-1.5 py-1 text-[10.5px] outline-none"
              >
                {FONT_OPTIONS.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              <label className="block">
                <FieldLabel>Size</FieldLabel>
                <input
                  type="number"
                  min={6}
                  max={18}
                  value={block.headerFontSize ?? 10}
                  onChange={(e) =>
                    onChange({
                      headerFontSize: Math.max(
                        6,
                        Math.min(18, Number(e.target.value) || 10),
                      ),
                    })
                  }
                  className="w-full rounded border-0 bg-white px-1.5 py-1 text-[10.5px] outline-none"
                />
              </label>
              <label className="block">
                <FieldLabel>Text</FieldLabel>
                <input
                  type="color"
                  value={block.headerColor || "#3f3f46"}
                  onChange={(e) => onChange({ headerColor: e.target.value })}
                  className="h-7 w-full cursor-pointer rounded border border-zinc-200"
                />
              </label>
              <label className="block">
                <FieldLabel>Fill</FieldLabel>
                <input
                  type="color"
                  value={block.headerBackground || "#f4f4f5"}
                  onChange={(e) =>
                    onChange({ headerBackground: e.target.value })
                  }
                  className="h-7 w-full cursor-pointer rounded border border-zinc-200"
                />
              </label>
            </div>
          </div>
        </div>

        <div className="rounded-md border border-zinc-100 bg-zinc-50/80 p-2">
          <p className="mb-2 text-[10.5px] font-medium text-zinc-600">
            Values
          </p>
          <div className="space-y-2">
            <label className="block">
              <FieldLabel>Font</FieldLabel>
              <select
                value={block.cellFontFamily || "Arial"}
                onChange={(e) => onChange({ cellFontFamily: e.target.value })}
                className="w-full rounded border-0 bg-white px-1.5 py-1 text-[10.5px] outline-none"
              >
                {FONT_OPTIONS.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              <label className="block">
                <FieldLabel>Size</FieldLabel>
                <input
                  type="number"
                  min={6}
                  max={18}
                  value={block.cellFontSize ?? 9}
                  onChange={(e) =>
                    onChange({
                      cellFontSize: Math.max(
                        6,
                        Math.min(18, Number(e.target.value) || 9),
                      ),
                    })
                  }
                  className="w-full rounded border-0 bg-white px-1.5 py-1 text-[10.5px] outline-none"
                />
              </label>
              <label className="block">
                <FieldLabel>Text</FieldLabel>
                <input
                  type="color"
                  value={block.cellColor || "#27272a"}
                  onChange={(e) => onChange({ cellColor: e.target.value })}
                  className="h-7 w-full cursor-pointer rounded border border-zinc-200"
                />
              </label>
              <label className="block">
                <FieldLabel>Fill</FieldLabel>
                <input
                  type="color"
                  value={block.cellBackground || "#ffffff"}
                  onChange={(e) => onChange({ cellBackground: e.target.value })}
                  className="h-7 w-full cursor-pointer rounded border border-zinc-200"
                />
              </label>
            </div>
          </div>
        </div>

        <p className="text-[10px] leading-snug text-zinc-400">
          Look stays on this embed. Data rematerializes per study area when
          Frame Workflow or Presentation Script run.
        </p>

        <button
          type="button"
          className="flex w-full cursor-pointer items-center justify-center gap-1 rounded border border-zinc-200 py-1.5 text-[10.5px] font-medium text-zinc-600 hover:bg-zinc-50"
          onClick={() => onToast("Opens The Source Table On Its Map Board")}
        >
          <ExternalLink className="size-3" strokeWidth={1.75} />
          Edit On Board
        </button>
        {additionalControls}
      </div>
    </DesignInspectorShell>
  );
}
