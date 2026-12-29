/** Detect spatial upload kind and package bare FileGDB folders as .gdb.zip. */

import { peekCsvFile } from "@/lib/csv-points";

export type SpatialFileKind =
  | "geojson"
  | "geopackage"
  | "shapefile"
  | "csv"
  | "filegdb"
  | "geotiff";

export type SpatialCoverageKind = "vector" | "raster";

export const RASTER_INGEST_NOT_READY =
  "This Raster Could Not Be Opened For Catalog Ingest. Use GeoTIFF If This Is A File Geodatabase Grid We Cannot Read.";

export type PreparedSpatialUpload = {
  file: File;
  kind: SpatialFileKind;
  label: string;
  coverageKind?: SpatialCoverageKind;
  csv?: {
    columns: string[];
    suggestedLat: string | null;
    suggestedLon: string | null;
  };
};

/** Private, group, and workspace uploads. Matches API `catalog_remote_max_bytes` (1 GiB). */
export const SPATIAL_UPLOAD_MAX_BYTES = 1_073_741_824;
/** Admin Catalog file uploads. Matches API `catalog_admin_upload_max_bytes` (3 GiB). */
export const SPATIAL_ADMIN_UPLOAD_MAX_BYTES = 3 * SPATIAL_UPLOAD_MAX_BYTES;

export function spatialUploadLimitLabel(maxBytes: number): string {
  const gb = maxBytes / SPATIAL_UPLOAD_MAX_BYTES;
  if (Number.isInteger(gb) && gb >= 1) return `${gb} GB`;
  return `${Math.max(1, Math.round(maxBytes / (1024 * 1024)))} MB`;
}

export function spatialUploadTooLargeMessage(maxBytes: number): string {
  return `This File Is Larger Than ${spatialUploadLimitLabel(maxBytes)}`;
}

const SPATIAL_ACCEPT =
  ".geojson,.json,.gpkg,.zip,.gdb.zip,.csv,.tif,.tiff,.img,application/geo+json,application/json,application/zip,image/tiff,text/csv";

export function spatialUploadAccept(): string {
  return SPATIAL_ACCEPT;
}

export function detectSpatialFileKind(fileName: string): SpatialFileKind | null {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".csv")) return "csv";
  if (
    lower.endsWith(".tif") ||
    lower.endsWith(".tiff") ||
    lower.endsWith(".geotiff") ||
    lower.endsWith(".img")
  ) {
    return "geotiff";
  }
  if (lower.endsWith(".gpkg")) return "geopackage";
  if (lower.endsWith(".geojson") || lower.endsWith(".json")) return "geojson";
  if (
    lower.endsWith(".gdb.zip") ||
    lower.includes(".gdb.zip") ||
    lower.endsWith("_gdb.zip") ||
    lower.endsWith("gdb.zip")
  ) {
    return "filegdb";
  }
  if (lower.endsWith(".zip")) return "shapefile";
  return null;
}

export function zipListingLooksLikeFileGdb(names: string[]): boolean {
  return names.some((name) => {
    const n = name.toLowerCase().replace(/\\/g, "/");
    return n.includes(".gdb/") || n.endsWith(".gdb") || n.endsWith(".gdb/");
  });
}

const FOOTPRINT_MIN_GRID_BYTES = 8_000_000;
const FOOTPRINT_SIZE_RATIO = 8;

/** A GeoTIFF that dwarfs the shapefile is the dataset. The shapefile is its outline. */
export function zipRasterDominatesShapefile(
  entries: { name: string; uncompressedSize: number }[],
): boolean {
  let grid = 0;
  let shp = 0;
  let gdb = false;
  for (const entry of entries) {
    const name = entry.name.toLowerCase().replace(/\\/g, "/");
    if (name.includes(".gdb/") || name.endsWith(".gdb") || name.endsWith(".gdb/")) {
      gdb = true;
    }
    const size = entry.uncompressedSize || 0;
    if (name.endsWith(".tif") || name.endsWith(".tiff") || name.endsWith(".img")) {
      grid = Math.max(grid, size);
    } else if (name.endsWith(".shp")) {
      shp = Math.max(shp, size);
    }
  }
  if (gdb || grid <= 0 || shp <= 0) return false;
  return grid >= FOOTPRINT_MIN_GRID_BYTES && grid >= shp * FOOTPRINT_SIZE_RATIO;
}

