"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, Bell, Blocks, Building2, CloudSun, ChevronLeft, ChevronRight, Info, RefreshCw, Table2, Trash2, X } from "lucide-react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

import { mapLibreTransformRequest, vectorBasemapStyleUrl } from "@/lib/map-basemap";
import { quietDroppedTileFetches } from "@/lib/map-tile-errors";
import type { ProjectLayer } from "@/lib/projects";
import type { SheetAttributeColumn } from "@/lib/sheet-document";
import { NwsForecastPane } from "@/components/workspace/services/NwsForecastPane";

const PREVIEW_STYLE = vectorBasemapStyleUrl("positron", { preferCarto: true });

type Geom = { type?: string; coordinates?: unknown; geometry?: Geom; features?: Geom[] };
type PreviewRow = Record<string, unknown>;
type FieldNames = {
  height: string;
  confidence: string;
  parcel: string;
  status: string;
};

function attributeChoices(
  stored: string[],
  columns: SheetAttributeColumn[],
  reserved: Set<string>,
): SheetAttributeColumn[] {
  const out: SheetAttributeColumn[] = [];
  const seen = new Set<string>();
  const skip = (label: string, name: string) => {
    if (!label || !name || label.startsWith("__") || name.startsWith("__")) return true;
    if (reserved.has(label) || reserved.has(name)) return true;
    const key = label.toLowerCase();
    if (seen.has(key)) return true;
    seen.add(key);
    return false;
  };
  for (const column of columns) {
    if (skip(column.label, column.name)) continue;
    out.push(column);
  }
  for (const name of stored) {
    if (skip(name, name)) continue;
    if (out.some((column) => column.name.toLowerCase() === name.toLowerCase())) continue;
    out.push({ name, label: name, kind: "passthrough" });
  }
  return out;
}

type Choice = { id: string; label: string; tip: string };

function ChoiceToggle({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: Choice[];
  onChange: (id: string) => void;
}) {
  const [tip, setTip] = useState<{ id: string; left: number; top: number } | null>(null);
  function showTip(id: string, node: HTMLButtonElement) {
    const box = node.getBoundingClientRect();
    setTip({
      id,
      left: Math.max(8, Math.min(box.left, window.innerWidth - 184)),
      top: box.bottom + 4,
    });
  }
  function hideTip(id: string) {
    setTip((current) => (current?.id === id ? null : current));
  }
  return (
    <div className="space-y-1.5">
      <p className="text-[12px] font-medium text-zinc-900">{label}</p>
      <div className="flex h-8 w-fit rounded border border-zinc-200 text-[12px]">
        {options.map((opt, index) => {
          const selected = value === opt.id;
          return (
            <div
              key={opt.id}
              className={`flex items-center ${index ? "border-l border-zinc-200" : ""} ${
                selected ? "bg-zinc-900 text-white" : "bg-white text-zinc-900"
              }`}
            >
              <button type="button" onClick={() => onChange(opt.id)} className="h-8 px-3">
                {opt.label}
              </button>
              <button
                type="button"
                aria-label={opt.tip}
                className={`inline-flex h-8 items-center pr-2 ${
                  selected ? "text-zinc-300 hover:text-white" : "text-zinc-400 hover:text-zinc-700"
                }`}
                onMouseEnter={(e) => showTip(opt.id, e.currentTarget)}
                onMouseLeave={() => hideTip(opt.id)}
                onFocus={(e) => showTip(opt.id, e.currentTarget)}
                onBlur={() => hideTip(opt.id)}
              >
                <Info className="size-3" strokeWidth={1.75} />
              </button>
            </div>
          );
        })}
      </div>
      {tip
        ? createPortal(
            <span
              className="pointer-events-none fixed z-[500] w-44 rounded border border-zinc-200 bg-white p-1.5 text-[11px] leading-snug text-zinc-500 shadow-sm"
              style={{ left: tip.left, top: tip.top }}
            >
              {options.find((opt) => opt.id === tip.id)?.tip}
            </span>,
            document.body,
          )
        : null}
    </div>
  );
}

const NO_BUILDING_CHOICES: Choice[] = [
  {
    id: "skip",
    label: "Skip",
    tip: "Leaves out a polygon that has no buildings.",
  },
  {
    id: "keep",
    label: "Keep",
    tip: "Writes one row for that polygon and sets its building status to No buildings found.",
  },
];

const MANY_BUILDING_CHOICES: Choice[] = [
  {
    id: "smallest",
    label: "Smallest",
    tip: "The smallest polygon keeps the building. The footprint stays whole.",
  },
  {
    id: "largest",
    label: "Largest",
    tip: "The largest polygon keeps the building. The footprint stays whole.",
  },
  {
    id: "each",
    label: "Each",
    tip: "Every polygon that meets the building gets a row. The footprint stays whole and is not split.",
  },
];

const DEFAULT_FIELDS: FieldNames = {
  height: "building_height_m",
  confidence: "building_confidence",
  parcel: "source_feature_id",
  status: "building_status",
};

function boundsOf(node: unknown, box: number[]) {
  if (!node || typeof node !== "object") return;
  const value = node as Geom;
  if (value.type === "Feature") {
    boundsOf(value.geometry, box);
    return;
  }
  if (value.type === "FeatureCollection" && Array.isArray(value.features)) {
    for (const feature of value.features) boundsOf(feature, box);
    return;
  }
  walkCoords(value.coordinates, box);
}

function walkCoords(node: unknown, box: number[]) {
  if (!Array.isArray(node) || node.length === 0) return;
  if (typeof node[0] === "number" && typeof node[1] === "number") {
    box[0] = Math.min(box[0], node[0]);
    box[1] = Math.min(box[1], node[1]);
    box[2] = Math.max(box[2], node[0]);
    box[3] = Math.max(box[3], node[1]);
    return;
  }
  for (const child of node) walkCoords(child, box);
}

function unionBounds(left: number[] | null, right: number[] | null) {
  const boxes = [left, right].filter((box): box is number[] => !!box && box.length === 4);
  if (!boxes.length) return null;
  return boxes.reduce(
    (box, next) => [
      Math.min(box[0], next[0]),
      Math.min(box[1], next[1]),
      Math.max(box[2], next[2]),
      Math.max(box[3], next[3]),
    ],
    [...boxes[0]],
  );
}

