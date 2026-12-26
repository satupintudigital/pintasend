import { describe, expect, it } from "vitest";
import { buildIntegrationSnippets } from "./snippets";
import type { NotificationTemplateRecord } from "./store";

function makeTemplate(
  overrides: Partial<NotificationTemplateRecord> = {},
): NotificationTemplateRecord {
  return {
    id: "tpl-1",
    tenantId: "t1",
    slug: "iot-device-down",
    name: "Alert Perangkat IoT Down",
    presetKey: "iot_down",
    category: "alert",
    bodyTemplate: "Device {{device_name}} status {{status}}",
    variables: [
      { key: "device_name", sample: "Sensor-Suhu-Gudang-A", required: true },
      { key: "status", sample: "DOWN", required: true },
    ],
    targetMode: "group",
    defaultTarget: "120363000111222333@g.us",
    defaultDeviceId: "dev-1",
    mentions: [],
    isSensitive: false,
    aiFollowUpEnabled: true,
    aiPersonaId: null,
    aiContextTemplate: "Alert {{device_name}}",
    webhookTokenPrefix: "whk_abcd1234",
    isActive: true,
    lastTriggeredAt: null,
    triggerCount: 0,
    createdAt: "2026-12-26T00:00:00.000Z",
    updatedAt: "2026-12-26T00:00:00.000Z",
    ...overrides,
  };
}

describe("buildIntegrationSnippets", () => {
  it("menghasilkan 5 snippet yang memuat slug, sample vars, webhook URL, dan endpoint send-template", () => {
    const webhookUrl = "https://api.pintasend.id/v1/hooks/whk_secret_token_123";
    const snippets = buildIntegrationSnippets({
      template: makeTemplate(),
      webhookUrl,
    });

    expect(snippets.webhookJson).toBeTruthy();
    expect(snippets.curl).toContain(webhookUrl);
    expect(snippets.curl).toContain("https://api.pintasend.id/v1/messages/send-template");
    expect(snippets.curl).toContain("iot-device-down");
    expect(snippets.curl).toContain("Sensor-Suhu-Gudang-A");

    expect(snippets.nodejs).toContain("https://api.pintasend.id/v1/messages/send-template");
    expect(snippets.nodejs).toContain("iot-device-down");
    expect(snippets.nodejs).toContain("Sensor-Suhu-Gudang-A");
    expect(snippets.nodejs).toContain(webhookUrl);

    expect(snippets.python).toContain("https://api.pintasend.id/v1/messages/send-template");
    expect(snippets.python).toContain("iot-device-down");
    expect(snippets.python).toContain("Sensor-Suhu-Gudang-A");
    expect(snippets.python).toContain(webhookUrl);

    expect(snippets.middlewareGuide).toContain(webhookUrl);
    expect(snippets.middlewareGuide).toContain("https://api.pintasend.id/v1/messages/send-template");
    expect(snippets.middlewareGuide).toContain("iot-device-down");
    expect(snippets.middlewareGuide).toContain("Sensor-Suhu-Gudang-A");

    const parsedJson = JSON.parse(snippets.webhookJson) as Record<string, unknown>;
    expect(parsedJson).toMatchObject({
      device_name: "Sensor-Suhu-Gudang-A",
      status: "DOWN",
    });
  });

  it("memakai placeholder webhook URL jika token penuh tidak tersedia dan menyertakan field to untuk mode dynamic", () => {
    const snippets = buildIntegrationSnippets({
      template: makeTemplate({
        slug: "billing-reminder",
        targetMode: "dynamic",
        defaultTarget: null,
        variables: [{ key: "name", sample: "Dimas", required: true }],
      }),
    });

    expect(snippets.curl).toContain("https://api.pintasend.id/v1/hooks/<WEBHOOK_TOKEN>");
    expect(snippets.middlewareGuide).toContain("https://api.pintasend.id/v1/hooks/<WEBHOOK_TOKEN>");
    const parsedJson = JSON.parse(snippets.webhookJson) as Record<string, unknown>;
    expect(parsedJson.to).toBe("6281234567890");
    expect(parsedJson.name).toBe("Dimas");
  });
});
