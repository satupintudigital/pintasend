import { canViewConversation, forbidden } from "@/lib/abac";
import { getChatD1, queryChatD1One } from "@/lib/d1Chat";
import { queryOne } from "@/lib/db";
import { gateway, GatewayError } from "@/lib/gateway";
import {
  evaluateOperatorSendGate,
  SEND_GATE_NOT_OWNER_MESSAGE,
  SEND_GATE_RESOLVED_MESSAGE,
} from "@/lib/inbox/sendGate";
import { parseAlbumMedia } from "@/lib/inbox/album";
import { insertMessageLog } from "@/lib/messageStore";
import { getPollTemplateById, recordPollDispatch } from "@/lib/polls";
import { publishRealtimeEvent } from "@/lib/realtime/publisher";
import { assertTenantCanOperate } from "@/lib/tenantGate";
import { loadMemberInboxAccess, requireInboxPrincipal } from "../../../../_access";

interface ConvRow {
  id: string;
  tenantId: string;
  channelAccountId: string;
  externalThreadId: string;
  status: string;
  assignedAgentId: string | null;
  teamId: string | null;
  hasWaitingRequest?: number | boolean | null;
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

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body.kind !== "string") {
    return Response.json({ error: "Field kind wajib diisi" }, { status: 400 });
  }

  const d1 = await getChatD1();
  const conv = d1
    ? await queryChatD1One<ConvRow>(
        'SELECT c.id, c."tenantId", c."channelAccountId", c."externalThreadId", c.status, c."assignedAgentId", c."teamId", ' +
          'EXISTS (SELECT 1 FROM "AgentWaitingQueue" wq WHERE wq."conversationId" = c.id AND wq."tenantId" = c."tenantId" AND wq.status = \'waiting\') AS "hasWaitingRequest", ' +
          'ca.type AS "channelType", ca."externalId" AS "channelExternalId" ' +
          'FROM "Conversation" c JOIN "ChannelAccount" ca ON ca.id = c."channelAccountId" ' +
          'WHERE c.id = ?1 AND c."tenantId" = ?2 LIMIT 1',
        [id, principal.tenantId],
        d1,
      )
    : await queryOne<ConvRow>(
        'SELECT c.id, c."tenantId", c."channelAccountId", c."externalThreadId", c.status, c."assignedAgentId", c."teamId", ' +
          'EXISTS (SELECT 1 FROM "AgentWaitingQueue" wq WHERE wq."conversationId" = c.id AND wq."tenantId" = c."tenantId" AND wq.status = \'waiting\') AS "hasWaitingRequest", ' +
          'ca.type AS "channelType", ca."externalId" AS "channelExternalId" ' +
          'FROM "Conversation" c JOIN "ChannelAccount" ca ON ca.id = c."channelAccountId" ' +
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

  if (conv.channelType !== "whatsapp_baileys") {
    return Response.json(
      { error: "Aksi rich message ini hanya tersedia untuk kanal WhatsApp." },
      { status: 400 },
    );
  }

  const sessionId = conv.channelExternalId;
  const chatId = conv.externalThreadId;

  try {
    let extId: string | null = null;
    let logBody = "";
    let logType = "text";

    if (body.kind === "location") {
      const lat = Number(body.latitude);
      const lng = Number(body.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        return Response.json({ error: "Latitude & longitude wajib valid" }, { status: 400 });
      }
      const desc = typeof body.description === "string" ? body.description.trim() : "";
      const addr = typeof body.address === "string" ? body.address.trim() : "";
      const res = await gateway.sendLocation(sessionId, chatId, {
        latitude: lat,
        longitude: lng,
        ...(desc ? { description: desc } : {}),
        ...(addr ? { address: addr } : {}),
      });
      extId = res?.messageId ?? res?.id ?? null;
      logType = "location";
      logBody = `📍 ${desc || "Lokasi"} (${lat.toFixed(5)}, ${lng.toFixed(5)})${addr ? ` — ${addr}` : ""}`;
    } else if (body.kind === "contact") {
      const contactName = typeof body.contactName === "string" ? body.contactName.trim() : "";
      const contactNumber = typeof body.contactNumber === "string" ? body.contactNumber.trim() : "";
      if (!contactName || !contactNumber) {
        return Response.json({ error: "Nama dan nomor kontak wajib diisi" }, { status: 400 });
      }
      const res = await gateway.sendContact(sessionId, chatId, { contactName, contactNumber });
      extId = res?.messageId ?? res?.id ?? null;
      logType = "contact";
      logBody = `👤 Kontak: ${contactName} (${contactNumber})`;
    } else if (body.kind === "album") {
      const parsed = parseAlbumMedia(body.media);
      if (!parsed.ok) {
        return Response.json({ error: parsed.error }, { status: 400 });
      }
      const caption = typeof body.caption === "string" ? body.caption.trim() : "";
      const res = await gateway.sendAlbum(sessionId, chatId, {
        media: parsed.media.map((m) => ({
          type: m.type,
          url: m.url,
          ...(m.mimetype ? { mimetype: m.mimetype } : {}),
        })),
        ...(caption ? { caption } : {}),
      });
      extId = res?.messageId ?? res?.id ?? null;
      logType = "image";
      logBody = caption || `🖼️ Album (${parsed.media.length} media)`;
    } else if (body.kind === "poll") {
      const pollTemplateId =
        typeof body.pollTemplateId === "string" && body.pollTemplateId.trim()
          ? body.pollTemplateId.trim()
          : null;
      let name = typeof body.name === "string" ? body.name.trim() : "";
      let options = Array.isArray(body.options)
        ? body.options.filter((x): x is string => typeof x === "string" && x.trim().length > 0).map((x) => x.trim())
        : [];
      let allowMultiple = Boolean(body.allowMultipleAnswers);

      if (pollTemplateId) {
        const tpl = await getPollTemplateById(principal.tenantId, pollTemplateId);
        if (!tpl) {
          return Response.json({ error: "Template polling tidak ditemukan" }, { status: 404 });
        }
        name = tpl.question;
        options = tpl.options;
        allowMultiple = tpl.allowMultipleAnswers;
      }

      if (!name || options.length < 2 || options.length > 12) {
        return Response.json({ error: "Judul poll dan 2–12 opsi wajib diisi" }, { status: 400 });
      }
      const res = await gateway.sendPoll(sessionId, chatId, {
        name,
        options,
        allowMultipleAnswers: allowMultiple,
      });
      extId = res?.messageId ?? res?.id ?? null;
      logType = "poll";
      logBody = `📊 Poll: ${name}\n${options.map((o, i) => `${i + 1}. ${o}`).join("\n")}`;

      if (pollTemplateId) {
        await recordPollDispatch({
          tenantId: conv.tenantId,
          pollTemplateId,
          conversationId: conv.id,
          chatId,
          pollMessageId: extId,
          sentByUserId: principal.id,
          status: "sent",
        }).catch(() => {});
      }
    } else if (body.kind === "product") {
      const productId = typeof body.productId === "string" ? body.productId.trim() : "";
      const title = typeof body.title === "string" ? body.title.trim() : productId;
      if (!productId) {
        return Response.json({ error: "productId wajib diisi" }, { status: 400 });
      }
      const res = await gateway.sendProduct(sessionId, chatId, {
        productId,
        ...(typeof body.caption === "string" && body.caption.trim() ? { caption: body.caption.trim() } : {}),
      });
      extId = res?.messageId ?? res?.id ?? null;
      logType = "product";
      logBody = `🛍️ Produk: ${title}`;
    } else if (body.kind === "react") {
      const messageId = typeof body.messageId === "string" ? body.messageId.trim() : "";
      const emoji = typeof body.emoji === "string" ? body.emoji.trim() : "";
      if (!messageId) return Response.json({ error: "messageId wajib diisi" }, { status: 400 });
      await gateway.react(sessionId, chatId, messageId, emoji);
      return Response.json({ ok: true });
    } else {
      return Response.json({ error: "Kind tidak didukung" }, { status: 400 });
    }

    const now = new Date();
    const localId = await insertMessageLog({
      tenantId: conv.tenantId,
      direction: "outgoing",
      chatId,
      body: logBody,
      type: logType,
      status: "sent",
      messageId: extId,
      sentAt: now,
      conversationId: conv.id,
      channelAccountId: conv.channelAccountId,
      senderType: "agent",
      senderUserId: principal.id,
      externalMessageId: extId,
      quotaCount: 1,
    });

    await publishRealtimeEvent({
      tenantId: conv.tenantId,
      type: "message.created",
      payload: {
        id: localId,
        conversationId: conv.id,
        messageId: extId,
        body: logBody,
        type: logType,
        direction: "outgoing",
        senderType: "agent",
        senderUserId: principal.id,
        senderName: principal.name || principal.email,
        createdAt: now.toISOString(),
      },
    }).catch(() => {});

    return Response.json({ ok: true, data: { id: localId, body: logBody, type: logType } }, { status: 201 });
  } catch (err) {
    if (err instanceof GatewayError) {
      return Response.json({ error: err.message }, { status: 502 });
    }
    console.error("api/inbox/conversations/[id]/messages/rich POST:", err);
    return Response.json({ error: "Gagal mengirim rich message" }, { status: 500 });
  }
}
