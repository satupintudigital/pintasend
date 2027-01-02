import { beforeEach, describe, expect, it, vi } from "vitest";
import { query, queryOne } from "@/lib/db";
import {
  AI_FEATURE_META,
  AI_FEATURES,
  DEFAULT_AI_FAQ_MEDIA_SURCHARGE_IDR,
  DEFAULT_AI_INSIGHTS_CREDIT_COST,
  DEFAULT_AI_MEDIA_CREDIT_COST,
  DEFAULT_AI_MEDIA_SURCHARGE_IDR,
  DEFAULT_CHAT_SUMMARY_CREDIT_COST,
  DEFAULT_TEXT_AI_FEATURES,
  isWithinFirstPaidPromo,
  modelSupportsFeature,
  normalizeAiWeight,
  normalizeChatSummaryCreditCost,
  normalizeFeatureCreditCost,
  normalizeMediaCreditCost,
  normalizeMediaSurchargeIdr,
  normalizeUsageWeight,
  parseAllowedFeatures,
  resolveEffectiveAiPricing,
  resolveEffectiveAiWeight,
  resolveMaskedModel,
  sanitizeAiErrorForTenant,
  upsertAiPricingRule,
  validateAllowedFeaturesInput,
  type LlmModelMapping,
} from "./modelAliases";

vi.mock("@/lib/db", () => ({
  query: vi.fn().mockResolvedValue([]),
  queryOne: vi.fn().mockResolvedValue(null),
}));

vi.mock("@/lib/cache/kv", () => ({
  kvDelete: vi.fn().mockResolvedValue(undefined),
  kvGetRaw: vi.fn().mockResolvedValue(null),
  kvPutRaw: vi.fn().mockResolvedValue(undefined),
}));

const sampleMappings: LlmModelMapping[] = [
  {
    id: "1",
    provider: "google",
    realModel: "gemini-3.5-flash-lite",
    displayName: "Basic LLM",
    inputCostPer1MUsd: 0.075,
    outputCostPer1MUsd: 0.3,
    realInputCostPer1MUsd: 0.075,
    realOutputCostPer1MUsd: 0.3,
    isDefault: true,
    baseUrl: null,
    apiKeyEnv: null,
    isActive: true,
    createdAt: "",
    updatedAt: "",
  },
];

describe("modelAliases", () => {
  it("masks known realModel to configured displayName and rates", () => {
    const res = resolveMaskedModel("gemini-3.5-flash-lite", sampleMappings);
    expect(res.displayName).toBe("Basic LLM");
    expect(res.inputCostPer1MUsd).toBe(0.075);
    expect(res.outputCostPer1MUsd).toBe(0.3);
  });

  it("never leaks unmapped real model names to tenants", () => {
    const res = resolveMaskedModel("gpt-5-secret-preview", sampleMappings);
    expect(res.displayName).toBe("Basic LLM");
  });

  it("sanitizes provider and model names from tenant-facing error messages", () => {
    const sanitized = sanitizeAiErrorForTenant(
      "Gemini API error (503): gemini-3.5-flash-lite unavailable; openai gpt-4o-mini anthropic claude-3-5-sonnet deepseek-chat groq failed",
    );
    expect(sanitized).not.toMatch(/gemini|openai|anthropic|claude|deepseek|groq|gpt-/i);
    expect(sanitized).toContain("Layanan AI error (503)");
  });
});

