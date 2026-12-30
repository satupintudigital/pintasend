import { beforeEach, describe, expect, it, vi } from "vitest";
import { recordAiUsage } from "./gemini";
import { getAiUsageSummary } from "./knowledgeStore";
import { getChatD1, queryChatD1, queryChatD1One } from "@/lib/d1Chat";
import { query } from "@/lib/db";
import { listLlmModelMappings, resolveEffectiveAiPricing } from "./modelAliases";

vi.mock("@/lib/d1Chat", () => ({
  getChatD1: vi.fn(),
  queryChatD1: vi.fn().mockResolvedValue([]),
  queryChatD1One: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  query: vi.fn().mockResolvedValue([]),
  queryOne: vi.fn().mockResolvedValue(null),
}));

vi.mock("@/lib/d1", () => ({
  queryD1: vi.fn().mockResolvedValue([]),
}));

vi.mock("@/lib/cache/kv", () => ({
  kvDelete: vi.fn().mockResolvedValue(undefined),
  kvGetRaw: vi.fn().mockResolvedValue(null),
  kvPutRaw: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/tenantConfig", () => ({
  getTenantConfig: vi.fn().mockResolvedValue(null),
}));

vi.mock("./modelAliases", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./modelAliases")>();
  return {
    ...actual,
    listLlmModelMappings: vi.fn(),
    resolveEffectiveAiPricing: vi.fn(),
  };
});

