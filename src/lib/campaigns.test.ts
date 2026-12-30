import { describe, expect, it, beforeEach, vi } from "vitest";

const { mockQuery, mockQueryOne, mockGetTenantConfig, mockCheckRateLimit, mockGetTenantOutreachSettings, mockMarkWorkSignal } =
  vi.hoisted(() => ({
    mockQuery: vi.fn(),
    mockQueryOne: vi.fn(),
    mockGetTenantConfig: vi.fn(),
    mockCheckRateLimit: vi.fn(),
    mockGetTenantOutreachSettings: vi.fn(),
    mockMarkWorkSignal: vi.fn(),
  }));

vi.mock("@/lib/db", () => ({
  query: mockQuery,
  queryOne: mockQueryOne,
}));
vi.mock("./tenantConfig", () => ({
  getTenantConfig: mockGetTenantConfig,
}));
vi.mock("./rate-limit", () => ({
  checkRateLimit: mockCheckRateLimit,
}));
vi.mock("./outreachGate", () => ({
  getTenantOutreachSettings: mockGetTenantOutreachSettings,
}));
vi.mock("./workSignal", () => ({
  markWorkSignal: mockMarkWorkSignal,
}));
vi.mock("./requestLogger", () => ({
  logEvent: vi.fn(),
}));

import { renderCampaignTemplate, extractTemplateVars, startCampaign } from "./campaigns";

describe("renderCampaignTemplate — substitusi {{var}}", () => {
  it("substitusi variabel bawaan", () => {
    expect(renderCampaignTemplate("Hai {{nama}}!", { nama: "Budi" })).toBe("Hai Budi!");
  });

  it("beberapa token sekaligus", () => {
    expect(
      renderCampaignTemplate("{{nama}} ({{nomor}}) — {{tanggal}}", {
        nama: "Sari",
        nomor: "6281234567890",
        tanggal: "21/08/2026",
      }),
    ).toBe("Sari (6281234567890) — 21/08/2026");
  });

  it("token tanpa nilai dibiarkan apa adanya", () => {
    expect(renderCampaignTemplate("Hai {{nama}} {{kodeVoucher}}", { nama: "Budi" })).toBe(
      "Hai Budi {{kodeVoucher}}",
    );
  });

  it("whitespace dalam kurung diizinkan", () => {
    expect(renderCampaignTemplate("Hai {{ nama }}", { nama: "Budi" })).toBe("Hai Budi");
  });

  it("tanpa variabel → body apa adanya", () => {
    expect(renderCampaignTemplate("Promo spesial hari ini!")).toBe("Promo spesial hari ini!");
  });
});

describe("extractTemplateVars — daftar token unik", () => {
  it("urut sesuai kemunculan, duplikat di-skip", () => {
    expect(extractTemplateVars("{{nama}} beli {{produk}}, {{nama}} dapat poin")).toEqual([
      "nama",
      "produk",
    ]);
  });

  it("token dengan spasi tetap terdeteksi", () => {
    expect(extractTemplateVars("Hai {{ nama }}")).toEqual(["nama"]);
  });

  it("tanpa token → array kosong", () => {
    expect(extractTemplateVars("Tanpa variabel")).toEqual([]);
  });
});

// Guard import berat (db/tenantConfig) tidak boleh dieksekusi saat test murni.
beforeEach(() => {
  vi.restoreAllMocks();
  mockQuery.mockReset();
  mockQueryOne.mockReset();
  mockGetTenantConfig.mockReset();
  mockCheckRateLimit.mockReset();
  mockGetTenantOutreachSettings.mockReset();
  mockMarkWorkSignal.mockReset();
});

