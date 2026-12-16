import { verifyVisitorToken } from "@/lib/channels/livechat";
import { queryD1 } from "@/lib/d1";
import { getChatD1, queryChatD1, queryChatD1One } from "@/lib/d1Chat";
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
    const d1 = await getChatD1();
    const conv = d1
      ? await queryChatD1One<{ id: string; contactName: string | null }>(
          'SELECT c.id, ct.name AS "contactName" ' +
            'FROM "Conversation" c ' +
            'LEFT JOIN "Contact" ct ON ct.id = c."contactId" ' +
            'WHERE c."tenantId" = ?1 AND c."channelAccountId" = ?2 AND c."externalThreadId" = ?3 LIMIT 1',
          [claims.tenantId, claims.channelAccountId, claims.visitorSessionId],
          d1,
        )
      : await queryOne<{ id: string; contactName: string | null }>(
          'SELECT c.id, ct.name AS "contactName" ' +
            'FROM "Conversation" c ' +
            'LEFT JOIN "Contact" ct ON ct.id = c."contactId" ' +
            'WHERE c."tenantId" = $1 AND c."channelAccountId" = $2 AND c."externalThreadId" = $3 LIMIT 1',
          [claims.tenantId, claims.channelAccountId, claims.visitorSessionId],
        );

    let transcriptSent = false;
    let transcriptError: string | undefined;

    if (conv) {
      if (d1) {
        const nowIso = new Date().toISOString();
        await queryChatD1(
          'UPDATE "Conversation" SET status = \'resolved\', "resolvedAt" = ?1, "botPaused" = 0, "updatedAt" = ?1 WHERE id = ?2 AND "tenantId" = ?3',
          [nowIso, conv.id, claims.tenantId],
          d1,
        );
        await queryChatD1(
          'UPDATE "AgentWaitingQueue" ' +
            "SET status = 'resolved', " +
            '"resolvedAt" = ?3, "handleDurationSec" = CASE WHEN "claimedAt" IS NOT NULL THEN MAX(0, CAST((julianday(?3) - julianday("claimedAt")) * 86400 AS INTEGER)) ELSE NULL END, ' +
            '"updatedAt" = ?3 ' +
            'WHERE "conversationId" = ?1 AND "tenantId" = ?2 AND status IN (\'waiting\', \'claimed\')',
          [conv.id, claims.tenantId, nowIso],
          d1,
        ).catch(() => {});
      } else {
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
      }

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
        let msgs: TranscriptMessageRow[];
        if (d1) {
          const [rawMsgs, users] = await Promise.all([
            queryChatD1<TranscriptMessageRow & { senderUserId?: string | null }>(
              'SELECT m.direction, m.body, m."senderType", m."senderUserId", m."createdAt" ' +
                'FROM "MessageLog" m ' +
                'WHERE m."conversationId" = ?1 AND m."tenantId" = ?2 AND m."isInternalNote" = 0 ' +
                'ORDER BY m."createdAt" ASC LIMIT 200',
              [conv.id, claims.tenantId],
              d1,
            ),
            queryD1<{ id: string; name: string | null; email: string }>(
              'SELECT id, name, email FROM "User" WHERE "tenantId" = ?',
              [claims.tenantId],
            ).catch(() => []),
          ]);
          const userMap = new Map(users.map((u) => [u.id, (u.name?.trim() || u.email) ?? null]));
          msgs = rawMsgs.map((m) => ({
            direction: m.direction,
            body: m.body,
            senderType: m.senderType,
            senderName: m.senderUserId ? (userMap.get(m.senderUserId) ?? null) : null,
            createdAt: m.createdAt,
          }));
        } else {
          msgs = await query<TranscriptMessageRow>(
            'SELECT m.direction, m.body, m."senderType", ' +
              'COALESCE(NULLIF(TRIM(u.name), \'\'), u.email) AS "senderName", m."createdAt" ' +
              'FROM "MessageLog" m ' +
              'LEFT JOIN "User" u ON u.id = m."senderUserId" ' +
              'WHERE m."conversationId" = $1 AND m."tenantId" = $2 AND m."isInternalNote" = false ' +
              'ORDER BY m."createdAt" ASC LIMIT 200',
            [conv.id, claims.tenantId],
          );
        }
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
