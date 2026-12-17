export type ChannelType =
  | "whatsapp_baileys"
  | "whatsapp_cloud"
  | "livechat"
  | "instagram"
  | "facebook"
  | "telegram"
  | "email"
  | "custom_webhook";

export interface ChannelAccountContext {
  id: string;
  tenantId: string;
  type: ChannelType | string;
  externalId: string;
  configJson: string;
}

export interface NormalizedInboundMessage {
  externalThreadId: string;
  externalUserId: string;
  senderName: string | null;
  body: string;
  type: string;
  mediaUrl: string | null;
  mimetype: string | null;
  externalMessageId: string | null;
  metadata: Record<string, unknown>;
}

export interface OutboundSendPayload {
  body: string;
  type: "text" | "image" | "document" | "video" | "audio";
  mediaUrl?: string | null;
  filename?: string | null;
  mimetype?: string | null;
  senderName?: string | null;
}

export interface SendMessageResult {
  externalMessageId: string | null;
  status: "sent" | "failed";
  error?: string;
}

export interface ChannelAdapter {
  type: ChannelType;
  normalizeInbound(raw: unknown, account: ChannelAccountContext): Promise<NormalizedInboundMessage>;
  sendMessage(
    account: ChannelAccountContext,
    conversation: { id: string; externalThreadId: string },
    payload: OutboundSendPayload,
  ): Promise<SendMessageResult>;
}
