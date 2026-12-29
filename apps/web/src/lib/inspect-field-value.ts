/** Inspect-card field text: copy vs clickable http(s) links. Keep zip viewer in lockstep. */

import {
  activeProjectFormat,
  formatProjectScalar,
} from "@/lib/project-format";

export type InspectValuePart =
  | { kind: "text"; text: string }
  | { kind: "url"; text: string; href: string };

export type InspectFieldValueView = {
  raw: string;
  empty: boolean;
  /** Display when empty. */
  placeholder: string;
  lines: InspectValuePart[][];
  hasUrl: boolean;
  /** Copy chip only when there is no URL (links replace copy). */
  showCopy: boolean;
  multiline: boolean;
};

const URL_TOKEN = /https?:\/\/[^\s<>"']+|www\.[^\s<>"']+/gi;

export function toSafeHttpUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const withProto = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : /^www\./i.test(trimmed)
      ? `https://${trimmed}`
      : "";
  if (!withProto) return null;
  try {
    const u = new URL(withProto);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return u.href;
  } catch {
    return null;
  }
}

function splitTrailingPunct(token: string): { core: string; trail: string } {
  const m = token.match(/[.,;:!?)]+$/);
  if (!m) return { core: token, trail: "" };
  return { core: token.slice(0, -m[0].length), trail: m[0] };
}

function parseLine(line: string): InspectValuePart[] {
  const parts: InspectValuePart[] = [];
  const re = new RegExp(URL_TOKEN.source, "gi");
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) {
    if (m.index > last) {
      parts.push({ kind: "text", text: line.slice(last, m.index) });
    }
    const { core, trail } = splitTrailingPunct(m[0]);
    const href = toSafeHttpUrl(core);
    if (href) {
      parts.push({ kind: "url", text: core, href });
      if (trail) parts.push({ kind: "text", text: trail });
    } else {
      parts.push({ kind: "text", text: m[0] });
    }
    last = m.index + m[0].length;
  }
  if (last < line.length) {
    parts.push({ kind: "text", text: line.slice(last) });
  }
  return parts;
}

export function parseInspectFieldValue(raw: unknown, fieldName?: string): InspectFieldValueView {
  if (raw == null || raw === "") {
    return {
      raw: "",
      empty: true,
      placeholder: "—",
      lines: [],
      hasUrl: false,
      showCopy: false,
      multiline: false,
    };
  }
  const text = formatProjectScalar(raw, activeProjectFormat(), fieldName);
  const lines = text.split(/\r\n|\n|\u2028/).map(parseLine);
  const hasUrl = lines.some((line) => line.some((p) => p.kind === "url"));
  return {
    raw: text,
    empty: false,
    placeholder: "—",
    lines,
    hasUrl,
    showCopy: !hasUrl,
    multiline: lines.length > 1,
  };
}
