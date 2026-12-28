import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEMO_PLAN_ID } from "@/lib/demoTrial";
import {
  checkOcrAccess,
  isOcrImageMedia,
  releaseOcrSlot,
  reserveOcrSlot,
  resolveTenantOcrEntitlement,
} from "./gate";

const mocks = {
  getTenantConfig: vi.fn(),
  getTenantActivation: vi.fn(),
  countRawAiRepliesToday: vi.fn(),
  queryOne: vi.fn(),
};

vi.mock("@/lib/tenantConfig", () => ({
  getTenantConfig: (...args: unknown[]) => mocks.getTenantConfig(...args),
}));
vi.mock("@/lib/tenantGate", () => ({
  getTenantActivation: (...args: unknown[]) => mocks.getTenantActivation(...args),
}));
vi.mock("@/lib/quota", () => ({
  countRawAiRepliesToday: (...args: unknown[]) => mocks.countRawAiRepliesToday(...args),
}));
vi.mock("@/lib/db", () => ({
  queryOne: (...args: unknown[]) => mocks.queryOne(...args),
}));

const FIXED_NOW = new Date("2026-12-28T05:00:00.000Z"); // 2026-12-28 12:00 WIB

const activeTenant = {
  activatedAt: "2026-12-01T00:00:00.000Z",
  suspendedAt: null,
  planId: "plan-mocha",
  trialEndsAt: null,
  trialExpired: false,
  pending: false,
};

const demoTenant = {
  activatedAt: "2026-12-20T00:00:00.000Z",
  suspendedAt: null,
  planId: DEMO_PLAN_ID,
  trialEndsAt: "2027-01-03T00:00:00.000Z",
  trialExpired: false,
  pending: false,
};

const baseCfg = (addons: Record<string, boolean>, maxAiRepliesPerDay: number | null = null) => ({
  plan: {
    maxDevices: 2,
    maxUsers: 5,
    maxMessagesPerMonth: 25000,
    maxAiRepliesPerDay,
    includesDelay: true,
    kind: "subscription",
  },
  addons: {
    removeWatermark: false,
    randomDelay: false,
    campaign: false,
    aiChatAssistant: false,
    ocrBasic: false,
    ocrStandard: false,
    ocrSmart: false,
    ...addons,
  },
  features: { delayEnabled: false },
  messageCount: 0,
  ts: FIXED_NOW.getTime(),
});

describe("isOcrImageMedia", () => {
  it("menerima image dan image/*, menolak media lain", () => {
    expect(isOcrImageMedia({ type: "image" })).toBe(true);
    expect(isOcrImageMedia({ type: "IMAGE" })).toBe(true);
    expect(isOcrImageMedia({ mimetype: "image/jpeg" })).toBe(true);
    expect(isOcrImageMedia({ type: "document", mimetype: "image/png" })).toBe(true);

    expect(isOcrImageMedia({ type: "video", mimetype: "video/mp4" })).toBe(false);
    expect(isOcrImageMedia({ type: "audio", mimetype: "audio/ogg" })).toBe(false);
    expect(isOcrImageMedia({ type: "sticker" })).toBe(false);
    expect(isOcrImageMedia({ type: "document", mimetype: "application/pdf" })).toBe(false);
    expect(isOcrImageMedia({ type: "image", mimetype: "image/svg+xml" })).toBe(false);
    expect(isOcrImageMedia({ mimetype: "image/svg+xml" })).toBe(false);
    expect(isOcrImageMedia({ type: "image", mimetype: "application/pdf" })).toBe(false);
    expect(isOcrImageMedia({ type: "image", mimetype: "text/html" })).toBe(false);
    expect(isOcrImageMedia({})).toBe(false);
  });
});

