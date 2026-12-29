import assert from "node:assert/strict";
import test from "node:test";

import {
  frameCreditsText,
  frameLayerSourceLine,
  isBasemapCredit,
} from "./design-frame-source.ts";

test("a layer citation becomes the Frame source line", () => {
  assert.equal(
    frameLayerSourceLine({
      citation_publisher: "USGS",
      citation_year: null,
      citation_title:
        "USGS 3DEP 1/3 Arc-Second Digital Elevation Model (Los Angeles County clip)",
      citation_url: "https://apps.nationalmap.gov/downloader/",
    }),
    "Source: USGS. USGS 3DEP 1/3 Arc-Second Digital Elevation Model (Los Angeles County clip). https://apps.nationalmap.gov/downloader/",
  );
  assert.equal(
    frameLayerSourceLine({
      citation_publisher: "MRLC",
      citation_year: 2025,
      citation_title: "NLCD Tree Canopy Cover 2025 (Los Angeles County clip)",
      citation_url: "https://www.mrlc.gov/data",
    }),
    "Source: MRLC (2025). NLCD Tree Canopy Cover 2025 (Los Angeles County clip). https://www.mrlc.gov/data",
  );
});

test("an authored source stays, and the basemap credit does not", () => {
  const citation = "Source: CAL FIRE / OSFM (2024). State Responsibility Area.";
  assert.equal(isBasemapCredit("© OpenFreeMap · © OpenStreetMap"), true);
  assert.equal(isBasemapCredit(citation), false);
  assert.equal(
    frameCreditsText("© OpenFreeMap · © OpenStreetMap", [citation]),
    citation,
  );
  assert.equal(
    frameCreditsText(citation, ["Source: USGS. Elevation."]),
    citation,
  );
});
