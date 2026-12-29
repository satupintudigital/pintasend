import { query, queryOne } from "@/lib/db";
import { uuidv7 } from "@/lib/uuidv7";
import { buildCanonicalObjectKey, resolveModuleFromSource } from "./paths";
import { getStorageProviderRecordById } from "./providers";
import {
  deleteObjectByStorage,
  getObjectByStorage,
  headObjectByStorage,
  putObjectToStorage,
} from "./router";

export const MIGRATION_BATCH_MAX_ITEMS = 10;
export const MIGRATION_BATCH_MAX_BYTES = 20 * 1024 * 1024;
export const CLEANUP_BATCH_MAX_ITEMS = 25;

const SNAPSHOT_INSERT_CHUNK_SIZE = 200;

export type StorageMigrationJobStatus =
  | "pending"
  | "running"
  | "paused"
  | "completed"
  | "completed_with_errors"
  | "cancelled";

export type StorageMigrationItemStatus =
  | "pending"
  | "copied"
  | "skipped"
  | "failed"
  | "source_deleted";

export type StorageMigrationAction =
  | "pause"
  | "resume"
  | "cancel"
  | "retry_failed"
  | "cleanup_source";

export interface StorageMigrationJobRow {
  id: string;
  sourceStorageId: string;
  targetStorageId: string;
  filterTenantId: string | null;
  normalizeKeys: boolean;
  status: StorageMigrationJobStatus;
  totalCount: number;
  copiedCount: number;
  skippedCount: number;
  failedCount: number;
  copiedBytes: number;
  sourceCleanedAt: string | null;
  lockedUntil: string | null;
  lastError: string | null;
  createdByUserId: string | null;
  createdAt: string;
  updatedAt: string;
  finishedAt: string | null;
}

export interface StorageMigrationItemRow {
  id: string;
  jobId: string;
  mediaAssetId: string;
  sourceStorageId: string;
  sourceKey: string;
  targetStorageId: string;
  targetKey: string;
  sizeBytes: number;
  status: StorageMigrationItemStatus;
  error: string | null;
  updatedAt: string;
}

export interface StorageMigrationCleanupResult {
  job: StorageMigrationJobRow;
  deletedCount: number;
  remainingToClean: number;
  stuckCount: number;
  sourceCleanedAt: string | null;
}

export interface StorageMigrationActionResult {
  job: StorageMigrationJobRow;
  retriedCount?: number;
  deletedCount?: number;
  remainingToClean?: number;
  stuckCount?: number;
  sourceCleanedAt?: string | null;
}

export class StorageMigrationError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "StorageMigrationError";
    this.status = status;
  }
}

interface RawJobRow {
  id: string;
  sourceStorageId: string;
  targetStorageId: string;
  filterTenantId: string | null;
  normalizeKeys: boolean;
  status: string;
  totalCount: number | string;
  copiedCount: number | string;
  skippedCount: number | string;
  failedCount: number | string;
  copiedBytes: number | string | bigint;
  sourceCleanedAt: string | Date | null;
  lockedUntil: string | Date | null;
  lastError: string | null;
  createdByUserId: string | null;
  createdAt: string | Date;
  updatedAt: string | Date;
  finishedAt: string | Date | null;
}

interface RawItemRow {
  id: string;
  jobId: string;
  mediaAssetId: string;
  sourceStorageId: string;
  sourceKey: string;
  targetStorageId: string;
  targetKey: string;
  sizeBytes: number | string;
  status: string;
  error: string | null;
  updatedAt: string | Date;
}

interface SnapshotAssetRow {
  id: string;
  tenantId: string;
  storageId: string;
  r2Key: string;
  objectKey: string;
  filename: string;
  mimeType: string;
  sizeBytes: number | string;
  sha256: string | null;
  source: string;
  createdAt: string | Date;
}

interface LiveAssetRow {
  id: string;
  storageId: string;
  r2Key: string;
  objectKey: string;
  legacyKey: string | null;
  mimeType: string;
  sizeBytes: number | string;
  sha256: string | null;
}

