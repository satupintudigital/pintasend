import { describe, it, expect, vi, beforeEach } from "vitest";
import { getChannelAdapter } from "./registry";
import { signVisitorToken, verifyVisitorToken } from "./livechat";
import { publishRealtimeEvent } from "@/lib/realtime/publisher";

vi.mock("@/lib/realtime/publisher", () => ({
  publishRealtimeEvent: vi.fn(async () => ({ ok: true, skipped: false })),
}));

describe("livechatAdapter", () => {
  beforeEach(() => vi.clearAllMocks());

  it("is registered in channel registry", () => {
    const adapter = getChannelAdapter("livechat");
    expect(adapter).not.toBeNull();
    expect(adapter?.type).toBe("livechat");
  });

  it("publishes message.created with livechatSessionKey on sendMessage", async () => {
    const adapter = getChannelAdapter("livechat")!;
    const res = await adapter.sendMessage(
      { id: "ca1", tenantId: "t1", type: "livechat", externalId: "lc_1", configJson: "{}" },
      { id: "conv1", externalThreadId: "vs_123" },
      { body: "Halo kak!", type: "text", senderName: "Sari" },
    );

    expect(res.status).toBe("sent");
    expect(publishRealtimeEvent).toHaveBeenCalledWith({
      tenantId: "t1",
      type: "message.created",
      payload: {
        conversationId: "conv1",
        body: "Halo kak!",
        type: "text",
        senderType: "agent",
        senderName: "Sari",
      },
      livechatSessionKey: "t1:vs_123",
    });
  });

  it("signs and verifies visitor JWT", async () => {
    const token = await signVisitorToken({
      visitorSessionId: "vs_1",
      widgetKey: "lc_1",
      tenantId: "t1",
      channelAccountId: "ca1",
    });
    const claims = await verifyVisitorToken(token);
    expect(claims).toEqual({
      visitorSessionId: "vs_1",
      widgetKey: "lc_1",
      tenantId: "t1",
      channelAccountId: "ca1",
    });
    expect(await verifyVisitorToken("invalid.token")).toBeNull();
  });

  it("throws in production when neither LIVECHAT_JWT_SECRET nor AUTH_SECRET is set", async () => {
    const prevNodeEnv = process.env.NODE_ENV;
    const prevLcSecret = process.env.LIVECHAT_JWT_SECRET;
    const prevAuthSecret = process.env.AUTH_SECRET;
    try {
      (process.env as Record<string, string | undefined>).NODE_ENV = "production";
      delete process.env.LIVECHAT_JWT_SECRET;
      delete process.env.AUTH_SECRET;
      await expect(
        signVisitorToken({
          visitorSessionId: "vs_1",
          widgetKey: "lc_1",
          tenantId: "t1",
          channelAccountId: "ca1",
        }),
      ).rejects.toThrow(/LIVECHAT_JWT_SECRET/);
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = prevNodeEnv;
      if (prevLcSecret !== undefined) process.env.LIVECHAT_JWT_SECRET = prevLcSecret;
      if (prevAuthSecret !== undefined) process.env.AUTH_SECRET = prevAuthSecret;
    }
  });
});
