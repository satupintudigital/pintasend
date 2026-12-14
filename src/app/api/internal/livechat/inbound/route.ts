import { getOptionalBinding } from "@/lib/cf";
import { livechatAdapter } from "@/lib/channels/livechat";
import { verifySignature } from "@/lib/hmac";
import { resolveOrCreateContact, resolveOrCreateConversation } from "@/lib/inbox/conversationStore";
import { insertMessageLog } from "@/lib/messageStore";
import { publishRealtimeEvent } from "@/lib/realtime/publisher";
import { uuidv7 } from "@/lib/uuidv7";

export async function POST(req: Request) {
  const secret =
    process.env.REALTIME_INTERNAL_SECRET ??
    (await getOptionalBinding<string>("REALTIME_INTERNAL_SECRET")) ??
    "";
  const rawBody = await req.text();
  const signature = req.headers.get("x-realtime-signature");

  if (!secret || !(await verifySignature(secret, rawBody, signature))) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const tenantId = typeof parsed.tenantId === "string" ? parsed.tenantId.trim() : "";
  const channelAccountId = typeof parsed.channelAccountId === "string" ? parsed.channelAccountId.trim() : "";
  const visitorSessionId = typeof parsed.visitorSessionId === "string" ? parsed.visitorSessionId.trim() : "";

  if (!tenantId || !channelAccountId || !visitorSessionId) {
    return Response.json(
      { error: "tenantId, channelAccountId, dan visitorSessionId wajib diisi" },
      { status: 400 },
    );
  }

  const normalized = await livechatAdapter.normalizeInbound(parsed, {
    id: channelAccountId,
    tenantId,
    type: "livechat",
    externalId: channelAccountId,
    configJson: "{}",
  });

  if (!normalized.body && !normalized.mediaUrl) {
    return Response.json({ error: "Pesan tidak boleh kosong" }, { status: 400 });
  }

  const contact = await resolveOrCreateContact({
    tenantId,
    channelType: "livechat",
    externalUserId: normalized.externalUserId,
    name: normalized.senderName,
  });

  const conversation = await resolveOrCreateConversation({
    tenantId,
    channelAccountId,
    contactId: contact.id,
    externalThreadId: normalized.externalThreadId,
  });

  const messageId = normalized.externalMessageId ?? `lc_${uuidv7()}`;
  const now = new Date();

  await insertMessageLog({
    tenantId,
    direction: "incoming",
    chatId: normalized.externalThreadId,
    body: normalized.body,
    type: normalized.type,
    status: "received",
    messageId,
    mediaUrl: normalized.mediaUrl,
    mimetype: normalized.mimetype,
    sentAt: now,
    conversationId: conversation.id,
    channelAccountId,
    senderType: "contact",
    externalMessageId: messageId,
    quotaCount: 0,
  });

  await publishRealtimeEvent({
    tenantId,
    type: "message.created",
    payload: {
      conversationId: conversation.id,
      messageId,
      body: normalized.body,
      type: normalized.type,
      senderType: "contact",
      createdAt: now.toISOString(),
    },
  }).catch((e) => console.error("internal livechat inbound publishRealtimeEvent error:", e));

  return Response.json(
    {
      ok: true,
      data: {
        messageId,
        conversationId: conversation.id,
      },
    },
    { status: 201 },
  );
}
