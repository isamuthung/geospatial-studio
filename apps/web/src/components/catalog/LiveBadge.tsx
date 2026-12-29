/** Small red LIVE tag for frequently refreshed catalog sources. */

type Props = {
  className?: string;
  title?: string;
};

export function LiveBadge({
  className = "",
  title = "Live data — refreshes more often than once a day",
}: Props) {
  return (
    <span
      title={title}
      className={`inline-flex h-[10px] items-center justify-center rounded px-0.5 text-[6.5px] leading-none font-bold tracking-wide text-white ${className}`}
      style={{ background: "#dc2626" }}
    >
      <span className="translate-y-px">LIVE</span>
    </span>
  );
}