const SELECT_JOB_COLUMNS = `
  id, "sourceStorageId", "targetStorageId", "filterTenantId", "normalizeKeys",
  status, "totalCount", "copiedCount", "skippedCount", "failedCount",
  "copiedBytes", "sourceCleanedAt", "lockedUntil", "lastError",
  "createdByUserId", "createdAt", "updatedAt", "finishedAt"
`;

const SELECT_ITEM_COLUMNS = `
  id, "jobId", "mediaAssetId", "sourceStorageId", "sourceKey",
  "targetStorageId", "targetKey", "sizeBytes", status, error, "updatedAt"
`;

function toIsoString(val: string | Date | null | undefined): string | null {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString();
  return String(val);
}

function toDate(val: string | Date | null | undefined): Date {
  if (val instanceof Date) return val;
  if (typeof val === "string") {
    const parsed = new Date(val);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return new Date();
}

function normalizeJobStatus(raw: string): StorageMigrationJobStatus {
  switch (raw) {
    case "running":
    case "paused":
    case "completed":
    case "completed_with_errors":
    case "cancelled":
      return raw;
    default:
      return "pending";
  }
}

function normalizeItemStatus(raw: string): StorageMigrationItemStatus {
  switch (raw) {
    case "copied":
    case "skipped":
    case "failed":
    case "source_deleted":
      return raw;
    default:
      return "pending";
  }
}

function normalizeJobRow(row: RawJobRow): StorageMigrationJobRow {
  return {
    id: String(row.id),
    sourceStorageId: String(row.sourceStorageId),
    targetStorageId: String(row.targetStorageId),
    filterTenantId: row.filterTenantId ?? null,
    normalizeKeys: Boolean(row.normalizeKeys),
    status: normalizeJobStatus(row.status),
    totalCount: Number(row.totalCount) || 0,
    copiedCount: Number(row.copiedCount) || 0,
    skippedCount: Number(row.skippedCount) || 0,
    failedCount: Number(row.failedCount) || 0,
    copiedBytes: Number(row.copiedBytes) || 0,
    sourceCleanedAt: toIsoString(row.sourceCleanedAt),
    lockedUntil: toIsoString(row.lockedUntil),
    lastError: row.lastError ?? null,
    createdByUserId: row.createdByUserId ?? null,
    createdAt: toIsoString(row.createdAt) ?? new Date(0).toISOString(),
    updatedAt: toIsoString(row.updatedAt) ?? new Date(0).toISOString(),
    finishedAt: toIsoString(row.finishedAt),
  };
}

function normalizeItemRow(row: RawItemRow): StorageMigrationItemRow {
  return {
    id: String(row.id),
    jobId: String(row.jobId),
    mediaAssetId: String(row.mediaAssetId),
    sourceStorageId: String(row.sourceStorageId),
    sourceKey: String(row.sourceKey),
    targetStorageId: String(row.targetStorageId),
    targetKey: String(row.targetKey),
    sizeBytes: Number(row.sizeBytes) || 0,
    status: normalizeItemStatus(row.status),
    error: row.error ?? null,
    updatedAt: toIsoString(row.updatedAt) ?? new Date(0).toISOString(),
  };
}

function isTerminalStatus(status: StorageMigrationJobStatus): boolean {
  return (
    status === "completed" ||
    status === "completed_with_errors" ||
    status === "cancelled"
  );
}

function truncateError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.slice(0, 500) || "unknown_error";
}

async function releaseJobLease(jobId: string): Promise<void> {
  await query(
    `UPDATE "StorageMigrationJob"
     SET "lockedUntil" = NULL, "updatedAt" = NOW()
     WHERE id = $1`,
    [jobId],
  ).catch(() => undefined);
}

async function updateItemStatus(
  itemId: string,
  status: StorageMigrationItemStatus,
  error: string | null,
  sizeBytes?: number,
): Promise<void> {
  if (sizeBytes !== undefined) {
    await query(
      `UPDATE "StorageMigrationItem"
       SET status = $2, error = $3, "sizeBytes" = $4, "updatedAt" = NOW()
       WHERE id = $1`,
      [itemId, status, error, sizeBytes],
    );
    return;
  }
  await query(
    `UPDATE "StorageMigrationItem"
     SET status = $2, error = $3, "updatedAt" = NOW()
     WHERE id = $1`,
    [itemId, status, error],
  );
}

