/** Cartographic north-arrow glyphs — fine, distinct, print-friendly. */

import type { ReactNode } from "react";

type Props = {
  variant?: string;
  className?: string;
  size?: number;
};

/**
 * Classic — half-filled spear (GIS layout staple).
 * Spear — thin shaft + solid head (subtle / OS guidance).
 * Rose — clean 4-point rose, fine strokes.
 * Fine — hairline chevron + serif N.
 *
 * Legacy: compass→rose, ornate→classic, minimal→fine.
 */
export function NorthArrowGlyph({
  variant = "classic",
  className,
  size,
}: Props) {
  const raw = variant || "classic";
  const v =
    raw === "compass"
      ? "rose"
      : raw === "ornate"
        ? "classic"
        : raw === "minimal"
          ? "fine"
          : raw;

  return (
    <div
      className={`flex h-full w-full flex-col items-center justify-center ${className || ""}`}
      style={size ? { height: size, width: Math.round(size * 0.7) } : undefined}
    >
      {v === "rose" ? (
        <Rose />
      ) : v === "spear" ? (
        <Spear />
      ) : v === "fine" ? (
        <Fine />
      ) : (
        <Classic />
      )}
    </div>
  );
}

function SvgShell({
  children,
  viewBox = "0 0 40 56",
}: {
  children: ReactNode;
  viewBox?: string;
}) {
  return (
    <svg
      viewBox={viewBox}
      className="h-full w-auto max-w-full drop-shadow-[0_0.5px_0_rgba(255,255,255,0.85)]"
      aria-hidden
      overflow="visible"
    >
      {children}
    </svg>
  );
}

function NMark({
  x = 20,
  y = 7,
  size = 7.5,
}: {
  x?: number;
  y?: number;
  size?: number;
}) {
  return (
    <text
      x={x}
      y={y}
      textAnchor="middle"
      fontSize={size}
      fontFamily="Georgia, 'Times New Roman', Times, serif"
      fontWeight="600"
      fill="#18181b"
    >
      N
    </text>
  );
}

/** Half black / half white diamond — crisp cartographic classic. */
function Classic() {
  return (
    <SvgShell>
      <path
        d="M20 52 L12.5 30 L20 33 L27.5 30 Z"
        fill="#fafafa"
        stroke="#18181b"
        strokeWidth="1"
        strokeLinejoin="round"
      />
      <path
        d="M20 8 L27.5 30 L20 33 L12.5 30 Z"
        fill="#18181b"
        stroke="#18181b"
        strokeWidth="1"
        strokeLinejoin="round"
      />
      <NMark />
    </SvgShell>
  );
}

/** Thin shaft + tapered head — low ink, high clarity. */
function Spear() {
  return (
    <SvgShell>
      <line
        x1="20"
        y1="13"
        x2="20"
        y2="52"
        stroke="#18181b"
        strokeWidth="1.15"
        strokeLinecap="round"
      />
      <path
        d="M20 6.5 L27 20.5 L20 17.8 L13 20.5 Z"
        fill="#18181b"
        strokeLinejoin="round"
      />
      <circle cx="20" cy="31" r="1.35" fill="#fafafa" stroke="#18181b" strokeWidth="0.75" />
      <NMark y={6} size={7} />
    </SvgShell>
  );
}

/** Restrained 4-point rose — not bulky. */
function Rose() {
  return (
    <SvgShell viewBox="0 0 40 56">
      <g transform="translate(0 2)">
        <path d="M20 12 L21.8 27 L20 25.6 L18.2 27 Z" fill="#18181b" />
        <path
          d="M20 44 L18.2 29 L20 30.4 L21.8 29 Z"
          fill="#fafafa"
          stroke="#18181b"
          strokeWidth="0.8"
          strokeLinejoin="round"
        />
        <path
          d="M8 28 L20 26.2 L18.6 28 L20 29.8 Z"
          fill="#fafafa"
          stroke="#18181b"
          strokeWidth="0.8"
          strokeLinejoin="round"
        />
        <path
          d="M32 28 L20 26.2 L21.4 28 L20 29.8 Z"
          fill="#fafafa"
          stroke="#18181b"
          strokeWidth="0.8"
          strokeLinejoin="round"
        />
        <path d="M20 28 L28.5 18.5 L21.2 26.6 Z" fill="#52525b" opacity="0.5" />
        <path d="M20 28 L28.5 37.5 L21.2 29.4 Z" fill="#a1a1aa" opacity="0.4" />
        <path d="M20 28 L11.5 18.5 L18.8 26.6 Z" fill="#a1a1aa" opacity="0.4" />
        <path d="M20 28 L11.5 37.5 L18.8 29.4 Z" fill="#52525b" opacity="0.5" />
        <circle cx="20" cy="28" r="2" fill="#fafafa" stroke="#18181b" strokeWidth="0.85" />
      </g>
      <NMark y={10} size={7} />
    </SvgShell>
  );
}

/** Hairline chevron — lightest presence. */
function Fine() {
  return (
    <SvgShell>
      <path
        d="M20 14 L20 50"
        fill="none"
        stroke="#18181b"
        strokeWidth="0.95"
        strokeLinecap="round"
      />
      <path
        d="M13.5 22 L20 10 L26.5 22"
        fill="none"
        stroke="#18181b"
        strokeWidth="1.35"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <NMark y={8} size={7} />
    </SvgShell>
  );
}
