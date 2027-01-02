import { changesChatD1, getChatD1, queryChatD1 } from "@/lib/d1Chat";
import { uuidv7 } from "@/lib/uuidv7";
import { markWorkSignal } from "@/lib/workSignal";
import { getAiBotConfig } from "./knowledgeStore";
import { RETRYABLE_HTTP_STATUSES } from "./providers/types";

export const AI_RETRY_DELAY_MS = 5 * 60 * 1000; // 5 minutes
export const AI_RETRY_LOCK_STALE_MS = 5 * 60 * 1000; // Reclaim stuck processing locks after 5 minutes

export type AiRetryJobStatus =
  | "pending"
  | "processing"
  | "sent"
  | "cancelled_superseded"
  | "cancelled_handled"
  | "cancelled_disabled"
  | "failed";

export interface AiRetryJobRow {
  id: string;
  tenantId: string;
  conversationId: string;
  channelType: string;
  externalThreadId: string;
  deviceId: string | null;
  contactName: string | null;
  incomingText: string;
  triggerMessageCreatedAt: string | null;
  lastStatusCode: number | null;
  lastError: string | null;
  status: AiRetryJobStatus;
  retryCount: number;
  scheduledAt: string;
  createdAt: string;
  updatedAt: string;
}

export function isRetryableAiStatus(statusCode?: number | null): boolean {
  if (typeof statusCode !== "number") return false;
  return RETRYABLE_HTTP_STATUSES.has(statusCode);
}

