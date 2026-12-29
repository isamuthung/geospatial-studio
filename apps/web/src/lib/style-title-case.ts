/** Title-case every word in a Style label. */
export function styleTitleCase(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return name;
  const words = trimmed.split(/\s+/);
  return words
    .map((word) =>
      word
        .split("-")
        .map((seg) => titleSegment(seg))
        .join("-"),
    )
    .join(" ");
}

function titleSegment(seg: string): string {
  if (!seg || seg === "&") return seg;
  if (seg.length <= 3 && seg === seg.toUpperCase() && /[A-Z]/.test(seg)) {
    return seg;
  }
  const open = seg.startsWith("(") ? "(" : "";
  const close = seg.endsWith(")") ? ")" : "";
  const core = seg.slice(open ? 1 : 0, close ? -1 : undefined);
  if (!core) return seg;
  if (core.length <= 3 && core === core.toUpperCase() && /[A-Z]/.test(core)) {
    return `${open}${core}${close}`;
  }
  return `${open}${core.charAt(0).toUpperCase()}${core.slice(1)}${close}`;
}
