import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { POST } from "./route";
import { GatewayError } from "@/lib/gateway";
import {
  MEDIA_BLOCKED_AI_MESSAGE,
  OCR_NOT_CONFIGURED_MESSAGE,
  OCR_QUOTA_EXCEEDED_MESSAGE,
} from "@/lib/ai/inputGuard";

// ── Mocks ───────────────────────────────────────────────────────────────────
// Mock fn untyped (pola queryD1Mock di health/route.test) — implementasi
// default di-set di beforeEach; per-test bisa di-override.
const mocks: Record<string, any> = {
  gatewayWebhookSecret: vi.fn(),
  gateway: {
    getSession: vi.fn(),
    sendText: vi.fn(),
    getMedia: vi.fn(),
    resolveContactPhone: vi.fn(),
  },
  verifySignature: vi.fn(),
  hmacSha256Hex: vi.fn(),
  query: vi.fn(),
  queryOne: vi.fn(),
  queryD1One: vi.fn(),
  queryD1: vi.fn().mockResolvedValue([]),
  kvGetRaw: vi.fn().mockResolvedValue(undefined),
  kvPutRaw: vi.fn().mockResolvedValue(undefined),
  spendCredit: vi.fn().mockResolvedValue(undefined),
  changesD1: vi.fn(),
  cloneDeviceToD1: vi.fn(),
  getDeviceBySessionId: vi.fn(),
  gatewayRestrictionToJson: vi.fn(),
  getWebhookForTenant: vi.fn(),
  isSafeWebhookUrl: vi.fn(),
  deleteCachedDevice: vi.fn(),
  deleteCachedDeviceList: vi.fn(),
  enqueueDeviceNeonSync: vi.fn(),
  getBotRulesCached: vi.fn(),
  matchBotRule: vi.fn(),
  hasInboundMessageByExternalId: vi.fn().mockResolvedValue(false),
  insertMessageLog: vi.fn(),
  updateMessageDeliveryStatus: vi.fn(),
  isMessageDeliveryStatus: vi.fn(),
  setMessageReactions: vi.fn(),
  mergeMessageReaction: vi.fn(),
  enqueueWebhookDelivery: vi.fn(),
  deliverWebhookOnce: vi.fn(),
  markWebhookDelivery: vi.fn(),
  nextRetryDelayMs: vi.fn(),
  ensureDeviceChannelAccount: vi.fn(),
  resolveOrCreateContact: vi.fn(),
  resolveOrCreateConversation: vi.fn(),
  attachConversationAttribution: vi.fn(),
  assignConversationToTeam: vi.fn(),
  publishRealtimeEvent: vi.fn(),
  checkOcrAccess: vi.fn(),
  isOcrImageMedia: vi.fn(),
  reserveOcrSlot: vi.fn(),
  runOcrPipeline: vi.fn(),
  maybeRunAiAutoReply: vi.fn(),
  getTenantConfig: vi.fn(),
  isTenantTrialExpired: vi.fn(async () => false),
  stopTenantDevicesForExpiredTrial: vi.fn(async () => 0),
};

