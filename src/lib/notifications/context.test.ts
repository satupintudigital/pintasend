import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/cache/kv", () => ({
  kvGetRaw: vi.fn(),
  kvPutRaw: vi.fn(),
}));

import { kvGetRaw, kvPutRaw } from "@/lib/cache/kv";
import { getLastNotificationContext, saveLastNotificationContext } from "./context";

describe("notification AI context KV", () => {
  beforeEach(() => vi.clearAllMocks());

  it("refuses to write when isSensitive is true", async () => {
    const ok = await saveLastNotificationContext({
      tenantId: "t1",
      chatId: "62812@c.us",
      templateId: "tpl1",
      templateSlug: "otp-login",
      summary: "OTP 123456",
      personaId: "p1",
      isSensitive: true,
      aiFollowUpEnabled: true,
    });
    expect(ok).toBe(false);
    expect(kvPutRaw).not.toHaveBeenCalled();
  });

  it("refuses to write when aiFollowUpEnabled is false", async () => {
    const ok = await saveLastNotificationContext({
      tenantId: "t1",
      chatId: "62812@c.us",
      templateId: "tpl1",
      templateSlug: "iot-down",
      summary: "Device down",
      personaId: null,
      isSensitive: false,
      aiFollowUpEnabled: false,
    });
    expect(ok).toBe(false);
    expect(kvPutRaw).not.toHaveBeenCalled();
  });

  it("writes sanitized summary with 24h TTL", async () => {
    const ok = await saveLastNotificationContext({
      tenantId: "t1",
      chatId: "62812@c.us",
      templateId: "tpl1",
      templateSlug: "iot-down",
      summary: "Device   S1\nstatus DOWN",
      personaId: "p1",
      isSensitive: false,
      aiFollowUpEnabled: true,
    });
    expect(ok).toBe(true);
    expect(kvPutRaw).toHaveBeenCalledWith(
      "notif:ctx:t1:62812@c.us",
      expect.stringContaining('"summary":"Device S1 status DOWN"'),
      86400,
    );
  });

  it("reads parsed context and fails open on corrupt JSON", async () => {
    vi.mocked(kvGetRaw).mockResolvedValueOnce(
      JSON.stringify({
        templateId: "tpl1",
        templateSlug: "iot-down",
        summary: "Device S1 DOWN",
        personaId: "p1",
        sentAt: "2026-12-26T00:00:00.000Z",
      }),
    );
    const ctx = await getLastNotificationContext("t1", "62812@c.us");
    expect(ctx?.templateSlug).toBe("iot-down");

    vi.mocked(kvGetRaw).mockResolvedValueOnce("{bad");
    expect(await getLastNotificationContext("t1", "62812@c.us")).toBeNull();
  });

  it("canonicalizes @s.whatsapp.net and @c.us to the same KV key", async () => {
    await saveLastNotificationContext({
      tenantId: "t1",
      chatId: "62812@c.us",
      templateId: "tpl1",
      templateSlug: "iot-down",
      summary: "Device S1 DOWN",
      personaId: null,
      isSensitive: false,
      aiFollowUpEnabled: true,
    });
    expect(kvPutRaw).toHaveBeenCalledWith(
      "notif:ctx:t1:62812@c.us",
      expect.any(String),
      86400,
    );

    vi.mocked(kvGetRaw).mockResolvedValueOnce(
      JSON.stringify({
        templateId: "tpl1",
        templateSlug: "iot-down",
        summary: "Device S1 DOWN",
        personaId: null,
        sentAt: "2026-12-26T00:00:00.000Z",
      }),
    );
    const ctx = await getLastNotificationContext("t1", "62812@s.whatsapp.net");
    expect(kvGetRaw).toHaveBeenCalledWith("notif:ctx:t1:62812@c.us");
    expect(ctx?.templateSlug).toBe("iot-down");
  });
});
