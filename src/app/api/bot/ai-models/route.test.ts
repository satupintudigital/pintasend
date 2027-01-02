import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";
import { auth } from "@/lib/auth";
import { listLlmModelMappings } from "@/lib/ai/modelAliases";
import { getTenantConfig } from "@/lib/tenantConfig";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/ai/modelAliases", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/ai/modelAliases")>();
  return { ...actual, listLlmModelMappings: vi.fn() };
});
vi.mock("@/lib/tenantConfig", () => ({ getTenantConfig: vi.fn() }));

describe("GET /api/bot/ai-models", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getTenantConfig).mockResolvedValue(null as never);
  });

  it("returns 401 when unauthenticated", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    const res = await GET();
    expect(res.status).toBe(401);
  });

  it("returns 403 when user lacks bot:manage", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: { id: "u1", tenantId: "t1", role: "agent" },
    } as never);
    const res = await GET();
    expect(res.status).toBe(403);
  });

  it("returns only active models with strictly whitelabeled keys", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: { id: "u1", tenantId: "t1", role: "owner" },
    } as never);
    vi.mocked(listLlmModelMappings).mockResolvedValue([
      {
        id: "m1",
        provider: "google",
        realModel: "gemini-3.1-flash-lite",
        displayName: "Basic LLM",
        inputCostPer1MUsd: 5,
        outputCostPer1MUsd: 10,
        realInputCostPer1MUsd: 0.25,
        realOutputCostPer1MUsd: 1.5,
        isDefault: true,
        baseUrl: "https://secret.example",
        apiKeyEnv: "GEMINI_API_KEY",
        isActive: true,
        createdAt: "",
        updatedAt: "",
      },
      {
        id: "m2",
        provider: "openai",
        realModel: "gpt-secret",
        displayName: "Hidden LLM",
        inputCostPer1MUsd: 1,
        outputCostPer1MUsd: 2,
        realInputCostPer1MUsd: 0.5,
        realOutputCostPer1MUsd: 1,
        isDefault: false,
        baseUrl: null,
        apiKeyEnv: null,
        isActive: false,
        createdAt: "",
        updatedAt: "",
      },
      {
        id: "m3",
        provider: "google",
        realModel: "gemini-4-helium",
        displayName: "Insight Pro",
        inputCostPer1MUsd: 25,
        outputCostPer1MUsd: 60,
        realInputCostPer1MUsd: 1.5,
        realOutputCostPer1MUsd: 7.5,
        isDefault: false,
        baseUrl: null,
        apiKeyEnv: null,
        aiWeight: 28,
        allowedFeaturesJson: '["ai_insights","ocr_vision"]',
        isActive: true,
        createdAt: "",
        updatedAt: "",
      },
    ]);

    const res = await GET();
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean; promoActive: boolean; models: Array<Record<string, unknown>> };
    expect(json.ok).toBe(true);
    expect(json.promoActive).toBe(false);
    expect(json.models).toEqual([
      {
        id: "m1",
        displayName: "Basic LLM",
        isDefault: true,
        aiWeight: 1,
        effectiveAiWeight: 1,
        promoApplied: false,
      },
    ]);
    expect(Object.keys(json.models[0]).sort()).toEqual([
      "aiWeight",
      "displayName",
      "effectiveAiWeight",
      "id",
      "isDefault",
      "promoApplied",
    ]);
  });
});
