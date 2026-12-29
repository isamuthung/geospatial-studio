"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowDownToLine,
  Calculator,
  Circle,
  GitCompare,
  GitMerge,
  Grid3x3,
  Hash,
  Hexagon,
  Info,
  Landmark,
  Layers,
  Link2,
  Map,
  MapPin,
  Ruler,
  Scissors,
  Search,
  Shapes,
  Table2,
  Wrench,
} from "lucide-react";

import { FloatingPaneWindow } from "@/components/workspace/FloatingPaneWindow";
import {
  groupToolboxTools,
  searchToolboxTools,
  type ToolboxToolId,
} from "@/lib/toolbox/catalog";
import type { FloatingPaneGeometry } from "@/lib/workspace-board";

const TOOL_ICONS: Record<ToolboxToolId, typeof GitCompare> = {
  calculate: Calculator,
  count: Hash,
  "raster-summary": Grid3x3,
  buffer: Circle,
  clip: Scissors,
  dissolve: Shapes,
  "overlap-analysis": GitCompare,
  "find-coordinates": MapPin,
  "within-polygon": Hexagon,
  "within-city": Landmark,
  pull: ArrowDownToLine,
  "map-features": Map,
  "from-table": Table2,
  "match-fields": GitMerge,
};

function ToolInfoTip({ text }: { text: string }) {
  const id = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [tip, setTip] = useState<{
    top: number;
    left: number;
    above: boolean;
  } | null>(null);

  useEffect(() => {
    if (!tip) return;
    const close = () => setTip(null);
    const onDoc = (event: MouseEvent) => {
      if (buttonRef.current?.contains(event.target as Node)) return;
      close();
    };
    document.addEventListener("mousedown", onDoc);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [tip]);

  function show() {
    const el = buttonRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const width = 208;
    const left = Math.max(
      8,
      Math.min(rect.right - width, window.innerWidth - width - 8),
    );
    const below = rect.bottom + 6;
    const above = below + 88 > window.innerHeight;
    setTip({
      top: above ? rect.top - 6 : below,
      left,
      above,
    });
  }

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label="What this tool does"
        aria-describedby={tip ? id : undefined}
        className="inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-100 hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent-ring)]"
        aria-expanded={tip ? true : false}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation();
          if (tip) {
            setTip(null);
            return;
          }
          show();
        }}
      >
        <Info className="size-3" strokeWidth={2.25} aria-hidden />
      </button>
      {tip
        ? createPortal(
            <span
              id={id}
              role="tooltip"
              style={{
                top: tip.top,
                left: tip.left,
                transform: tip.above ? "translateY(-100%)" : undefined,
              }}
              className="pointer-events-none fixed z-[280] w-52 rounded border border-zinc-200 bg-white px-2.5 py-2 text-left text-[10px] leading-snug font-normal text-zinc-600 shadow-md"
            >
              {text}
            </span>,
            document.body,
          )
        : null}
    </>
  );
}

type Props = {
  open: boolean;
  geometry: FloatingPaneGeometry;
  onGeometryChange: (g: FloatingPaneGeometry) => void;
  onClose: () => void;
  onSelectTool: (id: ToolboxToolId) => void;
};

export function ToolboxLibraryPane({
  open,
  geometry,
  onGeometryChange,
  onClose,
  onSelectTool,
}: Props) {
  const [query, setQuery] = useState("");
  const sections = useMemo(
    () => groupToolboxTools(searchToolboxTools(query)),
    [query],
  );

  if (!open) return null;

  return (
    <FloatingPaneWindow
      title={
        <span className="flex min-w-0 items-center gap-1.5">
          <Wrench className="size-3.5 shrink-0" strokeWidth={2.25} />
          <span className="truncate">Toolbox</span>
        </span>
      }
      open
      geometry={geometry}
      onGeometryChange={onGeometryChange}
      onClose={onClose}
      paneId="spatial-tools"
    >
      <div className="flex h-full min-h-0 flex-1 flex-col">
        <div className="shrink-0 border-b border-zinc-100 px-2.5 py-2">
          <label className="relative block">
            <Search
              className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-zinc-400"
              strokeWidth={1.75}
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search tools…"
              className="w-full rounded border-0 bg-zinc-100/80 py-1.5 pr-2 pl-7 text-[11px] text-zinc-800 outline-none placeholder:text-zinc-400 focus:bg-white focus:ring-1 focus:ring-[var(--accent-ring)]"
            />
          </label>
        </div>
        <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain px-1.5 py-1.5">
          {sections.length === 0 ? (
            <p className="px-1.5 py-3 text-center text-[11px] text-zinc-500">
              No tools match “{query.trim()}”.
            </p>
          ) : (
            <div className="space-y-2">
              {sections.map((section) => (
                <section key={section.id}>
                  <h3 className="px-2 pt-1 pb-0.5 text-[9px] font-medium tracking-wide text-zinc-400 uppercase">
                    {section.label}
                  </h3>
                  <ul className="space-y-0.5">
                    {section.tools.map((tool) => {
                      const Icon = TOOL_ICONS[tool.id];
                      return (
                        <li key={tool.id}>
                          <div
                            className="flex items-center gap-1 rounded-md border pr-1 border-zinc-200 bg-white text-zinc-800"
                          >
                            <button
                              type="button"
                              onClick={() => onSelectTool(tool.id)}
                              className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1 text-left hover:bg-[var(--accent-soft)]"
                            >
                              <Icon
                                className="size-3.5 shrink-0"
                                strokeWidth={1.75}
                              />
                              <span className="min-w-0 flex-1 truncate text-[11px] font-semibold">
                                {tool.word}
                              </span>
                            </button>
                            <ToolInfoTip text={tool.description} />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </div>
      </div>
    </FloatingPaneWindow>
  );
}
