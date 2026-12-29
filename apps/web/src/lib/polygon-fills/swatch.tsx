import type { FillPattern, PlatformPolygonFill } from "@/lib/polygon-fills/catalog";

function patternNode(id: string, pattern: FillPattern, color: string) {
  const ink = color;
  if (pattern === "hatch") {
    return (
      <pattern id={id} width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <line x1="0" y1="0" x2="0" y2="4" stroke={ink} strokeWidth="1.05" />
      </pattern>
    );
  }
  if (pattern === "hatch-horizontal") {
    return (
      <pattern id={id} width="4" height="3.5" patternUnits="userSpaceOnUse">
        <line x1="0" y1="0.7" x2="4" y2="0.7" stroke={ink} strokeWidth="1.05" />
      </pattern>
    );
  }
  if (pattern === "crosshatch") {
    return (
      <pattern id={id} width="5" height="5" patternUnits="userSpaceOnUse">
        <path d="M0 0 L5 5 M5 0 L0 5" stroke={ink} strokeWidth="0.9" />
      </pattern>
    );
  }
  if (pattern === "dots") {
    return (
      <pattern id={id} width="5.5" height="5.5" patternUnits="userSpaceOnUse">
        <circle cx="1.6" cy="1.6" r="0.95" fill={ink} />
      </pattern>
    );
  }
  if (pattern === "dots-dense") {
    return (
      <pattern id={id} width="3.6" height="3.6" patternUnits="userSpaceOnUse">
        <circle cx="1.1" cy="1.1" r="0.8" fill={ink} />
      </pattern>
    );
  }
  if (pattern === "stipple") {
    return (
      <pattern id={id} width="7" height="7" patternUnits="userSpaceOnUse">
        <circle cx="1.4" cy="1.4" r="0.55" fill={ink} />
        <circle cx="4.8" cy="3.2" r="0.45" fill={ink} />
        <circle cx="2.8" cy="5.6" r="0.4" fill={ink} />
      </pattern>
    );
  }
  if (pattern === "stripes") {
    return (
      <pattern id={id} width="5" height="5" patternUnits="userSpaceOnUse">
        <rect width="2.2" height="5" fill={ink} />
      </pattern>
    );
  }
  if (pattern === "waves") {
    return (
      <pattern id={id} width="8" height="4" patternUnits="userSpaceOnUse">
        <path
          d="M0 2 Q2 0.4 4 2 T8 2"
          fill="none"
          stroke={ink}
          strokeWidth="1"
        />
      </pattern>
    );
  }
  return null;
}

/** Flat-top regular hexagon (flat edge on top and bottom), centered. */
function hexagonPoints(cx: number, cy: number, r: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 6; i++) {
    const a = ((60 * i) * Math.PI) / 180;
    pts.push(`${cx + r * Math.cos(a)},${cy + r * Math.sin(a)}`);
  }
  return pts.join(" ");
}

function hexFill(
  patterned: boolean,
  outline: boolean,
  ink: string,
  pid: string,
): string {
  if (outline) return "#fff";
  if (patterned) return `url(#${pid})`;
  return ink;
}

export function PolygonSwatch({
  fill,
  color,
  size = 22,
}: {
  fill: PlatformPolygonFill;
  color?: string;
  size?: number;
}) {
  const ink = color || fill.fill;
  const stroke = fill.stroke || "#a1a1aa";
  const pid = `pf-${fill.id}-${size}`;
  const patterned =
    fill.pattern !== "solid" &&
    fill.pattern !== "outline" &&
    fill.pattern !== "dashed-outline";
  const outline =
    fill.pattern === "outline" || fill.pattern === "dashed-outline";
  const cx = size / 2;
  const cy = size / 2;
  const r = size / 2 - 1.2;
  const pts = hexagonPoints(cx, cy, r);

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      className="shrink-0"
    >
      <defs>{patterned ? patternNode(pid, fill.pattern, ink) : null}</defs>
      {patterned ? <polygon points={pts} fill="#fff" /> : null}
      <polygon
        points={pts}
        fill={hexFill(patterned, outline, ink, pid)}
        stroke={stroke}
        strokeWidth={ink.toLowerCase() === "#ffffff" || outline ? 1.4 : 0.9}
        strokeDasharray={fill.pattern === "dashed-outline" ? "3 2" : undefined}
      />
    </svg>
  );
}

export function PolygonPreviewMap({
  fill,
  color,
  compact = false,
}: {
  fill: PlatformPolygonFill;
  color?: string;
  compact?: boolean;
}) {
  const ink = color || fill.fill;
  const stroke = fill.stroke || "#71717a";
  const pid = `pf-preview-${fill.id}`;
  const patterned =
    fill.pattern !== "solid" &&
    fill.pattern !== "outline" &&
    fill.pattern !== "dashed-outline";
  const outline =
    fill.pattern === "outline" || fill.pattern === "dashed-outline";
  const pts = hexagonPoints(100, 100, 78);

  return (
    <svg
      viewBox="0 0 200 200"
      className={`${compact ? "h-36" : "h-44"} w-full rounded-lg border border-zinc-200 bg-white`}
    >
      <defs>{patterned ? patternNode(pid, fill.pattern, ink) : null}</defs>
      {patterned ? <polygon points={pts} fill="#fff" /> : null}
      <polygon
        points={pts}
        fill={hexFill(patterned, outline, ink, pid)}
        stroke={stroke}
        strokeWidth="2.4"
        strokeDasharray={fill.pattern === "dashed-outline" ? "6 4" : undefined}
      />
    </svg>
  );
}
