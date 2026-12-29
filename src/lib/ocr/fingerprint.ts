import { type OcrTier } from "@/lib/addonKeys";
import { query, queryOne } from "@/lib/db";
import {
  bufferToFloatArray,
  cosineSimilarity,
  floatArrayToBuffer,
} from "@/lib/ocr/geminiVision";
import { uuidv7 } from "@/lib/uuidv7";

export const OCR_RETENTION_DAYS = 90;
export const OCR_VISUAL_SCAN_LIMIT = 3000;

const MAX_RETENTION_DAYS = 365;
const MAX_REFERENCE_KEY_CHARS = 80;
const MAX_SUMMARY_JSON_CHARS = 4000;
const DEFAULT_LIST_LIMIT = 50;
const MAX_LIST_LIMIT = 100;

const VALID_STATUSES = new Set<OcrFingerprintStatus>([
  "valid",
  "needs_review",
  "duplicate",
  "non_document",
]);

export type OcrFingerprintStatus = "valid" | "needs_review" | "duplicate" | "non_document";

export interface OcrFingerprintRecord {
  id: string;
  tenantId: string;
  conversationId: string | null;
  messageId: string | null;
  sha256: string;
  referenceKey: string | null;
  r2Key: string | null;
  mediaAssetId: string | null;
  storageId: string | null;
  mimeType: string | null;
  status: OcrFingerprintStatus;
  confidence: number | null;
  summaryJson: string | null;
  reason: string | null;
  tier: OcrTier;
  modelUsed: string;
  createdAt: string;
}

export interface InsertOcrFingerprintInput {
  tenantId: string;
  conversationId?: string | null;
  messageId?: string | null;
  sha256: string;
  referenceKey?: string | null;
  embedding?: ArrayLike<number> | null;
  r2Key?: string | null;
  mediaAssetId?: string | null;
  storageId?: string | null;
  mimeType?: string | null;
  status: OcrFingerprintStatus;
  confidence?: number | null;
  summaryJson?: string | Record<string, unknown> | null;
  reason?: string | null;
  tier: OcrTier;
  modelUsed: string;
}

interface DbFingerprintRow {
  id: string;
  tenantId: string;
  conversationId: string | null;
  messageId: string | null;
  sha256: string;
  referenceKey: string | null;
  r2Key: string | null;
  mediaAssetId?: string | null;
  storageId?: string | null;
  mimeType: string | null;
  status: string;
  confidence: number | string | null;
  summaryJson: string | null;
  reason: string | null;
  tier: string;
  modelUsed: string;
  createdAt: Date | string;
}

function clampRetentionDays(days: number | undefined, fallback = OCR_RETENTION_DAYS): number {
  if (days === undefined || !Number.isFinite(days)) return fallback;
  return Math.min(MAX_RETENTION_DAYS, Math.max(1, Math.trunc(days)));
}

function toIso(value: Date | string | null | undefined): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string") return value;
  return "";
}

function normalizeStatus(value: string): OcrFingerprintStatus {
  if (VALID_STATUSES.has(value as OcrFingerprintStatus)) {
    return value as OcrFingerprintStatus;
  }
  return "needs_review";
}

function hydrateFingerprintRow(row: DbFingerprintRow): OcrFingerprintRecord {
  const conf =
    row.confidence !== null && row.confidence !== undefined && Number.isFinite(Number(row.confidence))
      ? Number(row.confidence)
      : null;
  return {
    id: row.id,
    tenantId: row.tenantId,
    conversationId: row.conversationId ?? null,
    messageId: row.messageId ?? null,
    sha256: row.sha256,
    referenceKey: row.referenceKey ?? null,
    r2Key: row.r2Key ?? null,
    mediaAssetId: row.mediaAssetId ?? null,
    storageId: row.storageId ?? null,
    mimeType: row.mimeType ?? null,
    status: normalizeStatus(row.status),
    confidence: conf,
    summaryJson: row.summaryJson ?? null,
    reason: row.reason ?? null,
    tier: row.tier as OcrTier,
    modelUsed: row.modelUsed,
    createdAt: toIso(row.createdAt),
  };
}

