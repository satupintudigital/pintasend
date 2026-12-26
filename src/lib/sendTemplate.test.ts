import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { executeSendTemplate } from "./sendTemplate";
import { resolveReadyDeviceForTenant } from "./devices";
import { queryOne } from "./db";
import { gateway, GatewayError } from "./gateway";
import { checkRateLimit } from "./rate-limit";
import { insertMessageLog } from "./messageStore";
import { getTenantConfig } from "./tenantConfig";
import { prepaidSendGate, spendCredit } from "./credit";
import { DEFAULT_WATERMARK_FOOTNOTE } from "./watermark";
import { getNotificationTemplateBySlug, type NotificationTemplateRecord } from "./notifications/store";
import { executeNotificationTemplate } from "./notifications/execute";

// ── Mocks ───────────────────────────────────────────────────────────────────
vi.mock("./devices", () => ({ resolveReadyDeviceForTenant: vi.fn() }));
vi.mock("./d1", () => ({ queryD1One: vi.fn() }));
vi.mock("./db", () => ({ queryOne: vi.fn() }));
vi.mock("./tenantConfig", () => ({ getTenantConfig: vi.fn() }));
vi.mock("./credit", () => ({ prepaidSendGate: vi.fn(), spendCredit: vi.fn() }));
vi.mock("./gateway", () => {
  class MockGatewayError extends Error {
    status: number;
    constructor(status: number, message: string) {
      super(message);
      this.name = "GatewayError";
      this.status = status;
    }
  }
  return {
    gateway: { sendTemplate: vi.fn() },
    GatewayError: MockGatewayError,
    publicGatewayError: (e: unknown) =>
      e instanceof MockGatewayError ? "Gateway WhatsApp sedang bermasalah. Coba lagi nanti." : String(e),
  };
});
vi.mock("./rate-limit", () => ({ checkRateLimit: vi.fn() }));

vi.mock("./messageStore", () => ({ insertMessageLog: vi.fn(async () => {}) }));
vi.mock("./notifications/store", () => ({ getNotificationTemplateBySlug: vi.fn() }));
vi.mock("./notifications/execute", () => ({ executeNotificationTemplate: vi.fn() }));

const ctx = { tenantId: "t1", keyId: "k1", requestId: "req-tpl-1" };

function readyDevice(over: Partial<{ id: string; label: string; sessionId: string; status: string }> = {}) {
  return { id: "dev1", label: "HP Kasir", sessionId: "owa-1", status: "ready", ...over };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(resolveReadyDeviceForTenant).mockResolvedValue(readyDevice());
  vi.mocked(queryOne).mockResolvedValue(undefined);
  vi.mocked(checkRateLimit).mockResolvedValue({ allowed: true });
  vi.mocked(gateway.sendTemplate).mockResolvedValue({ messageId: "m-tpl-1", status: "sent" });
  vi.mocked(getTenantConfig).mockResolvedValue({
    plan: { maxDevices: 10, maxUsers: 20, maxMessagesPerMonth: null, includesDelay: false, kind: "subscription" },
    addons: { removeWatermark: false, randomDelay: false, campaign: false },
    features: { delayEnabled: false },
    messageCount: 0,
    ts: Date.now(),
  });
  vi.mocked(prepaidSendGate).mockResolvedValue({ ok: true });
  vi.mocked(spendCredit).mockResolvedValue({ ok: true, balance: 0 });
  vi.mocked(getNotificationTemplateBySlug).mockResolvedValue(null);
});

afterEach(() => vi.restoreAllMocks());