vi.mock("@/lib/gateway", () => {
  class MockGatewayError extends Error {
    status: number;
    constructor(status: number, message: string) {
      super(message);
      this.name = "GatewayError";
      this.status = status;
    }
  }
  return {
    gatewayWebhookSecret: (...a: unknown[]) => mocks.gatewayWebhookSecret(...a),
    gateway: {
      getSession: (...a: unknown[]) => mocks.gateway.getSession(...a),
      sendText: (...a: unknown[]) => mocks.gateway.sendText(...a),
      getMedia: (...a: unknown[]) => mocks.gateway.getMedia(...a),
      resolveContactPhone: (...a: unknown[]) => mocks.gateway.resolveContactPhone(...a),
    },
    GatewayError: MockGatewayError,
  };
});
vi.mock("@/lib/hmac", () => ({
  hmacSha256Hex: (...a: unknown[]) => mocks.hmacSha256Hex(...a),
  verifySignature: (...a: unknown[]) => mocks.verifySignature(...a),
}));
vi.mock("@/lib/d1", () => ({
  queryD1One: (...a: unknown[]) => mocks.queryD1One(...a),
  queryD1: (...a: unknown[]) => mocks.queryD1(...a),
  changesD1: (...a: unknown[]) => mocks.changesD1(...a),
}));
vi.mock("@/lib/db", () => ({
  query: (...a: unknown[]) => mocks.query(...a),
  queryOne: (...a: unknown[]) => mocks.queryOne(...a),
}));
vi.mock("@/lib/trialEnforcement", () => ({
  isTenantTrialExpired: (...a: unknown[]) => mocks.isTenantTrialExpired(...a),
  stopTenantDevicesForExpiredTrial: (...a: unknown[]) => mocks.stopTenantDevicesForExpiredTrial(...a),
}));
vi.mock("@/lib/devices", () => ({
  cloneDeviceToD1: (...a: unknown[]) => mocks.cloneDeviceToD1(...a),
  getDeviceBySessionId: (...a: unknown[]) => mocks.getDeviceBySessionId(...a),
  gatewayRestrictionToJson: (...a: unknown[]) => mocks.gatewayRestrictionToJson(...a),
}));
vi.mock("@/lib/webhookStore", () => ({
  getWebhookForTenant: (...a: unknown[]) => mocks.getWebhookForTenant(...a),
}));
vi.mock("@/lib/ssrf", () => ({
  isSafeWebhookUrl: (...a: unknown[]) => mocks.isSafeWebhookUrl(...a),
}));
vi.mock("@/lib/deviceCache", () => ({
  deleteCachedDevice: (...a: unknown[]) => mocks.deleteCachedDevice(...a),
  deleteCachedDeviceList: (...a: unknown[]) => mocks.deleteCachedDeviceList(...a),
}));
vi.mock("@/lib/deviceNeonSync", () => ({
  enqueueDeviceNeonSync: (...a: unknown[]) => mocks.enqueueDeviceNeonSync(...a),
}));
vi.mock("@/lib/messageStore", () => ({
  hasInboundMessageByExternalId: (...a: unknown[]) => mocks.hasInboundMessageByExternalId(...a),
  insertMessageLog: (...a: unknown[]) => mocks.insertMessageLog(...a),
  updateMessageDeliveryStatus: (...a: unknown[]) => mocks.updateMessageDeliveryStatus(...a),
  isMessageDeliveryStatus: (s: string) => mocks.isMessageDeliveryStatus(s),
  setMessageReactions: (...a: unknown[]) => mocks.setMessageReactions(...a),
  mergeMessageReaction: (...a: unknown[]) => mocks.mergeMessageReaction(...a),
}));
vi.mock("@/lib/botRules", () => ({
  getBotRulesCached: (...a: unknown[]) => mocks.getBotRulesCached(...a),
  matchBotRule: (...a: unknown[]) => mocks.matchBotRule(...a),
}));
vi.mock("@/lib/inbox/conversationStore", () => ({
  ensureDeviceChannelAccount: (...a: unknown[]) => mocks.ensureDeviceChannelAccount(...a),
  resolveOrCreateContact: (...a: unknown[]) => mocks.resolveOrCreateContact(...a),
  resolveOrCreateConversation: (...a: unknown[]) => mocks.resolveOrCreateConversation(...a),
  attachConversationAttribution: (...a: unknown[]) => mocks.attachConversationAttribution(...a),
  assignConversationToTeam: (...a: unknown[]) => mocks.assignConversationToTeam(...a),
}));
vi.mock("@/lib/webhookDelivery", () => ({
  enqueueWebhookDelivery: (...a: unknown[]) => mocks.enqueueWebhookDelivery(...a),
  deliverWebhookOnce: (...a: unknown[]) => mocks.deliverWebhookOnce(...a),
  markWebhookDelivery: (...a: unknown[]) => mocks.markWebhookDelivery(...a),
  nextRetryDelayMs: (...a: unknown[]) => mocks.nextRetryDelayMs(...a),
  DELIVERY_MAX_ATTEMPTS: 3,
}));
vi.mock("@/lib/realtime/publisher", () => ({
  publishRealtimeEvent: (...a: unknown[]) => mocks.publishRealtimeEvent(...a),
}));
vi.mock("@/lib/cache/kv", () => ({
  kvGetRaw: (...a: unknown[]) => mocks.kvGetRaw(...a),
  kvPutRaw: (...a: unknown[]) => mocks.kvPutRaw(...a),
}));
vi.mock("@/lib/ocr/gate", () => ({
  checkOcrAccess: (...a: unknown[]) => mocks.checkOcrAccess(...a),
  isOcrImageMedia: (...a: unknown[]) => mocks.isOcrImageMedia(...a),
  reserveOcrSlot: (...a: unknown[]) => mocks.reserveOcrSlot(...a),
}));
vi.mock("@/lib/ocr/pipeline", () => ({
  runOcrPipeline: (...a: unknown[]) => mocks.runOcrPipeline(...a),
}));
vi.mock("@/lib/ai/autoResponder", () => ({
  maybeRunAiAutoReply: (...a: unknown[]) => mocks.maybeRunAiAutoReply(...a),
}));
vi.mock("@/lib/tenantConfig", () => ({
  getTenantConfig: (...a: unknown[]) => mocks.getTenantConfig(...a),
}));

// ── Fixtures ────────────────────────────────────────────────────────────────
const deviceRow = {
  id: "dev1",
  tenantId: "t1",
  label: "HP Kasir",
  sessionId: "owa-1",
  webhookId: null,
  status: "ready",
};

const webhookRow = {
  id: "wh1",
  url: "https://client.example.com/hook",
  secret: "s3cret",
  events: ["message.received", "session.status"],
  active: true,
};

const body = JSON.stringify({
  event: "message.received",
  sessionId: "owa-1",
  timestamp: 1723900000000,
  data: { from: "62812@c.us", body: "Halo", type: "chat" },
});

const UUIDV7_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.gatewayWebhookSecret.mockResolvedValue("secret");
  // Default: engine tidak mengenal session tak dikenal (404).
  mocks.gateway.getSession.mockRejectedValue(new GatewayError(404, "Session not found"));
  mocks.gateway.sendText.mockResolvedValue({});
  mocks.verifySignature.mockResolvedValue(true);
  mocks.hmacSha256Hex.mockResolvedValue("sig");
  mocks.query.mockResolvedValue([]);
  mocks.queryD1One.mockResolvedValue(deviceRow);
  mocks.changesD1.mockResolvedValue(undefined);
  mocks.cloneDeviceToD1.mockResolvedValue(undefined);
  mocks.getDeviceBySessionId.mockResolvedValue(undefined);
  mocks.gatewayRestrictionToJson.mockReturnValue(null);
  mocks.getWebhookForTenant.mockResolvedValue(webhookRow);
  mocks.isSafeWebhookUrl.mockReturnValue(true);
  mocks.deleteCachedDevice.mockResolvedValue(undefined);
  mocks.deleteCachedDeviceList.mockResolvedValue(undefined);
  mocks.enqueueDeviceNeonSync.mockResolvedValue(undefined);
  mocks.getBotRulesCached.mockResolvedValue([]);
  mocks.matchBotRule.mockReturnValue(null);
  mocks.insertMessageLog.mockResolvedValue(undefined);
  mocks.updateMessageDeliveryStatus.mockResolvedValue(true);
  mocks.isMessageDeliveryStatus.mockImplementation(
    (s: string) => s === "delivered" || s === "read" || s === "failed",
  );
  mocks.setMessageReactions.mockResolvedValue(true);
  mocks.mergeMessageReaction.mockResolvedValue(true);
  mocks.enqueueWebhookDelivery.mockResolvedValue("del-1");
  mocks.deliverWebhookOnce.mockResolvedValue({ ok: true, status: 200 });
  mocks.markWebhookDelivery.mockResolvedValue(undefined);
  mocks.nextRetryDelayMs.mockReturnValue(30_000);
  mocks.ensureDeviceChannelAccount.mockResolvedValue({
    id: "ca-1",
    tenantId: "t1",
    type: "whatsapp_baileys",
    externalId: "owa-1",
    configJson: "{}",
  });
  mocks.resolveOrCreateContact.mockResolvedValue({ id: "c-1", name: null });
  mocks.resolveOrCreateConversation.mockResolvedValue({
    id: "conv-1",
    tenantId: "t1",
    channelAccountId: "ca-1",
    contactId: "c-1",
    externalThreadId: "62812@c.us",
    status: "open",
    assignedAgentId: null,
    botPaused: false,
  });
  mocks.attachConversationAttribution.mockResolvedValue(true);
  mocks.assignConversationToTeam.mockResolvedValue(null);
  mocks.publishRealtimeEvent.mockResolvedValue({ ok: true, skipped: false });
  mocks.checkOcrAccess.mockResolvedValue({ allowed: false, reason: "addon_required" });
  mocks.isOcrImageMedia.mockImplementation(
    ({ type, mimetype }: { type?: string | null; mimetype?: string | null }) =>
      type?.toLowerCase() === "image" || mimetype?.toLowerCase().startsWith("image/") === true,
  );
  mocks.reserveOcrSlot.mockResolvedValue({ allowed: true, reason: "ok" });
});

