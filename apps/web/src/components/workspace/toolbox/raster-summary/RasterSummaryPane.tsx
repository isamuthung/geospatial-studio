"use client";

import { useState } from "react";
import { MapPinned, Satellite, Table2 } from "lucide-react";

import { AnalysisStepShell } from "@/components/workspace/toolbox/AnalysisStepShell";
import {
  ToolboxLayerField,
  ToolboxRunnerPane,
  useToolboxLayerPick,
  type ToolboxToolPaneProps,
} from "@/components/workspace/toolbox/ToolboxRunnerPane";
import { toolboxInputLayers } from "@/lib/toolbox/layers";
import type { RasterSummaryRow } from "@/lib/toolbox/raster-summary";

const RASTER_STEPS = [
  { id: "raster", label: "Raster", icon: Satellite },
  { id: "region", label: "Region", icon: MapPinned },
  { id: "review", label: "Review", icon: Table2 },
];

export function RasterSummaryPane(props: ToolboxToolPaneProps) {
  const rasters = props.layers.filter((layer) => layer.coverageKind === "raster");
  const zones = [
    { id: "__study_area__", title: "Study area", geometryKind: "polygon" },
    ...toolboxInputLayers(props.layers, "polygon"),
  ];
  const [rasterId, setRasterId] = useToolboxLayerPick(props.actingLayerId, rasters);
  const [zoneId, setZoneId] = useToolboxLayerPick(null, zones);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [step, setStep] = useState(0);
  const rasterTitle = rasters.find((layer) => layer.id === rasterId)?.title || "Raster";
  const zoneTitle = zones.find((layer) => layer.id === zoneId)?.title || "Region";
  const canAdvance =
    step === 0 ? Boolean(rasterId) : step === 1 ? Boolean(zoneId) : Boolean(rasterId && zoneId);

  function runSummary() {
    if (!rasterId || !zoneId) return;
    setBusy(true);
    setMessage(null);
    void fetch(`/api/projects/${props.projectId}/layers/${rasterId}/raster-summary`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        zoneLayerId: zoneId === "__study_area__" ? null : zoneId,
      }),
    })
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as {
          detail?: string;
          rows?: RasterSummaryRow[];
          resolution?: number | null;
          omitted?: number;
        };
        if (!res.ok) {
          setMessage(typeof data.detail === "string" ? data.detail : "Raster summary failed");
          return;
        }
        const next = Array.isArray(data.rows) ? data.rows : [];
        const cells = next.reduce((sum, row) => sum + (row.cells || 0), 0);
        props.onAnalysisRecord?.({
          tool: "raster_summary",
          title: "Raster summary",
          titleA: rasterTitle,
          titleB: zoneTitle,
          sourceALayerId: rasterId,
          sourceBLayerId: zoneId === "__study_area__" ? null : zoneId,
          run: {
            outcome: next.length ? "summary" : "empty",
            innerCount: cells,
            boundaryCount: next.length,
            matchedCount: next.length,
            matchedComplete: true,
            resultLabel: "Classes",
            summary: next.length
              ? `Counted ${next.length} classes. No new layer was added.`
              : "No raster classes fall in that region. No layer was added.",
            detail:
              typeof data.resolution === "number"
                ? `${Math.round(data.resolution)} m cells`
                : "Counted from the raster cells",
          },
        });
        props.onClose();
      })
      .catch(() => {
        setMessage("Raster summary failed");
      })
      .finally(() => setBusy(false));
  }

  return (
    <ToolboxRunnerPane {...props} title="Raster Summary">
      <AnalysisStepShell
        steps={RASTER_STEPS}
        step={step}
        onStep={setStep}
        canAdvance={canAdvance}
        busy={busy}
        message={message}
        onRun={runSummary}
      >
        {step === 0 ? (
          <ToolboxLayerField
            label="Raster"
            value={rasterId}
            layers={rasters}
            emptyHint="Add a live raster to the map first."
            onChange={setRasterId}
          />
        ) : null}
        {step === 1 ? (
          <ToolboxLayerField
            label="Region"
            value={zoneId}
            layers={zones}
            emptyHint="Choose the study area or a polygon layer."
            onChange={setZoneId}
          />
        ) : null}
        {step === 2 ? (
          <p className="text-[10px] leading-snug text-zinc-500">
            Count classes in {rasterTitle} inside {zoneTitle}. The count reads the raster cells. No new layer is added. The record is attached to a new map.
          </p>
        ) : null}
      </AnalysisStepShell>
    </ToolboxRunnerPane>
  );
}