describe("executeSendTemplate — sukses", () => {
  it("templateName + vars → normalisasi chatId & kirim via Gateway (vars + watermark) + catat log", async () => {
    const result = await executeSendTemplate(
      { to: "081234567890", templateName: "pesanan_baru", vars: { orderId: "1234" } },
      ctx,
    );

    expect(result).toMatchObject({
      ok: true,
      status: 200,
      body: { ok: true, to: "6281234567890@c.us", messageId: "m-tpl-1", templateName: "pesanan_baru", watermark: true },
    });
    expect(gateway.sendTemplate).toHaveBeenCalledWith("owa-1", "6281234567890@c.us", {
      templateName: "pesanan_baru",
      vars: {
        orderId: "1234",
        watermark: `\n\n${DEFAULT_WATERMARK_FOOTNOTE}`,
      },
    });
    expect(insertMessageLog).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: "t1",
        deviceId: "dev1",
        direction: "outgoing",
        type: "template",
        status: "sent",
        watermark: true,
      }),
    );
  });

  it("vars opsional (kosong) → vars hanya berisi watermark", async () => {
    await executeSendTemplate({ to: "6281234567890", templateName: "sapaan_pelanggan" }, ctx);
    expect(gateway.sendTemplate).toHaveBeenCalledWith("owa-1", "6281234567890@c.us", {
      templateName: "sapaan_pelanggan",
      vars: { watermark: expect.stringContaining("https://pintasend.id") },
    });
  });

  it("memakai deviceId bila diberikan", async () => {
    vi.mocked(resolveReadyDeviceForTenant).mockResolvedValue(readyDevice({ id: "dev2", sessionId: "owa-2" }));
    await executeSendTemplate({ to: "6281234567890", templateName: "x", deviceId: "dev2" }, ctx);
    expect(gateway.sendTemplate).toHaveBeenCalledWith("owa-2", "6281234567890@c.us", {
      templateName: "x",
      vars: { watermark: expect.stringContaining("https://pintasend.id") },
    });
  });

  it("addon remove_watermark aktif → vars.watermark kosong, respons tanpa field watermark, log false", async () => {
    vi.mocked(getTenantConfig).mockResolvedValue({
      plan: { maxDevices: 10, maxUsers: 20, maxMessagesPerMonth: null, includesDelay: false, kind: "subscription" },
      addons: { removeWatermark: true, randomDelay: false, campaign: false },
      features: { delayEnabled: false },
      messageCount: 0,
      ts: Date.now(),
    });
    const result = await executeSendTemplate({ to: "6281234567890", templateName: "pesanan_baru" }, ctx);

    expect(gateway.sendTemplate).toHaveBeenCalledWith("owa-1", "6281234567890@c.us", {
      templateName: "pesanan_baru",
      vars: { watermark: "" },
    });
    expect(result).toMatchObject({ ok: true, status: 200, body: { ok: true } });
    if (result.ok) expect(result.body.watermark).toBeUndefined();
    expect(insertMessageLog).toHaveBeenCalledWith(expect.objectContaining({ watermark: false }));
  });
});

