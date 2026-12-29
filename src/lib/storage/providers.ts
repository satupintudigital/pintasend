import { kvDelete, kvGetRaw, kvPutRaw } from "@/lib/cache/kv";
import { query, queryOne } from "@/lib/db";
import { uuidv7 } from "@/lib/uuidv7";
import { encryptStorageSecret, maskAccessKeyId } from "./crypto";
import { validateBucketName, validateS3Endpoint } from "./s3Client";

export const SYSTEM_R2_STORAGE_ID = "01900000-0000-7000-8000-000000000001";
export const SYSTEM_R2_SLUG = "cloudflare-r2-default";

const PROVIDERS_CACHE_KEY = "platform:storage:providers:v1";
const ISOLATE_TTL_MS = 30_000;
const KV_TTL_S = 60;

export type StorageProviderKind = "r2_binding" | "s3_compatible";

export interface StorageProviderRecord {
  id: string;
  slug: string;
  name: string;
  kind: StorageProviderKind;
  isSystem: boolean;
  isDefault: boolean;
  isActive: boolean;
  endpoint: string | null;
  region: string;
  bucket: string | null;
  keyPrefix: string | null;
  forcePathStyle: boolean;
  accessKeyId: string | null;
  secretAccessKeyEnc: string | null;
  lastTestStatus: "ok" | "error" | null;
  lastTestAt: string | null;
  lastTestError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StorageProviderPublic
  extends Omit<StorageProviderRecord, "accessKeyId" | "secretAccessKeyEnc"> {
  accessKeyIdMasked: string | null;
  hasSecret: boolean;
  assetCount?: number;
  totalBytes?: number;
}

interface RawProviderRow {
  id: string;
  slug: string;
  name: string;
  kind: string;
  isSystem: boolean;
  isDefault: boolean;
  isActive: boolean;
  endpoint: string | null;
  region: string | null;
  bucket: string | null;
  keyPrefix: string | null;
  forcePathStyle: boolean;
  accessKeyId: string | null;
  secretAccessKeyEnc: string | null;
  lastTestStatus: string | null;
  lastTestAt: string | Date | null;
  lastTestError: string | null;
  createdAt: string | Date;
  updatedAt: string | Date;
}

interface IsolateCache {
  rows: StorageProviderRecord[];
  fetchedAt: number;
}

let _isolateCache: IsolateCache | null = null;

const SELECT_PROVIDER_COLUMNS = `
  id, slug, name, kind, "isSystem", "isDefault", "isActive",
  endpoint, region, bucket, "keyPrefix", "forcePathStyle",
  "accessKeyId", "secretAccessKeyEnc",
  "lastTestStatus", "lastTestAt", "lastTestError",
  "createdAt", "updatedAt"
`;

function toIsoString(val: string | Date | null | undefined): string | null {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString();
  return String(val);
}

function normalizeProviderRow(row: RawProviderRow): StorageProviderRecord {
  const kind: StorageProviderKind =
    row.kind === "s3_compatible" ? "s3_compatible" : "r2_binding";
  const status =
    row.lastTestStatus === "ok" || row.lastTestStatus === "error"
      ? row.lastTestStatus
      : null;

  return {
    id: String(row.id),
    slug: String(row.slug),
    name: String(row.name),
    kind,
    isSystem: Boolean(row.isSystem),
    isDefault: Boolean(row.isDefault),
    isActive: Boolean(row.isActive),
    endpoint: row.endpoint ?? null,
    region: row.region?.trim() || "auto",
    bucket: row.bucket ?? null,
    keyPrefix: row.keyPrefix ?? null,
    forcePathStyle: row.forcePathStyle !== false,
    accessKeyId: row.accessKeyId ?? null,
    secretAccessKeyEnc: row.secretAccessKeyEnc ?? null,
    lastTestStatus: status,
    lastTestAt: toIsoString(row.lastTestAt),
    lastTestError: row.lastTestError ?? null,
    createdAt: toIsoString(row.createdAt) ?? new Date(0).toISOString(),
    updatedAt: toIsoString(row.updatedAt) ?? new Date(0).toISOString(),
  };
}

function buildSyntheticSystemR2Record(): StorageProviderRecord {
  const now = new Date().toISOString();
  return {
    id: SYSTEM_R2_STORAGE_ID,
    slug: SYSTEM_R2_SLUG,
    name: "Cloudflare R2 (PINTSEND_MEDIA)",
    kind: "r2_binding",
    isSystem: true,
    isDefault: true,
    isActive: true,
    endpoint: null,
    region: "auto",
    bucket: null,
    keyPrefix: null,
    forcePathStyle: true,
    accessKeyId: null,
    secretAccessKeyEnc: null,
    lastTestStatus: null,
    lastTestAt: null,
    lastTestError: null,
    createdAt: now,
    updatedAt: now,
  };
}

function normalizeOptionalKeyPrefix(prefix: string | null | undefined): string | null {
  if (prefix === undefined || prefix === null) return null;
  const trimmed = prefix.trim();
  if (!trimmed) return null;
  if (trimmed.includes("\\") || trimmed.includes("..") || /[\x00-\x1f\x7f]/.test(trimmed)) {
    throw new Error("keyPrefix tidak valid.");
  }
  const cleaned = trimmed.replace(/^\/+|\/+$/g, "");
  return cleaned || null;
}

export function toPublicStorageProvider(
  row: StorageProviderRecord,
  stats?: { assetCount: number; totalBytes: number },
): StorageProviderPublic {
  const { accessKeyId, secretAccessKeyEnc, ...rest } = row;
  const pub: StorageProviderPublic = {
    ...rest,
    accessKeyIdMasked: maskAccessKeyId(accessKeyId),
    hasSecret: Boolean(secretAccessKeyEnc),
  };
  if (stats) {
    pub.assetCount = stats.assetCount;
    pub.totalBytes = stats.totalBytes;
  }
  return pub;
}

export async function invalidateStorageProviderCache(): Promise<void> {
  _isolateCache = null;
  await kvDelete(PROVIDERS_CACHE_KEY);
}

export async function listStorageProviderRecords(): Promise<StorageProviderRecord[]> {
  const now = Date.now();
  if (_isolateCache && now - _isolateCache.fetchedAt < ISOLATE_TTL_MS) {
    return _isolateCache.rows;
  }

  const cachedRaw = await kvGetRaw(PROVIDERS_CACHE_KEY);
  if (cachedRaw) {
    try {
      const parsed = JSON.parse(cachedRaw) as {
        ts?: number;
        rows?: RawProviderRow[];
      };
      if (
        typeof parsed.ts === "number" &&
        now - parsed.ts < KV_TTL_S * 1000 &&
        Array.isArray(parsed.rows)
      ) {
        const rows = parsed.rows.map(normalizeProviderRow);
        _isolateCache = { rows, fetchedAt: now };
        return rows;
      }
    } catch {
      // Ignore corrupt KV cache entry and fall through to DB
    }
  }

  const dbRows = await query<RawProviderRow>(
    `SELECT ${SELECT_PROVIDER_COLUMNS}
     FROM "StorageProvider"
     ORDER BY "isDefault" DESC, "isSystem" DESC, "createdAt" ASC`,
  );
  const rows = dbRows.map(normalizeProviderRow);
  _isolateCache = { rows, fetchedAt: now };
  await kvPutRaw(
    PROVIDERS_CACHE_KEY,
    JSON.stringify({ ts: now, rows }),
    KV_TTL_S,
  );
  return rows;
}

export async function listStorageProviders(opts?: {
  includeStats?: boolean;
}): Promise<StorageProviderPublic[]> {
  const records = await listStorageProviderRecords();
  if (!opts?.includeStats) {
    return records.map((r) => toPublicStorageProvider(r));
  }

  const statRows = await query<{
    storageId: string;
    assetCount: number | string;
    totalBytes: number | string;
  }>(
    `SELECT "storageId", COUNT(*)::int AS "assetCount", COALESCE(SUM("sizeBytes"), 0)::bigint AS "totalBytes"
     FROM "MediaAsset"
     GROUP BY "storageId"`,
  );

  const statsMap = new Map<string, { assetCount: number; totalBytes: number }>();
  for (const s of statRows) {
    statsMap.set(String(s.storageId), {
      assetCount: Number(s.assetCount) || 0,
      totalBytes: Number(s.totalBytes) || 0,
    });
  }

  return records.map((r) =>
    toPublicStorageProvider(
      r,
      statsMap.get(r.id) ?? { assetCount: 0, totalBytes: 0 },
    ),
  );
}

export async function getStorageProviderRecordById(
  id: string,
): Promise<StorageProviderRecord | null> {
  const targetId = id.trim();
  if (!targetId) return null;

  const records = await listStorageProviderRecords();
  const hit = records.find((r) => r.id === targetId);
  if (hit) return hit;

  if (targetId === SYSTEM_R2_STORAGE_ID) {
    return buildSyntheticSystemR2Record();
  }
  return null;
}

export async function getDefaultStorageProviderRecord(): Promise<StorageProviderRecord> {
  try {
    const records = await listStorageProviderRecords();
    const defaultRow = records.find((r) => r.isDefault && r.isActive);
    if (defaultRow) return defaultRow;
    const systemRow = records.find((r) => r.id === SYSTEM_R2_STORAGE_ID);
    if (systemRow) return systemRow;
    return buildSyntheticSystemR2Record();
  } catch (err) {
    console.error("[storage/providers] fallback ke SYSTEM_R2_STORAGE_ID karena DB gagal:", err);
    return buildSyntheticSystemR2Record();
  }
}

export async function createStorageProvider(input: {
  slug: string;
  name: string;
  endpoint: string;
  region?: string;
  bucket: string;
  keyPrefix?: string | null;
  forcePathStyle?: boolean;
  accessKeyId: string;
  secretAccessKey: string;
  isActive?: boolean;
}): Promise<StorageProviderPublic> {
  const slug = (input.slug ?? "").trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/.test(slug)) {
    throw new Error(
      "Slug harus 3-64 karakter (huruf kecil, angka, tanda hubung).",
    );
  }
  const name = (input.name ?? "").trim();
  if (!name) throw new Error("Nama provider storage wajib diisi.");

