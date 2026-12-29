/** Design Dynamic Text + Workflow Variable scaffolding. */

import { createElement, type CSSProperties, type ReactNode } from "react";
import type { DesignTextSpan, DesignTextStyleRun } from "@/lib/design-document";
import { styleRunAt, styleRunToCss } from "@/lib/design-text-runs";

export type DynamicTextContext = {
  projectName: string;
  description?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  countyName?: string | null;
  boundaryType?: string | null;
  mode?: string | null;
  credits?: string | null;
};

const DYNAMIC_KEYS = [
  "project-name",
  "date",
  "today",
  "updated",
  "credits",
  "sources",
  "county",
  "mode",
] as const;

export type DynamicTextKey = (typeof DYNAMIC_KEYS)[number];

export function isDynamicTextKey(key: string): key is DynamicTextKey {
  return (DYNAMIC_KEYS as readonly string[]).includes(key as DynamicTextKey);
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) {
    return new Date().toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  }
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  } catch {
    return iso;
  }
}

export function resolveDynamicValue(
  key: string,
  ctx: DynamicTextContext,
): string {
  switch (key) {
    case "project-name":
      return ctx.projectName || "Untitled Project";
    case "date":
    case "today":
      return formatDate(ctx.createdAt || new Date().toISOString());
    case "updated":
      return formatDate(ctx.updatedAt);
    case "credits":
    case "sources":
      return ctx.credits || "© OpenFreeMap · © OpenStreetMap";
    case "county":
      return ctx.countyName || "—";
    case "mode":
      return ctx.mode || "—";
    default:
      return `{{${key}}}`;
  }
}

/** Replace {{token}} with Dynamic Text values; leave workflow tokens. */
export function resolveDynamicText(
  content: string,
  ctx: DynamicTextContext,
): string {
  return content.replace(/\{\{\s*([a-z0-9_-]+)\s*\}\}/gi, (_, raw: string) => {
    const key = raw.toLowerCase();
    if (isDynamicTextKey(key)) return resolveDynamicValue(key, ctx);
    return `{{${key}}}`;
  });
}

/**
 * Text offsets for a DOM Selection relative to a host's textContent.
 * Works for Docs contentEditable and painted (non-editable) workflow spans.
 */
export function selectionOffsetsInHost(
  host: HTMLElement,
  sel: Selection | null | undefined,
): { start: number; end: number; text: string } | null {
  if (!sel || sel.rangeCount < 1) return null;
  const range = sel.getRangeAt(0);
  if (!host.contains(range.commonAncestorContainer)) return null;
  const text = range.toString();
  if (!text) return null;
  const pre = range.cloneRange();
  pre.selectNodeContents(host);
  pre.setEnd(range.startContainer, range.startOffset);
  const start = pre.toString().length;
  const end = start + text.length;
  if (start < 0 || end <= start) return null;
  return { start, end, text };
}

/**
 * Bind a highlighted range as a workflow variable — keeps the typed text in
 * `content` and records a span (key + label) for run-time substitution.
 */
export function bindWorkflowVariableSpan(
  content: string,
  start: number,
  end: number,
  key: string,
  existing?: DesignTextSpan[],
): { content: string; spans: DesignTextSpan[] } {
  if (start < 0 || end <= start || end > content.length) {
    return { content, spans: existing || [] };
  }
  const label = content.slice(start, end);
  const spans = [
    ...(existing || []).filter(
      (s) =>
        !(
          s.kind === "workflow" &&
          ((s.end > start && s.start < end) || s.key === key)
        ),
    ),
    {
      start,
      end,
      kind: "workflow" as const,
      key,
      label,
    },
  ];
  return { content, spans };
}

/** @deprecated Prefer bindWorkflowVariableSpan — kept for dynamic {{}} inserts. */
export function wrapSelectionAsVariable(
  content: string,
  start: number,
  end: number,
  key: string,
): string {
  if (start < 0 || end <= start || end > content.length) return content;
  return content.slice(0, start) + `{{${key}}}` + content.slice(end);
}

export function suggestVariableKey(selection: string): string {
  const slug = selection
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 32);
  return slug || "value";
}

/** After editing plain text, re-locate workflow spans by their labels.
 * Workflow spans are sticky: editing text won't drop the binding — only
 * removing the variable from the Sheet should clear it.
 */
