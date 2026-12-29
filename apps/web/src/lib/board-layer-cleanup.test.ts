import assert from "node:assert/strict";
import test from "node:test";

import { projectLayerIdsDroppedByBoardCleanup } from "./board-layer-cleanup.ts";

test("a plug-in run keeps inputs that are not on the map", () => {
  const parcels = "94a62b42-7da2-44c5-bae2-1e9fe5a9b0c9";
  const buildings = "99b208a3-6169-4cc5-84fd-f1a52be99cdb";
  const elevation = "428bda8a-28d5-47d0-a2be-05972be86e67";
  const canopy = "4a637e2d-383b-4e3a-9dbe-4bdeeacaa59c";
  const landCover = "bdaf1be7-9d11-486a-8351-a9cfe1e45528";
  const scores = "55addd5b-8828-4ac4-a803-c97085e6ea08";
  const hexes = "da0b3bf3-d273-4be2-baea-91ccada6ca50";
  const layers = [
    { id: parcels, catalog_source_id: "la-parcels" },
    { id: buildings, layer_key: `service:microsoft-buildings:${parcels}` },
    { id: elevation, catalog_source_id: "dem" },
    { id: canopy, catalog_source_id: "canopy" },
    { id: landCover, catalog_source_id: "land-cover" },
    {
      id: scores,
      dimension: "plugin",
      layer_key: "plugin:example:parcel_profile:run_1",
      catalog_layer_id: "plugin-run1-parcel_profile",
    },
    {
      id: hexes,
      dimension: "plugin",
      layer_key: "plugin:example:hex_summary:run_1",
      catalog_layer_id: "plugin-run1-hex_summary",
    },
  ];
  // The run attached only its result layers. The five inputs have no card.
  const onBoard = new Set([scores, hexes]);
  assert.deepEqual(projectLayerIdsDroppedByBoardCleanup(layers, onBoard), []);
});
