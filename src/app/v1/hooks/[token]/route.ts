import { executeNotificationTemplate } from "@/lib/notifications/execute";
import { getNotificationTemplateByWebhookToken } from "@/lib/notifications/store";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";
import { getRequestId, logEvent } from "@/lib/requestLogger";

const MAX_HOOK_BODY_BYTES = 32_768;
const RESERVED_FIELDS = new Set([
  "to",
  "chatId",
  "mentions",
  "mediaUrl",
  "mediaType",
  "mimetype",
  "filename",
]);

function extractHookInput(body: Record<string, unknown>) {
  const hasExplicitVars =
    body.vars !== undefined &&
    typeof body.vars === "object" &&
    body.vars !== null &&
    !Array.isArray(body.vars);

  const vars: Record<string, unknown> = hasExplicitVars
    ? (body.vars as Record<string, unknown>)
    : Object.fromEntries(
        Object.entries(body).filter(
          ([k, v]) =>
            !RESERVED_FIELDS.has(k) &&
            (typeof v === "string" || typeof v === "number" || typeof v === "boolean"),
        ),
      );

  const rawTo =
    typeof body.to === "string"
      ? body.to
      : typeof body.chatId === "string"
        ? body.chatId
        : undefined;

  const mentions = Array.isArray(body.mentions)
    ? body.mentions.filter((m): m is string => typeof m === "string")
    : undefined;

  const mediaUrl = typeof body.mediaUrl === "string" ? body.mediaUrl : undefined;
  const mediaType = typeof body.mediaType === "string" ? body.mediaType : undefined;
  const mimetype = typeof body.mimetype === "string" ? body.mimetype : undefined;
  const filename = typeof body.filename === "string" ? body.filename : undefined;

  return { vars, to: rawTo, mentions, mediaUrl, mediaType, mimetype, filename };
}

export async function POST(
  req: Request,
  context: { params: Promise<{ token: string }> },
) {
  const requestId = getRequestId(req);

  // Rate limit per IP BEFORE token lookup so unauthenticated brute-force
  // sprays never hammer D1/DB.
  const ipRl = await checkRateLimit(`notif-hook-ip:${clientIp(req)}`, 120, 60_000);
  if (!ipRl.allowed) {
    return Response.json(
      { error: "Terlalu banyak permintaan. Coba lagi nanti." },
      {
        status: 429,
        headers: {
          "x-request-id": requestId,
          ...(ipRl.retryAfterSec ? { "Retry-After": String(ipRl.retryAfterSec) } : {}),
        },
      },
    );
  }

  const { token } = await context.params;

  const template = await getNotificationTemplateByWebhookToken(token ?? "");
  if (!template || !template.isActive) {
    logEvent("warn", "notif_hook_auth_failed", requestId, { ok: false });
    return Response.json(
      { error: "Webhook token tidak valid atau nonaktif" },
      { status: 401, headers: { "x-request-id": requestId } },
    );
  }

  const rl = await checkRateLimit(`notif-hook:${template.tenantId}:${template.id}`, 60, 60_000);
  if (!rl.allowed) {
    return Response.json(
      { error: "Terlalu banyak permintaan. Coba lagi nanti." },
      {
        status: 429,
        headers: {
          "x-request-id": requestId,
          ...(rl.retryAfterSec ? { "Retry-After": String(rl.retryAfterSec) } : {}),
        },
      },
    );
  }

  const rawText = await req.text();
  if (new TextEncoder().encode(rawText).byteLength > MAX_HOOK_BODY_BYTES) {
    return Response.json(
      { error: "Payload webhook maksimal 32 KB" },
      { status: 413, headers: { "x-request-id": requestId } },
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText || "{}");
  } catch {
    return Response.json(
      { error: "Body harus berupa JSON valid" },
      { status: 400, headers: { "x-request-id": requestId } },
    );
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return Response.json(
      { error: "Body harus berupa objek JSON" },
      { status: 400, headers: { "x-request-id": requestId } },
    );
  }

  const hookInput = extractHookInput(parsed as Record<string, unknown>);
  const idemKey = (req.headers.get("idempotency-key") ?? "").trim() || undefined;

  const result = await executeNotificationTemplate(
    template,
    {
      ...hookInput,
      allowTargetOverride: false,
    },
    {
      tenantId: template.tenantId,
      keyId: `hook:${template.id}`,
      requestId,
      idempotencyKey: idemKey,
    },
  );

  if (!result.ok) {
    return Response.json(
      {
        error: result.error,
        ...(result.missingVars ? { missingVars: result.missingVars } : {}),
      },
      {
        status: result.status,
        headers: {
          "x-request-id": requestId,
          ...(result.retryAfterSec ? { "Retry-After": String(result.retryAfterSec) } : {}),
        },
      },
    );
  }

  logEvent("info", "notif_hook_sent", requestId, {
    tenantId: template.tenantId,
    templateId: template.id,
    slug: template.slug,
  });

  return Response.json(result.body, {
    status: result.status,
    headers: { "x-request-id": requestId },
  });
}