export function rematchWorkflowSpans(
  content: string,
  spans?: DesignTextSpan[],
): DesignTextSpan[] {
  if (!spans?.length) return [];
  const used: { start: number; end: number }[] = [];
  const next: DesignTextSpan[] = [];
  for (const s of spans) {
    if (s.kind === "dynamic") {
      next.push(s);
      continue;
    }
    const label = s.label || content.slice(s.start, s.end);
    let placed = false;
    if (label) {
      let from = 0;
      while (from <= content.length) {
        const idx = content.indexOf(label, from);
        if (idx < 0) break;
        const end = idx + label.length;
        const overlaps = used.some((u) => idx < u.end && end > u.start);
        if (!overlaps) {
          used.push({ start: idx, end });
          next.push({ ...s, start: idx, end, label });
          placed = true;
          break;
        }
        from = idx + 1;
      }
    }
    if (placed) continue;

    // Sticky fallback: keep prior range if still in bounds, else whole content.
    if (content.length === 0) {
      next.push({ ...s, start: 0, end: 0, label: s.label || "" });
      continue;
    }
    let start = Math.max(0, Math.min(s.start, content.length));
    let end = Math.max(start, Math.min(s.end > s.start ? s.end : start, content.length));
    if (end <= start) {
      start = 0;
      end = content.length;
    }
    // Avoid overlapping an already-placed sticky span
    const overlaps = used.some((u) => start < u.end && end > u.start);
    if (overlaps) {
      start = 0;
      end = content.length;
      if (used.some((u) => start < u.end && end > u.start)) continue;
    }
    used.push({ start, end });
    next.push({
      ...s,
      start,
      end,
      label: content.slice(start, end) || s.label,
    });
  }
  return next;
}

/** Drop workflow spans for keys removed from the Sheet. */
export function stripWorkflowSpansByKeys(
  content: string,
  spans: DesignTextSpan[] | undefined,
  keys: Set<string> | string[],
): DesignTextSpan[] {
  const drop = keys instanceof Set ? keys : new Set(keys);
  return rematchWorkflowSpans(
    content,
    (spans || []).filter((s) => !(s.kind === "workflow" && drop.has(s.key))),
  );
}

/**
 * Migrate legacy `{{workflow-key}}` tokens into span-backed designer text.
 * Keeps typed wording in `content` (e.g. "Los Angeles") and drops the braces.
 */
export function normalizeWorkflowContent(
  content: string,
  spans?: DesignTextSpan[],
): { content: string; spans: DesignTextSpan[] } {
  let text = content;
  let nextSpans = [...(spans || [])];

  type Tok = { key: string; start: number; end: number };
  const collect = (src: string): Tok[] => {
    const re = /\{\{\s*([a-z0-9_-]+)\s*\}\}/gi;
    const out: Tok[] = [];
    let m: RegExpExecArray | null;
    while ((m = re.exec(src)) !== null) {
      const key = m[1]!.toLowerCase();
      if (isDynamicTextKey(key)) continue;
      out.push({ key, start: m.index, end: m.index + m[0].length });
    }
    return out;
  };

  const matches = collect(text);
  if (!matches.length) {
    return { content: text, spans: rematchWorkflowSpans(text, nextSpans) };
  }

  for (let i = matches.length - 1; i >= 0; i--) {
    const tok = matches[i]!;
    const existing = nextSpans.find(
      (s) => s.kind === "workflow" && s.key === tok.key,
    );
    const before = text.slice(0, tok.start);
    const after = text.slice(tok.end);
    const trimmedBefore = before.trimEnd();

    // "Los Angeles {{key}}" → keep preceding text as the sample label
    if (trimmedBefore && !trimmedBefore.includes("{{")) {
      const label = existing?.label || trimmedBefore;
      // Strip only the token (+ trailing spaces before it if label already present)
      if (trimmedBefore === label || trimmedBefore.endsWith(label)) {
        text = trimmedBefore + after;
        nextSpans = nextSpans.filter(
          (s) => !(s.kind === "workflow" && s.key === tok.key),
        );
        const start = text.lastIndexOf(label);
        if (start >= 0) {
          nextSpans.push({
            start,
            end: start + label.length,
            kind: "workflow",
            key: tok.key,
            label,
          });
        }
        continue;
      }
    }

    // Bare {{key}} → show label or key as sample text
    const display = existing?.label || tok.key;
    text = before + display + after;
    nextSpans = nextSpans.filter(
      (s) => !(s.kind === "workflow" && s.key === tok.key),
    );
    nextSpans.push({
      start: tok.start,
      end: tok.start + display.length,
      kind: "workflow",
      key: tok.key,
      label: display,
    });
  }

  return { content: text, spans: rematchWorkflowSpans(text, nextSpans) };
}

