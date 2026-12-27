import { auth } from "@/lib/auth";
import {
  canManageTenantMembers,
  forbidden,
  parsePrincipal,
  unauthorized,
  type SessionLike,
} from "@/lib/abac";
import { apiError, apiOk } from "@/lib/api/validate";
import { recordAuditFromSession } from "@/lib/audit";
import { checkRateLimit, clientIp, rateLimitResponse } from "@/lib/rate-limit";
import {
  deliverWebhookOnce,
  getWebhookDeliveryForTenant,
  markWebhookDelivery,
  nextRetryDelayMs,
  type WebhookDeliveryStatus,
} from "@/lib/webhookDelivery";

function requireMemberManager(session: SessionLike | null): Response | null {
  const p = parsePrincipal(session);
  if (!p) return unauthorized();
  if (!canManageTenantMembers(p, p.tenantId)) {
    return forbidden("Forbidden — hanya owner atau tenant_admin");
  }
  return null;
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await auth();
  const denied = requireMemberManager(session);
  if (denied) return denied;
  const tenantId = parsePrincipal(session)?.tenantId ?? "";

  const rl = await checkRateLimit(`webhook-retry:${tenantId}:${clientIp(req)}`, 30, 60_000);
  if (!rl.allowed) return rateLimitResponse(rl.retryAfterSec);

  const id = (await params).id?.trim() ?? "";
  if (!id) return apiError(400, "ID log delivery tidak valid");

  try {
    const delivery = await getWebhookDeliveryForTenant(id, tenantId);
    if (!delivery) {
      return apiError(404, "Log delivery webhook tidak ditemukan");
    }

    const attempt = await deliverWebhookOnce(
      delivery.url,
      delivery.payload,
      delivery.signature,
      delivery.event,
    );
    const nextAttempts = (delivery.attempts ?? 0) + 1;

    let finalStatus: WebhookDeliveryStatus;
    if (attempt.ok) {
      finalStatus = "delivered";
      await markWebhookDelivery(delivery.id, {
        status: "delivered",
        attempts: nextAttempts,
        nextAttemptAt: null,
        lastError: null,
      });
    } else {
      const delayMs = nextRetryDelayMs(nextAttempts);
      finalStatus = delayMs === null ? "failed" : "pending";
      await markWebhookDelivery(delivery.id, {
        status: finalStatus,
        attempts: nextAttempts,
        nextAttemptAt: delayMs === null ? null : new Date(Date.now() + delayMs),
        lastError: attempt.error ?? `HTTP ${attempt.status}`,
      });
    }

    await recordAuditFromSession(session, {
      tenantId,
      action: "webhook.delivery.retry",
      targetType: "webhook_delivery",
      targetId: delivery.id,
      meta: {
        event: delivery.event,
        status: finalStatus,
        httpStatus: attempt.status,
      },
    });

    return apiOk({ ok: true, status: finalStatus });
  } catch (e) {
    console.error("admin/webhooks/logs/[id]/retry POST:", e);
    return apiError(500, "Gagal mengirim ulang webhook");
  }
}
