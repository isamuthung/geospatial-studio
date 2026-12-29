/**
 * Platform named color library — exact swatch names and hex codes.
 * Other palette templates and chart/symbology defaults build from these.
 */

export type NamedColorId =
  | "radicchio"
  | "cherry-blossom"
  | "flamingo"
  | "tomato"
  | "tangerine"
  | "pumpkin"
  | "mango"
  | "banana"
  | "citron"
  | "avocado"
  | "pistachio"
  | "basil"
  | "sage"
  | "eucalyptus"
  | "peacock"
  | "cobalt"
  | "lavender"
  | "blueberry"
  | "wisteria"
  | "amethyst"
  | "grape"
  | "cocoa"
  | "graphite"
  | "birch";

export type NamedColor = {
  id: NamedColorId;
  name: string;
  hex: string;
};

/** Canonical library — keep names and hexes exactly as specified. */
export const NAMED_COLORS: readonly NamedColor[] = [
  { id: "radicchio", name: "Radicchio", hex: "#C05476" },
  { id: "cherry-blossom", name: "Cherry Blossom", hex: "#d85675" },
  { id: "flamingo", name: "Flamingo", hex: "#d6837a" },
  { id: "tomato", name: "Tomato", hex: "#da5234" },
  { id: "tangerine", name: "Tangerine", hex: "#e3683e" },
  { id: "pumpkin", name: "Pumpkin", hex: "#dd7835" },
  { id: "mango", name: "Mango", hex: "#e0963c" },
  { id: "banana", name: "Banana", hex: "#e7ba51" },
  { id: "citron", name: "Citron", hex: "#d8be5e" },
  { id: "avocado", name: "Avocado", hex: "#d8be5e" },
  { id: "pistachio", name: "Pistachio", hex: "#85ad59" },
  { id: "basil", name: "Basil", hex: "#489160" },
  { id: "sage", name: "Sage", hex: "#55b080" },
  { id: "eucalyptus", name: "Eucalyptus", hex: "#429a8e" },
  { id: "peacock", name: "Peacock", hex: "#4b99d2" },
  { id: "cobalt", name: "Cobalt", hex: "#668be1" },
  { id: "lavender", name: "Lavender", hex: "#828bc2" },
  { id: "blueberry", name: "Blueberry", hex: "#6e72c3" },
  { id: "wisteria", name: "Wisteria", hex: "#ae9cce" },
  { id: "amethyst", name: "Amethyst", hex: "#a479b1" },
  { id: "grape", name: "Grape", hex: "#a75aba" },
  { id: "cocoa", name: "Cocoa", hex: "#957367" },
  { id: "graphite", name: "Graphite", hex: "#7c7c7c" },
  { id: "birch", name: "Birch", hex: "#a5998c" },
] as const;

const BY_ID = Object.fromEntries(
  NAMED_COLORS.map((c) => [c.id, c]),
) as Record<NamedColorId, NamedColor>;

export function namedColor(id: NamedColorId): NamedColor {
  return BY_ID[id];
}

export function namedHex(id: NamedColorId): string {
  return BY_ID[id].hex;
}

/** Lookup by exact name (case-insensitive) or id. */
export function findNamedColor(query: string): NamedColor | undefined {
  const q = query.trim().toLowerCase();
  return (
    NAMED_COLORS.find((c) => c.id === q || c.name.toLowerCase() === q) ||
    undefined
  );
}
