/**
 * Project-local uploaded files (PDF / CSV / images).
 * Blobs live in IndexedDB; metadata is keyed by project for a fast index.
 * Backend StorageObject / S3 can replace this later without changing tab UI.
 */

import { APP_LIMITS } from "@/lib/app-limits";

const META_KEY = "si.project.uploads.v1";
const DB_NAME = "si-project-uploads-v1";
const STORE = "blobs";
const MAX_FILES_PER_PROJECT = 40;

export type ProjectUploadKind = "pdf" | "csv" | "image";

export type ProjectUploadEntry = {
  id: string;
  projectId: string;
  filename: string;
  mimeType: string;
  kind: ProjectUploadKind;
  byteSize: number;
  createdAt: string;
};

export const UPLOAD_ACCEPT =
  ".pdf,.csv,.xlsx,.xls,.png,.jpg,.jpeg,.webp,.gif,application/pdf,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,image/*";

/** Search AI / tabular ingest (CSV + Excel). Keep short for Windows file pickers. */
export const TABULAR_UPLOAD_ACCEPT = ".csv,.xlsx,.xls,.xlsm";

/** Image-only accept string (Editor Media — no PDF/CSV). */
export const IMAGE_UPLOAD_ACCEPT =
  ".png,.jpg,.jpeg,.webp,.gif,image/png,image/jpeg,image/webp,image/gif";

function readMeta(): ProjectUploadEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(META_KEY);
    if (!raw) return [];
    return JSON.parse(raw) as ProjectUploadEntry[];
  } catch {
    return [];
  }
}

function writeMeta(entries: ProjectUploadEntry[]) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(META_KEY, JSON.stringify(entries));
  } catch {
    /* quota */
  }
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("IndexedDB open failed"));
  });
}

async function putBlob(id: string, blob: Blob): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(blob, id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("IndexedDB put failed"));
  });
  db.close();
}

async function getBlob(id: string): Promise<Blob | null> {
  const db = await openDb();
  const blob = await new Promise<Blob | null>((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const req = tx.objectStore(STORE).get(id);
    req.onsuccess = () => resolve((req.result as Blob) || null);
    req.onerror = () => reject(req.error || new Error("IndexedDB get failed"));
  });
  db.close();
  return blob;
}

async function deleteBlob(id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("IndexedDB delete failed"));
  });
  db.close();
}

function newUploadId(): string {
  return `upl-${Math.random().toString(16).slice(2, 10)}`;
}

export function detectUploadKind(
  file: File,
): ProjectUploadKind | null {
  const name = file.name.toLowerCase();
  const mime = (file.type || "").toLowerCase();
  if (mime === "application/pdf" || name.endsWith(".pdf")) return "pdf";
  if (looksLikeExcelFile(file) || looksLikeCsvFile(file)) {
    return "csv";
  }
  if (
    mime.startsWith("image/") ||
    /\.(png|jpe?g|webp|gif)$/i.test(name)
  ) {
    return "image";
  }
  return null;
}

export function looksLikeCsvFile(file: File): boolean {
  const name = file.name.toLowerCase();
  const mime = (file.type || "").toLowerCase();
  return (
    name.endsWith(".csv") ||
    mime === "text/csv" ||
    (mime === "text/plain" && name.endsWith(".csv"))
  );
}

export function looksLikeExcelFile(file: File): boolean {
  const name = (file.name || "").toLowerCase();
  const mime = (file.type || "").toLowerCase();
  if (/\.(xlsx|xls|xlsm|xlsb)$/i.test(name)) return true;
  return (
    mime.includes("spreadsheetml") ||
    mime === "application/vnd.ms-excel" ||
    mime === "application/excel" ||
    mime.includes("application/vnd.ms-excel")
  );
}

export function isExcelFilename(name: string): boolean {
  return /\.(xlsx|xls|xlsm|xlsb)$/i.test(name);
}

