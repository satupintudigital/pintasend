import { jwtVerify, SignJWT } from "jose";
import { getOptionalBinding } from "@/lib/cf";
import { resolveOrCreateContact, resolveOrCreateConversation } from "@/lib/inbox/conversationStore";
import { insertMessageLog } from "@/lib/messageStore";
import { publishRealtimeEvent } from "@/lib/realtime/publisher";
import { uuidv7 } from "@/lib/uuidv7";
import type { ChannelAdapter, NormalizedInboundMessage, OutboundSendPayload } from "./adapter";

export interface VisitorTokenClaims {
  visitorSessionId: string;
  widgetKey: string;
  tenantId: string;
  channelAccountId: string;
}

export interface LivechatInboundInput {
  tenantId: string;
  channelAccountId: string;
  visitorSessionId: string;
  body: string;
  type: string;
  mediaUrl?: string | null;
  mimetype?: string | null;
  senderName?: string | null;
  externalMessageId?: string | null;
  skipAutoReply?: boolean;
}

async function getVisitorJwtSecret(): Promise<Uint8Array> {
  const secret =
    process.env.LIVECHAT_JWT_SECRET ??
    process.env.AUTH_SECRET ??
    (await getOptionalBinding<string>("LIVECHAT_JWT_SECRET")) ??
    (await getOptionalBinding<string>("AUTH_SECRET"));
  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("LIVECHAT_JWT_SECRET atau AUTH_SECRET wajib dikonfigurasi di production");
    }
    return new TextEncoder().encode("dev-livechat-jwt-secret");
  }
  return new TextEncoder().encode(secret);
}

