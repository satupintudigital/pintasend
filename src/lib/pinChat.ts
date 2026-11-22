// Service layer untuk POST /v1/chats/pin — pin/unpin chat.

import { normalizeChatId } from "./chat";
import { queryD1One } from "./d1";
import { gateway, GatewayError, publicGatewayError } from "./gateway";
import { checkRateLimit } from "./rate-limit";
import { logEvent } from "./requestLogger";

export interface PinChatContext { tenantId: string; keyId: string; requestId: string; }
export interface PinChatInput { chatId: string; pin: boolean; deviceId?: string; }
export type PinChatResult = { ok: true; status: 200; body: Record<string, unknown> } | { ok: false; status: number; error: string; retryAfterSec?: number };

export async function executePinChat(input: PinChatInput, ctx: PinChatContext): Promise<PinChatResult> {
  const chatId = normalizeChatId(input.chatId);
  if (!chatId) return { ok: false, status: 400, error: "chatId tidak valid" };

  const rl = await checkRateLimit(`v1-chats-pin:key:${ctx.keyId}`, 60, 60_000);
  if (!rl.allowed) return { ok: false, status: 429, error: "Terlalu banyak permintaan.", retryAfterSec: rl.retryAfterSec };

  const device = input.deviceId
    ? await queryD1One<{ id: string; sessionId: string; status: string }>('SELECT id, sessionId, status FROM Device WHERE id = ? AND tenantId = ?', [input.deviceId, ctx.tenantId])
    : await queryD1One<{ id: string; sessionId: string; status: string }>('SELECT id, sessionId, status FROM Device WHERE tenantId = ? AND status = ? ORDER BY updatedAt DESC LIMIT 1', [ctx.tenantId, "ready"]);

  if (!device) return { ok: false, status: input.deviceId ? 404 : 409, error: input.deviceId ? "Device tidak ditemukan" : "Belum ada device ready" };
  if (device.status !== "ready") return { ok: false, status: 409, error: `Device tidak siap (status: ${device.status})` };

  try {
    await gateway.pinChat(device.sessionId, chatId, input.pin);
    logEvent("info", input.pin ? "pin_success" : "unpin_success", ctx.requestId, { tenantId: ctx.tenantId, deviceId: device.id, chatId });
    return { ok: true, status: 200, body: { ok: true, deviceId: device.id, chatId, pinned: input.pin } };
  } catch (e) {
    if (e instanceof GatewayError) {
      logEvent("error", "pin_failed", ctx.requestId, { tenantId: ctx.tenantId, gatewayStatus: e.status, detail: e.message });
      return { ok: false, status: 502, error: publicGatewayError(e, "v1/chats/pin") };
    }
    return { ok: false, status: 500, error: "Gagal pin/unpin chat" };
  }
}
