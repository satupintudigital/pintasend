import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/sendMessage", () => ({ executeSendMessage: vi.fn() }));
vi.mock("./context", () => ({ saveLastNotificationContext: vi.fn().mockResolvedValue(true) }));
vi.mock("./store", () => ({ recordNotificationTrigger: vi.fn().mockResolvedValue(undefined) }));

import { executeSendMessage } from "@/lib/sendMessage";
import { saveLastNotificationContext } from "./context";
import { executeNotificationTemplate } from "./execute";
import type { NotificationTemplateRecord } from "./store";

const baseTemplate: NotificationTemplateRecord = {
  id: "tpl-1",
  tenantId: "t-1",
  slug: "iot-device-down",
  name: "IoT Down",
  presetKey: "iot_down",
  category: "alert",
  bodyTemplate: "Device {{device_name}} status {{status}}",
  variables: [
    { key: "device_name", sample: "Sensor-A", required: true },
    { key: "status", sample: "DOWN", required: true },
  ],
  targetMode: "group",
  defaultTarget: "1203630001@g.us",
  defaultDeviceId: "dev-1",
  mentions: ["628111111111"],
  isSensitive: false,
  aiFollowUpEnabled: true,
  aiPersonaId: "persona-1",
  aiContextTemplate: "Device {{device_name}} {{status}}",
  webhookTokenPrefix: "whk_abcd1234",
  isActive: true,
  lastTriggeredAt: null,
  triggerCount: 0,
  createdAt: "2026-12-26T00:00:00.000Z",
  updatedAt: "2026-12-26T00:00:00.000Z",
};

describe("executeNotificationTemplate", () => {
  beforeEach(() => vi.clearAllMocks());

  it("ignores payload target on webhook when targetMode is static", async () => {
    vi.mocked(executeSendMessage).mockResolvedValueOnce({
      ok: true,
      status: 200,
      body: { ok: true, to: "1203630001@g.us", messageId: "m-1" },
      headers: {},
    });

    const res = await executeNotificationTemplate(
      baseTemplate,
      {
        vars: { device_name: "Sensor-A", status: "DOWN" },
        to: "628999999999",
        allowTargetOverride: false,
      },
      { tenantId: "t-1", keyId: "hook:tpl-1", requestId: "req-1" },
    );
    expect(res.ok).toBe(true);
    const sentReq = vi.mocked(executeSendMessage).mock.calls[0]?.[0] as Request;
    const body = (await sentReq.json()) as Record<string, unknown>;
    expect(body.to).toBe("1203630001@g.us");
    expect(body.text).toBe("Device Sensor-A status DOWN");
    expect(body.mentions).toEqual(["628111111111"]);
    expect(saveLastNotificationContext).toHaveBeenCalledWith(
      expect.objectContaining({
        chatId: "1203630001@g.us",
        summary: "Device Sensor-A DOWN",
        personaId: "persona-1",
      }),
    );
  });

  it("returns 400 with missingVars when required var is missing", async () => {
    const res = await executeNotificationTemplate(
      baseTemplate,
      { vars: { device_name: "Sensor-A" }, allowTargetOverride: false },
      { tenantId: "t-1", keyId: "hook:tpl-1", requestId: "req-1" },
    );
    expect(res).toEqual({
      ok: false,
      status: 400,
      error: "Variabel wajib belum lengkap",
      missingVars: ["status"],
    });
    expect(executeSendMessage).not.toHaveBeenCalled();
  });

  it("returns 400 when dynamic template lacks target", async () => {
    const res = await executeNotificationTemplate(
      { ...baseTemplate, targetMode: "dynamic", defaultTarget: null },
      { vars: { device_name: "Sensor-A", status: "DOWN" }, allowTargetOverride: true },
      { tenantId: "t-1", keyId: "hook:tpl-1", requestId: "req-1" },
    );
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.status).toBe(400);
  });
});
