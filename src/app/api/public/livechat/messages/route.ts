import { recordLivechatInboundMessage, verifyVisitorToken } from "@/lib/channels/livechat";
import { query } from "@/lib/db";
import { buildLivechatCorsHeaders, getLivechatWidgetByKey, isOriginAllowed } from "@/lib/inbox/livechatStore";

const ALLOWED_TYPES = new Set(["text", "image", "document", "video", "audio"]);

function extractBearerToken(req: Request): string {
  const auth = req.headers.get("authorization") ?? "";
  if (auth.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  return req.headers.get("x-visitor-token")?.trim() ?? "";
}

async function authorizeWidgetAndOrigin(
  widgetKey: string,
  origin: string | null,
  reqUrl: string,
  corsHeaders: Record<string, string>,
): Promise<Response | null> {
  const widget = await getLivechatWidgetByKey(widgetKey);
  if (!widget || !widget.isActive) {
    return Response.json({ error: "Widget tidak ditemukan" }, { status: 404, headers: corsHeaders });
  }
  let isSameOrigin = false;
  if (origin) {
    try {
      isSameOrigin = new URL(reqUrl).origin === origin;
    } catch {}
  }
  if (!isSameOrigin && !isOriginAllowed(origin ?? "", widget.allowedDomains)) {
    return Response.json({ error: "Origin tidak diizinkan" }, { status: 403, headers: corsHeaders });
  }
  return null;
}

export async function OPTIONS(req: Request) {
  const origin = req.headers.get("origin");
  return new Response(null, {
    status: 204,
    headers: buildLivechatCorsHeaders(origin),
  });
}

export async function GET(req: Request) {
  const origin = req.headers.get("origin");
  const corsHeaders = buildLivechatCorsHeaders(origin);

  const token = extractBearerToken(req);
  const claims = await verifyVisitorToken(token);
  if (!claims) {
    return Response.json({ error: "Token visitor tidak valid" }, { status: 401, headers: corsHeaders });
  }

  const widgetErr = await authorizeWidgetAndOrigin(claims.widgetKey, origin, req.url, corsHeaders);
  if (widgetErr) return widgetErr;

  const rows = await query<Record<string, unknown>>(
    'SELECT m.id, m.direction, m.body, m.type, m."mediaUrl", m."senderType", m."messageId", m."createdAt", ' +
      'COALESCE(NULLIF(TRIM(u.name), \'\'), u.email) AS "senderName" ' +
      'FROM "MessageLog" m ' +
      'JOIN "Conversation" c ON c.id = m."conversationId" ' +
      'LEFT JOIN "User" u ON u.id = m."senderUserId" ' +
      'WHERE c."tenantId" = $1 AND c."channelAccountId" = $2 AND c."externalThreadId" = $3 ' +
      'AND m."isInternalNote" = false ' +
      'ORDER BY m."createdAt" ASC LIMIT 200',
    [claims.tenantId, claims.channelAccountId, claims.visitorSessionId],
  );

  return Response.json({ ok: true, data: rows }, { status: 200, headers: corsHeaders });
}

export async function POST(req: Request) {
  const origin = req.headers.get("origin");
  const corsHeaders = buildLivechatCorsHeaders(origin);

  const token = extractBearerToken(req);
  const claims = await verifyVisitorToken(token);
  if (!claims) {
    return Response.json({ error: "Token visitor tidak valid" }, { status: 401, headers: corsHeaders });
  }

  const widgetErr = await authorizeWidgetAndOrigin(claims.widgetKey, origin, req.url, corsHeaders);
  if (widgetErr) return widgetErr;

  const rawBody = (await req.json().catch(() => null)) as {
    body?: unknown;
    type?: unknown;
    mediaUrl?: unknown;
    name?: unknown;
  } | null;

  if (!rawBody) {
    return Response.json({ error: "Body harus berupa JSON" }, { status: 400, headers: corsHeaders });
  }

  const text = typeof rawBody.body === "string" ? rawBody.body.trim() : "";
  const mediaUrl = typeof rawBody.mediaUrl === "string" ? rawBody.mediaUrl.trim() || null : null;
  const senderName = typeof rawBody.name === "string" ? rawBody.name.trim() || null : null;
  const rawType = typeof rawBody.type === "string" ? rawBody.type : "text";
  const msgType = ALLOWED_TYPES.has(rawType) ? rawType : "text";

  if (!text && !mediaUrl) {
    return Response.json({ error: "Pesan tidak boleh kosong" }, { status: 400, headers: corsHeaders });
  }

  const saved = await recordLivechatInboundMessage({
    tenantId: claims.tenantId,
    channelAccountId: claims.channelAccountId,
    visitorSessionId: claims.visitorSessionId,
    body: text,
    type: msgType,
    mediaUrl,
    senderName,
  });

  return Response.json(
    {
      ok: true,
      data: {
        messageId: saved.messageId,
        conversationId: saved.conversationId,
        body: text,
        type: msgType,
        senderType: "contact",
        createdAt: saved.createdAt,
      },
    },
    { status: 201, headers: corsHeaders },
  );
}
