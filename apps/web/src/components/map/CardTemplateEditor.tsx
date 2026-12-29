"use client";

import { useState } from "react";

import {
  emptyCardTemplate,
  fieldsMatchingPattern,
  newBlockId,
  type CardFieldSpec,
  type CardNumberFormat,
  type CardTemplate,
  type CardTemplateBlock,
} from "@/lib/feature-card-template";

const FORMATS: { id: CardNumberFormat; label: string }[] = [
  { id: "raw", label: "Text" },
  { id: "number", label: "Number" },
  { id: "integer", label: "Integer" },
  { id: "percent", label: "Percent" },
];

type Props = {
  template: CardTemplate | null;
  fields: string[];
  onSave: (template: CardTemplate | null) => void;
  saving?: boolean;
};

function templateForSave(draft: CardTemplate): CardTemplate | null {
  const blocks: CardTemplate["blocks"] = [];
  for (const block of draft.blocks) {
    if (block.type === "fields" || block.type === "bars") {
      const items = block.items.filter(
        (item) =>
          (item.field && item.field.trim()) ||
          (item.pattern && /[*?]/.test(item.pattern) && /^[\w.*?-]+$/.test(item.pattern)),
      );
      if (items.length) blocks.push({ ...block, items });
    } else if (block.type === "list") {
      if (block.field) blocks.push(block);
    } else if (block.type === "text" && block.text.trim()) {
      blocks.push(block);
    }
  }
  if (!draft.headerField && !draft.subheaderField && blocks.length === 0) return null;
  return {
    ...(draft.headerField ? { headerField: draft.headerField } : {}),
    ...(draft.subheaderField ? { subheaderField: draft.subheaderField } : {}),
    blocks,
  };
}

function move<T>(items: T[], index: number, dir: -1 | 1): T[] {
  const next = index + dir;
  if (next < 0 || next >= items.length) return items;
  const copy = items.slice();
  const [row] = copy.splice(index, 1);
  copy.splice(next, 0, row!);
  return copy;
}