describe("granular 12-feature allowedFeatures", () => {
  it("AI_FEATURE_META covers all 12 AI_FEATURES exactly once", () => {
    const metaKeys = AI_FEATURE_META.map((m) => m.key).sort();
    expect(metaKeys).toEqual([...AI_FEATURES].sort());
    expect(AI_FEATURE_META).toHaveLength(12);
  });

  it("parseAllowedFeatures handles JSON strings, arrays, corrupt values, and filters unknown keys", () => {
    expect(parseAllowedFeatures('["ai_insights","ocr_vision","unknown_feat","ai_insights"]')).toEqual([
      "ai_insights",
      "ocr_vision",
    ]);
    expect(parseAllowedFeatures("not-json")).toEqual([...DEFAULT_TEXT_AI_FEATURES]);
    expect(parseAllowedFeatures([])).toEqual([...DEFAULT_TEXT_AI_FEATURES]);
    expect(parseAllowedFeatures(["ocr_embedding"])).toEqual(["ocr_embedding"]);
  });

  it("validateAllowedFeaturesInput rejects empty arrays and unknown keys", () => {
    expect(validateAllowedFeaturesInput([]).ok).toBe(false);
    expect(validateAllowedFeaturesInput(["auto_reply", "bogus"]).ok).toBe(false);
    expect(validateAllowedFeaturesInput("auto_reply").ok).toBe(false);
    expect(validateAllowedFeaturesInput(["ai_insights", "ocr_vision", "ai_insights"])).toEqual({
      ok: true,
      features: ["ai_insights", "ocr_vision"],
    });
  });

  it("modelSupportsFeature isolates Insight Pro away from auto_reply", () => {
    const insightPro = { allowedFeaturesJson: '["ai_insights","ocr_vision"]' };
    expect(modelSupportsFeature(insightPro, "ai_insights")).toBe(true);
    expect(modelSupportsFeature(insightPro, "ocr_vision")).toBe(true);
    expect(modelSupportsFeature(insightPro, "auto_reply")).toBe(false);
    expect(modelSupportsFeature(insightPro, "ocr_embedding")).toBe(false);
  });
});

describe("decimal aiWeight & first-paid promo", () => {
  it("normalizes decimal aiWeight up to 2 decimals and clamps bounds", () => {
    expect(normalizeAiWeight(1.5)).toBe(1.5);
    expect(normalizeAiWeight("0.25")).toBe(0.25);
    expect(normalizeAiWeight(1.567)).toBe(1.57);
    expect(normalizeAiWeight(0.001)).toBe(0.01);
    expect(normalizeAiWeight(99)).toBe(50);
    expect(normalizeAiWeight(0)).toBe(1);
    expect(normalizeAiWeight(Number.NaN)).toBe(1);
  });

  it("normalizes recorded usage weight preserving 0 and decimals", () => {
    expect(normalizeUsageWeight(0)).toBe(0);
    expect(normalizeUsageWeight(1.5)).toBe(1.5);
    expect(normalizeUsageWeight("2.754")).toBe(2.75);
    expect(normalizeUsageWeight(-1)).toBe(1);
  });

  it("checks first 30 days since firstPaidAt accurately", () => {
    const now = new Date("2026-12-30T00:00:00.000Z");
    expect(isWithinFirstPaidPromo(null, now)).toBe(false);
    expect(isWithinFirstPaidPromo("2026-12-15T00:00:00.000Z", now)).toBe(true);
    expect(isWithinFirstPaidPromo("2026-12-01T00:00:00.000Z", now)).toBe(true);
    expect(isWithinFirstPaidPromo("2026-11-30T00:00:00.000Z", now)).toBe(false);
    expect(isWithinFirstPaidPromo("2027-01-05T00:00:00.000Z", now)).toBe(false);
  });

  it("discounts Medium LLM to 1x only during first 30 paid days", () => {
    const now = new Date("2026-12-30T00:00:00.000Z");
    const day10 = "2026-12-20T00:00:00.000Z";
    const day35 = "2026-11-25T00:00:00.000Z";

    expect(
      resolveEffectiveAiWeight({
        baseWeight: 1.5,
        displayName: "Medium LLM",
        firstPaidAt: day10,
        now,
      }),
    ).toBe(1);

    expect(
      resolveEffectiveAiWeight({
        baseWeight: 1.5,
        displayName: "Medium LLM",
        firstPaidAt: day35,
        now,
      }),
    ).toBe(1.5);

    // Demo / unpaid tenant does NOT receive the paid promo discount
    expect(
      resolveEffectiveAiWeight({
        baseWeight: 1.5,
        displayName: "Medium LLM",
        firstPaidAt: null,
        now,
      }),
    ).toBe(1.5);

    // Pro/higher tiers are NOT discounted by Medium promo
    expect(
      resolveEffectiveAiWeight({
        baseWeight: 6,
        displayName: "Pro LLM",
        firstPaidAt: day10,
        now,
      }),
    ).toBe(6);

    // Basic stays at its base weight (supports decimal like 0.5)
    expect(
      resolveEffectiveAiWeight({
        baseWeight: 0.5,
        displayName: "Basic LLM",
        firstPaidAt: day10,
        now,
      }),
    ).toBe(0.5);
  });
});

