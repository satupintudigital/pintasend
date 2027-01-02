import { canViewConversation, forbidden, shouldPreserveInboxUnread } from "@/lib/abac";
import { getChannelAdapter } from "@/lib/channels/registry";
import { queryD1 } from "@/lib/d1";
import { getChatD1, queryChatD1, queryChatD1One } from "@/lib/d1Chat";
import { query, queryOne } from "@/lib/db";
import { insertMessageLog } from "@/lib/messageStore";
import { checkRateLimit, rateLimitResponse } from "@/lib/rate-limit";
import { publishRealtimeEvent } from "@/lib/realtime/publisher";
import { assertTenantCanOperate } from "@/lib/tenantGate";
import { evaluateOperatorSendGate, SEND_GATE_NOT_OWNER_MESSAGE, SEND_GATE_RESOLVED_MESSAGE } from "@/lib/inbox/sendGate";
import { uuidv7 } from "@/lib/uuidv7";
import { loadMemberInboxAccess, requireInboxPrincipal } from "../../../_access";

interface ConversationDetailRow {
  id: string;
  tenantId: string;
  channelAccountId: string;
  contactId: string;
  externalThreadId: string;
  status: string;
  assignedAgentId: string | null;
  teamId: string | null;
  botPaused: boolean;
  unreadCount?: number;
  hasWaitingRequest?: number | boolean | null;
  channelType: string;
  channelExternalId: string;
  channelConfigJson: string;
  channelDeviceId: string | null;
  channelName: string;
  contactName: string | null;
  contactChatId: string | null;
  contactTrustLevel?: number;
  contactAiLockedUntil?: string | null;
  contactViolationCount?: number;
}

const ALLOWED_TYPES = new Set(["text", "image", "document", "video", "audio"]);
const PAGE_LIMIT_DEFAULT = 50;
const PAGE_LIMIT_MAX = 100;

function isAllowedMediaUrl(raw: string, req: Request): boolean {
  try {
    const origin = new URL(req.url).origin;
    const parsed = new URL(raw, origin);
    if (!parsed.pathname.startsWith("/api/media/")) return false;
    const allowedOrigins = new Set([origin]);
    const appUrl = process.env.NEXT_PUBLIC_APP_URL;
    if (appUrl) allowedOrigins.add(new URL(appUrl).origin);
    return allowedOrigins.has(parsed.origin);
  } catch {
    return false;
  }
}

