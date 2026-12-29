import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { executeSendMessage } from "./sendMessage";
import { gateway, GatewayError } from "./gateway";
import { resolveReadyDeviceForTenant } from "./devices";
import { checkRateLimit } from "./rate-limit";
import { insertMessageLog } from "./messageStore";
import { sleep } from "./delay";
import { getTenantConfig } from "./tenantConfig";
import { prepaidSendGate, spendCredit } from "./credit";
import { DEFAULT_WATERMARK_FOOTNOTE } from "./watermark";

// ── Mocks ───────────────────────────────────────────────────────────────────
// Fake KV PINTSEND_CACHE — state bertahan antar panggilan (persist dalam test),
// dipakai jalur idempotency.
const fakeKv = {
  store: new Map<string, string>(),
  get: vi.fn(async (k: string) => fakeKv.store.get(k) ?? null),
  put: vi.fn(async (k: string, v: string) => {
    fakeKv.store.set(k, v);
  }),
};
vi.mock("./cf", () => ({
  getBinding: vi.fn(async (name: string) => {
    if (name === "PINTSEND_CACHE") return fakeKv;
    throw new Error(`binding ${name} tidak ada`);
  }),
}));

vi.mock("./db", () => ({
  query: vi.fn(),
  queryOne: vi.fn(),
}));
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
    gateway: { sendText: vi.fn(), sendMedia: vi.fn() },
    GATEWAY_MEDIA_TYPES: ["image", "video", "audio", "document", "sticker"],
    GatewayError: MockGatewayError,
    publicGatewayError: (e: unknown) =>
      e instanceof MockGatewayError ? "Gateway WhatsApp sedang bermasalah. Coba lagi nanti." : String(e),
  };
});
vi.mock("./devices", () => ({ resolveReadyDeviceForTenant: vi.fn() }));
vi.mock("./tenantConfig", () => ({ getTenantConfig: vi.fn() }));
vi.mock("./credit", () => ({ prepaidSendGate: vi.fn(), spendCredit: vi.fn() }));
vi.mock("./rate-limit", () => ({ checkRateLimit: vi.fn() }));
vi.mock("./delay", () => ({
  randomDelayMs: vi.fn(() => 5000),
  sleep: vi.fn(),
}));
vi.mock("./messageStore", () => ({ insertMessageLog: vi.fn(async () => {}) }));
vi.mock("./r2", () => ({ putMediaObject: vi.fn(async () => {}) }));
vi.mock("./storage/router", () => ({
  putObjectToDefault: vi.fn(async (input: { objectKey: string; data: Uint8Array }) => ({
    storageId: "sys-r2",
    objectKey: input.objectKey,
    sizeBytes: input.data.byteLength,
    sha256: "abc123sha256",
  })),
}));
vi.mock("./storage", () => ({
  checkStorageQuota: vi.fn(async () => ({ ok: true, quota: {} })),
  recordMediaAsset: vi.fn(async (input: { id?: string; storageId?: string; objectKey?: string }) => ({
    id: input.id ?? "asset-send-1",
    storageId: input.storageId ?? "sys-r2",
    objectKey: input.objectKey ?? "key",
    mediaUrl: `/api/media/a/${input.id ?? "asset-send-1"}`,
  })),
}));

// ── Helpers ──────────────────────────────────────────────────────────────────
const ctx = { tenantId: "t1", keyId: "k1", requestId: "req-test-1" };

afterEach(() => vi.restoreAllMocks());