/**
 * Apply workflow values to text that uses span ranges (designer-typed labels)
 * and/or legacy {{key}} tokens.
 */
export function applyWorkflowValuesToContent(
  content: string,
  values: Record<string, string>,
  spans?: DesignTextSpan[],
): string {
  let out = content;
  const ranged = [...(spans || [])]
    .filter((s) => s.kind === "workflow" && s.end > s.start)
    .sort((a, b) => b.start - a.start);
  for (const s of ranged) {
    const val = values[s.key];
    if (val == null || val === "") continue;
    if (s.end <= out.length) {
      out = out.slice(0, s.start) + val + out.slice(s.end);
    }
  }
  // Legacy / leftover {{tokens}}
  out = out.replace(/\{\{\s*([a-z0-9_-]+)\s*\}\}/gi, (_, raw: string) => {
    const key = String(raw).toLowerCase();
    if (values[key] != null && values[key] !== "") return values[key]!;
    return `{{${key}}}`;
  });
  return out;
}

export const DYNAMIC_TEXT_HINTS: { key: DynamicTextKey; label: string }[] = [
  { key: "project-name", label: "Project Name" },
  { key: "today", label: "Today's Date" },
  { key: "credits", label: "Credits / Sources" },
];

/** Dynamic Text = green underline; Workflow = permanent blue highlight (inherits font). */
export const DYNAMIC_SPAN_CLASS =
  "underline decoration-emerald-500 decoration-2 bg-emerald-50/80 text-emerald-900";
export const WORKFLOW_SPAN_CLASS =
  "rounded-sm bg-sky-200 box-decoration-clone shadow-[inset_0_0_0_1px_rgba(14,165,233,0.35)]";

type RenderOpts = {
  spans?: DesignTextSpan[];
  styleRuns?: DesignTextStyleRun[];
  ctx?: DynamicTextContext;
  /** Multiply run fontSize for Docs screen scale (default 1). */
  styleScale?: number;
};

/**
 * Visualize design text: workflow spans keep typed wording + blue highlight;
 * dynamic {{tokens}} resolve to live values with green underline.
 * Legacy {{workflow-key}} shows span.label (or key) with blue highlight.
 * Optional styleRuns paint selection-scoped typography.
 */