  const validatedEndpoint = validateS3Endpoint(input.endpoint);
  if (!validatedEndpoint.ok) {
    throw new Error(validatedEndpoint.error);
  }

  const forcePathStyle = input.forcePathStyle ?? true;
  const bucketCheck = validateBucketName(input.bucket, forcePathStyle);
  if (!bucketCheck.ok) {
    throw new Error(bucketCheck.error);
  }
  const bucket = bucketCheck.bucket;

  const accessKeyId = (input.accessKeyId ?? "").trim();
  if (!accessKeyId) throw new Error("Access Key ID wajib diisi.");

  const secretAccessKey = (input.secretAccessKey ?? "").trim();
  if (!secretAccessKey) throw new Error("Secret Access Key wajib diisi.");

  const keyPrefix = normalizeOptionalKeyPrefix(input.keyPrefix);
  const region = input.region?.trim() || "auto";
  const isActive = input.isActive ?? true;

  const secretAccessKeyEnc = await encryptStorageSecret(secretAccessKey);
  const id = uuidv7();

  const row = await queryOne<RawProviderRow>(
    `INSERT INTO "StorageProvider" (
       id, slug, name, kind, "isSystem", "isDefault", "isActive",
       endpoint, region, bucket, "keyPrefix", "forcePathStyle",
       "accessKeyId", "secretAccessKeyEnc"
     ) VALUES ($1, $2, $3, 's3_compatible', false, false, $4, $5, $6, $7, $8, $9, $10, $11)
     RETURNING ${SELECT_PROVIDER_COLUMNS}`,
    [
      id,
      slug,
      name,
      isActive,
      input.endpoint.trim(),
      region,
      bucket,
      keyPrefix,
      forcePathStyle,
      accessKeyId,
      secretAccessKeyEnc,
    ],
  );

