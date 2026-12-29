"use client";

import { useState } from "react";

import {
  ToolboxLayerField,
  ToolboxRunBody,
  ToolboxRunnerPane,
  ToolboxSelect,
  ToolboxTextField,
  useToolboxLayerPick,
  useToolboxRun,
  type ToolboxToolPaneProps,
} from "@/components/workspace/toolbox/ToolboxRunnerPane";
import {
  BUFFER_DISTANCE_UNITS,
  BUFFER_UNIT_LABELS,
  bufferQuestion,
  isBufferZoneStyle,
  isDistanceUnit,
  parsePositiveDistance,
  type BufferZoneStyle,
  type ToolboxDistanceUnits,
} from "@/lib/toolbox/buffer";
import { toolboxInputLayers } from "@/lib/toolbox/layers";

export function BufferPane(props: ToolboxToolPaneProps) {
  const options = [
    { id: "__study_area__", title: "Study Area", geometryKind: "polygon" },
    ...toolboxInputLayers(props.layers, "any"),
  ];
  const [layerId, setLayerId] = useToolboxLayerPick(
    props.actingLayerId,
    options,
  );
  const [distanceText, setDistanceText] = useState("");
  const [units, setUnits] = useState<ToolboxDistanceUnits>("meters");
  const [style, setStyle] = useState<BufferZoneStyle>("overlap");
  const { busy, message, run } = useToolboxRun(props);
  const distance = parsePositiveDistance(distanceText);
  const distanceInvalid = distanceText.trim() !== "" && distance == null;
  const canRun = Boolean(layerId) && distance != null;

  return (
    <ToolboxRunnerPane {...props} title="Buffer">
      <ToolboxRunBody
        intro="A zone around each feature, measured in the project's analysis coordinate system and saved as a new dataset."
        busy={busy}
        canRun={canRun}
        message={message}
        onRun={() => {
          if (!layerId || distance == null) return;
          void run(
            bufferQuestion({
              layerId,
              distance,
              units,
              style,
            }),
          );
        }}
      >
        <ToolboxLayerField
          label="Layer"
          value={layerId}
          layers={options}
          emptyHint="Add a layer to buffer."
          onChange={(id) => {
            setLayerId(id);
            props.onActingLayerChange(id || null);
          }}
        />
        <div className="grid grid-cols-2 gap-1.5">
          <ToolboxTextField
            label="Distance"
            value={distanceText}
            onChange={setDistanceText}
            placeholder="100"
            invalid={distanceInvalid}
            inputMode="decimal"
          />
          <ToolboxSelect
            label="Units"
            value={units}
            onChange={(value) => {
              if (isDistanceUnit(value)) setUnits(value);
            }}
          >
            {BUFFER_DISTANCE_UNITS.map((unit) => (
              <option key={unit} value={unit}>
                {BUFFER_UNIT_LABELS[unit]}
              </option>
            ))}
          </ToolboxSelect>
          {distanceInvalid ? (
            <p className="col-span-2 text-[10px] font-normal text-zinc-500">
              Enter a distance greater than zero.
            </p>
          ) : null}
        </div>
        <ToolboxSelect
          label="Zones"
          value={style}
          onChange={(value) => {
            if (isBufferZoneStyle(value)) setStyle(value);
          }}
        >
          <option value="overlap">One zone per feature</option>
          <option value="dissolve">Merge overlapping zones</option>
        </ToolboxSelect>
      </ToolboxRunBody>
    </ToolboxRunnerPane>
  );
}