afterEach(() => vi.restoreAllMocks());

function post(headers: Record<string, string> = {}, raw = body): Promise<Response> {
  return POST(
    new Request("http://x/api/webhooks/gateway", {
      method: "POST",
      headers: { "content-type": "application/json", "x-openwa-signature": "sha256=abc", ...headers },
      body: raw,
    }),
  );
}

// ── Tests ───────────────────────────────────────────────────────────────────
describe("POST /api/webhooks/gateway — X-Request-Id", () => {
  it("echo X-Request-Id masuk di header respons", async () => {
    const res = await post({ "x-request-id": "req-web-1" });
    expect(res.status).toBe(200);
    expect(res.headers.get("x-request-id")).toBe("req-web-1");
  });

  it("tanpa header → generate uuidv7 & echo di respons", async () => {
    const res = await post();
    expect(res.headers.get("x-request-id")).toMatch(UUIDV7_RE);
  });

  it("signature invalid → 401 + X-Request-Id tetap ada (tracing)", async () => {
    mocks.verifySignature.mockResolvedValueOnce(false);
    const res = await post({ "x-request-id": "req-bad-sig" });
    expect(res.status).toBe(401);
    expect(res.headers.get("x-request-id")).toBe("req-bad-sig");
    // Tidak ada lookup DB sebelum signature valid.
    expect(mocks.queryD1One).not.toHaveBeenCalled();
  });

  it("body bukan JSON → 400 + X-Request-Id", async () => {
    const res = await post({ "x-request-id": "req-bad-json" }, "not-json");
    expect(res.status).toBe(400);
    expect(res.headers.get("x-request-id")).toBe("req-bad-json");
  });
});

