import { verifyVisitorToken } from "@/lib/channels/livechat";
import { query, queryOne } from "@/lib/db";
import { buildLivechatCorsHeaders, getLivechatWidgetByKey, isOriginAllowed } from "@/lib/inbox/livechatStore";
import { sendLivechatTranscriptEmail, type TranscriptMessageRow } from "@/lib/livechatTranscript";
import { publishRealtimeEvent } from "@/lib/realtime/publisher";
import { uuidv7 } from "@/lib/uuidv7";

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

export async function POST(req: Request) {
  const origin = req.headers.get("origin");
  const corsHeaders = buildLivechatCorsHeaders(origin);

  const token = extractBearerToken(req);
  const claims = await verifyVisitorToken(token);
  if (!claims) {
    return Response.json({ error: "Token visitor tidak valid" }, { status: 401, headers: corsHeaders });
  }

  const widget = await getLivechatWidgetByKey(claims.widgetKey);
  if (!widget || !widget.isActive) {
    return Response.json({ error: "Widget tidak ditemukan" }, { status: 404, headers: corsHeaders });
  }

  let isSameOrigin = false;
  if (origin) {
    try {
      isSameOrigin = new URL(req.url).origin === origin;
    } catch {}
  }
  if (!isSameOrigin && !isOriginAllowed(origin ?? "", widget.allowedDomains)) {
    return Response.json({ error: "Origin tidak diizinkan" }, { status: 403, headers: corsHeaders });
  }

  const body = (await req.json().catch(() => ({}))) as {
    email?: unknown;
    sendTranscript?: unknown;
  };
  const email = typeof body?.email === "string" ? body.email.trim() : "";
  const wantTranscript = Boolean(body?.sendTranscript) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

  try {
    const conv = await queryOne<{
      id: string;
      contactName: string | null;
    }>(
      'SELECT c.id, ct.name AS "contactName" ' +
        'FROM "Conversation" c ' +
        'LEFT JOIN "Contact" ct ON ct.id = c."contactId" ' +
        'WHERE c."tenantId" = $1 AND c."channelAccountId" = $2 AND c."externalThreadId" = $3 LIMIT 1',
      [claims.tenantId, claims.channelAccountId, claims.visitorSessionId],
    );

    let transcriptSent = false;
    let transcriptError: string | undefined;

    if (conv) {
      await query(
        'UPDATE "Conversation" SET status = \'resolved\', "resolvedAt" = NOW(), "botPaused" = false, "updatedAt" = NOW() WHERE id = $1 AND "tenantId" = $2',
        [conv.id, claims.tenantId],
      );

      await Promise.resolve(
        query(
          'UPDATE "AgentWaitingQueue" ' +
            "SET status = 'resolved', " +
            '"resolvedAt" = NOW(), "handleDurationSec" = CASE WHEN "claimedAt" IS NOT NULL THEN GREATEST(0, EXTRACT(EPOCH FROM (NOW() - "claimedAt"))::int) ELSE NULL END, ' +
            '"updatedAt" = NOW() ' +
            'WHERE "conversationId" = $1 AND "tenantId" = $2 AND status IN (\'waiting\', \'claimed\')',
          [conv.id, claims.tenantId],
        ),
      ).catch(() => {});

      await Promise.resolve(
        query(
          'INSERT INTO "ConversationEvent" (id, "tenantId", "conversationId", "eventType", "metaJson") VALUES ($1, $2, $3, $4, $5)',
          [
            uuidv7(),
            claims.tenantId,
            conv.id,
            "livechat.ended_by_visitor",
            JSON.stringify({ email: email || null, wantTranscript }),
          ],
        ),
      ).catch(() => {});

      await publishRealtimeEvent({
        tenantId: claims.tenantId,
        type: "conversation.updated",
        payload: {
          conversationId: conv.id,
          status: "resolved",
          botPaused: false,
        },
      }).catch(() => {});

      if (wantTranscript) {
        const msgs = await query<TranscriptMessageRow>(
          'SELECT m.direction, m.body, m."senderType", ' +
            'COALESCE(NULLIF(TRIM(u.name), \'\'), u.email) AS "senderName", m."createdAt" ' +
            'FROM "MessageLog" m ' +
            'LEFT JOIN "User" u ON u.id = m."senderUserId" ' +
            'WHERE m."conversationId" = $1 AND m."tenantId" = $2 AND m."isInternalNote" = false ' +
            'ORDER BY m."createdAt" ASC LIMIT 200',
          [conv.id, claims.tenantId],
        );
        const widgetTitle =
          typeof widget.theme?.title === "string" && widget.theme.title
            ? widget.theme.title
            : "Livechat";
        const emailRes = await sendLivechatTranscriptEmail({
          to: email,
          title: widgetTitle,
          visitorName: conv.contactName,
          messages: msgs,
        });
        transcriptSent = emailRes.ok;
        if (!emailRes.ok) transcriptError = emailRes.error;
      }
    }

    return Response.json(
      { ok: true, ended: true, transcriptSent, ...(transcriptError ? { transcriptError } : {}) },
      { status: 200, headers: corsHeaders },
    );
  } catch (err) {
    console.error("api/public/livechat/end POST:", err);
    return Response.json(
      { error: "Gagal mengakhiri sesi livechat" },
      { status: 500, headers: corsHeaders },
    );
  }
}