/**
 * Decode BYTEA dari `@neondatabase/serverless` (bisa tiba sebagai Buffer,
 * Uint8Array, ArrayBuffer, atau string hex `\x...` / `0x...`).
 */
function decodeEmbeddingBytes(raw: unknown): Float32Array | null {
  if (!raw) return null;
  if (raw instanceof ArrayBuffer) {
    return raw.byteLength >= 4 ? bufferToFloatArray(new Uint8Array(raw)) : null;
  }
  if (ArrayBuffer.isView(raw)) {
    if (raw.byteLength < 4) return null;
    const bytes = new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
    return bufferToFloatArray(bytes);
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed.startsWith("\\x") || trimmed.startsWith("0x")) {
      const hex = trimmed.slice(2);
      if (hex.length >= 8 && hex.length % 2 === 0 && /^[0-9a-fA-F]+$/.test(hex)) {
        const bytes = new Uint8Array(hex.length / 2);
        for (let i = 0; i < bytes.length; i++) {
          bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
        }
        return bytes.byteLength >= 4 ? bufferToFloatArray(bytes) : null;
      }
    }
  }
  return null;
}

/** Hitung hash SHA-256 hex huruf kecil menggunakan Web Crypto (kompatibel Cloudflare Workers). */
export async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  // Salin rentang [byteOffset, byteOffset + byteLength] ke ArrayBuffer baru agar aman untuk subarray.
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest("SHA-256", copy);
  const hashBytes = new Uint8Array(digest);
  let hex = "";
  for (let i = 0; i < hashBytes.length; i++) {
    hex += hashBytes[i].toString(16).padStart(2, "0");
  }
  return hex;
}

/** Normalisasi kunci referensi dokumen: trim, uppercase, hanya `[A-Z0-9-]`, maks 80 char, kosong -> null. */
export function normalizeReferenceKey(raw: unknown): string | null {
  let str: string;
  if (typeof raw === "string") {
    str = raw;
  } else if (typeof raw === "number" && Number.isFinite(raw)) {
    str = String(raw);
  } else {
    return null;
  }
  const normalized = str
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, "")
    .slice(0, MAX_REFERENCE_KEY_CHARS);
  return normalized.length > 0 ? normalized : null;
}

async function findDuplicateByColumn(
  tenantId: string,
  column: "sha256" | "referenceKey",
  value: string,
  days?: number,
): Promise<{ id: string; createdAt: string } | null> {
  const retentionDays = clampRetentionDays(days, OCR_RETENTION_DAYS);
  const colSql = column === "sha256" ? '"sha256"' : '"referenceKey"';
  const row = await queryOne<{ id: string; createdAt: Date | string }>(
    `SELECT id, "createdAt" FROM "OcrFingerprint" ` +
      `WHERE "tenantId" = $1 AND ${colSql} = $2 ` +
      `AND "createdAt" >= NOW() - ($3::int * INTERVAL '1 day') ` +
      `ORDER BY "createdAt" ASC LIMIT 1`,
    [tenantId, value, retentionDays],
  );
  if (!row) return null;
  return { id: row.id, createdAt: toIso(row.createdAt) };
}

/** Sinyal duplikat #1: kecocokan eksak SHA-256 biner dalam jendela retensi. */
export async function findDuplicateBySha256(
  tenantId: string,
  sha256: string,
  days = OCR_RETENTION_DAYS,
): Promise<{ id: string; createdAt: string } | null> {
  const cleanSha = sha256.trim().toLowerCase();
  if (!cleanSha) return null;
  return findDuplicateByColumn(tenantId, "sha256", cleanSha, days);
}

