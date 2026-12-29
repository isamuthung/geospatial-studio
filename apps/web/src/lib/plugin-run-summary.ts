export type SkipReasonRow = {
  reason: string;
  label: string;
  count: number;
  share: number | null;
};

export type SkipReasonTable = {
  rows: SkipReasonRow[];
  skipped: number;
  targets: number | null;
  share: number | null;
};

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Each skip reason as a count and its share of the target features. */
export function skipReasonTable(
  reasons: Record<string, number> | null | undefined,
  counts: Record<string, number> | null | undefined,
): SkipReasonTable {
  const rows = Object.entries(reasons || {})
    .map(([reason, count]) => ({ reason, count: Number(count) }))
    .filter((row) => Number.isFinite(row.count) && row.count > 0)
    .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason));
  const summed = rows.reduce((sum, row) => sum + row.count, 0);
  const targets = finiteNumber(counts?.targets);
  const targetBase = targets != null && targets > 0 ? targets : null;
  const skipped = finiteNumber(counts?.skipped) ?? summed;
  const base = targetBase ?? (summed > 0 ? summed : null);
  return {
    rows: rows.map((row) => ({
      reason: row.reason,
      label: row.reason.replaceAll("_", " "),
      count: row.count,
      share: base ? row.count / base : null,
    })),
    skipped,
    targets: targetBase,
    share: base && skipped > 0 ? skipped / base : null,
  };
}

export function formatShare(share: number | null): string {
  if (share == null || !Number.isFinite(share)) return "—";
  const percent = share * 100;
  if (percent > 0 && percent < 10) return `${percent.toFixed(1)}%`;
  return `${Math.round(percent)}%`;
}