async function loadAuthorizedConversation(
  conversationId: string,
  principal: Parameters<typeof loadMemberInboxAccess>[0],
): Promise<{ ok: true; conv: ConversationDetailRow } | { ok: false; response: Response }> {
  try {
    const d1 = await getChatD1();
    const conv = d1
      ? await queryChatD1One<Omit<ConversationDetailRow, "botPaused"> & { botPaused: number | boolean }>(
          'SELECT c.id, c."tenantId", c."channelAccountId", c."contactId", c."externalThreadId", ' +
            'c.status, c."assignedAgentId", c."teamId", c."botPaused", c."unreadCount", ' +
            'EXISTS (SELECT 1 FROM "AgentWaitingQueue" wq WHERE wq."conversationId" = c.id AND wq."tenantId" = c."tenantId" AND wq.status = \'waiting\') AS "hasWaitingRequest", ' +
            'ca.type AS "channelType", ca."externalId" AS "channelExternalId", ' +
            'ca."configJson" AS "channelConfigJson", ca."deviceId" AS "channelDeviceId", ca.name AS "channelName", ' +
            'ct.name AS "contactName", ct."chatId" AS "contactChatId", ' +
            'ct."trustLevel" AS "contactTrustLevel", ct."aiLockedUntil" AS "contactAiLockedUntil", ct."violationCount" AS "contactViolationCount" ' +
            'FROM "Conversation" c ' +
            'JOIN "ChannelAccount" ca ON ca.id = c."channelAccountId" ' +
            'JOIN "Contact" ct ON ct.id = c."contactId" ' +
            'WHERE c.id = ?1 AND c."tenantId" = ?2 LIMIT 1',
          [conversationId, principal.tenantId],
          d1,
        ).then((r) => (r ? { ...r, botPaused: Boolean(r.botPaused) } : undefined))
      : await queryOne<ConversationDetailRow>(
          'SELECT c.id, c."tenantId", c."channelAccountId", c."contactId", c."externalThreadId", ' +
            'c.status, c."assignedAgentId", c."teamId", c."botPaused", c."unreadCount", ' +
            'EXISTS (SELECT 1 FROM "AgentWaitingQueue" wq WHERE wq."conversationId" = c.id AND wq."tenantId" = c."tenantId" AND wq.status = \'waiting\') AS "hasWaitingRequest", ' +
            'ca.type AS "channelType", ca."externalId" AS "channelExternalId", ' +
            'ca."configJson" AS "channelConfigJson", ca."deviceId" AS "channelDeviceId", ca.name AS "channelName", ' +
            'ct.name AS "contactName", ct."chatId" AS "contactChatId", ' +
            'ct."trustLevel" AS "contactTrustLevel", ct."aiLockedUntil" AS "contactAiLockedUntil", ct."violationCount" AS "contactViolationCount" ' +
            'FROM "Conversation" c ' +
            'JOIN "ChannelAccount" ca ON ca.id = c."channelAccountId" ' +
            'JOIN "Contact" ct ON ct.id = c."contactId" ' +
            'WHERE c.id = $1 AND c."tenantId" = $2 LIMIT 1',
          [conversationId, principal.tenantId],
        );
    if (!conv) {
      return { ok: false, response: Response.json({ error: "Percakapan tidak ditemukan" }, { status: 404 }) };
    }

    const { scope, memberTeamIds } = await loadMemberInboxAccess(principal);
    const allowed = canViewConversation(
      principal,
      scope,
      {
        tenantId: conv.tenantId,
        assignedAgentId: conv.assignedAgentId,
        teamId: conv.teamId,
      },
      memberTeamIds,
    );
    if (!allowed) {
      return { ok: false, response: forbidden() };
    }
    return { ok: true, conv };
  } catch (err) {
    console.error("loadAuthorizedConversation error:", err);
    return { ok: false, response: Response.json({ error: "Gagal memuat percakapan" }, { status: 500 }) };
  }
}

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;
  const { id } = await context.params;

  const url = new URL(req.url);
  const beforeRaw = (url.searchParams.get("before") ?? "").trim();
  const limitRaw = Number(url.searchParams.get("limit") ?? PAGE_LIMIT_DEFAULT);
  const limit = Number.isFinite(limitRaw)
    ? Math.min(PAGE_LIMIT_MAX, Math.max(1, Math.trunc(limitRaw)))
    : PAGE_LIMIT_DEFAULT;
  let before: string | null = null;
  if (beforeRaw) {
    const parsed = Date.parse(beforeRaw);
    if (Number.isNaN(parsed)) {
      return Response.json({ error: "Parameter before tidak valid" }, { status: 400 });
    }
    before = new Date(parsed).toISOString();
  }

  const loaded = await loadAuthorizedConversation(id, principal);
  if (!loaded.ok) return loaded.response;
  const { conv } = loaded;

  try {
    const d1 = await getChatD1();
    if (d1) {
      const nowIso = new Date().toISOString();
      const d1Params: unknown[] = [conv.id, conv.tenantId];
      let beforeCond = "";
      if (before) {
        d1Params.push(before);
        beforeCond = ` AND m."createdAt" < ?${d1Params.length}`;
      }
      d1Params.push(limit + 1);
      const [rawMessages, users] = await Promise.all([
        queryChatD1<Record<string, unknown>>(
          'SELECT m.id, m."tenantId", m.direction, m."chatId", m.body, m.type, m.status, m."messageId", ' +
            'm."mediaUrl", m.mimetype, m."senderType", m."senderUserId", m."isInternalNote", m."externalMessageId", m."createdAt" ' +
            'FROM "MessageLog" m ' +
            `WHERE m."conversationId" = ?1 AND m."tenantId" = ?2${beforeCond} ` +
            `ORDER BY m."createdAt" DESC, m.id DESC LIMIT ?${d1Params.length}`,
          d1Params,
          d1,
        ),
        queryD1<{ id: string; name: string | null; email: string; role: string }>(
          'SELECT id, name, email, role FROM "User" WHERE "tenantId" = ?',
          [conv.tenantId],
        ).catch(() => []),
      ]);
      if (!shouldPreserveInboxUnread(principal) && (conv.unreadCount ?? 1) > 0) {
        await queryChatD1(
          'UPDATE "Conversation" SET "unreadCount" = 0, "updatedAt" = ?1 WHERE id = ?2 AND "tenantId" = ?3',
          [nowIso, conv.id, conv.tenantId],
          d1,
        );
      }
      const hasMore = rawMessages.length > limit;
      const pageRows = rawMessages.slice(0, limit).reverse();
      const userMap = new Map(users.map((u) => [u.id, u]));
      const messages = pageRows.map((m) => {
        const uid = typeof m.senderUserId === "string" ? m.senderUserId : null;
        const u = uid ? userMap.get(uid) : undefined;
        return {
          ...m,
          isInternalNote: Boolean(m.isInternalNote),
          senderName: u?.name ?? null,
          senderEmail: u?.email ?? null,
          senderRole: u?.role ?? null,
        };
      });
      const oldestRow = pageRows[0];
      const nextCursor =
        hasMore && oldestRow && typeof oldestRow.createdAt === "string"
          ? oldestRow.createdAt
          : null;
      return Response.json({
        ok: true,
        data: messages,
        hasMore,
        nextCursor,
        conversation: conv,
      });
    }

    const params: unknown[] = [conv.id, conv.tenantId];
    let beforeCond = "";
    if (before) {
      params.push(before);
      beforeCond = ` AND m."createdAt" < $${params.length}`;
    }
    params.push(limit + 1);
    const rawMessages = await query<Record<string, unknown>>(
      'SELECT m.id, m."tenantId", m.direction, m."chatId", m.body, m.type, m.status, m."messageId", ' +
        'm."mediaUrl", m.mimetype, m."senderType", m."senderUserId", m."isInternalNote", m."externalMessageId", m."createdAt", ' +
        'u.name AS "senderName", u.email AS "senderEmail", u.role AS "senderRole" ' +
        'FROM "MessageLog" m ' +
        'LEFT JOIN "User" u ON u.id = m."senderUserId" ' +
        `WHERE m."conversationId" = $1 AND m."tenantId" = $2${beforeCond} ` +
        `ORDER BY m."createdAt" DESC, m.id DESC LIMIT $${params.length}`,
      params,
    );
    if (!shouldPreserveInboxUnread(principal) && (conv.unreadCount ?? 1) > 0) {
      await query(
        'UPDATE "Conversation" SET "unreadCount" = 0, "updatedAt" = NOW() WHERE id = $1 AND "tenantId" = $2',
        [conv.id, conv.tenantId],
      );
    }
    const hasMore = rawMessages.length > limit;
    const messages = rawMessages.slice(0, limit).reverse();

    const oldestRow = messages[0];
    const nextCursor =
      hasMore && oldestRow && typeof oldestRow.createdAt === "string"
        ? oldestRow.createdAt
        : null;
    return Response.json({
      ok: true,
      data: messages,
      hasMore,
      nextCursor,
      conversation: conv,
    });
  } catch (err) {
    console.error("api/inbox/conversations/[id]/messages GET:", err);
    return Response.json({ error: "Gagal memuat pesan percakapan" }, { status: 500 });
  }
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;
  const { id } = await context.params;

  const gate = await assertTenantCanOperate(principal.tenantId);
  if (!gate.ok) {
    return Response.json({ error: gate.error }, { status: 403 });
  }

  const rl = await checkRateLimit(
    `inbox-send:${principal.tenantId}:${principal.id}`,
    30,
    60_000,
  );
  if (!rl.allowed) return rateLimitResponse(rl.retryAfterSec);

  const rawBody = (await req.json().catch(() => null)) as {
    body?: unknown;
    type?: unknown;
    mediaUrl?: unknown;
    filename?: unknown;
    mimetype?: unknown;
    isInternalNote?: unknown;
  } | null;

  if (!rawBody) {
    return Response.json({ error: "Body harus berupa JSON" }, { status: 400 });
  }

  const text = typeof rawBody.body === "string" ? rawBody.body.trim() : "";
  const mediaUrl = typeof rawBody.mediaUrl === "string" ? rawBody.mediaUrl.trim() || null : null;
  const filename = typeof rawBody.filename === "string" ? rawBody.filename.trim() || null : null;
  const mimetype = typeof rawBody.mimetype === "string" ? rawBody.mimetype.trim() || null : null;
  const isInternalNote = Boolean(rawBody.isInternalNote);
  const rawType = typeof rawBody.type === "string" ? rawBody.type : "text";
  const msgType = ALLOWED_TYPES.has(rawType)
    ? (rawType as "text" | "image" | "document" | "video" | "audio")
    : "text";

  if (!text && !mediaUrl) {
    return Response.json({ error: "Pesan tidak boleh kosong" }, { status: 400 });
  }
  if (mediaUrl && !isAllowedMediaUrl(mediaUrl, req)) {
    return Response.json({ error: "URL media tidak valid" }, { status: 400 });
  }

  const loaded = await loadAuthorizedConversation(id, principal);
  if (!loaded.ok) return loaded.response;
  const { conv } = loaded;

  // Gate operator: hanya agen yang ditugaskan (atau balasan pertama atas
  // permintaan user di waiting list — auto-claim) yang boleh membalas kontak.
  // Catatan internal tidak dikirim ke pelanggan sehingga tetap diizinkan.
  if (!isInternalNote) {
    const gate = evaluateOperatorSendGate(principal, {
      assignedAgentId: conv.assignedAgentId,
      status: conv.status,
      hasWaitingRequest: Boolean(conv.hasWaitingRequest),
    });
    if (!gate.allowed) {
      return Response.json(
        { error: gate.reason === "resolved" ? SEND_GATE_RESOLVED_MESSAGE : SEND_GATE_NOT_OWNER_MESSAGE },
        { status: 409 },
      );
    }
  }

  const senderName = (principal.name?.trim() || principal.email || "").trim() || null;

  let externalMessageId: string | null = null;
  if (!isInternalNote) {
    const adapter = getChannelAdapter(conv.channelType);
    if (!adapter) {
      return Response.json({ error: `Channel adapter '${conv.channelType}' tidak tersedia` }, { status: 400 });
    }

    const outboundBody =
      conv.channelType !== "livechat" && senderName && text
        ? `${text}\n\n_— ${senderName}_`
        : text;

    const sendRes = await adapter.sendMessage(
      {
        id: conv.channelAccountId,
        tenantId: conv.tenantId,
        type: conv.channelType,
        externalId: conv.channelExternalId,
        configJson: conv.channelConfigJson,
      },
      { id: conv.id, externalThreadId: conv.externalThreadId },
      { body: outboundBody, type: msgType, mediaUrl, filename, mimetype, senderName },
    );

    if (sendRes.status === "failed") {
      await insertMessageLog({
        tenantId: conv.tenantId,
        deviceId: conv.channelDeviceId,
        direction: "outgoing",
        chatId: conv.externalThreadId,
        body: text,
        type: msgType,
        status: "failed",
        messageId: null,
        mediaUrl,
        mimetype,
        sentAt: new Date(),
        quotaCount: 0,
        conversationId: conv.id,
        channelAccountId: conv.channelAccountId,
        senderType: "agent",
        senderUserId: principal.id,
        isInternalNote,
      }).catch((e) => console.error("insertMessageLog failed-send error:", e));
      return Response.json(
        { error: sendRes.error ?? "Gagal mengirim pesan ke kanal" },
        { status: 502 },
      );
    }
    externalMessageId = sendRes.externalMessageId;
  }

  const messageId = externalMessageId ?? `inbox_${uuidv7()}`;
  const now = new Date();

  await insertMessageLog({
    tenantId: conv.tenantId,
    deviceId: conv.channelDeviceId,
    direction: "outgoing",
    chatId: conv.externalThreadId,
    body: text,
    type: msgType,
    status: "sent",
    messageId,
    mediaUrl,
    mimetype,
    sentAt: now,
    quotaCount: !isInternalNote && conv.channelType === "whatsapp_baileys" ? 1 : 0,
    conversationId: conv.id,
    channelAccountId: conv.channelAccountId,
    senderType: "agent",
    senderUserId: principal.id,
    isInternalNote,
    externalMessageId,
  });

  const preserveUnread = shouldPreserveInboxUnread(principal);
  const d1 = await getChatD1();
  if (d1) {
    const nowIso = now.toISOString();
    if (isInternalNote) {
      if (!preserveUnread) {
        await queryChatD1(
          'UPDATE "Conversation" SET "unreadCount" = 0, "updatedAt" = ?1 WHERE id = ?2 AND "tenantId" = ?3',
          [nowIso, conv.id, conv.tenantId],
          d1,
        );
      }
    } else {
      const unreadSet = preserveUnread ? "" : '"unreadCount" = 0, ';
      await queryChatD1(
        `UPDATE "Conversation" SET ${unreadSet}"botPaused" = 1, ` +
          '"assignedAgentId" = COALESCE("assignedAgentId", ?2), ' +
          'status = CASE WHEN status IN (\'pending\', \'resolved\') THEN \'open\' ELSE status END, ' +
          '"resolvedAt" = CASE WHEN status = \'resolved\' THEN NULL ELSE "resolvedAt" END, ' +
          '"operatorHandledAt" = COALESCE("operatorHandledAt", ?1), "updatedAt" = ?1 WHERE id = ?3 AND "tenantId" = ?4',
        [nowIso, principal.id, conv.id, conv.tenantId],
        d1,
      );
      await queryChatD1(
        'UPDATE "AgentWaitingQueue" ' +
          "SET status = 'claimed', " +
          '"claimedAt" = COALESCE("claimedAt", ?3), ' +
          '"claimedByUserId" = COALESCE("claimedByUserId", ?4), ' +
          '"waitDurationSec" = COALESCE("waitDurationSec", MAX(0, CAST((julianday(?3) - julianday("requestedAt")) * 86400 AS INTEGER))), ' +
          '"updatedAt" = ?3 ' +
          'WHERE "conversationId" = ?1 AND "tenantId" = ?2 AND status = \'waiting\'',
        [conv.id, conv.tenantId, nowIso, principal.id],
        d1,
      ).catch(() => {});
    }
  } else if (isInternalNote) {
    if (!preserveUnread) {
      await query(
        'UPDATE "Conversation" SET "unreadCount" = 0, "updatedAt" = NOW() WHERE id = $1 AND "tenantId" = $2',
        [conv.id, conv.tenantId],
      );
    }
  } else {
    const unreadSet = preserveUnread ? "" : '"unreadCount" = 0, ';
    await query(
      `UPDATE "Conversation" SET ${unreadSet}"botPaused" = true, ` +
        '"assignedAgentId" = COALESCE("assignedAgentId", $3), ' +
        'status = CASE WHEN status IN (\'pending\', \'resolved\') THEN \'open\' ELSE status END, ' +
        '"resolvedAt" = CASE WHEN status = \'resolved\' THEN NULL ELSE "resolvedAt" END, ' +
        '"operatorHandledAt" = COALESCE("operatorHandledAt", NOW()), "updatedAt" = NOW() WHERE id = $1 AND "tenantId" = $2',
      [conv.id, conv.tenantId, principal.id],
    );
    await Promise.resolve(
      query(
        'UPDATE "AgentWaitingQueue" ' +
          "SET status = 'claimed', " +
          '"claimedAt" = COALESCE("claimedAt", NOW()), ' +
          '"claimedByUserId" = COALESCE("claimedByUserId", $3), ' +
          '"waitDurationSec" = COALESCE("waitDurationSec", GREATEST(0, EXTRACT(EPOCH FROM (NOW() - "requestedAt"))::int)), ' +
          '"updatedAt" = NOW() ' +
          'WHERE "conversationId" = $1 AND "tenantId" = $2 AND status = \'waiting\'',
        [conv.id, conv.tenantId, principal.id],
      ),
    ).catch(() => {});
  }

  await publishRealtimeEvent({
    tenantId: conv.tenantId,
    type: isInternalNote ? "message.note" : "message.created",
    payload: {
      conversationId: conv.id,
      messageId,
      body: text,
      type: msgType,
      mediaUrl,
      mimetype,
      senderType: "agent",
      senderUserId: principal.id,
      senderName: principal.name ?? principal.email,
      senderRole: principal.role,
      isInternalNote,
      createdAt: now.toISOString(),
    },
  }).catch((e) => console.error("publishRealtimeEvent error:", e));

  return Response.json(
    {
      ok: true,
      data: {
        messageId,
        conversationId: conv.id,
        body: text,
        type: msgType,
        mediaUrl,
        mimetype,
        filename,
        isInternalNote,
        senderType: "agent",
        senderUserId: principal.id,
        senderName: principal.name ?? principal.email,
        senderRole: principal.role,
        createdAt: now.toISOString(),
      },
    },
    { status: 201 },
  );
}
