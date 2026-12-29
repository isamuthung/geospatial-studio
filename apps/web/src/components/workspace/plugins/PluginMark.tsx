"use client";

import { Puzzle } from "lucide-react";

import { sanitizePluginAccent, sanitizePluginPng, sanitizePluginSvg } from "@/lib/plugin-icon";
import type { PluginIcon } from "@/lib/plugins";

type Props = {
  icon?: PluginIcon | null;
  className?: string;
};

/** Manifest icon, cropped to a circle, or the generic puzzle mark when the plug-in has none. */
export function PluginMark({ icon, className }: Props) {
  const svg = sanitizePluginSvg(icon?.svg);
  const png = sanitizePluginPng(icon?.pngBase64);
  const frame = `plugin-icon inline-flex size-7 shrink-0 items-center justify-center ${className || ""}`;
  if (svg) {
    return <span className={frame} aria-hidden="true" dangerouslySetInnerHTML={{ __html: svg }} />;
  }
  if (png) {
    return <img src={`data:image/png;base64,${png}`} alt="" className={`${frame} object-cover`} />;
  }
  return (
    <span className={`${frame} text-zinc-700`}>
      <Puzzle className="size-3.5" strokeWidth={1.75} />
    </span>
  );
}

export function pluginAccentStyle(icon?: PluginIcon | null): { borderTop: string } | undefined {
  const accent = sanitizePluginAccent(icon?.accent);
  return accent ? { borderTop: `2px solid ${accent}` } : undefined;
}
