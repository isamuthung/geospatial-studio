import assert from "node:assert/strict";
import test from "node:test";

import { derivePrefix, proposePrefix } from "./plugin-profiles.ts";

test("prefixes follow the contract and stay unique", () => {
  assert.equal(derivePrefix("Tree Canopy.tif", new Set()), "tree_canopy_tif");
  assert.equal(derivePrefix("123 Elevation", new Set()), "elevation");
  const taken = new Set(["elev", "bldg"]);
  assert.equal(proposePrefix("Elevation", "elev", taken), "elevation");
  assert.notEqual(proposePrefix("Roads", "bldg", taken), "bldg");
});
