import type { DesignTextStyleRun } from "@/lib/design-document";
import { isCsvChipStyleRun } from "@/lib/design-text-runs";
import { getAttrTableSession } from "@/lib/attr-table-session";
import { rowsFromGeoJson } from "@/lib/chart-data";
import {
  orderedSheetOutputFields,
  type SheetSession,
} from "@/lib/sheet-document";
import {
  csvDownloadName,
  downloadCsvText,
  orderCsvColumns,
  rowsToCsv,
} from "@/lib/csv-rows";
import { rankFieldsForDisplay } from "@/lib/field-priority";
import { replaceStorymapRange } from "@/lib/storymap-text-flow";
import type {
  StorymapBlock,
  StorymapDocument,
  StorymapEmbedRef,
  StorymapPublishedBoard,
} from "@/lib/storymap-document";
import { storymapEmbedVisibleLayerIds } from "@/lib/storymap-document";
import type {
  AttributeTableState,
  LayerBlock,
  MapBlock,
  PlaceholderBlock,
  TableBlock,
} from "@/lib/workspace-board";

export { isCsvChipStyleRun } from "@/lib/design-text-runs";

export type CsvSheetOption = { id: string; title: string };

export type CsvSourceOpts = {
  assets?: PlaceholderBlock[] | null;
  maps?: MapBlock[] | null;
  bindLayers?: { id: string; title: string; fields?: string[] }[] | null;
  previewAssetRows?: Record<string, Record<string, unknown>[]> | null;
  geojsonByLayer?: Record<
    string,
    { features?: { properties?: Record<string, unknown> | null }[] } | undefined
  > | null;
  /** Sheet / attribute-table column order keyed by projectLayerId (or table id). */
  csvColumnsByLayer?: Record<string, string[]> | null;
};

export function insertStorymapCsvChip(
  block: StorymapBlock,
  opts: {
    caret: number;
    label: string;
    sourceId: string;
    fontSize?: number;
    fontFamily?: DesignTextStyleRun["fontFamily"];
  },
): { block: StorymapBlock; caretAfter: number } {
  const label = (opts.label || "").trim() || "Download CSV";
  const body = block.body || "";
  const caret = Math.max(0, Math.min(opts.caret, body.length));
  const before = body.slice(0, caret);
  const after = body.slice(caret);
  const prefix = before.length && !before.endsWith("\n") ? "\n" : "";
  const suffix = after.length && !after.startsWith("\n") ? "\n" : "";
  const inserted = prefix + label + suffix;
  const placed = replaceStorymapRange(
    body,
    block.styleRuns,
    caret,
    caret,
    inserted,
  );
  const start = caret + prefix.length;
  const end = start + label.length;
  const chip: DesignTextStyleRun = {
    start,
    end,
    csvSourceId: opts.sourceId,
    fontWeight: 600,
    ...(opts.fontSize != null ? { fontSize: opts.fontSize } : {}),
    ...(opts.fontFamily ? { fontFamily: opts.fontFamily } : {}),
  };
  const styleRuns = [
    ...(placed.styleRuns || []).filter((r) => r.end > r.start),
    chip,
  ];
  return {
    block: { ...block, body: placed.body, styleRuns },
    caretAfter: end + (suffix ? 1 : 0),
  };
}

function tableAsset(
  assets: PlaceholderBlock[] | null | undefined,
  id: string,
): TableBlock | null {
  const asset = (assets || []).find((a) => a.id === id);
  if (asset && "type" in asset && asset.type === "table") {
    return asset as TableBlock;
  }
  return null;
}

function tableForLayer(
  assets: PlaceholderBlock[] | null | undefined,
  layerId: string,
): TableBlock | null {
  for (const a of assets || []) {
    if (
      "type" in a &&
      a.type === "table" &&
      (a as TableBlock).projectLayerId === layerId
    ) {
      return a as TableBlock;
    }
  }
  return null;
}

function titleForCsvSource(sourceId: string, opts: CsvSourceOpts): string {
  const table = tableAsset(opts.assets, sourceId);
  if (table?.title) return table.title;
  for (const m of opts.maps || []) {
    const entry = (m.stack || []).find((e) => e.projectLayerId === sourceId);
    if (entry?.title) return entry.title;
  }
  const bind = (opts.bindLayers || []).find((l) => l.id === sourceId);
  if (bind?.title) return bind.title;
  const byLayer = tableForLayer(opts.assets, sourceId);
  return byLayer?.title || "dataset";
}

function attrSessionColumnOrder(layerId: string): string[] {
  const sess = getAttrTableSession(layerId);
  const order = sess.columnOrder?.filter(Boolean) || [];
  const pinned = sess.pinnedFields?.filter(Boolean) || [];
  if (!order.length && !pinned.length) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const f of [...pinned, ...order]) {
    if (!f || seen.has(f)) continue;
    seen.add(f);
    out.push(f);
  }
  return out;
}

