import type { SizeLegendRow } from "@/lib/point-size-by-value";

/** Legend rows for dots sized by a number, drawn at their size on the map. */
export function SizeLegendRows({
  title,
  rows,
  fontSize,
}: {
  title?: string;
  rows?: SizeLegendRow[];
  fontSize: number;
}) {
  if (!rows?.length) return null;
  const width = 2 * Math.max(...rows.map((row) => row.radius));
  return (
    <div className="mt-1.5" style={{ fontSize }}>
      {title ? <p className="mb-0.5 text-zinc-500">{title}</p> : null}
      {rows.map((row) => (
        <div key={row.label} className="flex items-center gap-1.5 py-px">
          <span className="flex shrink-0 justify-center" style={{ width }}>
            <span
              className="rounded-full bg-zinc-400"
              style={{ width: row.radius * 2, height: row.radius * 2 }}
            />
          </span>
          <span className="min-w-0 text-zinc-600">{row.label}</span>
        </div>
      ))}
    </div>
  );
}
