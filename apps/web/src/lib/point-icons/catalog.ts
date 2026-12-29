/**
 * Platform point-symbol catalog.
 * Names follow the ArcGIS galleries as a wishlist; glyphs are Lucide / our SVG
 * (not Esri artwork). Standing vs centered is an anchor, not a duplicate row.
 */

export type PointFolder = {
  id: string;
  name: string;
  children?: { id: string; name: string }[];
};

export type PlatformPointIcon = {
  id: string;
  name: string;
  folder: string;
  group: string;
  /** Lucide export name, or a primitive key. */
  glyph: string;
  defaultStarred?: boolean;
  custom?: boolean;
  dataUrl?: string;
};

export const POINT_FOLDERS: PointFolder[] = [
  {
    id: "shapes",
    name: "Shapes & Pins",
    children: [
      { id: "primitives", name: "Primitives" },
      { id: "pins", name: "Pins" },
    ],
  },
  {
    id: "city",
    name: "City",
    children: [
      { id: "civic", name: "Civic" },
      { id: "amenities", name: "Amenities" },
      { id: "emergency", name: "Emergency & Health" },
    ],
  },
  {
    id: "travel",
    name: "Travel",
    children: [
      { id: "transit", name: "Transit" },
      { id: "roadside", name: "Roadside" },
    ],
  },
  {
    id: "outdoors",
    name: "Outdoors",
    children: [
      { id: "recreation", name: "Recreation" },
      { id: "landscape", name: "Landscape" },
    ],
  },
  { id: "energy", name: "Energy & Industry" },
  { id: "custom", name: "My Icons" },
];

export const GROUP_COLOR: Record<string, string> = {
  primitives: "#ca8a04",
  pins: "#2563eb",
  civic: "#7c3aed",
  amenities: "#d97706",
  emergency: "#dc2626",
  transit: "#2563eb",
  roadside: "#ea580c",
  recreation: "#16a34a",
  landscape: "#65a30d",
  energy: "#52525b",
  custom: "#52525b",
};

function icon(
  id: string,
  name: string,
  folder: string,
  group: string,
  glyph: string,
  defaultStarred?: boolean,
): PlatformPointIcon {
  return { id, name, folder, group, glyph, defaultStarred };
}

