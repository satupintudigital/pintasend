import { gateway } from "@/lib/gateway";
import type { ChannelAdapter, NormalizedInboundMessage, OutboundSendPayload } from "./adapter";

/**
 * Adapter kanal WhatsApp Baileys yang membungkus REST client Gateway (`src/lib/gateway.ts`).
 */
export const whatsappBaileysAdapter: ChannelAdapter = {
  type: "whatsapp_baileys",

  async normalizeInbound(raw: unknown): Promise<NormalizedInboundMessage> {
    const obj = (raw ?? {}) as { data?: Record<string, unknown> };
    const d = obj.data ?? {};
    const from = typeof d.from === "string" ? d.from : "";
    return {
      externalThreadId: from,
      externalUserId: from,
      senderName: typeof d.pushName === "string" ? d.pushName : null,
      body: typeof d.body === "string" ? d.body : "",
      type: typeof d.type === "string" ? d.type : "text",
      mediaUrl: typeof d.mediaUrl === "string" ? d.mediaUrl : null,
      mimetype: typeof d.mimetype === "string" ? d.mimetype : null,
      externalMessageId: typeof d.id === "string" ? d.id : null,
      metadata: {},
    };
  },

  async sendMessage(account, conversation, payload: OutboundSendPayload) {
    const res = await gateway.sendText(account.externalId, conversation.externalThreadId, payload.body);
    return {
      externalMessageId: res?.messageId ?? res?.id ?? null,
      status: "sent",
    };
  },
};
