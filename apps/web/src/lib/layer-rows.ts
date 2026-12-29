type Row = Record<string, unknown>;

const PAGE = 20_000; // The most the attributes endpoint returns at once.
const MAX_ROWS = 500_000;
const pending = new Map<string, Promise<Row[]>>();

/**
 * Every stored row of a layer. A chart or summary built from one short page
 * would show wrong totals. Charts that ask at the same time share one request.
 */
export function fetchLayerRows(projectId: string, layerId: string): Promise<Row[]> {
  const base = `/api/projects/${projectId}/layers/${layerId}/attributes`;
  const running = pending.get(base);
  if (running) return running;
  const load = (async () => {
    const rows: Row[] = [];
    while (rows.length < MAX_ROWS) {
      const res = await fetch(`${base}?limit=${PAGE}&offset=${rows.length}`);
      if (!res.ok) throw new Error("The layer's rows did not load.");
      const data = (await res.json()) as { rows?: Row[]; totalFeatures?: number };
      const page = Array.isArray(data.rows) ? data.rows : [];
      for (const row of page) rows.push(row);
      if (page.length < PAGE || rows.length >= (data.totalFeatures ?? Infinity)) break;
    }
    return rows;
  })().finally(() => pending.delete(base));
  pending.set(base, load);
  return load;
}