export function CardTemplateEditor({ template, fields, onSave, saving = false }: Props) {
  const [draft, setDraft] = useState<CardTemplate>(
    () => template || emptyCardTemplate(),
  );
  const names = fields.filter((name) => name && !name.startsWith("__"));

  function patchBlock(index: number, block: CardTemplateBlock) {
    setDraft((current) => ({
      ...current,
      blocks: current.blocks.map((entry, i) => (i === index ? block : entry)),
    }));
  }

  return (
    <div className="flex flex-col gap-3 text-[11px] text-zinc-800">
      <p className="text-[10px] leading-snug text-zinc-500">
        This card replaces the default field list on the map, a published map, Storymap, and a static export.
      </p>
      <label className="block">
        <span className="text-[10px] font-medium text-zinc-500">Header field</span>
        <select
          value={draft.headerField || ""}
          onChange={(e) =>
            setDraft((current) => ({ ...current, headerField: e.target.value || null }))
          }
          className="mt-0.5 h-7 w-full rounded bg-zinc-100/80 px-1.5"
        >
          <option value="">Layer title</option>
          {names.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="text-[10px] font-medium text-zinc-500">Subheader field</span>
        <select
          value={draft.subheaderField || ""}
          onChange={(e) =>
            setDraft((current) => ({
              ...current,
              subheaderField: e.target.value || null,
            }))
          }
          className="mt-0.5 h-7 w-full rounded bg-zinc-100/80 px-1.5"
        >
          <option value="">None</option>
          {names.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </label>

      {draft.blocks.map((block, index) => (
        <section key={block.id} className="rounded border border-zinc-200 p-2">
          <div className="mb-1.5 flex items-center gap-1">
            <span className="flex-1 font-medium capitalize text-zinc-600">{block.type}</span>
            <button type="button" className="px-1 text-zinc-400" onClick={() => setDraft((c) => ({ ...c, blocks: move(c.blocks, index, -1) }))}>
              Up
            </button>
            <button type="button" className="px-1 text-zinc-400" onClick={() => setDraft((c) => ({ ...c, blocks: move(c.blocks, index, 1) }))}>
              Down
            </button>
            <button
              type="button"
              className="px-1 text-zinc-400"
              onClick={() =>
                setDraft((c) => ({ ...c, blocks: c.blocks.filter((_, i) => i !== index) }))
              }
            >
              Remove
            </button>
          </div>
          {block.type === "fields" || block.type === "bars" ? (
            <FieldBlockEditor
              block={block}
              fields={names}
              onChange={(next) => patchBlock(index, next)}
            />
          ) : null}
          {block.type === "list" ? (
            <div className="flex flex-col gap-1">
              <select
                value={block.field}
                onChange={(e) => patchBlock(index, { ...block, field: e.target.value })}
                className="h-7 rounded bg-zinc-100/80 px-1.5"
              >
                {names.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
              <input
                value={block.delimiter || ","}
                onChange={(e) => patchBlock(index, { ...block, delimiter: e.target.value })}
                aria-label="Delimiter"
                className="h-7 rounded bg-zinc-100/80 px-1.5"
              />
            </div>
          ) : null}
          {block.type === "text" ? (
            <textarea
              value={block.text}
              onChange={(e) => patchBlock(index, { ...block, text: e.target.value })}
              rows={3}
              placeholder="Use {field} for a value"
              className="w-full rounded bg-zinc-100/80 px-1.5 py-1"
            />
          ) : null}
        </section>
      ))}

      <div className="flex flex-wrap gap-1">
        <button type="button" className="rounded bg-zinc-100 px-2 py-1" onClick={() => setDraft((c) => ({ ...c, blocks: [...c.blocks, { id: newBlockId(), type: "fields", items: [] }] }))}>
          Fields
        </button>
        <button type="button" className="rounded bg-zinc-100 px-2 py-1" onClick={() => setDraft((c) => ({ ...c, blocks: [...c.blocks, { id: newBlockId(), type: "bars", scale: "fixed", min: 0, max: 100, items: [] }] }))}>
          Bars
        </button>
        <button
          type="button"
          className="rounded bg-zinc-100 px-2 py-1"
          onClick={() =>
            setDraft((c) => ({
              ...c,
              blocks: [
                ...c.blocks,
                {
                  id: newBlockId(),
                  type: "bars",
                  scale: "fixed",
                  min: 0,
                  max: 100,
                  items: [{ pattern: "*_pctile", format: "number", decimals: 0 }],
                },
              ],
            }))
          }
        >
          Percentile bars
        </button>
        <button type="button" className="rounded bg-zinc-100 px-2 py-1" onClick={() => setDraft((c) => ({ ...c, blocks: [...c.blocks, { id: newBlockId(), type: "text", text: "" }] }))}>
          Text
        </button>
        <button type="button" className="rounded bg-zinc-100 px-2 py-1" onClick={() => setDraft((c) => ({ ...c, blocks: [...c.blocks, { id: newBlockId(), type: "list", field: names[0] || "", delimiter: "," }] }))}>
          List
        </button>
      </div>

      <div className="flex gap-2">
        <button
          type="button"
          disabled={saving}
          onClick={() => onSave(templateForSave(draft))}
          className="rounded bg-zinc-900 px-2 py-1 text-white disabled:opacity-50"
        >
          {saving ? "Saving" : "Save card"}
        </button>
        <button
          type="button"
          disabled={saving}
          onClick={() => {
            setDraft(emptyCardTemplate());
            onSave(null);
          }}
          className="rounded px-2 py-1 text-zinc-500"
        >
          Use the default card
        </button>
      </div>
    </div>
  );
}

function FieldBlockEditor({
  block,
  fields,
  onChange,
}: {
  block: Extract<CardTemplateBlock, { type: "fields" | "bars" }>;
  fields: string[];
  onChange: (block: CardTemplateBlock) => void;
}) {
  const [pattern, setPattern] = useState("*_pctile");
  const matches = fieldsMatchingPattern(fields, pattern);

  function setItems(items: CardFieldSpec[]) {
    onChange({ ...block, items });
  }

  return (
    <div className="flex flex-col gap-1.5">
      {block.type === "bars" ? (
        <div className="flex items-center gap-1">
          <select
            value={block.scale}
            onChange={(e) =>
              onChange({
                ...block,
                scale: e.target.value === "symmetric" ? "symmetric" : "fixed",
              })
            }
            className="h-7 rounded bg-zinc-100/80 px-1.5"
          >
            <option value="fixed">Fixed scale</option>
            <option value="symmetric">Symmetric</option>
          </select>
          {block.scale !== "symmetric" ? (
            <>
              <input
                type="number"
                value={block.min ?? 0}
                aria-label="Minimum"
                onChange={(e) => onChange({ ...block, min: Number(e.target.value) })}
                className="h-7 w-14 rounded bg-zinc-100/80 px-1.5"
              />
              <input
                type="number"
                value={block.max ?? 100}
                aria-label="Maximum"
                onChange={(e) => onChange({ ...block, max: Number(e.target.value) })}
                className="h-7 w-14 rounded bg-zinc-100/80 px-1.5"
              />
            </>
          ) : null}
        </div>
      ) : null}
      {block.items.map((item, index) => (
        <div key={`${item.field || item.pattern || "item"}-${index}`} className="rounded bg-zinc-50 p-1.5">
          <div className="flex gap-1">
            {item.pattern ? (
              <input
                value={item.pattern}
                aria-label="Field pattern"
                onChange={(e) =>
                  setItems(block.items.map((row, i) => (i === index ? { ...row, pattern: e.target.value, field: undefined } : row)))
                }
                className="h-7 min-w-0 flex-1 rounded bg-white px-1.5"
              />
            ) : (
              <select
                value={item.field || ""}
                aria-label="Field"
                onChange={(e) =>
                  setItems(block.items.map((row, i) => (i === index ? { ...row, field: e.target.value, pattern: undefined } : row)))
                }
                className="h-7 min-w-0 flex-1 rounded bg-white px-1.5"
              >
                {fields.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            )}
            <button type="button" className="px-1 text-zinc-400" onClick={() => setItems(block.items.filter((_, i) => i !== index))}>
              Remove
            </button>
          </div>
          {item.pattern ? (
            <p className="mt-0.5 text-[10px] text-zinc-400">
              {fieldsMatchingPattern(fields, item.pattern).length} fields match
            </p>
          ) : null}
          <div className="mt-1 flex gap-1">
            <select
              value={item.format || "raw"}
              aria-label="Format"
              onChange={(e) =>
                setItems(
                  block.items.map((row, i) =>
                    i === index ? { ...row, format: e.target.value as CardNumberFormat } : row,
                  ),
                )
              }
              className="h-7 rounded bg-white px-1"
            >
              {FORMATS.map((format) => (
                <option key={format.id} value={format.id}>
                  {format.label}
                </option>
              ))}
            </select>
            <input
              type="number"
              min={0}
              max={8}
              value={item.decimals ?? ""}
              placeholder="dec"
              aria-label="Decimals"
              onChange={(e) =>
                setItems(
                  block.items.map((row, i) =>
                    i === index
                      ? { ...row, decimals: e.target.value === "" ? undefined : Number(e.target.value) }
                      : row,
                  ),
                )
              }
              className="h-7 w-12 rounded bg-white px-1"
            />
            <input
              value={item.units || ""}
              placeholder="units"
              aria-label="Units"
              onChange={(e) =>
                setItems(block.items.map((row, i) => (i === index ? { ...row, units: e.target.value } : row)))
              }
              className="h-7 w-16 rounded bg-white px-1"
            />
          </div>
        </div>
      ))}
      <div className="flex gap-1">
        <button
          type="button"
          className="rounded bg-zinc-100 px-2 py-1"
          onClick={() => setItems([...block.items, { field: fields[0] || "" }])}
        >
          Add field
        </button>
        <input
          value={pattern}
          aria-label="Pattern"
          onChange={(e) => setPattern(e.target.value)}
          className="h-7 w-24 rounded bg-zinc-100/80 px-1.5"
        />
        <button
          type="button"
          className="rounded bg-zinc-100 px-2 py-1"
          onClick={() => setItems([...block.items, { pattern }])}
        >
          Add {matches.length} matches
        </button>
      </div>
    </div>
  );
}
