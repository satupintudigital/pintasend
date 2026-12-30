// ─── Storage Management & Kuota Media R2 (P0.1) ─────────────────────────────
// Sumber kebenaran pemakaian storage per tenant: tabel MediaAsset (Neon) untuk
// metadata + agregasi SUM(sizeBytes), objek fisik di R2 PINTSEND_MEDIA.
// Kuota = Plan.maxStorageMb + addon Extra Storage aktif (TenantAddon).

import { ADDON_STORAGE_MB } from "@/lib/addonKeys";
import { kvDelete, kvGetRaw, kvPutRaw } from "@/lib/cache/kv";
import { getChatD1, queryChatD1 } from "@/lib/d1Chat";
import { query, queryOne } from "@/lib/db";
import { buildMediaProxyUrl } from "@/lib/storage/paths";
import { SYSTEM_R2_STORAGE_ID } from "@/lib/storage/providers";
import { deleteObjectByStorage } from "@/lib/storage/router";
import { uuidv7 } from "@/lib/uuidv7";

export const DEFAULT_STORAGE_MB = 1024;
export const AUTO_CLEANUP_DAYS = 90;

export interface StorageQuota {
  planMb: number;
  addonMb: number;
  limitMb: number;
  usedBytes: number;
  usedMb: number;
  remainingBytes: number;
  percent: number;
}

export interface MediaAssetRow {
  id: string;
  tenantId: string;
  r2Key: string;
  storageId: string;
  objectKey: string;
  legacyKey: string | null;
  sha256: string | null;
  sourceMessageId: string | null;
  mediaUrl: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  conversationId: string | null;
  uploadedByUserId: string | null;
  source: string;
  createdAt: string;
}

const SELECT_MEDIA_ASSET_COLS =
  'id, "tenantId", "r2Key", "storageId", "objectKey", "legacyKey", "sha256", "sourceMessageId", ' +
  'filename, "mimeType", "sizeBytes", "conversationId", "uploadedByUserId", source, "createdAt"';

export type StorageQuotaCheck =
  | { ok: true; quota: StorageQuota }
  | { ok: false; status: 413; error: string; quota: StorageQuota };

function toIso(v: unknown): string {
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "string") return v;
  return "";
}

function toAsset(row: Partial<MediaAssetRow> & Pick<MediaAssetRow, "id" | "tenantId" | "r2Key" | "filename" | "mimeType" | "sizeBytes" | "source" | "createdAt">): MediaAssetRow {
  const storageId = row.storageId?.trim() || SYSTEM_R2_STORAGE_ID;
  const objectKey = row.objectKey?.trim() || row.r2Key;
  return {
    id: row.id,
    tenantId: row.tenantId,
    r2Key: row.r2Key,
    storageId,
    objectKey,
    legacyKey: row.legacyKey ?? null,
    sha256: row.sha256 ?? null,
    sourceMessageId: row.sourceMessageId ?? null,
    mediaUrl: buildMediaProxyUrl(row.id),
    filename: row.filename,
    mimeType: row.mimeType,
    sizeBytes: Number(row.sizeBytes) || 0,
    conversationId: row.conversationId ?? null,
    uploadedByUserId: row.uploadedByUserId ?? null,
    source: row.source,
    createdAt: toIso(row.createdAt),
  };
}