export function zipListingLooksLikeRasterOnly(names: string[]): boolean {
  const lowered = names.map((name) => name.toLowerCase().replace(/\\/g, "/"));
  if (lowered.some((n) => n.endsWith(".shp"))) return false;
  if (lowered.some((n) => n.includes("fras_"))) return true;
  const rasterFile = lowered.some((n) =>
    n.endsWith(".tif") || n.endsWith(".tiff") || n.endsWith(".img") || n.endsWith(".ovr"),
  );
  const hasGdb = zipListingLooksLikeFileGdb(names);
  return rasterFile && !hasGdb;
}

export function zipBytesLookLikeRasterGdb(bytes: Uint8Array): boolean {
  const latin = new TextDecoder("latin1").decode(bytes).toLowerCase();
  if (
    latin.includes("fras_") ||
    latin.includes("pixeltype") ||
    latin.includes("rasterband")
  ) {
    return true;
  }
  const utf16 = new TextDecoder("utf-16le").decode(bytes).toLowerCase();
  return (
    utf16.includes("fras_") ||
    utf16.includes("pixeltype") ||
    utf16.includes("rasterband")
  );
}

/** Scan ZIP local/central header bytes for a `.gdb/` path (mixed ESRI bundles). */
export function zipBytesLookLikeFileGdb(bytes: Uint8Array): boolean {
  const text = new TextDecoder("latin1").decode(bytes);
  return /\.gdb[\\/]/i.test(text);
}

function u32le(buf: Uint8Array, offset: number): number {
  return (
    (buf[offset] || 0) |
    ((buf[offset + 1] || 0) << 8) |
    ((buf[offset + 2] || 0) << 16) |
    ((buf[offset + 3] || 0) << 24)
  ) >>> 0;
}

function u16le(buf: Uint8Array, offset: number): number {
  return (buf[offset] || 0) | ((buf[offset + 1] || 0) << 8);
}

function findZipEocd(buf: Uint8Array): number {
  for (let i = buf.length - 22; i >= 0; i -= 1) {
    if (
      buf[i] === 0x50 &&
      buf[i + 1] === 0x4b &&
      buf[i + 2] === 0x05 &&
      buf[i + 3] === 0x06
    ) {
      return i;
    }
  }
  return -1;
}

type ZipCdEntry = {
  name: string;
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
};

function parseZipCentralDirectory(cd: Uint8Array): ZipCdEntry[] {
  const entries: ZipCdEntry[] = [];
  const dec = new TextDecoder("latin1");
  let i = 0;
  while (i + 46 <= cd.length) {
    if (
      cd[i] !== 0x50 ||
      cd[i + 1] !== 0x4b ||
      cd[i + 2] !== 0x01 ||
      cd[i + 3] !== 0x02
    ) {
      break;
    }
    const method = u16le(cd, i + 10);
    const compressedSize = u32le(cd, i + 20);
    const uncompressedSize = u32le(cd, i + 24);
    const nameLen = u16le(cd, i + 28);
    const extraLen = u16le(cd, i + 30);
    const commentLen = u16le(cd, i + 32);
    const localHeaderOffset = u32le(cd, i + 42);
    const start = i + 46;
    const end = start + nameLen;
    if (end > cd.length) break;
    entries.push({
      name: dec.decode(cd.subarray(start, end)),
      method,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });
    i = end + extraLen + commentLen;
  }
  return entries;
}

function parseZipCentralDirectoryNames(cd: Uint8Array): string[] {
  return parseZipCentralDirectory(cd).map((entry) => entry.name);
}

async function peekZipCdEntries(file: File): Promise<ZipCdEntry[]> {
  const tailLen = Math.min(file.size, 262_144);
  const tail = new Uint8Array(
    await file.slice(file.size - tailLen).arrayBuffer(),
  );
  const eocd = findZipEocd(tail);
  if (eocd < 0) return [];
  const cdSize = u32le(tail, eocd + 12);
  const cdOffset = u32le(tail, eocd + 16);
  if (!(cdSize > 0 && cdSize < 32_000_000 && cdOffset < file.size)) return [];
  const cdEnd = Math.min(file.size, cdOffset + cdSize);
  const cd = new Uint8Array(await file.slice(cdOffset, cdEnd).arrayBuffer());
  return parseZipCentralDirectory(cd);
}

