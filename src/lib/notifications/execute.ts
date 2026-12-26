import { normalizeChatId } from "@/lib/chat";
import { executeSendMessage } from "@/lib/sendMessage";
import { saveLastNotificationContext } from "./context";
import { recordNotificationTrigger, type NotificationTemplateRecord } from "./store";
import { renderContextSummary, renderNotificationTemplate } from "./templateEngine";

export interface ExecuteNotificationInput {
  vars?: Record<string, unknown>;
  to?: string;
  deviceId?: string;
  mentions?: string[];
  mediaUrl?: string;
  mediaType?: string;
  mimetype?: string;
  filename?: string;
  /** true untuk REST API (Bearer API key) & dashboard test; false untuk Inbound Webhook statis. */
  allowTargetOverride: boolean;
}

export type ExecuteNotificationResult =
  | { ok: true; status: 200; body: Record<string, unknown> }
  | { ok: false; status: number; error: string; missingVars?: string[]; retryAfterSec?: number };

export async function executeNotificationTemplate(
  template: NotificationTemplateRecord,
  input: ExecuteNotificationInput,
  ctx: { tenantId: string; keyId: string; requestId: string; idempotencyKey?: string },
): Promise<ExecuteNotificationResult> {
  const rawVars = input.vars ?? {};
  const rendered = renderNotificationTemplate(template.bodyTemplate, template.variables, rawVars);
  if (!rendered.ok) {
    return {
      ok: false,
      status: 400,
      error: "Variabel wajib belum lengkap",
      missingVars: rendered.missingVars,
    };
  }

  const candidateTarget =
    template.targetMode === "dynamic"
      ? input.to?.trim() || ""
      : input.allowTargetOverride && input.to?.trim()
        ? input.to.trim()
        : template.defaultTarget?.trim() || "";

  const chatId = normalizeChatId(candidateTarget);
  if (!chatId) {
    return {
      ok: false,
      status: 400,
      error:
        template.targetMode === "dynamic"
          ? 'Target penerima ("to") wajib diisi dan berupa nomor/grup WhatsApp valid'
          : "Target default template belum diatur atau tidak valid",
    };
  }

  const deviceId = input.deviceId?.trim() || template.defaultDeviceId || undefined;
  const mentions =
    Array.isArray(input.mentions) && input.mentions.length > 0
      ? input.mentions
      : template.mentions;

  const mediaUrl = input.mediaUrl?.trim() || "";
  const mediaType = input.mediaType?.trim().toLowerCase() || "";
  if (mediaUrl && !mediaType) {
    return {
      ok: false,
      status: 400,
      error: 'Field "mediaType" wajib diisi saat mengirim "mediaUrl"',
    };
  }

  const payload: Record<string, unknown> = {
    to: chatId,
    text: rendered.text,
    ...(deviceId ? { deviceId } : {}),
    ...(mentions.length > 0 ? { mentions } : {}),
    ...(mediaUrl
      ? {
          mediaUrl,
          mediaType,
          ...(input.mimetype?.trim() ? { mimetype: input.mimetype.trim() } : {}),
          ...(input.filename?.trim() ? { filename: input.filename.trim() } : {}),
        }
      : {}),
  };

  const headers: Record<string, string> = { "content-type": "application/json" };
  if (ctx.idempotencyKey) headers["idempotency-key"] = ctx.idempotencyKey;

  const syntheticReq = new Request("http://internal/v1/messages", {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });

  const sent = await executeSendMessage(syntheticReq, {
    tenantId: ctx.tenantId,
    keyId: ctx.keyId,
    requestId: ctx.requestId,
  });
  if (!sent.ok) {
    return {
      ok: false,
      status: sent.status,
      error: sent.error,
      ...(sent.retryAfterSec ? { retryAfterSec: sent.retryAfterSec } : {}),
    };
  }

  await Promise.all([
    recordNotificationTrigger(template.id),
    saveLastNotificationContext({
      tenantId: ctx.tenantId,
      chatId,
      templateId: template.id,
      templateSlug: template.slug,
      summary: renderContextSummary(template.aiContextTemplate, rendered.text, rawVars),
      personaId: template.aiPersonaId,
      isSensitive: template.isSensitive,
      aiFollowUpEnabled: template.aiFollowUpEnabled,
    }).catch(() => false),
  ]);

  return {
    ok: true,
    status: 200,
    body: {
      ...sent.body,
      templateSlug: template.slug,
      templateName: template.name,
    },
  };
}