describe("executeSendTemplate — canonical physical binding", () => {
  it("canonical name di-resolve ke physical immutable template aktif", async () => {
    vi.mocked(queryOne).mockResolvedValue({ physicalTemplateName: "nala_pesanan_baru_v4", status: "synced", canonicalVersion: 4 });
    await executeSendTemplate({ to: "6281234567890", templateName: "pesanan_baru" }, ctx);
    expect(gateway.sendTemplate).toHaveBeenCalledWith("owa-1", "6281234567890@c.us", {
      templateName: "nala_pesanan_baru_v4",
      vars: { watermark: expect.stringContaining("https://pintasend.id") },
    });
  });

  it("binding pending → 409 dan tidak mengirim template lama", async () => {
    vi.mocked(queryOne).mockResolvedValue({ physicalTemplateName: "nala_pesanan_baru_v4", status: "pending", canonicalVersion: 4 });
    const result = await executeSendTemplate({ to: "6281234567890", templateName: "pesanan_baru" }, ctx);
    expect(result).toMatchObject({ ok: false, status: 409 });
    expect(gateway.sendTemplate).not.toHaveBeenCalled();
  });

  it("canonical tidak ditemukan + NotificationTemplate aktif cocok slug → delegasi ke executeNotificationTemplate", async () => {
    const customTpl: NotificationTemplateRecord = {
      id: "ntpl-1",
      tenantId: "t1",
      slug: "iot-alert",
      name: "IoT Alert",
      presetKey: "iot_down",
      category: "alert",
      bodyTemplate: "Device {{name}} down",
      variables: [{ key: "name", sample: "Sensor-1", required: true }],
      targetMode: "number",
      defaultTarget: "628111111111",
      defaultDeviceId: null,
      mentions: [],
      isSensitive: false,
      aiFollowUpEnabled: false,
      aiPersonaId: null,
      aiContextTemplate: null,
      webhookTokenPrefix: "whk_12345678",
      isActive: true,
      lastTriggeredAt: null,
      triggerCount: 0,
      createdAt: "2026-12-26T00:00:00.000Z",
      updatedAt: "2026-12-26T00:00:00.000Z",
    };
    vi.mocked(queryOne).mockResolvedValue(undefined);
    vi.mocked(getNotificationTemplateBySlug).mockResolvedValue(customTpl);
    vi.mocked(executeNotificationTemplate).mockResolvedValue({
      ok: true,
      status: 200,
      body: { ok: true, messageId: "m-ntpl-1", templateSlug: "iot-alert" },
    });

    const result = await executeSendTemplate(
      { to: "081234567890", templateName: "iot-alert", vars: { name: "Sensor-1" }, deviceId: "dev1" },
      ctx,
    );

    expect(result).toMatchObject({
      ok: true,
      status: 200,
      body: { ok: true, messageId: "m-ntpl-1", templateSlug: "iot-alert" },
    });
    expect(getNotificationTemplateBySlug).toHaveBeenCalledWith("t1", "iot-alert");
    expect(executeNotificationTemplate).toHaveBeenCalledWith(
      customTpl,
      { to: "081234567890", vars: { name: "Sensor-1" }, deviceId: "dev1", allowTargetOverride: true },
      ctx,
    );
    expect(gateway.sendTemplate).not.toHaveBeenCalled();
  });

  it("canonical ditemukan → tidak fallback ke NotificationTemplate", async () => {
    vi.mocked(queryOne).mockResolvedValue({ physicalTemplateName: "nala_pesanan_baru_v4", status: "synced", canonicalVersion: 4 });
    await executeSendTemplate({ to: "6281234567890", templateName: "pesanan_baru" }, ctx);
    expect(getNotificationTemplateBySlug).not.toHaveBeenCalled();
    expect(executeNotificationTemplate).not.toHaveBeenCalled();
  });
});

describe("executeSendTemplate — metering prepaid (Espresso)", () => {
  function prepaidCfg() {
    return {
      plan: { maxDevices: 1, maxUsers: 3, maxMessagesPerMonth: null, includesDelay: false, kind: "prepaid" },
      addons: { removeWatermark: false, randomDelay: false, campaign: false },
      features: { delayEnabled: false },
      messageCount: 0,
      ts: Date.now(),
    };
  }

  it("prepaid saldo 0 → 402 INSUFFICIENT_CREDIT tanpa kirim & tanpa potong", async () => {
    vi.mocked(getTenantConfig).mockResolvedValue(prepaidCfg());
    vi.mocked(prepaidSendGate).mockResolvedValueOnce({ ok: false, code: "INSUFFICIENT_CREDIT", balance: 0 });
    const result = await executeSendTemplate({ to: "081234567890", templateName: "pesanan_baru" }, ctx);

    expect(result).toMatchObject({ ok: false, status: 402 });
    if (!result.ok) expect(result.error).toContain("INSUFFICIENT_CREDIT");
    expect(gateway.sendTemplate).not.toHaveBeenCalled();
    expect(spendCredit).not.toHaveBeenCalled();
  });

  it("prepaid saldo cukup → kirim sukses & potong 1 pesan (refId messageId)", async () => {
    vi.mocked(getTenantConfig).mockResolvedValue(prepaidCfg());
    const result = await executeSendTemplate({ to: "081234567890", templateName: "pesanan_baru" }, ctx);

    expect(result).toMatchObject({ ok: true, status: 200 });
    expect(prepaidSendGate).toHaveBeenCalledWith("prepaid", "t1", 1);
    expect(spendCredit).toHaveBeenCalledWith({
      tenantId: "t1",
      messages: 1,
      refId: "m-tpl-1",
      reason: "send",
    });
  });

  it("subscription → tidak memotong saldo", async () => {
    const result = await executeSendTemplate({ to: "081234567890", templateName: "pesanan_baru" }, ctx);
    expect(result).toMatchObject({ ok: true, status: 200 });
    expect(spendCredit).not.toHaveBeenCalled();
  });
});

