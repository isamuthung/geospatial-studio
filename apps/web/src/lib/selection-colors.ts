/**
 * Map feature selection — bright light-blue fill + slightly darker blue
 * ring, same size as the underlying point (not a larger “bullseye”).
 */
export const SELECTION = {
  /** Inner point fill */
  pointFill: "#7dd3fc",
  /** Darker blue ring so selected points read without a data outline */
  pointStroke: "#0284c7",
  /** Unused halo (kept for API compat; highlight paints opacity 0) */
  pointHalo: "#ffffff",
  /** Matches default simple point radius */
  pointRadius: 5,
  pointHaloRadius: 5,
  /** Thin ring */
  pointStrokeWidth: 1.25,
  /** Soft fill wash over selected polygons */
  polygonFill: "#7dd3fc",
  polygonFillOpacity: 0.32,
  /** Inner outline */
  polygonStroke: "#0284c7",
  /** Outer casing so dark fills still show a ring */
  polygonStrokeOuter: "#ffffff",
  polygonLineWidth: 1.75,
  polygonLineOuterWidth: 4,
  /** Legacy aliases (circle paint) */
  pointLine: "#7dd3fc",
  pointLineStrong: "#0284c7",
  dimOpacity: 0.35,
} as const;