describe("POST /api/webhooks/gateway — alur outbox + structured logging", () => {
  it("sukses: enqueue outbox → deliver sekali → mark delivered, log info", async () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});

    const res = await post({ "x-request-id": "req-web-ok" });
    expect(res.status).toBe(200);

    expect(mocks.enqueueWebhookDelivery).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: "t1", webhookId: "wh1", event: "message.received", url: "https://client.example.com/hook" }),
    );
    expect(mocks.deliverWebhookOnce).toHaveBeenCalledWith(
      "https://client.example.com/hook",
      expect.any(String),
      "sha256=sig",
      "message.received",
    );
    expect(mocks.markWebhookDelivery).toHaveBeenCalledWith("del-1", expect.objectContaining({ status: "delivered" }));
    // Pesan masuk tanpa status dari engine tetap tercatat sebagai "received".
    expect(mocks.insertMessageLog).toHaveBeenCalledWith(
      expect.objectContaining({ direction: "incoming", status: "received" }),
    );

    // Structured log: enqueued + delivered, requestId konsisten.
    const lines = spy.mock.calls.map((c) => JSON.parse(c[0] as string));
    const enqueued = lines.find((l) => l.event === "webhook_enqueued");
    const delivered = lines.find((l) => l.event === "webhook_delivered");
    expect(enqueued).toMatchObject({ requestId: "req-web-ok", tenantId: "t1", gatewayEvent: "message.received", deliveryId: "del-1" });
    expect(delivered).toMatchObject({ requestId: "req-web-ok", gatewayEvent: "message.received", status: 200 });
  });

  it("tenant trial habis → skip semua pemrosesan dan hentikan device", async () => {
    mocks.isTenantTrialExpired.mockResolvedValueOnce(true);
    const res = await post({ "x-request-id": "req-trial" });
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean; skipped: string };
    expect(json).toEqual({ ok: true, skipped: "trial expired" });
    expect(mocks.insertMessageLog).not.toHaveBeenCalled();
    expect(mocks.gateway.sendText).not.toHaveBeenCalled();
    expect(mocks.stopTenantDevicesForExpiredTrial).toHaveBeenCalledWith("t1");
  });

  it("auto-reply cocok → balasan bot tercatat sebagai pesan keluar di riwayat", async () => {
    mocks.getBotRulesCached.mockResolvedValueOnce([
      { id: "r1", tenantId: "t1", name: "Sapa", keyword: "halo", matchType: "contains", response: "Halo juga!", isActive: true },
    ]);
    mocks.matchBotRule.mockReturnValueOnce({ id: "r1", name: "Sapa", response: "Halo juga!" });
    mocks.gateway.sendText.mockResolvedValueOnce({ messageId: "bot-msg-1", status: "sent" });

    const botBody = JSON.stringify({
      event: "message.received",
      sessionId: "owa-1",
      data: { from: "62812@c.us", chatId: "62812@c.us", body: "Halo", type: "chat" },
    });
    const res = await post({ "x-request-id": "req-bot" }, botBody);
    expect(res.status).toBe(200);

    expect(mocks.gateway.sendText).toHaveBeenCalledWith("owa-1", "62812@c.us", "Halo juga!");
    expect(mocks.insertMessageLog).toHaveBeenCalledWith(
      expect.objectContaining({
        direction: "outgoing",
        chatId: "62812@c.us",
        body: "Halo juga!",
        status: "sent",
        messageId: "bot-msg-1",
      }),
    );
  });

  it("keyword routing cocok (assign_team) → percakapan dialihkan ke tim tanpa balasan teks", async () => {
    mocks.getBotRulesCached.mockResolvedValueOnce([
      { id: "r2", tenantId: "t1", name: "Komplain", keyword: "komplain", matchType: "contains", response: "Baik, kami hubungkan ke tim.", action: "assign_team", teamId: "team-1", isActive: true },
    ]);
    mocks.matchBotRule.mockReturnValueOnce({
      id: "r2",
      name: "Komplain",
      response: "",
      action: "assign_team",
      teamId: "team-1",
    });
    mocks.assignConversationToTeam.mockResolvedValueOnce({ teamId: "team-1", assignedAgentId: "u-agent" });

    const routeBody = JSON.stringify({
      event: "message.received",
      sessionId: "owa-1",
      data: { from: "62812@c.us", chatId: "62812@c.us", body: "saya mau komplain", type: "chat" },
    });
    const res = await post({ "x-request-id": "req-kw-route" }, routeBody);
    expect(res.status).toBe(200);
    expect(mocks.assignConversationToTeam).toHaveBeenCalledWith({
      tenantId: "t1",
      conversationId: "conv-1",
      channelAccountId: "ca-1",
      teamId: "team-1",
    });
    expect(mocks.gateway.sendText).not.toHaveBeenCalled();
  });

  it("atribusi CTWA dari metadata.adReferral disimpan ke percakapan", async () => {
    const ctwaBody = JSON.stringify({
      event: "message.received",
      sessionId: "owa-1",
      data: {
        from: "62812@c.us",
        chatId: "62812@c.us",
        body: "Halo",
        type: "chat",
        metadata: { adReferral: { sourceId: "ad-1", headline: "Promo Akhir Tahun", clickId: "click-1" } },
      },
    });
    const res = await post({ "x-request-id": "req-ctwa" }, ctwaBody);
    expect(res.status).toBe(200);
    expect(mocks.attachConversationAttribution).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: "t1",
        conversationId: "conv-1",
        attribution: expect.objectContaining({ source: "ctwa", label: "Promo Akhir Tahun" }),
      }),
    );
  });

  it("delivery gagal → outbox pending + nextAttemptAt backoff, log error, tetap 200", async () => {
    mocks.deliverWebhookOnce.mockResolvedValueOnce({ ok: false, status: 500, error: "boom" });
    mocks.nextRetryDelayMs.mockReturnValueOnce(30_000);
    const err = vi.spyOn(console, "error").mockImplementation(() => {});

    const res = await post({ "x-request-id": "req-web-fail" });
    expect(res.status).toBe(200);

    expect(mocks.markWebhookDelivery).toHaveBeenCalledWith(
      "del-1",
      expect.objectContaining({ status: "pending", attempts: 1, nextAttemptAt: expect.any(Date) }),
    );
    const lines = err.mock.calls.map((c) => JSON.parse(c[0] as string));
    const failed = lines.find((l) => l.event === "webhook_delivery_failed");
    expect(failed).toMatchObject({ requestId: "req-web-fail", status: 500 });
  });

  it("session tak dikenal & tidak ada di engine → 200 skipped + log WARN (bukan error)", async () => {
    mocks.queryD1One.mockResolvedValueOnce(undefined);
    mocks.getDeviceBySessionId.mockResolvedValueOnce(undefined);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const err = vi.spyOn(console, "error").mockImplementation(() => {});

    const res = await post({ "x-request-id": "req-unknown" });
    expect(res.status).toBe(200);
    expect(mocks.enqueueWebhookDelivery).not.toHaveBeenCalled();

    const lines = warn.mock.calls.map((c) => JSON.parse(c[0] as string));
    expect(
      lines.some(
        (l) => l.event === "webhook_unknown_session" && l.requestId === "req-unknown" && l.detail.includes("stale/asing"),
      ),
    ).toBe(true);
    // Tidak lagi mengotori hitungan error di Observability.
    const errLines = err.mock.calls.map((c) => JSON.parse(c[0] as string));
    expect(errLines.some((l) => l.event === "webhook_unknown_session")).toBe(false);
  });

  it("session tak dikenal TAPI masih hidup di engine → log ERROR (device hilang dari DB)", async () => {
    mocks.queryD1One.mockResolvedValueOnce(undefined);
    mocks.getDeviceBySessionId.mockResolvedValueOnce(undefined);
    mocks.gateway.getSession.mockResolvedValueOnce({ id: "owa-1", status: "ready" });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});

    const res = await post({ "x-request-id": "req-unknown-2" });
    expect(res.status).toBe(200);
    expect(mocks.gateway.getSession).toHaveBeenCalledWith("owa-1");

    const lines = err.mock.calls.map((c) => JSON.parse(c[0] as string));
    expect(
      lines.some(
        (l) => l.event === "webhook_unknown_session" && l.requestId === "req-unknown-2" && l.detail.includes("tidak ada di DB"),
      ),
    ).toBe(true);
  });

  it("verifikasi engine gagal (bukan 404) → tetap WARN agar gangguan engine bukan error", async () => {
    mocks.queryD1One.mockResolvedValueOnce(undefined);
    mocks.getDeviceBySessionId.mockResolvedValueOnce(undefined);
    mocks.gateway.getSession.mockRejectedValueOnce(new Error("engine timeout"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    const res = await post({ "x-request-id": "req-unknown-3" });
    expect(res.status).toBe(200);

    const lines = warn.mock.calls.map((c) => JSON.parse(c[0] as string));
    expect(lines.some((l) => l.event === "webhook_unknown_session" && l.requestId === "req-unknown-3")).toBe(true);
  });

  it("tenant tanpa webhook aktif → 200 skipped + log info, tanpa enqueue", async () => {
    mocks.getWebhookForTenant.mockResolvedValueOnce(null);
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});

    const res = await post({ "x-request-id": "req-skip" });
    expect(res.status).toBe(200);
    expect(mocks.enqueueWebhookDelivery).not.toHaveBeenCalled();

    const lines = spy.mock.calls.map((c) => JSON.parse(c[0] as string));
    const skipped = lines.find((l) => l.event === "webhook_skipped");
    expect(skipped).toMatchObject({ requestId: "req-skip", reason: "no webhook configured" });
  });

  it("enqueue outbox gagal → 500 + log error webhook_enqueue_failed", async () => {
    mocks.enqueueWebhookDelivery.mockRejectedValueOnce(new Error("Neon down"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});

    const res = await post({ "x-request-id": "req-enq-fail" });
    expect(res.status).toBe(500);

    const lines = err.mock.calls.map((c) => JSON.parse(c[0] as string));
    expect(lines.some((l) => l.event === "webhook_enqueue_failed" && l.requestId === "req-enq-fail")).toBe(true);
  });

  it("signature invalid → log warn webhook_signature_invalid", async () => {
    mocks.verifySignature.mockResolvedValueOnce(false);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    await post({ "x-request-id": "req-sig" });

    const lines = warn.mock.calls.map((c) => JSON.parse(c[0] as string));
    const ev = lines.find((l) => l.event === "webhook_signature_invalid");
    expect(ev).toMatchObject({ requestId: "req-sig" });
  });
});

