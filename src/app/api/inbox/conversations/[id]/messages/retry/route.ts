import { canViewConversation, forbidden } from "@/lib/abac";
import { getChannelAdapter } from "@/lib/channels/registry";
import { getChatD1, queryChatD1, queryChatD1One } from "@/lib/d1Chat";
import { query, queryOne } from "@/lib/db";
import { checkRateLimit, rateLimitResponse } from "@/lib/rate-limit";
import { publishRealtimeEvent } from "@/lib/realtime/publisher";
import { assertTenantCanOperate } from "@/lib/tenantGate";
import { loadMemberInboxAccess, requireInboxPrincipal } from "../../../../_access";

interface ConversationRow {
  id: string;
  tenantId: string;
  channelAccountId: string;
  externalThreadId: string;
  assignedAgentId: string | null;
  teamId: string | null;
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