async function inflateRawDeflate(data: Uint8Array): Promise<Uint8Array | null> {
  if (typeof DecompressionStream === "undefined") return null;
  try {
    const copy = new ArrayBuffer(data.byteLength);
    new Uint8Array(copy).set(data);
    const stream = new Blob([copy]).stream().pipeThrough(
      new DecompressionStream("deflate-raw"),
    );
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    return null;
  }
}

async function readZipEntryPrefix(
  file: File,
  entry: ZipCdEntry,
  maxBytes: number,
): Promise<Uint8Array | null> {
  if (entry.compressedSize <= 0) return null;
  const header = new Uint8Array(
    await file
      .slice(entry.localHeaderOffset, entry.localHeaderOffset + 30)
      .arrayBuffer(),
  );
  if (
    header.length < 30 ||
    header[0] !== 0x50 ||
    header[1] !== 0x4b ||
    header[2] !== 0x03 ||
    header[3] !== 0x04
  ) {
    return null;
  }
  const nameLen = u16le(header, 26);
  const extraLen = u16le(header, 28);
  const dataStart = entry.localHeaderOffset + 30 + nameLen + extraLen;
  const take = Math.min(entry.compressedSize, 1_048_576);
  const compressed = new Uint8Array(
    await file.slice(dataStart, dataStart + take).arrayBuffer(),
  );
  if (entry.method === 0) return compressed.slice(0, maxBytes);
  if (entry.method === 8) {
    const raw = await inflateRawDeflate(compressed);
    return raw ? raw.slice(0, maxBytes) : null;
  }
  return null;
}

async function peekZipMembersLookLikeRaster(file: File): Promise<boolean> {
  const entries = await peekZipCdEntries(file);
  if (!entries.length) return false;
  const gdbTables = entries
    .filter((entry) => {
      const name = entry.name.toLowerCase().replace(/\\/g, "/");
      return (
        name.includes(".gdb/") &&
        (name.endsWith(".gdbtable") ||
          name.endsWith(".gdbtablx") ||
          name.includes("fras_"))
      );
    })
    .sort((a, b) => a.uncompressedSize - b.uncompressedSize)
    .slice(0, 24);
  for (const entry of gdbTables) {
    if (entry.name.toLowerCase().includes("fras_")) return true;
    if (entry.uncompressedSize > 2_000_000) continue;
    const chunk = await readZipEntryPrefix(file, entry, 131_072);
    if (chunk && zipBytesLookLikeRasterGdb(chunk)) return true;
  }
  return false;
}

async function peekZipEntryNames(file: File): Promise<string[]> {
  const tailLen = Math.min(file.size, 262_144);
  const tailStart = file.size - tailLen;
  const tail = new Uint8Array(await file.slice(tailStart).arrayBuffer());
  const eocd = findZipEocd(tail);
  if (eocd >= 0) {
    const cdSize = u32le(tail, eocd + 12);
    const cdOffset = u32le(tail, eocd + 16);
    if (cdSize > 0 && cdSize < 32_000_000 && cdOffset < file.size) {
      const cdEnd = Math.min(file.size, cdOffset + cdSize);
      const cd = new Uint8Array(await file.slice(cdOffset, cdEnd).arrayBuffer());
      const names = parseZipCentralDirectoryNames(cd);
      if (names.length) return names;
    }
  }
  const headLen = Math.min(file.size, 262_144);
  const head = new Uint8Array(await file.slice(0, headLen).arrayBuffer());
  const blob = new TextDecoder("latin1").decode(
    file.size <= headLen ? head : concatBytes([head, tail]),
  );
  const found = blob.match(/[^\0\r\n]{1,180}\.(?:shp|dbf|shx|gpkg|gdb|geojson|json)/gi);
  return found || [];
}

