import assert from "node:assert/strict";
import test from "node:test";

import { sourcesForSlot, type PluginSourceOption } from "./plugin-config.ts";
import {
  nextTypeaheadIndex,
  rolesStillToSet,
  searchSlotSources,
  slotChecksFromReport,
  slotDisplayLabel,
  slotIndicator,
} from "./plugin-slot-ui.ts";
import type { PluginSlot } from "./plugins.ts";

const slot = {
  key: "buildings",
  label: "Building footprints on the parcels",
  shortLabel: "Buildings",
  description: "",
  kind: "vector",
  geometry: "polygon",
  required: false,
  multiple: false,
  isTarget: false,
  contextRadiusM: 500,
  fieldRoles: [],
} satisfies PluginSlot;

function source(name: string, geometry: PluginSourceOption["geometry"], kind: PluginSourceOption["kind"] = "vector"): PluginSourceOption {
  return {
    sourceKind: "project_layer",
    sourceId: name,
    name,
    kind,
    geometry,
    featureCount: 10,
    rasterWidth: null,
    rasterHeight: null,
  };
}

test("a slot uses short_label when the manifest has one", () => {
  assert.equal(slotDisplayLabel(slot), "Buildings");
  assert.equal(slotDisplayLabel({ ...slot, shortLabel: "  " }), slot.label);
  assert.equal(slotDisplayLabel({ ...slot, shortLabel: null }), slot.label);
});

test("layer search lists every fitting layer until a character filters it", () => {
  const allowed = sourcesForSlot(slot, [
    source("Parcels", "polygon"),
    source("Roads", "line"),
    source("Canopy", null, "raster"),
    source("County parcels", "polygon"),
  ]);
  assert.deepEqual(
    searchSlotSources(allowed, "").map((item) => item.name),
    ["Parcels", "County parcels"],
  );
  assert.deepEqual(
    searchSlotSources(allowed, "   ").map((item) => item.name),
    ["Parcels", "County parcels"],
  );
  assert.deepEqual(
    searchSlotSources(allowed, "par").map((item) => item.name),
    ["Parcels", "County parcels"],
  );
  assert.deepEqual(
    searchSlotSources(allowed, "county").map((item) => item.name),
    ["County parcels"],
  );
});

test("typeahead arrows wrap and Home and End jump", () => {
  assert.equal(nextTypeaheadIndex(-1, "ArrowDown", 3), 0);
  assert.equal(nextTypeaheadIndex(-1, "ArrowUp", 3), 2);
  assert.equal(nextTypeaheadIndex(2, "ArrowDown", 3), 0);
  assert.equal(nextTypeaheadIndex(0, "ArrowUp", 3), 2);
  assert.equal(nextTypeaheadIndex(1, "Home", 3), 0);
  assert.equal(nextTypeaheadIndex(1, "End", 3), 2);
  assert.equal(nextTypeaheadIndex(0, "ArrowDown", 0), -1);
});

test("roles still to set counts required fields and open category values", () => {
  const roles = [
    { key: "id", required: true, type: "string" },
    { key: "use", required: false, type: "category" },
  ];
  const rows = [{ fieldMap: { id: "", use: "land_use" } }];
  assert.equal(rolesStillToSet(roles, rows, ["use"]), 2);
  assert.equal(rolesStillToSet(roles, [{ fieldMap: { id: "apn", use: "land_use" } }], []), 0);
});

test("slot status follows the form, then the validation report", () => {
  assert.equal(slotIndicator({ hasLayer: false, rolesRemaining: 0, checkStatus: null }), "empty");
  assert.equal(slotIndicator({ hasLayer: true, rolesRemaining: 2, checkStatus: null }), "incomplete");
  assert.equal(slotIndicator({ hasLayer: true, rolesRemaining: 0, checkStatus: null }), "ready");
  assert.equal(slotIndicator({ hasLayer: true, rolesRemaining: 0, checkStatus: "ok" }), "ready");
  assert.equal(slotIndicator({ hasLayer: true, rolesRemaining: 0, checkStatus: "warning" }), "ready");
  assert.equal(slotIndicator({ hasLayer: true, rolesRemaining: 0, checkStatus: "error" }), "error");
  assert.equal(slotIndicator({ hasLayer: false, rolesRemaining: 0, checkStatus: "error" }), "error");
  assert.equal(slotIndicator({ hasLayer: true, rolesRemaining: 1, checkStatus: "warning" }), "incomplete");
});

test("per-slot validation status is read from the check report", () => {
  assert.deepEqual(slotChecksFromReport(null), {});
  assert.deepEqual(
    slotChecksFromReport({
      slots: {
        parcels: { status: "ok", messages: [] },
        buildings: { status: "error", messages: ["looks like parcels"] },
        other: { status: "nope" },
      },
    }),
    {
      parcels: { status: "ok", messages: [] },
      buildings: { status: "error", messages: ["looks like parcels"] },
    },
  );
});