/** Sinyal duplikat #2: kecocokan kunci referensi ternormalisasi dalam jendela retensi. */
export async function findDuplicateByReferenceKey(
  tenantId: string,
  referenceKey: string,
  days = OCR_RETENTION_DAYS,
): Promise<{ id: string; createdAt: string } | null> {
  const normalized = normalizeReferenceKey(referenceKey);
  if (!normalized) return null;
  return findDuplicateByColumn(tenantId, "referenceKey", normalized, days);
}

/** Sinyal duplikat #3: pemindaian kemiripan vektor visual terhadap maks 3000 rekaman terbaru. */
export async function findBestVisualMatch(
  tenantId: string,
  vec: ArrayLike<number>,
  threshold: number,
  days = OCR_RETENTION_DAYS,
): Promise<{ id: string | null; maxSimilarity: number; isDuplicateCandidate: boolean }> {
  if (!vec || vec.length === 0) {
    return { id: null, maxSimilarity: 0, isDuplicateCandidate: false };
  }
  const retentionDays = clampRetentionDays(days, OCR_RETENTION_DAYS);
  const rows = await query<{ id: string; embedding: unknown }>(
    'SELECT id, "embedding" FROM "OcrFingerprint" ' +
      'WHERE "tenantId" = $1 AND "embedding" IS NOT NULL ' +
      'AND "createdAt" >= NOW() - ($2::int * INTERVAL \'1 day\') ' +
      'ORDER BY "createdAt" DESC LIMIT $3',
    [tenantId, retentionDays, OCR_VISUAL_SCAN_LIMIT],
  );

  let bestId: string | null = null;
  let maxSimilarity = 0;

  for (const row of rows) {
    const decoded = decodeEmbeddingBytes(row.embedding);
    if (!decoded || decoded.length !== vec.length) continue;
    const sim = cosineSimilarity(vec, decoded);
    if (sim > maxSimilarity) {
      maxSimilarity = sim;
      bestId = row.id;
    }
  }

  return {
    id: bestId,
    maxSimilarity,
    isDuplicateCandidate: bestId !== null && maxSimilarity >= threshold,
  };
}

/** Simpan baris audit `OcrFingerprint` baru dan kembalikan ID-nya. */
export async function insertOcrFingerprint(input: InsertOcrFingerprintInput): Promise<string> {
  const id = uuidv7();
  const sha256 = input.sha256.trim().toLowerCase();
  const referenceKey = normalizeReferenceKey(input.referenceKey);
  const embeddingBuf =
    input.embedding && input.embedding.length > 0 ? floatArrayToBuffer(input.embedding) : null;

  let summaryJson: string | null = null;
  if (typeof input.summaryJson === "string") {
    summaryJson = input.summaryJson.slice(0, MAX_SUMMARY_JSON_CHARS);
  } else if (input.summaryJson && typeof input.summaryJson === "object") {
    summaryJson = JSON.stringify(input.summaryJson).slice(0, MAX_SUMMARY_JSON_CHARS);
  }

  const confidence =
    typeof input.confidence === "number" && Number.isFinite(input.confidence)
      ? input.confidence
      : null;

  await query(
    'INSERT INTO "OcrFingerprint" (' +
      'id, "tenantId", "conversationId", "messageId", "sha256", "referenceKey", ' +
      '"embedding", "r2Key", "mediaAssetId", "storageId", "mimeType", "status", "confidence", "summaryJson", ' +
      '"reason", "tier", "modelUsed", "createdAt"' +
      ") VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, NOW())",
    [
      id,
      input.tenantId,
      input.conversationId ?? null,
      input.messageId ?? null,
      sha256,
      referenceKey,
      embeddingBuf,
      input.r2Key ?? null,
      input.mediaAssetId ?? null,
      input.storageId ?? null,
      input.mimeType ?? null,
      input.status,
      confidence,
      summaryJson,
      input.reason ?? null,
      input.tier,
      input.modelUsed,
    ],
  );

  return id;
}