export function renderDesignTextNodes(
  content: string,
  opts: RenderOpts = {},
): ReactNode[] {
  const normalized = normalizeWorkflowContent(content, opts.spans);
  const spans = normalized.spans;
  content = normalized.content;
  const { ctx, styleRuns, styleScale = 1 } = opts;
  const ranged = spans
    .filter((s) => s.kind === "workflow" && s.end > s.start && s.end <= content.length)
    .sort((a, b) => a.start - b.start);

  type Seg = {
    text: string;
    kind?: "dynamic" | "workflow";
    key?: string;
    /** Offset into stored `content` (for styleRuns). */
    contentStart: number;
  };
  const segs: Seg[] = [];

  if (ranged.length) {
    let cursor = 0;
    for (const s of ranged) {
      if (s.start > cursor) {
        segs.push(
          ...splitDynamicSegs(content.slice(cursor, s.start), ctx, spans, cursor),
        );
      }
      segs.push({
        text: content.slice(s.start, s.end),
        kind: "workflow",
        key: s.key,
        contentStart: s.start,
      });
      cursor = s.end;
    }
    if (cursor < content.length) {
      segs.push(...splitDynamicSegs(content.slice(cursor), ctx, spans, cursor));
    }
  } else {
    segs.push(...splitDynamicSegs(content, ctx, spans, 0));
  }

  // Further split by style-run boundaries so each leaf has one typography.
  const painted: Seg[] = [];
  for (const seg of segs) {
    const srcLen = (() => {
      // Dynamic segments display resolved text but style against the source token span.
      if (seg.kind === "dynamic" || seg.kind === "workflow") {
        return Math.max(1, estimateSourceLen(content, seg));
      }
      return seg.text.length;
    })();
    if (!styleRuns?.length || srcLen <= 0) {
      painted.push(seg);
      continue;
    }
    const end = seg.contentStart + (seg.kind ? srcLen : seg.text.length);
    const cuts = new Set<number>([seg.contentStart, end]);
    for (const r of styleRuns) {
      if (r.end <= seg.contentStart || r.start >= end) continue;
      if (r.start > seg.contentStart && r.start < end) cuts.add(r.start);
      if (r.end > seg.contentStart && r.end < end) cuts.add(r.end);
    }
    const pts = Array.from(cuts).sort((a, b) => a - b);
    if (pts.length <= 2 && !seg.kind) {
      // Plain text: slice by content offsets
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i]!;
        const b = pts[i + 1]!;
        if (b <= a) continue;
        painted.push({
          text: content.slice(a, b),
          contentStart: a,
        });
      }
      continue;
    }
    if (seg.kind) {
      // Keep variable/dynamic leaf intact; style from contentStart.
      painted.push(seg);
      continue;
    }
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i]!;
      const b = pts[i + 1]!;
      if (b <= a) continue;
      painted.push({ text: content.slice(a, b), contentStart: a });
    }
  }

  return painted.map((seg, i) => {
    const run = styleRunAt(styleRuns, seg.contentStart);
    const runStyle = run
      ? (styleRunToCss(run, styleScale) as CSSProperties)
      : undefined;
    if (seg.kind === "workflow") {
      return createElement(
        "span",
        {
          key: i,
          className: WORKFLOW_SPAN_CLASS,
          "data-workflow-key": seg.key,
          style: runStyle,
        },
        seg.text,
      );
    }
    if (seg.kind === "dynamic") {
      return createElement(
        "span",
        {
          key: i,
          className: DYNAMIC_SPAN_CLASS,
          "data-dynamic-key": seg.key,
          style: runStyle,
        },
        seg.text,
      );
    }
    return createElement(
      "span",
      {
        key: i,
        style: runStyle,
        ...(run?.href
          ? { "data-docs-href": run.href }
          : null),
      },
      seg.text,
    );
  });
}

function estimateSourceLen(content: string, seg: { contentStart: number; kind?: string; key?: string; text: string }) {
  if (seg.kind === "workflow") {
    // Workflow paint uses label text; source length is end-start from span — approximate via text when unknown.
    return seg.text.length;
  }
  if (seg.kind === "dynamic" && seg.key) {
    const token = `{{${seg.key}}}`;
    const idx = content.indexOf(token, seg.contentStart);
    if (idx === seg.contentStart) return token.length;
  }
  return seg.text.length;
}

function splitDynamicSegs(
  chunk: string,
  ctx?: DynamicTextContext,
  spans?: DesignTextSpan[],
  baseOffset = 0,
): {
  text: string;
  kind?: "dynamic" | "workflow";
  key?: string;
  contentStart: number;
}[] {
  if (!chunk) return [];
  const parts = chunk.split(/(\{\{[^}]+\}\})/g);
  const out: {
    text: string;
    kind?: "dynamic" | "workflow";
    key?: string;
    contentStart: number;
  }[] = [];
  let offset = baseOffset;
  for (const part of parts) {
    if (!part) continue;
    const m = /^\{\{\s*([a-z0-9_-]+)\s*\}\}$/i.exec(part);
    if (!m) {
      out.push({ text: part, contentStart: offset });
      offset += part.length;
      continue;
    }
    const key = m[1]!.toLowerCase();
    if (isDynamicTextKey(key)) {
      out.push({
        text: ctx ? resolveDynamicValue(key, ctx) : part,
        kind: "dynamic",
        key,
        contentStart: offset,
      });
      offset += part.length;
      continue;
    }
    // Legacy workflow {{key}} — show designer label if we have it
    const span = spans?.find((s) => s.kind === "workflow" && s.key === key);
    out.push({
      text: span?.label || key,
      kind: "workflow",
      key,
      contentStart: offset,
    });
    offset += part.length;
  }
  return out;
}
