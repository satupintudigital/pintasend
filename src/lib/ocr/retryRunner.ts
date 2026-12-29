import { type OcrTier } from "@/lib/addonKeys";
import { queryD1One } from "@/lib/d1";
import { queryOne } from "@/lib/db";
import { gateway } from "@/lib/gateway";
import { insertMessageLog } from "@/lib/messageStore";
import { runOcrPipeline } from "@/lib/ocr/pipeline";
import {
  OCR_MAX_RETRIES,
  processDueOcrRetryJobs,
  type OcrRetryJobRow,
  type ProcessOcrRetrySummary,
} from "@/lib/ocr/retryQueue";
import { getOcrBinary } from "@/lib/ocr/storage";
import { publishRealtimeEvent } from "@/lib/realtime/publisher";
import { uuidv7 } from "@/lib/uuidv7";

async function resolveDeviceSession(
  tenantId: string,
  deviceId: string,
): Promise<{ sessionId: string; label: string | null } | null> {
  const fromD1 = await queryD1One<{ sessionId: string; label: string | null }>(
    'SELECT "sessionId", "label" FROM "Device" WHERE "id" = ? AND "tenantId" = ? LIMIT 1',
    [deviceId, tenantId],
  ).catch(() => undefined);
  if (fromD1?.sessionId) return fromD1;

  const fromPg = await queryOne<{ sessionId: string; label: string | null }>(
    'SELECT "sessionId", "label" FROM "Device" WHERE id = $1 AND "tenantId" = $2 LIMIT 1',
    [deviceId, tenantId],
  ).catch(() => undefined);
  return fromPg?.sessionId ? fromPg : null;
}

async function deliverOcrRetryReply(
  job: OcrRetryJobRow,
  replyText: string,
): Promise<void> {
  if (job.channelType === "whatsapp_baileys" && job.deviceId) {
    const dev = await resolveDeviceSession(job.tenantId, job.deviceId);
    if (!dev) return;
    const sendRes = await gateway
      .sendText(dev.sessionId, job.externalThreadId, replyText)
      .catch(() => null);
    const outMsgId = sendRes?.messageId ?? sendRes?.id ?? `ocr_retry_${uuidv7()}`;
    await insertMessageLog({
      tenantId: job.tenantId,
      deviceId: job.deviceId,
      deviceLabel: dev.label ?? null,
      direction: "outgoing",
      chatId: job.externalThreadId,
      body: replyText,
      type: "text",
      status: "sent",
      messageId: outMsgId,
      sentAt: new Date(),
      conversationId: job.conversationId,
      senderType: "bot",
      externalMessageId: outMsgId,
    }).catch(() => {});
    return;
  }

  const outMsgId = `lc_ocr_${uuidv7()}`;
  const outLogId = await insertMessageLog({
    tenantId: job.tenantId,
    direction: "outgoing",
    chatId: job.externalThreadId,
    body: replyText,
    type: "text",
    status: "sent",
    messageId: outMsgId,
    sentAt: new Date(),
    conversationId: job.conversationId,
    senderType: "bot",
    externalMessageId: outMsgId,
    quotaCount: 0,
  }).catch(() => "");

  await publishRealtimeEvent({
    tenantId: job.tenantId,
    type: "message.created",
    payload: {
      id: outLogId || undefined,
      messageId: outMsgId,
      conversationId: job.conversationId,
      body: replyText,
      type: "text",
      direction: "outgoing",
      senderType: "bot",
    },
    livechatSessionKey: `${job.tenantId}:${job.externalThreadId}`,
  }).catch(() => {});
}

export async function runOcrRetryBatch(limit = 20): Promise<ProcessOcrRetrySummary> {
  return processDueOcrRetryJobs(limit, async (job) => {
    const binary = await getOcrBinary({
      mediaAssetId: job.mediaAssetId ?? null,
      storageId: job.storageId ?? null,
      r2Key: job.r2Key,
    });
    if (!binary) {
      return {
        handled: false,
        retryable: false,
        error: "OCR binary not found in storage",
      };
    }

    const result = await runOcrPipeline({
      tenantId: job.tenantId,
      conversationId: job.conversationId,
      channelType: job.channelType,
      externalThreadId: job.externalThreadId,
      deviceId: job.deviceId,
      messageId: job.messageId,
      declaredMimetype: job.mimeType,
      fetchBytes: async () => ({
        bytes: binary.data,
        contentType: binary.contentType,
      }),
      preReservedPeriodKey: job.periodKey,
      preSavedR2Key: job.r2Key,
      preSavedMediaAssetId: job.mediaAssetId ?? null,
      preSavedStorageId: job.storageId ?? null,
      isRetry: true,
      allowReschedule: job.retryCount + 1 < OCR_MAX_RETRIES,
      tier: job.tier as OcrTier,
    });

    if (result.status === "retry_enqueued") {
      return {
        handled: false,
        retryable: true,
        error: result.reason ?? "OCR retryable error",
      };
    }
    if (
      result.status === "failed" ||
      result.status === "not_configured" ||
      result.status === "unsupported_media"
    ) {
      return {
        handled: false,
        retryable: false,
        slotAlreadyReleased: true,
        error: result.reason ?? result.status,
      };
    }
    if (result.status === "denied") {
      return {
        handled: false,
        retryable: false,
        error: result.reason ?? "denied",
      };
    }

    if (result.internalNote) {
      await insertMessageLog({
        tenantId: job.tenantId,
        deviceId: job.deviceId,
        direction: "incoming",
        chatId: job.externalThreadId,
        body: result.internalNote,
        type: "text",
        status: "received",
        messageId: `ocr_note_${uuidv7()}`,
        sentAt: new Date(),
        conversationId: job.conversationId,
        senderType: "system",
        isInternalNote: true,
        quotaCount: 0,
      }).catch(() => {});
    }

    if (result.replyText) {
      await deliverOcrRetryReply(job, result.replyText);
    }

    return { handled: true };
  });
}
