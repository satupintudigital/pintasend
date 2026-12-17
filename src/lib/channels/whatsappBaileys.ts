import { gateway, GatewayError } from "@/lib/gateway";
import type { ChannelAdapter, NormalizedInboundMessage, OutboundSendPayload } from "./adapter";

const DEFAULT_APP_ORIGIN = "https://pintasend.satupintudigital.co.id";

function absoluteMediaUrl(url: string): string {
  if (/^https?:\/\//i.test(url)) return url;
  const origin = (process.env.NEXT_PUBLIC_APP_URL ?? DEFAULT_APP_ORIGIN).replace(/\/+$/, "");
  return `${origin}${url.startsWith("/") ? "" : "/"}${url}`;
}

/**
 * Adapter kanal WhatsApp Baileys yang membungkus REST client Gateway (`src/lib/gateway.ts`).
 */
export const whatsappBaileysAdapter: ChannelAdapter = {
  type: "whatsapp_baileys",

  async normalizeInbound(raw: unknown): Promise<NormalizedInboundMessage> {
    const obj = (raw ?? {}) as { data?: Record<string, unknown> };
    const d = obj.data ?? {};
    const contactObj =
      d.contact && typeof d.contact === "object" ? (d.contact as Record<string, unknown>) : {};
    const from = typeof d.from === "string" ? d.from : "";
    const rawName =
      (typeof d.pushName === "string" && d.pushName) ||
      (typeof contactObj.pushName === "string" && contactObj.pushName) ||
      (typeof contactObj.name === "string" && contactObj.name) ||
      null;
    return {
      externalThreadId: from,
      externalUserId: from,
      senderName: rawName && rawName.trim() !== "." ? rawName.trim() : null,
      body: typeof d.body === "string" ? d.body : "",
      type: typeof d.type === "string" ? d.type : "text",
      mediaUrl: typeof d.mediaUrl === "string" ? d.mediaUrl : null,
      mimetype: typeof d.mimetype === "string" ? d.mimetype : null,
      externalMessageId: typeof d.id === "string" ? d.id : null,
      metadata: {},
    };
  },

  async sendMessage(account, conversation, payload: OutboundSendPayload) {
    try {
      if (payload.mediaUrl && payload.type !== "text") {
        const res = await gateway.sendMedia(
          account.externalId,
          conversation.externalThreadId,
          payload.type,
          {
            url: absoluteMediaUrl(payload.mediaUrl),
            ...(payload.filename ? { filename: payload.filename } : {}),
            ...(payload.body ? { caption: payload.body } : {}),
          },
        );
        return {
          externalMessageId: res?.messageId ?? res?.id ?? null,
          status: "sent",
        };
      }

      const res = await gateway.sendText(
        account.externalId,
        conversation.externalThreadId,
        payload.body,
      );
      return {
        externalMessageId: res?.messageId ?? res?.id ?? null,
        status: "sent",
      };
    } catch (err) {
      const message =
        err instanceof GatewayError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Gagal mengirim pesan ke Gateway";
      return { externalMessageId: null, status: "failed", error: message };
    }
  },
};