export const PLATFORM_POINT_ICONS: PlatformPointIcon[] = [
  // Primitives — one of each shape (no standing/centered clones).
  icon("pt-circle", "Point", "shapes", "primitives", "circle", true),
  icon("pt-square", "Square", "shapes", "primitives", "square"),
  icon("pt-rounded-square", "Rounded Square", "shapes", "primitives", "rounded-square"),
  icon("pt-triangle", "Triangle", "shapes", "primitives", "triangle"),
  icon("pt-diamond", "Diamond", "shapes", "primitives", "diamond"),
  icon("pt-hexagon", "Hexagon", "shapes", "primitives", "hexagon"),
  icon("pt-octagon", "Octagon", "shapes", "primitives", "octagon"),
  icon("pt-star", "Star", "shapes", "primitives", "star", true),

  // Pins
  icon("pt-map-pin", "Map Pin", "shapes", "pins", "map-pin", true),
  icon("pt-pushpin", "Pushpin", "shapes", "pins", "pushpin"),
  icon("pt-box-pin", "Box Pin", "shapes", "pins", "box-pin"),
  icon("pt-tear-pin", "Tear Pin", "shapes", "pins", "tear-pin"),
  icon("pt-flag", "Flag", "shapes", "pins", "flag"),
  icon("pt-shield", "Shield", "shapes", "pins", "shield"),

  // Transit
  icon("pt-airport", "Airport", "travel", "transit", "airport", true),
  icon("pt-aerial-tram", "Aerial Tram", "travel", "transit", "aerial-tram"),
  icon("pt-bus-station", "Bus Station", "travel", "transit", "bus"),
  icon("pt-train-station", "Train Station", "travel", "transit", "train"),
  icon("pt-subway-station", "Subway Station", "travel", "transit", "subway"),
  icon("pt-ferry", "Ferry", "travel", "transit", "ferry"),
  icon("pt-car-rental", "Car Rental", "travel", "transit", "car"),
  icon("pt-parking", "Parking", "travel", "transit", "parking"),
  icon("pt-border-crossing", "Border Crossing", "travel", "transit", "border"),
  icon("pt-trail", "Trail", "travel", "transit", "trail"),

  // Roadside
  icon("pt-gas-station", "Gas Station", "travel", "roadside", "fuel"),
  icon("pt-electric-charging", "Electric Charging", "travel", "roadside", "charging"),
  icon("pt-restroom", "Restroom", "travel", "roadside", "restroom"),
  icon("pt-atm", "ATM", "travel", "roadside", "atm"),

  // Civic
  icon("pt-city-hall", "City Hall", "city", "civic", "city-hall"),
  icon("pt-courthouse", "Courthouse", "city", "civic", "courthouse"),
  icon("pt-embassy", "Embassy", "city", "civic", "embassy"),
  icon("pt-post-office", "Post Office", "city", "civic", "post"),
  icon("pt-library", "Library", "city", "civic", "library"),
  icon("pt-school", "School", "city", "civic", "school", true),
  icon("pt-university", "University", "city", "civic", "university"),
  icon("pt-information", "Information", "city", "civic", "info"),

  // Amenities
  icon("pt-restaurant", "Restaurant", "city", "amenities", "restaurant"),
  icon("pt-coffee-shop", "Coffee Shop", "city", "amenities", "coffee"),
  icon("pt-bar", "Bar", "city", "amenities", "bar"),
  icon("pt-hotel", "Hotel", "city", "amenities", "hotel"),
  icon("pt-grocery-store", "Grocery Store", "city", "amenities", "grocery", true),
  icon("pt-shopping-center", "Shopping Center", "city", "amenities", "shopping"),
  icon("pt-bank", "Bank", "city", "amenities", "bank"),
  icon("pt-house", "House", "city", "amenities", "house", true),
  icon("pt-place-of-worship", "Place Of Worship", "city", "amenities", "worship"),
  icon("pt-cemetery", "Cemetery", "city", "amenities", "cemetery"),

  // Emergency & health
  icon("pt-hospital", "Hospital", "city", "emergency", "hospital", true),
  icon("pt-pharmacy", "Pharmacy", "city", "emergency", "pharmacy"),
  icon("pt-police-station", "Police Station", "city", "emergency", "police"),
  icon("pt-fire-station", "Fire Station", "city", "emergency", "fire", true),
  icon("pt-accessibility", "Accessibility", "city", "emergency", "accessibility"),

  // Recreation
  icon("pt-park", "Park", "outdoors", "recreation", "park", true),
  icon("pt-playground", "Playground", "outdoors", "recreation", "playground"),
  icon("pt-campground", "Campground", "outdoors", "recreation", "campground"),
  icon("pt-beach", "Beach", "outdoors", "recreation", "beach"),
  icon("pt-golf-course", "Golf Course", "outdoors", "recreation", "golf"),
  icon("pt-amusement-park", "Amusement Park", "outdoors", "recreation", "amusement"),
  icon("pt-theatre", "Theatre", "outdoors", "recreation", "theatre"),
  icon("pt-live-music", "Live Music Venue", "outdoors", "recreation", "music"),
  icon("pt-museum", "Museum", "outdoors", "recreation", "museum"),
  icon("pt-zoo", "Zoo", "outdoors", "recreation", "zoo"),
  icon("pt-aquarium", "Aquarium", "outdoors", "recreation", "aquarium"),
  icon("pt-sports-complex", "Sports Complex", "outdoors", "recreation", "sports"),

  // Landscape
  icon("pt-mountain", "Mountain", "outdoors", "landscape", "mountain"),
  icon("pt-vineyard", "Vineyard", "outdoors", "landscape", "vineyard"),
  icon("pt-landmark", "Landmark", "outdoors", "landscape", "landmark"),
  icon("pt-native-reservation", "Native Reservation", "outdoors", "landscape", "reservation"),

  // Energy & industry
  icon("pt-radio-tower", "Radio Tower", "energy", "energy", "radio-tower"),
  icon("pt-industrial", "Industrial Complex", "energy", "energy", "industrial"),
  icon("pt-military", "Military Base", "energy", "energy", "military"),
  icon("pt-telecom", "Telecom", "energy", "energy", "telecom"),
];

export const DEFAULT_STARRED_POINT_IDS: string[] = PLATFORM_POINT_ICONS.filter(
  (p) => p.defaultStarred,
).map((p) => p.id);

export function pointIconById(id: string | null | undefined): PlatformPointIcon | undefined {
  if (!id) return undefined;
  return PLATFORM_POINT_ICONS.find((p) => p.id === id);
}

export {
  PLAIN_POINT_ICON_ID,
  iconIdUsesBadge,
  isPlainPointIconId,
} from "@/lib/point-icon-kind";

export function groupLabel(groupId: string): string {
  for (const folder of POINT_FOLDERS) {
    if (folder.id === groupId) return folder.name;
    const child = folder.children?.find((c) => c.id === groupId);
    if (child) return child.name;
  }
  return groupId;
}
