/** Shared study-boundary mark — flat-top double hexagon (boundary outline). */

type Props = {
  className?: string;
  title?: string;
};

/**
 * Flat-top hexagons (flat edge on top/bottom), center 12×12.
 * Outer R≈9, inner R≈5.2 — concentric boundary cue, no fill, no plus.
 */
export function StudyBoundaryIcon({
  className = "size-3.5",
  title = "Study boundary",
}: Props) {
  return (
    <span
      title={title}
      aria-label={title}
      className={`inline-flex shrink-0 ${className}`}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        className="size-full"
        aria-hidden
      >
        <path
          d="M21 12L16.5 19.79L7.5 19.79L3 12L7.5 4.21L16.5 4.21Z"
          stroke="currentColor"
          strokeWidth="1.55"
          strokeLinejoin="round"
        />
        <path
          d="M17.2 12L14.6 16.5L9.4 16.5L6.8 12L9.4 7.5L14.6 7.5Z"
          stroke="currentColor"
          strokeWidth="1.45"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}