describe("resolveTenantOcrEntitlement", () => {
  it("memilih tier tertinggi (smart > standard > basic) secara standalone", () => {
    const ent = resolveTenantOcrEntitlement(
      { removeWatermark: false, randomDelay: false, campaign: false, aiChatAssistant: false, ocrBasic: true, ocrStandard: true, ocrSmart: true },
      activeTenant,
      FIXED_NOW,
    );
    expect(ent).toEqual({
      tier: "smart",
      source: "addon",
      maxQuota: 1000,
      baseQuota: 1000,
      periodKey: "2026-12",
    });

    const std = resolveTenantOcrEntitlement(
      { removeWatermark: false, randomDelay: false, campaign: false, ocrBasic: true, ocrStandard: true, ocrSmart: false },
      activeTenant,
      FIXED_NOW,
    );
    expect(std.tier).toBe("standard");
    expect(std.maxQuota).toBe(500);

    const basic = resolveTenantOcrEntitlement(
      { removeWatermark: false, randomDelay: false, campaign: false, ocrBasic: true },
      activeTenant,
      FIXED_NOW,
    );
    expect(basic.tier).toBe("basic");
    expect(basic.maxQuota).toBe(1000);
  });

  it("Demo 14 Hari mendapat ocr_basic harian dengan periodKey trial:YYYY-MM-DD", () => {
    const ent = resolveTenantOcrEntitlement(
      { removeWatermark: false, randomDelay: false, campaign: false },
      demoTenant,
      FIXED_NOW,
    );
    expect(ent).toEqual({
      tier: "basic",
      source: "demo_trial",
      maxQuota: 10,
      baseQuota: 10,
      periodKey: "trial:2026-12-28",
    });
  });

  it("non-demo tanpa add-on atau cache lama tanpa field ocr* ditolak", () => {
    expect(
      resolveTenantOcrEntitlement({ removeWatermark: false, randomDelay: false, campaign: false }, activeTenant, FIXED_NOW),
    ).toEqual({ tier: null, source: null, maxQuota: 0, baseQuota: 0, periodKey: null });
  });
});