function rememberOffset(projectId: string, layerId: string, offset: number) {
  try {
    window.localStorage.setItem(
      `gi.services.offset.${projectId}.${layerId}`,
      String(offset),
    );
  } catch {
    /* the pane still keeps the place for this visit */
  }
}

function storedOffset(projectId: string, layerId: string): number {
  try {
    const value = Number(
      window.localStorage.getItem(`gi.services.offset.${projectId}.${layerId}`),
    );
    return Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
  } catch {
    return 0;
  }
}

const EMPTY_SQUARES: Geom = { type: "FeatureCollection", features: [] };

type FootprintPaint = { fill: string; stroke: string };

const DEFAULT_PAINT: FootprintPaint = { fill: "#E4D4F4", stroke: "#7C3AED" };

function CoverageMap({
  extent,
  squares,
  studyArea,
  paint,
}: {
  extent: number[] | null;
  squares: Geom | null;
  studyArea: Geom | null;
  paint: FootprintPaint;
}) {
  const host = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const framed = useRef(false);
  const squaresRef = useRef<Geom | null>(null);
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const map = new maplibregl.Map({
      container: el,
      style: PREVIEW_STYLE,
      interactive: false,
      attributionControl: false,
      transformRequest: mapLibreTransformRequest,
    });
    quietDroppedTileFetches(map);
    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
      framed.current = false;
    };
  }, []);
  useEffect(() => {
    squaresRef.current = squares;
    const map = mapRef.current;
    if (!map) return;
    const apply = () => {
      const source = map.getSource("cov") as maplibregl.GeoJSONSource | undefined;
      if (!source) return;
      source.setData((squares || EMPTY_SQUARES) as never);
    };
    if (map.isStyleLoaded()) apply();
    else map.once("load", apply);
  }, [squares]);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || framed.current) return;
    const studyBox = [180, 90, -180, -90];
    boundsOf(studyArea, studyBox);
    const studyBounds = studyBox[0] <= studyBox[2] ? studyBox : null;
    const frame = unionBounds(extent, studyBounds);
    if (!frame) return;
    const paintMap = () => {
      if (framed.current || map.getSource("cov") || map.getSource("study")) return;
      framed.current = true;
      map.addSource("cov", {
        type: "geojson",
        data: (squaresRef.current || EMPTY_SQUARES) as never,
      });
      map.addLayer({
        id: "cov-fill",
        type: "fill",
        source: "cov",
        paint: { "fill-color": paint.fill, "fill-opacity": 0.85 },
      });
      map.addLayer({
        id: "cov-line",
        type: "line",
        source: "cov",
        paint: { "line-color": paint.stroke, "line-width": 0.6 },
      });
      if (studyArea) {
        map.addSource("study", {
          type: "geojson",
          data: studyArea as never,
        });
        map.addLayer({
          id: "study-line",
          type: "line",
          source: "study",
          paint: { "line-color": "#18181b", "line-width": 2 },
        });
      }
      map.resize();
      map.fitBounds(
        [
          [frame[0], frame[1]],
          [frame[2], frame[3]],
        ],
        { padding: 28, animate: false, maxZoom: 11 },
      );
    };
    if (map.isStyleLoaded()) paintMap();
    else map.once("load", paintMap);
  }, [extent, studyArea, paint.fill, paint.stroke]);
  useEffect(() => {
    const map = mapRef.current;
    if (!map?.getLayer("cov-fill")) return;
    map.setPaintProperty("cov-fill", "fill-color", paint.fill);
    map.setPaintProperty("cov-line", "line-color", paint.stroke);
  }, [paint.fill, paint.stroke]);
  return <div ref={host} className="h-full w-full" />;
}

function ParcelMap({
  featureId,
  bounds,
  polygon,
  buildings,
  paint,
}: {
  featureId: string | null;
  bounds: number[] | null;
  polygon: Geom | null;
  buildings: Geom[];
  paint: FootprintPaint;
}) {
  const host = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const ready = useRef(false);
  const fitted = useRef<string | null>(null);
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const map = new maplibregl.Map({
      container: el,
      style: PREVIEW_STYLE,
      interactive: true,
      dragRotate: false,
      pitchWithRotate: false,
      attributionControl: false,
      transformRequest: mapLibreTransformRequest,
    });
    quietDroppedTileFetches(map);
    mapRef.current = map;
    const mark = () => {
      ready.current = true;
    };
    if (map.isStyleLoaded()) mark();
    else map.once("load", mark);
    return () => {
      ready.current = false;
      map.remove();
      mapRef.current = null;
    };
  }, []);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !polygon || !bounds) return;
    const draw = () => {
      const data = {
        type: "Feature",
        properties: {},
        geometry: polygon,
      } as never;
      const existing = map.getSource("poly") as maplibregl.GeoJSONSource | undefined;
      if (existing) existing.setData(data);
      else {
        map.addSource("poly", { type: "geojson", data });
        map.addLayer({
          id: "poly-fill",
          type: "fill",
          source: "poly",
          paint: { "fill-color": paint.fill, "fill-opacity": 0.55 },
        });
        map.addLayer({
          id: "poly-line",
          type: "line",
          source: "poly",
          paint: { "line-color": paint.stroke, "line-width": 2 },
        });
      }
      const extras = buildings.filter(Boolean);
      const buildingData = {
        type: "FeatureCollection",
        features: extras.map((geometry) => ({
          type: "Feature",
          properties: {},
          geometry,
        })),
      } as never;
      const built = map.getSource("bldg") as maplibregl.GeoJSONSource | undefined;
      if (built) built.setData(buildingData);
      else if (extras.length) {
        map.addSource("bldg", { type: "geojson", data: buildingData });
        map.addLayer({
          id: "bldg-fill",
          type: "fill",
          source: "bldg",
          paint: { "fill-color": "#f59e0b", "fill-opacity": 0.75 },
        });
        map.addLayer({
          id: "bldg-line",
          type: "line",
          source: "bldg",
          paint: { "line-color": "#b45309", "line-width": 1.5 },
        });
      }
      map.resize();
      if (fitted.current !== featureId) {
        fitted.current = featureId;
        const fit = () =>
          map.fitBounds(
            [
              [bounds[0], bounds[1]],
              [bounds[2], bounds[3]],
            ],
            { padding: 48, animate: false, maxZoom: 20 },
          );
        fit();
        window.setTimeout(() => {
          if (mapRef.current === map) fit();
        }, 60);
      }
    };
    if (map.isStyleLoaded()) draw();
    else map.once("load", draw);
  }, [featureId, bounds, polygon, buildings, paint.fill, paint.stroke]);
  useEffect(() => {
    const map = mapRef.current;
    if (!map?.getLayer("poly-fill")) return;
    map.setPaintProperty("poly-fill", "fill-color", paint.fill);
    map.setPaintProperty("poly-line", "line-color", paint.stroke);
  }, [paint.fill, paint.stroke]);
  return <div ref={host} className="h-full w-full" />;
}

