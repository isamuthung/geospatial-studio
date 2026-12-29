/**
 * Smallest and largest of a list of any length. `Math.min(...list)` passes each
 * value as an argument and throws once a layer has roughly 100,000 rows.
 */
export function minOf(values: ArrayLike<number>): number {
  let out = Infinity;
  for (let i = 0; i < values.length; i++) {
    const v = values[i]!;
    if (!(v >= out)) out = v;
  }
  return out;
}

export function maxOf(values: ArrayLike<number>): number {
  let out = -Infinity;
  for (let i = 0; i < values.length; i++) {
    const v = values[i]!;
    if (!(v <= out)) out = v;
  }
  return out;
}
