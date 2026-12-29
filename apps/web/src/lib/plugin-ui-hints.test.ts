import assert from "node:assert/strict";
import test from "node:test";

import { sanitizePluginAccent, sanitizePluginSvg } from "./plugin-icon.ts";
import {
  layoutPluginForm,
  matchingPresetId,
  parameterShown,
  presetParameters,
  widgetFor,
  type UiTabHint,
} from "./plugin-ui-hints.ts";
import type { PluginCatalogItem, PluginParameter } from "./plugins.ts";

const slots = [
  { key: "parcels", label: "Parcels to profile", shortLabel: "Parcels", required: true },
  { key: "buildings", label: "Buildings", shortLabel: "Buildings", required: false },
];
const parameters = [
  { key: "mode", group: "Neighborhoods" },
  { key: "units", group: "Neighborhoods" },
  { key: "canopy", group: "buildings" },
  { key: "orphan", group: null },
];

function tabKeys(tabs: ReturnType<typeof layoutPluginForm>): string[] {
  return (tabs || []).map((tab) => tab.id);
}

test("a fully placed manifest has no More tab", () => {
  const tabs: UiTabHint[] = [
    { id: "inputs", label: "Inputs", columns: 1, content: [{ slots: "required" }, { slots: "optional" }] },
    { id: "neighborhoods", label: "Neighborhoods", content: [{ parameters: ["mode", "units"] }] },
    { id: "attributes", label: "Attributes", content: [{ groups: ["buildings"] }] },
    { id: "output", label: "Output", content: [{ parameters: ["orphan"] }] },
  ];
  const laid = layoutPluginForm(slots, parameters, tabs);
  assert.deepEqual(tabKeys(laid), ["inputs", "neighborhoods", "attributes", "output"]);
  const attributes = laid?.find((tab) => tab.id === "attributes");
  assert.equal(attributes?.blocks[0].type, "section");
  if (attributes?.blocks[0].type === "section") assert.equal(attributes.blocks[0].title, "Buildings");
});

test("explicit parameter lists win over a group, and leftovers land on More", () => {
  const tabs: UiTabHint[] = [
    { id: "inputs", label: "Inputs", content: [{ slots: ["parcels"] }] },
    { id: "attributes", label: "Attributes", content: [{ groups: ["buildings", "Neighborhoods"] }] },
    { id: "output", label: "Output", content: [{ parameters: ["mode"] }] },
  ];
  const laid = layoutPluginForm(slots, parameters, tabs);
  assert.deepEqual(tabKeys(laid), ["inputs", "attributes", "output", "__more"]);
  const more = laid?.find((tab) => tab.id === "__more");
  const texts = JSON.stringify(more);
  assert.match(texts, /buildings/);
  assert.match(texts, /orphan/);
  assert.doesNotMatch(texts, /"mode"/);
});

test("unknown widgets and mismatched types use the default control", () => {
  const enumeration = { type: "enum", min: null, max: null } as PluginParameter;
  const flag = { type: "boolean", min: null, max: null } as PluginParameter;
  const bounded = { type: "number", min: 0, max: 10 } as PluginParameter;
  assert.equal(widgetFor(enumeration, "radio"), "radio");
  assert.equal(widgetFor(enumeration, "slider"), "select");
  assert.equal(widgetFor(enumeration, "nope"), "select");
  assert.equal(widgetFor(flag, "toggle"), "toggle");
  assert.equal(widgetFor(flag, undefined), "checkbox");
  assert.equal(widgetFor(bounded, "slider"), "slider");
  assert.equal(widgetFor({ ...bounded, min: null }, "slider"), "number");
});

test("a preset replaces every parameter, and an empty preset is the defaults", () => {
  const plugin = {
    manifest: {
      inputs: [],
      outputs: [],
      parameters: [
        { key: "percentiles", label: "Percentiles", type: "boolean", default: true, options: null, help: null, min: null, max: null, group: null, dependsOn: null },
        { key: "units", label: "Units", type: "enum_list", default: ["hex"], options: ["hex", "areas"], help: null, min: null, max: null, group: null, dependsOn: null },
      ],
      icon: null,
      ui: null,
    },
  } as PluginCatalogItem;
  const standard = presetParameters(plugin, { id: "standard", label: "Standard", parameters: {} });
  assert.equal(standard.percentiles, true);
  const quick = presetParameters(plugin, { id: "quick", label: "Quick", parameters: { percentiles: false, units: ["hex"] } });
  assert.equal(quick.percentiles, false);
  const config = { slots: {}, parameters: quick };
  assert.equal(matchingPresetId(plugin, config, [
    { id: "standard", label: "Standard", parameters: {} },
    { id: "quick", label: "Quick", parameters: { percentiles: false } },
  ]), "quick");
});

function param(partial: Partial<PluginParameter> & { key: string }): PluginParameter {
  return {
    label: partial.key,
    type: "boolean",
    default: false,
    options: null,
    help: null,
    min: null,
    max: null,
    group: null,
    dependsOn: null,
    ...partial,
  };
}

test("visible_when hides a parameter until every condition holds", () => {
  const rows = [
    param({ key: "neighborhoods", type: "boolean", default: false }),
    param({
      key: "units",
      type: "enum_list",
      default: ["hex"],
      options: ["hex", "areas"],
      visibleWhen: [{ param: "neighborhoods", equals: true }],
    }),
    param({
      key: "size",
      type: "enum",
      default: 8,
      options: [7, 8, 9],
      visibleWhen: [
        { param: "neighborhoods", equals: true },
        { param: "units", includes: "hex" },
      ],
    }),
  ];
  const open = () => true;
  assert.equal(parameterShown(rows[2], rows, { neighborhoods: false, units: ["hex"], size: 8 }, open), false);
  assert.equal(parameterShown(rows[1], rows, { neighborhoods: true, units: ["areas"] }, open), true);
  assert.equal(parameterShown(rows[2], rows, { neighborhoods: true, units: ["areas"] }, open), false);
  assert.equal(parameterShown(rows[2], rows, { neighborhoods: true, units: ["hex"] }, open), true);
});

test("a presets item is placed once, and card_toggle is only for booleans", () => {
  const tabs: UiTabHint[] = [
    { id: "advanced", label: "Advanced", content: [{ presets: true }, { parameters: ["orphan"] }] },
    { id: "later", label: "Later", content: [{ presets: true }] },
  ];
  const laid = layoutPluginForm(slots, parameters, tabs);
  assert.equal(laid?.[0].blocks[0].type, "presets");
  assert.equal(laid?.some((tab) => tab.id === "later"), false);
  const flag = param({ key: "flag", type: "boolean" });
  const size = param({ key: "size", type: "integer" });
  assert.equal(widgetFor(flag, "card_toggle"), "card_toggle");
  assert.equal(widgetFor(size, "card_toggle"), "number");
});

test("an icon svg may reference its own gradient and nothing outside", () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path fill="url(#flame)" d="M0 0"/></svg>';
  assert.equal(sanitizePluginSvg(svg), svg);
  assert.equal(sanitizePluginSvg('<svg><script>alert(1)</script></svg>'), null);
  assert.equal(sanitizePluginSvg('<svg href="https://evil.test"></svg>'), null);
  assert.equal(sanitizePluginAccent("#E4572E"), "#E4572E");
  assert.equal(sanitizePluginAccent("red"), null);
});