function rowKeys(rows: Record<string, unknown>[]): string[] {
  const seen = new Set<string>();
  const keys: string[] = [];
  for (const row of rows) {
    for (const k of Object.keys(row)) {
      if (!k || k.startsWith("__") || seen.has(k)) continue;
      seen.add(k);
      keys.push(k);
    }
  }
  return keys;
}

function columnsForCsvSource(
  sourceId: string,
  layerId: string,
  rows: Record<string, unknown>[],
  opts: CsvSourceOpts,
): string[] | undefined {
  const table = tableAsset(opts.assets, sourceId);
  const preferred =
    opts.csvColumnsByLayer?.[layerId] ||
    opts.csvColumnsByLayer?.[sourceId] ||
    table?.visibleFields ||
    tableForLayer(opts.assets, layerId)?.visibleFields ||
    attrSessionColumnOrder(layerId);
  const available = rowKeys(rows);
  if (preferred?.length) {
    const aligned = orderCsvColumns(preferred, available.length ? available : preferred);
    if (aligned.length) return aligned;
  }
  if (!available.length) return preferred;
  return rankFieldsForDisplay(available, { rows });
}

export function rowsForCsvSource(
  sourceId: string,
  opts: CsvSourceOpts,
): { rows: Record<string, unknown>[]; title: string; columns?: string[] } {
  const table = tableAsset(opts.assets, sourceId);
  const layerId = table?.projectLayerId || sourceId;
  const titled = titleForCsvSource(sourceId, opts);
  const preview =
    opts.previewAssetRows?.[sourceId] || opts.previewAssetRows?.[layerId];
  let rows: Record<string, unknown>[] = [];
  if (preview?.length) rows = preview;
  else if (table?.snapshotRows?.length) rows = table.snapshotRows;
  else {
    const gj =
      opts.geojsonByLayer?.[layerId] || opts.geojsonByLayer?.[sourceId] || null;
    if (gj?.features?.length) rows = rowsFromGeoJson(gj);
  }
  const columns = columnsForCsvSource(sourceId, layerId, rows, opts);
  return { rows, title: titled, columns };
}

export function downloadCsvForSource(
  sourceId: string,
  opts: CsvSourceOpts,
): boolean {
  const { rows, title, columns } = rowsForCsvSource(sourceId, opts);
  const csv = rowsToCsv(rows, columns);
  if (!csv) return false;
  downloadCsvText(csvDownloadName(title), csv);
  return true;
}

export function boardCsvSourceOpts(
  board: StorymapPublishedBoard | null | undefined,
): CsvSourceOpts {
  if (!board) return {};
  return {
    assets: board.assets,
    maps: board.maps,
    previewAssetRows: board.previewAssetRows,
    geojsonByLayer: board.geojsonByLayer,
    csvColumnsByLayer: board.csvColumnsByLayer,
  };
}

function takeMapRef(
  ref: StorymapEmbedRef | null | undefined,
  into: Set<string>,
) {
  if (ref?.kind === "map" && ref.blockId) into.add(ref.blockId);
}

function storymapMapIds(doc: StorymapDocument | null | undefined): Set<string> {
  const ids = new Set<string>();
  if (!doc) return ids;
  for (const b of doc.blocks) {
    takeMapRef(b.embedRef, ids);
    takeMapRef(b.swipe?.left, ids);
    takeMapRef(b.swipe?.right, ids);
    for (const s of b.slides || []) takeMapRef(s.embedRef, ids);
  }
  return ids;
}

function overlayForMap(
  doc: StorymapDocument | null | undefined,
  mapId: string,
): string[] | null | undefined {
  if (!doc) return undefined;
  const refs: StorymapEmbedRef[] = [];
  for (const b of doc.blocks) {
    if (b.embedRef) refs.push(b.embedRef);
    if (b.swipe?.left) refs.push(b.swipe.left);
    if (b.swipe?.right) refs.push(b.swipe.right);
    for (const s of b.slides || []) {
      if (s.embedRef) refs.push(s.embedRef);
    }
  }
  const hit = refs.find((r) => r.kind === "map" && r.blockId === mapId);
  return hit?.visibleLayerIds;
}

function addLayerSheet(
  out: Map<string, string>,
  id: string,
  title: string,
) {
  if (!id || out.has(id)) return;
  out.set(id, title.trim() || "Untitled sheet");
}