async function peekZipLooksLikeFileGdb(file: File): Promise<boolean> {
  const names = await peekZipEntryNames(file);
  if (zipListingLooksLikeFileGdb(names)) return true;
  const headLen = Math.min(file.size, 262_144);
  const head = new Uint8Array(await file.slice(0, headLen).arrayBuffer());
  if (zipBytesLookLikeFileGdb(head)) return true;
  if (file.size <= headLen) return false;
  const tailLen = Math.min(file.size, 131_072);
  const tail = new Uint8Array(
    await file.slice(file.size - tailLen).arrayBuffer(),
  );
  return zipBytesLookLikeFileGdb(tail);
}

async function peekZipSpatialKind(
  file: File,
): Promise<"filegdb" | "shapefile" | null> {
  if (file.size < 4) return null;
  const magic = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  if (magic[0] !== 0x50 || magic[1] !== 0x4b) return null;
  const names = await peekZipEntryNames(file);
  if (zipListingLooksLikeFileGdb(names)) return "filegdb";
  const hasShp = names.some((name) =>
    name.toLowerCase().replace(/\\/g, "/").endsWith(".shp"),
  );
  if (hasShp) return "shapefile";
  if (await peekZipLooksLikeFileGdb(file)) return "filegdb";
  return null;
}

async function peekZipCoverageKind(
  file: File,
  deep = true,
): Promise<SpatialCoverageKind> {
  if (file.size < 4) return "vector";
  const magic = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  if (magic[0] !== 0x50 || magic[1] !== 0x4b) return "vector";
  const entries = await peekZipCdEntries(file);
  if (zipRasterDominatesShapefile(entries)) return "raster";
  const names = entries.length
    ? entries.map((entry) => entry.name)
    : await peekZipEntryNames(file);
  const hasShp = names.some((name) =>
    name.toLowerCase().replace(/\\/g, "/").endsWith(".shp"),
  );
  if (hasShp) return "vector";
  if (zipListingLooksLikeRasterOnly(names)) return "raster";
  // Queue checks only need the zip listing. Opening geodatabase tables is ingest work.
  if (!deep) return "vector";
  const headLen = Math.min(file.size, 2_097_152);
  const head = new Uint8Array(await file.slice(0, headLen).arrayBuffer());
  if (zipBytesLookLikeRasterGdb(head)) return "raster";
  if (await peekZipMembersLookLikeRaster(file)) return "raster";
  if (file.size <= headLen) return "vector";
  const tailLen = Math.min(file.size, 262_144);
  const tail = new Uint8Array(
    await file.slice(file.size - tailLen).arrayBuffer(),
  );
  return zipBytesLookLikeRasterGdb(tail) ? "raster" : "vector";
}

async function validateGeojsonFile(file: File): Promise<string | null> {
  const text = await file.slice(0, Math.min(file.size, 8192)).text();
  const trimmed = text.trim();
  if (!(trimmed.startsWith("{") || trimmed.startsWith("["))) {
    return "That File Is Not GeoJSON";
  }
  if (
    !/"type"\s*:\s*"(FeatureCollection|Feature|Point|LineString|Polygon|MultiPoint|MultiLineString|MultiPolygon|GeometryCollection)"/i.test(
      text,
    )
  ) {
    return "That JSON Is Not A GeoJSON Feature Or FeatureCollection";
  }
  return null;
}

async function validateGpkgFile(file: File): Promise<string | null> {
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const sig = new TextDecoder("ascii").decode(head);
  if (!sig.startsWith("SQLite format 3")) {
    return "That File Is Not A GeoPackage";
  }
  return null;
}

async function validateGeotiffFile(file: File): Promise<string | null> {
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  const le = head[0] === 0x49 && head[1] === 0x49 && head[2] === 0x2a && head[3] === 0x00;
  const be = head[0] === 0x4d && head[1] === 0x4d && head[2] === 0x00 && head[3] === 0x2a;
  if (!le && !be) return "That File Is Not A GeoTIFF";
  return null;
}

