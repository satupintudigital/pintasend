// ─── RAG Index Job Queue (D1 PINTSEND_CHAT_DB) — Anti HTTP 429 ──────────────
// Memproses embedding FAQ secara asynchronous dalam batch kecil (<= 20) dengan
// exponential backoff bila terkena HTTP 429 / 5xx Gemini.

import { getChatD1, queryChatD1, queryChatD1One } from "@/lib/d1Chat";
import { queryOne } from "@/lib/db";
import { uuidv7 } from "@/lib/uuidv7";
import { upsertKnowledgeVector } from "./faqMatcher";
import type { KnowledgeEntryRecord } from "./knowledgeStore";

const BACKOFF_SECONDS = [10, 30, 90, 300, 900];
const MAX_BATCH_LIMIT = 20;

export async function enqueueRagIndexJob(input: {
  tenantId: string;
  sourceType?: "knowledge_entry" | "document_chunk";
  sourceId: string;
  delaySeconds?: number;
}): Promise<boolean> {
  const d1 = await getChatD1();
  if (!d1) return false;
  const now = new Date();
  const nextRun = new Date(now.getTime() + Math.max(0, input.delaySeconds ?? 0) * 1000).toISOString();
  const nowIso = now.toISOString();
  const sourceType = input.sourceType ?? "knowledge_entry";

  await queryChatD1(
    'INSERT INTO "RagIndexJob" (id, "tenantId", "sourceType", "sourceId", status, attempts, "maxAttempts", "nextRunAt", "lastError", "createdAt", "updatedAt") ' +
      "VALUES (?1, ?2, ?3, ?4, 'pending', 0, 5, ?5, NULL, ?6, ?7) " +
      'ON CONFLICT ("tenantId", "sourceType", "sourceId") DO UPDATE SET ' +
      "status = 'pending', attempts = 0, \"nextRunAt\" = excluded.\"nextRunAt\", \"lastError\" = NULL, \"updatedAt\" = excluded.\"updatedAt\"",
    [uuidv7(), input.tenantId, sourceType, input.sourceId, nextRun, nowIso, nowIso],
    d1,
  ).catch(() => {});
  return true;
}

export async function enqueueAllKnowledgeReindex(
  tenantId: string,
  entries: Array<{ id: string }>,
): Promise<{ enqueued: number }> {
  let enqueued = 0;
  for (const e of entries) {
    const ok = await enqueueRagIndexJob({
      tenantId,
      sourceType: "knowledge_entry",
      sourceId: e.id,
    });
    if (ok) enqueued += 1;
  }
  return { enqueued };
}

export interface RagIndexStatus {
  indexed: number;
  pending: number;
  failed: number;
}

export async function getRagIndexStatus(tenantId: string): Promise<RagIndexStatus> {
  const d1 = await getChatD1();
  if (!d1) return { indexed: 0, pending: 0, failed: 0 };

  try {
    const [vecRow, pendingRow, failedRow] = await Promise.all([
      queryChatD1One<{ cnt: number }>(
        'SELECT COUNT(*) AS cnt FROM "KnowledgeVector" WHERE "tenantId" = ?1 AND "isActive" = 1',
        [tenantId],
        d1,
      ),
      queryChatD1One<{ cnt: number }>(
        'SELECT COUNT(*) AS cnt FROM "RagIndexJob" WHERE "tenantId" = ?1 AND status IN (\'pending\', \'processing\')',
        [tenantId],
        d1,
      ),
      queryChatD1One<{ cnt: number }>(
        'SELECT COUNT(*) AS cnt FROM "RagIndexJob" WHERE "tenantId" = ?1 AND status = \'failed\'',
        [tenantId],
        d1,
      ),
    ]);
    return {
      indexed: Number(vecRow?.cnt ?? 0),
      pending: Number(pendingRow?.cnt ?? 0),
      failed: Number(failedRow?.cnt ?? 0),
    };
  } catch {
    return { indexed: 0, pending: 0, failed: 0 };
  }
}