const SERVICES = [
  { id: "microsoft-buildings", title: "Microsoft Buildings", icon: "buildings" },
  { id: "nws-forecast", title: "NWS Forecast", icon: "nws" },
] as const;

/** Same mark on the Services ribbon and on Open Table until that table is opened. */
export function ServiceNoticeMark() {
  return (
    <span
      className="ml-1 inline-flex size-3.5 shrink-0 items-center justify-center rounded-full bg-sky-500 text-white"
      title="New results"
      aria-label="New results"
    >
      <Bell className="size-2" strokeWidth={2.5} />
    </span>
  );
}

export type BuildingSubject = {
  id: string;
  title: string;
  featureCount: number | null;
  fill?: string | null;
  stroke?: string | null;
};

export type ServiceResult = {
  id: string;
  title: string;
  featureCount: number | null;
  ranAt?: string | null;
  layerKey?: string | null;
};

function compactRanAt(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const month = date.toLocaleString(undefined, { month: "short" });
  const day = date.getDate();
  let hour = date.getHours();
  const minute = String(date.getMinutes()).padStart(2, "0");
  const suffix = hour >= 12 ? "p" : "a";
  hour = hour % 12 || 12;
  return `${month} ${day}, ${hour}:${minute}${suffix}`;
}

type CompileResult = {
  mode: "new" | "append";
  preview: boolean;
  buildings: number;
  message: string;
  layer?: ProjectLayer | null;
};

type ServiceJob = {
  jobId: string;
  status: string;
  phase: string;
  message: string;
  tilesDone: number;
  tilesTotal: number;
  bytesDone?: number;
  bytesTotal?: number;
  startedAt?: string | null;
  buildings: number;
  mode: string;
  preview: boolean;
  layerId?: string | null;
  layerTitle?: string | null;
};

function remainingLabel(ms: number): string {
  const seconds = Math.max(1, Math.round(ms / 1000));
  if (seconds < 60) return `About ${seconds} seconds`;
  const minutes = Math.max(1, Math.round(seconds / 60));
  return minutes === 1 ? "About 1 minute" : `About ${minutes} minutes`;
}

/** Download progress, then the save. 100 is only a finished dataset. */
function compileProgress(job: ServiceJob): number {
  if (job.status === "done") return 100;
  if (job.phase === "match") {
    const total = job.tilesTotal || 0;
    if (total <= 0) return 90;
    const walked = Math.min(1, (job.tilesDone || 0) / total);
    return Math.min(99, 90 + Math.round(walked * 9));
  }
  const files = job.tilesTotal || 0;
  if (files <= 0) return 0;
  const within =
    job.bytesTotal && job.bytesTotal > 0
      ? Math.min(0.99, (job.bytesDone || 0) / job.bytesTotal)
      : 0;
  const done = job.tilesDone + (job.tilesDone < files ? within : 0);
  return Math.min(99, Math.round((done / files) * 100));
}

function testProgress(job: ServiceJob | undefined, now: number): { pct: number; label: string } {
  if (!job) return { pct: 8, label: "Starting" };
  const started = Date.parse(job.startedAt || "") || now;
  const elapsed = Math.max(0, now - started);
  const files = job.tilesTotal || 0;
  const within =
    job.bytesTotal && job.bytesTotal > 0
      ? Math.min(1, (job.bytesDone || 0) / job.bytesTotal)
      : 0;
  let frac = files > 0 ? Math.min(0.9, (job.tilesDone + within) / files) : 0;
  if (job.phase === "match") frac = Math.max(frac, 0.92);
  if (frac >= 0.02) {
    const remain = (elapsed * (1 - frac)) / frac;
    return { pct: Math.round(frac * 100), label: remainingLabel(remain) };
  }
  const creep = Math.min(35, Math.round(elapsed / 800));
  return { pct: creep, label: job.message || "Reading buildings" };
}

/**
 * Services menu, then one pane for Microsoft Buildings.
 * Jobs keep running after the pane closes.
 */
