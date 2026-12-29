import { formatLastRefreshed } from "@/lib/live-refresh-label";

type Props = {
  at?: string | null;
  className?: string;
};

/** Small “Last refreshed …” line beside the LIVE badge. */
export function LiveRefreshCaption({ at, className = "" }: Props) {
  const label = formatLastRefreshed(at);
  if (!label) return null;
  return (
    <span
      className={`text-[9px] font-medium tracking-wide text-zinc-500 ${className}`.trim()}
    >
      Last refreshed {label}
    </span>
  );
}