export async function processDueRagIndexJobs(limit = 20): Promise<{
  processed: number;
  succeeded: number;
  skipped: number;
  retried: number;
  failed: number;
  hasMore: boolean;
}> {
  const d1 = await getChatD1();
  if (!d1) {
    return { processed: 0, succeeded: 0, skipped: 0, retried: 0, failed: 0, hasMore: false };
  }

  const safeLimit = Math.max(1, Math.min(MAX_BATCH_LIMIT, Math.trunc(limit)));
  const nowIso = new Date().toISOString();

  const due = await queryChatD1<{
    id: string;
    tenantId: string;
    sourceType: string;
    sourceId: string;
    attempts: number;
    maxAttempts: number;
  }>(
    'SELECT id, "tenantId", "sourceType", "sourceId", attempts, "maxAttempts" ' +
      'FROM "RagIndexJob" WHERE status = \'pending\' AND "nextRunAt" <= ?1 ' +
      'ORDER BY "nextRunAt" ASC LIMIT ?2',
    [nowIso, safeLimit],
    d1,
  ).catch(() => []);

  let processed = 0;
  let succeeded = 0;
  let skipped = 0;
  let retried = 0;
  let failed = 0;

  for (const job of due) {
    processed += 1;
    const nextAttempt = Number(job.attempts ?? 0) + 1;
    await queryChatD1(
      'UPDATE "RagIndexJob" SET status = \'processing\', attempts = ?1, "updatedAt" = ?2 WHERE id = ?3',
      [nextAttempt, new Date().toISOString(), job.id],
      d1,
    ).catch(() => {});

    if (job.sourceType !== "knowledge_entry") {
      await queryChatD1(
        'UPDATE "RagIndexJob" SET status = \'failed\', "lastError" = ?1, "updatedAt" = ?2 WHERE id = ?3',
        [`sourceType tidak dikenal: ${job.sourceType}`, new Date().toISOString(), job.id],
        d1,
      ).catch(() => {});
      failed += 1;
      continue;
    }

    const entry = await queryOne<KnowledgeEntryRecord>(
      'SELECT id, "tenantId", title, category, content, keywords, "isActive", ' +
        '"directReplyEnabled", "sampleQuestions", "createdBy", "createdAt", "updatedAt" ' +
        'FROM "KnowledgeEntry" WHERE id = $1 AND "tenantId" = $2 LIMIT 1',
      [job.sourceId, job.tenantId],
    ).catch(() => null);

    if (!entry) {
      await queryChatD1('DELETE FROM "RagIndexJob" WHERE id = ?1', [job.id], d1).catch(() => {});
      skipped += 1;
      continue;
    }

    const res = await upsertKnowledgeVector(entry);
    if (res.ok) {
      await queryChatD1(
        'UPDATE "RagIndexJob" SET status = \'done\', "lastError" = NULL, "updatedAt" = ?1 WHERE id = ?2',
        [new Date().toISOString(), job.id],
        d1,
      ).catch(() => {});
      if (res.skipped) skipped += 1;
      else succeeded += 1;
      continue;
    }

    const maxAttempts = Number(job.maxAttempts ?? 5);
    const retryable =
      !res.statusCode || res.statusCode === 429 || res.statusCode >= 500;
    if (retryable && nextAttempt < maxAttempts) {
      const waitSec = BACKOFF_SECONDS[Math.min(nextAttempt - 1, BACKOFF_SECONDS.length - 1)];
      const nextRunAt = new Date(Date.now() + waitSec * 1000).toISOString();
      await queryChatD1(
        'UPDATE "RagIndexJob" SET status = \'pending\', "nextRunAt" = ?1, "lastError" = ?2, "updatedAt" = ?3 WHERE id = ?4',
        [nextRunAt, (res.error ?? "Gagal embed").slice(0, 400), new Date().toISOString(), job.id],
        d1,
      ).catch(() => {});
      retried += 1;
    } else {
      await queryChatD1(
        'UPDATE "RagIndexJob" SET status = \'failed\', "lastError" = ?1, "updatedAt" = ?2 WHERE id = ?3',
        [(res.error ?? "Gagal embed").slice(0, 400), new Date().toISOString(), job.id],
        d1,
      ).catch(() => {});
      failed += 1;
    }
  }

  const remaining = await queryChatD1One<{ cnt: number }>(
    'SELECT COUNT(*) AS cnt FROM "RagIndexJob" WHERE status = \'pending\'',
    [],
    d1,
  ).catch(() => null);

  return {
    processed,
    succeeded,
    skipped,
    retried,
    failed,
    hasMore: Number(remaining?.cnt ?? 0) > 0,
  };
}