const SELECT_FINGERPRINT_COLS =
  'id, "tenantId", "conversationId", "messageId", "sha256", "referenceKey", ' +
  '"r2Key", "mediaAssetId", "storageId", "mimeType", "status", "confidence", "summaryJson", "reason", ' +
  '"tier", "modelUsed", "createdAt"';

/** Ambil daftar rekaman `OcrFingerprint` tenant dengan pagination dan filter status opsional. */
export async function listOcrFingerprints(
  tenantId: string,
  opts?: { status?: OcrFingerprintStatus; limit?: number; offset?: number },
): Promise<{ rows: OcrFingerprintRecord[]; total: number }> {
  const limit = Math.min(
    MAX_LIST_LIMIT,
    Math.max(1, Math.trunc(opts?.limit ?? DEFAULT_LIST_LIMIT)),
  );
  const offset = Math.max(0, Math.trunc(opts?.offset ?? 0));
  const statusFilter =
    opts?.status && VALID_STATUSES.has(opts.status) ? opts.status : undefined;

  if (statusFilter) {
    const [countRow, rows] = await Promise.all([
      queryOne<{ total: number | string }>(
        'SELECT COUNT(*)::int AS total FROM "OcrFingerprint" WHERE "tenantId" = $1 AND "status" = $2',
        [tenantId, statusFilter],
      ),
      query<DbFingerprintRow>(
        `SELECT ${SELECT_FINGERPRINT_COLS} FROM "OcrFingerprint" ` +
          'WHERE "tenantId" = $1 AND "status" = $2 ' +
          'ORDER BY "createdAt" DESC LIMIT $3 OFFSET $4',
        [tenantId, statusFilter, limit, offset],
      ),
    ]);
    return {
      rows: rows.map(hydrateFingerprintRow),
      total: Number(countRow?.total ?? 0) || 0,
    };
  }

  const [countRow, rows] = await Promise.all([
    queryOne<{ total: number | string }>(
      'SELECT COUNT(*)::int AS total FROM "OcrFingerprint" WHERE "tenantId" = $1',
      [tenantId],
    ),
    query<DbFingerprintRow>(
      `SELECT ${SELECT_FINGERPRINT_COLS} FROM "OcrFingerprint" ` +
        'WHERE "tenantId" = $1 ORDER BY "createdAt" DESC LIMIT $2 OFFSET $3',
      [tenantId, limit, offset],
    ),
  ]);
  return {
    rows: rows.map(hydrateFingerprintRow),
    total: Number(countRow?.total ?? 0) || 0,
  };
}

/** Ambil satu rekaman `OcrFingerprint` berdasarkan ID yang terikat pada `tenantId`. */
export async function getOcrFingerprintById(
  tenantId: string,
  id: string,
): Promise<OcrFingerprintRecord | null> {
  const row = await queryOne<DbFingerprintRow>(
    `SELECT ${SELECT_FINGERPRINT_COLS} FROM "OcrFingerprint" WHERE id = $1 AND "tenantId" = $2 LIMIT 1`,
    [id, tenantId],
  );
  return row ? hydrateFingerprintRow(row) : null;
}

/** Hapus rekaman `OcrFingerprint` yang lebih tua dari `olderThanDays` (clamped 1..365). */
export async function cleanupExpiredOcrFingerprints(
  tenantId: string,
  olderThanDays = OCR_RETENTION_DAYS,
): Promise<number> {
  const days = clampRetentionDays(olderThanDays, OCR_RETENTION_DAYS);
  const deleted = await query<{ id: string }>(
    'DELETE FROM "OcrFingerprint" ' +
      'WHERE "tenantId" = $1 AND "createdAt" < NOW() - ($2::int * INTERVAL \'1 day\') ' +
      "RETURNING id",
    [tenantId, days],
  );
  return Array.isArray(deleted) ? deleted.length : 0;
}