export async function getStorageQuota(tenantId: string): Promise<StorageQuota> {
  const row = await queryOne<{
    planMb: number | null;
    used: string | number | null;
    addons: Array<string | { key: string; quantity?: number }> | null;
  }>(
    'SELECT p."maxStorageMb" AS "planMb", ' +
      '(SELECT COALESCE(SUM("sizeBytes"), 0) FROM "MediaAsset" WHERE "tenantId" = t.id) AS used, ' +
      'COALESCE((SELECT json_agg(json_build_object(\'key\', key, \'quantity\', COALESCE(quantity, 1))) FROM "TenantAddon" WHERE "tenantId" = t.id AND active = true AND ("activeUntil" IS NULL OR "activeUntil" > NOW())), \'[]\'::json) AS addons ' +
      'FROM "Tenant" t LEFT JOIN "Plan" p ON p.id = t."planId" WHERE t.id = $1 LIMIT 1',
    [tenantId],
  );

  const planMb =
    row && row.planMb !== null && row.planMb !== undefined && Number(row.planMb) > 0
      ? Math.trunc(Number(row.planMb))
      : DEFAULT_STORAGE_MB;
  const addonRows = Array.isArray(row?.addons) ? row.addons : [];
  let addonMb = 0;
  for (const item of addonRows) {
    if (typeof item === "string") {
      addonMb += ADDON_STORAGE_MB[item] ?? 0;
    } else if (item && typeof item.key === "string") {
      const qty = Math.max(1, Math.trunc(Number(item.quantity ?? 1) || 1));
      addonMb += (ADDON_STORAGE_MB[item.key] ?? 0) * qty;
    }
  }
  const limitMb = planMb + addonMb;
  const usageRow = { used: row?.used ?? 0 };
  const usedBytes = Math.max(0, Number(usageRow?.used ?? 0) || 0);
  const limitBytes = limitMb * 1024 * 1024;
  return {
    planMb,
    addonMb,
    limitMb,
    usedBytes,
    usedMb: Math.round((usedBytes / (1024 * 1024)) * 100) / 100,
    remainingBytes: Math.max(0, limitBytes - usedBytes),
    percent: limitBytes > 0 ? Math.min(100, Math.round((usedBytes / limitBytes) * 1000) / 10) : 100,
  };
}

/**
 * Cek apakah upload `incomingBytes` masih muat di kuota tenant.
 * Melempar bila query gagal — pemanggil di hot-path boleh fail-open.
 */
export async function checkStorageQuota(
  tenantId: string,
  incomingBytes: number,
): Promise<StorageQuotaCheck> {
  const quota = await getStorageQuota(tenantId);
  if (incomingBytes > 0 && quota.usedBytes + incomingBytes > quota.limitMb * 1024 * 1024) {
    return {
      ok: false,
      status: 413,
      error:
        `Kuota penyimpanan penuh (${quota.usedMb} MB / ${quota.limitMb} MB). ` +
        "Hapus file lama di menu Storage atau upgrade paket / add-on Extra Storage.",
      quota,
    };
  }
  return { ok: true, quota };
}

export async function recordMediaAsset(input: {
  id?: string;
  tenantId: string;
  r2Key: string;
  storageId?: string;
  objectKey?: string;
  legacyKey?: string | null;
  sha256?: string | null;
  sourceMessageId?: string | null;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  conversationId?: string | null;
  uploadedByUserId?: string | null;
  source?: string;
}): Promise<{ id: string; storageId: string; objectKey: string; mediaUrl: string }> {
  const id = input.id?.trim() || uuidv7();
  const storageId = input.storageId?.trim() || SYSTEM_R2_STORAGE_ID;
  const objectKey = input.objectKey?.trim() || input.r2Key;
  const legacyKey = input.legacyKey ?? null;
  const sha256 = input.sha256 ?? null;
  const sourceMessageId = input.sourceMessageId ?? null;
  const source = input.source ?? "inbox";
  const nowIso = new Date().toISOString();
  const mediaUrl = buildMediaProxyUrl(id);
  try {
    await query(
      'INSERT INTO "MediaAsset" (id, "tenantId", "r2Key", "storageId", "objectKey", "legacyKey", "sha256", "sourceMessageId", filename, "mimeType", "sizeBytes", "conversationId", "uploadedByUserId", source, "createdAt") ' +
        "VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, NOW()) ON CONFLICT DO NOTHING",
      [
        id,
        input.tenantId,
        input.r2Key,
        storageId,
        objectKey,
        legacyKey,
        sha256,
        sourceMessageId,
        input.filename.slice(0, 255),
        input.mimeType.slice(0, 128),
        Math.max(0, Math.trunc(input.sizeBytes)),
        input.conversationId ?? null,
        input.uploadedByUserId ?? null,
        source,
      ],
    );
  } catch (err) {
    console.error("storage recordMediaAsset (Neon):", err);
  }
  try {
    const d1 = await getChatD1();
    if (d1) {
      await queryChatD1(
        'INSERT OR IGNORE INTO "MediaAsset" (id, "tenantId", "r2Key", "storageId", "objectKey", "legacyKey", "sha256", "sourceMessageId", filename, "mimeType", "sizeBytes", "conversationId", "uploadedByUserId", source, "createdAt") ' +
          "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)",
        [
          id,
          input.tenantId,
          input.r2Key,
          storageId,
          objectKey,
          legacyKey,
          sha256,
          sourceMessageId,
          input.filename.slice(0, 255),
          input.mimeType.slice(0, 128),
          Math.max(0, Math.trunc(input.sizeBytes)),
          input.conversationId ?? null,
          input.uploadedByUserId ?? null,
          source,
          nowIso,
        ],
        d1,
      );
    }
  } catch {
    /* D1 opsional — Neon tetap sumber kuota */
  }
  return { id, storageId, objectKey, mediaUrl };
}