async function validatePreparedKind(
  file: File,
  kind: SpatialFileKind,
): Promise<SpatialFileKind> {
  if (kind === "geojson") {
    const err = await validateGeojsonFile(file);
    if (err) throw new Error(err);
    return kind;
  }
  if (kind === "geopackage") {
    const err = await validateGpkgFile(file);
    if (err) throw new Error(err);
    return kind;
  }
  if (kind === "geotiff") {
    const err = await validateGeotiffFile(file);
    if (err) throw new Error(err);
    return kind;
  }
  if (kind === "shapefile" || kind === "filegdb") {
    const zipKind = await peekZipSpatialKind(file);
    if (zipKind) return zipKind;
    throw new Error(
      "ZIP Must Contain A Shapefile (.shp) Or A File Geodatabase Folder (.gdb)",
    );
  }
  return kind;
}

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i += 1) {
    crc ^= data[i]!;
    for (let j = 0; j < 8; j += 1) {
      const mask = -(crc & 1);
      crc = (crc >>> 1) ^ (0xedb88320 & mask);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function u16(n: number): Uint8Array {
  const b = new Uint8Array(2);
  b[0] = n & 0xff;
  b[1] = (n >>> 8) & 0xff;
  return b;
}

function u32(n: number): Uint8Array {
  const b = new Uint8Array(4);
  b[0] = n & 0xff;
  b[1] = (n >>> 8) & 0xff;
  b[2] = (n >>> 16) & 0xff;
  b[3] = (n >>> 24) & 0xff;
  return b;
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/** Build an uncompressed ZIP (STORE) from path → bytes. */
export function buildStoreZip(
  entries: { path: string; data: Uint8Array }[],
): Blob {
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = new TextEncoder().encode(entry.path.replace(/\\/g, "/"));
    const data = entry.data;
    const crc = crc32(data);
    const localHeader = concatBytes([
      u32(0x04034b50),
      u16(20),
      u16(0),
      u16(0), // STORE
      u16(0),
      u16(0),
      u32(crc),
      u32(data.length),
      u32(data.length),
      u16(nameBytes.length),
      u16(0),
      nameBytes,
    ]);
    localParts.push(localHeader, data);

    const central = concatBytes([
      u32(0x02014b50),
      u16(20),
      u16(20),
      u16(0),
      u16(0),
      u16(0),
      u16(0),
      u32(crc),
      u32(data.length),
      u32(data.length),
      u16(nameBytes.length),
      u16(0),
      u16(0),
      u16(0),
      u16(0),
      u32(0),
      u32(offset),
      nameBytes,
    ]);
    centralParts.push(central);
    offset += localHeader.length + data.length;
  }

  const centralDir = concatBytes(centralParts);
  const end = concatBytes([
    u32(0x06054b50),
    u16(0),
    u16(0),
    u16(entries.length),
    u16(entries.length),
    u32(centralDir.length),
    u32(offset),
    u16(0),
  ]);

  const bytes = concatBytes([...localParts, centralDir, end]);
  return new Blob([bytes as BlobPart], {
    type: "application/zip",
  });
}

function gdbRootName(files: File[]): string {
  for (const file of files) {
    const rel = (file as File & { webkitRelativePath?: string })
      .webkitRelativePath;
    if (rel) {
      const parts = rel.split(/[/\\]/).filter(Boolean);
      const gdbIdx = parts.findIndex((p) => p.toLowerCase().endsWith(".gdb"));
      if (gdbIdx >= 0) return parts[gdbIdx]!;
    }
  }
  const first = files[0]?.name || "upload.gdb";
  return first.toLowerCase().endsWith(".gdb") ? first : "upload.gdb";
}

const GDB_INNER_EXT =
  /\.(gdbtable|gdbtablx|gdbindexes|atx|spx|horizon|freelist|gdb)$/i;

function isGdbLockName(name: string): boolean {
  return name.toLowerCase().endsWith(".lock");
}

function gdbEntryPath(file: File, root: string): string | null {
  const rel =
    (file as File & { webkitRelativePath?: string }).webkitRelativePath ||
    file.name;
  const parts = rel.split(/[/\\]/).filter(Boolean);
  const gdbIdx = parts.findIndex((p) => p.toLowerCase().endsWith(".gdb"));
  if (gdbIdx >= 0) {
    const nested = parts.slice(gdbIdx).join("/");
    return isGdbLockName(nested) ? null : nested;
  }
  const base = parts.at(-1) || file.name;
  if (isGdbLockName(base)) return null;
  if (
    GDB_INNER_EXT.test(base) ||
    base.toLowerCase() === "gdb" ||
    base.toLowerCase() === "timestamps"
  ) {
    return `${root}/${base}`;
  }
  // Shapefile / .lyrx sitting next to the .gdb in a mixed ESRI download.
  return null;
}

function looksLikeLooseGdbContents(files: File[]): boolean {
  if (files.length < 2) return false;
  const names = files.map((f) => f.name.toLowerCase());
  const tableCount = names.filter((n) => n.endsWith(".gdbtable")).length;
  if (tableCount < 1) return false;
  return (
    names.some((n) => n === "gdb" || n === "timestamps") ||
    names.some((n) => n.endsWith(".gdbtablx")) ||
    names.filter((n) => GDB_INNER_EXT.test(n)).length >= 3
  );
}

function fileLooksLikeGdbMember(file: File): boolean {
  const rel = (
    (file as File & { webkitRelativePath?: string }).webkitRelativePath ||
    file.name
  ).toLowerCase();
  if (
    rel.includes(".gdb/") ||
    rel.includes(".gdb\\") ||
    rel.endsWith(".gdb")
  ) {
    return true;
  }
  const base = rel.split(/[/\\]/).pop() || rel;
  return (
    GDB_INNER_EXT.test(base) ||
    base === "gdb" ||
    base === "timestamps"
  );
}

function isGdbFolderSelection(files: File[]): boolean {
  if (files.length < 2) return false;
  if (looksLikeLooseGdbContents(files)) return true;
  return files.some((file) => fileLooksLikeGdbMember(file));
}

function partitionGdbMembers(files: File[]): {
  gdbFiles: File[];
  otherFiles: File[];
} {
  const gdbFiles: File[] = [];
  const otherFiles: File[] = [];
  for (const file of files) {
    const kind = detectSpatialFileKind(file.name);
    if (kind && kind !== "filegdb") {
      otherFiles.push(file);
      continue;
    }
    if (fileLooksLikeGdbMember(file)) gdbFiles.push(file);
    else otherFiles.push(file);
  }
  return { gdbFiles, otherFiles };
}

async function zipGdbFolder(files: File[]): Promise<File> {
  const root = gdbRootName(files);
  const entries: { path: string; data: Uint8Array }[] = [];
  for (const file of files) {
    const nested = gdbEntryPath(file, root);
    if (!nested) continue;
    const buf = new Uint8Array(await file.arrayBuffer());
    entries.push({ path: nested, data: buf });
  }
  if (!entries.length) {
    throw new Error("File Geodatabase folder is empty");
  }
  const blob = buildStoreZip(entries);
  const zipName = root.toLowerCase().endsWith(".gdb")
    ? `${root}.zip`
    : `${root}.gdb.zip`;
  return new File([blob], zipName, { type: "application/zip" });
}

export type PrepareSpatialOptions = {
  /** When false, raster vs vector uses zip entry names only. */
  deepCoverage?: boolean;
};

/**
 * One queue row per file. A dropped .gdb folder stays a single group.
 */
export function splitSpatialUploadGroups(files: File[]): File[][] {
  const { gdbFiles, otherFiles } = partitionGdbMembers(files);
  const groups: File[][] = [];
  if (gdbFiles.length && isGdbFolderSelection(gdbFiles)) groups.push(gdbFiles);
  else {
    for (const file of gdbFiles) groups.push([file]);
  }
  for (const file of otherFiles) groups.push([file]);
  return groups;
}

/**
 * Turn a file picker / folder picker selection into one uploadable File
 * the API already understands (including bare .gdb folders → .gdb.zip).
 */
export async function prepareSpatialUpload(
  files: FileList | File[] | null,
  maxBytes: number = SPATIAL_UPLOAD_MAX_BYTES,
  options?: PrepareSpatialOptions,
): Promise<PreparedSpatialUpload | null> {
  if (!files || files.length === 0) return null;
  const list = Array.from(files);

  if (isGdbFolderSelection(list)) {
    const zipped = await zipGdbFolder(list);
    if (zipped.size > maxBytes) {
      throw new Error(spatialUploadTooLargeMessage(maxBytes));
    }
    return {
      file: zipped,
      kind: "filegdb",
      label: `${zipped.name} (File Geodatabase folder)`,
      coverageKind: await peekZipCoverageKind(zipped, options?.deepCoverage !== false),
    };
  }

  const file = list[0]!;
  if (file.size <= 0) {
    throw new Error("That File Is Empty");
  }
  if (file.size > maxBytes) {
    throw new Error(spatialUploadTooLargeMessage(maxBytes));
  }
  let kind = detectSpatialFileKind(file.name);
  if (!kind) {
    if (GDB_INNER_EXT.test(file.name) || file.name.toLowerCase() === "gdb") {
      throw new Error(
        "That Looks Like A File Geodatabase Piece. Choose The Whole .gdb Folder, Not Individual .gdbtable Files.",
      );
    }
    throw new Error(
      "Unsupported File. Use GeoJSON, GeoPackage, Shapefile ZIP, File Geodatabase (.gdb Folder Or .gdb.zip), GeoTIFF, Or CSV.",
    );
  }

  if (kind === "csv") {
    const peek = await peekCsvFile(file);
    if (!peek.suggestedLat || !peek.suggestedLon) {
      throw new Error(
        "Could Not Find Latitude And Longitude Columns In That CSV",
      );
    }
    return {
      file,
      kind,
      label: file.name,
      csv: {
        columns: peek.columns,
        suggestedLat: peek.suggestedLat,
        suggestedLon: peek.suggestedLon,
      },
    };
  }

  kind = await validatePreparedKind(file, kind);
  const coverageKind: SpatialCoverageKind =
    kind === "geotiff"
      ? "raster"
      : kind === "filegdb" || kind === "shapefile"
        ? await peekZipCoverageKind(file, options?.deepCoverage !== false)
        : "vector";

  const upload =
    kind === "filegdb" && !file.name.toLowerCase().includes(".gdb.zip")
      ? new File([file], file.name.replace(/\.zip$/i, ".gdb.zip"), {
          type: file.type || "application/zip",
        })
      : file;

  return {
    file: upload,
    kind: kind === "filegdb" ? "filegdb" : kind,
    label: upload.name,
    coverageKind,
  };
}

export type SpatialUploadFailure = {
  name: string;
  detail: string;
  file?: File;
};

/** One prepared upload per file. A whole .gdb folder is still one source. */
export async function prepareSpatialUploads(
  files: FileList | File[] | null,
  maxBytes: number = SPATIAL_UPLOAD_MAX_BYTES,
  options?: PrepareSpatialOptions,
): Promise<{
  uploads: PreparedSpatialUpload[];
  failed: SpatialUploadFailure[];
}> {
  if (!files || files.length === 0) return { uploads: [], failed: [] };
  const list = Array.from(files);
  const { gdbFiles, otherFiles } = partitionGdbMembers(list);
  const uploads: PreparedSpatialUpload[] = [];
  const failed: SpatialUploadFailure[] = [];

  async function take(group: File[], fallbackName: string) {
    try {
      const one = await prepareSpatialUpload(group, maxBytes, options);
      if (one) uploads.push(one);
    } catch (err) {
      failed.push({
        name: group[0]?.name || fallbackName,
        detail:
          err instanceof Error ? err.message : "Could Not Read That File",
        file: group.length === 1 ? group[0] : undefined,
      });
    }
  }

  if (gdbFiles.length && isGdbFolderSelection(gdbFiles)) {
    await take(gdbFiles, "File Geodatabase");
  } else {
    for (const file of gdbFiles) await take([file], file.name);
  }
  for (const file of otherFiles) await take([file], file.name);
  return { uploads, failed };
}

export function portalLabelForKind(kind: SpatialFileKind): string {
  switch (kind) {
    case "geojson":
      return "GeoJSON";
    case "geopackage":
      return "GeoPackage";
    case "shapefile":
      return "Shapefile ZIP";
    case "filegdb":
      return "FileGDB ZIP";
    case "geotiff":
      return "Raster";
    case "csv":
      return "CSV Points";
    default:
      return "Spatial file";
  }
}

export function isRasterPreparedUpload(
  upload: Pick<PreparedSpatialUpload, "kind" | "coverageKind">,
): boolean {
  return upload.kind === "geotiff" || upload.coverageKind === "raster";
}

export function preparedUploadTypeLabel(
  upload: Pick<PreparedSpatialUpload, "kind" | "coverageKind">,
): "Raster" | "Vector" | "CSV Points" {
  if (isRasterPreparedUpload(upload)) return "Raster";
  if (upload.kind === "csv") return "CSV Points";
  return "Vector";
}
