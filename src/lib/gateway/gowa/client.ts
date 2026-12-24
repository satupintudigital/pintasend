import { GatewayError } from "../errors";
import type { GatewaySendResult } from "../types";

export class GowaClient {
  private baseUrl: string;
  private authHeader: string;

  constructor(opts: { baseUrl: string; username: string; password: string }) {
    this.baseUrl = opts.baseUrl.replace(/\/+$/, "");
    const credentials = `${opts.username}:${opts.password}`;
    this.authHeader = "Basic " + btoa(credentials);
  }

  async request(deviceId: string, path: string, init: RequestInit = {}): Promise<Response> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Authorization: this.authHeader,
      ...((init.headers as Record<string, string>) ?? {}),
    };
    if (deviceId) {
      headers["X-Device-Id"] = deviceId;
    }
    const res = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers,
    });
    if (!res.ok) {
      throw new GatewayError(res.status, `GOWA ${res.status}`);
    }
    return res;
  }

  async requestJson<T>(deviceId: string, path: string, init: RequestInit = {}): Promise<T> {
    const res = await this.request(deviceId, path, init);
    const envelope = (await res.json()) as { code?: number; message?: string; results?: T };
    if (typeof envelope.code === "number" && envelope.code >= 400) {
      throw new GatewayError(envelope.code, `GOWA ${envelope.code}: ${envelope.message ?? "error"}`);
    }
    if ("results" in envelope) {
      return envelope.results as T;
    }
    return envelope as unknown as T;
  }

  async sendText(
    deviceId: string,
    chatId: string,
    text: string,
    opts?: { mentions?: string[]; replyTo?: string }
  ): Promise<GatewaySendResult> {
    return this.requestJson<GatewaySendResult>(deviceId, `/devices/${deviceId}/messages/send-text`, {
      method: "POST",
      body: JSON.stringify({ chatId, text, ...opts }),
    });
  }
}
