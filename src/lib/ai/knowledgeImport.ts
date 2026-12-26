import { strFromU8, unzipSync, type Unzipped } from "fflate";

export const MAX_IMPORT_FILE_BYTES = 2 * 1024 * 1024;
export const MAX_XLSX_UNCOMPRESSED_BYTES = 10 * 1024 * 1024;
export const MAX_KB_IMPORT_ROWS = 200;
export const MAX_KB_TITLE_LENGTH = 200;
export const MAX_KB_CATEGORY_LENGTH = 60;
export const MAX_KB_KEYWORDS_LENGTH = 500;
export const MAX_KB_CONTENT_LENGTH = 5000;

export interface ParsedKnowledgeRow {
  rowNumber: number;
  title: string;
  category: string;
  keywords: string;
  content: string;
  isActive: boolean;
  parseError?: string;
}

export type KnowledgeImportStatus =
  | "ready"
  | "duplicate_db"
  | "duplicate_file"
  | "over_quota"
  | "invalid";

export type ClassifiedKnowledgeRow = ParsedKnowledgeRow & {
  status: KnowledgeImportStatus;
  reason?: string;
};

export interface KnowledgeImportSummary {
  total: number;
  ready: number;
  skippedDuplicate: number;
  skippedQuota: number;
  skippedInvalid: number;
}

export type KnowledgeParseResult =
  | {
      ok: true;
      format: "csv" | "xlsx";
      sheetName?: string;
      rows: ParsedKnowledgeRow[];
    }
  | {
      ok: false;
      error: string;
    };

type ColumnField = "title" | "category" | "keywords" | "content" | "isActive";

const HEADER_ALIAS_MAP: Record<string, ColumnField> = {
  judul: "title",
  title: "title",
  pertanyaan: "title",
  question: "title",
  topik: "title",
  topic: "title",
  nama: "title",
  kategori: "category",
  category: "category",
  grup: "category",
  group: "category",
  bagian: "category",
  katakunci: "keywords",
  keywords: "keywords",
  keyword: "keywords",
  tags: "keywords",
  tag: "keywords",
  label: "keywords",
  konten: "content",
  content: "content",
  isi: "content",
  jawaban: "content",
  answer: "content",
  deskripsi: "content",
  detail: "content",
  aktif: "isActive",
  active: "isActive",
  status: "isActive",
  isactive: "isActive",
  enabled: "isActive",
};

const TRUE_VALUES = new Set(["ya", "yes", "true", "1", "aktif"]);
const FALSE_VALUES = new Set(["tidak", "no", "false", "0", "nonaktif"]);

interface RawTableRow {
  rowNumber: number;
  cells: string[];
}

export function normalizeKnowledgeTitle(title: string): string {
  return title.trim().toLowerCase();
}

function normalizeHeaderKey(header: string): string {
  return header.trim().toLowerCase().replace(/[\s_-]+/g, "");
}

function decodeXmlEntities(input: string): string {
  return input.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (full, entity: string) => {
    switch (entity) {
      case "amp":
        return "&";
      case "lt":
        return "<";
      case "gt":
        return ">";
      case "quot":
        return '"';
      case "apos":
        return "'";
      default: {
        const code =
          entity.startsWith("#x") || entity.startsWith("#X")
            ? Number.parseInt(entity.slice(2), 16)
            : Number.parseInt(entity.slice(1), 10);
        if (Number.isFinite(code) && code >= 0 && code <= 0x10ffff) {
          return String.fromCodePoint(code);
        }
        return full;
      }
    }
  });
}

function extractXmlText(fragment: string): string {
  const withoutPhonetic = fragment.replace(/<(?:[a-zA-Z0-9_-]+:)?rPh\b[^>]*>[\s\S]*?<\/(?:[a-zA-Z0-9_-]+:)?rPh>/g, "");
  const parts: string[] = [];
  const tRegex = /<(?:[a-zA-Z0-9_-]+:)?t(?:\s+[^>]*)?(?<!\/)>([\s\S]*?)<\/(?:[a-zA-Z0-9_-]+:)?t>/g;
  let match: RegExpExecArray | null;
  while ((match = tRegex.exec(withoutPhonetic)) !== null) {
    parts.push(decodeXmlEntities(match[1] ?? ""));
  }
  return parts.join("");
}