export async function enqueueAiRetryJob(input: {
  tenantId: string;
  conversationId: string;
  channelType: string;
  externalThreadId: string;
  deviceId?: string | null;
  contactName?: string | null;
  incomingText: string;
  triggerMessageCreatedAt?: string | null;
  lastStatusCode?: number | null;
  lastError?: string | null;
  delayMs?: number;
}): Promise<{ id: string; scheduledAt: string } | null> {
  const db = await getChatD1();
  if (!db) return null;

  const now = new Date();
  const scheduledAtMs = now.getTime() + (input.delayMs ?? AI_RETRY_DELAY_MS);
  const scheduledAt = new Date(scheduledAtMs).toISOString();
  const nowIso = now.toISOString();
  const id = uuidv7();

  await queryChatD1(
    'INSERT INTO "AiRetryJob" (' +
      '"id", "tenantId", "conversationId", "channelType", "externalThreadId", "deviceId", "contactName", ' +
      '"incomingText", "triggerMessageCreatedAt", "lastStatusCode", "lastError", "status", "retryCount", ' +
      '"scheduledAt", "createdAt", "updatedAt"' +
      ") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, ?, ?, ?)",
    [
      id,
      input.tenantId,
      input.conversationId,
      input.channelType,
      input.externalThreadId,
      input.deviceId ?? null,
      input.contactName ?? null,
      input.incomingText.slice(0, 2000),
      input.triggerMessageCreatedAt ?? nowIso,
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

async function updateJobStatus(
  id: string,
  status: AiRetryJobStatus,
  retryCount: number,
  lastError?: string | null,
): Promise<void> {
  await queryChatD1(
    'UPDATE "AiRetryJob" SET "status" = ?, "retryCount" = ?, "lastError" = COALESCE(?, "lastError"), "updatedAt" = ? WHERE "id" = ?',
    [status, retryCount, lastError ?? null, new Date().toISOString(), id],
  );
}

async function claimAiRetryJob(id: string, staleCutoffIso: string): Promise<boolean> {
  const changes = await changesChatD1(
    'UPDATE "AiRetryJob" SET "status" = \'processing\', "updatedAt" = ? ' +
      'WHERE "id" = ? AND ("status" = \'pending\' OR ("status" = \'processing\' AND "updatedAt" <= ?))',
    [new Date().toISOString(), id, staleCutoffIso],
  );
  return changes > 0;
}

export interface ProcessAiRetrySummary {
  due: number;
  sent: number;
  skippedClaimed: number;
  cancelledSuperseded: number;
  cancelledHandled: number;
  cancelledDisabled: number;
  failed: number;
}

export async function processDueAiRetryJobs(
  limit = 20,
  runner?: (job: AiRetryJobRow) => Promise<{ handled: boolean }>,
): Promise<ProcessAiRetrySummary> {
  const summary: ProcessAiRetrySummary = {
    due: 0,
    sent: 0,
    skippedClaimed: 0,
    cancelledSuperseded: 0,
    cancelledHandled: 0,
    cancelledDisabled: 0,
    failed: 0,
  };

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const staleCutoffIso = new Date(nowMs - AI_RETRY_LOCK_STALE_MS).toISOString();
  const safeLimit = Math.min(100, Math.max(1, Math.floor(limit)));
  const dueJobs = await queryChatD1<AiRetryJobRow>(
    'SELECT * FROM "AiRetryJob" ' +
      'WHERE ("status" = \'pending\' AND "scheduledAt" <= ?) ' +
      'OR ("status" = \'processing\' AND "updatedAt" <= ?) ' +
      'ORDER BY "scheduledAt" ASC LIMIT ?',
    [nowIso, staleCutoffIso, safeLimit],
  );
  summary.due = dueJobs.length;
  if (dueJobs.length === 0) return summary;

  for (const job of dueJobs) {
    // 0. Atomic claim so overlapping cron ticks never double-send the same job
    const claimed = await claimAiRetryJob(job.id, staleCutoffIso);
    if (!claimed) {
      summary.skippedClaimed++;
      continue;
    }

    // 1. Ensure AI bot is still enabled for this tenant
    const config = await getAiBotConfig(job.tenantId).catch(() => null);
    if (!config || !config.isActive) {
      await updateJobStatus(job.id, "cancelled_disabled", job.retryCount);
      summary.cancelledDisabled++;
      continue;
    }

    // 2. Guard against newer incoming user message or operator reply
    const since = job.triggerMessageCreatedAt || job.createdAt;
    const newerMsgs = await queryChatD1<{ direction: string; senderType: string | null }>(
      'SELECT "direction", "senderType" FROM "MessageLog" WHERE "conversationId" = ? AND "createdAt" > ? ORDER BY "createdAt" DESC LIMIT 5',
      [job.conversationId, since],
    ).catch(() => []);

    if (newerMsgs.some((m) => m.direction === "incoming")) {
      await updateJobStatus(job.id, "cancelled_superseded", job.retryCount);
      summary.cancelledSuperseded++;
      continue;
    }

    if (newerMsgs.some((m) => m.direction === "outgoing")) {
      await updateJobStatus(job.id, "cancelled_handled", job.retryCount);
      summary.cancelledHandled++;
      continue;
    }

    // 3. Re-run auto-reply once (without re-enqueueing)
    try {
      const execute =
        runner ??
        (async (j: AiRetryJobRow) => {
          const { queryOne } = await import("@/lib/db");
          const conv = await queryOne<{
            assignedAgentId: string | null;
            botPaused: boolean;
            status: string;
            channelAccountId: string;
            channelType: string;
            channelExternalId: string;
            channelConfigJson: string;
            aiPersonaId: string | null;
          }>(
            'SELECT c."assignedAgentId", c."botPaused", c.status, c."channelAccountId", ' +
              'ca.type AS "channelType", ca."externalId" AS "channelExternalId", ' +
              'ca."configJson" AS "channelConfigJson", c."aiPersonaId" ' +
              'FROM "Conversation" c ' +
              'JOIN "ChannelAccount" ca ON ca.id = c."channelAccountId" ' +
              'WHERE c.id = $1 AND c."tenantId" = $2 LIMIT 1',
            [j.conversationId, j.tenantId],
          );
          if (!conv || conv.assignedAgentId || conv.botPaused || conv.status === "closed") {
            return { handled: false };
          }
          const { maybeRunAiAutoReply } = await import("./autoResponder");
          return maybeRunAiAutoReply({
            tenantId: j.tenantId,
            conversationId: j.conversationId,
            assignedAgentId: conv.assignedAgentId,
            botPaused: conv.botPaused,
            channelAccountId: conv.channelAccountId,
            channelType: conv.channelType,
            channelExternalId: conv.channelExternalId,
            channelConfigJson: conv.channelConfigJson,
            externalThreadId: j.externalThreadId,
            incomingText: j.incomingText,
            contactName: j.contactName ?? null,
            aiPersonaId: conv.aiPersonaId,
            skipRetryEnqueue: true,
          });
        });

      const res = await execute(job);
      if (res.handled) {
        await updateJobStatus(job.id, "sent", job.retryCount + 1);
        summary.sent++;
      } else {
        await updateJobStatus(job.id, "failed", job.retryCount + 1, "Retry returned unhandled");
        summary.failed++;
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Retry execution error";
      await updateJobStatus(job.id, "failed", job.retryCount + 1, msg);
      summary.failed++;
    }
  }

  return summary;
}