export function listProjectUploads(projectId: string): ProjectUploadEntry[] {
  return readMeta()
    .filter((e) => e.projectId === projectId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export const PROJECT_UPLOADS_CHANGED = "si-project-uploads-changed";

export function notifyProjectUploadsChanged(projectId: string) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent(PROJECT_UPLOADS_CHANGED, { detail: { projectId } }),
  );
}

export function getProjectUploadMeta(
  projectId: string,
  fileId: string,
): ProjectUploadEntry | null {
  return (
    readMeta().find((e) => e.projectId === projectId && e.id === fileId) || null
  );
}

export async function getProjectUploadBlob(
  fileId: string,
): Promise<Blob | null> {
  return getBlob(fileId);
}

export async function saveProjectUpload(opts: {
  projectId: string;
  file: File;
}): Promise<ProjectUploadEntry> {
  const kind = detectUploadKind(opts.file);
  if (!kind) {
    throw new Error("Only PDF, CSV, Excel, and image files are supported");
  }
  const limit = APP_LIMITS.uploadMb * 1024 * 1024;
  if (opts.file.size > limit) {
    const mb = Math.round(limit / (1024 * 1024));
    throw new Error(`File exceeds the ${mb} MB upload limit`);
  }
  if (opts.file.size <= 0) {
    throw new Error("File is empty");
  }

  const existing = listProjectUploads(opts.projectId);
  if (existing.length >= MAX_FILES_PER_PROJECT) {
    throw new Error(
      `This project already has ${MAX_FILES_PER_PROJECT} uploads. Remove one to add another.`,
    );
  }

  const id = newUploadId();
  const mimeType =
    opts.file.type ||
    (kind === "pdf"
      ? "application/pdf"
      : kind === "csv"
        ? "text/csv"
        : "image/png");
  await putBlob(id, opts.file);

  const entry: ProjectUploadEntry = {
    id,
    projectId: opts.projectId,
    filename: opts.file.name,
    mimeType,
    kind,
    byteSize: opts.file.size,
    createdAt: new Date().toISOString(),
  };
  const all = readMeta().filter((e) => e.id !== id);
  all.unshift(entry);
  writeMeta(all);
  notifyProjectUploadsChanged(opts.projectId);
  return entry;
}

export async function deleteProjectUpload(
  projectId: string,
  fileId: string,
): Promise<void> {
  writeMeta(
    readMeta().filter((e) => !(e.projectId === projectId && e.id === fileId)),
  );
  await deleteBlob(fileId);
  notifyProjectUploadsChanged(projectId);
}

export function formatByteSize(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/** Minimal CSV parse — handles quoted fields and newlines inside quotes. */
export function parseCsvGrid(text: string): string[][] {
  const rowsRaw: string[][] = [];
  let field = "";
  let row: string[] = [];
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    const next = text[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
      continue;
    }
    if (ch === ",") {
      row.push(field);
      field = "";
      continue;
    }
    if (ch === "\n" || (ch === "\r" && next === "\n")) {
      if (ch === "\r") i++;
      row.push(field);
      field = "";
      if (row.some((c) => c.trim() !== "")) rowsRaw.push(row);
      row = [];
      continue;
    }
    if (ch === "\r") {
      row.push(field);
      field = "";
      if (row.some((c) => c.trim() !== "")) rowsRaw.push(row);
      row = [];
      continue;
    }
    field += ch;
  }
  row.push(field);
  if (row.some((c) => c.trim() !== "")) rowsRaw.push(row);
  return rowsRaw;
}

