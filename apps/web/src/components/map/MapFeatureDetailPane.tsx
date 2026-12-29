"use client";

import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { PanelTopClose, PanelTopOpen, X } from "lucide-react";

import { FeatureCardBody } from "@/components/map/FeatureCardBody";
import { InspectFieldValue } from "@/components/map/InspectFieldValue";
import { resolveCardTemplate } from "@/lib/feature-card-template";
import { fieldLabel } from "@/lib/field-labels";
import {
  FEATURE_NAME_PRIORITY,
  rankFieldsForDisplay,
} from "@/lib/field-priority";
import { parseInspectFieldValue } from "@/lib/inspect-field-value";
import type { MapFeatureDetailSelection } from "@/lib/map-table-focus";

/** Compact inspect: 4 rows visible; the rest scroll (no scrollbar). */
const FIELD_PAGE_SIZE = 4;
const FIELD_ROW_PX = 22;
const FIELD_GAP_PX = 4;
/** Header (h-9) + body py-1.5 + rows + gaps between rows. */
const PANE_HEIGHT_PX =
  36 + 12 + FIELD_PAGE_SIZE * FIELD_ROW_PX + (FIELD_PAGE_SIZE - 1) * FIELD_GAP_PX;

type Props = {
  open: boolean;
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  selection: MapFeatureDetailSelection | null;
  fieldAliases?: Record<string, string> | null;
  useFieldAlias?: boolean;
  /** Optional "3/43" in the ribbon (table position). */
  rowPositionLabel?: string | null;
  onClose?: () => void;
  /** Extra header controls (e.g. Details | Nearby). */
  headerExtra?: ReactNode;
  /** Replace the fields body (e.g. Nearby candidates). */
  bodyOverride?: ReactNode | null;
  className?: string;
  /** Narrow map column (~1/3): smaller max width so it clears the floating ribbon. */
  narrowMap?: boolean;
  /** Click on a large tile layer is waiting on that feature's fields. */
  attributesLoading?: boolean;
  /** Published maps sit this card on the map, clear of the left pane. */
  placement?: "top-left" | "bottom-right";
  /** When set, this card replaces the default field list. */
  cardTemplate?: unknown;
};

function findProp(
  entries: [string, unknown][],
  key: string,
): [string, unknown] | undefined {
  const exact = entries.find(([ek]) => ek === key);
  if (exact) return exact;
  const lower = key.toLowerCase();
  return entries.find(([ek]) => ek.toLowerCase() === lower);
}

function findNameLike(
  entries: [string, unknown][],
  key: string,
): [string, unknown] | undefined {
  const direct = findProp(entries, key);
  if (direct) return direct;
  const lower = key.toLowerCase();
  return (
    entries.find(([ek]) => ek.toLowerCase() === `b_${lower}`) ||
    entries.find(([ek]) => {
      const n = ek.toLowerCase().replace(/^b_/, "");
      return (
        n === lower ||
        n.replace(/[^a-z0-9]/g, "") === lower.replace(/[^a-z0-9]/g, "")
      );
    })
  );
}

function isTruncated(el: HTMLElement): boolean {
  return el.scrollWidth > el.clientWidth + 1;
}

type ValuePopout = {
  text: string;
  top: number;
  left: number;
};

/**
 * Foundational map detail pane — compact 4-row card; remaining fields scroll.
 * Long truncated values click open in a popout. X dismisses the pane.
 */
