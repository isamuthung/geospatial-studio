import assert from "node:assert/strict";
import test from "node:test";

import { sharedSlotNotes } from "./plugin-config.ts";

const slots = [
  { key: "parcels", label: "Parcels" },
  { key: "buildings", label: "Buildings" },
];

test("the same layer in two slots keeps both picks and notes each one", () => {
  const notes = sharedSlotNotes(
    slots,
    {
      slots: {
        parcels: [
          {
            sourceKind: "project_layer",
            sourceId: "parcels-1",
            fieldMap: {},
            valueMap: {},
          },
        ],
        buildings: [
          {
            sourceKind: "project_layer",
            sourceId: "parcels-1",
            fieldMap: {},
            valueMap: {},
          },
        ],
      },
      parameters: {},
    },
    [
      {
        sourceKind: "project_layer",
        sourceId: "parcels-1",
        name: "LA County Parcels",
      },
    ],
  );
  assert.equal(notes.parcels, "LA County Parcels is also used for Buildings.");
  assert.equal(notes.buildings, "LA County Parcels is also used for Parcels.");
});

test("different layers in each slot stay quiet", () => {
  const notes = sharedSlotNotes(
    slots,
    {
      slots: {
        parcels: [
          {
            sourceKind: "project_layer",
            sourceId: "parcels-1",
            fieldMap: {},
            valueMap: {},
          },
        ],
        buildings: [
          {
            sourceKind: "project_layer",
            sourceId: "buildings-1",
            fieldMap: {},
            valueMap: {},
          },
        ],
      },
      parameters: {},
    },
    [],
  );
  assert.deepEqual(notes, {});
});