describe("chat_summary feature & credit cost pricing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("includes chat_summary in AI_FEATURES and defaults credit cost to 2", () => {
    expect(AI_FEATURES).toContain("chat_summary");
    expect(DEFAULT_CHAT_SUMMARY_CREDIT_COST).toBe(2);
  });

  it("normalizes chatSummaryCreditCost within [0, 50] rounded to 2 decimals", () => {
    expect(normalizeChatSummaryCreditCost(null)).toBeNull();
    expect(normalizeChatSummaryCreditCost("")).toBeNull();
    expect(normalizeChatSummaryCreditCost(undefined)).toBeNull();
    expect(normalizeChatSummaryCreditCost(0)).toBe(0);
    expect(normalizeChatSummaryCreditCost("2.567")).toBe(2.57);
    expect(normalizeChatSummaryCreditCost(-3)).toBe(0);
    expect(normalizeChatSummaryCreditCost(99)).toBe(50);
  });

  it("resolves tenant, global, and default chatSummaryCreditCost in resolveEffectiveAiPricing", async () => {
    const baseRule = {
      usdToIdrRate: 16000,
      markupPercent: 0,
      overrideInputPer1MUsd: null,
      overrideOutputPer1MUsd: null,
      monthlySpendCapIdr: 500_000,
      notes: null,
      createdAt: "2027-01-01T00:00:00.000Z",
      updatedAt: "2027-01-01T00:00:00.000Z",
    };

    // Tenant explicit 0 (free) overrides global 5
    vi.mocked(query).mockResolvedValueOnce([
      { id: "g", tenantId: null, ...baseRule, chatSummaryCreditCost: 5 },
      { id: "t1", tenantId: "tenant-free", ...baseRule, chatSummaryCreditCost: 0 },
    ]);
    expect((await resolveEffectiveAiPricing("tenant-free")).chatSummaryCreditCost).toBe(0);

    // Tenant explicit decimal override
    vi.mocked(query).mockResolvedValueOnce([
      { id: "g", tenantId: null, ...baseRule, chatSummaryCreditCost: 5 },
      { id: "t2", tenantId: "tenant-custom", ...baseRule, chatSummaryCreditCost: 3.5 },
    ]);
    expect((await resolveEffectiveAiPricing("tenant-custom")).chatSummaryCreditCost).toBe(3.5);

    // Tenant null/undefined inherits global value
    vi.mocked(query).mockResolvedValueOnce([
      { id: "g", tenantId: null, ...baseRule, chatSummaryCreditCost: 4.25 },
      { id: "t3", tenantId: "tenant-inherit", ...baseRule, chatSummaryCreditCost: null },
    ]);
    expect((await resolveEffectiveAiPricing("tenant-inherit")).chatSummaryCreditCost).toBe(4.25);

    vi.mocked(query).mockResolvedValueOnce([
      { id: "g", tenantId: null, ...baseRule, chatSummaryCreditCost: 4.25 },
      { id: "t4", tenantId: "tenant-undef", ...baseRule },
    ]);
    expect((await resolveEffectiveAiPricing("tenant-undef")).chatSummaryCreditCost).toBe(4.25);

    // Both missing/null fall back to default 2
    vi.mocked(query).mockResolvedValueOnce([
      { id: "g", tenantId: null, ...baseRule, chatSummaryCreditCost: null },
      { id: "t5", tenantId: "tenant-both-null", ...baseRule, chatSummaryCreditCost: null },
    ]);
    expect((await resolveEffectiveAiPricing("tenant-both-null")).chatSummaryCreditCost).toBe(2);

    vi.mocked(query).mockResolvedValueOnce([]);
    expect((await resolveEffectiveAiPricing("tenant-default")).chatSummaryCreditCost).toBe(2);
  });
});

