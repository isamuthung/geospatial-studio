import assert from "node:assert/strict";
import test from "node:test";

import {
  fieldNameMatches,
  fieldsMatchingPattern,
  formatCardValue,
  resolveCardTemplate,
} from "./feature-card-template.ts";

const props = {
  parcel_id: "APN-1",
  hazard_class: "High",
  canopy_fraction: 0.42,
  elevation_pctile: 88,
  canopy_pctile: 12,
  slope_index: -0.4,
  aspect_index: 0.2,
  reason_1: "slope|wind",
};

test("a name pattern selects every percentile column", () => {
  assert.equal(fieldNameMatches("elevation_pctile", "*_pctile"), true);
  assert.equal(fieldNameMatches("pctile_start", "*_pctile"), false);
  assert.deepEqual(
    fieldsMatchingPattern(Object.keys(props), "*_pctile"),
    ["elevation_pctile", "canopy_pctile"],
  );
});

test("a parcel card formats the header, percent, units, bars, and placeholders", () => {
  const view = resolveCardTemplate(
    {
      headerField: "parcel_id",
      subheaderField: "hazard_class",
      blocks: [
        {
          id: "f",
          type: "fields",
          items: [
            { field: "canopy_fraction", label: "Canopy", format: "percent", decimals: 0 },
            { field: "canopy_m", format: "number", decimals: 1, units: "m" },
          ],
        },
        {
          id: "p",
          type: "bars",
          scale: "fixed",
          min: 0,
          max: 100,
          items: [{ pattern: "*_pctile", format: "number", decimals: 0 }],
        },
        {
          id: "s",
          type: "bars",
          scale: "symmetric",
          items: [{ field: "slope_index" }, { field: "aspect_index" }],
        },
        { id: "t", type: "text", text: "Class {hazard_class}. Id {missing}." },
        { id: "l", type: "list", field: "reason_1", delimiter: "|" },
      ],
    },
    { ...props, canopy_m: 12.34 },
  );
  assert.ok(view);
  assert.equal(view?.title, "APN-1");
  assert.equal(view?.subheader, "High");
  const fields = view?.blocks[0];
  assert.equal(fields?.type, "fields");
  if (fields?.type === "fields") {
    assert.equal(fields.rows[0]?.text, "42%");
    assert.equal(fields.rows[1]?.text, "12.3 m");
  }
  const bars = view?.blocks[1];
  assert.equal(bars?.type, "bars");
  if (bars?.type === "bars") {
    assert.deepEqual(
      bars.rows.map((row) => row.key),
      ["elevation_pctile", "canopy_pctile"],
    );
    assert.equal(bars.rows[0]?.width, 0.88);
    assert.equal(bars.rows[0]?.text, "88");
  }
  const shap = view?.blocks[2];
  if (shap?.type === "bars") {
    assert.ok((shap.rows[0]?.start ?? 1) < 0.5);
    assert.equal(shap.rows[1]?.start, 0.5);
  }
  const text = view?.blocks[3];
  if (text?.type === "text") assert.equal(text.text, "Class High. Id —.");
  const list = view?.blocks[4];
  if (list?.type === "list") assert.deepEqual(list.items, ["slope", "wind"]);
});

test("number units stay beside the formatted value", () => {
  assert.equal(formatCardValue(12.3, { format: "number", decimals: 1, units: "m" }), "12.3 m");
});

test("an empty template keeps the default card", () => {
  assert.equal(resolveCardTemplate({ blocks: [] }, props), null);
});