/** Sheets = active map-layer attribute tables, then board Table cards. */
export function listStorymapCsvSheets(opts: {
  document?: StorymapDocument | null;
  maps?: MapBlock[] | null;
  assets?: PlaceholderBlock[] | null;
  bindLayers?: { id: string; title: string }[] | null;
  geojsonByLayer?: CsvSourceOpts["geojsonByLayer"];
  overlays?: {
    projectLayerId?: string;
    title?: string;
    visible?: boolean;
    kind?: string;
  }[] | null;
}): CsvSheetOption[] {
  const out = new Map<string, string>();
  const maps = opts.maps || [];
  const bindTitle = (id: string) =>
    (opts.bindLayers || []).find((l) => l.id === id)?.title || "";

  const addFromMap = (
    map: MapBlock,
    mode: "storymap" | "board",
    overlay?: string[] | null,
  ) => {
    const stack = map.stack || [];
    const stackIds = stack.map((e) => e.projectLayerId).filter(Boolean);
    const extra = (map.overlayLayerIds || []).filter(Boolean);
    const allIds = [...new Set([...stackIds, ...extra])];
    if (!allIds.length) return;
    const onCard = new Set(
      mode === "storymap"
        ? storymapEmbedVisibleLayerIds(overlay, allIds)
        : stack
            .filter((e) => e.visible !== false)
            .map((e) => e.projectLayerId)
            .concat(extra),
    );
    for (const id of allIds) {
      if (!onCard.has(id)) continue;
      const entry = stack.find((e) => e.projectLayerId === id);
      addLayerSheet(out, id, entry?.title || bindTitle(id) || "Untitled sheet");
    }
  };

  const storyMaps = storymapMapIds(opts.document);
  for (const m of maps) {
    if (!storyMaps.has(m.id)) continue;
    addFromMap(m, "storymap", overlayForMap(opts.document, m.id));
  }
  for (const m of maps) {
    if (storyMaps.has(m.id)) continue;
    addFromMap(m, "board");
  }

  for (const ov of opts.overlays || []) {
    if (ov.kind === "markers" || ov.visible === false || !ov.projectLayerId) {
      continue;
    }
    addLayerSheet(
      out,
      ov.projectLayerId,
      ov.title || bindTitle(ov.projectLayerId) || "Untitled sheet",
    );
  }

  if (!out.size) {
    for (const l of opts.bindLayers || []) {
      const gj = opts.geojsonByLayer?.[l.id];
      if (gj?.features?.length) addLayerSheet(out, l.id, l.title);
    }
  }

  for (const a of opts.assets || []) {
    if (!("type" in a) || a.type !== "table") continue;
    const table = a as TableBlock;
    const id = table.projectLayerId || table.id;
    addLayerSheet(out, id, table.title || "Untitled sheet");
  }

  return [...out].map(([id, title]) => ({ id, title }));
}

export function storymapCsvSourceIds(doc: StorymapDocument): string[] {
  const ids = new Set<string>();
  for (const b of doc.blocks) {
    for (const r of b.styleRuns || []) {
      if (isCsvChipStyleRun(r) && r.csvSourceId) ids.add(r.csvSourceId);
    }
  }
  return [...ids];
}

function sheetFieldNames(session: SheetSession): string[] {
  return orderedSheetOutputFields(session)
    .map((f) => f.name)
    .filter((n) => n && !n.startsWith("__"));
}

function putSheetColumns(
  out: Record<string, string[]>,
  layerId: string | null | undefined,
  columns: string[],
) {
  if (!layerId || !columns.length) return;
  out[layerId] = columns;
}

/** Live sheet / attribute-table column order for Storymap CSV chips. */
export function workspaceSheetColumnsByLayer(snap: {
  tabs?: {
    cleanAi?: SheetSession | null;
    layerBlocks?: LayerBlock[];
  }[];
  libraryTabs?: {
    cleanAi?: SheetSession | null;
    layerBlocks?: LayerBlock[];
  }[];
  attributeTables?: AttributeTableState[];
}): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  const tabs = [...(snap.tabs || []), ...(snap.libraryTabs || [])];

  for (const tab of tabs) {
    for (const lb of tab.layerBlocks || []) {
      const id = lb.projectLayerId || lb.derivedLayerId || null;
      if (lb.attrVisibleFields?.length) {
        putSheetColumns(out, id, lb.attrVisibleFields);
      }
    }
  }

  for (const table of snap.attributeTables || []) {
    const sessOrder = [
      ...(table.session?.pinnedFields || []),
      ...(table.session?.columnOrder || table.visibleFields || []),
    ].filter(Boolean);
    const seen = new Set<string>();
    const cols: string[] = [];
    for (const f of sessOrder) {
      if (seen.has(f)) continue;
      seen.add(f);
      cols.push(f);
    }
    putSheetColumns(out, table.projectLayerId, cols);
    if (table.cleanAi) {
      putSheetColumns(
        out,
        table.projectLayerId,
        sheetFieldNames(table.cleanAi),
      );
    }
  }

  for (const tab of tabs) {
    const session = tab.cleanAi;
    if (!session) continue;
    putSheetColumns(out, session.outputLayerId, sheetFieldNames(session));
    if (!session.outputLayerId) {
      for (const source of session.sources || []) {
        putSheetColumns(out, source.projectLayerId, sheetFieldNames(session));
      }
    }
    for (const sheet of session.sheets || []) {
      const cols = sheetFieldNames({
        ...session,
        outputFields: sheet.outputFields,
        geometryFieldId: sheet.geometryFieldId,
        primaryFieldId: sheet.primaryFieldId,
      });
      putSheetColumns(out, sheet.outputLayerId, cols);
      if (!sheet.outputLayerId) {
        for (const source of sheet.sources || []) {
          putSheetColumns(out, source.projectLayerId, cols);
        }
      }
    }
  }

  return out;
}