function jsonReq(body: Record<string, unknown>, headers: Record<string, string> = {}): Request {
  return new Request("http://x/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

function readyDevice(over: Partial<{ id: string; label: string; sessionId: string; status: string }> = {}) {
  return {
    id: "dev1",
    label: "HP Kasir",
    sessionId: "owa-1",
    status: "ready",
    ...over,
  };
}

const defaultMocks = () => {
  vi.mocked(resolveReadyDeviceForTenant).mockResolvedValue(readyDevice());
  vi.mocked(getTenantConfig).mockResolvedValue({
    plan: { maxDevices: 10, maxUsers: 20, maxMessagesPerMonth: null, includesDelay: false, kind: "subscription" },
    addons: { removeWatermark: true, randomDelay: false, campaign: false },
    features: { delayEnabled: false },
    messageCount: 0,
    ts: Date.now(),
  });
  vi.mocked(checkRateLimit).mockResolvedValue({ allowed: true });
  vi.mocked(gateway.sendText).mockResolvedValue({ messageId: "m1", status: "sent" });
  vi.mocked(prepaidSendGate).mockResolvedValue({ ok: true });
  vi.mocked(spendCredit).mockResolvedValue({ ok: true, balance: 0 });
};

beforeEach(() => {
  fakeKv.store.clear();
  vi.clearAllMocks();
  defaultMocks();
});

// ── Tests ────────────────────────────────────────────────────────────────────
describe("executeSendMessage — kirim teks sukses", () => {
  it("mengirim teks via Gateway & mencatat pesan keluar", async () => {
    const result = await executeSendMessage(jsonReq({ to: "081234567890", text: "Halo" }), ctx);

    expect(result).toMatchObject({ ok: true, status: 200, body: { ok: true, to: "6281234567890@c.us", messageId: "m1" } });
        expect(gateway.sendText).toHaveBeenCalledWith("owa-1", "6281234567890@c.us", "Halo");
    expect(insertMessageLog).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: "t1", deviceId: "dev1", direction: "outgoing", status: "sent", messageId: "m1" }),
    );
  });

  it("memakai deviceId bila diberikan", async () => {
    vi.mocked(resolveReadyDeviceForTenant).mockResolvedValue(readyDevice({ id: "dev2", sessionId: "owa-2" }));
    await executeSendMessage(jsonReq({ to: "6281234567890", text: "x", deviceId: "dev2" }), ctx);

    expect(resolveReadyDeviceForTenant).toHaveBeenCalledWith("t1", "dev2");
    expect(gateway.sendText).toHaveBeenCalledWith("owa-2", "6281234567890@c.us", "x");
  });
});

describe("executeSendMessage — validasi & error", () => {
  it("nomor tidak valid → 400", async () => {
    const result = await executeSendMessage(jsonReq({ to: "abc", text: "x" }), ctx);
    expect(result).toMatchObject({ ok: false, status: 400 });
  });

  it("text kosong tanpa media → 400", async () => {
    const result = await executeSendMessage(jsonReq({ to: "6281234567890" }), ctx);
    expect(result).toMatchObject({ ok: false, status: 400 });
  });

  it("text > 4096 karakter → 400", async () => {
    const result = await executeSendMessage(jsonReq({ to: "6281234567890", text: "x".repeat(4097) }), ctx);
    expect(result).toMatchObject({ ok: false, status: 400 });
  });

  it("tanpa device ready → 409", async () => {
    vi.mocked(resolveReadyDeviceForTenant).mockResolvedValue(undefined);
    const result = await executeSendMessage(jsonReq({ to: "6281234567890", text: "x" }), ctx);
    expect(result).toMatchObject({ ok: false, status: 409 });
  });

  it("deviceId tidak ditemukan → 404", async () => {
    vi.mocked(resolveReadyDeviceForTenant).mockResolvedValue(undefined);
    const result = await executeSendMessage(jsonReq({ to: "6281234567890", text: "x", deviceId: "nope" }), ctx);
    expect(result).toMatchObject({ ok: false, status: 404 });
  });

  it("device tidak siap (status disconnected) → 409", async () => {
    vi.mocked(resolveReadyDeviceForTenant).mockResolvedValue(readyDevice({ status: "disconnected" }));
    const result = await executeSendMessage(jsonReq({ to: "6281234567890", text: "x" }), ctx);
    expect(result).toMatchObject({ ok: false, status: 409 });
  });

  it("kuota pesan habis → 429", async () => {
    vi.mocked(getTenantConfig).mockResolvedValue({ plan: { maxDevices: 10, maxUsers: 20, maxMessagesPerMonth: 100, includesDelay: false, kind: "subscription" }, addons: { removeWatermark: false, randomDelay: false, campaign: false }, features: { delayEnabled: false }, messageCount: 100, ts: Date.now() });
    const result = await executeSendMessage(jsonReq({ to: "6281234567890", text: "x" }), ctx);
    expect(result).toMatchObject({ ok: false, status: 429 });
  });

  it("rate limit per API key → 429 dengan retryAfterSec", async () => {
    vi.mocked(checkRateLimit).mockResolvedValue({ allowed: false, retryAfterSec: 30 });
    const result = await executeSendMessage(jsonReq({ to: "6281234567890", text: "x" }), ctx);

    expect(result).toMatchObject({ ok: false, status: 429, retryAfterSec: 30 });
    // Key rate limit memakai keyId, bukan tenant+IP.
    const [rlKey] = vi.mocked(checkRateLimit).mock.calls[0];
    expect(rlKey).toContain("k1");
  });

  it("Gateway error → 502, pesan publik generik (tanpa detail internal) & pesan gagal dicatat", async () => {
    vi.mocked(gateway.sendText).mockRejectedValue(new GatewayError(502, "Connection refused: 10.0.0.5:2785"));
    const result = await executeSendMessage(jsonReq({ to: "6281234567890", text: "x" }), ctx);

    expect(result).toMatchObject({ ok: false, status: 502 });
    if (!result.ok) {
      // Detail internal (host/port) TIDAK bocor ke publik.
      expect(result.error).not.toContain("10.0.0.5");
      expect(result.error).not.toContain("Connection refused");
      expect(result.error).toMatch(/Gateway WhatsApp/i);
    }
    expect(insertMessageLog).toHaveBeenCalledWith(expect.objectContaining({ status: "failed" }));
  });
});

