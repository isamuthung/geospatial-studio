/**
 * Sheet jobs that need a pane.
 * A job with too many settings to live in `=…` is registered here.
 * Cell math and sheet-to-sheet lookup live in `sheet-formulas.ts`.
 * Geospatial tools that mint a new dataset live in `toolbox/catalog.ts`.
 *
 * Research calls an outside service, or places a row that already exists.
 * Operations reshape columns and rows without a research call.
 * Both groups are rows in the shared Toolbox. The job pane still applies them.
 * Add a job here, then handle its id in `applySheetJob`.
 */

export type SheetJobIcon =
  | "pin"
  | "polygon"
  | "city"
  | "area"
  | "replace"
  | "title-case"
  | "lower"
  | "upper"
  | "sentence"
  | "pull"
  | "map"
  | "table"
  | "match"
  | "derive"
  | "move-row";

export type SheetAnalysisJob = {
  id: string;
  group: string;
  label: string;
  blurb: string;
  /** Talks to a geocoder, search, or other outside service. */
  callsService: boolean;
  /** Pane button icon. */
  icon?: SheetJobIcon;
};

export const SHEET_RESEARCH_JOBS: SheetAnalysisJob[] = [
  {
    id: "find-coordinates",
    group: "Look up",
    label: "Find Coordinates",
    blurb: "Adds Latitude, Longitude, and Address from a name column.",
    callsService: true,
    icon: "pin",
  },
  {
    id: "within-polygon",
    group: "Locate",
    label: "Within Polygon",
    blurb: "Copies a field from the polygon that contains each row.",
    callsService: false,
    icon: "polygon",
  },
  {
    id: "within-city",
    group: "Locate",
    label: "Within City",
    blurb: "Adds one City column from the study area.",
    callsService: false,
    icon: "city",
  },
];

export const SHEET_OPERATIONS_JOBS: SheetAnalysisJob[] = [
  {
    id: "pull",
    group: "Columns",
    label: "Pull from dataset",
    blurb: "Copies a column from a clipped layer.",
    callsService: false,
    icon: "pull",
  },
  {
    id: "map-features",
    group: "Columns",
    label: "Map features",
    blurb: "Adds one row per map feature.",
    callsService: false,
    icon: "map",
  },
  {
    id: "from-table",
    group: "Columns",
    label: "From table",
    blurb: "Looks up a file or layer.",
    callsService: false,
    icon: "table",
  },
  {
    id: "match-fields",
    group: "Columns",
    label: "Match fields",
    blurb: "Joins two sources on the fields you pick.",
    callsService: false,
    icon: "match",
  },
];
