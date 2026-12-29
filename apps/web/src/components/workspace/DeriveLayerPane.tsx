"use client";

import {
  Loader2,
  PanelTop,
  Shuffle,
  Table2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLatestRef } from "@/lib/use-latest-ref";

import { ConditionBuilder } from "@/components/workspace/ConditionBuilder";
import { FloatingPaneWindow } from "@/components/workspace/FloatingPaneWindow";
import {
  countMatching,
  emptyCondition,
  inferFieldsFromGeoJson,
  usableRules,
  type FeatureCollection,
  type LayerCondition,
} from "@/lib/layer-filter";
import { humanLayerMessage } from "@/lib/layer-lifecycle";
import { styleTitleCase } from "@/lib/style-title-case";
import {
  evaluateFormulaSample,
  sheetFormulaComputeFields,
  type SheetChartFormulaPlan,
  type SheetComputeField,
} from "@/lib/sheet-materialize";
import { fetchLayerGeojson } from "@/lib/workspace-actions";
import type { FloatingPaneGeometry } from "@/lib/workspace-board";
import type {
  FeatureCollection as GeoFeatureCollection,
  Geometry as GeoGeometry,
} from "geojson";

export type DeriveLayerSession = {
  /** Existing filter block id when editing; null for new derive. */
  blockId: string | null;
  sourceLayerId: string;
  sourceTitle: string;
  title: string;
  condition: LayerCondition;
  /** Alias map name → display label for ConditionBuilder. */
  fieldAliases?: Record<string, string>;
  useFieldAlias?: boolean;
  /**
   * When true (derive initiated from a Sheet / attribute table), the new
   * derived layer opens as an attribute-table sheet and the user is moved to
   * it. When false (derive from the map layer stack), the result is placed on
   * the map instead.
   */
  openAsTable?: boolean;
  /**
   * Ordered field names as they appear in the originating sheet/tab (left →
   * right, after any user column reordering). The attribute picker lists
   * fields in this order so "the order they appear in the tab" is the order of
   * the data — not alphabetical. Falls back to the source GeoJSON property
   * order when absent.
   */
  orderedFields?: string[];
  /**
   * Field names that exist only on the sheet (formulas, added columns), not
   * on the stored layer. An arithmetic formula is counted across the whole
   * layer. Anything else is a sample, or the loaded rows when it cannot be
   * replayed.
   */
  liveOnlyFields?: string[];
  /** Formulas on the sheet, so a filter can run past the loaded page. */
  formulaPlan?: SheetChartFormulaPlan | null;
  /**
   * The source sheet's columns, left to right, including formulas and area.
   * The new sheet opens on this list, unlocked.
   */
  sheetColumns?: import("@/lib/sheet-document").DerivedSheetColumn[];
  /**
   * The originating sheet's **live** FeatureCollection, including columns that
   * only exist in the sheet (formulas, pasted/added fields) and edits not yet
   * written back to the stored layer. When present, the pane filters this live
   * data — field picker, match counts, and the created layer all come from it —
   * instead of the (possibly stale) server layer. Absent for map layer-stack
   * derives, which filter the stored layer server-side.
   */
  liveFeatureCollection?: GeoFeatureCollection<GeoGeometry | null> | null;
};

type Props = {
  session: DeriveLayerSession;
  projectId: string;
  geometry: FloatingPaneGeometry;
  onGeometryChange: (g: FloatingPaneGeometry) => void;
  /** Cached clip GeoJSON from the workspace (may be missing until loaded). */
  sourceGeojson: FeatureCollection | null | undefined;
  /** Called when the pane loads source GeoJSON so the shell can cache it. */
  onSourceGeojsonLoaded?: (layerId: string, fc: FeatureCollection) => void;
  busy?: boolean;
  /** Full stored size of the source. Not the map sample. */
  sourceFeatureCount?: number | null;
  useFieldAlias?: boolean;
  onClose: () => void;
  onDock?: () => void;
  onOpenTable?: () => void;
  onChange: (patch: Partial<DeriveLayerSession>) => void;
  onCreate: () => void;
};