describe("executeSendMessage — media", () => {
  it("media via URL → sendMedia dengan url", async () => {
    vi.mocked(gateway.sendMedia).mockResolvedValue({ messageId: "m2" });
    const result = await executeSendMessage(
      jsonReq({ to: "6281234567890", mediaType: "image", mediaUrl: "https://cdn.example.com/a.jpg", text: "caption" }),
      ctx,
    );

    expect(result).toMatchObject({ ok: true, status: 200, body: { mediaType: "image" } });
    expect(gateway.sendMedia).toHaveBeenCalledWith("owa-1", "6281234567890@c.us", "image", { url: "https://cdn.example.com/a.jpg", caption: "caption" });
  });
});

describe("executeSendMessage — mentions (mention pengguna di grup)", () => {
  it("mentions diteruskan ke Gateway sebagai JID @c.us (normalisasi 08… → 62…)", async () => {
    const result = await executeSendMessage(
      jsonReq({
        to: "120363024123456789@g.us",
        text: "@6281234567890 @6282222222222 silakan cek",
        mentions: ["081234567890", "6282222222222"],
      }),
      ctx,
    );

    expect(result).toMatchObject({ ok: true, status: 200 });
    expect(gateway.sendText).toHaveBeenCalledWith("owa-1", "120363024123456789@g.us", "@6281234567890 @6282222222222 silakan cek", {
      mentions: ["6281234567890@c.us", "6282222222222@c.us"],
    });
  });

  it("mentions di media → diteruskan ke sendMedia", async () => {
    vi.mocked(gateway.sendMedia).mockResolvedValue({ messageId: "m2" });
    const result = await executeSendMessage(
      jsonReq({
        to: "120363024123456789@g.us",
        mediaType: "image",
        mediaUrl: "https://cdn.example.com/a.jpg",
        text: "@6281234567890 foto",
        mentions: ["081234567890"],
      }),
      ctx,
    );

    expect(result).toMatchObject({ ok: true, status: 200 });
    expect(gateway.sendMedia).toHaveBeenCalledWith("owa-1", "120363024123456789@g.us", "image", {
      url: "https://cdn.example.com/a.jpg",
      caption: "@6281234567890 foto",
      mentions: ["6281234567890@c.us"],
    });
  });

  it("nomor mention tidak valid → 400 (tanpa kirim)", async () => {
    const result = await executeSendMessage(
      jsonReq({ to: "120363024123456789@g.us", text: "halo", mentions: ["abc"] }),
      ctx,
    );
    expect(result).toMatchObject({ ok: false, status: 400 });
    expect(gateway.sendText).not.toHaveBeenCalled();
  });
});

