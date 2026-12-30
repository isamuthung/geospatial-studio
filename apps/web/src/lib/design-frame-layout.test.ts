import assert from "node:assert/strict";
import test from "node:test";

import { layoutFrameBlocks } from "./design-frame-layout.ts";
import type { DesignBlock } from "./design-document.ts";
import {
  collapseLegendSwatches,
  legendFromRasterPalette,
  buildMapLegendEntry,
} from "./map-legend.ts";
import type { LayerStyleSpec } from "./symbology-schema.ts";

const pageW = 1056;
const pageH = 816;

function frame(): DesignBlock[] {
  return [
    {
      id: "title",
      type: "text",
      role: "title",
      content: "Local Responsibility Area Fire Hazard Severity Zones",
      frame: { x: 48, y: 24, width: 960, height: 56 },
      fontFamily: "editorial",
      fontSize: 42,
    },
    {
      id: "sub",
      type: "text",
      role: "subheading",
      content: "La Cañada Flintridge",
      frame: { x: 48, y: 80, width: 960, height: 36 },
      fontFamily: "editorial",
      fontSize: 16,
    },
    {
      id: "map",
      type: "map-embed",
      mapBlockId: "m",
      frame: { x: 48, y: 128, width: 700, height: 580 },
    },
    {
      id: "legend",
      type: "map-chrome",
      chrome: "legend",
      mapBlockId: "m",
      frame: { x: 768, y: 128, width: 80, height: 100 },
      chromeOptions: { contentSize: 11 },
    },
    {
      id: "scale",
      type: "map-chrome",
      chrome: "scale-bar",
      mapBlockId: "m",
      frame: { x: 48, y: 728, width: 220, height: 40 },
    },
    {
      id: "credits",
      type: "map-chrome",
      chrome: "credits",
      mapBlockId: "m",
      frame: { x: 288, y: 734, width: 720, height: 28 },
      chromeOptions: { fontFamily: "editorial", fontSize: 8, text: "Source: USGS." },
    },
  ];
}

test("a long frame title stays above the subtitle", () => {
  const laid = layoutFrameBlocks(frame(), pageW, pageH);
  const title = laid.find((block) => block.id === "title");
  const sub = laid.find((block) => block.id === "sub");
  assert.ok(title && sub);
  assert.equal(title.type === "text" && title.fontFamily, "sans");
  assert.equal(title.type === "text" && title.fontSize, 24);
  assert.equal(sub.type === "text" && sub.fontSize, 13);
  assert.ok(title.frame.y + title.frame.height <= sub.frame.y);
  assert.ok(title.frame.height > 32);
});

test("the map sits beside a legend that is large enough to read", () => {
  const laid = layoutFrameBlocks(frame(), pageW, pageH);
  const map = laid.find((block) => block.id === "map");
  const legend = laid.find((block) => block.id === "legend");
  const credits = laid.find((block) => block.id === "credits");
  assert.ok(map && legend && credits && legend.type === "map-chrome" && credits.type === "map-chrome");
  assert.ok(legend.frame.width >= 180);
  assert.ok(legend.frame.height >= 100);
  assert.ok(map.frame.x + map.frame.width <= legend.frame.x);
  assert.equal(legend.chromeOptions?.contentSize, 13);
  assert.equal(credits.chromeOptions?.fontFamily, "sans");
  assert.ok(Number(credits.chromeOptions?.fontSize) >= 8);
  assert.ok(map.frame.y + map.frame.height <= credits.frame.y);
});

test("categorical legends collapse repeated class names and similar colors", () => {
  const style = {
    mode: "categorical",
    geometry: "fill",
    simple: {
      fillColor: "#d4d4d8",
      fillOpacity: 0.8,
      strokeColor: "#1a1a1a",
      strokeWidth: 0.4,
      strokeOpacity: 1,
      strokeEnabled: true,
      radius: 6,
    },
    categorical: {
      field: "CLASS",
      assignment: "custom",
      colors: {
        A: "#8aa0a8",
        B: "#8aa0a8",
        C: "#e6a23c",
        S1710: "#777777",
        S1720: "#777777",
      },
      defaultColor: "#d4d4d8",
      legendLabels: {
        A: "Non-WUI",
        B: "Non-WUI",
        C: "Intermix",
        S1710: "Walkway",
        S1720: "Stairway",
      },
    },
  } as LayerStyleSpec;
  const entry = buildMapLegendEntry({
    layerId: "silvis",
    layerTitle: "SILVIS",
    style,
    features: [],
  });
  assert.ok(entry && entry.kind === "list");
  if (entry?.kind !== "list") return;
  const labels = entry.items.map((item) => item.label);
  assert.deepEqual(labels.filter((label) => label === "Non-WUI").length, 1);
  assert.ok(labels.some((label) => label.includes("Walkway") && label.includes("Stairway")));
  assert.equal(collapseLegendSwatches([{ color: "#111111", label: "Primary" }]).length, 1);
});

test("NLCD codes and continuous rasters get readable legends", () => {
  const land = legendFromRasterPalette({
    layerId: "nlcd",
    layerTitle: "Annual NLCD Land Cover 2025",
    palette: [
      { value: "22", color: "#d99282" },
      { value: "52", color: "#ccb879" },
      { value: "42", color: "#1c5f2c" },
    ],
  });
  assert.ok(land && land.kind === "list");
  if (land?.kind === "list") {
    assert.deepEqual(
      land.items.map((item) => item.label),
      ["Developed, Low Intensity", "Shrub/Scrub", "Evergreen Forest"],
    );
  }
  const elev = legendFromRasterPalette({
    layerId: "dem",
    layerTitle: "USGS 3DEP Elevation",
    palette: [
      { value: "316", color: "#2c6e49" },
      { value: "1037", color: "#f5f5f0" },
    ],
  });
  assert.ok(elev && elev.kind === "gradient");
  if (elev?.kind === "gradient") {
    assert.match(elev.labels[0] || "", /ft/);
    assert.match(elev.labels[0] || "", /m\)/);
    assert.ok(!elev.labels.includes("Low"));
  }
  const canopy = legendFromRasterPalette({
    layerId: "canopy",
    layerTitle: "NLCD Tree Canopy Cover 2025",
    palette: Array.from({ length: 20 }, (_, i) => ({
      value: String(i * 4),
      color: "#228833",
    })),
  });
  assert.ok(canopy && canopy.kind === "gradient");
  if (canopy?.kind === "gradient") {
    assert.deepEqual(canopy.labels, ["0%", "50%", "100%"]);
  }
});

test("a long legend runs beside the footer and the source note stays under the map", () => {
  const frame = { x: 0, y: 0, width: 200, height: 540 };
  const blocks = [
    { id: "m", type: "map-embed", frame },
    { id: "l", type: "map-chrome", chrome: "legend", frame },
    { id: "s", type: "map-chrome", chrome: "scale-bar", frame },
    { id: "c", type: "map-chrome", chrome: "credits", frame },
  ] as unknown as DesignBlock[];
  const at = (height: number) =>
    Object.fromEntries(
      layoutFrameBlocks(
        blocks.map((b) => (b.id === "l" ? { ...b, frame: { ...frame, height } } : b)),
        960,
        720,
      ).map((b) => [b.id, b.frame]),
    );
  const long = at(640);
  assert.equal(long.l!.height, 640);
  assert.ok(long.l!.y + long.l!.height <= 720);
  assert.ok(long.c!.x + long.c!.width <= long.l!.x);
  const short = at(300);
  assert.equal(short.l!.height, 300);
  assert.equal(short.c!.x + short.c!.width, 912);
});
