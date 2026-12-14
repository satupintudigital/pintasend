import { describe, it, expect, vi } from "vitest";
import { whatsappBaileysAdapter } from "./whatsappBaileys";
import { gateway } from "@/lib/gateway";

vi.mock("@/lib/gateway", () => ({
  gateway: {
    sendText: vi.fn().mockResolvedValue({ messageId: "wamid-123" }),
  },
}));

describe("whatsappBaileysAdapter", () => {
  it("normalizes incoming gateway message payload", async () => {
    const msg = await whatsappBaileysAdapter.normalizeInbound(
      {
        sessionId: "sess-1",
        data: {
          from: "628123456789@c.us",
          pushName: "Budi",
          body: "Halo admin",
          type: "text",
          id: "gw-msg-1",
        },
      },
      { id: "ca-1", tenantId: "t1", type: "whatsapp_baileys", externalId: "sess-1", configJson: "{}" },
    );

    expect(msg).toEqual({
      externalThreadId: "628123456789@c.us",
      externalUserId: "628123456789@c.us",
      senderName: "Budi",
      body: "Halo admin",
      type: "text",
      mediaUrl: null,
      mimetype: null,
      externalMessageId: "gw-msg-1",
      metadata: {},
    });
  });

  it("sends text message via gateway", async () => {
    const res = await whatsappBaileysAdapter.sendMessage(
      { id: "ca-1", tenantId: "t1", type: "whatsapp_baileys", externalId: "sess-1", configJson: "{}" },
      { id: "conv-1", externalThreadId: "628123456789@c.us" },
      { body: "Halo Budi", type: "text" },
    );
    expect(gateway.sendText).toHaveBeenCalledWith("sess-1", "628123456789@c.us", "Halo Budi");
    expect(res).toEqual({ externalMessageId: "wamid-123", status: "sent" });
  });
});