export function MapFeatureDetailPane({
  open,
  collapsed = false,
  onToggleCollapsed,
  selection,
  fieldAliases,
  useFieldAlias = true,
  rowPositionLabel = null,
  onClose,
  headerExtra,
  bodyOverride = null,
  className = "",
  narrowMap = false,
  attributesLoading = false,
  placement = "top-left",
  cardTemplate = null,
}: Props) {
  const posClass =
    placement === "bottom-right" ? "bottom-3 right-3" : "top-3 left-3";
  const [valuePopout, setValuePopout] = useState<ValuePopout | null>(null);

  useEffect(() => {
    const id = window.setTimeout(() => setValuePopout(null), 0);
    return () => window.clearTimeout(id);
  }, [selection?.featureId, selection?.featureIndex, selection?.properties]);

  useEffect(() => {
    if (!valuePopout) return;
    const onPtr = () => setValuePopout(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setValuePopout(null);
    };
    window.addEventListener("pointerdown", onPtr);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointerdown", onPtr);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [valuePopout]);

  const entries = selection?.properties
    ? (Object.entries(selection.properties).filter(
        ([k]) => !k.startsWith("__"),
      ) as [string, unknown][])
    : [];

  const ranked = (() => {
    const keys = rankFieldsForDisplay(entries.map(([k]) => k), {
      displayField: selection?.displayField,
    });
    const byKey = new Map(
      entries.map(([k, v]) => [k, [k, v] as [string, unknown]]),
    );
    const out: [string, unknown][] = [];
    const used = new Set<string>();
    for (const k of keys) {
      const pair = byKey.get(k);
      if (!pair || used.has(pair[0])) continue;
      used.add(pair[0]);
      out.push(pair);
    }
    return out;
  })();

  // Same relative order as the table, with blank values after fields that have data.
  const shown = (() => {
    const filled: [string, unknown][] = [];
    const blank: [string, unknown][] = [];
    for (const pair of ranked) {
      const view = parseInspectFieldValue(pair[1], pair[0]);
      if (view.empty || view.raw.trim() === "") blank.push(pair);
      else filled.push(pair);
    }
    return [...filled, ...blank];
  })();

  const cardView = selection
    ? resolveCardTemplate(cardTemplate, selection.properties, {
        fallbackTitle: selection.layerTitle || "Feature",
        aliases: fieldAliases,
        useAlias: useFieldAlias,
      })
    : null;

  const featureTitle = (() => {
    if (cardView) return cardView.title;
    if (selection?.displayField) {
      const hit = findNameLike(entries, selection.displayField);
      if (hit && hit[1] != null && String(hit[1]).trim()) {
        return String(hit[1]);
      }
    }
    for (const k of FEATURE_NAME_PRIORITY) {
      const hit = findNameLike(entries, k);
      if (hit && hit[1] != null && String(hit[1]).trim()) {
        return String(hit[1]);
      }
    }
    return selection?.layerTitle || "Feature";
  })();

  const labelFor = (key: string) =>
    fieldLabel(key, fieldAliases, { useAlias: useFieldAlias });

  const openPopout = (el: HTMLElement, text: string) => {
    if (!text || !isTruncated(el)) return;
    const r = el.getBoundingClientRect();
    const left = Math.max(8, Math.min(r.left, window.innerWidth - 248));
    setValuePopout({ text, top: r.bottom + 4, left });
  };

  if (!open || !selection) return null;

  const popoutNode =
    valuePopout && typeof document !== "undefined"
      ? createPortal(
          <div
            role="tooltip"
            className="fixed z-[330] max-w-[240px] rounded-md border border-zinc-200 bg-white px-2 py-1.5 text-[11px] leading-snug break-words text-zinc-800 shadow-lg"
            style={{ top: valuePopout.top, left: valuePopout.left }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            {parseInspectFieldValue(valuePopout.text).hasUrl ? (
              <InspectFieldValue raw={valuePopout.text} />
            ) : (
              valuePopout.text
            )}
          </div>,
          document.body,
        )
      : null;

  const ribbonActions = (
    <>
      {headerExtra}
      {rowPositionLabel ? (
        <span className="shrink-0 text-[8px] font-medium tabular-nums text-zinc-400">
          {rowPositionLabel}
        </span>
      ) : null}
      {onToggleCollapsed ? (
        <button
          type="button"
          title="Collapse to ribbon"
          onClick={onToggleCollapsed}
          className="rounded p-0.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
        >
          <PanelTopClose className="size-3.5" strokeWidth={1.75} />
        </button>
      ) : null}
      {onClose ? (
        <button
          type="button"
          title="Close"
          onClick={onClose}
          className="rounded p-0.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
        >
          <X className="size-3.5" strokeWidth={1.75} />
        </button>
      ) : null}
    </>
  );

  if (collapsed) {
    return (
      <>
        <div
          className={`pointer-events-auto absolute ${posClass} z-30 flex items-center gap-1 rounded-md border border-zinc-200 bg-white/95 px-1.5 py-1 shadow-md backdrop-blur-sm ${className}`}
        >
          {onToggleCollapsed ? (
            <button
              type="button"
              title="Expand details"
              onClick={onToggleCollapsed}
              className="inline-flex items-center gap-1 rounded px-1 py-0.5 text-[9px] font-semibold text-zinc-700 hover:bg-zinc-100"
            >
              <PanelTopOpen className="size-3" strokeWidth={1.75} />
              <span className="max-w-[6.5rem] truncate">{featureTitle}</span>
            </button>
          ) : (
            <span className="max-w-[6.5rem] truncate px-1 text-[9px] font-semibold text-zinc-700">
              {featureTitle}
            </span>
          )}
          {rowPositionLabel ? (
            <span className="text-[8px] tabular-nums text-zinc-400">
              {rowPositionLabel}
            </span>
          ) : null}
          {onClose ? (
            <button
              type="button"
              title="Close"
              onClick={onClose}
              className="rounded p-0.5 text-zinc-400 hover:bg-zinc-100"
            >
              <X className="size-3" strokeWidth={1.75} />
            </button>
          ) : null}
        </div>
        {popoutNode}
      </>
    );
  }

  return (
    <>
      <div
        className={`pointer-events-auto absolute ${posClass} z-30 flex ${
          narrowMap
            ? "w-[min(220px,calc(100%-3.75rem))]"
            : "w-[min(268px,calc(100%-3.75rem))]"
        } flex-col overflow-hidden rounded-md border border-zinc-200 bg-white/95 shadow-md backdrop-blur-sm ${className}`}
        style={cardView ? { maxHeight: 320 } : { height: PANE_HEIGHT_PX }}
      >
        <div className={`flex shrink-0 items-center gap-1 border-b border-zinc-100 px-2 py-1.5 ${cardView?.subheader ? "min-h-9" : "h-9"}`}>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[10px] font-semibold text-zinc-800">
              {featureTitle}
            </p>
            {cardView?.subheader ? (
              <p className="mt-0.5 truncate text-[9px] text-zinc-600">
                {cardView.subheader}
              </p>
            ) : selection.layerTitle ? (
              <p className="mt-0.5 truncate text-[8px] font-semibold tracking-wide text-zinc-400 uppercase">
                {selection.layerTitle}
              </p>
            ) : null}
          </div>
          {ribbonActions}
        </div>

        {bodyOverride != null ? (
          <div className="min-h-0 flex-1 overflow-hidden">{bodyOverride}</div>
        ) : cardView ? (
          <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto overflow-x-hidden [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <FeatureCardBody view={cardView} />
          </div>
        ) : attributesLoading ? (
          <p className="min-h-0 flex-1 px-2.5 py-1.5 text-[10px] text-zinc-500">
            Loading attributes
          </p>
        ) : shown.length === 0 ? (
          <p className="min-h-0 flex-1 px-2.5 py-1.5 text-[10px] text-zinc-500">
            No attributes
          </p>
        ) : (
          <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-2.5 py-1.5 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <dl className="flex flex-col" style={{ gap: FIELD_GAP_PX }}>
              {shown.map(([k, v]) => {
                const view = parseInspectFieldValue(v, k);
                const label = labelFor(k);
                const grow = view.multiline || view.hasUrl;
                return (
                  <div
                    key={k}
                    className={`flex shrink-0 gap-2 ${grow ? "items-start" : "items-center"}`}
                    style={
                      grow
                        ? { minHeight: FIELD_ROW_PX }
                        : { height: FIELD_ROW_PX }
                    }
                  >
                    <dt
                      className="w-[42%] shrink-0 cursor-pointer truncate text-[10px] text-zinc-400"
                      style={{ lineHeight: `${FIELD_ROW_PX}px` }}
                      title={label}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) =>
                        openPopout(e.currentTarget, label)
                      }
                    >
                      {label}
                    </dt>
                    <dd className="flex min-w-0 flex-1">
                      <InspectFieldValue
                        raw={v}
                        fieldName={k}
                        onPopout={openPopout}
                      />
                    </dd>
                  </div>
                );
              })}
            </dl>
          </div>
        )}
      </div>
      {popoutNode}
    </>
  );
}