export async function getMediaAssetById(assetId: string): Promise<MediaAssetRow | null> {
  const id = assetId.trim();
  if (!id) return null;
  const row = await queryOne<MediaAssetRow>(
    `SELECT ${SELECT_MEDIA_ASSET_COLS} FROM "MediaAsset" WHERE id = $1 LIMIT 1`,
    [id],
  );
  return row ? toAsset(row) : null;
}

export async function findMediaAssetBySourceMessage(
  tenantId: string,
  sourceMessageId: string,
): Promise<MediaAssetRow | null> {
  const msgId = sourceMessageId.trim();
  if (!tenantId || !msgId) return null;
  const row = await queryOne<MediaAssetRow>(
    `SELECT ${SELECT_MEDIA_ASSET_COLS} FROM "MediaAsset" WHERE "tenantId" = $1 AND "sourceMessageId" = $2 ORDER BY "createdAt" DESC LIMIT 1`,
    [tenantId, msgId],
  );
  return row ? toAsset(row) : null;
}

export async function resolveMediaAssetByKey(key: string): Promise<MediaAssetRow | null> {
  const target = key.trim();
  if (!target) return null;
  const row = await queryOne<MediaAssetRow>(
    `SELECT ${SELECT_MEDIA_ASSET_COLS} FROM "MediaAsset" ` +
      'WHERE "objectKey" = $1 OR "r2Key" = $1 OR "legacyKey" = $1 ' +
      'ORDER BY CASE WHEN "objectKey" = $1 THEN 1 WHEN "r2Key" = $1 THEN 2 ELSE 3 END LIMIT 1',
    [target],
  );
  return row ? toAsset(row) : null;
}

export async function listMediaAssets(
  tenantId: string,
  opts: { limit?: number; sort?: "largest" | "oldest" | "newest" } = {},
): Promise<MediaAssetRow[]> {
  const limit = Math.min(500, Math.max(1, Math.trunc(opts.limit ?? 200)));
  const order =
    opts.sort === "largest"
      ? '"sizeBytes" DESC, "createdAt" DESC'
      : opts.sort === "oldest"
        ? '"createdAt" ASC'
        : '"createdAt" DESC';
  const rows = await query<MediaAssetRow>(
    `SELECT ${SELECT_MEDIA_ASSET_COLS} ` +
      `FROM "MediaAsset" WHERE "tenantId" = $1 ORDER BY ${order} LIMIT $2`,
    [tenantId, limit],
  );
  return rows.map(toAsset);
}

export async function deleteMediaAsset(
  tenantId: string,
  assetId: string,
): Promise<{ ok: true; asset: MediaAssetRow } | { ok: false; reason: "not_found" }> {
  const row = await queryOne<MediaAssetRow>(
    `SELECT ${SELECT_MEDIA_ASSET_COLS} ` +
      'FROM "MediaAsset" WHERE id = $1 AND "tenantId" = $2 LIMIT 1',
    [assetId, tenantId],
  );
  if (!row) return { ok: false, reason: "not_found" };

  try {
    await deleteObjectByStorage(
      row.storageId ?? SYSTEM_R2_STORAGE_ID,
      row.objectKey ?? row.r2Key,
    );
  } catch (err) {
    console.error("storage deleteObjectByStorage:", err);
  }
  await query('DELETE FROM "MediaAsset" WHERE id = $1 AND "tenantId" = $2', [assetId, tenantId]);
  try {
    const d1 = await getChatD1();
    if (d1) {
      await queryChatD1(
        'DELETE FROM "MediaAsset" WHERE id = ?1 AND "tenantId" = ?2',
        [assetId, tenantId],
        d1,
      );
    }
  } catch {
    /* D1 opsional */
  }
  return { ok: true, asset: toAsset(row) };
}

