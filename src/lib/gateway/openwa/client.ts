import { GatewayError } from "../errors";
import type { GatewaySendResult } from "../types";

export class OpenwaClient {
  private baseUrl: string;
  private apiKey: string;

  constructor(opts: { baseUrl: string; apiKey: string }) {
    this.baseUrl = opts.baseUrl.replace(/\/+$/, "");
    this.apiKey = opts.apiKey;
  }

  async request(path: string, init: RequestInit = {}): Promise<Response> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        "X-API-Key": this.apiKey,
        ...(init.headers ?? {}),
      },
    });
    if (!res.ok) {
      throw new GatewayError(res.status, `OpenWA ${res.status}`);
    }
    return res;
  }

  async sendText(
    sessionId: string,
    chatId: string,
    text: string,
    opts?: { mentions?: string[]; replyTo?: string }
  ): Promise<GatewaySendResult> {
    const res = await this.request(`/api/sessions/${sessionId}/messages/send-text`, {
      method: "POST",
      body: JSON.stringify({ chatId, text, ...opts }),
    });
    return res.json() as Promise<GatewaySendResult>;
  }
}