/** Build columns + data rows from a grid; `headerRow` is 1-based (default 1). */
export function tableFromGrid(
  grid: string[][],
  headerRow = 1,
): { columns: string[]; rows: Record<string, string>[] } {
  if (!grid.length) return { columns: [], rows: [] };
  /** `0` = every grid row is data; titles stay Column 1… until the user Heads. */
  if (!Number.isFinite(headerRow) || headerRow <= 0) {
    const width = Math.max(0, ...grid.map((r) => r.length));
    const columns = Array.from({ length: width }, (_, i) => `Column ${i + 1}`);
    const rows = grid.map((r) => {
      const obj: Record<string, string> = {};
      for (let i = 0; i < columns.length; i++) {
        obj[columns[i]!] = r[i] ?? "";
      }
      return obj;
    });
    return { columns, rows };
  }
  const hi = Math.max(0, Math.min(grid.length - 1, Math.floor(headerRow) - 1));
  const header = grid[hi]!.map((h, i) => {
    const t = String(h ?? "").trim() || `Column ${i + 1}`;
    return t;
  });
  const seen = new Map<string, number>();
  const columns = header.map((h) => {
    const n = (seen.get(h) || 0) + 1;
    seen.set(h, n);
    return n === 1 ? h : `${h} (${n})`;
  });
  const rows = grid.slice(hi + 1).map((r) => {
    const obj: Record<string, string> = {};
    for (let i = 0; i < columns.length; i++) {
      obj[columns[i]!] = r[i] ?? "";
    }
    return obj;
  });
  return { columns, rows };
}

export function parseCsvText(
  text: string,
  opts?: { headerRow?: number },
): {
  columns: string[];
  rows: Record<string, string>[];
} {
  return tableFromGrid(parseCsvGrid(text), opts?.headerRow ?? 1);
}

/** Serialize tabular records back to CSV (for persisting Dataset AI → Search AI seeds). */
export function tabularRecordsToCsv(
  columns: string[],
  rows: Record<string, string>[],
): string {
  const esc = (v: string) => {
    if (/[",\r\n]/.test(v)) return `"${v.replace(/"/g, '""')}"`;
    return v;
  };
  const lines = [columns.map(esc).join(",")];
  for (const row of rows) {
    lines.push(columns.map((c) => esc(String(row[c] ?? ""))).join(","));
  }
  return lines.join("\n");
}

/**
 * First worksheet → CSV text (client-side via SheetJS).
 * Used so Excel uploads can reuse the CSV spreadsheet path.
 */
export async function excelFileToCsvText(file: File): Promise<string> {
  const XLSX = await import("xlsx");
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: "array", cellDates: true });
  const sheetName = wb.SheetNames[0];
  if (!sheetName) {
    throw new Error("Workbook has no sheets");
  }
  const sheet = wb.Sheets[sheetName];
  if (!sheet) {
    throw new Error("Could not read the first worksheet");
  }
  return XLSX.utils.sheet_to_csv(sheet);
}

/** Parse CSV or Excel (first sheet) into columns + rows. */
export async function parseTabularFile(
  file: File,
  opts?: { headerRow?: number },
): Promise<{
  columns: string[];
  rows: Record<string, string>[];
  /** Normalized CSV text (Excel is converted). */
  csvText: string;
  /** Filename to store (Excel → .csv). */
  storeFilename: string;
  grid: string[][];
}> {
  const name = file.name || "data.csv";
  const headerRow = opts?.headerRow ?? 1;
  if (looksLikeExcelFile(file)) {
    let csvText: string;
    try {
      csvText = await excelFileToCsvText(file);
    } catch (e) {
      throw new Error(
        e instanceof Error
          ? `Could not read Excel workbook: ${e.message}`
          : "Could not read Excel workbook",
      );
    }
    const grid = parseCsvGrid(csvText);
    const parsed = tableFromGrid(grid, headerRow);
    const storeFilename = name.replace(/\.(xlsx|xls|xlsm|xlsb)$/i, ".csv");
    return { ...parsed, csvText, storeFilename, grid };
  }
  const csvText = await file.text();
  const grid = parseCsvGrid(csvText);
  const parsed = tableFromGrid(grid, headerRow);
  return { ...parsed, csvText, storeFilename: name, grid };
}