export function ServicesPane({
  open,
  onClose,
  onOpen,
  projectId,
  subjects,
  results,
  studyArea,
  onOpenTable,
  onDeleteResult,
  onCompiled,
  attributeColumns = {},
  seenLayerIds = [],
  removedLayerIds = [],
}: {
  open: boolean;
  onClose: () => void;
  onOpen: () => void;
  projectId: string;
  subjects: BuildingSubject[];
  results: ServiceResult[];
  studyArea?: unknown;
  onOpenTable: (layerId: string, title: string) => void;
  onDeleteResult: (layerId: string) => void;
  onCompiled: (result: CompileResult) => void;
  /** Columns on that dataset's attribute table, such as Square Footage. */
  attributeColumns?: Record<string, SheetAttributeColumn[]>;
  /** Finished compiles whose table has already been opened. */
  seenLayerIds?: string[];
  /** Layers removed from the project. Their jobs and dataset rows stay hidden. */
  removedLayerIds?: string[];
}) {
  const [view, setView] = useState<"menu" | "microsoft-buildings" | "nws-forecast">("menu");
  const [nwsRefreshLayerId, setNwsRefreshLayerId] = useState<string | null>(null);
  const [serviceQuery, setServiceQuery] = useState("");
  const [jobQuery, setJobQuery] = useState("");
  const [jobExpanded, setJobExpanded] = useState(false);
  const [layerQuery, setLayerQuery] = useState("");
  const [sourceId, setSourceId] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [polygonOffset, setPolygonOffset] = useState(0);
  const [polygon, setPolygon] = useState<{
    total: number;
    offset: number;
    featureId: string | null;
    geometry: Geom | null;
    bounds: number[] | null;
    properties: PreviewRow;
  } | null>(null);
  const [coverage, setCoverage] = useState<{
    id: string;
    extent: number[] | null;
    tiled: boolean;
  } | null>(null);
  const [polygonLoading, setPolygonLoading] = useState(false);
  const [side, setSide] = useState<"configuration" | "attributes">("configuration");
  const [squares, setSquares] = useState<Geom | null>(null);
  const [outputName, setOutputName] = useState("");
  const [fieldNames, setFieldNames] = useState<FieldNames>(DEFAULT_FIELDS);
  const [shapes, setShapes] = useState<Geom[]>([]);
  const [emptyMode, setEmptyMode] = useState<"skip" | "keep">("skip");
  const [overlapMode, setOverlapMode] = useState<"smallest" | "largest" | "each">("smallest");
  const [datasetFields, setDatasetFields] = useState<string[]>([]);
  const [droppedFields, setDroppedFields] = useState<string[]>([]);
  const [jobs, setJobs] = useState<ServiceJob[]>([]);
  const [awaitingCompile, setAwaitingCompile] = useState(false);
  const [awaitingTest, setAwaitingTest] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [error, setError] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState<Set<string>>(() => new Set());
  const jobStatus = useRef(new Map<string, string>());
  const sawJobs = useRef(false);
  const onCompiledRef = useRef(onCompiled);
  const pickerHost = useRef<HTMLDivElement>(null);

  useEffect(() => {
    onCompiledRef.current = onCompiled;
  }, [onCompiled]);

  const subjectKey = subjects.map((subject) => subject.id).join("\n");
  useEffect(() => {
    if (!sourceId) return;
    if (subjectKey.split("\n").includes(sourceId)) return;
    const timer = window.setTimeout(() => {
      setSourceId(null);
      setPolygon(null);
      setCoverage(null);
      setSquares(null);
      setShapes([]);
      setOutputName("");
      setDatasetFields([]);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [sourceId, subjectKey]);

  // Ask once when the pane opens or closes, then keep asking only while a job
  // is running. This pane stays mounted, so a fixed timer ran in every project.
  const watchingJobs =
    awaitingTest ||
    awaitingCompile ||
    jobs.some((job) => job.status === "queued" || job.status === "running");
  useEffect(() => {
    let stop = false;
    const tick = async () => {
      let res: Response;
      try {
        res = await fetch(
          `/api/projects/${projectId}/services/microsoft-buildings`,
        );
      } catch {
        return;
      }
      if (!res.ok || stop) return;
      const body = (await res.json().catch(() => ({}))) as { jobs?: ServiceJob[] };
      if (stop) return;
      const list = body.jobs || [];
      setJobs(list);
      const live = list.some(
        (job) =>
          !job.preview && (job.status === "queued" || job.status === "running"),
      );
      if (live) setAwaitingCompile(false);
      const testing = list.some(
        (job) =>
          job.preview && (job.status === "queued" || job.status === "running"),
      );
      if (testing) setAwaitingTest(false);
    };
    const kick = window.setTimeout(() => void tick(), 0);
    const id = watchingJobs ? window.setInterval(() => void tick(), 1200) : 0;
    return () => {
      stop = true;
      window.clearTimeout(kick);
      if (id) window.clearInterval(id);
    };
  }, [projectId, open, watchingJobs]);

  useEffect(() => {
    const finished: ServiceJob[] = [];
    for (const job of jobs) {
      const prev = jobStatus.current.get(job.jobId);
      const ended =
        job.status === "done" || job.status === "error" || job.status === "cancelled";
      if (
        sawJobs.current &&
        prev &&
        prev !== "done" &&
        prev !== "error" &&
        prev !== "cancelled" &&
        ended
      ) {
        finished.push(job);
      }
      jobStatus.current.set(job.jobId, job.status);
    }
    sawJobs.current = true;
    if (!finished.length) return;
    const handle = window.setTimeout(() => {
      for (const job of finished) {
        if (job.status === "cancelled") continue;
        if (job.status === "error") {
          setAwaitingTest(false);
          setError(job.message);
          continue;
        }
        void fetch(
          `/api/projects/${projectId}/services/microsoft-buildings/${job.jobId}`,
        )
          .then((res) => res.json())
          .then(
            (body: {
              preview?: boolean;
              rows?: PreviewRow[];
              layer?: ProjectLayer;
              layerTitle?: string | null;
              buildings?: number;
              message?: string;
              mode?: string;
            }) => {
              if (body.preview) {
                setAwaitingTest(false);
                setShapes((body as { shapes?: Geom[] }).shapes || []);
                setView("microsoft-buildings");
                return;
              }
              onCompiledRef.current({
                mode: body.mode === "append" ? "append" : "new",
                preview: false,
                buildings: body.buildings || 0,
                message: body.message || "Saved",
                layer: body.layer || null,
              });
            },
          )
          .catch(() => undefined);
      }
    }, 0);
    return () => window.clearTimeout(handle);
  }, [jobs, projectId]);

  useEffect(() => {
    if (!sourceId) {
      const clear = window.setTimeout(() => {
        setPolygon(null);
        setCoverage(null);
        setSquares(null);
        setPolygonLoading(false);
      }, 0);
      return () => window.clearTimeout(clear);
    }
    let stop = false;
    const id = window.setTimeout(() => {
      setPolygonLoading(true);
      setShapes([]);
      void fetch(
        `/api/projects/${projectId}/services/microsoft-buildings/polygon?layerId=${sourceId}&offset=${polygonOffset}`,
      )
        .then((res) => res.json())
        .then((body) => {
          if (stop) return;
          const nextOffset = typeof body.offset === "number" ? body.offset : 0;
          setPolygonOffset(nextOffset);
          setPolygon({
            total: body.total || 0,
            offset: nextOffset,
            featureId: body.featureId || null,
            geometry: body.geometry || null,
            bounds: body.bounds || null,
            properties: body.properties || {},
          });
          setCoverage((current) =>
            current?.id === sourceId
              ? current
              : {
                  id: sourceId,
                  extent: body.extent || null,
                  tiled: Boolean(body.tiled),
                },
          );
          setPolygonLoading(false);
        })
        .catch(() => {
          if (!stop) setPolygonLoading(false);
        });
    }, 0);
    return () => {
      stop = true;
      window.clearTimeout(id);
    };
  }, [sourceId, polygonOffset, projectId]);

  useEffect(() => {
    if (!sourceId) return;
    let stop = false;
    const id = window.setTimeout(() => {
      void fetch(
        `/api/projects/${projectId}/services/microsoft-buildings/footprint?layerId=${sourceId}`,
      )
        .then((res) => (res.ok ? res.json() : null))
        .then((body: Geom | null) => {
          if (stop || !body || body.type !== "FeatureCollection") return;
          setSquares(body);
        })
        .catch(() => undefined);
    }, 0);
    return () => {
      stop = true;
      window.clearTimeout(id);
    };
  }, [sourceId, projectId]);

  useEffect(() => {
    const id = window.setTimeout(() => setDroppedFields([]), 0);
    return () => window.clearTimeout(id);
  }, [sourceId]);

  useEffect(() => {
    if (!sourceId) {
      const clear = window.setTimeout(() => setDatasetFields([]), 0);
      return () => window.clearTimeout(clear);
    }
    let stop = false;
    let pending = false;
    const load = () => {
      if (stop || pending) return;
      pending = true;
      void fetch(
        `/api/projects/${projectId}/layers/${sourceId}/attributes?limit=80`,
      )
        .then((res) => (res.ok ? res.json() : null))
        .then((body: { fields?: unknown } | null) => {
          pending = false;
          if (stop || !body) return;
          const fields = Array.isArray(body.fields)
            ? body.fields.filter(
                (field): field is string =>
                  typeof field === "string" &&
                  field.length > 0 &&
                  !field.startsWith("__"),
              )
            : [];
          setDatasetFields(fields);
        })
        .catch(() => {
          pending = false;
        });
    };
    const first = window.setTimeout(load, 0);
    const poll =
      open && side === "attributes" ? window.setInterval(load, 8000) : 0;
    return () => {
      stop = true;
      window.clearTimeout(first);
      if (poll) window.clearInterval(poll);
    };
  }, [sourceId, projectId, open, side]);

  useEffect(() => {
    if (!sourceId) return;
    rememberOffset(projectId, sourceId, polygonOffset);
  }, [sourceId, polygonOffset, projectId]);

  useEffect(() => {
    if (!pickerOpen) return;
    const close = (event: PointerEvent) => {
      const target = event.target;
      if (
        target instanceof Node &&
        pickerHost.current &&
        pickerHost.current.contains(target)
      ) {
        return;
      }
      setPickerOpen(false);
    };
    const id = window.setTimeout(() => {
      document.addEventListener("pointerdown", close, true);
    }, 0);
    return () => {
      window.clearTimeout(id);
      document.removeEventListener("pointerdown", close, true);
    };
  }, [pickerOpen]);

  const previewJob = jobs.find(
    (job) => job.preview && (job.status === "queued" || job.status === "running"),
  );
  const showTestBar = Boolean(previewJob || awaitingTest);

  useEffect(() => {
    if (!showTestBar) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [showTestBar]);

  if (typeof document === "undefined") return null;

  const shownServices = SERVICES.filter((service) =>
    service.title.toLowerCase().includes(serviceQuery.trim().toLowerCase()),
  );
  const savedIds = new Set(results.map((result) => result.id));
  const removedIds = new Set(removedLayerIds);
  const jobRows = [
    ...jobs
      .filter(
        (job) =>
          !job.preview &&
          !dismissed.has(job.jobId) &&
          !(job.layerId && (dismissed.has(job.layerId) || removedIds.has(job.layerId))) &&
          (job.status === "queued" ||
            job.status === "running" ||
            (job.status === "done" && (!job.layerId || !savedIds.has(job.layerId)))),
      )
      .map((job) => {
        const finished = job.status === "done" && Boolean(job.layerId);
        return {
          key: job.layerId || job.jobId,
          title: job.layerTitle || "Microsoft Buildings",
          when: compactRanAt(job.startedAt),
          detail: finished
            ? job.buildings.toLocaleString()
            : `${compileProgress(job)}%`,
          finished,
          isNws: false,
        };
      }),
    ...results.map((result) => ({
      key: result.id,
      title: result.title,
      when: compactRanAt(result.ranAt),
      detail:
        result.featureCount != null ? result.featureCount.toLocaleString() : "",
      finished: true,
      isNws: (result.layerKey || "").startsWith("service:nws-forecast"),
    })),
  ].filter(
    (row) =>
      !dismissed.has(row.key) &&
      row.title.toLowerCase().includes(jobQuery.trim().toLowerCase()),
  );
  const layers = subjects.filter((subject) =>
    subject.title.toLowerCase().includes(layerQuery.trim().toLowerCase()),
  );
  const selected = subjects.find((subject) => subject.id === sourceId) || null;
  const footprint: FootprintPaint = {
    fill: selected?.fill || DEFAULT_PAINT.fill,
    stroke: selected?.stroke || DEFAULT_PAINT.stroke,
  };

  const addedFields = [
    fieldNames.height.trim() || DEFAULT_FIELDS.height,
    fieldNames.confidence.trim() || DEFAULT_FIELDS.confidence,
    fieldNames.parcel.trim() || DEFAULT_FIELDS.parcel,
    ...(emptyMode === "keep"
      ? [fieldNames.status.trim() || DEFAULT_FIELDS.status]
      : []),
  ];
  const reserved = new Set(addedFields);
  const sheetColumns = sourceId ? attributeColumns[sourceId] || [] : [];
  const sourceFields = attributeChoices(datasetFields, sheetColumns, reserved);
  const keptSource = sourceFields.filter((column) => !droppedFields.includes(column.name));
  const active = jobs.find((job) => job.status === "running" || job.status === "queued");
  const running = Boolean(active);
  const compileJob = jobs.find(
    (job) => !job.preview && (job.status === "queued" || job.status === "running"),
  );
  const testBar = testProgress(previewJob, now);
  const compilePercent = compileJob ? compileProgress(compileJob) : 0;

  const start = async (preview: boolean) => {
    if (!selected) return;
    setError(null);
    if (preview) {
      setShapes([]);
      setAwaitingTest(true);
    } else {
      setAwaitingCompile(true);
      setJobExpanded(false);
    }
    const res = await fetch(
      `/api/projects/${projectId}/services/microsoft-buildings`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceLayerId: selected.id,
          mode: "new",
          limit: null,
          featureId: preview ? polygon?.featureId : null,
          empty: emptyMode,
          overlap: overlapMode,
          title: outputName.trim() || null,
          heightField: fieldNames.height.trim() || null,
          confidenceField: fieldNames.confidence.trim() || null,
          parcelField: fieldNames.parcel.trim() || null,
          statusField: fieldNames.status.trim() || null,
          columns: keptSource.map((column) => ({
            name: column.name,
            label: column.label,
            kind: column.kind,
            unit: column.unit || null,
          })),
        }),
      },
    );
    const body = (await res.json().catch(() => ({}))) as { detail?: string };
    if (!res.ok) {
      setAwaitingCompile(false);
      setAwaitingTest(false);
      setError(typeof body.detail === "string" ? body.detail : "Could not start");
      return;
    }
    if (!preview) onClose();
  };

  return createPortal(
    <>
      {open ? (
        <div
          className="fixed inset-0 z-[400] flex items-center justify-center bg-zinc-900/25 p-6 backdrop-blur-[2px]"
          role="presentation"
          onPointerDown={(event) => {
            if (event.target !== event.currentTarget) return;
            onClose();
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Services"
            className="flex h-[min(860px,92vh)] w-[min(1120px,calc(100vw-2rem))] min-w-0 flex-col overflow-hidden rounded-lg border border-zinc-200 bg-white shadow-xl"
            onPointerDown={(event) => event.stopPropagation()}
          >
            <header className="flex h-11 shrink-0 items-center justify-between border-b border-zinc-100 px-4">
              <div className="flex min-w-0 items-center gap-2">
                {view === "menu" ? (
                  <Blocks className="size-4 text-zinc-800" strokeWidth={1.75} />
                ) : (
                  <button
                    type="button"
                    onClick={() => setView("menu")}
                    className="inline-flex size-7 items-center justify-center rounded text-zinc-700 hover:bg-zinc-100"
                    aria-label="Back to services"
                  >
                    <ArrowLeft className="size-4" strokeWidth={1.75} />
                  </button>
                )}
                <h2 className="truncate text-sm font-semibold text-zinc-900">
                  {view === "menu"
                    ? "Services"
                    : view === "nws-forecast"
                      ? "NWS Forecast"
                      : "Microsoft Buildings"}
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="inline-flex size-7 items-center justify-center rounded text-zinc-500 hover:bg-zinc-100"
                aria-label="Close Services"
              >
                <X className="size-4" strokeWidth={1.75} />
              </button>
            </header>

            {view === "nws-forecast" ? (
              <NwsForecastPane
                projectId={projectId}
                refreshLayerId={nwsRefreshLayerId}
                onBack={() => {
                  setNwsRefreshLayerId(null);
                  setView("menu");
                }}
                onCompiled={(layer) => {
                  onCompiled({
                    mode: "new",
                    preview: false,
                    buildings: layer.feature_count ?? 0,
                    message: layer.display_title,
                    layer,
                  });
                  setNwsRefreshLayerId(null);
                  setView("menu");
                }}
              />
            ) : view === "menu" ? (
              <div className="grid min-h-0 flex-1 grid-cols-[minmax(16rem,0.85fr)_minmax(0,1.3fr)]">
                <div className="flex min-h-0 flex-col border-r border-zinc-100">
                  <div className="shrink-0 border-b border-zinc-100 px-3 py-2">
                    <input
                      type="search"
                      value={jobQuery}
                      onChange={(event) => setJobQuery(event.target.value)}
                      placeholder="Search Jobs"
                      aria-label="Search Jobs"
                      className="h-8 w-full rounded border border-zinc-200 px-2 text-[13px] outline-none focus:border-zinc-400"
                    />
                  </div>
                  <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto">
                    {jobRows.length ? (
                      <ul className="divide-y divide-zinc-100">
                        {jobRows.map((row) => (
                          <li
                            key={row.key}
                            className={
                              row.finished
                                ? "border-l-4 border-zinc-900 bg-zinc-50 px-3 py-3"
                                : "px-3 py-2.5"
                            }
                          >
                            <p
                              className={
                                row.finished
                                  ? "truncate text-sm font-semibold text-zinc-950"
                                  : "truncate text-[13px] font-medium text-zinc-900"
                              }
                              title={row.title}
                            >
                              {row.title}
                            </p>
                            <div className="mt-0.5 flex items-center justify-between gap-3 text-[11px] text-zinc-500">
                              <span className="truncate" title={row.when || undefined}>
                                {row.when}
                              </span>
                              {row.detail ? (
                                <span className="shrink-0 tabular-nums" title={row.detail}>
                                  {row.detail}
                                </span>
                              ) : null}
                            </div>
                            {row.finished ? (
                              <div className="mt-2 flex flex-wrap gap-1.5">
                                <button
                                  type="button"
                                  title="Delete Job"
                                  aria-label={`Delete Job ${row.title}`}
                                  onClick={() => {
                                    setDismissed((prev) => {
                                      const next = new Set(prev);
                                      next.add(row.key);
                                      return next;
                                    });
                                    onDeleteResult(row.key);
                                  }}
                                  className="inline-flex h-7 items-center gap-1 rounded bg-zinc-900 px-2 text-[11px] font-medium text-white hover:bg-zinc-700"
                                >
                                  <Trash2 className="size-3.5" strokeWidth={1.75} />
                                  Delete Job
                                </button>
                                <button
                                  type="button"
                                  title="Open Table"
                                  aria-label={`Open Table ${row.title}`}
                                  onClick={() => onOpenTable(row.key, row.title)}
                                  className="inline-flex h-7 items-center gap-1 rounded bg-zinc-900 px-2 text-[11px] font-medium text-white hover:bg-zinc-700"
                                >
                                  <Table2 className="size-3.5" strokeWidth={1.75} />
                                  Open Table
                                  {seenLayerIds.includes(row.key) ? null : (
                                    <ServiceNoticeMark />
                                  )}
                                </button>
                                {row.isNws ? (
                                  <button
                                    type="button"
                                    title="Refresh"
                                    aria-label={`Refresh ${row.title}`}
                                    onClick={() => {
                                      setNwsRefreshLayerId(row.key);
                                      setView("nws-forecast");
                                      setError(null);
                                    }}
                                    className="inline-flex h-7 items-center gap-1 rounded bg-zinc-900 px-2 text-[11px] font-medium text-white hover:bg-zinc-700"
                                  >
                                    <RefreshCw className="size-3.5" strokeWidth={1.75} />
                                    Refresh
                                  </button>
                                ) : null}
                              </div>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="px-3 py-6 text-[13px] text-zinc-500">No Jobs</p>
                    )}
                  </div>
                </div>
                <div className="no-scrollbar min-h-0 overflow-y-auto p-4">
                  <input
                    type="search"
                    value={serviceQuery}
                    onChange={(event) => setServiceQuery(event.target.value)}
                    placeholder="Search services"
                    aria-label="Search services"
                    className="mb-3 h-8 w-full rounded border border-zinc-200 px-2 text-[13px] outline-none focus:border-zinc-400"
                  />
                  <div className="grid grid-cols-1 gap-3">
                    {shownServices.map((service) => (
                      <button
                        key={service.id}
                        type="button"
                        onClick={() => {
                          setNwsRefreshLayerId(null);
                          setView(service.id);
                          setError(null);
                        }}
                        className="flex h-28 flex-col items-start justify-between rounded-md border border-zinc-200 px-3 py-3 text-left hover:border-zinc-900"
                      >
                        {service.icon === "nws" ? (
                          <CloudSun className="size-4 text-zinc-900" strokeWidth={1.75} />
                        ) : (
                          <Building2 className="size-4 text-zinc-900" strokeWidth={1.75} />
                        )}
                        <span className="text-sm font-medium text-zinc-900">
                          {service.title}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div className="relative grid min-h-0 flex-1 grid-cols-[minmax(0,3fr)_minmax(18.5rem,1.15fr)]">
                <div className="flex min-h-0 flex-col border-r border-zinc-100">
                  <div
                    ref={pickerHost}
                    className="relative z-30 shrink-0 border-b border-zinc-100 bg-white"
                  >
                    <input
                      type="search"
                      value={pickerOpen ? layerQuery : selected?.title || ""}
                      onPointerDown={() => setPickerOpen(true)}
                      onFocus={() => {
                        setPickerOpen(true);
                        setLayerQuery("");
                      }}
                      onChange={(event) => setLayerQuery(event.target.value)}
                      placeholder="Search Datasets"
                      aria-label="Search Datasets"
                      className="mx-3 my-2 h-9 w-[calc(100%-1.5rem)] rounded border border-zinc-200 px-3 text-[13px] outline-none focus:border-zinc-400"
                    />
                    {pickerOpen ? (
                    <ul className="no-scrollbar absolute inset-x-0 top-full z-10 max-h-52 overflow-y-auto border-b border-zinc-200 bg-white px-2 py-1 shadow">
                      {layers.map((subject) => (
                        <li key={subject.id}>
                          <button
                            type="button"
                            onMouseDown={(event) => event.preventDefault()}
                          onClick={() => {
                            setSourceId(subject.id);
                            setPolygonOffset(storedOffset(projectId, subject.id));
                            setPolygon(null);
                            setCoverage(null);
                            setOutputName(`Buildings In ${subject.title}`);
                            setPickerOpen(false);
                            setLayerQuery("");
                            setSquares(null);
                            setShapes([]);
                            setSide("configuration");
                          }}
                            className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-[13px] ${
                              selected?.id === subject.id
                                ? "bg-zinc-900 text-white"
                                : "text-zinc-900 hover:bg-zinc-100"
                            }`}
                          >
                            <span className="min-w-0 truncate">{subject.title}</span>
                            {subject.featureCount != null ? (
                              <span className="shrink-0 tabular-nums text-[11px]">
                                {subject.featureCount.toLocaleString()}
                              </span>
                            ) : null}
                          </button>
                        </li>
                      ))}
                      {layers.length === 0 ? (
                        <li className="px-2 py-3 text-[13px] text-zinc-900">
                          No Polygon Datasets
                        </li>
                      ) : null}
                    </ul>
                    ) : null}
                  </div>
                  <div className="grid min-h-0 flex-1 grid-cols-2 gap-3 p-3">
                      <div className="relative min-h-0 overflow-hidden rounded border border-zinc-200 bg-zinc-50">
                        {selected && squares ? (
                          <CoverageMap
                            key={selected.id}
                            extent={coverage?.extent || null}
                            squares={squares}
                            studyArea={(studyArea as Geom) || null}
                            paint={footprint}
                          />
                        ) : null}
                        {selected && !squares ? (
                          <div className="absolute inset-0 z-10 flex items-center justify-center bg-white/70 text-[12px] font-medium text-zinc-900 backdrop-blur-md">
                            Loading
                          </div>
                        ) : null}
                      </div>
                      <div className="flex min-h-0 flex-col">
                        <div className="mb-2 flex shrink-0 items-center justify-center gap-2">
                          <button
                            type="button"
                            aria-label="Previous"
                            disabled={polygonOffset <= 0 || polygonLoading}
                            onClick={() =>
                              setPolygonOffset((value) => Math.max(0, value - 1))
                            }
                            className="inline-flex size-7 items-center justify-center rounded border border-zinc-300 text-zinc-900 disabled:opacity-40"
                          >
                            <ChevronLeft className="size-4" strokeWidth={1.75} />
                          </button>
                          <span className="min-w-[9rem] text-center text-[12px] tabular-nums text-zinc-900">
                            {polygon?.total
                              ? `${(polygon.offset ?? 0) + 1} Out Of ${polygon.total.toLocaleString()}`
                              : "—"}
                          </span>
                          <button
                            type="button"
                            aria-label="Next"
                            disabled={
                              !polygon ||
                              polygon.offset + 1 >= polygon.total ||
                              polygonLoading
                            }
                            onClick={() => setPolygonOffset((value) => value + 1)}
                            className="inline-flex size-7 items-center justify-center rounded border border-zinc-300 text-zinc-900 disabled:opacity-40"
                          >
                            <ChevronRight className="size-4" strokeWidth={1.75} />
                          </button>
                        </div>
                        <div className="relative min-h-0 flex-1 overflow-hidden rounded border border-zinc-200 bg-zinc-50">
                          {selected && polygon && !polygonLoading ? (
                          <ParcelMap
                            key={selected.id}
                            featureId={polygon.featureId}
                            bounds={polygon.bounds}
                            polygon={polygon.geometry}
                            buildings={shapes}
                            paint={footprint}
                          />
                          ) : null}
                          {selected && (!polygon || polygonLoading) ? (
                            <div className="absolute inset-0 z-10 flex items-center justify-center bg-white/70 text-[12px] font-medium text-zinc-900 backdrop-blur-md">
                              Loading
                            </div>
                          ) : null}
                        </div>
                      </div>
                    </div>
                </div>
                <div className="flex min-h-0 flex-col">
                  <div className="flex shrink-0 gap-1 bg-zinc-100/80 p-1">
                    {(
                      [
                        ["configuration", "Configuration"],
                        ["attributes", "Attributes"],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setSide(id)}
                        className={`h-7 flex-1 rounded text-[12px] font-medium ${
                          side === id
                            ? "bg-white text-zinc-800 shadow-sm"
                            : "text-zinc-400 hover:text-zinc-600"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  {side === "configuration" ? (
                    <div className="no-scrollbar flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3">
                      <label className="text-[12px] font-medium text-zinc-900">
                        Name
                        <input
                          value={outputName}
                          onChange={(event) => setOutputName(event.target.value)}
                          className="mt-1 h-8 w-full rounded border border-zinc-200 px-2 text-[12px] font-normal outline-none focus:border-zinc-400"
                        />
                      </label>
                      <div className="space-y-1.5">
                        <p className="text-[12px] font-medium text-zinc-900">Fields</p>
                        {(
                          [
                            ["height", "Height"],
                            ["confidence", "Confidence"],
                            ["parcel", "Polygon"],
                            ["status", "Status"],
                          ] as const
                        ).map(([key, label]) => (
                          <input
                            key={key}
                            aria-label={label}
                            value={fieldNames[key]}
                            onChange={(event) =>
                              setFieldNames((current) => ({
                                ...current,
                                [key]: event.target.value,
                              }))
                            }
                            className="h-8 w-full rounded border border-zinc-200 px-2 text-[12px] outline-none focus:border-zinc-400"
                          />
                        ))}
                      </div>
                      <ChoiceToggle
                        label="If No Buildings Found..."
                        value={emptyMode}
                        options={NO_BUILDING_CHOICES}
                        onChange={(id) => setEmptyMode(id as "skip" | "keep")}
                      />
                      <ChoiceToggle
                        label="If Multiple Buildings Found..."
                        value={overlapMode}
                        options={MANY_BUILDING_CHOICES}
                        onChange={(id) =>
                          setOverlapMode(id as "smallest" | "largest" | "each")
                        }
                      />
                    </div>
                  ) : (
                    <div className="no-scrollbar flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-3">
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          className="text-[12px] font-medium text-zinc-600 hover:text-zinc-900"
                          onClick={() => setDroppedFields([])}
                        >
                          Select All
                        </button>
                        <button
                          type="button"
                          className="text-[12px] font-medium text-zinc-600 hover:text-zinc-900"
                          onClick={() => setDroppedFields(sourceFields.map((column) => column.name))}
                        >
                          Unselect All
                        </button>
                      </div>
                      {sourceFields.length ? (
                        <ul className="space-y-1">
                          {sourceFields.map((column) => (
                            <li key={column.label}>
                              <label className="flex items-center gap-2 text-[12px] text-zinc-800">
                                <input
                                  type="checkbox"
                                  checked={!droppedFields.includes(column.name)}
                                  onChange={(event) => {
                                    setDroppedFields((current) =>
                                      event.target.checked
                                        ? current.filter((item) => item !== column.name)
                                        : [...current, column.name],
                                    );
                                  }}
                                />
                                <span className="truncate">{column.label}</span>
                              </label>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-[12px] text-zinc-500">
                          This dataset has no other attributes.
                        </p>
                      )}
                    </div>
                  )}
                  <div className="shrink-0 space-y-2 border-t border-zinc-100 p-3">
                    {showTestBar ? (
                      <div>
                        <div className="flex items-center justify-between gap-3 text-[11px] text-zinc-700">
                          <span>Buildings</span>
                          <span className="shrink-0 tabular-nums">{testBar.label}</span>
                        </div>
                        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-zinc-100">
                          <div
                            className="h-full rounded-full bg-zinc-900 transition-[width] duration-500"
                            style={{ width: `${Math.max(6, testBar.pct)}%` }}
                          />
                        </div>
                      </div>
                    ) : null}
                    {error ? <p className="text-[12px] text-red-700">{error}</p> : null}
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={!polygon?.featureId || running}
                        onClick={() => void start(true)}
                        className="h-8 rounded border border-zinc-900 text-[13px] font-medium text-zinc-900 disabled:opacity-40"
                      >
                        Test
                      </button>
                      <button
                        type="button"
                        disabled={running || !polygon}
                        onClick={() => void start(false)}
                        className="h-8 rounded bg-zinc-900 text-[13px] font-medium text-white disabled:opacity-40"
                      >
                        Compile All
                      </button>
                    </div>
                  </div>
                </div>
                {selected ? null : (
                  <div className="absolute inset-0 z-20 bg-white/20 backdrop-blur-[7px]" />
                )}
              </div>
            )}
          </div>
        </div>
      ) : null}
      {(compileJob || awaitingCompile) && !open && compilePercent < 100 ? (
        <div
          className="fixed right-3 bottom-3 z-[260]"
          onMouseEnter={() => setJobExpanded(true)}
          onMouseLeave={() => setJobExpanded(false)}
        >
          {jobExpanded ? (
            <button
              type="button"
              onClick={onOpen}
              className="w-40 rounded-3xl border border-zinc-200 bg-white p-3 text-left shadow-lg"
            >
              <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-zinc-900">
                <span>Services</span>
                <span className="tabular-nums">{compilePercent}%</span>
              </div>
              <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-zinc-200">
                <div
                  className="h-full bg-zinc-900"
                  style={{ width: `${compilePercent}%` }}
                />
              </div>
            </button>
          ) : (
            <div className="flex size-11 items-center justify-center rounded-full border border-zinc-200 bg-white text-[11px] font-medium tabular-nums text-zinc-900 shadow-md">
              {compilePercent}%
            </div>
          )}
        </div>
      ) : null}
    </>,
    document.body,
  );
}