/** Menandatangani JWT sesi visitor livechat (berlaku 7 hari). */
export async function signVisitorToken(claims: VisitorTokenClaims): Promise<string> {
  const key = await getVisitorJwtSecret();
  return new SignJWT({
    visitorSessionId: claims.visitorSessionId,
    widgetKey: claims.widgetKey,
    tenantId: claims.tenantId,
    channelAccountId: claims.channelAccountId,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(claims.visitorSessionId)
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(key);
}

/** Memverifikasi JWT sesi visitor livechat dan mengembalikan klaimnya, atau `null`. */
export async function verifyVisitorToken(token: string): Promise<VisitorTokenClaims | null> {
  if (!token) return null;
  try {
    const key = await getVisitorJwtSecret();
    const { payload } = await jwtVerify(token, key, { algorithms: ["HS256"] });
    const visitorSessionId = typeof payload.visitorSessionId === "string" ? payload.visitorSessionId : "";
    const widgetKey = typeof payload.widgetKey === "string" ? payload.widgetKey : "";
    const tenantId = typeof payload.tenantId === "string" ? payload.tenantId : "";
    const channelAccountId = typeof payload.channelAccountId === "string" ? payload.channelAccountId : "";
    if (!visitorSessionId || !widgetKey || !tenantId || !channelAccountId) return null;
    return { visitorSessionId, widgetKey, tenantId, channelAccountId };
  } catch {
    return null;
  }
}

/**
 * Menyimpan pesan masuk livechat (Contact + Conversation + MessageLog tanpa kuota WA)
 * dan mempublikasikan event realtime ke `TenantHubDO`.
 */
export async function recordLivechatInboundMessage(input: LivechatInboundInput): Promise<{
  messageId: string;
  conversationId: string;
  createdAt: string;
}> {
  const contact = await resolveOrCreateContact({
    tenantId: input.tenantId,
    channelType: "livechat",
    externalUserId: input.visitorSessionId,
    name: input.senderName ?? null,
  });

  const conversation = await resolveOrCreateConversation({
    tenantId: input.tenantId,
    channelAccountId: input.channelAccountId,
    contactId: contact.id,
    externalThreadId: input.visitorSessionId,
  });

  const messageId = input.externalMessageId ?? `lc_${uuidv7()}`;
  const now = new Date();

  const inboundLogId = await insertMessageLog({
    tenantId: input.tenantId,
    direction: "incoming",
    chatId: input.visitorSessionId,
    body: input.body,
    type: input.type,
    status: "received",
    messageId,
    mediaUrl: input.mediaUrl ?? null,
    mimetype: input.mimetype ?? null,
    sentAt: now,
    conversationId: conversation.id,
    channelAccountId: input.channelAccountId,
    senderType: "contact",
    externalMessageId: messageId,
    quotaCount: 0,
  });

  await publishRealtimeEvent({
    tenantId: input.tenantId,
    type: "message.created",
    payload: {
      id: inboundLogId,
      conversationId: conversation.id,
      messageId,
      body: input.body,
      type: input.type,
      mediaUrl: input.mediaUrl ?? null,
      mimetype: input.mimetype ?? null,
      senderType: "contact",
      createdAt: now.toISOString(),
    },
  }).catch((e) => console.error("livechat publishRealtimeEvent error:", e));

  // Auto-greeting / off-hours auto-reply (dibatasi cooldown 6 jam per sesi).
  try {
    const { maybeSendAutoGreeting } = await import("@/lib/inbox/businessHours");
    await maybeSendAutoGreeting({
      tenantId: input.tenantId,
      conversationId: conversation.id,
      botPaused: conversation.botPaused,
      send: async (text) => {
        const botMsgId = `lc_bot_${uuidv7()}`;
        const botNow = new Date();
        await insertMessageLog({
          tenantId: input.tenantId,
          direction: "outgoing",
          chatId: input.visitorSessionId,
          body: text,
          type: "text",
          status: "sent",
          messageId: botMsgId,
          sentAt: botNow,
          conversationId: conversation.id,
          channelAccountId: input.channelAccountId,
          senderType: "bot",
          externalMessageId: botMsgId,
          quotaCount: 0,
        });
        await publishRealtimeEvent({
          tenantId: input.tenantId,
          type: "message.created",
          payload: {
            conversationId: conversation.id,
            messageId: botMsgId,
            body: text,
            type: "text",
            senderType: "bot",
            createdAt: botNow.toISOString(),
          },
          livechatSessionKey: `${input.tenantId}:${input.visitorSessionId}`,
        }).catch(() => {});
      },
    });
  } catch (e) {
    console.error("livechat auto-greeting error:", e);
  }

  if (!input.skipAutoReply && conversation.assignedAgentId === null && input.body.trim()) {
    const { maybeRunAiAutoReply } = await import("@/lib/ai/autoResponder");
    await maybeRunAiAutoReply({
      tenantId: input.tenantId,
      conversationId: conversation.id,
      assignedAgentId: conversation.assignedAgentId,
      botPaused: conversation.botPaused,
      channelAccountId: input.channelAccountId,
      channelType: "livechat",
      channelExternalId: input.channelAccountId,
      channelConfigJson: "{}",
      externalThreadId: input.visitorSessionId,
      incomingText: input.body,
      contactName: contact.name,
      aiPersonaId: conversation.aiPersonaId ?? null,
    }).catch((e) => console.error("livechat ai auto-reply error:", e));
  }

  return {
    messageId,
    conversationId: conversation.id,
    createdAt: now.toISOString(),
  };
}

/**
 * Adapter kanal Livechat yang mendorong pesan keluar agen ke `LivechatSessionDO`
 * melalui `publishRealtimeEvent`.
 */
export const livechatAdapter: ChannelAdapter = {
  type: "livechat",

  async normalizeInbound(raw: unknown): Promise<NormalizedInboundMessage> {
    const d = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const visitorSessionId = typeof d.visitorSessionId === "string" ? d.visitorSessionId : "";
    return {
      externalThreadId: visitorSessionId,
      externalUserId: visitorSessionId,
      senderName: typeof d.name === "string" ? d.name : null,
      body: typeof d.body === "string" ? d.body : "",
      type: typeof d.type === "string" ? d.type : "text",
      mediaUrl: typeof d.mediaUrl === "string" ? d.mediaUrl : null,
      mimetype: typeof d.mimetype === "string" ? d.mimetype : null,
      externalMessageId: typeof d.externalMessageId === "string" ? d.externalMessageId : null,
      metadata: {
        ...(typeof d.email === "string" ? { email: d.email } : {}),
        ...(typeof d.phone === "string" ? { phone: d.phone } : {}),
      },
    };
  },

  async sendMessage(account, conversation, payload: OutboundSendPayload) {
    const res = await publishRealtimeEvent({
      tenantId: account.tenantId,
      type: "message.created",
      payload: {
        conversationId: conversation.id,
        body: payload.body,
        type: payload.type,
        senderType: "agent",
        senderName: payload.senderName ?? null,
        ...(payload.mediaUrl ? { mediaUrl: payload.mediaUrl } : {}),
        ...(payload.filename ? { filename: payload.filename } : {}),
        ...(payload.mimetype ? { mimetype: payload.mimetype } : {}),
      },
      livechatSessionKey: `${account.tenantId}:${conversation.externalThreadId}`,
    });

    if (!res.skipped && !res.ok) {
      return {
        externalMessageId: null,
        status: "failed",
        error: "Gagal mengirim event ke realtime-hub",
      };
    }

    return {
      externalMessageId: `lc_${uuidv7()}`,
      status: "sent",
    };
  },
};