export async function listStorageMigrationJobs(
  limit = 50,
): Promise<StorageMigrationJobRow[]> {
  const safeLimit = Math.max(1, Math.min(200, Math.floor(limit) || 50));
  const rows = await query<RawJobRow>(
    `SELECT ${SELECT_JOB_COLUMNS}
     FROM "StorageMigrationJob"
     ORDER BY "createdAt" DESC
     LIMIT $1`,
    [safeLimit],
  );
  return rows.map(normalizeJobRow);
}

export async function getStorageMigrationJobDetail(jobId: string): Promise<{
  job: StorageMigrationJobRow;
  failedItems: StorageMigrationItemRow[];
  copiedPendingCleanupCount: number;
} | null> {
  const id = jobId.trim();
  if (!id) return null;

  const jobRow = await queryOne<RawJobRow>(
    `SELECT ${SELECT_JOB_COLUMNS} FROM "StorageMigrationJob" WHERE id = $1`,
    [id],
  );
  if (!jobRow) return null;

  const [failedRows, pendingCleanupRow] = await Promise.all([
    query<RawItemRow>(
      `SELECT ${SELECT_ITEM_COLUMNS}
       FROM "StorageMigrationItem"
       WHERE "jobId" = $1 AND status = 'failed'
       ORDER BY "updatedAt" DESC, id ASC
       LIMIT 100`,
      [id],
    ),
    queryOne<{ cnt: number | string }>(
      `SELECT COUNT(*)::int AS cnt
       FROM "StorageMigrationItem"
       WHERE "jobId" = $1 AND status = 'copied'`,
      [id],
    ),
  ]);

  return {
    job: normalizeJobRow(jobRow),
    failedItems: failedRows.map(normalizeItemRow),
    copiedPendingCleanupCount: Number(pendingCleanupRow?.cnt ?? 0),
  };
}