describe("executeSendMessage — reply (quotedMessageId)", () => {
  it("replyTo diteruskan sebagai quotedMessageId ke sendText", async () => {
    const result = await executeSendMessage(
      jsonReq({ to: "6281234567890", text: "Baik, terima kasih", replyTo: "true_62812…_3EB0ABCD" }),
      ctx,
    );

    expect(result).toMatchObject({ ok: true, status: 200 });
    expect(gateway.sendText).toHaveBeenCalledWith("owa-1", "6281234567890@c.us", "Baik, terima kasih", {
      replyTo: "true_62812…_3EB0ABCD",
    });
  });

  it("replyTo + mentions bersamaan → keduanya diteruskan", async () => {
    const result = await executeSendMessage(
      jsonReq({
        to: "120363024123456789@g.us",
        text: "@6281234567890 oke",
        mentions: ["081234567890"],
        replyTo: "true_…_ABC",
      }),
      ctx,
    );

    expect(result).toMatchObject({ ok: true, status: 200 });
    expect(gateway.sendText).toHaveBeenCalledWith("owa-1", "120363024123456789@g.us", "@6281234567890 oke", {
      mentions: ["6281234567890@c.us"],
      replyTo: "true_…_ABC",
    });
  });
});

describe("executeSendMessage — idempotency", () => {
  it("replay: key sama + body sama → respons asli, TANPA kirim ulang", async () => {
    const body = { to: "6281234567890", text: "Halo" };
    const req1 = jsonReq(body, { "idempotency-key": "order-12345" });
    const req2 = jsonReq(body, { "idempotency-key": "order-12345" });

    const first = await executeSendMessage(req1, ctx);
    expect(first.ok).toBe(true);
    expect(gateway.sendText).toHaveBeenCalledTimes(1);

    const second = await executeSendMessage(req2, ctx);
    expect(second.ok).toBe(true);
    if (first.ok && second.ok) {
      expect(second.body.messageId).toBe(first.body.messageId);
      expect(second.headers?.["x-pintasend-idempotent-replay"]).toBe("true");
    }
    // Tidak ada kirim kedua ke Gateway & tidak menghabiskan kuota/rate limit.
    expect(gateway.sendText).toHaveBeenCalledTimes(1);
    expect(getTenantConfig).toHaveBeenCalledTimes(1);
    expect(checkRateLimit).toHaveBeenCalledTimes(1);
  });

  it("key sama + payload berbeda → 400 (tidak kirim)", async () => {
    await executeSendMessage(jsonReq({ to: "6281234567890", text: "Halo" }, { "idempotency-key": "order-12345" }), ctx);
    const result = await executeSendMessage(
      jsonReq({ to: "6281234567890", text: "Halo BERBEDA" }, { "idempotency-key": "order-12345" }),
      ctx,
    );

    expect(result).toMatchObject({ ok: false, status: 400 });
    expect(gateway.sendText).toHaveBeenCalledTimes(1);
  });

  it("Idempotency-Key format tidak valid → 400", async () => {
    const result = await executeSendMessage(jsonReq({ to: "6281234567890", text: "x" }, { "idempotency-key": "pendek!" }), ctx);
    expect(result).toMatchObject({ ok: false, status: 400 });
    expect(gateway.sendText).not.toHaveBeenCalled();
  });

  it("kirim gagal → key TIDAK direkam (retry diperbolehkan)", async () => {
    vi.mocked(gateway.sendText).mockRejectedValueOnce(new GatewayError(502, "down"))
      .mockResolvedValueOnce({ messageId: "m9", status: "sent" });

    const req = () => jsonReq({ to: "6281234567890", text: "Halo" }, { "idempotency-key": "order-12345" });
    const failed = await executeSendMessage(req(), ctx);
    expect(failed).toMatchObject({ ok: false, status: 502 });

    const retried = await executeSendMessage(req(), ctx);
    expect(retried).toMatchObject({ ok: true, status: 200 });
    expect(gateway.sendText).toHaveBeenCalledTimes(2);
  });
});