describe("POST /api/webhooks/gateway — smart filters", () => {
  it("filter tidak cocok → 200 skipped, tanpa enqueue", async () => {
    mocks.getWebhookForTenant.mockResolvedValueOnce({
      ...webhookRow,
      filters: { conditions: [{ field: "body", operator: "contains", value: "rahasia" }] },
    });
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});

    const res = await post({ "x-request-id": "req-filter" }); // body = "Halo"
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.skipped).toBe("filtered");
    expect(mocks.enqueueWebhookDelivery).not.toHaveBeenCalled();

    const lines = spy.mock.calls.map((c) => JSON.parse(c[0] as string));
    expect(lines.some((l) => l.event === "webhook_skipped" && l.reason === "filtered by smart filters")).toBe(true);
  });

  it("filter cocok → event tetap diteruskan", async () => {
    mocks.getWebhookForTenant.mockResolvedValueOnce({
      ...webhookRow,
      filters: { conditions: [{ field: "sender", operator: "is", value: ["62812"] }] },
    });
    const res = await post({ "x-request-id": "req-filter-ok" }); // from = 62812@c.us
    expect(res.status).toBe(200);
    expect(mocks.enqueueWebhookDelivery).toHaveBeenCalled();
  });

  it("message.edited diteruskan & dikenai filter (event konten)", async () => {
    mocks.getWebhookForTenant.mockResolvedValueOnce({
      ...webhookRow,
      events: [...webhookRow.events, "message.edited"],
      filters: { conditions: [{ field: "type", operator: "is", value: ["text"] }] },
    });
    const raw = JSON.stringify({
      event: "message.edited",
      sessionId: "owa-1",
      timestamp: 1723900000000,
      data: { from: "62812@c.us", body: "Halo (diedit)", type: "text" },
    });
    const res = await post({ "x-request-id": "req-edited" }, raw);
    expect(res.status).toBe(200);
    expect(mocks.enqueueWebhookDelivery).toHaveBeenCalledWith(
      expect.objectContaining({ event: "message.edited" }),
    );
  });
});

describe("POST /api/webhooks/gateway — message.reaction (reaksi pesan)", () => {
  it("snapshot reactions → setMessageReactions dengan map lengkap", async () => {
    const raw = JSON.stringify({
      event: "message.reaction",
      sessionId: "owa-1",
      timestamp: 1723900000000,
      data: {
        messageId: "m-react-1",
        senderId: "62813@c.us",
        reaction: "❤️",
        reactions: { "62812@c.us": "👍", "62813@c.us": "❤️" },
      },
    });
    await post({ "x-request-id": "req-react" }, raw);
    expect(mocks.setMessageReactions).toHaveBeenCalledWith("t1", "m-react-1", {
      "62812@c.us": "👍",
      "62813@c.us": "❤️",
    });
    expect(mocks.mergeMessageReaction).not.toHaveBeenCalled();
  });

  it("tanpa snapshot → mergeMessageReaction satu sender", async () => {
    const raw = JSON.stringify({
      event: "message.reaction",
      sessionId: "owa-1",
      timestamp: 1723900000000,
      data: { messageId: "m-react-2", senderId: "62813@c.us", reaction: "👍" },
    });
    await post({ "x-request-id": "req-react2" }, raw);
    expect(mocks.mergeMessageReaction).toHaveBeenCalledWith("t1", "m-react-2", "62813@c.us", "👍");
    expect(mocks.setMessageReactions).not.toHaveBeenCalled();
  });

  it("tanpa messageId → tidak memanggil update reaksi", async () => {
    const raw = JSON.stringify({
      event: "message.reaction",
      sessionId: "owa-1",
      timestamp: 1723900000000,
      data: { senderId: "62813@c.us", reaction: "👍" },
    });
    await post({ "x-request-id": "req-react3" }, raw);
    expect(mocks.setMessageReactions).not.toHaveBeenCalled();
    expect(mocks.mergeMessageReaction).not.toHaveBeenCalled();
  });
});

