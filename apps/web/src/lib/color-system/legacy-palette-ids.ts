/** Old pastel / food-named ids → continuous ramp catalog. */
export const LEGACY_PALETTE_IDS: Record<string, string> = {
  "seq-cherry-bloom": "ramp-rdpu",
  "seq-flamingo-heat": "ramp-orrd",
  "seq-harvest": "ramp-ylorrd",
  "seq-citron-grove": "ramp-ylgn",
  "seq-pistachio": "ramp-greens",
  "seq-sage-coast": "ramp-bugn",
  "seq-peacock": "ramp-blues",
  "seq-cobalt-depth": "ramp-blues",
  "seq-wisteria": "ramp-purples",
  "seq-amethyst": "ramp-bupu",
  "seq-earth": "ramp-greys",
  "cat-spectrum": "ramp-spectral",
  "cat-warm-harvest": "ramp-ylorrd",
  "cat-cool-canopy": "ramp-ylgnbu",
  "cat-berry": "ramp-purd",
  "cat-earth-sky": "ramp-brbg",
};

export function canonicalPaletteId(id: string | null | undefined): string | undefined {
  if (!id) return undefined;
  return LEGACY_PALETTE_IDS[id] || id;
}