  if (!row) {
    throw new Error("Gagal membuat StorageProvider.");
  }

  await invalidateStorageProviderCache();
  return toPublicStorageProvider(normalizeProviderRow(row));
}

export async function updateStorageProvider(
  id: string,
  input: {
    name?: string;
    endpoint?: string;
    region?: string;
    bucket?: string;
    keyPrefix?: string | null;
    forcePathStyle?: boolean;
    accessKeyId?: string;
    secretAccessKey?: string;
    isActive?: boolean;
  },
): Promise<StorageProviderPublic> {
  const existingRaw = await queryOne<RawProviderRow>(
    `SELECT ${SELECT_PROVIDER_COLUMNS} FROM "StorageProvider" WHERE id = $1`,
    [id],
  );
  if (!existingRaw) {
    throw new Error("Provider storage tidak ditemukan.");
  }
  const existing = normalizeProviderRow(existingRaw);

  if (existing.isDefault && input.isActive === false) {
    throw new Error(
      "Provider default tidak dapat dinonaktifkan. Pindahkan default ke provider lain terlebih dahulu.",
    );
  }

  const sets: string[] = [];
  const params: unknown[] = [];
  const addSet = (col: string, val: unknown) => {
    params.push(val);
    sets.push(`${col} = $${params.length}`);
  };

  if (input.name !== undefined) {
    const name = input.name.trim();
    if (!name) throw new Error("Nama provider storage tidak boleh kosong.");
    addSet("name", name);
  }

  if (input.endpoint !== undefined) {
    if (existing.kind === "s3_compatible") {
      const validated = validateS3Endpoint(input.endpoint);
      if (!validated.ok) throw new Error(validated.error);
      addSet("endpoint", input.endpoint.trim());
    }
  }

  if (input.region !== undefined) {
    addSet("region", input.region.trim() || "auto");
  }

  const effectiveForcePathStyle =
    input.forcePathStyle !== undefined
      ? Boolean(input.forcePathStyle)
      : existing.forcePathStyle;

  if (input.bucket !== undefined) {
    if (existing.kind === "s3_compatible") {
      const bucketCheck = validateBucketName(
        input.bucket,
        effectiveForcePathStyle,
      );
      if (!bucketCheck.ok) throw new Error(bucketCheck.error);
      addSet("bucket", bucketCheck.bucket);
    }
  } else if (
    input.forcePathStyle === false &&
    existing.kind === "s3_compatible" &&
    existing.bucket
  ) {
    const bucketCheck = validateBucketName(existing.bucket, false);
    if (!bucketCheck.ok) throw new Error(bucketCheck.error);
  }

  if (input.keyPrefix !== undefined) {
    addSet('"keyPrefix"', normalizeOptionalKeyPrefix(input.keyPrefix));
  }

  if (input.forcePathStyle !== undefined) {
    addSet('"forcePathStyle"', Boolean(input.forcePathStyle));
  }

  if (input.accessKeyId !== undefined) {
    const accessKeyId = input.accessKeyId.trim();
    if (!accessKeyId) throw new Error("Access Key ID tidak boleh kosong.");
    addSet('"accessKeyId"', accessKeyId);
  }

  if (input.secretAccessKey !== undefined && input.secretAccessKey.trim() !== "") {
    const enc = await encryptStorageSecret(input.secretAccessKey.trim());
    addSet('"secretAccessKeyEnc"', enc);
  }

  if (input.isActive !== undefined) {
    addSet('"isActive"', Boolean(input.isActive));
  }

  if (sets.length === 0) {
    return toPublicStorageProvider(existing);
  }

  sets.push('"updatedAt" = NOW()');
  params.push(id);

  const updated = await queryOne<RawProviderRow>(
    `UPDATE "StorageProvider"
     SET ${sets.join(", ")}
     WHERE id = $${params.length}
     RETURNING ${SELECT_PROVIDER_COLUMNS}`,
    params,
  );
  if (!updated) {
    throw new Error("Gagal memperbarui StorageProvider.");
  }

  await invalidateStorageProviderCache();
  return toPublicStorageProvider(normalizeProviderRow(updated));
}

