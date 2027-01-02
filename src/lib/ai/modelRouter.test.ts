import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AiFeatureRouteRecord, AiPricingRule, LlmModelMapping } from "./modelAliases";

const mocks = vi.hoisted(() => ({
  listLlmModelMappings: vi.fn<() => Promise<LlmModelMapping[]>>(),
  listAiPricingRules: vi.fn<() => Promise<{ globalRule: AiPricingRule; tenantRules: AiPricingRule[] }>>(),
  listAiFeatureModelRoutes: vi.fn<() => Promise<AiFeatureRouteRecord[]>>(),
  getAiBotConfig: vi.fn(),
  executeLlmTarget: vi.fn(),
  getTenantConfig: vi.fn(),
  getTenantByokRecord: vi.fn(),
  executeByokLlmJson: vi.fn(),
}));

vi.mock("./knowledgeStore", () => ({
  getAiBotConfig: mocks.getAiBotConfig,
}));

vi.mock("@/lib/tenantConfig", () => ({
  getTenantConfig: mocks.getTenantConfig,
}));

vi.mock("./byok", () => ({
  getTenantByokRecord: mocks.getTenantByokRecord,
  executeByokLlmJson: mocks.executeByokLlmJson,
}));

vi.mock("./modelAliases", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./modelAliases")>();
  return {
    ...actual,
    listLlmModelMappings: mocks.listLlmModelMappings,
    listAiPricingRules: mocks.listAiPricingRules,
    listAiFeatureModelRoutes: mocks.listAiFeatureModelRoutes,
  };
});

vi.mock("./providers", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./providers")>();
  return {
    ...actual,
    executeLlmTarget: mocks.executeLlmTarget,
  };
});

import { callLlmJson, resolveLlmTarget } from "./modelRouter";

const makeModel = (overrides: Partial<LlmModelMapping> & { id: string; realModel: string }): LlmModelMapping => ({
  provider: "google",
  displayName: overrides.realModel,
  inputCostPer1MUsd: 0.1,
  outputCostPer1MUsd: 0.4,
  realInputCostPer1MUsd: 0.08,
  realOutputCostPer1MUsd: 0.3,
  isDefault: false,
  baseUrl: null,
  apiKeyEnv: null,
  isActive: true,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
  ...overrides,
});

const emptyGlobalRule: AiPricingRule = {
  id: "global",
  tenantId: null,
  usdToIdrRate: 16000,
  markupPercent: 0,
  overrideInputPer1MUsd: null,
  overrideOutputPer1MUsd: null,
  defaultModelId: null,
  notes: null,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
};