describe("POST /api/webhooks/gateway — session.restriction (pembatasan akun)", () => {
  it("menulis restriction ke D1, antrean Neon KV & invalidasi cache", async () => {
    mocks.gatewayRestrictionToJson.mockReturnValueOnce('{"kind":"tos_block","code":"blocked","expiresAt":null}');
    const raw = JSON.stringify({
      event: "session.restriction",
      sessionId: "owa-1",
      timestamp: 1723900000000,
      data: { kind: "tos_block", code: "blocked", expiresAt: null },
    });
    const res = await post({ "x-request-id": "req-restrict" }, raw);
    expect(res.status).toBe(200);
    expect(mocks.gatewayRestrictionToJson).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "tos_block" }),
    );
    expect(mocks.changesD1).toHaveBeenCalledWith(
      expect.stringContaining("restriction = ?"),
      ['{"kind":"tos_block","code":"blocked","expiresAt":null}', expect.any(String), "dev1"],
    );
    expect(mocks.enqueueDeviceNeonSync).toHaveBeenCalledWith(
      "dev1",
      expect.objectContaining({
        restriction: '{"kind":"tos_block","code":"blocked","expiresAt":null}',
      }),
    );
    expect(mocks.deleteCachedDevice).toHaveBeenCalledWith("t1", "dev1");
    expect(mocks.deleteCachedDeviceList).toHaveBeenCalledWith("t1");
  });

  it("restriction dicabut (json null) → tetap menulis & tetap 200", async () => {
    mocks.gatewayRestrictionToJson.mockReturnValueOnce(null);
    const raw = JSON.stringify({
      event: "session.restriction",
      sessionId: "owa-1",
      timestamp: 1723900000000,
      data: null,
    });
    const res = await post({ "x-request-id": "req-unrestrict" }, raw);
    expect(res.status).toBe(200);
    expect(mocks.changesD1).toHaveBeenCalledWith(
      expect.stringContaining("restriction = ?"),
      [null, expect.any(String), "dev1"],
    );
    expect(mocks.enqueueDeviceNeonSync).toHaveBeenCalledWith(
      "dev1",
      expect.objectContaining({ restriction: null }),
    );
  });

  it("gagal tulis D1 → best-effort (tetap 200, tanpa melempar)", async () => {
    mocks.gatewayRestrictionToJson.mockReturnValueOnce('{"kind":"proxy_block","code":"","expiresAt":null}');
    mocks.changesD1.mockRejectedValueOnce(new Error("D1 down"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const raw = JSON.stringify({
      event: "session.restriction",
      sessionId: "owa-1",
      timestamp: 1723900000000,
      data: { kind: "proxy_block", code: "", expiresAt: null },
    });
    const res = await post({ "x-request-id": "req-restrict-fail" }, raw);
    expect(res.status).toBe(200);
    const lines = err.mock.calls.map((c) => JSON.parse(c[0] as string));
    expect(lines.some((l) => l.event === "webhook_restriction_update_failed")).toBe(true);
  });
});

describe("POST /api/webhooks/gateway — message.ack / message.failed (status kirim)", () => {
  function ackBody(event: string, status: string, messageId = "m-abc123") {
    const ack = status === "failed" ? -1 : status === "read" ? 3 : 2;
    return JSON.stringify({
      event,
      sessionId: "owa-1",
      timestamp: 1723900000000,
      data: { id: messageId, messageId, status, ack },
    });
  }

  it("message.ack delivered → majukan status riwayat, tetap 200", async () => {
    const res = await post({ "x-request-id": "req-ack" }, ackBody("message.ack", "delivered"));
    expect(res.status).toBe(200);
    expect(mocks.updateMessageDeliveryStatus).toHaveBeenCalledWith("t1", "m-abc123", "delivered");
  });

  it("message.failed → majukan status failed", async () => {
    await post({ "x-request-id": "req-failed" }, ackBody("message.failed", "failed"));
    expect(mocks.updateMessageDeliveryStatus).toHaveBeenCalledWith("t1", "m-abc123", "failed");
  });

  it("status sent/pending dari ack tidak memanggil update (no-op)", async () => {
    await post({ "x-request-id": "req-sent" }, ackBody("message.ack", "sent"));
    expect(mocks.updateMessageDeliveryStatus).not.toHaveBeenCalled();
  });

  it("tanpa messageId → tidak memanggil update", async () => {
    const body = JSON.stringify({
      event: "message.ack",
      sessionId: "owa-1",
      timestamp: 1723900000000,
      data: { status: "read", ack: 3 },
    });
    await post({ "x-request-id": "req-noid" }, body);
    expect(mocks.updateMessageDeliveryStatus).not.toHaveBeenCalled();
  });
});

