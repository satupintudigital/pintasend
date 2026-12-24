import type { GatewayService } from "../contract";
import type {
  GatewaySession,
  GatewayQr,
  GatewaySendResult,
  GatewayMediaType,
  GatewayWebhook,
  GatewayTemplate,
} from "../types";
import { OpenwaClient } from "./client";

export class OpenwaGatewayService implements GatewayService {
  readonly backend = "openwa" as const;
  private client: OpenwaClient;

  constructor(client?: OpenwaClient) {
    this.client =
      client ??
      new OpenwaClient({
        baseUrl: process.env.GATEWAY_BASE_URL ?? "https://gateway.satupintudigital.co.id",
        apiKey: process.env.GATEWAY_ADMIN_KEY ?? "",
      });
  }

  async listSessions(): Promise<GatewaySession[]> {
    const res = await this.client.request("/api/sessions");
    return res.json() as Promise<GatewaySession[]>;
  }

  async getSession(sessionId: string): Promise<GatewaySession> {
    const res = await this.client.request(`/api/sessions/${sessionId}`);
    return res.json() as Promise<GatewaySession>;
  }

  async createSession(name: string): Promise<GatewaySession> {
    const res = await this.client.request("/api/sessions", {
      method: "POST",
      body: JSON.stringify({ name }),
    });
    return res.json() as Promise<GatewaySession>;
  }

  async startSession(sessionId: string): Promise<GatewaySession> {
    const res = await this.client.request(`/api/sessions/${sessionId}/start`, {
      method: "POST",
    });
    return res.json() as Promise<GatewaySession>;
  }

  async getQr(sessionId: string): Promise<GatewayQr> {
    const res = await this.client.request(`/api/sessions/${sessionId}/qr`);
    return res.json() as Promise<GatewayQr>;
  }

  async logoutSession(sessionId: string): Promise<void> {
    await this.client.request(`/api/sessions/${sessionId}/logout`, { method: "POST" });
  }

  async deleteSession(sessionId: string): Promise<void> {
    await this.client.request(`/api/sessions/${sessionId}`, { method: "DELETE" });
  }

  async checkContact(sessionId: string, number: string): Promise<unknown> {
    const res = await this.client.request(
      `/api/sessions/${sessionId}/contacts/check?number=${encodeURIComponent(number)}`
    );
    return res.json();
  }

  async blockContact(sessionId: string, contactId: string): Promise<void> {
    await this.client.request(`/api/sessions/${sessionId}/contacts/${encodeURIComponent(contactId)}/block`, {
      method: "POST",
    });
  }

  async unblockContact(sessionId: string, contactId: string): Promise<void> {
    await this.client.request(`/api/sessions/${sessionId}/contacts/${encodeURIComponent(contactId)}/unblock`, {
      method: "POST",
    });
  }