describe("executeSendMessage — watermark footnote (iklan platform)", () => {
  const FOOT = DEFAULT_WATERMARK_FOOTNOTE;

  it("tanpa addon remove_watermark → footnote disisipkan ke teks + watermark:true", async () => {
    vi.mocked(getTenantConfig).mockResolvedValue({
      plan: { maxDevices: 10, maxUsers: 20, maxMessagesPerMonth: null, includesDelay: false, kind: "subscription" },
      addons: { removeWatermark: false, randomDelay: false, campaign: false },
      features: { delayEnabled: false },
      messageCount: 0,
      ts: Date.now(),
    });
    const result = await executeSendMessage(jsonReq({ to: "081234567890", text: "Halo" }), ctx);

    expect(result).toMatchObject({ ok: true, status: 200, body: { watermark: true } });
    expect(gateway.sendText).toHaveBeenCalledWith("owa-1", "6281234567890@c.us", `Halo\n\n${FOOT}`);
    expect(insertMessageLog).toHaveBeenCalledWith(expect.objectContaining({ watermark: true }));
  });

  it("addon remove_watermark aktif → tanpa footnote & tanpa field watermark", async () => {
    vi.mocked(getTenantConfig).mockResolvedValue({
      plan: { maxDevices: 10, maxUsers: 20, maxMessagesPerMonth: null, includesDelay: false, kind: "subscription" },
      addons: { removeWatermark: true, randomDelay: false, campaign: false },
      features: { delayEnabled: false },
      messageCount: 0,
      ts: Date.now(),
    });
    const result = await executeSendMessage(jsonReq({ to: "081234567890", text: "Halo" }), ctx);

    expect(result).toMatchObject({ ok: true, status: 200 });
    if (result.ok) expect(result.body.watermark).toBeUndefined();
    expect(gateway.sendText).toHaveBeenCalledWith("owa-1", "6281234567890@c.us", "Halo");
    expect(insertMessageLog).toHaveBeenCalledWith(expect.objectContaining({ watermark: false }));
  });

  it("media dengan caption → footnote disisipkan ke caption", async () => {
    vi.mocked(getTenantConfig).mockResolvedValue({
      plan: { maxDevices: 10, maxUsers: 20, maxMessagesPerMonth: null, includesDelay: false, kind: "subscription" },
      addons: { removeWatermark: false, randomDelay: false, campaign: false },
      features: { delayEnabled: false },
      messageCount: 0,
      ts: Date.now(),
    });
    vi.mocked(gateway.sendMedia).mockResolvedValue({ messageId: "m2" });
    const result = await executeSendMessage(
      jsonReq({ to: "6281234567890", mediaType: "image", mediaUrl: "https://cdn.example.com/a.jpg", text: "caption" }),
      ctx,
    );

    expect(result).toMatchObject({ ok: true, status: 200, body: { watermark: true } });
    expect(gateway.sendMedia).toHaveBeenCalledWith("owa-1", "6281234567890@c.us", "image", {
      url: "https://cdn.example.com/a.jpg",
      caption: `caption\n\n${FOOT}`,
    });
  });

  it("media tanpa caption → footnote menjadi caption", async () => {
    vi.mocked(getTenantConfig).mockResolvedValue({
      plan: { maxDevices: 10, maxUsers: 20, maxMessagesPerMonth: null, includesDelay: false, kind: "subscription" },
      addons: { removeWatermark: false, randomDelay: false, campaign: false },
      features: { delayEnabled: false },
      messageCount: 0,
      ts: Date.now(),
    });
    vi.mocked(gateway.sendMedia).mockResolvedValue({ messageId: "m2" });
    const result = await executeSendMessage(
      jsonReq({ to: "6281234567890", mediaType: "image", mediaUrl: "https://cdn.example.com/a.jpg" }),
      ctx,
    );

    expect(result).toMatchObject({ ok: true, status: 200 });
    expect(gateway.sendMedia).toHaveBeenCalledWith("owa-1", "6281234567890@c.us", "image", {
      url: "https://cdn.example.com/a.jpg",
      caption: FOOT,
    });
  });

  it("sticker → footnote TIDAK disisipkan (tanpa caption)", async () => {
    vi.mocked(getTenantConfig).mockResolvedValue({
      plan: { maxDevices: 10, maxUsers: 20, maxMessagesPerMonth: null, includesDelay: false, kind: "subscription" },
      addons: { removeWatermark: false, randomDelay: false, campaign: false },
      features: { delayEnabled: false },
      messageCount: 0,
      ts: Date.now(),
    });
    vi.mocked(gateway.sendMedia).mockResolvedValue({ messageId: "m2" });
    const result = await executeSendMessage(
      jsonReq({ to: "6281234567890", mediaType: "sticker", mediaUrl: "https://cdn.example.com/s.webp" }),
      ctx,
    );

    expect(result).toMatchObject({ ok: true, status: 200 });
    expect(gateway.sendMedia).toHaveBeenCalledWith("owa-1", "6281234567890@c.us", "sticker", {
      url: "https://cdn.example.com/s.webp",
    });
  });

  it("teks panjang (≤ 4096) → dipangkas agar footnote tetap muat (total ≤ 4096)", async () => {
    vi.mocked(getTenantConfig).mockResolvedValue({
      plan: { maxDevices: 10, maxUsers: 20, maxMessagesPerMonth: null, includesDelay: false, kind: "subscription" },
      addons: { removeWatermark: false, randomDelay: false, campaign: false },
      features: { delayEnabled: false },
      messageCount: 0,
      ts: Date.now(),
    });
    await executeSendMessage(jsonReq({ to: "6281234567890", text: "x".repeat(4095) }), ctx);

    const [, , sent] = vi.mocked(gateway.sendText).mock.calls[0];
    expect(sent).toHaveLength(4096);
    expect(sent.endsWith(`\n\n${DEFAULT_WATERMARK_FOOTNOTE}`)).toBe(true);
  });
});