describe("AI usage pricing snapshot", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(listLlmModelMappings).mockResolvedValue([
      {
        id: "m1",
        provider: "google",
        realModel: "gemini-3.5-flash-lite",
        displayName: "Basic LLM",
        inputCostPer1MUsd: 0.1,
        outputCostPer1MUsd: 0.4,
        realInputCostPer1MUsd: 0.08,
        realOutputCostPer1MUsd: 0.32,
        isDefault: true,
        baseUrl: null,
        apiKeyEnv: null,
        isActive: true,
        createdAt: "2026-12-18T00:00:00Z",
        updatedAt: "2026-12-18T00:00:00Z",
      },
    ]);
    vi.mocked(resolveEffectiveAiPricing).mockResolvedValue({
      source: "global",
      usdToIdrRate: 16000,
      markupPercent: 50,
      overrideInputPer1MUsd: null,
      overrideOutputPer1MUsd: null,
      fxRateMode: "manual",
    });
  });

  it("stores costUsd, costIdr, realCostUsd, realCostIdr, profitIdr, fx rates, and pricingSnapshotJson in recordAiUsage (D1 & Neon)", async () => {
    // 1M input @ $0.10 + 1M output @ $0.40 = $0.50 * 1.5 (50% markup) = $0.75 = Rp 12.000
    // real: 1M @ $0.08 + 1M @ $0.32 = $0.40 = Rp 6.400 -> profit Rp 5.600
    vi.mocked(getChatD1).mockResolvedValue({} as never);
    await recordAiUsage({
      tenantId: "t1",
      feature: "auto_reply",
      provider: "google",
      model: "gemini-3.5-flash-lite",
      usage: { promptTokens: 1_000_000, candidatesTokens: 1_000_000, totalTokens: 2_000_000 },
      latencyMs: 320,
      status: "success",
    });

    expect(queryChatD1).toHaveBeenCalledWith(
      expect.stringContaining('"realCostUsd", "realCostIdr", "profitIdr", "fxBaseRate", "fxSellRate", weight, "walletChargedIdr", "pricingSnapshotJson"'),
      expect.arrayContaining([0.75, 12000, 0.4, 6400, 5600, 16000, 16000, expect.stringContaining('"usdToIdrRate":16000')]),
      expect.anything(),
    );

    vi.mocked(getChatD1).mockResolvedValue(null);
    await recordAiUsage({
      tenantId: "t1",
      feature: "auto_reply",
      provider: "google",
      model: "gemini-3.5-flash-lite",
      usage: { promptTokens: 1_000_000, candidatesTokens: 1_000_000, totalTokens: 2_000_000 },
      latencyMs: 320,
      status: "success",
    });

    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('"realCostUsd", "realCostIdr", "profitIdr", "fxBaseRate", "fxSellRate", weight, "walletChargedIdr", "pricingSnapshotJson"'),
      expect.arrayContaining([0.75, 12000, 0.4, 6400, 5600, 16000, 16000, expect.stringContaining('"markupPercent":50')]),
    );
  });

  it("uses snapshotted costUsd/costIdr in getAiUsageSummary even after pricing changes, with fallback for NULL legacy rows", async () => {
    vi.mocked(getChatD1).mockResolvedValue({} as never);
    // Current pricing doubled to 100% markup & 20000 IDR, shouldn't change snapshotted row!
    vi.mocked(resolveEffectiveAiPricing).mockResolvedValue({
      source: "global",
      usdToIdrRate: 20000,
      markupPercent: 100,
      overrideInputPer1MUsd: null,
      overrideOutputPer1MUsd: null,
    });

    vi.mocked(queryChatD1One).mockResolvedValue({
      totalCalls: 2,
      totalPromptTokens: 2_000_000,
      totalCandidatesTokens: 2_000_000,
      totalTokens: 4_000_000,
    });

    // byFeatureRows: 1 snapshotted row ($0.75 / Rp 12000) + 1 legacy NULL row (1M in + 1M out @ new rate = $1.00 / Rp 20000)
    vi.mocked(queryChatD1)
      .mockResolvedValueOnce([
        {
          feature: "auto_reply",
          model: "gemini-3.5-flash-lite",
          calls: 1,
          promptTokens: 1_000_000,
          candidatesTokens: 1_000_000,
          totalTokens: 2_000_000,
          snapshottedCount: 1,
          snapshottedCostUsd: 0.75,
          snapshottedCostIdr: 12000,
          legacyPromptTokens: 0,
          legacyCandidatesTokens: 0,
        },
        {
          feature: "playground",
          model: "gemini-3.5-flash-lite",
          calls: 1,
          promptTokens: 1_000_000,
          candidatesTokens: 1_000_000,
          totalTokens: 2_000_000,
          snapshottedCount: 0,
          snapshottedCostUsd: 0,
          snapshottedCostIdr: 0,
          legacyPromptTokens: 1_000_000,
          legacyCandidatesTokens: 1_000_000,
        },
      ])
      .mockResolvedValueOnce([
        {
          id: "log-snap",
          feature: "auto_reply",
          model: "gemini-3.5-flash-lite",
          promptTokens: 1_000_000,
          candidatesTokens: 1_000_000,
          totalTokens: 2_000_000,
          latencyMs: 100,
          status: "success",
          errorMessage: null,
          inputPreview: "hi",
          outputPreview: "hello",
          conversationId: "c1",
          contactName: "Budi",
          userId: null,
          costUsd: 0.75,
          costIdr: 12000,
          createdAt: "2026-12-18T10:00:00Z",
        },
        {
          id: "log-legacy",
          feature: "playground",
          model: "gemini-3.5-flash-lite",
          promptTokens: 1_000_000,
          candidatesTokens: 1_000_000,
          totalTokens: 2_000_000,
          latencyMs: 100,
          status: "success",
          errorMessage: null,
          inputPreview: "old",
          outputPreview: "resp",
          conversationId: null,
          contactName: null,
          userId: null,
          costUsd: null,
          costIdr: null,
          createdAt: "2026-12-10T10:00:00Z",
        },
      ]);

    const summary = await getAiUsageSummary("t1");
    expect(summary.estimatedCostUsd).toBe(1.75);
    expect(summary.estimatedCostIdr).toBe(32000);
    expect(summary.recentLogs[0].estimatedCostUsd).toBe(0.75);
    expect(summary.recentLogs[0].estimatedCostIdr).toBe(12000);
    expect(summary.recentLogs[1].estimatedCostUsd).toBe(1);
    expect(summary.recentLogs[1].estimatedCostIdr).toBe(20000);
  });
});
