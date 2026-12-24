import type { GatewayService } from "../contract";
import type {
  GatewaySession,
  GatewayQr,
  GatewaySendResult,
  GatewayMediaType,
  GatewayWebhook,
  GatewayTemplate,
} from "../types";
import { NotSupportedError } from "../errors";
import { GowaClient } from "./client";

interface GowaDevicePayload {
  id: string;
  name: string;
  state: string;
  phone_number?: string | null;
  created_at?: string;
  updated_at?: string;
}

function mapGowaDevice(d: GowaDevicePayload): GatewaySession {
  return {
    id: d.id,
    name: d.name,
    status: d.state,
    phone: d.phone_number ?? null,
    pushName: null,
    connectedAt: null,
    lastActive: null,
    createdAt: d.created_at ?? "",
    updatedAt: d.updated_at ?? "",
    lastError: null,
    restriction: null,
    engineLoaded: d.state === "connected",
  };
}

export class GowaGatewayService implements GatewayService {
  readonly backend = "gowa" as const;
  private client: GowaClient;

  constructor(client?: GowaClient) {
    this.client =
      client ??
      new GowaClient({
        baseUrl: process.env.GOWA_BASE_URL ?? "https://gowa.satupintudigital.co.id",
        username: process.env.GOWA_BASIC_AUTH_USER ?? "",
        password: process.env.GOWA_BASIC_AUTH_PASS ?? "",
      });
  }

  async listSessions(): Promise<GatewaySession[]> {
    const devices = await this.client.requestJson<GowaDevicePayload[]>("", "/devices", { method: "GET" });
    return (Array.isArray(devices) ? devices : []).map(mapGowaDevice);
  }

  async getSession(sessionId: string): Promise<GatewaySession> {
    const d = await this.client.requestJson<GowaDevicePayload>(sessionId, `/devices/${sessionId}`, {
      method: "GET",
    });
    return mapGowaDevice(d);
  }

  async createSession(name: string): Promise<GatewaySession> {
    const d = await this.client.requestJson<GowaDevicePayload>("", "/devices", {
      method: "POST",
      body: JSON.stringify({ name }),
    });
    return mapGowaDevice(d);
  }

  async startSession(sessionId: string): Promise<GatewaySession> {
    const d = await this.client.requestJson<GowaDevicePayload>(sessionId, `/devices/${sessionId}/reconnect`, {
      method: "POST",
    });
    return mapGowaDevice(d);
  }

  async getQr(sessionId: string): Promise<GatewayQr> {
    const d = await this.client.requestJson<{ qr_link?: string; status?: string }>(
      sessionId,
      `/devices/${sessionId}/login`,
      { method: "GET" }
    );
    return { qrCode: d.qr_link ?? "", status: d.status ?? "qr_ready" };
  }

  async logoutSession(sessionId: string): Promise<void> {
    await this.client.request(sessionId, `/devices/${sessionId}/logout`, { method: "POST" });
  }

  async deleteSession(sessionId: string): Promise<void> {
    await this.client.request(sessionId, `/devices/${sessionId}`, { method: "DELETE" });
  }

  async checkContact(sessionId: string, number: string): Promise<unknown> {
    return this.client.requestJson(sessionId, `/devices/${sessionId}/contacts/check?number=${encodeURIComponent(number)}`);
  }

  async blockContact(sessionId: string, contactId: string): Promise<void> {
    await this.client.request(sessionId, `/devices/${sessionId}/contacts/${encodeURIComponent(contactId)}/block`, {
      method: "POST",
    });
  }

  async unblockContact(sessionId: string, contactId: string): Promise<void> {
    await this.client.request(sessionId, `/devices/${sessionId}/contacts/${encodeURIComponent(contactId)}/unblock`, {
      method: "POST",
    });
  }

