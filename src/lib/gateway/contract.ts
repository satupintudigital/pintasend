import type {
  GatewaySession,
  GatewayQr,
  GatewaySendResult,
  GatewayMediaType,
  GatewayWebhook,
  GatewayTemplate,
} from "./types";

export interface GatewayService {
  readonly backend: "openwa" | "gowa";

  listSessions(): Promise<GatewaySession[]>;
  getSession(sessionId: string): Promise<GatewaySession>;
  createSession(name: string): Promise<GatewaySession>;
  startSession(sessionId: string): Promise<GatewaySession>;
  getQr(sessionId: string): Promise<GatewayQr>;
  logoutSession(sessionId: string): Promise<void>;
  deleteSession(sessionId: string): Promise<void>;

  checkContact(sessionId: string, number: string): Promise<unknown>;
  blockContact(sessionId: string, contactId: string): Promise<void>;
  unblockContact(sessionId: string, contactId: string): Promise<void>;

  markChatRead(sessionId: string, body: { chatId: string; messageIds?: string[] }): Promise<void>;

  listTemplates(sessionId: string): Promise<GatewayTemplate[]>;
  createTemplate(sessionId: string, body: { name: string; body: string; header?: string; footer?: string }): Promise<GatewayTemplate>;
  sendTemplate(sessionId: string, chatId: string, templateName: string, vars: Record<string, string>): Promise<GatewaySendResult>;

  sendLocation(sessionId: string, chatId: string, latitude: number, longitude: number, name?: string, address?: string): Promise<GatewaySendResult>;
  sendContact(sessionId: string, chatId: string, name: string, phone: string): Promise<GatewaySendResult>;
  sendPoll(sessionId: string, chatId: string, name: string, options: string[]): Promise<GatewaySendResult>;

  react(sessionId: string, chatId: string, messageId: string, emoji: string): Promise<void>;

  sendBulk(sessionId: string, body: unknown): Promise<{ batchId: string; status?: string; totalMessages?: number; estimatedCompletionTime?: number }>;
  getBatchStatus(sessionId: string, batchId: string): Promise<unknown>;

  listMessages(sessionId: string, query?: { chatId?: string; limit?: number; offset?: number; after?: string; inlineMedia?: boolean }): Promise<unknown>;

  sendText(sessionId: string, chatId: string, text: string, opts?: { mentions?: string[]; replyTo?: string }): Promise<GatewaySendResult>;
  sendMedia(sessionId: string, chatId: string, mediaType: GatewayMediaType, payload: { url?: string; base64?: string; mimetype: string; filename: string; caption?: string; mentions?: string[]; replyTo?: string }): Promise<GatewaySendResult>;

  registerWebhook(sessionId: string, body: { url: string; events: string[]; secret: string; retryCount?: number }): Promise<GatewayWebhook>;
  listWebhooks(sessionId: string): Promise<GatewayWebhook[]>;
  updateWebhook(sessionId: string, webhookId: string, body: { url?: string; events?: string[]; secret?: string; retryCount?: number }): Promise<void>;
  deleteWebhook(sessionId: string, webhookId: string): Promise<void>;

  editMessage(sessionId: string, chatId: string, messageId: string, text: string): Promise<void>;
  deleteMessage(sessionId: string, chatId: string, messageId: string): Promise<void>;
  forwardMessage(sessionId: string, chatId: string, messageId: string): Promise<void>;
  replyMessage(sessionId: string, chatId: string, messageId: string, text: string): Promise<GatewaySendResult>;
  pinMessage(sessionId: string, chatId: string, messageId: string): Promise<void>;
  unpinMessage(sessionId: string, chatId: string, messageId: string): Promise<void>;
  starMessage(sessionId: string, chatId: string, messageId: string): Promise<void>;

  getReactions(sessionId: string, chatId: string, messageId: string): Promise<unknown>;
  getMedia(sessionId: string, chatId: string, messageId: string): Promise<Response>;

  listChats(sessionId: string, query?: { limit?: number; offset?: number }): Promise<unknown>;
  archiveChat(sessionId: string, chatId: string, archive: boolean): Promise<void>;
  muteChat(sessionId: string, chatId: string, muteUntil?: string): Promise<void>;
  pinChat(sessionId: string, chatId: string, pin: boolean): Promise<void>;
  deleteChat(sessionId: string, chatId: string): Promise<void>;
  sendTyping(sessionId: string, chatId: string, state: string): Promise<void>;
  deleteChatMessages(sessionId: string, chatId: string): Promise<void>;

  listLabels(sessionId: string): Promise<unknown>;
  createLabel(sessionId: string, body: { name: string; color?: string }): Promise<unknown>;
  listCatalogProducts(sessionId: string): Promise<unknown>;
}
