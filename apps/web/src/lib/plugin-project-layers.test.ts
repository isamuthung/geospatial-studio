import assert from "node:assert/strict";
import test from "node:test";

import { keepProjectLayers, projectLayerChoices } from "./plugin-project-layers.ts";

test("deleting a layer removes it from the picker and from the request", () => {
  const parcels = { sourceKind: "project_layer", sourceId: "parcels", name: "Parcels" };
  const gone = { sourceKind: "project_layer", sourceId: "gone", name: "Old parcels" };
  const catalog = { sourceKind: "catalog_source", sourceId: "catalog", name: "Catalog parcels" };
  const reopened = [parcels, catalog];

  assert.deepEqual(
    projectLayerChoices(reopened).map((source) => source.sourceId),
    ["parcels"],
  );

  const sent = keepProjectLayers(
    [
      { sourceKind: "project_layer", sourceId: "gone" },
      { sourceKind: "project_layer", sourceId: "parcels" },
      { sourceKind: "catalog_source", sourceId: "catalog" },
    ],
    reopened,
  );
  assert.deepEqual(
    sent.kept.map((row) => row.sourceId),
    ["parcels"],
  );
  assert.deepEqual(sent.removed, ["gone", "catalog"]);
  assert.equal(sent.kept.some((row) => row.sourceId === gone.sourceId), false);
});
