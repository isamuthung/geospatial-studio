import assert from "node:assert/strict";
import test from "node:test";

import { pluginsEnabledFromAvailability } from "./plugins-enabled.ts";

test("the plug-in switch is true only when the API says enabled", () => {
  assert.equal(pluginsEnabledFromAvailability({ enabled: true }), true);
  assert.equal(pluginsEnabledFromAvailability({ enabled: false }), false);
  assert.equal(pluginsEnabledFromAvailability({ enabled: "true" }), false);
  assert.equal(pluginsEnabledFromAvailability(null), false);
  assert.equal(pluginsEnabledFromAvailability({}), false);
});
