import { verifyVisitorToken } from "@/lib/channels/livechat";
import { recordLivechatInboundMessage } from "@/lib/channels/livechat";
import { queryD1 } from "@/lib/d1";
import { maybeRunAiAutoReply } from "@/lib/ai/autoResponder";
import { detectLivechatButtonsForBotMessage } from "@/lib/ai/buttonFallback";
import {
  LIVECHAT_MEDIA_BLOCKED_ERROR,
  LIVECHAT_OCR_QUOTA_EXCEEDED_ERROR,
} from "@/lib/ai/inputGuard";
import { checkOcrAccess, isOcrImageMedia } from "@/lib/ocr/gate";
import { fetchSafeExternalImage, isSafeExternalImageUrl } from "@/lib/ocr/mediaGuard";
import { runOcrPipeline } from "@/lib/ocr/pipeline";
import { getAiBotConfig } from "@/lib/ai/knowledgeStore";
import { getChatD1, queryChatD1, queryChatD1One } from "@/lib/d1Chat";
import { query, queryOne } from "@/lib/db";
import { buildLivechatCorsHeaders, getLivechatWidgetByKey, isOriginAllowed } from "@/lib/inbox/livechatStore";
import { insertMessageLog } from "@/lib/messageStore";
import { publishRealtimeEvent } from "@/lib/realtime/publisher";
import { getTenantConfig } from "@/lib/tenantConfig";
import { uuidv7 } from "@/lib/uuidv7";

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

  const d1 = await getChatD1();
  if (d1) {
    const [rawRows, users, convRow] = await Promise.all([
      queryChatD1<Record<string, unknown>>(
        'SELECT m.id, m.direction, m.body, m.type, m."mediaUrl", m."senderType", m."senderUserId", m."messageId", m."createdAt" ' +
          'FROM "MessageLog" m ' +
          'JOIN "Conversation" c ON c.id = m."conversationId" ' +
          'WHERE c."tenantId" = ?1 AND c."channelAccountId" = ?2 AND c."externalThreadId" = ?3 ' +
          'AND m."isInternalNote" = 0 ' +
          'ORDER BY m."createdAt" ASC LIMIT 200',
        [claims.tenantId, claims.channelAccountId, claims.visitorSessionId],
        d1,
      ),
      queryD1<{ id: string; name: string | null; email: string }>(
        'SELECT id, name, email FROM "User" WHERE "tenantId" = ?',
        [claims.tenantId],
      ).catch(() => []),
      queryChatD1One<{ status: string; resolvedAt: string | null }>(
        'SELECT status, "resolvedAt" FROM "Conversation" WHERE "tenantId" = ?1 AND "channelAccountId" = ?2 AND "externalThreadId" = ?3 ORDER BY "updatedAt" DESC LIMIT 1',
        [claims.tenantId, claims.channelAccountId, claims.visitorSessionId],
        d1,
      ).catch(() => undefined),
    ]);
    const userMap = new Map(users.map((u) => [u.id, (u.name?.trim() || u.email) ?? null]));
    const botConfig = await getAiBotConfig(claims.tenantId).catch(() => null);
    const fallbackButtons =
      botConfig && botConfig.fallbackMenuEnabled ? botConfig.fallbackButtons : [];
    const rows = rawRows.map((m) => {
      const uid = typeof m.senderUserId === "string" ? m.senderUserId : null;
      const buttons =
        m.senderType === "bot" && typeof m.body === "string"
          ? detectLivechatButtonsForBotMessage(m.body, fallbackButtons)
          : [];
      return {
        ...m,
        senderName: uid ? (userMap.get(uid) ?? null) : null,
        ...(buttons.length > 0 ? { buttons } : {}),
      };
    });
    return Response.json(
      {
        ok: true,
        data: rows,
        conversation: {
          status: convRow?.status ?? "open",
          resolvedAt: convRow?.resolvedAt ?? null,
        },
      },
      { status: 200, headers: corsHeaders },
    );
  }

  const rawRows = await query<Record<string, unknown>>(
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
  const botConfig = await getAiBotConfig(claims.tenantId).catch(() => null);
  const fallbackButtons =
    botConfig && botConfig.fallbackMenuEnabled ? botConfig.fallbackButtons : [];
  const rows = rawRows.map((m) => {
    const buttons =
      m.senderType === "bot" && typeof m.body === "string"
        ? detectLivechatButtonsForBotMessage(m.body, fallbackButtons)
        : [];
    return buttons.length > 0 ? { ...m, buttons } : m;
  });
  const convRow = await queryOne<{ status: string; resolvedAt: string | null }>(
    'SELECT status, "resolvedAt" FROM "Conversation" WHERE "tenantId" = $1 AND "channelAccountId" = $2 AND "externalThreadId" = $3 ORDER BY "updatedAt" DESC LIMIT 1',
    [claims.tenantId, claims.channelAccountId, claims.visitorSessionId],
  ).catch(() => undefined);

  return Response.json(
    {
      ok: true,
      data: rows,
      conversation: {
        status: convRow?.status ?? "open",
        resolvedAt: convRow?.resolvedAt ?? null,
      },
    },
    { status: 200, headers: corsHeaders },
  );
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
    email?: unknown;
    phone?: unknown;
  } | null;

  if (!rawBody) {
    return Response.json({ error: "Body harus berupa JSON" }, { status: 400, headers: corsHeaders });
  }

  const text = typeof rawBody.body === "string" ? rawBody.body.trim() : "";
  const mediaUrl = typeof rawBody.mediaUrl === "string" ? rawBody.mediaUrl.trim() || null : null;
  const senderName = typeof rawBody.name === "string" ? rawBody.name.trim() || null : null;
  const senderEmail = typeof rawBody.email === "string" ? rawBody.email.trim() || null : null;
  const senderPhone = typeof rawBody.phone === "string" ? rawBody.phone.trim() || null : null;
  const rawType = typeof rawBody.type === "string" ? rawBody.type : "text";
  const msgType = ALLOWED_TYPES.has(rawType) ? rawType : "text";

  if (!text && !mediaUrl) {
    return Response.json({ error: "Pesan tidak boleh kosong" }, { status: 400, headers: corsHeaders });
  }

  // Selama percakapan belum di-claim operator (masih ditangani AI / Auto-Response),
  // tolak media non-gambar atau jalankan pipeline OCR untuk gambar yang lolos gate.
  let shouldRunOcr = false;
  let botPaused = false;
  if (mediaUrl !== null || msgType !== "text") {
    const d1Check = await getChatD1();
    const convCheck = d1Check
      ? await queryChatD1One<{ assignedAgentId: string | null; botPaused?: number | boolean | null }>(
          'SELECT "assignedAgentId", "botPaused" FROM "Conversation" WHERE "tenantId" = ?1 AND "channelAccountId" = ?2 AND "externalThreadId" = ?3 ORDER BY "updatedAt" DESC LIMIT 1',
          [claims.tenantId, claims.channelAccountId, claims.visitorSessionId],
          d1Check,
        )
      : await queryOne<{ assignedAgentId: string | null; botPaused?: boolean | null }>(
          'SELECT "assignedAgentId", "botPaused" FROM "Conversation" WHERE "tenantId" = $1 AND "channelAccountId" = $2 AND "externalThreadId" = $3 ORDER BY "updatedAt" DESC LIMIT 1',
          [claims.tenantId, claims.channelAccountId, claims.visitorSessionId],
        );
    botPaused = Boolean(convCheck?.botPaused);
    if (!convCheck?.assignedAgentId) {
      if (!isOcrImageMedia({ type: msgType, mimetype: null }) || !mediaUrl) {
        return Response.json(
          { error: LIVECHAT_MEDIA_BLOCKED_ERROR, code: "MEDIA_BLOCKED" },
          { status: 403, headers: corsHeaders },
        );
      }
      if (!isSafeExternalImageUrl(mediaUrl)) {
        return Response.json(
          { error: LIVECHAT_MEDIA_BLOCKED_ERROR, code: "MEDIA_BLOCKED" },
          { status: 403, headers: corsHeaders },
        );
      }
      const ocrAccess = await checkOcrAccess(claims.tenantId, {
        media: { type: msgType, mimetype: null },
      });
      if (!ocrAccess.allowed) {
        if (ocrAccess.reason === "quota_exceeded") {
          return Response.json(
            { error: LIVECHAT_OCR_QUOTA_EXCEEDED_ERROR, code: "OCR_QUOTA_EXCEEDED" },
            { status: 403, headers: corsHeaders },
          );
        }
        return Response.json(
          { error: LIVECHAT_MEDIA_BLOCKED_ERROR, code: "OCR_BLOCKED" },
          { status: 403, headers: corsHeaders },
        );
      }
      shouldRunOcr = true;
    }
  }

  const saved = await recordLivechatInboundMessage({
    tenantId: claims.tenantId,
    channelAccountId: claims.channelAccountId,
    visitorSessionId: claims.visitorSessionId,
    body: text,
    type: msgType,
    mediaUrl,
    senderName,
    skipAutoReply: shouldRunOcr,
  });

  if (senderEmail || senderPhone) {
    const noteParts: string[] = [];
    if (senderEmail) noteParts.push(`Email: ${senderEmail}`);
    if (senderPhone) noteParts.push(`WA/Telp: ${senderPhone}`);
    const metaJson = JSON.stringify({
      ...(senderEmail ? { email: senderEmail } : {}),
      ...(senderPhone ? { phone: senderPhone } : {}),
    });
    const d1Post = await getChatD1();
    if (d1Post) {
      const nowIso = new Date().toISOString();
      await Promise.all([
        queryChatD1(
          'UPDATE "Contact" SET notes = COALESCE(notes, ?3), "updatedAt" = ?4 WHERE "tenantId" = ?1 AND id IN (SELECT "contactId" FROM "ContactIdentity" WHERE "tenantId" = ?1 AND "channelType" = \'livechat\' AND "externalUserId" = ?2)',
          [claims.tenantId, claims.visitorSessionId, noteParts.join(" · "), nowIso],
          d1Post,
        ),
        queryChatD1(
          'UPDATE "ContactIdentity" SET "metadataJson" = ?3, "updatedAt" = ?4 WHERE "tenantId" = ?1 AND "channelType" = \'livechat\' AND "externalUserId" = ?2',
          [claims.tenantId, claims.visitorSessionId, metaJson, nowIso],
          d1Post,
        ),
      ]).catch(() => {});
    } else {
      await Promise.all([
        query(
          'UPDATE "Contact" SET notes = COALESCE(notes, $3), "updatedAt" = NOW() WHERE "tenantId" = $1 AND id IN (SELECT "contactId" FROM "ContactIdentity" WHERE "tenantId" = $1 AND "channelType" = \'livechat\' AND "externalUserId" = $2)',
          [claims.tenantId, claims.visitorSessionId, noteParts.join(" · ")],
        ),
        query(
          'UPDATE "ContactIdentity" SET "metadataJson" = $3 WHERE "tenantId" = $1 AND "channelType" = \'livechat\' AND "externalUserId" = $2',
          [claims.tenantId, claims.visitorSessionId, metaJson],
        ),
      ]).catch(() => {});
    }
  }

  let ocrStatus: string | undefined;
  if (shouldRunOcr && mediaUrl) {
    const ocrResult = await runOcrPipeline({
      tenantId: claims.tenantId,
      conversationId: saved.conversationId,
      channelType: "livechat",
      externalThreadId: claims.visitorSessionId,
      messageId: saved.messageId,
      caption: text || null,
      declaredType: msgType,
      declaredMimetype: null,
      fetchBytes: () => fetchSafeExternalImage(mediaUrl),
    });

    if (ocrResult.status === "denied") {
      if (ocrResult.reason === "quota_exceeded") {
        return Response.json(
          { error: LIVECHAT_OCR_QUOTA_EXCEEDED_ERROR, code: "OCR_QUOTA_EXCEEDED" },
          { status: 403, headers: corsHeaders },
        );
      }
      return Response.json(
        { error: LIVECHAT_MEDIA_BLOCKED_ERROR, code: "OCR_BLOCKED" },
        { status: 403, headers: corsHeaders },
      );
    }

    if (ocrResult.status === "unsupported_media") {
      return Response.json(
        { error: LIVECHAT_MEDIA_BLOCKED_ERROR, code: "MEDIA_BLOCKED" },
        { status: 403, headers: corsHeaders },
      );
    }

    ocrStatus = ocrResult.status;

    if (ocrResult.internalNote) {
      await insertMessageLog({
        tenantId: claims.tenantId,
        direction: "incoming",
        chatId: claims.visitorSessionId,
        body: ocrResult.internalNote,
        type: "text",
        status: "received",
        messageId: `ocr_note_${saved.messageId}`,
        sentAt: new Date(),
        conversationId: saved.conversationId,
        channelAccountId: claims.channelAccountId,
        senderType: "system",
        isInternalNote: true,
        quotaCount: 0,
      }).catch(() => {});
    }

    let aiHandled = false;
    if (ocrResult.shouldPassToAi && !botPaused) {
      const tenantCfg = await getTenantConfig(claims.tenantId).catch(() => null);
      if (tenantCfg?.addons?.aiChatAssistant) {
        const aiRes = await maybeRunAiAutoReply({
          tenantId: claims.tenantId,
          conversationId: saved.conversationId,
          assignedAgentId: null,
          botPaused,
          channelAccountId: claims.channelAccountId,
          channelType: "livechat",
          channelExternalId: claims.widgetKey,
          channelConfigJson: "{}",
          externalThreadId: claims.visitorSessionId,
          incomingText: [text, ocrResult.aiContextSummary].filter(Boolean).join("\n\n"),
          contactName: senderName,
        }).catch(() => ({ handled: false }));
        aiHandled = Boolean(aiRes?.handled);
      }
    }

    if (!aiHandled && ocrResult.replyText) {
      const outMsgId = `lc_ocr_${uuidv7()}`;
      const outLogId = await insertMessageLog({
        tenantId: claims.tenantId,
        direction: "outgoing",
        chatId: claims.visitorSessionId,
        body: ocrResult.replyText,
        type: "text",
        status: "sent",
        messageId: outMsgId,
        sentAt: new Date(),
        conversationId: saved.conversationId,
        channelAccountId: claims.channelAccountId,
        senderType: "bot",
        externalMessageId: outMsgId,
        quotaCount: 0,
      }).catch(() => "");

      await publishRealtimeEvent({
        tenantId: claims.tenantId,
        type: "message.created",
        payload: {
          id: outLogId || undefined,
          messageId: outMsgId,
          conversationId: saved.conversationId,
          body: ocrResult.replyText,
          type: "text",
          direction: "outgoing",
          senderType: "bot",
        },
        livechatSessionKey: `${claims.tenantId}:${claims.visitorSessionId}`,
      }).catch(() => {});
    }
  }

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
        ...(ocrStatus ? { ocrStatus } : {}),
      },
    },
    { status: 201, headers: corsHeaders },
  );
}