describe("POST /api/webhooks/gateway — omnichannel conversation linking", () => {
  it("mengaitkan pesan masuk ke conversationId & channelAccountId", async () => {
    const msgBody = JSON.stringify({
      event: "message.received",
      sessionId: "owa-1",
      data: { id: "wamid-1", from: "62812@c.us", chatId: "62812@c.us", body: "Halo", type: "chat" },
    });
    const res = await post({ "x-request-id": "req-conv-1" }, msgBody);
    expect(res.status).toBe(200);
    expect(mocks.insertMessageLog).toHaveBeenCalledWith(
      expect.objectContaining({
        conversationId: "conv-1",
        channelAccountId: "ca-1",
        senderType: "contact",
        externalMessageId: "wamid-1",
      }),
    );
  });

  it("gambar masuk → realtime message.created membawa id lokal, messageId, dan mimetype (agar media inbox bisa dirender)", async () => {
    mocks.insertMessageLog.mockResolvedValueOnce("ml-local-img-1");
    const msgBody = JSON.stringify({
      event: "message.received",
      sessionId: "owa-1",
      data: {
        id: "wamid-img-1",
        from: "62812@c.us",
        chatId: "62812@c.us",
        type: "image",
        media: { mimetype: "image/jpeg", filename: "foto.jpg" },
      },
    });
    const res = await post({ "x-request-id": "req-img-1" }, msgBody);
    expect(res.status).toBe(200);
    expect(mocks.publishRealtimeEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: "t1",
        type: "message.created",
        payload: expect.objectContaining({
          id: "ml-local-img-1",
          messageId: "wamid-img-1",
          conversationId: "conv-1",
          type: "image",
          mimetype: "image/jpeg",
          direction: "incoming",
          senderType: "contact",
        }),
      }),
    );
  });

  it("conv.botPaused = true → BotRule tidak dijalankan", async () => {
    mocks.resolveOrCreateConversation.mockResolvedValueOnce({
      id: "conv-1",
      tenantId: "t1",
      channelAccountId: "ca-1",
      contactId: "c-1",
      externalThreadId: "62812@c.us",
      status: "open",
      assignedAgentId: "u-agent",
      botPaused: true,
    });
    mocks.getBotRulesCached.mockResolvedValueOnce([
      { id: "r1", tenantId: "t1", name: "Sapa", keyword: "halo", matchType: "contains", response: "Halo!", isActive: true },
    ]);
    mocks.matchBotRule.mockReturnValueOnce({ id: "r1", name: "Sapa", response: "Halo!" });

    const msgBody = JSON.stringify({
      event: "message.received",
      sessionId: "owa-1",
      data: { from: "62812@c.us", chatId: "62812@c.us", body: "Halo", type: "chat" },
    });
    const res = await post({ "x-request-id": "req-bot-paused" }, msgBody);
    expect(res.status).toBe(200);
    expect(mocks.getBotRulesCached).not.toHaveBeenCalled();
    expect(mocks.gateway.sendText).not.toHaveBeenCalled();
  });

  it("conversation resolution error → best-effort, webhook tetap 200 dan insertMessageLog tetap jalan", async () => {
    mocks.ensureDeviceChannelAccount.mockRejectedValueOnce(new Error("db hiccup"));
    vi.spyOn(console, "warn").mockImplementation(() => {});

    const msgBody = JSON.stringify({
      event: "message.received",
      sessionId: "owa-1",
      data: { from: "62812@c.us", chatId: "62812@c.us", body: "Halo", type: "chat" },
    });
    const res = await post({ "x-request-id": "req-conv-err" }, msgBody);
    expect(res.status).toBe(200);
    expect(mocks.insertMessageLog).toHaveBeenCalledWith(
      expect.objectContaining({
        direction: "incoming",
        conversationId: null,
        channelAccountId: null,
      }),
    );
  });

  it("duplicate externalMessageId → skip insertMessageLog dan balas 200 skipped duplicate", async () => {
    mocks.hasInboundMessageByExternalId.mockResolvedValueOnce(true);

    const msgBody = JSON.stringify({
      event: "message.received",
      sessionId: "owa-1",
      data: { id: "wamid-dup-1", from: "62812@c.us", chatId: "62812@c.us", body: "Halo", type: "chat" },
    });
    const res = await post({ "x-request-id": "req-dup-1" }, msgBody);
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ ok: true, skipped: "duplicate" });
    expect(mocks.insertMessageLog).not.toHaveBeenCalled();
  });

  it("message.received dari @lid → resolve nomor via gateway + cache KV, thread tetap @lid", async () => {
    mocks.gateway.resolveContactPhone.mockResolvedValueOnce({
      contactId: "157514385604839@lid",
      phone: "6282221692309",
    });
    const msgBody = JSON.stringify({
      event: "message.received",
      sessionId: "owa-1",
      data: {
        id: "wamid-lid-1",
        from: "157514385604839@lid",
        chatId: "157514385604839@lid",
        pushName: "raa",
        body: "Halo",
        type: "chat",
      },
    });
    const res = await post({ "x-request-id": "req-lid-1" }, msgBody);
    expect(res.status).toBe(200);
    expect(mocks.gateway.resolveContactPhone).toHaveBeenCalledWith("owa-1", "157514385604839@lid");
    expect(mocks.kvPutRaw).toHaveBeenCalledWith(
      "lid:pn:owa-1:157514385604839@lid",
      "6282221692309@c.us",
      30 * 86400,
    );
    expect(mocks.resolveOrCreateContact).toHaveBeenCalledWith(
      expect.objectContaining({
        externalUserId: "157514385604839@lid",
        chatId: "6282221692309@c.us",
        name: "raa",
      }),
    );
    expect(mocks.resolveOrCreateConversation).toHaveBeenCalledWith(
      expect.objectContaining({
        externalThreadId: "157514385604839@lid",
      }),
    );
  });

  it("message.received dari @lid dengan remoteJidAlt → pakai nomor payload tanpa panggil gateway", async () => {
    const msgBody = JSON.stringify({
      event: "message.received",
      sessionId: "owa-1",
      data: {
        id: "wamid-lid-alt-1",
        from: "157514385604839@lid",
        chatId: "157514385604839@lid",
        remoteJidAlt: "6282221692309@s.whatsapp.net",
        body: "Halo",
        type: "chat",
      },
    });
    const res = await post({ "x-request-id": "req-lid-alt-1" }, msgBody);
    expect(res.status).toBe(200);
    expect(mocks.gateway.resolveContactPhone).not.toHaveBeenCalled();
    expect(mocks.resolveOrCreateContact).toHaveBeenCalledWith(
      expect.objectContaining({
        externalUserId: "157514385604839@lid",
        chatId: "6282221692309@c.us",
      }),
    );
  });
});