describe("modelRouter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.listAiPricingRules.mockResolvedValue({ globalRule: emptyGlobalRule, tenantRules: [] });
    mocks.listAiFeatureModelRoutes.mockResolvedValue([]);
    mocks.getAiBotConfig.mockResolvedValue({
      tenantId: "t1",
      primaryModelId: null,
      fallbackModelId: null,
    });
    mocks.getTenantConfig.mockResolvedValue(null);
    mocks.getTenantByokRecord.mockResolvedValue(null);
  });

  it("returns null and 503 error when no active models exist", async () => {
    mocks.listLlmModelMappings.mockResolvedValue([makeModel({ id: "m1", realModel: "off", isActive: false })]);
    const resolved = await resolveLlmTarget({ tenantId: "t1", feature: "auto_reply" });
    expect(resolved).toBeNull();

    const res = await callLlmJson({ prompt: "hi", tenantId: "t1", feature: "auto_reply" });
    expect(res.ok).toBe(false);
    expect(res.provider).toBe("custom");
    expect(res.model).toBe("");
    expect(res.statusCode).toBe(503);
    expect(res.attempts).toBe(0);
    expect(mocks.executeLlmTarget).not.toHaveBeenCalled();
  });

  it("prioritizes explicit modelId over tenant default, feature route, and global default", async () => {
    const m1 = makeModel({ id: "m1", realModel: "explicit-model" });
    const m2 = makeModel({ id: "m2", realModel: "tenant-model" });
    const m3 = makeModel({ id: "m3", realModel: "feature-model" });
    const m4 = makeModel({ id: "m4", realModel: "global-default", isDefault: true });
    mocks.listLlmModelMappings.mockResolvedValue([m1, m2, m3, m4]);
    mocks.listAiPricingRules.mockResolvedValue({
      globalRule: emptyGlobalRule,
      tenantRules: [{ ...emptyGlobalRule, id: "r1", tenantId: "t1", defaultModelId: "m2" }],
    });
    mocks.listAiFeatureModelRoutes.mockResolvedValue([
      { id: "fr1", feature: "auto_reply", modelId: "m3", fallbackModelId: "m4", updatedAt: "" },
    ]);

    const resolved = await resolveLlmTarget({ tenantId: "t1", feature: "auto_reply", modelId: "m1" });
    expect(resolved?.primary.id).toBe("m1");
    expect(resolved?.fallback?.id).toBe("m4");
  });

  it("uses tenant defaultModelId before feature route", async () => {
    const m2 = makeModel({ id: "m2", realModel: "tenant-model" });
    const m3 = makeModel({ id: "m3", realModel: "feature-model" });
    mocks.listLlmModelMappings.mockResolvedValue([m2, m3]);
    mocks.listAiPricingRules.mockResolvedValue({
      globalRule: emptyGlobalRule,
      tenantRules: [{ ...emptyGlobalRule, id: "r1", tenantId: "t1", defaultModelId: "m2" }],
    });
    mocks.listAiFeatureModelRoutes.mockResolvedValue([
      { id: "fr1", feature: "auto_reply", modelId: "m3", fallbackModelId: null, updatedAt: "" },
    ]);

    const resolved = await resolveLlmTarget({ tenantId: "t1", feature: "auto_reply" });
    expect(resolved?.primary.id).toBe("m2");
  });

  it("falls back to feature route, then global default, then first active", async () => {
    const mFirst = makeModel({ id: "mFirst", realModel: "first-model" });
    const mDefault = makeModel({ id: "mDefault", realModel: "default-model", isDefault: true });
    const mFeature = makeModel({ id: "mFeature", realModel: "feature-model" });
    mocks.listLlmModelMappings.mockResolvedValue([mFirst, mDefault, mFeature]);

    mocks.listAiFeatureModelRoutes.mockResolvedValue([
      { id: "fr1", feature: "chat_audit", modelId: "mFeature", fallbackModelId: "mDefault", updatedAt: "" },
    ]);
    const byFeature = await resolveLlmTarget({ feature: "chat_audit" });
    expect(byFeature?.primary.id).toBe("mFeature");
    expect(byFeature?.fallback?.id).toBe("mDefault");

    const byDefault = await resolveLlmTarget({ feature: "playground" });
    expect(byDefault?.primary.id).toBe("mDefault");

    mocks.listLlmModelMappings.mockResolvedValue([mFirst, { ...mDefault, isDefault: false }]);
    const byFirst = await resolveLlmTarget({ feature: "playground" });
    expect(byFirst?.primary.id).toBe("mFirst");
  });

  it("retries with fallback model on retryable HTTP status", async () => {
    const m1 = makeModel({ id: "m1", realModel: "primary-model" });
    const m2 = makeModel({ id: "m2", realModel: "fallback-model", provider: "openai" });
    mocks.listLlmModelMappings.mockResolvedValue([m1, m2]);
    mocks.listAiFeatureModelRoutes.mockResolvedValue([
      { id: "fr1", feature: "auto_reply", modelId: "m1", fallbackModelId: "m2", updatedAt: "" },
    ]);

    mocks.executeLlmTarget
      .mockResolvedValueOnce({
        ok: false,
        provider: "google",
        model: "primary-model",
        usage: { promptTokens: 0, candidatesTokens: 0, totalTokens: 0 },
        latencyMs: 100,
        statusCode: 429,
        error: "Rate limited",
        attempts: 2,
      })
      .mockResolvedValueOnce({
        ok: true,
        provider: "openai",
        model: "fallback-model",
        data: { answer: "ok" },
        usage: { promptTokens: 10, candidatesTokens: 5, totalTokens: 15 },
        latencyMs: 50,
        attempts: 1,
      });

    const res = await callLlmJson<{ answer: string }>({
      prompt: "test",
      feature: "auto_reply",
    });

    expect(res.ok).toBe(true);
    expect(res.provider).toBe("openai");
    expect(res.model).toBe("fallback-model");
    expect(res.attempts).toBe(3);
    expect(mocks.executeLlmTarget).toHaveBeenCalledTimes(2);
  });

  it("does not fall back on non-retryable HTTP status", async () => {
    const m1 = makeModel({ id: "m1", realModel: "primary-model" });
    const m2 = makeModel({ id: "m2", realModel: "fallback-model" });
    mocks.listLlmModelMappings.mockResolvedValue([m1, m2]);
    mocks.listAiFeatureModelRoutes.mockResolvedValue([
      { id: "fr1", feature: "auto_reply", modelId: "m1", fallbackModelId: "m2", updatedAt: "" },
    ]);

    mocks.executeLlmTarget.mockResolvedValueOnce({
      ok: false,
      provider: "google",
      model: "primary-model",
      usage: { promptTokens: 0, candidatesTokens: 0, totalTokens: 0 },
      latencyMs: 100,
      statusCode: 400,
      error: "Bad request",
      attempts: 1,
    });

    const res = await callLlmJson({ prompt: "test", feature: "auto_reply" });
    expect(res.ok).toBe(false);
    expect(res.statusCode).toBe(400);
    expect(mocks.executeLlmTarget).toHaveBeenCalledTimes(1);
  });

  it("prioritizes tenant AiBotConfig primary and fallback over AiPricingRule and AiFeatureModelRoute", async () => {
    const mBotPrimary = makeModel({ id: "mBotP", realModel: "bot-primary" });
    const mBotFallback = makeModel({ id: "mBotF", realModel: "bot-fallback" });
    const mAdminPrimary = makeModel({ id: "mAdmP", realModel: "admin-primary" });
    const mAdminFallback = makeModel({ id: "mAdmF", realModel: "admin-fallback" });
    const mFeatPrimary = makeModel({ id: "mFeatP", realModel: "feat-primary" });
    const mFeatFallback = makeModel({ id: "mFeatF", realModel: "feat-fallback" });
    mocks.listLlmModelMappings.mockResolvedValue([
      mBotPrimary, mBotFallback, mAdminPrimary, mAdminFallback, mFeatPrimary, mFeatFallback,
    ]);
    mocks.getAiBotConfig.mockResolvedValue({
      tenantId: "t1",
      primaryModelId: "mBotP",
      fallbackModelId: "mBotF",
    });
    mocks.listAiPricingRules.mockResolvedValue({
      globalRule: emptyGlobalRule,
      tenantRules: [{ ...emptyGlobalRule, id: "r1", tenantId: "t1", defaultModelId: "mAdmP", fallbackModelId: "mAdmF" }],
    });
    mocks.listAiFeatureModelRoutes.mockResolvedValue([
      { id: "fr1", feature: "auto_reply", modelId: "mFeatP", fallbackModelId: "mFeatF", updatedAt: "" },
    ]);

    const resolved = await resolveLlmTarget({ tenantId: "t1", feature: "auto_reply" });
    expect(resolved?.primary.id).toBe("mBotP");
    expect(resolved?.fallback?.id).toBe("mBotF");
  });

  it("cascades fallback from AiBotConfig -> AiPricingRule -> AiFeatureModelRoute and prevents self-fallback", async () => {
    const m1 = makeModel({ id: "m1", realModel: "model-1" });
    const m2 = makeModel({ id: "m2", realModel: "model-2" });
    const m3 = makeModel({ id: "m3", realModel: "model-3" });
    mocks.listLlmModelMappings.mockResolvedValue([m1, m2, m3]);

    mocks.getAiBotConfig.mockResolvedValue({
      tenantId: "t1",
      primaryModelId: "m1",
      fallbackModelId: "m1",
    });
    mocks.listAiPricingRules.mockResolvedValue({
      globalRule: emptyGlobalRule,
      tenantRules: [{ ...emptyGlobalRule, id: "r1", tenantId: "t1", defaultModelId: null, fallbackModelId: "m2" }],
    });
    mocks.listAiFeatureModelRoutes.mockResolvedValue([
      { id: "fr1", feature: "auto_reply", modelId: "m3", fallbackModelId: "m3", updatedAt: "" },
    ]);

    const res1 = await resolveLlmTarget({ tenantId: "t1", feature: "auto_reply" });
    expect(res1?.primary.id).toBe("m1");
    expect(res1?.fallback?.id).toBe("m2");

    mocks.getAiBotConfig.mockResolvedValue({
      tenantId: "t1",
      primaryModelId: "m1",
      fallbackModelId: "deleted-id",
    });
    mocks.listAiPricingRules.mockResolvedValue({
      globalRule: emptyGlobalRule,
      tenantRules: [{ ...emptyGlobalRule, id: "r1", tenantId: "t1", defaultModelId: null, fallbackModelId: "m1" }],
    });

    const res2 = await resolveLlmTarget({ tenantId: "t1", feature: "auto_reply" });
    expect(res2?.primary.id).toBe("m1");
    expect(res2?.fallback?.id).toBe("m3");
  });

  it("ignores AiBotConfig primary and fallback when ignoreBotPrimary is true", async () => {
    const mBotPrimary = makeModel({ id: "mBotP", realModel: "bot-primary" });
    const mBotFallback = makeModel({ id: "mBotF", realModel: "bot-fallback" });
    const mInsight = makeModel({ id: "mInsight", realModel: "insight-model" });
    const mInsightFallback = makeModel({ id: "mInsightF", realModel: "insight-fallback" });
    mocks.listLlmModelMappings.mockResolvedValue([
      mBotPrimary,
      mBotFallback,
      mInsight,
      mInsightFallback,
    ]);
    mocks.getAiBotConfig.mockResolvedValue({
      tenantId: "t1",
      primaryModelId: "mBotP",
      fallbackModelId: "mBotF",
    });
    mocks.listAiFeatureModelRoutes.mockResolvedValue([
      {
        id: "fr-ins",
        feature: "ai_insights",
        modelId: "mInsight",
        fallbackModelId: "mInsightF",
        updatedAt: "",
      },
    ]);

    const resolved = await resolveLlmTarget({
      tenantId: "t1",
      feature: "ai_insights",
      ignoreBotPrimary: true,
    });
    expect(resolved?.primary.id).toBe("mInsight");
    expect(resolved?.fallback?.id).toBe("mInsightF");
    expect(mocks.getAiBotConfig).not.toHaveBeenCalled();
  });

  it("never picks an embedding-only model as default or fallback for auto_reply", async () => {
    const mEmbed = makeModel({
      id: "mEmbed",
      realModel: "gemini-embedding-2",
      isDefault: true,
      allowedFeaturesJson: '["ocr_embedding"]',
    });
    const mChat = makeModel({
      id: "mChat",
      realModel: "gemini-3.1-flash-lite",
      isDefault: false,
      allowedFeaturesJson: '["auto_reply"]',
    });
    mocks.listLlmModelMappings.mockResolvedValue([mEmbed, mChat]);
    mocks.listAiFeatureModelRoutes.mockResolvedValue([
      { id: "r-chat", feature: "auto_reply", modelId: "mEmbed", fallbackModelId: "mEmbed", updatedAt: "" },
    ]);

    const resolved = await resolveLlmTarget({ feature: "auto_reply" });
    expect(resolved?.primary.id).toBe("mChat");
    expect(resolved?.fallback).toBeNull();
  });

  it("resolves inactive modelId when includeInactiveModelId is true, uses fallbackModelId, and strips thinkingLevel on fallback", async () => {
    const mHelium = makeModel({
      id: "00000000-0000-7000-8000-000000000903",
      realModel: "gemini-4-helium",
      isActive: false,
    });
    const mFallback = makeModel({
      id: "mFallback",
      realModel: "gemini-2.5-flash",
      isActive: true,
    });
    const mInactiveFallback = makeModel({
      id: "mInactiveF",
      realModel: "inactive-fallback",
      isActive: false,
    });
    mocks.listLlmModelMappings.mockResolvedValue([mHelium, mFallback, mInactiveFallback]);

    // Without includeInactiveModelId, inactive model is not resolved
    const withoutFlag = await resolveLlmTarget({
      modelId: mHelium.id,
      fallbackModelId: mFallback.id,
    });
    expect(withoutFlag?.primary.id).toBe("mFallback");

    // Inactive fallback must not be allowed even when includeInactiveModelId is true
    const withInactiveFallback = await resolveLlmTarget({
      modelId: mHelium.id,
      includeInactiveModelId: true,
      fallbackModelId: mInactiveFallback.id,
    });
    expect(withInactiveFallback?.primary.id).toBe(mHelium.id);
    expect(withInactiveFallback?.fallback).toBeNull();

    // Still resolves when only the target inactive model exists (0 active models)
    mocks.listLlmModelMappings.mockResolvedValue([mHelium]);
    const onlyInactive = await resolveLlmTarget({
      modelId: mHelium.id,
      includeInactiveModelId: true,
    });
    expect(onlyInactive?.primary.id).toBe(mHelium.id);
    expect(onlyInactive?.fallback).toBeNull();

    // End-to-end callLlmJson strips thinkingLevel on retryable fallback
    mocks.listLlmModelMappings.mockResolvedValue([mHelium, mFallback]);
    mocks.executeLlmTarget
      .mockResolvedValueOnce({
        ok: false,
        provider: "google",
        model: "gemini-4-helium",
        usage: { promptTokens: 0, candidatesTokens: 0, totalTokens: 0 },
        latencyMs: 100,
        statusCode: 503,
        error: "Service unavailable",
        attempts: 1,
      })
      .mockResolvedValueOnce({
        ok: true,
        provider: "google",
        model: "gemini-2.5-flash",
        data: { summary: "ok" },
        usage: { promptTokens: 10, candidatesTokens: 5, totalTokens: 15 },
        latencyMs: 50,
        attempts: 1,
      });

    const res = await callLlmJson<{ summary: string }>({
      prompt: "deep insight",
      modelId: mHelium.id,
      includeInactiveModelId: true,
      ignoreBotPrimary: true,
      fallbackModelId: mFallback.id,
      thinkingLevel: "minimal",
    });

    expect(res.ok).toBe(true);
    expect(res.model).toBe("gemini-2.5-flash");
    expect(res.attempts).toBe(2);
    expect(mocks.executeLlmTarget).toHaveBeenCalledTimes(2);
    expect(mocks.executeLlmTarget.mock.calls[0][0].id).toBe(mHelium.id);
    expect(mocks.executeLlmTarget.mock.calls[0][1].thinkingLevel).toBe("minimal");
    expect(mocks.executeLlmTarget.mock.calls[1][0].id).toBe(mFallback.id);
    expect(mocks.executeLlmTarget.mock.calls[1][1].thinkingLevel).toBeUndefined();
  });

  it("strips thinkingLevel when routing to an active tenant BYOK config", async () => {
    mocks.getTenantConfig.mockResolvedValue({
      addons: { byok: true },
    });
    const byokRecord = {
      tenantId: "t1",
      provider: "openai",
      model: "gpt-4o-mini",
      baseUrl: null,
      apiKeyEnc: "enc",
      apiKeyMasked: "sk-1••••9999",
      isActive: true,
    };
    mocks.getTenantByokRecord.mockResolvedValue(byokRecord);
    mocks.executeByokLlmJson.mockResolvedValue({
      ok: true,
      provider: "openai",
      model: "gpt-4o-mini",
      data: { ok: true },
      usage: { promptTokens: 5, candidatesTokens: 3, totalTokens: 8 },
      latencyMs: 42,
      attempts: 1,
    });

    const res = await callLlmJson<{ ok: boolean }>({
      prompt: "test byok",
      tenantId: "t1",
      thinkingLevel: "minimal",
    });

    expect(res.ok).toBe(true);
    expect(mocks.executeByokLlmJson).toHaveBeenCalledTimes(1);
    expect(mocks.executeByokLlmJson.mock.calls[0][0]).toEqual(byokRecord);
    expect(mocks.executeByokLlmJson.mock.calls[0][1].thinkingLevel).toBeUndefined();
    expect(mocks.executeLlmTarget).not.toHaveBeenCalled();
  });
});
