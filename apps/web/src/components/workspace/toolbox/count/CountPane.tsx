"use client";

import {
  ToolboxLayerField,
  ToolboxRunBody,
  ToolboxRunnerPane,
  useToolboxLayerPick,
  useToolboxRun,
  type ToolboxToolPaneProps,
} from "@/components/workspace/toolbox/ToolboxRunnerPane";
import { countQuestion } from "@/lib/toolbox/count";
import { toolboxInputLayers } from "@/lib/toolbox/layers";

export function CountPane(props: ToolboxToolPaneProps) {
  const areas = toolboxInputLayers(props.layers, "polygon");
  const [areaId, setAreaId] = useToolboxLayerPick(props.actingLayerId, areas);
  const features = toolboxInputLayers(props.layers, "any").filter(
    (layer) => layer.id !== areaId,
  );
  const [featureId, setFeatureId] = useToolboxLayerPick(null, features);
  const { busy, message, run } = useToolboxRun(props);
  const canRun = Boolean(areaId && featureId && areaId !== featureId);

  return (
    <ToolboxRunnerPane {...props} title="Count">
      <ToolboxRunBody
        intro="How many features touch each area. The new dataset copies those areas and adds a Count column."
        busy={busy}
        canRun={canRun}
        message={message}
        onRun={() => {
          if (!areaId || !featureId || areaId === featureId) return;
          void run(countQuestion(areaId, featureId));
        }}
      >
        <ToolboxLayerField
          label="Areas"
          value={areaId}
          layers={areas}
          emptyHint="Count needs a polygon layer for the areas."
          onChange={(id) => {
            setAreaId(id);
            props.onActingLayerChange(id || null);
          }}
        />
        <ToolboxLayerField
          label="Features"
          value={featureId}
          layers={features}
          emptyHint={
            areas.length === 0
              ? "Count needs a polygon layer for the areas."
              : "Add another layer to count inside the areas."
          }
          onChange={setFeatureId}
        />
      </ToolboxRunBody>
    </ToolboxRunnerPane>
  );
}