export async function setDefaultStorageProvider(
  id: string,
): Promise<StorageProviderPublic> {
  const targetRaw = await queryOne<RawProviderRow>(
    `SELECT ${SELECT_PROVIDER_COLUMNS} FROM "StorageProvider" WHERE id = $1`,
    [id],
  );
  if (!targetRaw) {
    throw new Error("Provider storage tidak ditemukan.");
  }
  const target = normalizeProviderRow(targetRaw);
  if (!target.isActive) {
    throw new Error("Provider yang tidak aktif tidak dapat dijadikan default.");
  }
  if (target.isDefault) {
    return toPublicStorageProvider(target);
  }

  const oldDefault = await queryOne<{ id: string }>(
    `SELECT id FROM "StorageProvider" WHERE "isDefault" = true AND id <> $1 LIMIT 1`,
    [id],
  );

  // Clear old default first so the partial unique index
  // "StorageProvider_single_default_idx" is never violated.
  await query(
    `UPDATE "StorageProvider"
     SET "isDefault" = false, "updatedAt" = NOW()
     WHERE "isDefault" = true AND id <> $1`,
    [id],
  );

  let updated: RawProviderRow | undefined;
  try {
    updated = await queryOne<RawProviderRow>(
      `UPDATE "StorageProvider"
       SET "isDefault" = true, "updatedAt" = NOW()
       WHERE id = $1 AND "isActive" = true
       RETURNING ${SELECT_PROVIDER_COLUMNS}`,
      [id],
    );
  } catch (err) {
    if (oldDefault?.id) {
      await query(
        `UPDATE "StorageProvider" SET "isDefault" = true, "updatedAt" = NOW() WHERE id = $1`,
        [oldDefault.id],
      ).catch(() => undefined);
    }
    throw err;
  }

  if (!updated) {
    if (oldDefault?.id) {
      await query(
        `UPDATE "StorageProvider" SET "isDefault" = true, "updatedAt" = NOW() WHERE id = $1`,
        [oldDefault.id],
      ).catch(() => undefined);
    }
    throw new Error("Gagal menetapkan provider storage default.");
  }

  await invalidateStorageProviderCache();
  return toPublicStorageProvider(normalizeProviderRow(updated));
}