export async function createStorageMigrationJob(input: {
  sourceStorageId: string;
  targetStorageId: string;
  filterTenantId?: string | null;
  normalizeKeys?: boolean;
  createdByUserId?: string | null;
}): Promise<StorageMigrationJobRow> {
  const sourceStorageId = (input.sourceStorageId ?? "").trim();
  const targetStorageId = (input.targetStorageId ?? "").trim();
  const filterTenantId = input.filterTenantId?.trim() || null;
  const normalizeKeys = input.normalizeKeys ?? true;
  const createdByUserId = input.createdByUserId?.trim() || null;

  if (!sourceStorageId || !targetStorageId) {
    throw new StorageMigrationError(
      "Source dan target storage wajib dipilih.",
      400,
    );
  }
  if (sourceStorageId === targetStorageId) {
    throw new StorageMigrationError(
      "Source dan target storage tidak boleh sama.",
      400,
    );
  }

  const [sourceProvider, targetProvider] = await Promise.all([
    getStorageProviderRecordById(sourceStorageId),
    getStorageProviderRecordById(targetStorageId),
  ]);

  if (!sourceProvider) {
    throw new StorageMigrationError("Source storage tidak ditemukan.", 404);
  }
  if (!targetProvider) {
    throw new StorageMigrationError("Target storage tidak ditemukan.", 404);
  }
  if (!targetProvider.isActive) {
    throw new StorageMigrationError(
      "Target storage sedang tidak aktif dan tidak dapat menerima migrasi.",
      409,
    );
  }

  const assets = filterTenantId
    ? await query<SnapshotAssetRow>(
        `SELECT id, "tenantId", "storageId", "r2Key", "objectKey", filename,
                "mimeType", "sizeBytes", sha256, source, "createdAt"
         FROM "MediaAsset"
         WHERE "storageId" = $1 AND "tenantId" = $2
         ORDER BY "createdAt" ASC, id ASC`,
        [sourceStorageId, filterTenantId],
      )
    : await query<SnapshotAssetRow>(
        `SELECT id, "tenantId", "storageId", "r2Key", "objectKey", filename,
                "mimeType", "sizeBytes", sha256, source, "createdAt"
         FROM "MediaAsset"
         WHERE "storageId" = $1
         ORDER BY "createdAt" ASC, id ASC`,
        [sourceStorageId],
      );

  const jobId = uuidv7();
  const totalCount = assets.length;
  const initialStatus: StorageMigrationJobStatus =
    totalCount === 0 ? "completed" : "pending";

  const jobRow = await queryOne<RawJobRow>(
    `INSERT INTO "StorageMigrationJob" (
       id, "sourceStorageId", "targetStorageId", "filterTenantId", "normalizeKeys",
       status, "totalCount", "createdByUserId", "finishedAt"
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CASE WHEN $6 = 'completed' THEN NOW() ELSE NULL END)
     RETURNING ${SELECT_JOB_COLUMNS}`,
    [
      jobId,
      sourceStorageId,
      targetStorageId,
      filterTenantId,
      normalizeKeys,
      initialStatus,
      totalCount,
      createdByUserId,
    ],
  );
  if (!jobRow) {
    throw new StorageMigrationError("Gagal membuat job migrasi storage.", 500);
  }

  for (let i = 0; i < assets.length; i += SNAPSHOT_INSERT_CHUNK_SIZE) {
    const chunk = assets.slice(i, i + SNAPSHOT_INSERT_CHUNK_SIZE);
    const valuesSql: string[] = [];
    const params: unknown[] = [];

    for (const asset of chunk) {
      const sourceKey = (asset.objectKey || asset.r2Key).trim();
      const targetKey = normalizeKeys
        ? buildCanonicalObjectKey({
            module: resolveModuleFromSource(asset.source),
            tenantId: asset.tenantId,
            now: toDate(asset.createdAt),
            mimeType: asset.mimeType,
            originalName: asset.filename,
            assetId: asset.id,
            sha256: asset.sha256,
          })
        : sourceKey;

      const base = params.length;
      params.push(
        uuidv7(),
        jobId,
        asset.id,
        sourceStorageId,
        sourceKey,
        targetStorageId,
        targetKey,
        Number(asset.sizeBytes) || 0,
      );
      valuesSql.push(
        `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8}, 'pending')`,
      );
    }

    await query(
      `INSERT INTO "StorageMigrationItem" (
         id, "jobId", "mediaAssetId", "sourceStorageId", "sourceKey",
         "targetStorageId", "targetKey", "sizeBytes", status
       ) VALUES ${valuesSql.join(", ")}
       ON CONFLICT ("jobId", "mediaAssetId") DO NOTHING`,
      params,
    );
  }

  return normalizeJobRow(jobRow);
}