  async markChatRead(sessionId: string, body: { chatId: string; messageIds?: string[] }): Promise<void> {
    await this.client.request(sessionId, `/devices/${sessionId}/chats/read`, {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  async listTemplates(_sessionId: string): Promise<GatewayTemplate[]> {
    throw new NotSupportedError("listTemplates", "gowa");
  }

  async createTemplate(
    _sessionId: string,
    _body: { name: string; body: string; header?: string; footer?: string }
  ): Promise<GatewayTemplate> {
    throw new NotSupportedError("createTemplate", "gowa");
  }

  async sendTemplate(
    _sessionId: string,
    _chatId: string,
    _templateName: string,
    _vars: Record<string, string>
  ): Promise<GatewaySendResult> {
    throw new NotSupportedError("sendTemplate", "gowa");
  }

  async sendLocation(
    sessionId: string,
    chatId: string,
    latitude: number,
    longitude: number,
    name?: string,
    address?: string
  ): Promise<GatewaySendResult> {
    return this.client.requestJson<GatewaySendResult>(sessionId, `/devices/${sessionId}/messages/send-location`, {
      method: "POST",
      body: JSON.stringify({ chatId, latitude, longitude, name, address }),
    });
  }

  async sendContact(
    sessionId: string,
    chatId: string,
    name: string,
    phone: string
  ): Promise<GatewaySendResult> {
    return this.client.requestJson<GatewaySendResult>(sessionId, `/devices/${sessionId}/messages/send-contact`, {
      method: "POST",
      body: JSON.stringify({ chatId, name, phone }),
    });
  }

  async sendPoll(
    sessionId: string,
    chatId: string,
    name: string,
    options: string[]
  ): Promise<GatewaySendResult> {
    return this.client.requestJson<GatewaySendResult>(sessionId, `/devices/${sessionId}/messages/send-poll`, {
      method: "POST",
      body: JSON.stringify({ chatId, name, options }),
    });
  }

  async react(sessionId: string, chatId: string, messageId: string, emoji: string): Promise<void> {
    await this.client.request(sessionId, `/devices/${sessionId}/messages/${encodeURIComponent(messageId)}/react`, {
      method: "POST",
      body: JSON.stringify({ chatId, emoji }),
    });
  }

  async sendBulk(sessionId: string, body: unknown): Promise<{ batchId: string }> {
    return this.client.requestJson<{ batchId: string }>(sessionId, `/devices/${sessionId}/send/blasts`, {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  async getBatchStatus(sessionId: string, batchId: string): Promise<unknown> {
    return this.client.requestJson(sessionId, `/devices/${sessionId}/batches/${encodeURIComponent(batchId)}`);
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
    return this.client.requestJson(sessionId, `/devices/${sessionId}/messages${qs ? `?${qs}` : ""}`);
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
    return this.client.requestJson<GatewaySendResult>(
      sessionId,
      `/devices/${sessionId}/messages/send-${mediaType}`,
      {
        method: "POST",
        body: JSON.stringify({ chatId, ...payload }),
      }
    );
  }

  async registerWebhook(
    sessionId: string,
    body: { url: string; events: string[]; secret: string; retryCount?: number }
  ): Promise<GatewayWebhook> {
    await this.client.request(sessionId, `/devices/${sessionId}/webhook`, {
      method: "PUT",
      body: JSON.stringify(body),
    });
    return { id: sessionId, url: body.url, events: body.events, active: true, createdAt: "", updatedAt: "" };
  }

  async listWebhooks(sessionId: string): Promise<GatewayWebhook[]> {
    return this.client.requestJson<GatewayWebhook[]>(sessionId, `/devices/${sessionId}/webhooks`);
  }

  async updateWebhook(
    sessionId: string,
    webhookId: string,
    body: { url?: string; events?: string[]; secret?: string; retryCount?: number }
  ): Promise<void> {
    await this.client.request(sessionId, `/devices/${sessionId}/webhooks/${encodeURIComponent(webhookId)}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    });
  }

  async deleteWebhook(sessionId: string, webhookId: string): Promise<void> {
    await this.client.request(sessionId, `/devices/${sessionId}/webhooks/${encodeURIComponent(webhookId)}`, {
      method: "DELETE",
    });
  }

  async editMessage(sessionId: string, chatId: string, messageId: string, text: string): Promise<void> {
    await this.client.request(sessionId, `/devices/${sessionId}/messages/${encodeURIComponent(messageId)}`, {
      method: "PATCH",
      body: JSON.stringify({ chatId, text }),
    });
  }

  async deleteMessage(sessionId: string, chatId: string, messageId: string): Promise<void> {
    await this.client.request(
      sessionId,
      `/devices/${sessionId}/messages/${encodeURIComponent(messageId)}?chatId=${encodeURIComponent(chatId)}`,
      { method: "DELETE" }
    );
  }

  async forwardMessage(sessionId: string, chatId: string, messageId: string): Promise<void> {
    await this.client.request(sessionId, `/devices/${sessionId}/messages/${encodeURIComponent(messageId)}/forward`, {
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
    return this.client.requestJson<GatewaySendResult>(
      sessionId,
      `/devices/${sessionId}/messages/${encodeURIComponent(messageId)}/reply`,
      {
        method: "POST",
        body: JSON.stringify({ chatId, text }),
      }
    );
  }

  async pinMessage(sessionId: string, chatId: string, messageId: string): Promise<void> {
    await this.client.request(sessionId, `/devices/${sessionId}/messages/${encodeURIComponent(messageId)}/pin`, {
      method: "POST",
      body: JSON.stringify({ chatId }),
    });
  }

  async unpinMessage(sessionId: string, chatId: string, messageId: string): Promise<void> {
    await this.client.request(sessionId, `/devices/${sessionId}/messages/${encodeURIComponent(messageId)}/unpin`, {
      method: "POST",
      body: JSON.stringify({ chatId }),
    });
  }

  async starMessage(sessionId: string, chatId: string, messageId: string): Promise<void> {
    await this.client.request(sessionId, `/devices/${sessionId}/messages/${encodeURIComponent(messageId)}/star`, {
      method: "POST",
      body: JSON.stringify({ chatId }),
    });
  }

  async getReactions(sessionId: string, chatId: string, messageId: string): Promise<unknown> {
    return this.client.requestJson(
      sessionId,
      `/devices/${sessionId}/messages/${encodeURIComponent(messageId)}/reactions?chatId=${encodeURIComponent(chatId)}`
    );
  }

  async getMedia(sessionId: string, chatId: string, messageId: string): Promise<Response> {
    return this.client.request(
      sessionId,
      `/devices/${sessionId}/messages/${encodeURIComponent(messageId)}/media?chatId=${encodeURIComponent(chatId)}`
    );
  }

  async listChats(sessionId: string, query?: { limit?: number; offset?: number }): Promise<unknown> {
    const params = new URLSearchParams();
    if (query?.limit !== undefined) params.set("limit", String(query.limit));
    if (query?.offset !== undefined) params.set("offset", String(query.offset));
    const qs = params.toString();
    return this.client.requestJson(sessionId, `/devices/${sessionId}/chats${qs ? `?${qs}` : ""}`);
  }

  async archiveChat(sessionId: string, chatId: string, archive: boolean): Promise<void> {
    await this.client.request(sessionId, `/devices/${sessionId}/chats/${encodeURIComponent(chatId)}/archive`, {
      method: "POST",
      body: JSON.stringify({ archive }),
    });
  }

  async muteChat(sessionId: string, chatId: string, muteUntil?: string): Promise<void> {
    await this.client.request(sessionId, `/devices/${sessionId}/chats/${encodeURIComponent(chatId)}/mute`, {
      method: "POST",
      body: JSON.stringify({ muteUntil }),
    });
  }

  async pinChat(sessionId: string, chatId: string, pin: boolean): Promise<void> {
    await this.client.request(sessionId, `/devices/${sessionId}/chats/${encodeURIComponent(chatId)}/pin`, {
      method: "POST",
      body: JSON.stringify({ pin }),
    });
  }

  async deleteChat(sessionId: string, chatId: string): Promise<void> {
    await this.client.request(sessionId, `/devices/${sessionId}/chats/${encodeURIComponent(chatId)}`, {
      method: "DELETE",
    });
  }

  async sendTyping(_sessionId: string, _chatId: string, _state: string): Promise<void> {
    throw new NotSupportedError("sendTyping", "gowa");
  }

  async deleteChatMessages(_sessionId: string, _chatId: string): Promise<void> {
    throw new NotSupportedError("deleteChatMessages", "gowa");
  }

  async listLabels(sessionId: string): Promise<unknown> {
    return this.client.requestJson(sessionId, `/devices/${sessionId}/labels`);
  }

  async createLabel(sessionId: string, body: { name: string; color?: string }): Promise<unknown> {
    return this.client.requestJson(sessionId, `/devices/${sessionId}/labels`, {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  async listCatalogProducts(_sessionId: string): Promise<unknown> {
    throw new NotSupportedError("listCatalogProducts", "gowa");
  }
}