export async function deleteStorageProvider(
  id: string,
): Promise<{ ok: true } | { ok: false; status: 404 | 409; error: string }> {
  const row = await queryOne<RawProviderRow>(
    `SELECT ${SELECT_PROVIDER_COLUMNS} FROM "StorageProvider" WHERE id = $1`,
    [id],
  );
  if (!row) {
    return { ok: false, status: 404, error: "Provider storage tidak ditemukan." };
  }
  if (row.isSystem) {
    return {
      ok: false,
      status: 409,
      error: "Provider sistem bawaan tidak dapat dihapus.",
    };
  }
  if (row.isDefault) {
    return {
      ok: false,
      status: 409,
      error:
        "Provider default tidak dapat dihapus. Pindahkan default ke provider lain terlebih dahulu.",
    };
  }

  const countRow = await queryOne<{ cnt: number | string }>(
    `SELECT COUNT(*)::int AS cnt FROM "MediaAsset" WHERE "storageId" = $1`,
    [id],
  );
  const assetCount = Number(countRow?.cnt ?? 0);
  if (assetCount > 0) {
    return {
      ok: false,
      status: 409,
      error: `Provider masih digunakan oleh ${assetCount} objek media dan tidak dapat dihapus.`,
    };
  }

  const jobCountRow = await queryOne<{ cnt: number | string }>(
    `SELECT COUNT(*)::int AS cnt FROM "StorageMigrationJob" WHERE "sourceStorageId" = $1 OR "targetStorageId" = $1`,
    [id],
  );
  const jobCount = Number(jobCountRow?.cnt ?? 0);
  if (jobCount > 0) {
    return {
      ok: false,
      status: 409,
      error:
        "Provider masih direferensikan oleh job migrasi dan tidak dapat dihapus.",
    };
  }

  await query(`DELETE FROM "StorageProvider" WHERE id = $1`, [id]);
  await invalidateStorageProviderCache();
  return { ok: true };
}

export async function recordProviderTestResult(
  id: string,
  status: "ok" | "error",
  error: string | null,
): Promise<void> {
  const safeError = error ? error.slice(0, 500) : null;
  await query(
    `UPDATE "StorageProvider"
     SET "lastTestStatus" = $2,
         "lastTestAt" = NOW(),
         "lastTestError" = $3,
         "updatedAt" = NOW()
     WHERE id = $1`,
    [id, status, safeError],
  );
  await invalidateStorageProviderCache();
}
