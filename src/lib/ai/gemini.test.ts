import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getChatD1: vi.fn(),
  queryChatD1: vi.fn(),
  query: vi.fn(),
  getTenantConfig: vi.fn(),
  getDailyFxRate: vi.fn(),
  listLlmModelMappings: vi.fn(),
  resolveEffectiveAiPricing: vi.fn(),
  bumpMonthlyAiSpendCache: vi.fn(),
  markWorkSignal: vi.fn(),
}));

vi.mock("./modelRouter", () => ({
  callLlmJson: vi.fn(),
}));

vi.mock("@/lib/d1Chat", () => ({
  getChatD1: mocks.getChatD1,
  queryChatD1: mocks.queryChatD1,
}));

vi.mock("@/lib/db", () => ({
  query: mocks.query,
}));

vi.mock("@/lib/tenantConfig", () => ({
  getTenantConfig: mocks.getTenantConfig,
}));

vi.mock("./fxRate", () => ({
  getDailyFxRate: mocks.getDailyFxRate,
}));

vi.mock("./modelAliases", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./modelAliases")>();
  return {
    ...actual,
    listLlmModelMappings: mocks.listLlmModelMappings,
    resolveEffectiveAiPricing: mocks.resolveEffectiveAiPricing,
  };
});

vi.mock("./spendCap", () => ({
  bumpMonthlyAiSpendCache: mocks.bumpMonthlyAiSpendCache,
}));

vi.mock("@/lib/workSignal", () => ({
  markWorkSignal: mocks.markWorkSignal,
}));

import { callGeminiJson, recordAiUsage } from "./gemini";
import { callLlmJson } from "./modelRouter";

describe("callGeminiJson", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("delegates to callLlmJson with tenantId, feature, and modelId", async () => {
    vi.mocked(callLlmJson).mockResolvedValueOnce({
      ok: true,
      provider: "google",
      model: "gemini-2.5-flash",
      data: { reply: "Halo!" },
      usage: { promptTokens: 10, candidatesTokens: 5, totalTokens: 15 },
      latencyMs: 120,
      attempts: 1,
    });

    const res = await callGeminiJson<{ reply: string }>({
      prompt: "test",
      tenantId: "t1",
      feature: "auto_reply",
      modelId: "m1",
      temperature: 0.3,
    });

    expect(res.ok).toBe(true);
    expect(res.data?.reply).toBe("Halo!");
    expect(callLlmJson).toHaveBeenCalledWith({
      prompt: "test",
      tenantId: "t1",
      feature: "auto_reply",
      modelId: "m1",
      temperature: 0.3,
    });
  });

  it("propagates 503 failure when no active models are configured", async () => {
    vi.mocked(callLlmJson).mockResolvedValueOnce({
      ok: false,
      provider: "google",
      model: "",
      usage: { promptTokens: 0, candidatesTokens: 0, totalTokens: 0 },
      latencyMs: 0,
      statusCode: 503,
      error: "Belum ada model LLM aktif yang dikonfigurasi pada platform.",
      attempts: 0,
    });

    const res = await callGeminiJson<{ reply: string }>({ prompt: "test" });
    expect(res.ok).toBe(false);
    expect(res.statusCode).toBe(503);
    expect(res.attempts).toBe(0);
  });
});

