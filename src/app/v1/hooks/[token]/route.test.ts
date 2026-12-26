import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/notifications/store", () => ({
  getNotificationTemplateByWebhookToken: vi.fn(),
}));
vi.mock("@/lib/notifications/execute", () => ({
  executeNotificationTemplate: vi.fn(),
}));
vi.mock("@/lib/rate-limit", () => ({
  checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, retryAfterSec: 0 }),
  clientIp: () => "1.2.3.4",
}));

import { executeNotificationTemplate } from "@/lib/notifications/execute";
import { getNotificationTemplateByWebhookToken } from "@/lib/notifications/store";
import { checkRateLimit } from "@/lib/rate-limit";
import { POST } from "./route";

const activeTpl = {
  id: "tpl-1",
  tenantId: "t-1",
  slug: "iot-down",
  name: "IoT Down",
  presetKey: "iot_down" as const,
  category: "alert" as const,
  bodyTemplate: "Device {{device_name}} {{status}}",
  variables: [{ key: "device_name", sample: "S1", required: true }],
  targetMode: "group" as const,
  defaultTarget: "120363@g.us",
  defaultDeviceId: null,
  mentions: [],
  isSensitive: false,
  aiFollowUpEnabled: true,
  aiPersonaId: null,
  aiContextTemplate: null,
  webhookTokenPrefix: "whk_abcd1234",
  isActive: true,
  lastTriggeredAt: null,
  triggerCount: 0,
  createdAt: "",
  updatedAt: "",
};

const makeReq = (body: string) =>
  new Request("https://api.pintasend.id/v1/hooks/whk_secret", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
  });

describe("POST /v1/hooks/[token]", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 for unknown or inactive token", async () => {
    vi.mocked(getNotificationTemplateByWebhookToken).mockResolvedValueOnce(null);
    const res = await POST(makeReq("{}"), { params: Promise.resolve({ token: "whk_bad" }) });
    expect(res.status).toBe(401);

    vi.mocked(getNotificationTemplateByWebhookToken).mockResolvedValueOnce({
      ...activeTpl,
      isActive: false,
    });
    const res2 = await POST(makeReq("{}"), { params: Promise.resolve({ token: "whk_off" }) });
    expect(res2.status).toBe(401);
  });

  it("returns 413 for payload larger than 32KB", async () => {
    vi.mocked(getNotificationTemplateByWebhookToken).mockResolvedValueOnce(activeTpl);
    const res = await POST(makeReq(JSON.stringify({ big: "a".repeat(33_000) })), {
      params: Promise.resolve({ token: "whk_secret" }),
    });
    expect(res.status).toBe(413);
  });

  it("maps flat JSON payload directly into vars with allowTargetOverride=false", async () => {
    vi.mocked(getNotificationTemplateByWebhookToken).mockResolvedValueOnce(activeTpl);
    vi.mocked(executeNotificationTemplate).mockResolvedValueOnce({
      ok: true,
      status: 200,
      body: { ok: true, messageId: "m-1" },
    });

    const res = await POST(
      makeReq(JSON.stringify({ device_name: "Sensor-1", status: "DOWN", to: "628999" })),
      { params: Promise.resolve({ token: "whk_secret" }) },
    );
    expect(res.status).toBe(200);
    expect(executeNotificationTemplate).toHaveBeenCalledWith(
      activeTpl,
      expect.objectContaining({
        vars: { device_name: "Sensor-1", status: "DOWN" },
        allowTargetOverride: false,
      }),
      expect.objectContaining({ tenantId: "t-1", keyId: "hook:tpl-1" }),
    );
  });

  it("returns 400 with missingVars from executeNotificationTemplate", async () => {
    vi.mocked(getNotificationTemplateByWebhookToken).mockResolvedValueOnce(activeTpl);
    vi.mocked(executeNotificationTemplate).mockResolvedValueOnce({
      ok: false,
      status: 400,
      error: "Variabel wajib belum lengkap",
      missingVars: ["device_name"],
    });

    const res = await POST(makeReq("{}"), { params: Promise.resolve({ token: "whk_secret" }) });
    expect(res.status).toBe(400);
    const json = (await res.json()) as { missingVars?: string[] };
    expect(json.missingVars).toEqual(["device_name"]);
  });

  it("rate-limits by IP before looking up webhook token", async () => {
    vi.mocked(checkRateLimit).mockResolvedValueOnce({ allowed: false, retryAfterSec: 30 });
    const res = await POST(makeReq("{}"), { params: Promise.resolve({ token: "whk_spray" }) });
    expect(res.status).toBe(429);
    expect(getNotificationTemplateByWebhookToken).not.toHaveBeenCalled();
  });
});