describe("checkOcrAccess", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getTenantActivation.mockResolvedValue(activeTenant);
    mocks.getTenantConfig.mockResolvedValue(baseCfg({ ocrSmart: true }));
    mocks.countRawAiRepliesToday.mockResolvedValue(0);
    mocks.queryOne.mockResolvedValue({ used: 0 });
  });

  it("menolak media non-gambar tanpa query DB", async () => {
    const res = await checkOcrAccess("t1", { media: { type: "document", mimetype: "application/pdf" }, now: FIXED_NOW });
    expect(res.allowed).toBe(false);
    expect(res.reason).toBe("unsupported_media");
    expect(mocks.getTenantConfig).not.toHaveBeenCalled();
  });

  it("mengizinkan tenant dengan add-on OCR tanpa ai_chat_assistant", async () => {
    mocks.queryOne.mockResolvedValueOnce({ used: 12 });
    const res = await checkOcrAccess("t1", { media: { type: "image" }, now: FIXED_NOW });
    expect(res).toEqual({
      allowed: true,
      tier: "smart",
      source: "addon",
      used: 12,
      max: 1000,
      baseQuota: 1000,
      overflowUsed: 0,
      overflowAiUnits: 0,
      periodKey: "2026-12",
      reason: "ok",
    });
  });

  it("menolak tenant non-demo tanpa add-on, pending, suspended, dan trialExpired", async () => {
    mocks.getTenantConfig.mockResolvedValueOnce(baseCfg({}));
    expect((await checkOcrAccess("t1", { now: FIXED_NOW })).reason).toBe("addon_required");

    mocks.getTenantActivation.mockResolvedValueOnce({ ...activeTenant, pending: true, activatedAt: null });
    expect((await checkOcrAccess("t1", { now: FIXED_NOW })).reason).toBe("tenant_inactive");

    mocks.getTenantActivation.mockResolvedValueOnce({ ...activeTenant, suspendedAt: "2026-12-27T00:00:00.000Z" });
    expect((await checkOcrAccess("t1", { now: FIXED_NOW })).reason).toBe("tenant_suspended");

    mocks.getTenantActivation.mockResolvedValueOnce({ ...demoTenant, trialExpired: true });
    expect((await checkOcrAccess("t1", { now: FIXED_NOW })).reason).toBe("trial_expired");
  });

  it("menghitung overflow 2x harian Demo 14 Hari secara presisi", async () => {
    mocks.getTenantActivation.mockResolvedValue(demoTenant);
    mocks.getTenantConfig.mockResolvedValue(baseCfg({}, 50));

    // 0 chat AI → 10 + floor(50/2) = 35
    mocks.countRawAiRepliesToday.mockResolvedValueOnce(0);
    mocks.queryOne.mockResolvedValueOnce({ used: 12 });
    const r1 = await checkOcrAccess("t-demo", { now: FIXED_NOW });
    expect(r1).toMatchObject({ allowed: true, max: 35, baseQuota: 10, used: 12, overflowUsed: 2, overflowAiUnits: 4, periodKey: "trial:2026-12-28" });

    // 40 chat AI → 10 + floor(10/2) = 15
    mocks.countRawAiRepliesToday.mockResolvedValueOnce(40);
    mocks.queryOne.mockResolvedValueOnce({ used: 15 });
    const r2 = await checkOcrAccess("t-demo", { now: FIXED_NOW });
    expect(r2).toMatchObject({ allowed: false, reason: "quota_exceeded", max: 15, used: 15, overflowUsed: 5, overflowAiUnits: 10 });

    // 49 chat AI → sisa 1 unit AI < 2 → max 10
    mocks.countRawAiRepliesToday.mockResolvedValueOnce(49);
    mocks.queryOne.mockResolvedValueOnce({ used: 10 });
    const r3 = await checkOcrAccess("t-demo", { now: FIXED_NOW });
    expect(r3).toMatchObject({ allowed: false, reason: "quota_exceeded", max: 10 });

    // maxAiRepliesPerDay null → tidak boleh overflow tak terbatas
    mocks.getTenantConfig.mockResolvedValueOnce(baseCfg({}, null));
    mocks.countRawAiRepliesToday.mockResolvedValueOnce(0);
    mocks.queryOne.mockResolvedValueOnce({ used: 10 });
    const r4 = await checkOcrAccess("t-demo", { now: FIXED_NOW });
    expect(r4).toMatchObject({ allowed: false, reason: "quota_exceeded", max: 10 });

    // maxAiRepliesPerDay <= 0 → tidak ada overflow (max = 10)
    mocks.getTenantConfig.mockResolvedValueOnce(baseCfg({}, 0));
    mocks.countRawAiRepliesToday.mockResolvedValueOnce(0);
    mocks.queryOne.mockResolvedValueOnce({ used: 10 });
    const r5 = await checkOcrAccess("t-demo", { now: FIXED_NOW });
    expect(r5).toMatchObject({ allowed: false, reason: "quota_exceeded", max: 10 });

    mocks.getTenantConfig.mockResolvedValueOnce(baseCfg({}, -5));
    mocks.countRawAiRepliesToday.mockResolvedValueOnce(0);
    mocks.queryOne.mockResolvedValueOnce({ used: 9 });
    const r6 = await checkOcrAccess("t-demo", { now: FIXED_NOW });
    expect(r6).toMatchObject({ allowed: true, reason: "ok", max: 10, used: 9 });

    // autoReplyUsedToday negatif tidak boleh menambah kapasitas overflow di atas maxAiRepliesPerDay
    mocks.getTenantConfig.mockResolvedValueOnce(baseCfg({}, 50));
    mocks.countRawAiRepliesToday.mockResolvedValueOnce(-20);
    mocks.queryOne.mockResolvedValueOnce({ used: 10 });
    const r7 = await checkOcrAccess("t-demo", { now: FIXED_NOW });
    expect(r7).toMatchObject({ allowed: true, reason: "ok", max: 35, used: 10 });
  });

  it("fallback DB saat maxAiRepliesPerDay undefined (KV cache pra-deploy)", async () => {
    mocks.getTenantActivation.mockResolvedValueOnce(demoTenant);
    const legacyCfg = baseCfg({});
    delete (legacyCfg.plan as { maxAiRepliesPerDay?: number | null }).maxAiRepliesPerDay;
    mocks.getTenantConfig.mockResolvedValueOnce(legacyCfg);
    mocks.queryOne.mockResolvedValueOnce({ maxAiRepliesPerDay: 50 });
    mocks.countRawAiRepliesToday.mockResolvedValueOnce(40);
    mocks.queryOne.mockResolvedValueOnce({ used: 12 });

    const res = await checkOcrAccess("t-demo", { now: FIXED_NOW });
    expect(res).toMatchObject({ allowed: true, max: 15, baseQuota: 10, used: 12, overflowUsed: 2, overflowAiUnits: 4 });
    expect(mocks.queryOne.mock.calls[0][0]).toContain("maxAiRepliesPerDay");
  });

  it("fail-closed saat nilai numerik non-finite (maxAiRepliesPerDay / autoReplyUsedToday)", async () => {
    mocks.getTenantActivation.mockResolvedValue(demoTenant);

    mocks.getTenantConfig.mockResolvedValueOnce(baseCfg({}, Number.POSITIVE_INFINITY));
    expect(await checkOcrAccess("t-demo", { now: FIXED_NOW })).toMatchObject({ allowed: false, reason: "gate_error" });

    mocks.getTenantConfig.mockResolvedValueOnce(baseCfg({}, "bad" as unknown as number));
    expect(await checkOcrAccess("t-demo", { now: FIXED_NOW })).toMatchObject({ allowed: false, reason: "gate_error" });

    mocks.getTenantConfig.mockResolvedValueOnce(baseCfg({}, 50));
    mocks.countRawAiRepliesToday.mockResolvedValueOnce(Number.NaN);
    expect(await checkOcrAccess("t-demo", { now: FIXED_NOW })).toMatchObject({ allowed: false, reason: "gate_error" });
  });

  it("fail-closed saat getTenantConfig / getTenantActivation / queryOne gagal", async () => {
    mocks.getTenantConfig.mockRejectedValueOnce(new Error("kv down"));
    expect(await checkOcrAccess("t1", { now: FIXED_NOW })).toMatchObject({ allowed: false, reason: "gate_error" });

    mocks.getTenantActivation.mockRejectedValueOnce(new Error("d1 down"));
    expect(await checkOcrAccess("t1", { now: FIXED_NOW })).toMatchObject({ allowed: false, reason: "gate_error" });

    mocks.queryOne.mockRejectedValueOnce(new Error("neon down"));
    expect(await checkOcrAccess("t1", { now: FIXED_NOW })).toMatchObject({ allowed: false, reason: "gate_error" });
  });
});