  async markChatRead(sessionId: string, body: { chatId: string; messageIds?: string[] }): Promise<void> {
    await this.client.request(`/api/sessions/${sessionId}/chats/read`, {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  async listTemplates(sessionId: string): Promise<GatewayTemplate[]> {
    const res = await this.client.request(`/api/sessions/${sessionId}/templates`);
    return res.json() as Promise<GatewayTemplate[]>;
  }

  async createTemplate(
    sessionId: string,
    body: { name: string; body: string; header?: string; footer?: string }
  ): Promise<GatewayTemplate> {
    const res = await this.client.request(`/api/sessions/${sessionId}/templates`, {
      method: "POST",
      body: JSON.stringify(body),
    });
    return res.json() as Promise<GatewayTemplate>;
  }

  async sendTemplate(
    sessionId: string,
    chatId: string,
    templateName: string,
    vars: Record<string, string>
  ): Promise<GatewaySendResult> {
    const res = await this.client.request(`/api/sessions/${sessionId}/messages/send-template`, {
      method: "POST",
      body: JSON.stringify({ chatId, templateName, vars }),
    });
    return res.json() as Promise<GatewaySendResult>;
  }

  async sendLocation(
    sessionId: string,
    chatId: string,
    latitude: number,
    longitude: number,
    name?: string,
    address?: string
  ): Promise<GatewaySendResult> {
    const res = await this.client.request(`/api/sessions/${sessionId}/messages/send-location`, {
      method: "POST",
      body: JSON.stringify({ chatId, latitude, longitude, name, address }),
    });
    return res.json() as Promise<GatewaySendResult>;
  }

  async sendContact(
    sessionId: string,
    chatId: string,
    name: string,
    phone: string
  ): Promise<GatewaySendResult> {
    const res = await this.client.request(`/api/sessions/${sessionId}/messages/send-contact`, {
      method: "POST",
      body: JSON.stringify({ chatId, name, phone }),
    });
    return res.json() as Promise<GatewaySendResult>;
  }

  async sendPoll(
    sessionId: string,
    chatId: string,
    name: string,
    options: string[]
  ): Promise<GatewaySendResult> {
    const res = await this.client.request(`/api/sessions/${sessionId}/messages/send-poll`, {
      method: "POST",
      body: JSON.stringify({ chatId, name, options }),
    });
    return res.json() as Promise<GatewaySendResult>;
  }

  async react(sessionId: string, chatId: string, messageId: string, emoji: string): Promise<void> {
    await this.client.request(`/api/sessions/${sessionId}/messages/${encodeURIComponent(messageId)}/react`, {
      method: "POST",
      body: JSON.stringify({ chatId, emoji }),
    });
  }

  async sendBulk(sessionId: string, body: unknown): Promise<{ batchId: string }> {
    const res = await this.client.request(`/api/sessions/${sessionId}/messages/send-bulk`, {
      method: "POST",
      body: JSON.stringify(body),
    });
    return res.json() as Promise<{ batchId: string }>;
  }

  async getBatchStatus(sessionId: string, batchId: string): Promise<unknown> {
    const res = await this.client.request(`/api/sessions/${sessionId}/batches/${encodeURIComponent(batchId)}`);
    return res.json();
  }

  async listMessages(
    sessionId: string,
    query?: { chatId?: string; limit?: number; offset?: number; after?: string; inlineMedia?: boolean }
  ): Promise<unknown> {
    const params = new URLSearchParams();
    if (query?.chatId) params.set("chatId", query.chatId);
    if (query?.limit !== undefined) params.set("limit", String(query.limit));
    if (query?.offset !== undefined) params.set("offset", String(query.offset));
    if (query?.after) params.set("after", query.after);
    if (query?.inlineMedia !== undefined) params.set("inlineMedia", String(query.inlineMedia));
    const qs = params.toString();
    const res = await this.client.request(`/api/sessions/${sessionId}/messages${qs ? `?${qs}` : ""}`);
    return res.json();
  }

  async sendText(
    sessionId: string,
    chatId: string,
    text: string,
    opts?: { mentions?: string[]; replyTo?: string }
  ): Promise<GatewaySendResult> {
    return this.client.sendText(sessionId, chatId, text, opts);
  }

  async sendMedia(
    sessionId: string,
    chatId: string,
    mediaType: GatewayMediaType,
    payload: {
      url?: string;
      base64?: string;
      mimetype: string;
      filename: string;
      caption?: string;
      mentions?: string[];
      replyTo?: string;
    }
  ): Promise<GatewaySendResult> {
    const res = await this.client.request(`/api/sessions/${sessionId}/messages/send-${mediaType}`, {
      method: "POST",
      body: JSON.stringify({ chatId, ...payload }),
    });
    return res.json() as Promise<GatewaySendResult>;
  }

  async registerWebhook(
    sessionId: string,
    body: { url: string; events: string[]; secret: string; retryCount?: number }
  ): Promise<GatewayWebhook> {
    const res = await this.client.request(`/api/sessions/${sessionId}/webhooks`, {
      method: "POST",
      body: JSON.stringify(body),
    });
    return res.json() as Promise<GatewayWebhook>;
  }

  async listWebhooks(sessionId: string): Promise<GatewayWebhook[]> {
    const res = await this.client.request(`/api/sessions/${sessionId}/webhooks`);
    return res.json() as Promise<GatewayWebhook[]>;
  }

  async updateWebhook(
    sessionId: string,
    webhookId: string,
    body: { url?: string; events?: string[]; secret?: string; retryCount?: number }
  ): Promise<void> {
    await this.client.request(`/api/sessions/${sessionId}/webhooks/${encodeURIComponent(webhookId)}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    });
  }

  async deleteWebhook(sessionId: string, webhookId: string): Promise<void> {
    await this.client.request(`/api/sessions/${sessionId}/webhooks/${encodeURIComponent(webhookId)}`, {
      method: "DELETE",
    });
  }

  async editMessage(sessionId: string, chatId: string, messageId: string, text: string): Promise<void> {
    await this.client.request(`/api/sessions/${sessionId}/messages/${encodeURIComponent(messageId)}`, {
      method: "PATCH",
      body: JSON.stringify({ chatId, text }),
    });
  }

  async deleteMessage(sessionId: string, chatId: string, messageId: string): Promise<void> {
    await this.client.request(
      `/api/sessions/${sessionId}/messages/${encodeURIComponent(messageId)}?chatId=${encodeURIComponent(chatId)}`,
      { method: "DELETE" }
    );
  }

  async forwardMessage(sessionId: string, chatId: string, messageId: string): Promise<void> {
    await this.client.request(`/api/sessions/${sessionId}/messages/${encodeURIComponent(messageId)}/forward`, {
      method: "POST",
      body: JSON.stringify({ chatId }),
    });
  }

  async replyMessage(
    sessionId: string,
    chatId: string,
    messageId: string,
    text: string
  ): Promise<GatewaySendResult> {
    const res = await this.client.request(
      `/api/sessions/${sessionId}/messages/${encodeURIComponent(messageId)}/reply`,
      {
        method: "POST",
        body: JSON.stringify({ chatId, text }),
      }
    );
    return res.json() as Promise<GatewaySendResult>;
  }

  async pinMessage(sessionId: string, chatId: string, messageId: string): Promise<void> {
    await this.client.request(`/api/sessions/${sessionId}/messages/${encodeURIComponent(messageId)}/pin`, {
      method: "POST",
      body: JSON.stringify({ chatId }),
    });
  }

  async unpinMessage(sessionId: string, chatId: string, messageId: string): Promise<void> {
    await this.client.request(`/api/sessions/${sessionId}/messages/${encodeURIComponent(messageId)}/unpin`, {
      method: "POST",
      body: JSON.stringify({ chatId }),
    });
  }

  async starMessage(sessionId: string, chatId: string, messageId: string): Promise<void> {
    await this.client.request(`/api/sessions/${sessionId}/messages/${encodeURIComponent(messageId)}/star`, {
      method: "POST",
      body: JSON.stringify({ chatId }),
    });
  }

  async getReactions(sessionId: string, chatId: string, messageId: string): Promise<unknown> {
    const res = await this.client.request(
      `/api/sessions/${sessionId}/messages/${encodeURIComponent(messageId)}/reactions?chatId=${encodeURIComponent(chatId)}`
    );
    return res.json();
  }

  async getMedia(sessionId: string, chatId: string, messageId: string): Promise<Response> {
    return this.client.request(
      `/api/sessions/${sessionId}/messages/${encodeURIComponent(messageId)}/media?chatId=${encodeURIComponent(chatId)}`
    );
  }

  async listChats(sessionId: string, query?: { limit?: number; offset?: number }): Promise<unknown> {
    const params = new URLSearchParams();
    if (query?.limit !== undefined) params.set("limit", String(query.limit));
    if (query?.offset !== undefined) params.set("offset", String(query.offset));
    const qs = params.toString();
    const res = await this.client.request(`/api/sessions/${sessionId}/chats${qs ? `?${qs}` : ""}`);
    return res.json();
  }

  async archiveChat(sessionId: string, chatId: string, archive: boolean): Promise<void> {
    await this.client.request(`/api/sessions/${sessionId}/chats/${encodeURIComponent(chatId)}/archive`, {
      method: "POST",
      body: JSON.stringify({ archive }),
    });
  }

  async muteChat(sessionId: string, chatId: string, muteUntil?: string): Promise<void> {
    await this.client.request(`/api/sessions/${sessionId}/chats/${encodeURIComponent(chatId)}/mute`, {
      method: "POST",
      body: JSON.stringify({ muteUntil }),
    });
  }

  async pinChat(sessionId: string, chatId: string, pin: boolean): Promise<void> {
    await this.client.request(`/api/sessions/${sessionId}/chats/${encodeURIComponent(chatId)}/pin`, {
      method: "POST",
      body: JSON.stringify({ pin }),
    });
  }

  async deleteChat(sessionId: string, chatId: string): Promise<void> {
    await this.client.request(`/api/sessions/${sessionId}/chats/${encodeURIComponent(chatId)}`, {
      method: "DELETE",
    });
  }

  async sendTyping(sessionId: string, chatId: string, state: string): Promise<void> {
    await this.client.request(`/api/sessions/${sessionId}/chats/${encodeURIComponent(chatId)}/typing`, {
      method: "POST",
      body: JSON.stringify({ state }),
    });
  }

  async deleteChatMessages(sessionId: string, chatId: string): Promise<void> {
    await this.client.request(`/api/sessions/${sessionId}/chats/${encodeURIComponent(chatId)}/messages`, {
      method: "DELETE",
    });
  }

  async listLabels(sessionId: string): Promise<unknown> {
    const res = await this.client.request(`/api/sessions/${sessionId}/labels`);
    return res.json();
  }

  async createLabel(sessionId: string, body: { name: string; color?: string }): Promise<unknown> {
    const res = await this.client.request(`/api/sessions/${sessionId}/labels`, {
      method: "POST",
      body: JSON.stringify(body),
    });
    return res.json();
  }

  async listCatalogProducts(sessionId: string): Promise<unknown> {
    const res = await this.client.request(`/api/sessions/${sessionId}/catalog/products`);
    return res.json();
  }
}