function colRefToIndex(ref: string): number {
  const match = /^([A-Za-z]+)/.exec(ref.trim());
  if (!match) return -1;
  const letters = match[1]!.toUpperCase();
  let col = 0;
  for (let i = 0; i < letters.length; i++) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return col - 1;
}

function readXmlAttr(attrs: string, name: string): string | undefined {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`(?:^|\\s)${escaped}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attrs);
  if (!match) return undefined;
  return decodeXmlEntities(match[1] ?? match[2] ?? "");
}

function normalizeZipPath(path: string): string {
  const replaced = path.replace(/\\/g, "/").replace(/^\/+/, "");
  const segments: string[] = [];
  for (const part of replaced.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      segments.pop();
    } else {
      segments.push(part);
    }
  }
  return segments.join("/");
}

function findZipEntry(files: Unzipped, targetPath: string): Uint8Array | undefined {
  const normalizedTarget = normalizeZipPath(targetPath);
  if (files[normalizedTarget]) return files[normalizedTarget];
  const lowerTarget = normalizedTarget.toLowerCase();
  for (const [key, data] of Object.entries(files)) {
    if (normalizeZipPath(key).toLowerCase() === lowerTarget) {
      return data;
    }
  }
  return undefined;
}

function resolveFirstSheetPath(files: Unzipped): { sheetPath: string; sheetName?: string } {
  const workbookBytes = findZipEntry(files, "xl/workbook.xml");
  let sheetName: string | undefined;
  let sheetRelId: string | undefined;

  if (workbookBytes) {
    const workbookXml = strFromU8(workbookBytes);
    const sheetMatch = /<(?:[a-zA-Z0-9_-]+:)?sheet\b([^>]*)>/i.exec(workbookXml);
    if (sheetMatch) {
      const attrs = sheetMatch[1] ?? "";
      sheetName = readXmlAttr(attrs, "name");
      sheetRelId = readXmlAttr(attrs, "r:id") ?? readXmlAttr(attrs, "id");
    }
  }

  const relsBytes = findZipEntry(files, "xl/_rels/workbook.xml.rels");
  if (relsBytes) {
    const relsXml = strFromU8(relsBytes);
    const relRegex = /<(?:[a-zA-Z0-9_-]+:)?Relationship\b([^>]*)>/gi;
    let fallbackWorksheetTarget: string | undefined;
    let match: RegExpExecArray | null;
    while ((match = relRegex.exec(relsXml)) !== null) {
      const attrs = match[1] ?? "";
      const id = readXmlAttr(attrs, "Id");
      const target = readXmlAttr(attrs, "Target");
      const type = readXmlAttr(attrs, "Type") ?? "";
      if (!target) continue;

      const resolved = target.startsWith("/")
        ? normalizeZipPath(target)
        : normalizeZipPath(`xl/${target}`);

      if (sheetRelId && id === sheetRelId) {
        return { sheetPath: resolved, sheetName };
      }
      if (!fallbackWorksheetTarget && type.endsWith("/worksheet")) {
        fallbackWorksheetTarget = resolved;
      }
    }
    if (fallbackWorksheetTarget) {
      return { sheetPath: fallbackWorksheetTarget, sheetName };
    }
  }

  return { sheetPath: "xl/worksheets/sheet1.xml", sheetName };
}

function parseSharedStrings(files: Unzipped): string[] {
  const sstBytes = findZipEntry(files, "xl/sharedStrings.xml");
  if (!sstBytes) return [];
  const xml = strFromU8(sstBytes);
  const strings: string[] = [];
  const siRegex = /<(?:[a-zA-Z0-9_-]+:)?si\b[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_-]+:)?si>/g;
  let match: RegExpExecArray | null;
  while ((match = siRegex.exec(xml)) !== null) {
    strings.push(extractXmlText(match[1] ?? ""));
  }
  return strings;
}

function extractTagContent(fragment: string, tagName: string): string {
  const regex = new RegExp(
    `<(?:[a-zA-Z0-9_-]+:)?${tagName}(?:\\s+[^>]*)?(?<!\\/)>([\\s\\S]*?)<\\/(?:[a-zA-Z0-9_-]+:)?${tagName}>`,
  );
  const match = regex.exec(fragment);
  return match ? (match[1] ?? "") : "";
}

function parseWorksheetRows(sheetXml: string, sharedStrings: string[]): RawTableRow[] {
  const rows: RawTableRow[] = [];
  const rowRegex =
    /<(?:[a-zA-Z0-9_-]+:)?row\b([^>]*)>([\s\S]*?)<\/(?:[a-zA-Z0-9_-]+:)?row>/g;
  let lastRowNum = 0;
  let rowMatch: RegExpExecArray | null;

  while ((rowMatch = rowRegex.exec(sheetXml)) !== null) {
    const rowAttrs = rowMatch[1] ?? "";
    const rowBody = rowMatch[2] ?? "";
    const rAttr = readXmlAttr(rowAttrs, "r");
    const parsedRowNum = rAttr ? Number.parseInt(rAttr, 10) : Number.NaN;
    const rowNumber = Number.isFinite(parsedRowNum) && parsedRowNum > 0 ? parsedRowNum : lastRowNum + 1;
    lastRowNum = rowNumber;

    const cellsMap = new Map<number, string>();
    let maxCol = -1;
    let nextSequentialCol = 0;

    const cellRegex =
      /<(?:[a-zA-Z0-9_-]+:)?c\b([^>]*)(?:\/>|>([\s\S]*?)<\/(?:[a-zA-Z0-9_-]+:)?c>)/g;
    let cellMatch: RegExpExecArray | null;
    while ((cellMatch = cellRegex.exec(rowBody)) !== null) {
      const cellAttrs = cellMatch[1] ?? "";
      const cellBody = cellMatch[2] ?? "";
      const refAttr = readXmlAttr(cellAttrs, "r");
      const colIdx = refAttr ? colRefToIndex(refAttr) : -1;
      const effectiveCol = colIdx >= 0 ? colIdx : nextSequentialCol;
      nextSequentialCol = effectiveCol + 1;
      if (effectiveCol > maxCol) maxCol = effectiveCol;

      const cellType = readXmlAttr(cellAttrs, "t") ?? "";
      let value = "";

      if (cellType === "inlineStr") {
        const isContent = extractTagContent(cellBody, "is") || cellBody;
        value = extractXmlText(isContent);
      } else if (cellType === "s") {
        const rawIdx = extractTagContent(cellBody, "v").trim();
        const idx = Number.parseInt(rawIdx, 10);
        value = Number.isFinite(idx) && idx >= 0 && idx < sharedStrings.length ? sharedStrings[idx]! : "";
      } else if (cellType === "b") {
        const rawBool = extractTagContent(cellBody, "v").trim();
        if (rawBool === "1" || rawBool.toLowerCase() === "true") {
          value = "true";
        } else if (rawBool === "0" || rawBool.toLowerCase() === "false") {
          value = "false";
        } else {
          value = decodeXmlEntities(rawBool);
        }
      } else if (cellType === "e") {
        value = "";
      } else {
        const rawVal = extractTagContent(cellBody, "v");
        value = rawVal ? decodeXmlEntities(rawVal) : extractXmlText(cellBody);
      }

      cellsMap.set(effectiveCol, value);
    }

    if (maxCol >= 0) {
      const denseCells: string[] = new Array(maxCol + 1).fill("");
      for (const [col, val] of cellsMap.entries()) {
        denseCells[col] = val;
      }
      rows.push({ rowNumber, cells: denseCells });
    }
  }

  return rows;
}

function detectCsvDelimiter(text: string): "," | ";" {
  let commas = 0;
  let semicolons = 0;
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (ch === '"') {
      if (inQuotes && text[i + 1] === '"') {
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (!inQuotes) {
      if (ch === "\n" || ch === "\r") {
        break;
      }
      if (ch === ",") commas++;
      else if (ch === ";") semicolons++;
    }
  }

  return semicolons > commas ? ";" : ",";
}

function parseCsvRows(text: string, delimiter: "," | ";"): RawTableRow[] {
  const rows: RawTableRow[] = [];
  let currentRow: string[] = [];
  let currentCell = "";
  let inQuotes = false;
  let lineNumber = 1;
  let rowStartLine = 1;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          currentCell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else if (ch === "\r") {
        if (text[i + 1] === "\n") {
          i++;
        }
        currentCell += "\n";
        lineNumber++;
      } else if (ch === "\n") {
        currentCell += "\n";
        lineNumber++;
      } else {
        currentCell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      currentRow.push(currentCell);
      currentCell = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") {
        i++;
      }
      currentRow.push(currentCell);
      rows.push({ rowNumber: rowStartLine, cells: currentRow });
      currentRow = [];
      currentCell = "";
      lineNumber++;
      rowStartLine = lineNumber;
    } else {
      currentCell += ch;
    }
  }

  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(currentCell);
    rows.push({ rowNumber: rowStartLine, cells: currentRow });
  }

  return rows;
}

function parseActiveFlag(rawValue: string): { isActive: boolean; parseError?: string } {
  const trimmed = rawValue.trim();
  if (trimmed.length === 0) {
    return { isActive: true };
  }
  const lower = trimmed.toLowerCase();
  if (TRUE_VALUES.has(lower)) {
    return { isActive: true };
  }
  if (FALSE_VALUES.has(lower)) {
    return { isActive: false };
  }
  return {
    isActive: true,
    parseError: `Nilai kolom aktif "${trimmed}" tidak valid (gunakan ya/tidak, aktif/nonaktif, 1/0, atau true/false).`,
  };
}

function mapTableToKnowledgeRows(
  rawRows: RawTableRow[],
  format: "csv" | "xlsx",
  sheetName?: string,
): KnowledgeParseResult {
  const headerIdx = rawRows.findIndex((row) => row.cells.some((c) => c.trim().length > 0));
  if (headerIdx === -1) {
    return { ok: false, error: "File kosong atau tidak memiliki baris header." };
  }

  const headerRow = rawRows[headerIdx]!;
  const colMap: Partial<Record<ColumnField, number>> = {};

  headerRow.cells.forEach((cell, idx) => {
    const field = HEADER_ALIAS_MAP[normalizeHeaderKey(cell)];
    if (field && colMap[field] === undefined) {
      colMap[field] = idx;
    }
  });

  const missingHeaders: string[] = [];
  if (colMap.title === undefined) missingHeaders.push("judul");
  if (colMap.content === undefined) missingHeaders.push("konten");
  if (missingHeaders.length > 0) {
    return {
      ok: false,
      error: `Header kolom wajib tidak ditemukan: ${missingHeaders.join(", ")}. Pastikan baris pertama berisi kolom judul dan konten.`,
    };
  }

  const titleCol = colMap.title!;
  const contentCol = colMap.content!;
  const parsedRows: ParsedKnowledgeRow[] = [];

  for (let i = headerIdx + 1; i < rawRows.length; i++) {
    const row = rawRows[i]!;
    const isRowEmpty = row.cells.every((cell) => cell.trim().length === 0);
    if (isRowEmpty) continue;

    if (parsedRows.length >= MAX_KB_IMPORT_ROWS) {
      return {
        ok: false,
        error: `Jumlah baris data melebihi batas maksimal ${MAX_KB_IMPORT_ROWS} baris per import.`,
      };
    }

    const getCell = (col: number | undefined): string =>
      col !== undefined && col < row.cells.length ? (row.cells[col] ?? "") : "";

    const title = getCell(titleCol).trim();
    const rawCategory = getCell(colMap.category).trim();
    const category = rawCategory.length > 0 ? rawCategory : "Umum";
    const keywords = getCell(colMap.keywords).trim();
    const content = getCell(contentCol).trim();
    const activeParsed = parseActiveFlag(getCell(colMap.isActive));

    const entry: ParsedKnowledgeRow = {
      rowNumber: row.rowNumber,
      title,
      category,
      keywords,
      content,
      isActive: activeParsed.isActive,
      ...(activeParsed.parseError ? { parseError: activeParsed.parseError } : {}),
    };

    parsedRows.push(entry);
  }

  if (parsedRows.length === 0) {
    return {
      ok: false,
      error: "File tidak berisi baris data Knowledge Base.",
    };
  }

  return {
    ok: true,
    format,
    ...(sheetName !== undefined ? { sheetName } : {}),
    rows: parsedRows,
  };
}

export function parseKnowledgeCsv(text: string): KnowledgeParseResult {
  const cleaned = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  if (cleaned.trim().length === 0) {
    return { ok: false, error: "File CSV kosong." };
  }
  const delimiter = detectCsvDelimiter(cleaned);
  const table = parseCsvRows(cleaned, delimiter);
  return mapTableToKnowledgeRows(table, "csv");
}

export function parseKnowledgeXlsx(bytes: Uint8Array): KnowledgeParseResult {
  if (bytes.byteLength === 0) {
    return { ok: false, error: "File .xlsx kosong." };
  }
  if (bytes.byteLength > MAX_IMPORT_FILE_BYTES) {
    return { ok: false, error: "Ukuran file melebihi batas maksimal 2 MB." };
  }
  if (bytes.byteLength < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    return { ok: false, error: "File .xlsx tidak valid atau rusak." };
  }

  let totalDeclaredUncompressed = 0;
  let exceededUncompressed = false;
  let files: Unzipped;

  try {
    files = unzipSync(bytes, {
      filter: (file) => {
        const lower = file.name.toLowerCase();
        const isRelevantXml = lower.endsWith(".xml") || lower.endsWith(".rels");
        if (!isRelevantXml) return false;
        totalDeclaredUncompressed += file.originalSize;
        if (
          file.originalSize > MAX_XLSX_UNCOMPRESSED_BYTES ||
          totalDeclaredUncompressed > MAX_XLSX_UNCOMPRESSED_BYTES
        ) {
          exceededUncompressed = true;
          return false;
        }
        return true;
      },
    });
  } catch {
    return { ok: false, error: "File .xlsx tidak dapat dibaca atau rusak." };
  }

  if (exceededUncompressed) {
    return {
      ok: false,
      error: "Ukuran isi XML file .xlsx melebihi batas aman 10 MB.",
    };
  }

  let actualUncompressed = 0;
  for (const data of Object.values(files)) {
    actualUncompressed += data.byteLength;
    if (actualUncompressed > MAX_XLSX_UNCOMPRESSED_BYTES) {
      return {
        ok: false,
        error: "Ukuran isi XML file .xlsx melebihi batas aman 10 MB.",
      };
    }
  }

  const { sheetPath, sheetName } = resolveFirstSheetPath(files);
  const sheetBytes =
    findZipEntry(files, sheetPath) ?? findZipEntry(files, "xl/worksheets/sheet1.xml");

  if (!sheetBytes) {
    return {
      ok: false,
      error: "Worksheet pertama tidak ditemukan di dalam file .xlsx.",
    };
  }

  const sharedStrings = parseSharedStrings(files);
  const sheetXml = strFromU8(sheetBytes);
  const table = parseWorksheetRows(sheetXml, sharedStrings);

  return mapTableToKnowledgeRows(table, "xlsx", sheetName);
}

export function parseKnowledgeFile(filename: string, bytes: Uint8Array): KnowledgeParseResult {
  const lowerName = filename.trim().toLowerCase();

  if (lowerName.endsWith(".xls") && !lowerName.endsWith(".xlsx")) {
    return {
      ok: false,
      error:
        "Format file .xls (Excel 97–2003) tidak didukung. Silakan buka di Excel lalu Save As ke format .xlsx atau .csv.",
    };
  }

  if (bytes.byteLength === 0) {
    return { ok: false, error: "File kosong." };
  }

  if (bytes.byteLength > MAX_IMPORT_FILE_BYTES) {
    return { ok: false, error: "Ukuran file melebihi batas maksimal 2 MB." };
  }

  if (lowerName.endsWith(".xlsx")) {
    return parseKnowledgeXlsx(bytes);
  }

  if (lowerName.endsWith(".csv")) {
    const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
    return parseKnowledgeCsv(text);
  }

  return {
    ok: false,
    error: "Format file tidak didukung. Gunakan file .xlsx atau .csv.",
  };
}

function validateRowFields(row: ParsedKnowledgeRow): string | null {
  if (row.parseError) return row.parseError;
  const title = row.title.trim();
  const category = row.category.trim();
  const keywords = row.keywords.trim();
  const content = row.content.trim();

  if (title.length === 0) return "Judul wajib diisi.";
  if (title.length > MAX_KB_TITLE_LENGTH) {
    return `Judul melebihi batas ${MAX_KB_TITLE_LENGTH} karakter.`;
  }
  if (category.length > MAX_KB_CATEGORY_LENGTH) {
    return `Kategori melebihi batas ${MAX_KB_CATEGORY_LENGTH} karakter.`;
  }
  if (keywords.length > MAX_KB_KEYWORDS_LENGTH) {
    return `Kata kunci melebihi batas ${MAX_KB_KEYWORDS_LENGTH} karakter.`;
  }
  if (content.length === 0) return "Konten jawaban wajib diisi.";
  if (content.length > MAX_KB_CONTENT_LENGTH) {
    return `Konten melebihi batas ${MAX_KB_CONTENT_LENGTH} karakter.`;
  }
  return null;
}

export function classifyImportRows(
  rows: ParsedKnowledgeRow[],
  existingTitles: Iterable<string>,
  remainingQuota: number | null,
): { rows: ClassifiedKnowledgeRow[]; summary: KnowledgeImportSummary } {
  const existingSet = new Set<string>();
  for (const title of existingTitles) {
    const norm = normalizeKnowledgeTitle(title);
    if (norm.length > 0) existingSet.add(norm);
  }

  const seenInFile = new Set<string>();
  const classified: ClassifiedKnowledgeRow[] = [];
  let ready = 0;
  let skippedDuplicate = 0;
  let skippedQuota = 0;
  let skippedInvalid = 0;

  for (const row of rows) {
    const invalidReason = validateRowFields(row);
    if (invalidReason) {
      skippedInvalid++;
      classified.push({ ...row, status: "invalid", reason: invalidReason });
      continue;
    }

    const normTitle = normalizeKnowledgeTitle(row.title);
    if (existingSet.has(normTitle)) {
      skippedDuplicate++;
      classified.push({
        ...row,
        status: "duplicate_db",
        reason: "Judul sudah ada di Knowledge Base.",
      });
      continue;
    }

    if (seenInFile.has(normTitle)) {
      skippedDuplicate++;
      classified.push({
        ...row,
        status: "duplicate_file",
        reason: "Judul duplikat dengan baris sebelumnya di file ini.",
      });
      continue;
    }

    seenInFile.add(normTitle);

    if (remainingQuota !== null && ready >= remainingQuota) {
      skippedQuota++;
      classified.push({
        ...row,
        status: "over_quota",
        reason: "Melebihi sisa kuota FAQ paket saat ini.",
      });
      continue;
    }

    ready++;
    classified.push({ ...row, status: "ready" });
  }

  return {
    rows: classified,
    summary: {
      total: rows.length,
      ready,
      skippedDuplicate,
      skippedQuota,
      skippedInvalid,
    },
  };
}