export async function runStorageMigrationStep(jobId: string): Promise<{
  job: StorageMigrationJobRow;
  processed: number;
  copied: number;
  skipped: number;
  failed: number;
  done: boolean;
}> {
  const id = jobId.trim();
  if (!id) {
    throw new StorageMigrationError("Job ID wajib diisi.", 400);
  }

  const claimedRow = await queryOne<RawJobRow>(
    `UPDATE "StorageMigrationJob"
     SET status = 'running',
         "lockedUntil" = NOW() + INTERVAL '2 minutes',
         "updatedAt" = NOW()
     WHERE id = $1
       AND status IN ('pending', 'running')
       AND ("lockedUntil" IS NULL OR "lockedUntil" < NOW())
     RETURNING ${SELECT_JOB_COLUMNS}`,
    [id],
  );

  if (!claimedRow) {
    const existingRow = await queryOne<RawJobRow>(
      `SELECT ${SELECT_JOB_COLUMNS} FROM "StorageMigrationJob" WHERE id = $1`,
      [id],
    );
    if (!existingRow) {
      throw new StorageMigrationError("Job migrasi tidak ditemukan.", 404);
    }
    const existing = normalizeJobRow(existingRow);
    return {
      job: existing,
      processed: 0,
      copied: 0,
      skipped: 0,
      failed: 0,
      done: isTerminalStatus(existing.status),
    };
  }

  let currentJob = normalizeJobRow(claimedRow);
  let processed = 0;
  let copied = 0;
  let skipped = 0;
  let failed = 0;
  let copiedBytesDelta = 0;
  let bytesProcessed = 0;
  let lastError: string | null = null;
  let done = false;

  try {
    const items = await query<RawItemRow>(
      `SELECT ${SELECT_ITEM_COLUMNS}
       FROM "StorageMigrationItem"
       WHERE "jobId" = $1 AND status = 'pending'
       ORDER BY id ASC
       LIMIT $2`,
      [id, MIGRATION_BATCH_MAX_ITEMS],
    );

    if (items.length === 0) {
      const terminalStatus: StorageMigrationJobStatus =
        currentJob.failedCount > 0 ? "completed_with_errors" : "completed";
      const finalized = await queryOne<RawJobRow>(
        `UPDATE "StorageMigrationJob"
         SET status = $2,
             "finishedAt" = COALESCE("finishedAt", NOW()),
             "lockedUntil" = NULL,
             "updatedAt" = NOW()
         WHERE id = $1
         RETURNING ${SELECT_JOB_COLUMNS}`,
        [id, terminalStatus],
      );
      if (finalized) {
        currentJob = normalizeJobRow(finalized);
      }
      return {
        job: currentJob,
        processed: 0,
        copied: 0,
        skipped: 0,
        failed: 0,
        done: true,
      };
    }

    for (const rawItem of items) {
      if (processed > 0 && bytesProcessed >= MIGRATION_BATCH_MAX_BYTES) {
        break;
      }

      const item = normalizeItemRow(rawItem);
      processed += 1;

      try {
        const asset = await queryOne<LiveAssetRow>(
          `SELECT id, "storageId", "r2Key", "objectKey", "legacyKey",
                  "mimeType", "sizeBytes", sha256
           FROM "MediaAsset"
           WHERE id = $1`,
          [item.mediaAssetId],
        );

        if (!asset) {
          await updateItemStatus(item.id, "skipped", "asset_deleted");
          skipped += 1;
          continue;
        }

        if (asset.storageId === item.targetStorageId) {
          await updateItemStatus(item.id, "skipped", "already_on_target");
          skipped += 1;
          continue;
        }

        const src = await getObjectByStorage(
          item.sourceStorageId,
          item.sourceKey,
        );
        if (!src) {
          lastError = "source_not_found";
          await updateItemStatus(item.id, "failed", "source_not_found");
          failed += 1;
          continue;
        }

        const contentType =
          src.contentType || asset.mimeType || "application/octet-stream";

        // Copy-first: write to target without deleting source.
        const putRes = await putObjectToStorage(
          item.targetStorageId,
          item.targetKey,
          src.data,
          contentType,
        );

        // Verify HEAD size matches written payload before flipping pointer.
        const head = await headObjectByStorage(
          item.targetStorageId,
          item.targetKey,
        );
        if (!head || head.contentLength !== src.data.byteLength) {
          const verifyErr = head ? "size_mismatch" : "target_verify_failed";
          lastError = verifyErr;
          await updateItemStatus(item.id, "failed", verifyErr);
          failed += 1;
          continue;
        }

        // Atomically flip MediaAsset pointer with optimistic sourceStorageId guard, preserving legacyKey.
        const flipped = await query<{ id: string }>(
          `UPDATE "MediaAsset"
           SET "storageId" = $2,
               "objectKey" = $3,
               "legacyKey" = COALESCE("legacyKey", "r2Key"),
               "r2Key" = $3,
               "sha256" = $4
           WHERE id = $1 AND "storageId" = $5
           RETURNING id`,
          [
            item.mediaAssetId,
            item.targetStorageId,
            item.targetKey,
            putRes.sha256,
            item.sourceStorageId,
          ],
        );

        if (!flipped || flipped.length === 0) {
          await updateItemStatus(item.id, "skipped", "source_storage_changed");
          skipped += 1;
          continue;
        }

        await updateItemStatus(item.id, "copied", null, src.data.byteLength);
        copied += 1;
        copiedBytesDelta += src.data.byteLength;
        bytesProcessed += src.data.byteLength;
      } catch (err) {
        const errMsg = truncateError(err);
        lastError = errMsg;
        failed += 1;
        await updateItemStatus(item.id, "failed", errMsg).catch(
          () => undefined,
        );
      }
    }

    const remainingRow = await queryOne<{ cnt: number | string }>(
      `SELECT COUNT(*)::int AS cnt
       FROM "StorageMigrationItem"
       WHERE "jobId" = $1 AND status = 'pending'`,
      [id],
    );
    const remainingCount = Number(remainingRow?.cnt ?? 0);
    const totalFailedAfter = currentJob.failedCount + failed;
    done = remainingCount === 0;

    const nextStatus: StorageMigrationJobStatus = done
      ? totalFailedAfter > 0
        ? "completed_with_errors"
        : "completed"
      : "running";

    const updatedJobRow = await queryOne<RawJobRow>(
      `UPDATE "StorageMigrationJob"
       SET "copiedCount" = "copiedCount" + $2,
           "skippedCount" = "skippedCount" + $3,
           "failedCount" = "failedCount" + $4,
           "copiedBytes" = "copiedBytes" + $5,
           "lastError" = COALESCE($6, "lastError"),
           status = CASE WHEN status = 'running' THEN $7 ELSE status END,
           "finishedAt" = CASE WHEN $8 THEN NOW() ELSE "finishedAt" END,
           "updatedAt" = NOW()
       WHERE id = $1
       RETURNING ${SELECT_JOB_COLUMNS}`,
      [
        id,
        copied,
        skipped,
        failed,
        copiedBytesDelta,
        lastError,
        nextStatus,
        done,
      ],
    );
    if (updatedJobRow) {
      currentJob = normalizeJobRow(updatedJobRow);
    }

    return {
      job: currentJob,
      processed,
      copied,
      skipped,
      failed,
      done,
    };
  } finally {
    await releaseJobLease(id);
  }
}