describe("POST /api/webhooks/gateway — OCR pipeline on unassigned media", () => {
  it("incoming image when pipeline returns denied (addon_required) → sends MEDIA_BLOCKED_AI_MESSAGE", async () => {
    mocks.runOcrPipeline.mockResolvedValueOnce({
      handled: false,
      status: "denied",
      tier: null,
      reason: "addon_required",
      internalNote: "",
      replyText: null,
      replyMode: null,
      shouldPassToAi: false,
      needsOperatorAttention: true,
    });
    const imgBody = JSON.stringify({
      event: "message.received",
      sessionId: "owa-1",
      data: {
        id: "wamid-ocr-1",
        from: "62812@c.us",
        chatId: "62812@c.us",
        type: "image",
        media: { mimetype: "image/jpeg" },
      },
    });
    const res = await post({ "x-request-id": "req-ocr-blocked" }, imgBody);
    expect(res.status).toBe(200);
    expect(mocks.runOcrPipeline).toHaveBeenCalledTimes(1);
    expect(mocks.gateway.sendText).toHaveBeenCalledWith("owa-1", "62812@c.us", MEDIA_BLOCKED_AI_MESSAGE);
    expect(mocks.reserveOcrSlot).not.toHaveBeenCalled();
  });

  it("incoming image when pipeline returns denied (quota_exceeded) → sends OCR_QUOTA_EXCEEDED_MESSAGE", async () => {
    mocks.runOcrPipeline.mockResolvedValueOnce({
      handled: false,
      status: "denied",
      tier: "basic",
      reason: "quota_exceeded",
      internalNote: "",
      replyText: null,
      replyMode: null,
      shouldPassToAi: false,
      needsOperatorAttention: true,
    });
    const imgBody = JSON.stringify({
      event: "message.received",
      sessionId: "owa-1",
      data: {
        id: "wamid-ocr-2",
        from: "62812@c.us",
        chatId: "62812@c.us",
        type: "image",
        media: { mimetype: "image/png" },
      },
    });
    const res = await post({ "x-request-id": "req-ocr-quota" }, imgBody);
    expect(res.status).toBe(200);
    expect(mocks.gateway.sendText).toHaveBeenCalledWith("owa-1", "62812@c.us", OCR_QUOTA_EXCEEDED_MESSAGE);
  });

  it("incoming image when pipeline returns not_configured → sends OCR_NOT_CONFIGURED_MESSAGE", async () => {
    mocks.runOcrPipeline.mockResolvedValueOnce({
      handled: false,
      status: "not_configured",
      tier: "basic",
      internalNote: "",
      replyText: OCR_NOT_CONFIGURED_MESSAGE,
      replyMode: null,
      shouldPassToAi: false,
      needsOperatorAttention: true,
    });
    const imgBody = JSON.stringify({
      event: "message.received",
      sessionId: "owa-1",
      data: {
        id: "wamid-ocr-nc",
        from: "62812@c.us",
        chatId: "62812@c.us",
        type: "image",
        media: { mimetype: "image/jpeg" },
      },
    });
    const res = await post({ "x-request-id": "req-ocr-nc" }, imgBody);
    expect(res.status).toBe(200);
    expect(mocks.gateway.sendText).toHaveBeenCalledWith("owa-1", "62812@c.us", OCR_NOT_CONFIGURED_MESSAGE);
  });

  it("incoming image when pipeline returns unsupported_media → sends MEDIA_BLOCKED_AI_MESSAGE", async () => {
    mocks.runOcrPipeline.mockResolvedValueOnce({
      handled: false,
      status: "unsupported_media",
      tier: "basic",
      internalNote: "",
      replyText: null,
      replyMode: null,
      shouldPassToAi: false,
      needsOperatorAttention: true,
    });
    const imgBody = JSON.stringify({
      event: "message.received",
      sessionId: "owa-1",
      data: {
        id: "wamid-ocr-bad",
        from: "62812@c.us",
        chatId: "62812@c.us",
        type: "image",
        media: { mimetype: "image/jpeg" },
      },
    });
    const res = await post({ "x-request-id": "req-ocr-bad" }, imgBody);
    expect(res.status).toBe(200);
    expect(mocks.gateway.sendText).toHaveBeenCalledWith("owa-1", "62812@c.us", MEDIA_BLOCKED_AI_MESSAGE);
  });

  it("incoming image when pipeline returns valid → saves internalNote & sends replyText", async () => {
    mocks.runOcrPipeline.mockResolvedValueOnce({
      handled: true,
      status: "valid",
      tier: "smart",
      internalNote: "[OCR] status=valid ref=INV-001",
      replyText: "Terima kasih, bukti transfer valid.",
      replyMode: "template",
      shouldPassToAi: false,
      needsOperatorAttention: false,
    });
    const imgBody = JSON.stringify({
      event: "message.received",
      sessionId: "owa-1",
      data: {
        id: "wamid-ocr-3",
        from: "62812@c.us",
        chatId: "62812@c.us",
        type: "image",
        media: { mimetype: "image/jpeg" },
      },
    });
    const res = await post({ "x-request-id": "req-ocr-ok" }, imgBody);
    expect(res.status).toBe(200);
    expect(mocks.insertMessageLog).toHaveBeenCalledWith(
      expect.objectContaining({
        body: "[OCR] status=valid ref=INV-001",
        isInternalNote: true,
        senderType: "system",
      }),
    );
    expect(mocks.gateway.sendText).toHaveBeenCalledWith("owa-1", "62812@c.us", "Terima kasih, bukti transfer valid.");
  });

  it("incoming image when pipeline returns hybrid valid & AI addon active → calls maybeRunAiAutoReply", async () => {
    mocks.getTenantConfig.mockResolvedValueOnce({ addons: { aiChatAssistant: true } });
    mocks.maybeRunAiAutoReply.mockResolvedValueOnce({ handled: true });
    mocks.runOcrPipeline.mockResolvedValueOnce({
      handled: true,
      status: "valid",
      tier: "smart",
      internalNote: "[OCR] status=valid",
      replyText: "Fallback template",
      replyMode: "hybrid",
      shouldPassToAi: true,
      aiContextSummary: "[HASIL OCR: valid]",
      needsOperatorAttention: false,
    });
    const imgBody = JSON.stringify({
      event: "message.received",
      sessionId: "owa-1",
      data: {
        id: "wamid-ocr-hyb",
        from: "62812@c.us",
        chatId: "62812@c.us",
        type: "image",
        body: "cek ya kak",
        media: { mimetype: "image/jpeg" },
      },
    });
    const res = await post({ "x-request-id": "req-ocr-hyb" }, imgBody);
    expect(res.status).toBe(200);
    expect(mocks.maybeRunAiAutoReply).toHaveBeenCalledTimes(1);
    expect(mocks.gateway.sendText).not.toHaveBeenCalledWith("owa-1", "62812@c.us", "Fallback template");
  });

  it("incoming video → sends MEDIA_BLOCKED_AI_MESSAGE without calling runOcrPipeline", async () => {
    const vidBody = JSON.stringify({
      event: "message.received",
      sessionId: "owa-1",
      data: {
        id: "wamid-vid-1",
        from: "62812@c.us",
        chatId: "62812@c.us",
        type: "video",
        media: { mimetype: "video/mp4" },
      },
    });
    const res = await post({ "x-request-id": "req-vid-blocked" }, vidBody);
    expect(res.status).toBe(200);
    expect(mocks.runOcrPipeline).not.toHaveBeenCalled();
    expect(mocks.gateway.sendText).toHaveBeenCalledWith("owa-1", "62812@c.us", MEDIA_BLOCKED_AI_MESSAGE);
    expect(mocks.reserveOcrSlot).not.toHaveBeenCalled();
  });
});