describe("executeSendTemplate — validasi & error", () => {
  it("nomor tidak valid → 400 (tanpa panggil Gateway)", async () => {
    const result = await executeSendTemplate({ to: "abc", templateName: "x" }, ctx);
    expect(result).toMatchObject({ ok: false, status: 400 });
    expect(gateway.sendTemplate).not.toHaveBeenCalled();
  });

  it("templateName kosong → 400", async () => {
    const result = await executeSendTemplate({ to: "6281234567890", templateName: "" }, ctx);
    expect(result).toMatchObject({ ok: false, status: 400 });
    expect(gateway.sendTemplate).not.toHaveBeenCalled();
  });

  it("vars bukan objek → 400", async () => {
    const result = await executeSendTemplate(
      { to: "6281234567890", templateName: "x", vars: "a=1" as unknown as Record<string, string> },
      ctx,
    );
    expect(result).toMatchObject({ ok: false, status: 400 });
  });

  it("tanpa device ready → 409", async () => {
    vi.mocked(resolveReadyDeviceForTenant).mockResolvedValue(undefined);
    const result = await executeSendTemplate({ to: "6281234567890", templateName: "x" }, ctx);
    expect(result).toMatchObject({ ok: false, status: 409 });
  });

  it("kuota pesan habis → 429", async () => {
    vi.mocked(getTenantConfig).mockResolvedValue({
      plan: { maxDevices: 10, maxUsers: 20, maxMessagesPerMonth: 100, includesDelay: false, kind: "subscription" },
      addons: { removeWatermark: false, randomDelay: false, campaign: false },
      features: { delayEnabled: false },
      messageCount: 100,
      ts: Date.now(),
    });
    const result = await executeSendTemplate({ to: "6281234567890", templateName: "x" }, ctx);
    expect(result).toMatchObject({ ok: false, status: 429 });
  });

  it("rate limit → 429 dengan retryAfterSec", async () => {
    vi.mocked(checkRateLimit).mockResolvedValue({ allowed: false, retryAfterSec: 30 });
    const result = await executeSendTemplate({ to: "6281234567890", templateName: "x" }, ctx);
    expect(result).toMatchObject({ ok: false, status: 429, retryAfterSec: 30 });
  });

  it("Gateway error → 502, pesan publik generik & log failed", async () => {
    vi.mocked(gateway.sendTemplate).mockRejectedValue(new GatewayError(502, "Connection refused: 10.0.0.5:2785"));
    const result = await executeSendTemplate({ to: "6281234567890", templateName: "x" }, ctx);

    expect(result).toMatchObject({ ok: false, status: 502 });
    if (!result.ok) {
      expect(result.error).not.toContain("10.0.0.5");
      expect(result.error).toMatch(/Gateway WhatsApp/i);
    }
    expect(insertMessageLog).toHaveBeenCalledWith(expect.objectContaining({ status: "failed" }));
  });
});
