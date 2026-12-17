import { canViewConversation, forbidden } from "@/lib/abac";
import { getChannelAdapter } from "@/lib/channels/registry";
import { getChatD1, queryChatD1, queryChatD1One } from "@/lib/d1Chat";
import { query, queryOne } from "@/lib/db";
import { checkRateLimit, rateLimitResponse } from "@/lib/rate-limit";
import { publishRealtimeEvent } from "@/lib/realtime/publisher";
import { assertTenantCanOperate } from "@/lib/tenantGate";
import { evaluateOperatorSendGate, SEND_GATE_NOT_OWNER_MESSAGE, SEND_GATE_RESOLVED_MESSAGE } from "@/lib/inbox/sendGate";
import { loadMemberInboxAccess, requireInboxPrincipal } from "../../../../_access";

interface ConversationRow {
  id: string;
  tenantId: string;
  channelAccountId: string;
  externalThreadId: string;
  assignedAgentId: string | null;
  teamId: string | null;
  status: string;
  hasWaitingRequest: number | boolean | null;
  channelType: string;
  channelExternalId: string;
  channelConfigJson: string;
  channelDeviceId: string | null;
}

interface FailedMessageRow {
  id: string;
  body: string;
  type: string | null;
  mediaUrl: string | null;
  mimetype: string | null;
  status: string | null;
  senderType: string | null;
  senderUserId: string | null;
  isInternalNote: boolean | number;
}

