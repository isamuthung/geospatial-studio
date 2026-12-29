/** Web Mercator ground distance helpers for Design scale bars. */

export type ScaleUnits = "miles" | "kilometers" | "meters" | "auto";

/**
 * Meters per pixel at the equator at zoom 0. MapLibre draws the world 512
 * pixels wide at zoom 0, not the 256 of older web maps (156543 m).
 */
const EQUATOR_METERS_PER_PX = 78271.51696;

/** Meters represented by one CSS pixel at a MapLibre lat/zoom. */
export function metersPerPixelAt(lat: number, zoom: number): number {
  const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
  return (
    (EQUATOR_METERS_PER_PX * Math.cos((clampedLat * Math.PI) / 180)) /
    Math.pow(2, zoom)
  );
}

const MI = 1609.344;
const FT = 0.3048;

const NICE_METERS = [
  1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10_000, 20_000, 50_000,
  100_000, 200_000, 500_000, 1_000_000, 2_000_000, 5_000_000,
];

const NICE_MILES = [
  0.1, 0.2, 0.25, 0.5, 1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000,
];

const NICE_FEET = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000];

export type ScaleChoice = {
  /** Ground length of the bar */
  meters: number;
  /** Primary label (e.g. "2 mi") */
  label: string;
  /** Optional secondary (dual) label */
  secondaryLabel?: string;
};

function pickNice(max: number, candidates: number[]): number {
  let best = candidates[0]!;
  for (const c of candidates) {
    if (c <= max * 0.92) best = c;
    else break;
  }
  return best;
}

function formatKm(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)} m`;
  const km = meters / 1000;
  if (km < 10) return `${Number(km.toFixed(km < 1 ? 2 : 1))} km`;
  return `${Math.round(km)} km`;
}

function formatMiles(meters: number): string {
  if (meters < MI * 0.15) {
    const ft = meters / FT;
    const nice = pickNice(ft, NICE_FEET);
    return `${nice} ft`;
  }
  const mi = meters / MI;
  if (mi < 10) return `${Number(mi.toFixed(mi < 1 ? 2 : 1))} mi`;
  return `${Math.round(mi)} mi`;
}

/**
 * Choose a round distance that fills most of `maxWidthPx` at the given map scale.
 * Wider boxes → longer bars + larger distances; narrower → shorter.
 */
export function chooseScaleBar(
  maxWidthPx: number,
  lat: number,
  zoom: number,
  units: ScaleUnits = "auto",
  measurement: "metric" | "imperial" = "imperial",
): ScaleChoice & { widthPx: number; metersPerPx: number } {
  const mpp = metersPerPixelAt(lat, zoom);
  // Use nearly the full frame so resizing the box clearly lengthens/shortens the bar.
  const targetPx = Math.max(24, maxWidthPx * 0.96);
  const maxMeters = Math.max(1, targetPx * mpp);

  let meters: number;
  let label: string;
  let secondaryLabel: string | undefined;

  const resolved: ScaleUnits =
    units === "auto"
      ? measurement === "metric"
        ? "kilometers"
        : "miles"
      : units;

  if (resolved === "kilometers" || resolved === "meters") {
    meters = pickNice(maxMeters, NICE_METERS);
    label = formatKm(meters);
    secondaryLabel = formatMiles(meters);
  } else {
    if (maxMeters < MI * 0.15) {
      const ft = pickNice(maxMeters / FT, NICE_FEET);
      meters = ft * FT;
      label = `${ft} ft`;
    } else {
      const mi = pickNice(maxMeters / MI, NICE_MILES);
      meters = mi * MI;
      label = formatMiles(meters);
    }
    secondaryLabel = formatKm(meters);
  }

  // Prefer filling the box; only shrink when the nice distance is shorter.
  const nicePx = meters / mpp;
  const widthPx = cssWidthPx(
    maxWidthPx,
    nicePx < targetPx * 0.55 ? targetPx : nicePx,
  );
  // If we stretched to fill, recompute the ground label for the drawn length.
  if (widthPx > nicePx * 1.05) {
    const stretchedMeters = widthPx * mpp;
    if (resolved === "kilometers" || resolved === "meters") {
      meters = pickNice(stretchedMeters, NICE_METERS);
      label = formatKm(meters);
      secondaryLabel = formatMiles(meters);
    } else if (stretchedMeters < MI * 0.15) {
      const ft = pickNice(stretchedMeters / FT, NICE_FEET);
      meters = ft * FT;
      label = `${ft} ft`;
      secondaryLabel = formatKm(meters);
    } else {
      const mi = pickNice(stretchedMeters / MI, NICE_MILES);
      meters = mi * MI;
      label = formatMiles(meters);
      secondaryLabel = formatKm(meters);
    }
    return {
      meters,
      label,
      secondaryLabel,
      widthPx: cssWidthPx(maxWidthPx, meters / mpp),
      metersPerPx: mpp,
    };
  }

  return { meters, label, secondaryLabel, widthPx, metersPerPx: mpp };
}

/** Whole pixels. A fractional width serializes as a rounded px string on the
server and as the raw number on the client, which fails hydration. */
function cssWidthPx(maxWidthPx: number, px: number): number {
  const capped = Math.max(16, Math.min(maxWidthPx, px));
  return Math.round(capped);
}

/**
 * Scale bar for a ground distance already measured on the map
 * (two points unprojected across `maxWidthPx`).
 */
export function scaleBarForSpan(
  maxWidthPx: number,
  spanMeters: number,
  measurement: "metric" | "imperial" = "imperial",
): ScaleChoice & { widthPx: number; metersPerPx: number } {
  const mpp = spanMeters / Math.max(1, maxWidthPx);
  const zoom = Math.log2(EQUATOR_METERS_PER_PX / Math.max(mpp, 1e-9));
  return chooseScaleBar(maxWidthPx, 0, zoom, "auto", measurement);
}
