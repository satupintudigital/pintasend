import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AiFeatureRouteRecord, AiPricingRule, LlmModelMapping } from "./modelAliases";

const mocks = vi.hoisted(() => ({
  listLlmModelMappings: vi.fn<() => Promise<LlmModelMapping[]>>(),
  listAiPricingRules: vi.fn<() => Promise<{ globalRule: AiPricingRule; tenantRules: AiPricingRule[] }>>(),
  listAiFeatureModelRoutes: vi.fn<() => Promise<AiFeatureRouteRecord[]>>(),
  getAiBotConfig: vi.fn(),
  executeLlmTarget: vi.fn(),
}));

vi.mock("./knowledgeStore", () => ({
  getAiBotConfig: mocks.getAiBotConfig,
}));

vi.mock("./modelAliases", () => ({
  listLlmModelMappings: mocks.listLlmModelMappings,
  listAiPricingRules: mocks.listAiPricingRules,
  listAiFeatureModelRoutes: mocks.listAiFeatureModelRoutes,
}));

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
  });

  it("returns null and 503 error when no active models exist", async () => {
    mocks.listLlmModelMappings.mockResolvedValue([makeModel({ id: "m1", realModel: "off", isActive: false })]);
    const resolved = await resolveLlmTarget({ tenantId: "t1", feature: "auto_reply" });
    expect(resolved).toBeNull();

    const res = await callLlmJson({ prompt: "hi", tenantId: "t1", feature: "auto_reply" });
    expect(res.ok).toBe(false);
    expect(res.provider).toBe("unknown");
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
});
