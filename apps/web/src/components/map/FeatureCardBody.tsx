"use client";

import { InspectFieldValue } from "@/components/map/InspectFieldValue";
import type { CardView } from "@/lib/feature-card-template";

/** Body of an inspect card that has a template. The pane owns the header. */
export function FeatureCardBody({ view }: { view: CardView }) {
  const empty = view.blocks.every((block) => {
    if (block.type === "fields" || block.type === "bars") return block.rows.length === 0;
    if (block.type === "list") return block.items.length === 0;
    return !block.text.trim();
  });
  if (empty) {
    return <p className="px-2.5 py-1.5 text-[10px] text-zinc-500">No matching fields</p>;
  }
  return (
    <div className="flex flex-col gap-2 px-2.5 py-1.5">
      {view.blocks.map((block, index) => {
        if (block.type === "fields") {
          return (
            <dl key={`f-${index}`} className="flex flex-col gap-1">
              {block.rows.map((row) => (
                <div key={row.key} className="flex min-h-[22px] items-center gap-2">
                  <dt className="w-[42%] shrink-0 truncate text-[10px] text-zinc-400" title={row.label}>
                    {row.label}
                  </dt>
                  <dd className="min-w-0 flex-1 text-[10px] font-medium text-zinc-800">
                    {typeof row.raw === "string" && /https?:\/\/|www\./i.test(row.raw) ? (
                      <InspectFieldValue raw={row.raw} fieldName={row.key} />
                    ) : (
                      <span className="block truncate">{row.text}</span>
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          );
        }
        if (block.type === "bars") {
          return (
            <div key={`b-${index}`} className="flex flex-col gap-1">
              {block.rows.map((row) => (
                <div key={row.key} className="grid grid-cols-[42%_1fr_auto] items-center gap-1.5">
                  <span className="truncate text-[10px] text-zinc-400" title={row.label}>
                    {row.label}
                  </span>
                  <span className="relative h-1.5 overflow-hidden rounded-full bg-zinc-100">
                    <span
                      className="absolute top-0 bottom-0 rounded-full bg-teal-700"
                      style={{
                        left: `${row.start * 100}%`,
                        width: `${row.width * 100}%`,
                      }}
                    />
                  </span>
                  <span className="text-[10px] font-medium text-zinc-700 tabular-nums">{row.text}</span>
                </div>
              ))}
            </div>
          );
        }
        if (block.type === "list") {
          return (
            <div key={`l-${index}`}>
              {block.label ? (
                <p className="mb-0.5 text-[10px] text-zinc-400">{block.label}</p>
              ) : null}
              <ul className="list-disc pl-4 text-[10px] text-zinc-800">
                {block.items.map((item, itemIndex) => (
                  <li key={`${item}-${itemIndex}`}>{item}</li>
                ))}
              </ul>
            </div>
          );
        }
        return (
          <p key={`t-${index}`} className="text-[10px] leading-snug whitespace-pre-wrap text-zinc-700">
            {block.text}
          </p>
        );
      })}
    </div>
  );
}
