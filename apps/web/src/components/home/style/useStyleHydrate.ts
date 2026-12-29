import { useEffect, useState } from "react";

/** Hydrate prefs after mount — never setState in the effect body. */
export function useStyleHydrate(load: () => Promise<void>): {
  tick: number;
  bump: () => void;
} {
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let later = 0;
    void load().then(() => {
      if (cancelled) return;
      later = window.setTimeout(() => {
        if (!cancelled) setTick((n) => n + 1);
      }, 0);
    });
    return () => {
      cancelled = true;
      window.clearTimeout(later);
    };
    // Load once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { tick, bump: () => setTick((n) => n + 1) };
}