export async function cleanupOldMedia(
  tenantId: string,
  olderThanDays = AUTO_CLEANUP_DAYS,
): Promise<{ deletedCount: number; freedBytes: number }> {
  const days = Math.min(365, Math.max(1, Math.trunc(olderThanDays)));
  const rows = await query<MediaAssetRow>(
    `SELECT ${SELECT_MEDIA_ASSET_COLS} ` +
      'FROM "MediaAsset" WHERE "tenantId" = $1 AND "createdAt" < NOW() - ($2::int * INTERVAL \'1 day\') LIMIT 1000',
    [tenantId, days],
  );
  try {
    const { cleanupExpiredOcrFingerprints } = await import("@/lib/ocr/fingerprint");
    await cleanupExpiredOcrFingerprints(tenantId, days);
  } catch {
    /* best-effort cleanup */
  }
  if (rows.length === 0) return { deletedCount: 0, freedBytes: 0 };

  let freedBytes = 0;
  for (const row of rows) {
    try {
      await deleteObjectByStorage(
        row.storageId ?? SYSTEM_R2_STORAGE_ID,
        row.objectKey ?? row.r2Key,
      );
    } catch (err) {
      console.error("storage auto-cleanup deleteObjectByStorage:", err);
    }
    freedBytes += Number(row.sizeBytes) || 0;
  }
  const ids = rows.map((r) => r.id);
  await query(
    'DELETE FROM "MediaAsset" WHERE "tenantId" = $1 AND id = ANY($2::text[])',
    [tenantId, ids],
  );
  try {
    const d1 = await getChatD1();
    if (d1) {
      for (const id of ids) {
        await queryChatD1(
          'DELETE FROM "MediaAsset" WHERE id = ?1 AND "tenantId" = ?2',
          [id, tenantId],
          d1,
        ).catch(() => {});
      }
    }
  } catch {
    /* D1 opsional */
  }
  return { deletedCount: rows.length, freedBytes };
}

// ─── Auto-cleanup setting (KV) ──────────────────────────────────────────────

function autoCleanupKey(tenantId: string): string {
  return `tenant:cfg:${tenantId}:storage_auto_cleanup`;
}

function autoCleanupLastRunKey(tenantId: string): string {
  return `tenant:storage_cleanup_last:${tenantId}`;
}

export async function getStorageAutoCleanup(tenantId: string): Promise<boolean> {
  const raw = await kvGetRaw(autoCleanupKey(tenantId));
  return raw === "1";
}

export async function setStorageAutoCleanup(tenantId: string, enabled: boolean): Promise<void> {
  if (enabled) {
    await kvPutRaw(autoCleanupKey(tenantId), "1", 5 * 365 * 24 * 3600);
  } else {
    await kvDelete(autoCleanupKey(tenantId));
    await kvDelete(autoCleanupLastRunKey(tenantId));
  }
}

/**
 * Jalankan pembersihan media > 90 hari bila opsi Auto-Cleanup aktif.
 * Dibatasi 1x per 24 jam per tenant (throttle di KV).
 */
export async function maybeRunAutoCleanup(tenantId: string): Promise<void> {
  try {
    const enabled = await getStorageAutoCleanup(tenantId);
    if (!enabled) return;
    const last = Number((await kvGetRaw(autoCleanupLastRunKey(tenantId))) ?? 0);
    if (Number.isFinite(last) && Date.now() - last < 24 * 3600 * 1000) return;
    await cleanupOldMedia(tenantId, AUTO_CLEANUP_DAYS);
    await kvPutRaw(autoCleanupLastRunKey(tenantId), String(Date.now()), 2 * 24 * 3600);
  } catch (err) {
    console.error("storage maybeRunAutoCleanup:", err);
  }
}

/**
 * Jalankan auto-cleanup untuk semua tenant (dipanggil cron harian).
 * maybeRunAutoCleanup sudah memeriksa flag auto-cleanup + throttle 24 jam KV
 * per tenant; error satu tenant tidak menghentikan tenant lain.
 */
export async function runStorageAutoCleanupAllTenants(): Promise<{ tenants: number; errors: number }> {
  const rows = await query<{ id: string }>('SELECT id FROM "Tenant"');
  let errors = 0;
  for (const row of rows) {
    try {
      await maybeRunAutoCleanup(row.id);
    } catch (err) {
      errors++;
      console.error("storage runStorageAutoCleanupAllTenants:", row.id, err);
    }
  }
  return { tenants: rows.length, errors };
}