/** Floating Derive Layer configurator — Create places a derived block on the board. */
export function DeriveLayerPane({
  session,
  projectId,
  geometry,
  onGeometryChange,
  sourceGeojson,
  onSourceGeojsonLoaded,
  busy,
  sourceFeatureCount = null,
  useFieldAlias = true,
  onClose,
  onDock,
  onOpenTable,
  onChange,
  onCreate,
}: Props) {
  const [localCondition, setLocalCondition] = useState(
    session.condition || emptyCondition(),
  );
  const [loadedFc, setLoadedFc] = useState<FeatureCollection | null>(null);
  const [attrFields, setAttrFields] = useState<string[]>([]);
  const [loadState, setLoadState] = useState<"idle" | "loading" | "ready" | "error">(
    "idle",
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const onLoadedRef = useLatestRef(onSourceGeojsonLoaded);

  // Keep local rules in sync when opening a different derive session.
  useEffect(() => {
    const id = window.setTimeout(() => {
      setLocalCondition(session.condition || emptyCondition());
      setLoadedFc(null);
      setAttrFields([]);
      setLoadError(null);
    }, 0);
    return () => window.clearTimeout(id);
  }, [session.sourceLayerId, session.blockId]);

  const sourceFc = useMemo(() => {
    // Live sheet data wins: it carries formula/added columns and unsaved edits
    // the stored layer does not have yet.
    const live = session.liveFeatureCollection as unknown as
      | FeatureCollection
      | null
      | undefined;
    if (live?.features?.length) return live;
    if (sourceGeojson?.features?.length) return sourceGeojson;
    if (loadedFc?.features?.length) return loadedFc;
    return sourceGeojson || loadedFc || null;
  }, [session.liveFeatureCollection, sourceGeojson, loadedFc]);

  useEffect(() => {
    const layerId = session.sourceLayerId;
    if (!layerId || !projectId) return;

    let cancelled = false;
    const id = window.setTimeout(() => {
      // An extent outline has a feature and no attributes. That is not a
      // field list — keep going and read the attribute sample.
      const liveFields = inferFieldsFromGeoJson(
        session.liveFeatureCollection as unknown as FeatureCollection | null,
        40,
        { preserveOrder: true },
      );
      if (liveFields.length) {
        setLoadState("ready");
        setLoadError(null);
        return;
      }
      const cachedFields = inferFieldsFromGeoJson(sourceGeojson, 40, {
        preserveOrder: true,
      });
      if (cachedFields.length) {
        setLoadState("ready");
        setLoadError(null);
        return;
      }

      setLoadState("loading");
      setLoadError(null);

      (async () => {
      try {
        const [geo, attrRes] = await Promise.all([
          fetchLayerGeojson(projectId, layerId).catch(() => null),
          fetch(
            `/api/projects/${projectId}/layers/${layerId}/attributes?limit=500`,
          )
            .then((r) => r.json().catch(() => ({})))
            .catch(() => ({})),
        ]);
        if (cancelled) return;

        const fieldsFromAttr = Array.isArray(attrRes?.fields)
          ? (attrRes.fields as string[])
          : [];
        setAttrFields(fieldsFromAttr);

        if (geo?.features?.length) {
          const fc = geo as FeatureCollection;
          setLoadedFc(fc);
          onLoadedRef.current?.(layerId, fc);
          setLoadState("ready");
          return;
        }

        // Attributes-only fallback: synthesize lightweight features for field
        // pickers / unique value suggestions / match counts.
        const rows = Array.isArray(attrRes?.rows)
          ? (attrRes.rows as Record<string, unknown>[])
          : [];
        if (rows.length) {
          const fc: FeatureCollection = {
            type: "FeatureCollection",
            features: rows.map((properties) => ({
              type: "Feature",
              geometry: null,
              properties,
            })),
          };
          setLoadedFc(fc);
          setLoadState("ready");
          return;
        }

        const geoErr = humanLayerMessage(geo?.errorMessage);
        setLoadedFc(geo as FeatureCollection | null);
        setLoadState(
          geoErr || fieldsFromAttr.length === 0 ? "error" : "ready",
        );
        setLoadError(
          geoErr ||
            (fieldsFromAttr.length
              ? null
              : "No clipped features for this layer — clip it to the study area first"),
        );
      } catch (err) {
        if (cancelled) return;
        setLoadState("error");
        setLoadError(
          err instanceof Error ? err.message : "Failed to load layer attributes",
        );
      }
    })();
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
  }, [projectId, session.sourceLayerId, sourceGeojson]);

  const fields = useMemo(() => {
    // Natural data order (GeoJSON property order), NOT alphabetical — column
    // order is part of the data, not a surface detail.
    const fromGeo = inferFieldsFromGeoJson(sourceFc, 40, {
      preserveOrder: true,
    });
    const base = fromGeo.length ? fromGeo : [...attrFields];
    const order = session.orderedFields;
    if (order?.length) {
      // Honor the originating tab's column order; append any field not named
      // there (e.g. geometry helpers) in natural order so nothing is dropped.
      const present = new Set(base);
      const inOrder = order.filter((name) => present.has(name));
      const seen = new Set(inOrder);
      return [...inOrder, ...base.filter((name) => !seen.has(name))];
    }
    return base;
  }, [sourceFc, attrFields, session.orderedFields]);

  const hasRules = usableRules(localCondition).length > 0;
  const [serverMatches, setServerMatches] = useState<number | null>(null);
  const [counting, setCounting] = useState(false);
  const countAbort = useRef<AbortController | null>(null);
  const countTimers = useRef<number[]>([]);
  const conditionKey = JSON.stringify(localCondition);
  const storedTotal =
    typeof sourceFeatureCount === "number" && sourceFeatureCount > 0
      ? sourceFeatureCount
      : null;

  const liveOnly = useMemo(
    () => new Set(session.liveOnlyFields || []),
    [session.liveOnlyFields],
  );
  const rulesNeedLoadedRows = useMemo(() => {
    if (!hasRules) return false;
    return usableRules(localCondition).some((rule) => liveOnly.has(rule.field));
  }, [hasRules, localCondition, liveOnly]);
  const computedFields = useMemo(
    () => sheetFormulaComputeFields(session.formulaPlan),
    [session.formulaPlan],
  );
  const liveRuleFields = useMemo(
    () =>
      usableRules(localCondition)
        .map((rule) => rule.field)
        .filter((name) => liveOnly.has(name)),
    [localCondition, liveOnly],
  );
  const computedForRules = useMemo(() => {
    const out: Record<string, SheetComputeField> = {};
    for (const name of liveRuleFields) {
      const spec = computedFields[name];
      if (spec) out[name] = spec;
    }
    return out;
  }, [liveRuleFields, computedFields]);
  const sqlCoversLive =
    rulesNeedLoadedRows &&
    liveRuleFields.length > 0 &&
    liveRuleFields.every((name) => computedForRules[name]);
  const formulaSampleFields = liveRuleFields.filter((name) =>
    session.formulaPlan?.formulas.some((spec) => spec.name === name),
  );
  const needsSample =
    rulesNeedLoadedRows && !sqlCoversLive && formulaSampleFields.length > 0;
  const localMatches = useMemo(() => {
    if (!rulesNeedLoadedRows || sqlCoversLive) return null;
    return countMatching(sourceFc, localCondition);
  }, [rulesNeedLoadedRows, sqlCoversLive, sourceFc, localCondition]);
  const [sampleRows, setSampleRows] = useState<Record<string, unknown>[] | null>(
    null,
  );
  const [sampleTotal, setSampleTotal] = useState<number | null>(null);

  useEffect(() => {
    if (!needsSample) return;
    const layerId = session.sourceLayerId;
    if (!layerId || !projectId) return;
    let cancelled = false;
    const id = window.setTimeout(() => {
      void (async () => {
        try {
          const res = await fetch(
            `/api/projects/${projectId}/layers/${layerId}/sample?limit=2000`,
          );
          if (!res.ok || cancelled) return;
          const data = (await res.json()) as {
            rows?: Record<string, unknown>[];
            total?: number;
          };
          if (cancelled || !data.rows?.length) return;
          setSampleRows(data.rows);
          if (typeof data.total === "number") setSampleTotal(data.total);
        } catch {
          /* keep the loaded-row count */
        }
      })();
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
  }, [needsSample, projectId, session.sourceLayerId]);

  const sampleEstimate = useMemo(() => {
    if (!needsSample || !sampleRows?.length || !session.formulaPlan) return null;
    const evaluated = evaluateFormulaSample(session.formulaPlan, sampleRows);
    const fc: FeatureCollection = {
      type: "FeatureCollection",
      features: evaluated.map((properties) => ({
        type: "Feature",
        geometry: null,
        properties,
      })),
    };
    const hits = countMatching(fc, localCondition);
    const total = storedTotal ?? sampleTotal ?? sampleRows.length;
    return Math.round((hits / sampleRows.length) * total);
  }, [
    needsSample,
    sampleRows,
    session.formulaPlan,
    localCondition,
    storedTotal,
    sampleTotal,
  ]);

  useEffect(() => {
    // Arithmetic formulas are counted in SQL across every stored row.
    // Other formula columns use a sample. Added columns stay on the loaded page.
    if (rulesNeedLoadedRows && !sqlCoversLive) return;
    const layerId = session.sourceLayerId;
    if (!layerId || !projectId || !hasRules) return;
    let cancelled = false;
    const ctrl = new AbortController();
    countAbort.current = ctrl;
    const clear = window.setTimeout(() => {
      setServerMatches(null);
      setCounting(true);
    }, 0);
    const timer = window.setTimeout(() => {
      const condition = JSON.parse(conditionKey) as LayerCondition & {
        computed?: Record<string, SheetComputeField>;
      };
      if (sqlCoversLive) condition.computed = computedForRules;
      void fetch(
        `/api/projects/${projectId}/layers/${layerId}/filter-count`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ condition }),
          signal: ctrl.signal,
        },
      )
        .then(async (res) => {
          const data = (await res.json().catch(() => ({}))) as {
            total?: number;
            matches?: number;
          };
          if (!res.ok) throw new Error("count failed");
          return data;
        })
        .then((data) => {
          if (cancelled) return;
          if (typeof data.matches === "number") setServerMatches(data.matches);
        })
        .catch((err: unknown) => {
          if (err instanceof DOMException && err.name === "AbortError") return;
          if (!cancelled) setServerMatches(null);
        })
        .finally(() => {
          if (!cancelled) setCounting(false);
        });
    }, 300);
    countTimers.current = [clear, timer];
    return () => {
      cancelled = true;
      ctrl.abort();
      window.clearTimeout(clear);
      window.clearTimeout(timer);
    };
  }, [
    conditionKey,
    hasRules,
    rulesNeedLoadedRows,
    sqlCoversLive,
    computedForRules,
    projectId,
    session.sourceLayerId,
  ]);

  const totalFeatures = storedTotal ?? sourceFc?.features.length ?? 0;
  const matchCount = hasRules
    ? sqlCoversLive
      ? serverMatches
      : needsSample && sampleEstimate != null
        ? sampleEstimate
        : rulesNeedLoadedRows
          ? localMatches
          : serverMatches
    : totalFeatures;
  const sampleHint =
    needsSample && sampleRows?.length
      ? `Estimate from a random sample of ${sampleRows.length.toLocaleString()} of ${(storedTotal ?? sampleTotal ?? sampleRows.length).toLocaleString()} entries. Create still uses the rows loaded in the sheet for this formula.`
      : rulesNeedLoadedRows && !sqlCoversLive
        ? "Counted on the rows loaded in the sheet. The rest of the layer is not in this number."
        : undefined;
  const matchLabel = !hasRules
    ? styleTitleCase(
        `${totalFeatures.toLocaleString()} ${totalFeatures === 1 ? "Feature" : "Features"}`,
      )
    : (sqlCoversLive && counting) ||
        (needsSample && sampleEstimate == null && localMatches == null) ||
        (!rulesNeedLoadedRows && (counting || matchCount == null))
      ? "Counting…"
      : needsSample && sampleEstimate != null
        ? styleTitleCase(
            `About ${sampleEstimate.toLocaleString()} ${sampleEstimate === 1 ? "Match" : "Matches"}`,
          )
        : rulesNeedLoadedRows && !sqlCoversLive
          ? styleTitleCase(
              `At Least ${(matchCount ?? 0).toLocaleString()} ${matchCount === 1 ? "Match" : "Matches"} In Loaded Rows`,
            )
          : matchCount == null
            ? "Counting…"
            : styleTitleCase(
                `${matchCount.toLocaleString()} ${matchCount === 1 ? "Match" : "Matches"}`,
              );
  const isEdit = Boolean(session.blockId);

  return (
    <FloatingPaneWindow
      title={isEdit ? "Edit Derived Layer" : "Derive Layer"}
      open
      geometry={geometry}
      onGeometryChange={onGeometryChange}
      onClose={onClose}
      onDock={onDock}
      paneId="derive-layer"
      minW={360}
      minH={420}
      headerEnd={
        <div className="flex items-center gap-0.5">
          {onOpenTable ? (
            <button
              type="button"
              title="Attribute Table"
              className="rounded-md p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
              onClick={onOpenTable}
            >
              <Table2 className="size-3.5" strokeWidth={1.75} />
            </button>
          ) : null}
          {onDock ? (
            <button
              type="button"
              title="Dock As Tab"
              className="rounded-md p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
              onClick={onDock}
            >
              <PanelTop className="size-3.5" strokeWidth={1.75} />
            </button>
          ) : null}
          <button
            type="button"
            title="Close"
            className="rounded-md p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
            onClick={onClose}
          >
            <X className="size-3.5" strokeWidth={1.75} />
          </button>
        </div>
      }
    >
      <div className="flex h-full min-h-0 flex-col">
        <div className="shrink-0 border-b border-zinc-100 px-3 py-1.5">
          <div className="flex items-center gap-1.5">
            <Shuffle
              className="size-3.5 shrink-0 text-[var(--accent)]"
              strokeWidth={1.75}
            />
            <input
              value={session.title}
              onChange={(e) => onChange({ title: e.target.value })}
              className="min-w-0 flex-1 truncate border-0 bg-transparent text-[12px] font-semibold text-zinc-900 outline-none"
              placeholder="Derived Layer Name"
            />
          </div>
          <p className="mt-0.5 truncate pl-5 text-[10px] text-zinc-500">
            From {session.sourceTitle}
          </p>
        </div>

        <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-3 py-2">
          {loadState === "loading" ? (
            <p className="mb-2 flex items-center gap-1.5 text-[10px] text-zinc-500">
              <Loader2 className="size-3 animate-spin" strokeWidth={2} />
              Loading Source Attributes…
            </p>
          ) : null}
          {loadError ? (
            <p className="mb-2 rounded-md border border-amber-200 bg-amber-50 px-2 py-1.5 text-[10px] text-amber-900">
              {styleTitleCase(loadError)}
            </p>
          ) : null}
          <ConditionBuilder
            condition={localCondition}
            fields={fields}
            fieldAliases={session.fieldAliases}
            useFieldAlias={useFieldAlias}
            matchCount={matchCount}
            matchLabel={matchLabel}
            matchHint={sampleHint}
            features={sourceFc?.features}
            onChange={(c) => {
              setLocalCondition(c);
              onChange({ condition: c });
            }}
          />
          {!loadError && loadState === "ready" && fields.length === 0 ? (
            <p className="mt-2 text-[10px] text-zinc-500">
              No attribute fields found on this layer yet.
            </p>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-zinc-100 px-3 py-2">
          <button
            type="button"
            className="rounded-md border border-zinc-200 px-3 py-1.5 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50"
            disabled={busy}
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn-accent disabled:opacity-60"
            disabled={
              busy ||
              !localCondition.rules.some((r) => r.field) ||
              loadState === "loading"
            }
            onClick={() => {
              for (const id of countTimers.current) window.clearTimeout(id);
              countAbort.current?.abort();
              setCounting(false);
              onCreate();
            }}
          >
            {busy ? (
              <Loader2 className="size-3.5 animate-spin" strokeWidth={2} />
            ) : (
              <Shuffle className="size-3.5" strokeWidth={1.75} />
            )}
            {busy ? "Creating…" : isEdit ? "Update" : "Create"}
          </button>
        </div>
      </div>
    </FloatingPaneWindow>
  );
}

export const DEFAULT_DERIVE_GEOM: FloatingPaneGeometry = {
  x: 96,
  y: 72,
  w: 420,
  h: 520,
};