describe("reserveOcrSlot & releaseOcrSlot", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getTenantActivation.mockResolvedValue(activeTenant);
    mocks.getTenantConfig.mockResolvedValue(baseCfg({ ocrBasic: true }));
    mocks.queryOne.mockResolvedValue(undefined);
  });

  it("menjalankan atomic upsert saat slot tersedia dan menolak saat SQL mengembalikan kosong", async () => {
    mocks.queryOne.mockResolvedValueOnce({ used: 1 });
    const ok = await reserveOcrSlot("t1", { media: { type: "image" }, now: FIXED_NOW });
    expect(ok).toMatchObject({ allowed: true, used: 1, max: 1000, reason: "ok" });
    expect(mocks.queryOne.mock.calls[0][0]).toContain("ON CONFLICT");
    expect(mocks.queryOne.mock.calls[0][1]).toEqual(["t1", "2026-12", 1000]);

    mocks.queryOne.mockResolvedValueOnce(undefined);
    const full = await reserveOcrSlot("t1", { media: { type: "image" }, now: FIXED_NOW });
    expect(full).toMatchObject({ allowed: false, used: 1000, max: 1000, reason: "quota_exceeded" });

    mocks.queryOne.mockResolvedValueOnce(undefined).mockResolvedValueOnce({ used: 1007 });
    const fullActual = await reserveOcrSlot("t1", { media: { type: "image" }, now: FIXED_NOW });
    expect(fullActual).toMatchObject({ allowed: false, used: 1007, max: 1000, reason: "quota_exceeded" });
  });

  it("tidak memanggil SQL jika entitlement ditolak atau gagal", async () => {
    mocks.getTenantConfig.mockResolvedValueOnce(baseCfg({}));
    const res = await reserveOcrSlot("t1", { now: FIXED_NOW });
    expect(res.reason).toBe("addon_required");
    expect(mocks.queryOne).not.toHaveBeenCalled();
  });

  it("fail-closed saat reserveOcrSlot menerima row.used non-finite", async () => {
    mocks.queryOne.mockResolvedValueOnce({ used: "bad" });
    expect(await reserveOcrSlot("t1", { media: { type: "image" }, now: FIXED_NOW })).toMatchObject({
      allowed: false,
      reason: "gate_error",
    });
  });

  it("releaseOcrSlot memakai GREATEST(used - 1, 0) dan mengembalikan null saat error", async () => {
    mocks.queryOne.mockResolvedValueOnce({ used: 0 });
    expect(await releaseOcrSlot("t1", "2026-12")).toBe(0);
    expect(mocks.queryOne.mock.calls[0][0]).toContain('GREATEST("used" - 1, 0)');

    mocks.queryOne.mockRejectedValueOnce(new Error("db fail"));
    expect(await releaseOcrSlot("t1", "2026-12")).toBeNull();
  });
});
