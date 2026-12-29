/**
 * Toolbox library — one row per tool, grouped on the shelf.
 * The map Toolbox and the Sheets ribbon Toolbox use this same list.
 * A runner opens its pane. A sheet job opens that job on the attribute table.
 */

export type ToolboxToolId =
  | "calculate"
  | "count"
  | "raster-summary"
  | "buffer"
  | "clip"
  | "dissolve"
  | "overlap-analysis"
  | "find-coordinates"
  | "within-polygon"
  | "within-city"
  | "pull"
  | "map-features"
  | "from-table"
  | "match-fields";

export type ToolboxGroupId = "questions" | "new-data" | "columns";

export type ToolboxToolDef = {
  id: ToolboxToolId;
  group: ToolboxGroupId;
  title: string;
  /** One word on the library row. */
  word: string;
  /** Single-word family. Not shown on the row. */
  verb: string;
  description: string;
  keywords: string[];
  /** Runner panes call a spatial tool. Sheet jobs write the attribute table. */
  opens: "runner" | "sheet";
};

export const TOOLBOX_GROUPS: readonly {
  id: ToolboxGroupId;
  label: string;
}[] = [
  { id: "questions", label: "Questions" },
  { id: "new-data", label: "New data" },
  { id: "columns", label: "Columns" },
];

export const TOOLBOX_TOOLS: ToolboxToolDef[] = [
  {
    id: "calculate",
    group: "questions",
    title: "Calculate",
    word: "Calculate",
    verb: "Calculate",
    description:
      "Area, length, or perimeter of one dataset, in Imperial or Metric. Look up one entry, or add that unit as a column.",
    keywords: ["calculate", "area", "length", "perimeter", "square feet", "column"],
    opens: "runner",
  },
  {
    id: "count",
    group: "questions",
    title: "Count",
    word: "Count",
    verb: "Count",
    description: "How many features of one layer touch each area of another.",
    keywords: ["count", "summarize", "aggregate"],
    opens: "runner",
  },
  {
    id: "raster-summary",
    group: "questions",
    title: "Raster Summary",
    word: "Raster",
    verb: "Summarize",
    description:
      "Inside a region, the class names, colors, and area share of a live raster.",
    keywords: ["raster", "live", "vegetation", "color", "class", "zonal"],
    opens: "runner",
  },
  {
    id: "find-coordinates",
    group: "columns",
    title: "Find Coordinates",
    word: "Find",
    verb: "Locate",
    description: "Adds Latitude, Longitude, and Address from a name column.",
    keywords: ["find", "coordinates", "geocode", "address"],
    opens: "sheet",
  },
  {
    id: "within-polygon",
    group: "columns",
    title: "Within Polygon",
    word: "Within",
    verb: "Locate",
    description: "Copies a field from the polygon that contains each row.",
    keywords: ["within", "polygon", "contains"],
    opens: "sheet",
  },
  {
    id: "within-city",
    group: "columns",
    title: "Within City",
    word: "City",
    verb: "Locate",
    description: "Adds one City column from the study area.",
    keywords: ["city", "within"],
    opens: "sheet",
  },
  {
    id: "pull",
    group: "columns",
    title: "Pull from dataset",
    word: "Pull",
    verb: "Copy",
    description: "Copies a column from a clipped layer.",
    keywords: ["pull", "column", "copy"],
    opens: "sheet",
  },
  {
    id: "map-features",
    group: "columns",
    title: "Map features",
    word: "Features",
    verb: "Copy",
    description: "Adds one row per map feature.",
    keywords: ["map", "features", "rows"],
    opens: "sheet",
  },
  {
    id: "from-table",
    group: "columns",
    title: "From table",
    word: "Table",
    verb: "Lookup",
    description: "Looks up a file or layer.",
    keywords: ["table", "lookup", "file"],
    opens: "sheet",
  },
  {
    id: "match-fields",
    group: "columns",
    title: "Match fields",
    word: "Match",
    verb: "Join",
    description: "Joins two sources on the fields you pick.",
    keywords: ["match", "join", "fields"],
    opens: "sheet",
  },
  {
    id: "buffer",
    group: "new-data",
    title: "Buffer",
    word: "Buffer",
    verb: "Transform",
    description:
      "A new polygon dataset: a zone around each point, line, or polygon.",
    keywords: ["buffer", "zone", "distance", "polygon"],
    opens: "runner",
  },
  {
    id: "clip",
    group: "new-data",
    title: "Clip",
    word: "Clip",
    verb: "Transform",
    description:
      "A new dataset: the part of a layer that falls inside one or more polygons.",
    keywords: ["clip", "boundary", "cookie", "polygon"],
    opens: "runner",
  },
  {
    id: "dissolve",
    group: "new-data",
    title: "Dissolve",
    word: "Dissolve",
    verb: "Transform",
    description:
      "A new polygon dataset: all polygons merged into one, or one per value of a field.",
    keywords: ["dissolve", "merge", "boundary"],
    opens: "runner",
  },
  {
    id: "overlap-analysis",
    group: "new-data",
    title: "Overlap Analysis",
    word: "Overlap",
    verb: "Compare",
    description:
      "Keep the target features that fall in one or more boundaries, or points within a distance. Same fields by default. One new dataset.",
    keywords: ["overlap", "match", "distance", "inside", "boundary", "points", "polygons"],
    opens: "runner",
  },
];

/** Snapshot allow-list: panes that actually open a runner. */
export const TOOLBOX_RUNNABLE_IDS: readonly ToolboxToolId[] =
  TOOLBOX_TOOLS.filter((tool) => tool.opens === "runner").map((tool) => tool.id);

export function isSheetToolboxJob(id: string): boolean {
  return TOOLBOX_TOOLS.some((tool) => tool.id === id && tool.opens === "sheet");
}

export function searchToolboxTools(query: string): ToolboxToolDef[] {
  const q = query.trim().toLowerCase();
  if (!q) return TOOLBOX_TOOLS;
  return TOOLBOX_TOOLS.filter((tool) => {
    const hay = [
      tool.title,
      tool.word,
      tool.verb,
      tool.description,
      ...tool.keywords,
    ]
      .join(" ")
      .toLowerCase();
    return hay.includes(q);
  });
}

export function groupToolboxTools(
  tools: readonly ToolboxToolDef[],
): { id: ToolboxGroupId; label: string; tools: ToolboxToolDef[] }[] {
  return TOOLBOX_GROUPS.map((group) => ({
    id: group.id,
    label: group.label,
    tools: tools.filter((tool) => tool.group === group.id),
  })).filter((group) => group.tools.length > 0);
}
