import { canViewConversation, forbidden } from "@/lib/abac";
import { normalizeChatId } from "@/lib/chat";
import { getChatD1, queryChatD1One } from "@/lib/d1Chat";
import { queryOne } from "@/lib/db";
import { insertMessageLog } from "@/lib/messageStore";
import { publishRealtimeEvent } from "@/lib/realtime/publisher";
import { assertTenantCanOperate } from "@/lib/tenantGate";
import { loadConversationTranscriptMessages } from "@/lib/transcriptMessages";
import { sendWhatsappTranscript } from "@/lib/whatsappTranscript";
import { loadMemberInboxAccess, requireInboxPrincipal } from "../../../../_access";

interface ConvRow {
  id: string;
  tenantId: string;
  channelAccountId: string;
  externalThreadId: string;
  status: string;
  assignedAgentId: string | null;
  teamId: string | null;
  contactName: string | null;
  channelType: string;
  channelExternalId: string;
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;
  const { id } = await context.params;

  const tenantCheck = await assertTenantCanOperate(principal.tenantId);
  if (!tenantCheck.ok) {
    return Response.json({ error: tenantCheck.error, code: tenantCheck.code }, { status: 403 });
  }

  const body = (await req.json().catch(() => ({}))) as { to?: unknown } | null;

  const d1 = await getChatD1();
  const conv = d1
    ? await queryChatD1One<ConvRow>(
        'SELECT c.id, c."tenantId", c."channelAccountId", c."externalThreadId", c.status, c."assignedAgentId", c."teamId", ' +
          'ct.name AS "contactName", ca.type AS "channelType", ca."externalId" AS "channelExternalId" ' +
          'FROM "Conversation" c ' +
          'JOIN "ChannelAccount" ca ON ca.id = c."channelAccountId" ' +
          'LEFT JOIN "Contact" ct ON ct.id = c."contactId" ' +
          'WHERE c.id = ?1 AND c."tenantId" = ?2 LIMIT 1',
        [id, principal.tenantId],
        d1,
      )
    : await queryOne<ConvRow>(
        'SELECT c.id, c."tenantId", c."channelAccountId", c."externalThreadId", c.status, c."assignedAgentId", c."teamId", ' +
          'ct.name AS "contactName", ca.type AS "channelType", ca."externalId" AS "channelExternalId" ' +
          'FROM "Conversation" c ' +
          'JOIN "ChannelAccount" ca ON ca.id = c."channelAccountId" ' +
          'LEFT JOIN "Contact" ct ON ct.id = c."contactId" ' +
          'WHERE c.id = $1 AND c."tenantId" = $2 LIMIT 1',
        [id, principal.tenantId],
      );
  if (!conv) return Response.json({ error: "Percakapan tidak ditemukan" }, { status: 404 });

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

  if (conv.channelType !== "whatsapp_baileys") {
    return Response.json(
      { error: "Kirim transkrip via WhatsApp hanya tersedia untuk kanal WhatsApp." },
      { status: 400 },
    );
  }

  const rawTo = typeof body?.to === "string" ? body.to.trim() : "";
  const chatId = normalizeChatId(rawTo || conv.externalThreadId);
  if (!chatId) {
    return Response.json({ error: "Nomor WhatsApp tujuan tidak valid" }, { status: 400 });
  }

  const messages = await loadConversationTranscriptMessages(principal.tenantId, conv.id);
  if (messages.length === 0) {
    return Response.json({ error: "Percakapan belum memiliki pesan untuk dibuat transkrip" }, { status: 400 });
  }

  const result = await sendWhatsappTranscript({
    sessionId: conv.channelExternalId,
    chatId,
    title: conv.contactName?.trim() || "Percakapan WhatsApp",
    contactName: conv.contactName,
    messages,
  });
  if (!result.ok) {
    return Response.json(
      { error: result.error || "Gagal mengirim transkrip via WhatsApp" },
      { status: 502 },
    );
  }

  const now = new Date();
  const sentTo = chatId.replace(/@.*/, "");
  const logBody = `📄 Transkrip percakapan dikirim ke ${sentTo} (${messages.length} pesan)`;
  const logId = await insertMessageLog({
    tenantId: conv.tenantId,
    direction: "outgoing",
    chatId: conv.externalThreadId,
    body: logBody,
    type: "text",
    status: "sent",
    messageId: result.messageIds[0] ?? null,
    sentAt: now,
    conversationId: conv.id,
    channelAccountId: conv.channelAccountId,
    senderType: "agent",
    senderUserId: principal.id,
    externalMessageId: result.messageIds[0] ?? null,
    quotaCount: 1,
  });

  await publishRealtimeEvent({
    tenantId: conv.tenantId,
    type: "message.created",
    payload: {
      id: logId,
      conversationId: conv.id,
      messageId: result.messageIds[0] ?? null,
      body: logBody,
      type: "text",
      direction: "outgoing",
      senderType: "agent",
      senderUserId: principal.id,
      senderName: principal.name || principal.email,
      createdAt: now.toISOString(),
    },
  }).catch(() => {});

  return Response.json(
    {
      ok: true,
      data: {
        sentTo: chatId,
        parts: result.parts,
        messages: messages.length,
        logId,
      },
    },
    { status: 201 },
  );
}
