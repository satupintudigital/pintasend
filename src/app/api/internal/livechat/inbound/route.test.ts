import { describe, it, expect, vi, beforeEach } from "vitest";
import { POST } from "./route";
import { hmacSha256Hex } from "@/lib/hmac";
import { insertMessageLog } from "@/lib/messageStore";

vi.mock("@/lib/inbox/conversationStore", () => ({
  resolveOrCreateContact: vi.fn(async () => ({ id: "ct1", name: "Visitor" })),
  resolveOrCreateConversation: vi.fn(async () => ({
    id: "conv1",
    tenantId: "t1",
    channelAccountId: "ca1",
    contactId: "ct1",
    externalThreadId: "vs_1",
    status: "open",
    assignedAgentId: null,
    botPaused: false,
  })),
}));

vi.mock("@/lib/messageStore", () => ({
  insertMessageLog: vi.fn(async () => {}),
}));

vi.mock("@/lib/realtime/publisher", () => ({
  publishRealtimeEvent: vi.fn(async () => ({ ok: true, skipped: false })),
}));

vi.mock("@/lib/inbox/businessHours", () => ({
  maybeSendAutoGreeting: vi.fn(async () => ({ sent: false })),
}));

vi.mock("@/lib/ai/autoResponder", () => ({
  maybeRunAiAutoReply: vi.fn(async () => ({ replied: false })),
}));

describe("POST /api/internal/livechat/inbound", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.REALTIME_INTERNAL_SECRET = "test-internal-secret";
  });

  it("returns 401 when x-realtime-signature is invalid", async () => {
    const req = new Request("http://localhost/api/internal/livechat/inbound", {
      method: "POST",
      headers: { "x-realtime-signature": "sha256=deadbeef" },
      body: JSON.stringify({
        tenantId: "t1",
        channelAccountId: "ca1",
        visitorSessionId: "vs_1",
        body: "Halo",
      }),
    });
    const res = await POST(req);
    expect(res.status).toBe(401);
  });

  it("accepts valid HMAC signature and logs message with quotaCount: 0", async () => {
    const payload = JSON.stringify({
      tenantId: "t1",
      channelAccountId: "ca1",
      visitorSessionId: "vs_1",
      body: "Halo dari WS",
      name: "Andi",
    });
    const sig = "sha256=" + (await hmacSha256Hex("test-internal-secret", payload));
    const req = new Request("http://localhost/api/internal/livechat/inbound", {
      method: "POST",
      headers: { "x-realtime-signature": sig },
      body: payload,
    });
    const res = await POST(req);
    expect(res.status).toBe(201);
    expect(insertMessageLog).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: "t1",
        conversationId: "conv1",
        quotaCount: 0,
      }),
    );
  });
});