export async function runNextPendingStorageMigrationStep(): Promise<{
  ran: boolean;
  jobId?: string;
  result?: Awaited<ReturnType<typeof runStorageMigrationStep>>;
}> {
  const nextJob = await queryOne<{ id: string }>(
    `SELECT id
     FROM "StorageMigrationJob"
     WHERE status IN ('pending', 'running')
       AND ("lockedUntil" IS NULL OR "lockedUntil" < NOW())
     ORDER BY "createdAt" ASC
     LIMIT 1`,
  );

  if (!nextJob?.id) {
    return { ran: false };
  }

  const result = await runStorageMigrationStep(String(nextJob.id));
  return { ran: true, jobId: String(nextJob.id), result };
}

export async function performStorageMigrationAction(
  jobId: string,
  action: StorageMigrationAction,
): Promise<StorageMigrationActionResult> {
  const id = jobId.trim();
  if (!id) {
    throw new StorageMigrationError("Job ID wajib diisi.", 400);
  }

  const existingRow = await queryOne<RawJobRow>(
    `SELECT ${SELECT_JOB_COLUMNS} FROM "StorageMigrationJob" WHERE id = $1`,
    [id],
  );
  if (!existingRow) {
    throw new StorageMigrationError("Job migrasi tidak ditemukan.", 404);
  }
  const existing = normalizeJobRow(existingRow);

  if (action === "pause") {
    if (existing.status !== "pending" && existing.status !== "running") {
      throw new StorageMigrationError(
        `Job berstatus "${existing.status}" tidak dapat dijeda.`,
        409,
      );
    }
    const updated = await queryOne<RawJobRow>(
      `UPDATE "StorageMigrationJob"
       SET status = 'paused', "lockedUntil" = NULL, "updatedAt" = NOW()
       WHERE id = $1
       RETURNING ${SELECT_JOB_COLUMNS}`,
      [id],
    );
    return { job: updated ? normalizeJobRow(updated) : { ...existing, status: "paused" } };
  }

  if (action === "resume") {
    if (existing.status !== "paused") {
      throw new StorageMigrationError(
        `Job berstatus "${existing.status}" tidak dapat dilanjutkan.`,
        409,
      );
    }
    const updated = await queryOne<RawJobRow>(
      `UPDATE "StorageMigrationJob"
       SET status = 'pending', "lockedUntil" = NULL, "updatedAt" = NOW()
       WHERE id = $1
       RETURNING ${SELECT_JOB_COLUMNS}`,
      [id],
    );
    return { job: updated ? normalizeJobRow(updated) : { ...existing, status: "pending" } };
  }

  if (action === "cancel") {
    if (isTerminalStatus(existing.status)) {
      throw new StorageMigrationError(
        `Job berstatus "${existing.status}" tidak dapat dibatalkan.`,
        409,
      );
    }
    const updated = await queryOne<RawJobRow>(
      `UPDATE "StorageMigrationJob"
       SET status = 'cancelled', "lockedUntil" = NULL, "finishedAt" = NOW(), "updatedAt" = NOW()
       WHERE id = $1
       RETURNING ${SELECT_JOB_COLUMNS}`,
      [id],
    );
    return {
      job: updated
        ? normalizeJobRow(updated)
        : { ...existing, status: "cancelled" },
    };
  }

  if (action === "retry_failed") {
    if (existing.status === "running") {
      throw new StorageMigrationError(
        "Job sedang berjalan dan tidak dapat dicoba ulang saat ini.",
        409,
      );
    }
    if (
      existing.lockedUntil !== null &&
      new Date(existing.lockedUntil).getTime() > Date.now()
    ) {
      throw new StorageMigrationError(
        "Job sedang dikunci oleh proses lain. Coba lagi sebentar.",
        409,
      );
    }
    if (existing.status !== "completed_with_errors") {
      throw new StorageMigrationError(
        `Job berstatus "${existing.status}" tidak dapat dicoba ulang.`,
        409,
      );
    }

    const claimed = await queryOne<RawJobRow>(
      `UPDATE "StorageMigrationJob"
       SET "lockedUntil" = NOW() + INTERVAL '2 minutes',
           "updatedAt" = NOW()
       WHERE id = $1
         AND status = 'completed_with_errors'
         AND ("lockedUntil" IS NULL OR "lockedUntil" < NOW())
       RETURNING ${SELECT_JOB_COLUMNS}`,
      [id],
    );
    if (!claimed) {
      throw new StorageMigrationError(
        "Job sedang berjalan atau dikunci oleh proses lain. Coba lagi sebentar.",
        409,
      );
    }

    try {
      const failedCountRow = await queryOne<{ cnt: number | string }>(
        `SELECT COUNT(*)::int AS cnt
         FROM "StorageMigrationItem"
         WHERE "jobId" = $1 AND status = 'failed'`,
        [id],
      );
      const retriedCount = Number(failedCountRow?.cnt ?? 0);
      if (retriedCount === 0) {
        throw new StorageMigrationError(
          "Tidak ada item gagal untuk dicoba ulang.",
          409,
        );
      }

      await query(
        `UPDATE "StorageMigrationItem"
         SET status = 'pending', error = NULL, "updatedAt" = NOW()
         WHERE "jobId" = $1 AND status = 'failed'`,
        [id],
      );

      const updated = await queryOne<RawJobRow>(
        `UPDATE "StorageMigrationJob"
         SET status = 'pending',
             "failedCount" = 0,
             "lastError" = NULL,
             "finishedAt" = NULL,
             "updatedAt" = NOW()
         WHERE id = $1
           AND status = 'completed_with_errors'
         RETURNING ${SELECT_JOB_COLUMNS}`,
        [id],
      );

      return {
        job: updated
          ? normalizeJobRow(updated)
          : { ...existing, status: "pending", failedCount: 0, lockedUntil: null },
        retriedCount,
      };
    } finally {
      await releaseJobLease(id);
    }
  }

  if (action === "cleanup_source") {
    if (existing.status !== "completed") {
      throw new StorageMigrationError(
        "Pembersihan source hanya diizinkan saat status job adalah completed.",
        409,
      );
    }
    if (existing.failedCount > 0) {
      throw new StorageMigrationError(
        "Pembersihan source ditolak karena masih terdapat item yang gagal.",
        409,
      );
    }
    if (existing.sourceCleanedAt !== null) {
      throw new StorageMigrationError(
        "Source untuk job ini sudah selesai dibersihkan.",
        409,
      );
    }

    const claimed = await queryOne<RawJobRow>(
      `UPDATE "StorageMigrationJob"
       SET "lockedUntil" = NOW() + INTERVAL '2 minutes',
           "updatedAt" = NOW()
       WHERE id = $1
         AND status = 'completed'
         AND "failedCount" = 0
         AND "sourceCleanedAt" IS NULL
         AND ("lockedUntil" IS NULL OR "lockedUntil" < NOW())
       RETURNING ${SELECT_JOB_COLUMNS}`,
      [id],
    );
    if (!claimed) {
      throw new StorageMigrationError(
        "Job sedang dikunci oleh proses lain. Coba lagi sebentar.",
        409,
      );
    }

    let currentJob = normalizeJobRow(claimed);
    let deletedCount = 0;

    try {
      const copiedItems = await query<RawItemRow>(
        `SELECT ${SELECT_ITEM_COLUMNS}
         FROM "StorageMigrationItem"
         WHERE "jobId" = $1 AND status = 'copied' AND error IS NULL
         ORDER BY id ASC
         LIMIT $2`,
        [id, CLEANUP_BATCH_MAX_ITEMS],
      );

      for (const rawItem of copiedItems) {
        const item = normalizeItemRow(rawItem);
        try {
          // Never delete source unless target HEAD is confirmed present.
          const targetHead = await headObjectByStorage(
            item.targetStorageId,
            item.targetKey,
          );
          if (!targetHead) {
            await updateItemStatus(
              item.id,
              "copied",
              "target_missing_before_cleanup",
            );
            continue;
          }

          await deleteObjectByStorage(item.sourceStorageId, item.sourceKey);
          await updateItemStatus(item.id, "source_deleted", null);
          deletedCount += 1;
        } catch (err) {
          await updateItemStatus(item.id, "copied", truncateError(err)).catch(
            () => undefined,
          );
        }
      }

      const countsRow = await queryOne<{
        remaining: number | string;
        stuck: number | string;
      }>(
        `SELECT
           COUNT(*) FILTER (WHERE error IS NULL)::int AS remaining,
           COUNT(*) FILTER (WHERE error IS NOT NULL)::int AS stuck
         FROM "StorageMigrationItem"
         WHERE "jobId" = $1 AND status = 'copied'`,
        [id],
      );
      const remainingToClean = Number(countsRow?.remaining ?? 0);
      const stuckCount = Number(countsRow?.stuck ?? 0);
      let sourceCleanedAt: string | null = currentJob.sourceCleanedAt;

      if (remainingToClean === 0 && stuckCount === 0) {
        const cleanedRow = await queryOne<RawJobRow>(
          `UPDATE "StorageMigrationJob"
           SET "sourceCleanedAt" = NOW(), "updatedAt" = NOW()
           WHERE id = $1
           RETURNING ${SELECT_JOB_COLUMNS}`,
          [id],
        );
        if (cleanedRow) {
          currentJob = normalizeJobRow(cleanedRow);
          sourceCleanedAt = currentJob.sourceCleanedAt;
        }
      }

      return {
        job: currentJob,
        deletedCount,
        remainingToClean,
        stuckCount,
        sourceCleanedAt,
      };
    } finally {
      await releaseJobLease(id);
    }
  }

  throw new StorageMigrationError(`Aksi migrasi tidak dikenal: ${action}`, 400);
}
