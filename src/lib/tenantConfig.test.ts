import { describe, expect, it, vi, beforeEach } from "vitest";
import { getTenantConfig, tenantAddonActiveWhere } from "./tenantConfig";

const queryMock = vi.fn();
vi.mock("@/lib/db", () => ({
  query: (...args: unknown[]) => queryMock(...args),
}));
vi.mock("@/lib/cf", () => ({
  getBinding: vi.fn(async () => {
    throw new Error("no kv in test");
  }),
}));
vi.mock("./quotaCounter", () => ({
  readMessageCount: vi.fn(async () => 0),
}));

describe("tenantAddonActiveWhere", () => {
  it("tanpa alias → kondisi aktif & belum kedaluwarsa", () => {
    expect(tenantAddonActiveWhere()).toBe(
      'active = true AND ("activeUntil" IS NULL OR "activeUntil" > now())',
    );
  });

  it("dengan alias → prefix kolom alias", () => {
    expect(tenantAddonActiveWhere("a")).toBe(
      'a.active = true AND (a."activeUntil" IS NULL OR a."activeUntil" > now())',
    );
  });
});

describe("getTenantConfig — OCR & Demo daily limit fields", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("memetakan ocrBasic/ocrStandard/ocrSmart dan maxAiRepliesPerDay dari Neon", async () => {
    queryMock.mockResolvedValueOnce([
      {
        maxDevices: 2,
        maxUsers: 1,
        maxMessagesPerMonth: null,
        maxAiRepliesPerDay: 50,
        includesDelay: false,
        kind: "subscription",
        delayEnabled: false,
        removeWm: false,
        randomDelay: false,
        campaignAddon: false,
        aiChatAssistant: false,
        aiMediaReply: true,
        ocrBasic: false,
        ocrStandard: false,
        ocrSmart: true,
      },
    ]);

    const cfg = await getTenantConfig("t1");
    expect(cfg.plan.maxAiRepliesPerDay).toBe(50);
    expect(cfg.addons.ocrBasic).toBe(false);
    expect(cfg.addons.ocrStandard).toBe(false);
    expect(cfg.addons.ocrSmart).toBe(true);
    expect(cfg.addons.aiMediaReply).toBe(true);
    const sql = queryMock.mock.calls[0][0] as string;
    expect(sql).toContain("ai_media_reply");
    expect(sql).toContain("ocr_basic");
    expect(sql).toContain("ocr_standard");
    expect(sql).toContain("ocr_smart");
    expect(sql).toContain('"maxAiRepliesPerDay"');
  });

  it("tenant tidak ditemukan → default ocr* false dan maxAiRepliesPerDay null", async () => {
    queryMock.mockResolvedValueOnce([]);
    const cfg = await getTenantConfig("missing");
    expect(cfg.plan.maxAiRepliesPerDay).toBeNull();
    expect(cfg.addons.ocrBasic).toBe(false);
    expect(cfg.addons.ocrStandard).toBe(false);
    expect(cfg.addons.ocrSmart).toBe(false);
    expect(cfg.addons.aiMediaReply).toBe(false);
  });
});