describe("ai_insights feature & credit cost pricing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("includes ai_insights in AI_FEATURES and defaults credit cost to 5", () => {
    expect(AI_FEATURES).toContain("ai_insights");
    expect(DEFAULT_AI_INSIGHTS_CREDIT_COST).toBe(5);
  });

  it("normalizes feature credit cost within [0, 50] rounded to 2 decimals", () => {
    expect(normalizeFeatureCreditCost(null)).toBeNull();
    expect(normalizeFeatureCreditCost(undefined)).toBeNull();
    expect(normalizeFeatureCreditCost("")).toBeNull();
    expect(normalizeFeatureCreditCost(Number.NaN)).toBeNull();
    expect(normalizeFeatureCreditCost(0)).toBe(0);
    expect(normalizeFeatureCreditCost(-3)).toBe(0);
    expect(normalizeFeatureCreditCost(99)).toBe(50);
    expect(normalizeFeatureCreditCost(5.256)).toBe(5.26);
    expect(normalizeFeatureCreditCost("5")).toBe(5);
  });

  it("resolves default, global inherit, tenant 0, and tenant decimal override for aiInsightsCreditCost", async () => {
    const baseRule = {
      usdToIdrRate: 16000,
      markupPercent: 0,
      overrideInputPer1MUsd: null,
      overrideOutputPer1MUsd: null,
      monthlySpendCapIdr: 500_000,
      chatSummaryCreditCost: 2,
      notes: null,
      createdAt: "2027-01-01T00:00:00.000Z",
      updatedAt: "2027-01-01T00:00:00.000Z",
    };

    // Default when no rules exist
    vi.mocked(query).mockResolvedValueOnce([]);
    expect((await resolveEffectiveAiPricing("tenant-default")).aiInsightsCreditCost).toBe(5);

    // Tenant null inherits global override 8
    vi.mocked(query).mockResolvedValueOnce([
      { id: "g", tenantId: null, ...baseRule, aiInsightsCreditCost: 8 },
      { id: "t1", tenantId: "tenant-inherit", ...baseRule, aiInsightsCreditCost: null },
    ]);
    expect((await resolveEffectiveAiPricing("tenant-inherit")).aiInsightsCreditCost).toBe(8);

    // Tenant explicit 0 stays 0
    vi.mocked(query).mockResolvedValueOnce([
      { id: "g", tenantId: null, ...baseRule, aiInsightsCreditCost: 8 },
      { id: "t2", tenantId: "tenant-free", ...baseRule, aiInsightsCreditCost: 0 },
    ]);
    expect((await resolveEffectiveAiPricing("tenant-free")).aiInsightsCreditCost).toBe(0);

    // Tenant explicit 3.5 overrides global
    vi.mocked(query).mockResolvedValueOnce([
      { id: "g", tenantId: null, ...baseRule, aiInsightsCreditCost: 8 },
      { id: "t3", tenantId: "tenant-custom", ...baseRule, aiInsightsCreditCost: 3.5 },
    ]);
    expect((await resolveEffectiveAiPricing("tenant-custom")).aiInsightsCreditCost).toBe(3.5);
  });

  it("preserves existing aiInsightsCreditCost on partial upsertAiPricingRule updates and logs diff", async () => {
    const baseRule = {
      id: "00000000-0000-7000-8000-000000000950",
      tenantId: null,
      usdToIdrRate: 16000,
      markupPercent: 10,
      overrideInputPer1MUsd: null,
      overrideOutputPer1MUsd: null,
      monthlySpendCapIdr: 500_000,
      chatSummaryCreditCost: 2,
      aiInsightsCreditCost: 7.5,
      defaultModelId: null,
      fallbackModelId: null,
      fxRateMode: "auto_bank" as const,
      fxBankCode: "bca" as const,
      fxBufferPercent: 2,
      baseUsdToIdrRate: null,
      fxRateType: null,
      fxFetchedDate: null,
      fxFetchedAt: null,
      notes: null,
      createdAt: "2027-01-01T00:00:00.000Z",
      updatedAt: "2027-01-01T00:00:00.000Z",
    };

    // Global partial update: input.aiInsightsCreditCost omitted (undefined) -> preserves 7.5
    vi.mocked(queryOne)
      .mockResolvedValueOnce(baseRule)
      .mockImplementationOnce(async (_sql, params) => {
        // Expect the SQL params to carry preserved aiInsightsCreditCost = 7.5
        expect(params).toContain(7.5);
        return { ...baseRule, markupPercent: 15, aiInsightsCreditCost: 7.5 };
      });
    await upsertAiPricingRule({
      tenantId: null,
      usdToIdrRate: 16000,
      markupPercent: 15,
    });

    // Global explicit change logs "Biaya AI Insights:" in audit summary
    vi.mocked(query).mockClear();
    vi.mocked(queryOne)
      .mockResolvedValueOnce(baseRule)
      .mockResolvedValueOnce({ ...baseRule, aiInsightsCreditCost: 9 });
    await upsertAiPricingRule({
      tenantId: null,
      usdToIdrRate: 16000,
      markupPercent: 10,
      aiInsightsCreditCost: 9,
    });
    expect(vi.mocked(query)).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO "AiPricingChangeLog"'),
      expect.arrayContaining([expect.stringContaining("Biaya AI Insights:")]),
    );

    // Tenant partial update: input.aiInsightsCreditCost omitted (undefined) -> preserves 3.5
    const tenantRule = {
      ...baseRule,
      id: "tenant-rule-1",
      tenantId: "tenant-a",
      aiInsightsCreditCost: 3.5,
    };
    vi.mocked(query).mockClear();
    vi.mocked(queryOne)
      .mockResolvedValueOnce(tenantRule)
      .mockImplementationOnce(async (_sql, params) => {
        expect(params).toContain(3.5);
        return { ...tenantRule, markupPercent: 20, aiInsightsCreditCost: 3.5 };
      });
    await upsertAiPricingRule({
      tenantId: "tenant-a",
      usdToIdrRate: 16000,
      markupPercent: 20,
    });

    // Tenant explicit change to 0 (free) logs "Biaya AI Insights:" in audit summary
    vi.mocked(query).mockClear();
    vi.mocked(queryOne)
      .mockResolvedValueOnce(tenantRule)
      .mockResolvedValueOnce({ ...tenantRule, aiInsightsCreditCost: 0 });
    await upsertAiPricingRule({
      tenantId: "tenant-a",
      usdToIdrRate: 16000,
      markupPercent: 10,
      aiInsightsCreditCost: 0,
    });
    expect(vi.mocked(query)).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO "AiPricingChangeLog"'),
      expect.arrayContaining([expect.stringContaining("Biaya AI Insights:")]),
    );
  });

  it("normalizes media pricing fields and resolves per-tenant overrides over global defaults", async () => {
    expect(DEFAULT_AI_MEDIA_SURCHARGE_IDR).toBe(150);
    expect(DEFAULT_AI_MEDIA_CREDIT_COST).toBe(1);
    expect(DEFAULT_AI_FAQ_MEDIA_SURCHARGE_IDR).toBe(50);

    expect(normalizeMediaSurchargeIdr(-10)).toBe(0);
    expect(normalizeMediaSurchargeIdr(150.7)).toBe(151);
    expect(normalizeMediaSurchargeIdr(999_999)).toBe(100_000);
    expect(normalizeMediaSurchargeIdr("")).toBeNull();
    expect(normalizeMediaCreditCost(0.5)).toBe(0.5);
    expect(normalizeMediaCreditCost(99)).toBe(10);
    expect(normalizeMediaCreditCost(null)).toBeNull();

    vi.mocked(query).mockResolvedValueOnce([
      {
        id: "global",
        tenantId: null,
        usdToIdrRate: 18000,
        markupPercent: 10,
        overrideInputPer1MUsd: null,
        overrideOutputPer1MUsd: null,
        aiMediaSurchargeIdr: 200,
        aiMediaCreditCost: 1.5,
        aiFaqMediaSurchargeIdr: 75,
        notes: null,
        createdAt: "",
        updatedAt: "",
      },
      {
        id: "t-custom",
        tenantId: "tenant-vip",
        usdToIdrRate: 18000,
        markupPercent: 10,
        overrideInputPer1MUsd: null,
        overrideOutputPer1MUsd: null,
        aiMediaSurchargeIdr: 300,
        aiMediaCreditCost: null,
        aiFaqMediaSurchargeIdr: 0,
        notes: null,
        createdAt: "",
        updatedAt: "",
      },
    ]);

    const resolved = await resolveEffectiveAiPricing("tenant-vip");
    expect(resolved.aiMediaSurchargeIdr).toBe(300);
    expect(resolved.aiMediaCreditCost).toBe(1.5);
    expect(resolved.aiFaqMediaSurchargeIdr).toBe(0);
  });
});