describe("recordAiUsage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getChatD1.mockResolvedValue(null);
    mocks.query.mockResolvedValue([]);
    mocks.getTenantConfig.mockResolvedValue(null);
    mocks.bumpMonthlyAiSpendCache.mockResolvedValue(undefined);
    mocks.markWorkSignal.mockResolvedValue(undefined);
    mocks.resolveEffectiveAiPricing.mockResolvedValue({
      source: "global",
      usdToIdrRate: 16000,
      baseUsdToIdrRate: 16000,
      markupPercent: 0,
      overrideInputPer1MUsd: null,
      overrideOutputPer1MUsd: null,
      fxRateMode: "manual",
      fxBankCode: "bca",
      fxRateType: null,
      fxBufferPercent: 0,
      fxFetchedDate: null,
      fxFetchedAt: null,
    });
  });

  it("prices an inactive model mapping using its sell and real costs instead of 0.075/0.30 fallback", async () => {
    mocks.listLlmModelMappings.mockResolvedValue([
      {
        id: "00000000-0000-7000-8000-000000000903",
        provider: "google",
        realModel: "gemini-4-helium",
        displayName: "Helium Deep",
        inputCostPer1MUsd: 25,
        outputCostPer1MUsd: 60,
        realInputCostPer1MUsd: 1.5,
        realOutputCostPer1MUsd: 7.5,
        isDefault: false,
        baseUrl: null,
        apiKeyEnv: null,
        isActive: false,
        aiWeight: 3,
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-01T00:00:00Z",
      },
    ]);

    await recordAiUsage({
      tenantId: "t1",
      feature: "ai_insights",
      model: "gemini-4-helium",
      usage: {
        promptTokens: 10_000,
        candidatesTokens: 5_000,
        totalTokens: 15_000,
      },
      latencyMs: 1200,
      status: "success",
    });

    expect(mocks.query).toHaveBeenCalledTimes(1);
    const params = mocks.query.mock.calls[0][1] as unknown[];
    // provider, model
    expect(params[5]).toBe("google");
    expect(params[6]).toBe("gemini-4-helium");
    // sellUsd = 10k/1M*25 + 5k/1M*60 = 0.25 + 0.30 = 0.55 USD -> 8800 IDR
    expect(params[15]).toBeCloseTo(0.55, 6);
    expect(params[16]).toBe(8800);
    // realUsd = 10k/1M*1.5 + 5k/1M*7.5 = 0.015 + 0.0375 = 0.0525 USD -> 840 IDR
    expect(params[17]).toBeCloseTo(0.0525, 6);
    expect(params[18]).toBe(840);
    // snapshot JSON
    const snapshot = JSON.parse(String(params[24])) as Record<string, unknown>;
    expect(snapshot.modelDisplay).toBe("Helium Deep");
    expect(snapshot.inputPer1MUsd).toBe(25);
    expect(snapshot.outputPer1MUsd).toBe(60);
    expect(snapshot.realInputPer1MUsd).toBe(1.5);
    expect(snapshot.realOutputPer1MUsd).toBe(7.5);
  });

  it("adds media surcharge and credit bonus for auto_reply and charges faq_instant media only", async () => {
    mocks.listLlmModelMappings.mockResolvedValue([
      {
        id: "basic",
        provider: "google",
        realModel: "gemini-3.1-flash-lite",
        displayName: "Basic LLM",
        inputCostPer1MUsd: 5,
        outputCostPer1MUsd: 10,
        realInputCostPer1MUsd: 0.25,
        realOutputCostPer1MUsd: 1.5,
        isDefault: true,
        baseUrl: null,
        apiKeyEnv: null,
        isActive: true,
        aiWeight: 1,
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-01T00:00:00Z",
      },
    ]);
    mocks.resolveEffectiveAiPricing.mockResolvedValue({
      source: "global",
      usdToIdrRate: 16000,
      baseUsdToIdrRate: 16000,
      markupPercent: 0,
      overrideInputPer1MUsd: null,
      overrideOutputPer1MUsd: null,
      aiMediaSurchargeIdr: 150,
      aiMediaCreditCost: 1,
      aiFaqMediaSurchargeIdr: 50,
      fxRateMode: "manual",
      fxBankCode: "bca",
      fxRateType: null,
      fxBufferPercent: 0,
      fxFetchedDate: null,
      fxFetchedAt: null,
    });

    await recordAiUsage({
      tenantId: "t1",
      feature: "auto_reply",
      model: "gemini-3.1-flash-lite",
      usage: { promptTokens: 2000, candidatesTokens: 200, totalTokens: 2200 },
      latencyMs: 500,
      status: "success",
      mediaCount: 2,
      mediaItems: [
        { url: "https://pintasend.id/api/media/kb/t1/a.jpg", caption: "A" },
        { url: "https://pintasend.id/api/media/kb/t1/b.jpg" },
      ],
    });

    const autoParams = mocks.query.mock.calls[0][1] as unknown[];
    // token sell = (2000*5 + 200*10)/1e6 * 16000 = 192 IDR; + 2*150 = 492 IDR
    expect(autoParams[16]).toBe(492);
    // weight = 1 + 2*1 = 3
    expect(autoParams[22]).toBe(3);
    const autoSnap = JSON.parse(String(autoParams[24])) as Record<string, unknown>;
    expect(autoSnap.mediaCount).toBe(2);
    expect(autoSnap.mediaSurchargeIdr).toBe(300);
    expect(autoSnap.mediaCreditBonus).toBe(2);
    expect(autoSnap.mediaItems).toEqual([
      { url: "https://pintasend.id/api/media/kb/t1/a.jpg", caption: "A" },
      { url: "https://pintasend.id/api/media/kb/t1/b.jpg" },
    ]);
    expect(mocks.bumpMonthlyAiSpendCache).toHaveBeenCalledWith("t1", 492);

    mocks.query.mockClear();
    mocks.bumpMonthlyAiSpendCache.mockClear();

    await recordAiUsage({
      tenantId: "t1",
      feature: "faq_instant",
      provider: "local",
      model: "exact_match",
      usage: { promptTokens: 0, candidatesTokens: 0, totalTokens: 0 },
      latencyMs: 5,
      status: "success",
      weight: 0,
      mediaCount: 1,
      overrideBaseCostIdr: 0,
    });

    const faqParams = mocks.query.mock.calls[0][1] as unknown[];
    expect(faqParams[16]).toBe(50);
    expect(faqParams[18]).toBe(0);
    expect(faqParams[19]).toBe(50);
    expect(faqParams[22]).toBe(0);
    const faqSnap = JSON.parse(String(faqParams[24])) as Record<string, unknown>;
    expect(faqSnap.mediaCount).toBe(1);
    expect(faqSnap.mediaSurchargeIdr).toBe(50);
    expect(mocks.bumpMonthlyAiSpendCache).toHaveBeenCalledWith("t1", 50);
  });
});