describe("executeSendMessage — metering prepaid (Espresso)", () => {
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
    const result = await executeSendMessage(jsonReq({ to: "081234567890", text: "Halo" }), ctx);

    expect(result).toMatchObject({ ok: false, status: 402 });
    if (!result.ok) expect(result.error).toContain("INSUFFICIENT_CREDIT");
    expect(gateway.sendText).not.toHaveBeenCalled();
    expect(spendCredit).not.toHaveBeenCalled();
  });

  it("prepaid saldo cukup → kirim sukses & potong 1 pesan (refId messageId)", async () => {
    vi.mocked(getTenantConfig).mockResolvedValue(prepaidCfg());
    const result = await executeSendMessage(jsonReq({ to: "081234567890", text: "Halo" }), ctx);

    expect(result).toMatchObject({ ok: true, status: 200 });
    expect(prepaidSendGate).toHaveBeenCalledWith("prepaid", "t1", 1);
    expect(spendCredit).toHaveBeenCalledWith({
      tenantId: "t1",
      messages: 1,
      refId: "m1",
      reason: "send",
    });
  });

  it("subscription → tidak memotong saldo", async () => {
    const result = await executeSendMessage(jsonReq({ to: "081234567890", text: "Halo" }), ctx);
    expect(result).toMatchObject({ ok: true, status: 200 });
    expect(spendCredit).not.toHaveBeenCalled();
  });
});

describe("executeSendMessage — delay anti-spam", () => {
  it("delay aktif → sleep dipanggil & delayMs disertakan", async () => {
    vi.mocked(getTenantConfig).mockResolvedValue({
      plan: { maxDevices: 10, maxUsers: 20, maxMessagesPerMonth: null, includesDelay: true, kind: "subscription" },
      addons: { removeWatermark: false, randomDelay: false, campaign: false },
      features: { delayEnabled: true },
      messageCount: 0,
      ts: Date.now(),
    });
    const result = await executeSendMessage(jsonReq({ to: "6281234567890", text: "x" }), ctx);

    expect(sleep).toHaveBeenCalledWith(5000);
    expect(result).toMatchObject({ ok: true, status: 200, body: { delayMs: 5000 } });
  });
});

