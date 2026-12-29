"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";

import type { ResearchChatCitation } from "@/lib/research-ai";
import { stripMarkdownBold } from "@/lib/research-ai";
import { titleCaseHeading } from "@/lib/title-case";

const MARK = /\[\[(\d+)\]\]/g;

function splitRevealChunks(content: string): string[] {
  const text = (content || "").trim();
  if (!text) return [];
  const byHeading = text
    .split(/(?=^##\s+)/m)
    .map((s) => s.trim())
    .filter(Boolean);
  return byHeading.length ? byHeading : [text];
}

function isOlItem(t: string): boolean {
  return /^\d+[.)]\s+\S/.test(t);
}

function isUlItem(t: string): boolean {
  return /^[-*]\s+\S/.test(t);
}

function isLabeledItem(t: string): boolean {
  const m = t.match(/^([^:]{2,55}):\s+(\S[\s\S]*)$/);
  if (!m) return false;
  const label = (m[1] || "").trim();
  if (/[.!?]$/.test(label)) return false;
  if (/^(the|this|that|these|those|a|an|it|and|but)\s/i.test(label)) return false;
  return label.split(/\s+/).length <= 8;
}

function splitLabeled(t: string): { label: string; rest: string } {
  const at = t.indexOf(":");
  return {
    label: t.slice(0, at).trim(),
    rest: t.slice(at + 1).trim(),
  };
}

/**
 * Inline citation pills — compact numbered chips in the text flow.
 * Light markdown: ## headings, bullets/numbers, simple | tables.
 * `**bold**` markers are stripped (plain prose). New answers fade in
 * top-to-bottom by section (no typewriter).
 */
export function ResearchAiAnswerBody({
  content,
  citations,
  onCiteClick,
  animate = false,
}: {
  content: string;
  citations?: ResearchChatCitation[];
  onCiteClick?: (c: ResearchChatCitation) => void;
  animate?: boolean;
}) {
  const chunks = useMemo(
    () => splitRevealChunks(stripMarkdownBold(content)),
    [content],
  );
  const [visibleCount, setVisibleCount] = useState(() =>
    animate ? 0 : Math.max(chunks.length, 1),
  );
  const usePreview = Boolean(onCiteClick);

  useEffect(() => {
    if (!animate) {
      const t = window.setTimeout(() => setVisibleCount(chunks.length), 0);
      return () => window.clearTimeout(t);
    }
    const reset = window.setTimeout(() => setVisibleCount(0), 0);
    if (!chunks.length) return () => window.clearTimeout(reset);
    let i = 0;
    const id = window.setInterval(() => {
      i += 1;
      setVisibleCount(i);
      if (i >= chunks.length) window.clearInterval(id);
    }, 160);
    return () => {
      window.clearTimeout(reset);
      window.clearInterval(id);
    };
  }, [content, animate, chunks.length]);

  const byN = new Map<number, ResearchChatCitation>();
  for (const c of citations || []) {
    if (typeof c.n === "number" && c.n > 0) byN.set(c.n, c);
  }
  if (!byN.size && citations?.length) {
    citations.forEach((c, i) => byN.set(i + 1, c));
  }

  const [openN, setOpenN] = useState<number | null>(null);

  function renderInline(text: string, keyPrefix: string): ReactNode[] {
    const parts: ReactNode[] = [];
    let last = 0;
    let match: RegExpExecArray | null;
    const re = new RegExp(MARK.source, "g");
    while ((match = re.exec(text)) !== null) {
      const start = match.index;
      if (start > last) {
        parts.push(text.slice(last, start));
      }
      const n = Number(match[1]);
      const cite = byN.get(n);
      const page =
        typeof cite?.page === "number" && cite.page > 0 ? cite.page : null;
      const hintParts = [
        page != null ? `p. ${page}` : "",
        (cite?.quote || "").replace(/\s+/g, " ").trim().slice(0, 160),
      ].filter(Boolean);
      const hint = hintParts.join(" — ") || cite?.label || `Passage ${n}`;
      parts.push(
        <span key={`${keyPrefix}-cite-${start}-${n}`} className="relative inline">
          <button
            type="button"
            title={hint}
            onClick={(e) => {
              e.stopPropagation();
              if (cite && onCiteClick) {
                onCiteClick(cite);
                setOpenN(null);
                return;
              }
              setOpenN((cur) => (cur === n ? null : n));
            }}
            className="mx-0.5 inline-flex h-[18px] min-w-[18px] cursor-pointer translate-y-[-1px] items-center justify-center rounded-md bg-[var(--accent-soft)] px-1 align-middle text-[10px] font-semibold tabular-nums text-[var(--accent)] hover:bg-[var(--accent)]/20"
          >
            {n}
          </button>
          {!usePreview && openN === n && cite ? (
            <span className="absolute bottom-[calc(100%+6px)] left-1/2 z-40 w-[min(260px,70vw)] -translate-x-1/2 rounded-xl border border-zinc-200 bg-white p-2.5 text-left shadow-lg">
              <span className="block truncate text-[11px] font-semibold text-zinc-800">
                {cite.label}
                {typeof cite.page === "number" && cite.page > 0
                  ? ` · p. ${cite.page}`
                  : ""}
              </span>
              {cite.quote ? (
                <span className="mt-1 block text-[11px] leading-snug text-zinc-600">
                  “{cite.quote}”
                </span>
              ) : null}
              {cite.url ? (
                <a
                  href={cite.url}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-1.5 inline-block text-[10px] font-semibold text-[var(--accent)] hover:underline"
                  onClick={(e) => e.stopPropagation()}
                >
                  Open source
                </a>
              ) : null}
            </span>
          ) : null}
        </span>,
      );
      last = start + match[0].length;
    }
    if (last < text.length) {
      parts.push(text.slice(last));
    }
    return parts.length ? parts : [text];
  }

  function parseChunk(renderOn: string, keyBase: string): ReactNode[] {
  const lines = renderOn.split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let blockKey = 0;

  while (i < lines.length) {
    const line = lines[i] ?? "";
    const trimmed = line.trim();

    // Simple markdown table: header | sep | rows
    if (trimmed.includes("|") && trimmed.startsWith("|")) {
      const tableLines: string[] = [];
      while (i < lines.length) {
        const L = (lines[i] ?? "").trim();
        if (!L.includes("|") || !L.startsWith("|")) break;
        tableLines.push(L);
        i += 1;
      }
      const rows = tableLines
        .filter((r) => !/^\|[\s-:|]+\|$/.test(r))
        .map((r) =>
          r
            .replace(/^\|/, "")
            .replace(/\|$/, "")
            .split("|")
            .map((c) => c.trim()),
        );
      if (rows.length) {
        blocks.push(
          <div
            key={`tbl-${blockKey++}`}
            className="my-2 overflow-x-auto rounded-lg border border-zinc-200"
          >
            <table className="w-full min-w-[240px] border-collapse text-left text-[12px]">
              <thead>
                <tr className="bg-zinc-50">
                  {(rows[0] || []).map((cell, ci) => (
                    <th
                      key={ci}
                      className="border-b border-zinc-200 px-2 py-1.5 font-semibold text-zinc-800"
                    >
                      {renderInline(cell, `th-${blockKey}-${ci}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.slice(1).map((row, ri) => (
                  <tr key={ri} className="border-b border-zinc-100 last:border-0">
                    {row.map((cell, ci) => (
                      <td key={ci} className="px-2 py-1.5 text-zinc-700">
                        {renderInline(cell, `td-${blockKey}-${ri}-${ci}`)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>,
        );
      }
      continue;
    }

    if (/^#\s+/.test(trimmed) && !/^##/.test(trimmed)) {
      blocks.push(
        <h2
          key={`h1-${blockKey++}`}
          className="mb-2 mt-0 text-[15px] font-semibold tracking-tight text-zinc-900"
        >
          {renderInline(titleCaseHeading(trimmed.replace(/^#\s+/, "")), `h1-${blockKey}`)}
        </h2>,
      );
      i += 1;
      continue;
    }
    if (/^##\s+/.test(trimmed)) {
      blocks.push(
        <h2
          key={`h2-${blockKey++}`}
          className="mb-2 mt-0 text-[14px] font-semibold tracking-tight text-zinc-900"
        >
          {renderInline(titleCaseHeading(trimmed.replace(/^##\s+/, "")), `h2-${blockKey}`)}
        </h2>,
      );
      i += 1;
      continue;
    }
    if (/^###\s+/.test(trimmed)) {
      blocks.push(
        <h3
          key={`h3-${blockKey++}`}
          className="mb-1.5 mt-0 text-[13px] font-semibold text-zinc-900"
        >
          {renderInline(titleCaseHeading(trimmed.replace(/^###\s+/, "")), `h3-${blockKey}`)}
        </h3>,
      );
      i += 1;
      continue;
    }

    if (/^>/.test(trimmed)) {
      const quoteLines: string[] = [];
      while (i < lines.length) {
        const L = (lines[i] ?? "").trim();
        if (!L.startsWith(">")) break;
        quoteLines.push(L.replace(/^>\s?/, ""));
        i += 1;
      }
      blocks.push(
        <blockquote
          key={`q-${blockKey++}`}
          className="my-2.5 rounded-r-lg border-l-[3px] border-[var(--accent)] bg-[var(--accent-soft)] px-3 py-2 text-[13px] leading-[1.55] text-zinc-800"
        >
          {quoteLines.map((ql, qi) => (
            <p key={qi} className={qi > 0 ? "mt-1.5" : undefined}>
              {renderInline(ql || " ", `q-${blockKey}-${qi}`)}
            </p>
          ))}
        </blockquote>,
      );
      continue;
    }

    if (isOlItem(trimmed) || isUlItem(trimmed)) {
      const ordered = isOlItem(trimmed);
      const startMatch = trimmed.match(/^(\d+)/);
      const startAt = ordered && startMatch ? Number(startMatch[1]) || 1 : 1;
      const items: string[] = [];
      while (i < lines.length) {
        const L = (lines[i] ?? "").trim();
        if (!L) {
          const next = (lines[i + 1] ?? "").trim();
          if (ordered ? isOlItem(next) : isUlItem(next)) {
            i += 1;
            continue;
          }
          break;
        }
        if (ordered ? !isOlItem(L) : !isUlItem(L)) break;
        items.push(L.replace(/^\d+[.)]\s+/, "").replace(/^[-*]\s+/, ""));
        i += 1;
      }
      const itemNodes = items.map((it, ii) => (
        <li key={ii} className="leading-[1.5] pl-0.5">
          {renderInline(it, `li-${blockKey}-${ii}`)}
        </li>
      ));
      blocks.push(
        ordered ? (
          <ol
            key={`list-${blockKey++}`}
            start={startAt}
            className="my-2 list-decimal space-y-1.5 pl-5 text-[13px] text-zinc-900"
          >
            {itemNodes}
          </ol>
        ) : (
          <ul
            key={`list-${blockKey++}`}
            className="my-2 list-disc space-y-1.5 pl-5 text-[13px] text-zinc-900"
          >
            {itemNodes}
          </ul>
        ),
      );
      continue;
    }

    if (isLabeledItem(trimmed)) {
      const saved = i;
      const labeled: { label: string; rest: string }[] = [];
      while (i < lines.length) {
        const L = (lines[i] ?? "").trim();
        if (!L) {
          const next = (lines[i + 1] ?? "").trim();
          if (isLabeledItem(next)) {
            i += 1;
            continue;
          }
          break;
        }
        if (!isLabeledItem(L)) break;
        labeled.push(splitLabeled(L));
        i += 1;
      }
      if (labeled.length >= 2) {
        blocks.push(
          <ol
            key={`lab-${blockKey++}`}
            className="my-2 list-decimal space-y-1.5 pl-5 text-[13px] text-zinc-900"
          >
            {labeled.map((it, ii) => (
              <li key={ii} className="leading-[1.5]">
                <span className="font-medium text-zinc-900">{it.label}.</span>{" "}
                {renderInline(it.rest, `lab-${blockKey}-${ii}`)}
              </li>
            ))}
          </ol>,
        );
        continue;
      }
      i = saved;
    }

    if (!trimmed) {
      blocks.push(<div key={`sp-${blockKey++}`} className="h-2" />);
      i += 1;
      continue;
    }

    blocks.push(
      <p key={`p-${blockKey++}`} className="my-1 text-[13px] leading-[1.55] text-zinc-900">
        {renderInline(line, `p-${blockKey}`)}
      </p>,
    );
    i += 1;
  }

    return blocks;
  }

  const shown = chunks.slice(0, Math.max(visibleCount, animate ? 0 : chunks.length));
  return (
    <div className="text-[13px] leading-[1.55] text-zinc-900" onClick={() => setOpenN(null)}>
      {shown.map((chunk, si) => (
        <div
          key={`sec-${si}`}
          className={[
            animate ? "research-ai-block-enter" : "",
            si > 0 ? "mt-8" : "",
          ]
            .filter(Boolean)
            .join(" ") || undefined}
        >
          {parseChunk(chunk, `s${si}`)}
        </div>
      ))}
    </div>
  );
}