function filenameFromUrl(url: string | null): string | null {
  if (!url) return null;
  try {
    const clean = url.split("?")[0];
    const last = clean.split("/").pop() ?? "";
    return last ? decodeURIComponent(last) : null;
  } catch {
    return null;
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
    `inbox-retry:${principal.tenantId}:${principal.id}`,
    10,
    60_000,
  );
  if (!rl.allowed) return rateLimitResponse(rl.retryAfterSec);

  const rawBody = (await req.json().catch(() => null)) as { messageId?: unknown } | null;
  const targetId = typeof rawBody?.messageId === "string" ? rawBody.messageId.trim() : "";
  if (!targetId) {
    return Response.json({ error: "messageId wajib diisi" }, { status: 400 });
  }

  try {
    const d1 = await getChatD1();
    const conv = d1
      ? await queryChatD1One<ConversationRow>(
          'SELECT c.id, c."tenantId", c."channelAccountId", c."externalThreadId", ' +
            'c."assignedAgentId", c."teamId", ' +
            "c.status, " +
            'EXISTS (SELECT 1 FROM "AgentWaitingQueue" wq WHERE wq."conversationId" = c.id AND wq."tenantId" = c."tenantId" AND wq.status = \'waiting\') AS "hasWaitingRequest", ' +
            'ca.type AS "channelType", ca."externalId" AS "channelExternalId", ' +
            'ca."configJson" AS "channelConfigJson", ca."deviceId" AS "channelDeviceId" ' +
            'FROM "Conversation" c ' +
            'JOIN "ChannelAccount" ca ON ca.id = c."channelAccountId" ' +
            'WHERE c.id = ?1 AND c."tenantId" = ?2 LIMIT 1',
          [id, principal.tenantId],
          d1,
        )
      : await queryOne<ConversationRow>(
          'SELECT c.id, c."tenantId", c."channelAccountId", c."externalThreadId", ' +
            'c."assignedAgentId", c."teamId", ' +
            "c.status, " +
            'EXISTS (SELECT 1 FROM "AgentWaitingQueue" wq WHERE wq."conversationId" = c.id AND wq."tenantId" = c."tenantId" AND wq.status = \'waiting\') AS "hasWaitingRequest", ' +
            'ca.type AS "channelType", ca."externalId" AS "channelExternalId", ' +
            'ca."configJson" AS "channelConfigJson", ca."deviceId" AS "channelDeviceId" ' +
            'FROM "Conversation" c ' +
            'JOIN "ChannelAccount" ca ON ca.id = c."channelAccountId" ' +
            'WHERE c.id = $1 AND c."tenantId" = $2 LIMIT 1',
          [id, principal.tenantId],
        );
    if (!conv) {
      return Response.json({ error: "Percakapan tidak ditemukan" }, { status: 404 });
    }

    const { scope, memberTeamIds } = await loadMemberInboxAccess(principal);
    if (
      !canViewConversation(
        principal,
        scope,
        { tenantId: conv.tenantId, assignedAgentId: conv.assignedAgentId, teamId: conv.teamId },
        memberTeamIds,
      )
    ) {
      return forbidden();
    }

    // Gate retry sama dengan kirim baru: hanya agen yang ditugaskan, atau balasan
    // pertama atas permintaan user (auto-claim di bawah).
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

    const msg = d1
      ? await queryChatD1One<FailedMessageRow>(
          'SELECT id, body, type, "mediaUrl", mimetype, status, "senderType", "senderUserId", "isInternalNote" ' +
            'FROM "MessageLog" WHERE id = ?1 AND "conversationId" = ?2 AND "tenantId" = ?3 LIMIT 1',
          [targetId, conv.id, conv.tenantId],
          d1,
        )
      : await queryOne<FailedMessageRow>(
          'SELECT id, body, type, "mediaUrl", mimetype, status, "senderType", "senderUserId", "isInternalNote" ' +
            'FROM "MessageLog" WHERE id = $1 AND "conversationId" = $2 AND "tenantId" = $3 LIMIT 1',
          [targetId, conv.id, conv.tenantId],
        );
    if (!msg) {
      return Response.json({ error: "Pesan tidak ditemukan" }, { status: 404 });
    }
    if (msg.status !== "failed") {
      return Response.json({ error: "Hanya pesan gagal yang dapat dikirim ulang" }, { status: 400 });
    }
    if (msg.isInternalNote) {
      return Response.json({ error: "Catatan internal tidak dikirim ke kanal" }, { status: 400 });
    }

    const adapter = getChannelAdapter(conv.channelType);
    if (!adapter) {
      return Response.json({ error: `Channel adapter '${conv.channelType}' tidak tersedia` }, { status: 400 });
    }

    const msgType = (msg.type ?? "text") as "text" | "image" | "document" | "video" | "audio";
    const senderName = (principal.name?.trim() || principal.email || "").trim() || null;
    const sendRes = await adapter.sendMessage(
      {
        id: conv.channelAccountId,
        tenantId: conv.tenantId,
        type: conv.channelType,
        externalId: conv.channelExternalId,
        configJson: conv.channelConfigJson,
      },
      { id: conv.id, externalThreadId: conv.externalThreadId },
      {
        body: msg.body,
        type: msgType,
        mediaUrl: msg.mediaUrl,
        filename: filenameFromUrl(msg.mediaUrl),
        mimetype: msg.mimetype,
        senderName,
      },
    );

    if (sendRes.status === "failed") {
      return Response.json(
        { error: sendRes.error ?? "Gagal mengirim ulang pesan" },
        { status: 502 },
      );
    }

    const now = new Date();
    const newMessageId = sendRes.externalMessageId ?? `inbox_${now.getTime()}`;
    if (d1) {
      await queryChatD1(
        'UPDATE "MessageLog" SET status = \'sent\', "messageId" = ?1, "externalMessageId" = ?2, "sentAt" = ?3 WHERE id = ?4 AND "tenantId" = ?5',
        [newMessageId, sendRes.externalMessageId, now.toISOString(), msg.id, conv.tenantId],
        d1,
      );
    } else {
      await query(
        'UPDATE "MessageLog" SET status = \'sent\', "messageId" = $1, "externalMessageId" = $2, "sentAt" = $3 WHERE id = $4 AND "tenantId" = $5',
        [newMessageId, sendRes.externalMessageId, now, msg.id, conv.tenantId],
      );
    }

    // Auto-claim arm waiting: retry balasan pertama pada percakapan unassigned
    // menugaskan percakapan kepada pengirim (COALESCE menjaga assignment lama).
    if (conv.assignedAgentId === null) {
      if (d1) {
        await queryChatD1(
          'UPDATE "Conversation" SET "assignedAgentId" = COALESCE("assignedAgentId", ?1), "botPaused" = 1, ' +
            "status = CASE WHEN status IN ('pending', 'resolved') THEN 'open' ELSE status END, " +
            '"updatedAt" = ?2 WHERE id = ?3 AND "tenantId" = ?4',
          [principal.id, now.toISOString(), conv.id, conv.tenantId],
          d1,
        ).catch(() => {});
      } else {
        await query(
          'UPDATE "Conversation" SET "assignedAgentId" = COALESCE("assignedAgentId", $3), "botPaused" = true, ' +
            "status = CASE WHEN status IN ('pending', 'resolved') THEN 'open' ELSE status END, " +
            '"updatedAt" = NOW() WHERE id = $1 AND "tenantId" = $2',
          [conv.id, conv.tenantId, principal.id],
        ).catch(() => {});
      }
    }

    await publishRealtimeEvent({
      tenantId: conv.tenantId,
      type: "message.status",
      payload: {
        conversationId: conv.id,
        messageId: newMessageId,
        localId: msg.id,
        status: "sent",
      },
    }).catch((e) => console.error("publishRealtimeEvent retry error:", e));

    return Response.json({
      ok: true,
      data: { id: msg.id, messageId: newMessageId, status: "sent", sentAt: now.toISOString() },
    });
  } catch (err) {
    console.error("api/inbox/conversations/[id]/messages/retry POST:", err);
    return Response.json({ error: "Gagal mengirim ulang pesan" }, { status: 500 });
  }
}