describe("executeSendMessage — structured logging (requestId korelasi)", () => {
  it("sukses → log info send_success dengan requestId + konteks", async () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});

    const result = await executeSendMessage(jsonReq({ to: "6281234567890", text: "Halo" }), ctx);
    expect(result).toMatchObject({ ok: true, status: 200 });

    const lines = spy.mock.calls.map((c) => JSON.parse(c[0] as string));
    const ev = lines.find((l) => l.event === "send_success");
    expect(ev).toMatchObject({
      level: "info",
      requestId: "req-test-1",
      tenantId: "t1",
      deviceId: "dev1",
      chatId: "6281234567890@c.us",
      messageId: "m1",
    });
    expect(typeof ev.timestamp).toBe("string");
  });

  it("rate limit → log warn send_rate_limited dengan keyId & retryAfterSec", async () => {
    vi.mocked(checkRateLimit).mockResolvedValue({ allowed: false, retryAfterSec: 30 });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    await executeSendMessage(jsonReq({ to: "6281234567890", text: "x" }), ctx);

    const lines = warn.mock.calls.map((c) => JSON.parse(c[0] as string));
    const ev = lines.find((l) => l.event === "send_rate_limited");
    expect(ev).toMatchObject({ requestId: "req-test-1", tenantId: "t1", keyId: "k1", retryAfterSec: 30 });
  });

  it("Gateway error → log error send_failed: detail internal DI LOG, requestId sama", async () => {
    vi.mocked(gateway.sendText).mockRejectedValue(new GatewayError(502, "Connection refused: 10.0.0.5:2785"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await executeSendMessage(jsonReq({ to: "6281234567890", text: "x" }), ctx);
    expect(result).toMatchObject({ ok: false, status: 502 });

    const lines = err.mock.calls.map((c) => JSON.parse(c[0] as string));
    const ev = lines.find((l) => l.event === "send_failed");
    expect(ev).toMatchObject({ requestId: "req-test-1", tenantId: "t1", gatewayStatus: 502 });
    // Detail internal tersedia untuk debugging (di log, bukan di respons publik).
    expect(JSON.stringify(ev)).toContain("10.0.0.5");
  });
});

describe("executeSendMessage — canonical storage upload", () => {
  it("stores outbound multipart media under tenants/<tenantId>/send/<YYYY-MM>/<assetId>-<filename> via putObjectToDefault", async () => {
    const { putObjectToDefault } = await import("./storage/router");
    const { recordMediaAsset } = await import("./storage");
    vi.mocked(gateway.sendMedia).mockResolvedValue({ messageId: "m-img-1", status: "sent" });

    const form = new FormData();
    form.set("to", "6281234567890");
    form.set("text", "Struk");
    form.set("mediaType", "image");
    form.set(
      "file",
      new File([new Uint8Array([1, 2, 3, 4])], "struk-bayar.png", { type: "image/png" }),
    );
    const req = new Request("http://x/v1/messages", { method: "POST", body: form });

    const result = await executeSendMessage(req, ctx);
    expect(result).toMatchObject({ ok: true, status: 200 });
    expect(putObjectToDefault).toHaveBeenCalledTimes(1);
    const putArg = vi.mocked(putObjectToDefault).mock.calls[0]?.[0];
    expect(putArg?.objectKey).toMatch(/^tenants\/t1\/send\/\d{4}-\d{2}\/[^/]+-struk-bayar\.png$/);
    expect(recordMediaAsset).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: "t1",
        storageId: "sys-r2",
        objectKey: putArg?.objectKey,
        r2Key: putArg?.objectKey,
        sha256: "abc123sha256",
        source: "send",
      }),
    );
    const recArg = vi.mocked(recordMediaAsset).mock.calls[0]?.[0];
    expect(recArg?.id).toBeTruthy();
    expect(putArg?.objectKey).toContain(`/${recArg?.id}-`);
  });
});
