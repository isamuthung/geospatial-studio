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
import { dissolveQuestion } from "@/lib/toolbox/dissolve";
import { toolboxInputLayers } from "@/lib/toolbox/layers";

export function DissolvePane(props: ToolboxToolPaneProps) {
  const options = toolboxInputLayers(props.layers, "polygon");
  const [layerId, setLayerId] = useToolboxLayerPick(
    props.actingLayerId,
    options,
  );
  const [groupField, setGroupField] = useState("");
  const { busy, message, run } = useToolboxRun(props);
  const selected = options.find((layer) => layer.id === layerId) || null;
  const fields = [...new Set(selected?.fields ?? [])];
  const groupToSend =
    fields.length > 0
      ? fields.includes(groupField)
        ? groupField
        : ""
      : groupField.trim();

  return (
    <ToolboxRunnerPane {...props} title="Dissolve">
      <ToolboxRunBody
        intro="Polygons that touch are merged into a new dataset."
        busy={busy}
        canRun={Boolean(layerId)}
        message={message}
        onRun={() => {
          if (!layerId) return;
          void run(dissolveQuestion(layerId, groupToSend));
        }}
      >
        <ToolboxLayerField
          label="Polygons"
          value={layerId}
          layers={options}
          emptyHint="Dissolve needs a polygon layer."
          onChange={(id) => {
            setLayerId(id);
            setGroupField("");
            props.onActingLayerChange(id || null);
          }}
        />
        {fields.length > 0 ? (
          <ToolboxSelect
            label="Group field"
            value={groupToSend}
            onChange={setGroupField}
          >
            <option value="">All polygons together</option>
            {fields.map((field) => (
              <option key={field} value={field}>
                {field}
              </option>
            ))}
          </ToolboxSelect>
        ) : (
          <ToolboxTextField
            label="Group field"
            value={groupField}
            onChange={setGroupField}
            placeholder="Optional"
          />
        )}
        <p className="text-[10px] leading-snug text-zinc-400">
          Optional. A field keeps one shape per value. Blank merges the whole
          layer.
        </p>
      </ToolboxRunBody>
    </ToolboxRunnerPane>
  );
}
