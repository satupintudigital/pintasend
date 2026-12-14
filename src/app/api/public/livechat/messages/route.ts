import { verifyVisitorToken } from "@/lib/channels/livechat";
import { query } from "@/lib/db";
import { resolveOrCreateContact, resolveOrCreateConversation } from "@/lib/inbox/conversationStore";
import { buildLivechatCorsHeaders, getLivechatWidgetByKey, isOriginAllowed } from "@/lib/inbox/livechatStore";
import { insertMessageLog } from "@/lib/messageStore";
import { publishRealtimeEvent } from "@/lib/realtime/publisher";
import { uuidv7 } from "@/lib/uuidv7";

const ALLOWED_TYPES = new Set(["text", "image", "document", "video", "audio"]);

function extractBearerToken(req: Request): string {
  const auth = req.headers.get("authorization") ?? "";
  if (auth.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  return req.headers.get("x-visitor-token")?.trim() ?? "";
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

  const rows = await query<Record<string, unknown>>(
    'SELECT m.id, m.direction, m.body, m.type, m."mediaUrl", m."senderType", m."messageId", m."createdAt" ' +
      'FROM "MessageLog" m ' +
      'JOIN "Conversation" c ON c.id = m."conversationId" ' +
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

  const widget = await getLivechatWidgetByKey(claims.widgetKey);
  if (widget && !isOriginAllowed(origin ?? "", widget.allowedDomains)) {
    return Response.json({ error: "Origin tidak diizinkan" }, { status: 403, headers: corsHeaders });
  }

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

  const contact = await resolveOrCreateContact({
    tenantId: claims.tenantId,
    channelType: "livechat",
    externalUserId: claims.visitorSessionId,
    name: senderName,
  });

  const conversation = await resolveOrCreateConversation({
    tenantId: claims.tenantId,
    channelAccountId: claims.channelAccountId,
    contactId: contact.id,
    externalThreadId: claims.visitorSessionId,
  });

  const messageId = `lc_${uuidv7()}`;
  const now = new Date();

  await insertMessageLog({
    tenantId: claims.tenantId,
    direction: "incoming",
    chatId: claims.visitorSessionId,
    body: text,
    type: msgType,
    status: "received",
    messageId,
    mediaUrl,
    sentAt: now,
    conversationId: conversation.id,
    channelAccountId: claims.channelAccountId,
    senderType: "contact",
    externalMessageId: messageId,
    quotaCount: 0,
  });

  await publishRealtimeEvent({
    tenantId: claims.tenantId,
    type: "message.created",
    payload: {
      conversationId: conversation.id,
      messageId,
      body: text,
      type: msgType,
      senderType: "contact",
      createdAt: now.toISOString(),
    },
  }).catch((e) => console.error("livechat publishRealtimeEvent error:", e));

  return Response.json(
    {
      ok: true,
      data: {
        messageId,
        conversationId: conversation.id,
        body: text,
        type: msgType,
        senderType: "contact",
        createdAt: now.toISOString(),
      },
    },
    { status: 201, headers: corsHeaders },
  );
}
