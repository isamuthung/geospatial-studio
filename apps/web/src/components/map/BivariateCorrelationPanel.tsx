"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, ChevronDown, ChevronRight } from "lucide-react";

import { InfoTip } from "@/components/ui/InfoTip";
import {
  buildChartFromRows,
} from "@/lib/chart-data";
import { getStyleDefaults } from "@/lib/chart-model";
import {
  pairedFieldValues,
  pearsonCorrelation,
  type CorrelationResult,
} from "@/lib/correlation";
import { ChartRenderer } from "@/components/workspace/charts/ChartRenderer";
import { correlationFieldLabel } from "@/lib/chart-model";
import { fieldLabel } from "@/lib/field-labels";

type Props = {
  fieldX: string;
  fieldY: string;
  layerId: string;
  classesX?: number;
  classesY?: number;
  bivariateColors?: string[];
  geojson?: {
    features?: { properties?: Record<string, unknown> | null }[];
  } | null;
  fieldAliases?: Record<string, string> | null;
  useFieldAlias?: boolean;
  excludeValues?: number[] | null;
  /** Saves chart as a board asset and places it for Design use. */
  onBringToWorkspace: (result: CorrelationResult) => void;
};

const COOLDOWN_MS = 2200;

export function BivariateCorrelationPanel({
  fieldX,
  fieldY,
  layerId,
  classesX = 3,
  classesY = 3,
  bivariateColors,
  geojson,
  fieldAliases,
  useFieldAlias = true,
  excludeValues,
  onBringToWorkspace,
}: Props) {
  const [expanded, setExpanded] = useState(true);
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [flashOk, setFlashOk] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (cooldownUntil <= Date.now()) return;
    const id = window.setInterval(() => setNow(Date.now()), 200);
    return () => window.clearInterval(id);
  }, [cooldownUntil]);

  const coolingDown = cooldownUntil > now;

  const result = useMemo(() => {
    const { xs, ys } = pairedFieldValues(geojson, fieldX, fieldY);
    return pearsonCorrelation(xs, ys);
  }, [geojson, fieldX, fieldY]);

  const labelX = correlationFieldLabel(fieldX, fieldAliases, useFieldAlias);
  const labelY = correlationFieldLabel(fieldY, fieldAliases, useFieldAlias);

  const scatter = useMemo(() => {
    const rows = (geojson?.features || []).map((f) => f.properties || {});
    return buildChartFromRows(
      rows,
      "scatter",
      {
        chartType: "scatter",
        xField: fieldX,
        series: [{ field: fieldY, label: labelY }],
        meta: bivariateColors?.length
          ? {
              kind: "correlation",
              r: 0,
              n: 0,
              strength: "none",
              direction: null,
              headline: "",
              fieldX,
              fieldY,
              layerId,
              createdAt: "",
              bivariateColors,
              bivariateClassesX: classesX,
              bivariateClassesY: classesY,
            }
          : undefined,
      },
      {
        ...getStyleDefaults(),
        title: "",
        xAxisTitle: labelX,
        yAxisTitle: labelY,
        legendVisible: false,
        gridlinesVisible: true,
        ticksVisible: false,
        showValueLabels: false,
      },
      {
        fieldTitle: (name) =>
          fieldLabel(name, fieldAliases, { useAlias: useFieldAlias }),
        excludeValues,
      },
    );
  }, [
    geojson,
    fieldX,
    fieldY,
    classesX,
    classesY,
    bivariateColors,
    layerId,
    labelX,
    labelY,
    fieldAliases,
    useFieldAlias,
    excludeValues,
  ]);

  function handleBring() {
    if (coolingDown) return;
    onBringToWorkspace(result);
    setFlashOk(true);
    setCooldownUntil(Date.now() + COOLDOWN_MS);
    setNow(Date.now());
    window.setTimeout(() => setFlashOk(false), COOLDOWN_MS);
  }

  return (
    <div className="rounded border border-zinc-100 bg-[var(--accent-soft)]/40">
      <button
        type="button"
        className="flex w-full items-center gap-1.5 px-2 py-1.5 text-left"
        onClick={() => setExpanded((v) => !v)}
      >
        {expanded ? (
          <ChevronDown className="size-3 shrink-0 text-[var(--accent)]" />
        ) : (
          <ChevronRight className="size-3 shrink-0 text-[var(--accent)]" />
        )}
        <span className="min-w-0 flex-1 truncate text-[10px] font-medium text-zinc-800">
          {result.headline}
        </span>
        <span className="font-mono text-[10px] text-[var(--accent)]">
          r={result.r.toFixed(2)}
        </span>
      </button>

      {expanded ? (
        <div className="space-y-2 border-t border-zinc-100/80 px-2 py-2">
          <div className="flex items-start justify-between gap-2">
            <div className="grid min-w-0 flex-1 grid-cols-2 gap-x-2 gap-y-1 text-[10px] text-zinc-600">
              <span>
                Pearson r{" "}
                <strong className="font-mono text-zinc-800">
                  {result.r.toFixed(3)}
                </strong>
              </span>
              <span>
                Sample n <strong className="text-zinc-800">{result.n}</strong>
              </span>
              <span className="truncate">X · {labelX}</span>
              <span className="truncate">Y · {labelY}</span>
            </div>
            <InfoTip
              text="|r| ≥ 0.4 moderate · ≥ 0.7 strong. Linear association only — not causation."
              label="Correlation guide"
              align="right"
            />
          </div>
          <ChartRenderer
            chart={scatter}
            style={{
              ...getStyleDefaults(),
              legendVisible: false,
              ticksVisible: false,
              showValueLabels: false,
              borderWidth: 0,
            }}
            width={260}
            height={120}
            hideChrome
          />
          <button
            type="button"
            disabled={coolingDown}
            className={`inline-flex w-full items-center justify-center gap-1 rounded px-2 py-1.5 text-[10px] font-medium transition ${
              flashOk
                ? "bg-emerald-600 text-white"
                : coolingDown
                  ? "cursor-not-allowed bg-zinc-300 text-zinc-500"
                  : "bg-zinc-900 text-white hover:bg-zinc-800"
            }`}
            onClick={handleBring}
          >
            {flashOk ? (
              <>
                <Check className="size-3" strokeWidth={2.5} />
                Successfully Brought to Workspace
              </>
            ) : (
              "Bring to Workspace"
            )}
          </button>
          <p className="sr-only">{layerId}</p>
        </div>
      ) : null}
    </div>
  );
}
