import { jwtVerify, SignJWT } from "jose";
import { getOptionalBinding } from "@/lib/cf";
import { publishRealtimeEvent } from "@/lib/realtime/publisher";
import { uuidv7 } from "@/lib/uuidv7";
import type { ChannelAdapter, NormalizedInboundMessage, OutboundSendPayload } from "./adapter";

export interface VisitorTokenClaims {
  visitorSessionId: string;
  widgetKey: string;
  tenantId: string;
  channelAccountId: string;
}

async function getVisitorJwtSecret(): Promise<Uint8Array> {
  const secret =
    process.env.LIVECHAT_JWT_SECRET ??
    process.env.AUTH_SECRET ??
    (await getOptionalBinding<string>("LIVECHAT_JWT_SECRET")) ??
    (await getOptionalBinding<string>("AUTH_SECRET")) ??
    "dev-livechat-jwt-secret";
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
