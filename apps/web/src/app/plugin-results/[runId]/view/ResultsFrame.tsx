"use client";

import { useEffect, useRef, useState } from "react";

type Props = {
  src: string;
  sandbox: string;
};

/**
 * The results site builds its map as soon as its script runs. MapLibre 4.7
 * records the container size then and discards the first resize notice, so a
 * frame that is still the browser's default box leaves a sliver of the world
 * and never fits the study area. The site loads only after this frame has a
 * real box.
 */
export function ResultsFrame({ src, sandbox }: Props) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [live, setLive] = useState<string | null>(null);

  useEffect(() => {
    const frame = ref.current;
    if (!frame) return;
    let cancelled = false;
    let timer = 0;
    let tries = 0;
    const arm = () => {
      if (cancelled) return;
      tries += 1;
      const ready = frame.clientWidth > 64 && frame.clientHeight > 64;
      if (ready || tries > 30) {
        setLive(src);
        return;
      }
      timer = window.setTimeout(arm, 0);
    };
    timer = window.setTimeout(arm, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [src]);

  return (
    <iframe
      ref={ref}
      title="Results map"
      sandbox={sandbox}
      referrerPolicy="no-referrer"
      src={live ?? undefined}
      style={{ display: "block", width: "100%", height: "100%", border: 0 }}
    />
  );
}
