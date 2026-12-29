import { changesChatD1, getChatD1, queryChatD1, queryChatD1One } from "@/lib/d1Chat";
import { queryOne } from "@/lib/db";
import { releaseOcrSlot } from "@/lib/ocr/gate";
import { uuidv7 } from "@/lib/uuidv7";
import { markWorkSignal } from "@/lib/workSignal";

export const OCR_RETRY_DELAY_MS = 5 * 60 * 1000; // 5 minutes
export const OCR_STALE_PROCESSING_MS = 5 * 60 * 1000; // 5 minutes
export const OCR_MAX_RETRIES = 2;

export type OcrRetryJobStatus =
  | "pending"
  | "processing"
  | "sent"
  | "cancelled_handled"
  | "failed";

export interface OcrRetryJobRow {
  id: string;
  tenantId: string;
  conversationId: string;
  channelType: string;
  externalThreadId: string;
  deviceId: string | null;
  messageId: string | null;
  r2Key: string;
  mediaAssetId?: string | null;
  storageId?: string | null;
  mimeType: string;
  tier: string;
  periodKey: string;
  lastStatusCode: number | null;
  lastError: string | null;
  status: OcrRetryJobStatus;
  retryCount: number;
  scheduledAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface OcrRetryRunnerResult {
  handled: boolean;
  retryable?: boolean;
  slotAlreadyReleased?: boolean;
  error?: string;
}

export type OcrRetryRunner = (job: OcrRetryJobRow) => Promise<OcrRetryRunnerResult>;

export interface EnqueueOcrRetryJobInput {
  tenantId: string;
  conversationId: string;
  channelType: string;
  externalThreadId: string;
  deviceId?: string | null;
  messageId?: string | null;
  r2Key: string;
  mediaAssetId?: string | null;
  storageId?: string | null;
  mimeType: string;
  tier: string;
  periodKey: string;
  lastStatusCode?: number | null;
  lastError?: string | null;
  delayMs?: number;
}

export interface ProcessOcrRetrySummary {
  due: number;
  sent: number;
  rescheduled: number;
  cancelledHandled: number;
  failed: number;
}

/**
 * Antrekan job retry OCR ke tabel D1 `OcrRetryJob` dan bangunkan worker via `work:ai-retry`.
 * Slot kuota yang sudah direservasi tetap dipertahankan sampai retry selesai atau batal/gagal permanen.
 */
export async function enqueueOcrRetryJob(
  input: EnqueueOcrRetryJobInput,
): Promise<{ id: string; scheduledAt: string } | null> {
  const db = await getChatD1();
  if (!db) return null;

  const now = new Date();
  const scheduledAtMs = now.getTime() + (input.delayMs ?? OCR_RETRY_DELAY_MS);
  const scheduledAt = new Date(scheduledAtMs).toISOString();
  const nowIso = now.toISOString();
  const id = uuidv7();

  await queryChatD1(
    'INSERT INTO "OcrRetryJob" (' +
      '"id", "tenantId", "conversationId", "channelType", "externalThreadId", "deviceId", "messageId", ' +
      '"r2Key", "mediaAssetId", "storageId", "mimeType", "tier", "periodKey", "lastStatusCode", "lastError", "status", "retryCount", ' +
      '"scheduledAt", "createdAt", "updatedAt"' +
      ") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, ?, ?, ?)",
    [
      id,
      input.tenantId,
      input.conversationId,
      input.channelType,
      input.externalThreadId,
      input.deviceId ?? null,
      input.messageId ?? null,
      input.r2Key,
      input.mediaAssetId ?? null,
      input.storageId ?? null,
      input.mimeType,
      input.tier,
      input.periodKey,
      input.lastStatusCode ?? null,
      input.lastError ? input.lastError.slice(0, 500) : null,
      scheduledAt,
      nowIso,
      nowIso,
    ],
  );

  await markWorkSignal("ai-retry", scheduledAtMs).catch(() => {});

  return { id, scheduledAt };
}

async function recoverStaleProcessingJobs(): Promise<void> {
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const staleBefore = new Date(now - OCR_STALE_PROCESSING_MS).toISOString();
  await changesChatD1(
    'UPDATE "OcrRetryJob" SET "status" = \'pending\', "updatedAt" = ? WHERE "status" = \'processing\' AND "updatedAt" <= ?',
    [nowIso, staleBefore],
  ).catch(() => 0);
}

/** Hitung jumlah job retry OCR yang masih berstatus `pending` di D1. */
export async function countPendingOcrRetryJobs(opts?: {
  dueOnly?: boolean;
}): Promise<number> {
  const db = await getChatD1();
  if (!db) return 0;

  await recoverStaleProcessingJobs();

  const rows = opts?.dueOnly
    ? await queryChatD1<{ cnt: number }>(
        'SELECT COUNT(*) AS cnt FROM "OcrRetryJob" WHERE "status" = \'pending\' AND "scheduledAt" <= ?',
        [new Date().toISOString()],
      ).catch(() => [])
    : await queryChatD1<{ cnt: number }>(
        'SELECT COUNT(*) AS cnt FROM "OcrRetryJob" WHERE "status" = \'pending\'',
      ).catch(() => []);
  const cnt = Number(rows[0]?.cnt ?? 0);
  return Number.isFinite(cnt) ? cnt : 0;
}

async function updateJobStatus(
  id: string,
  status: OcrRetryJobStatus,
  retryCount: number,
  lastError?: string | null,
): Promise<void> {
  await queryChatD1(
    'UPDATE "OcrRetryJob" SET "status" = ?, "retryCount" = ?, "lastError" = COALESCE(?, "lastError"), "updatedAt" = ? WHERE "id" = ? AND "status" IN (\'pending\', \'processing\')',
    [
      status,
      retryCount,
      lastError ? lastError.slice(0, 500) : null,
      new Date().toISOString(),
      id,
    ],
  );
}

async function rescheduleJob(
  id: string,
  retryCount: number,
  scheduledAt: string,
  lastError?: string | null,
): Promise<void> {
  await queryChatD1(
    'UPDATE "OcrRetryJob" SET "status" = \'pending\', "retryCount" = ?, "scheduledAt" = ?, "lastError" = COALESCE(?, "lastError"), "updatedAt" = ? WHERE "id" = ? AND "status" IN (\'pending\', \'processing\')',
    [
      retryCount,
      scheduledAt,
      lastError ? lastError.slice(0, 500) : null,
      new Date().toISOString(),
      id,
    ],
  );
}

async function isConversationHandledByOperator(job: OcrRetryJobRow): Promise<boolean> {
  let conv = await queryChatD1One<{
    assignedAgentId: string | null;
    status: string;
  }>(
    'SELECT "assignedAgentId", "status" FROM "Conversation" WHERE "id" = ? AND "tenantId" = ? LIMIT 1',
    [job.conversationId, job.tenantId],
  ).catch(() => undefined);

  if (!conv) {
    conv = await queryOne<{
      assignedAgentId: string | null;
      status: string;
    }>(
      'SELECT "assignedAgentId", "status" FROM "Conversation" WHERE id = $1 AND "tenantId" = $2 LIMIT 1',
      [job.conversationId, job.tenantId],
    ).catch(() => undefined);
  }

  if (
    conv &&
    (Boolean(conv.assignedAgentId) || conv.status === "resolved" || conv.status === "closed")
  ) {
    return true;
  }

  const since = job.createdAt;
  const newerMsgs = await queryChatD1<{
    direction: string;
    senderType: string | null;
    isInternalNote?: number | boolean | null;
  }>(
    'SELECT "direction", "senderType", "isInternalNote" FROM "MessageLog" WHERE "conversationId" = ? AND "tenantId" = ? AND "createdAt" > ? ORDER BY "createdAt" DESC LIMIT 10',
    [job.conversationId, job.tenantId, since],
  ).catch(() => []);

  return newerMsgs.some(
    (m) =>
      m.direction === "outgoing" &&
      !m.isInternalNote &&
      m.senderType !== "system",
  );
}

/**
 * Proses antrean `OcrRetryJob` yang sudah jatuh tempo.
 * - Batal (assigned/closed/balasan operator) atau gagal permanen -> panggil `releaseOcrSlot`.
 * - Berhasil (`handled: true`) -> status `sent`, slot tetap terpakai.
 * - Gagal retryable & `retryCount + 1 < OCR_MAX_RETRIES` -> jadwalkan ulang 5 menit ke depan tanpa melepas slot.
 */
export async function processDueOcrRetryJobs(
  limit = 20,
  runner?: OcrRetryRunner,
): Promise<ProcessOcrRetrySummary> {
  const summary: ProcessOcrRetrySummary = {
    due: 0,
    sent: 0,
    rescheduled: 0,
    cancelledHandled: 0,
    failed: 0,
  };

  const db = await getChatD1();
  if (!db) return summary;

  await recoverStaleProcessingJobs();

  const nowIso = new Date().toISOString();
  const safeLimit = Math.min(100, Math.max(1, Math.floor(limit)));
  const dueJobs = await queryChatD1<OcrRetryJobRow>(
    'SELECT * FROM "OcrRetryJob" WHERE "status" = \'pending\' AND "scheduledAt" <= ? ORDER BY "scheduledAt" ASC LIMIT ?',
    [nowIso, safeLimit],
  );
  summary.due = dueJobs.length;
  if (dueJobs.length === 0) return summary;

  for (const job of dueJobs) {
    const claimed = await changesChatD1(
      'UPDATE "OcrRetryJob" SET "status" = \'processing\', "updatedAt" = ? WHERE "id" = ? AND "status" = \'pending\'',
      [new Date().toISOString(), job.id],
    ).catch(() => 0);
    if (claimed !== 1) continue;

    if (await isConversationHandledByOperator(job)) {
      await updateJobStatus(job.id, "cancelled_handled", job.retryCount);
      await releaseOcrSlot(job.tenantId, job.periodKey);
      summary.cancelledHandled++;
      continue;
    }

    const nextRetryCount = job.retryCount + 1;
    try {
      const execute: OcrRetryRunner =
        runner ??
        (async () => ({
          handled: false,
          retryable: false,
          error: "OCR retry runner not configured",
        }));

      const res = await execute(job);
      if (res.handled) {
        await updateJobStatus(job.id, "sent", nextRetryCount);
        summary.sent++;
      } else if (res.retryable === true && nextRetryCount < OCR_MAX_RETRIES) {
        const scheduledAtMs = Date.now() + OCR_RETRY_DELAY_MS;
        const scheduledAt = new Date(scheduledAtMs).toISOString();
        await rescheduleJob(job.id, nextRetryCount, scheduledAt, res.error ?? null);
        await markWorkSignal("ai-retry", scheduledAtMs).catch(() => {});
        summary.rescheduled++;
      } else {
        await updateJobStatus(
          job.id,
          "failed",
          nextRetryCount,
          res.error ?? "OCR retry exhausted or non-retryable",
        );
        if (res.slotAlreadyReleased !== true) {
          await releaseOcrSlot(job.tenantId, job.periodKey);
        }
        summary.failed++;
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "OCR retry execution error";
      await updateJobStatus(job.id, "failed", nextRetryCount, msg);
      await releaseOcrSlot(job.tenantId, job.periodKey);
      summary.failed++;
    }
  }

  return summary;
}