describe("startCampaign — outreach no-response gate (skippedByGate)", () => {
  it("mengecualikan kontak yang sedang dipause dan mengembalikan skippedByGate saat gate aktif", async () => {
    mockGetTenantConfig.mockResolvedValue({
      addons: { campaign: true },
      plan: { maxMessagesPerMonth: 1000 },
      messageCount: 10,
    });
    mockCheckRateLimit.mockResolvedValue({ allowed: true });
    mockGetTenantOutreachSettings.mockResolvedValue({
      enabled: true,
      maxNoResponse: 2,
      cooldownDays: 30,
      minGapHours: 24,
    });
    mockMarkWorkSignal.mockResolvedValue(undefined);

    mockQueryOne
      .mockResolvedValueOnce({
        id: "camp-1",
        tenantId: "t1",
        deviceId: "dev-1",
        deviceLabel: "HP Utama",
        name: "Promo",
        status: "draft",
        totalRecipients: 0,
      })
      .mockResolvedValueOnce({
        scheduledAt: null,
        audienceTag: "vip",
        minDelaySec: 5,
        maxDelaySec: 10,
        messageBody: "Halo {{nama}}",
        mediaType: null,
        mediaUrl: null,
        filename: null,
      })
      .mockResolvedValueOnce({ id: "dev-1", label: "HP Utama", sessionId: "s1" })
      .mockResolvedValueOnce({ count: 0 }) // existing CampaignRecipient
      .mockResolvedValueOnce({ count: 3 }); // skippedByGate

    mockQuery
      .mockResolvedValueOnce([
        { id: "c1", chatId: "628111@c.us", name: "Budi" },
        { id: "c2", chatId: "628222@c.us", name: "Sari" },
      ])
      .mockResolvedValue([]);

    const res = await startCampaign("camp-1", { tenantId: "t1", keyId: "k1", requestId: "req-1" });
    expect(res).toEqual({
      ok: true,
      status: 200,
      body: {
        ok: true,
        campaignId: "camp-1",
        status: "running",
        totalRecipients: 2,
        skippedByGate: 3,
        scheduledAt: null,
      },
    });

    const selectContactsCall = mockQuery.mock.calls[0];
    expect(selectContactsCall[0]).toContain('NOT EXISTS (SELECT 1 FROM "ContactOutreachState"');
    expect(selectContactsCall[1]).toEqual(["t1", '%"vip"%']);
  });

  it("tidak memfilter ContactOutreachState dan mengembalikan skippedByGate 0 saat gate nonaktif", async () => {
    mockGetTenantConfig.mockResolvedValue({
      addons: { campaign: true },
      plan: { maxMessagesPerMonth: 1000 },
      messageCount: 10,
    });
    mockCheckRateLimit.mockResolvedValue({ allowed: true });
    mockGetTenantOutreachSettings.mockResolvedValue({
      enabled: false,
      maxNoResponse: 2,
      cooldownDays: 30,
      minGapHours: 24,
    });
    mockMarkWorkSignal.mockResolvedValue(undefined);

    mockQueryOne
      .mockResolvedValueOnce({
        id: "camp-2",
        tenantId: "t1",
        deviceId: "dev-1",
        deviceLabel: "HP Utama",
        name: "Promo",
        status: "draft",
        totalRecipients: 0,
      })
      .mockResolvedValueOnce({
        scheduledAt: null,
        audienceTag: null,
        minDelaySec: 5,
        maxDelaySec: 10,
        messageBody: "Halo",
        mediaType: null,
        mediaUrl: null,
        filename: null,
      })
      .mockResolvedValueOnce({ id: "dev-1", label: "HP Utama", sessionId: "s1" })
      .mockResolvedValueOnce({ count: 0 }); // existing CampaignRecipient

    mockQuery
      .mockResolvedValueOnce([{ id: "c1", chatId: "628111@c.us", name: "Budi" }])
      .mockResolvedValue([]);

    const res = await startCampaign("camp-2", { tenantId: "t1", keyId: "k1", requestId: "req-2" });
    expect(res).toEqual({
      ok: true,
      status: 200,
      body: {
        ok: true,
        campaignId: "camp-2",
        status: "running",
        totalRecipients: 1,
        skippedByGate: 0,
        scheduledAt: null,
      },
    });

    const selectContactsCall = mockQuery.mock.calls[0];
    expect(selectContactsCall[0]).not.toContain("ContactOutreachState");
  });

  it("mengembalikan 409 dengan pesan outreach gate bila seluruh kontak cocok sedang di-skip", async () => {
    mockGetTenantConfig.mockResolvedValue({
      addons: { campaign: true },
      plan: { maxMessagesPerMonth: 1000 },
      messageCount: 10,
    });
    mockCheckRateLimit.mockResolvedValue({ allowed: true });
    mockGetTenantOutreachSettings.mockResolvedValue({
      enabled: true,
      maxNoResponse: 2,
      cooldownDays: 30,
      minGapHours: 24,
    });

    mockQueryOne
      .mockResolvedValueOnce({
        id: "camp-3",
        tenantId: "t1",
        deviceId: "dev-1",
        deviceLabel: "HP Utama",
        name: "Promo",
        status: "draft",
        totalRecipients: 0,
      })
      .mockResolvedValueOnce({
        scheduledAt: null,
        audienceTag: null,
        minDelaySec: 5,
        maxDelaySec: 10,
        messageBody: "Halo",
        mediaType: null,
        mediaUrl: null,
        filename: null,
      })
      .mockResolvedValueOnce({ id: "dev-1", label: "HP Utama", sessionId: "s1" })
      .mockResolvedValueOnce({ count: 0 }) // existing CampaignRecipient
      .mockResolvedValueOnce({ count: 4 }); // skippedByGate

    mockQuery.mockResolvedValueOnce([]).mockResolvedValue([]);

    const res = await startCampaign("camp-3", { tenantId: "t1", keyId: "k1", requestId: "req-3" });
    expect(res).toEqual({
      ok: false,
      status: 409,
      error: "Semua kontak yang cocok (4) sedang di-skip oleh gate tanpa respons.",
    });
  });
});
