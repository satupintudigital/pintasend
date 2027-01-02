import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";
import { auth } from "@/lib/auth";
import { getAiUsageSummary } from "@/lib/ai/knowledgeStore";
import { getLatestPricingNoticeForTenant } from "@/lib/ai/modelAliases";
import { DEMO_PLAN_ID } from "@/lib/demoTrial";
import { getTenantActivation } from "@/lib/tenantGate";

vi.mock("@/lib/auth", () => ({
  auth: vi.fn(),
}));

vi.mock("@/lib/quota", () => ({
  checkAiReplyQuota: vi.fn().mockResolvedValue({ ok: true, used: 12, max: 50 }),
}));

vi.mock("@/lib/tenantGate", () => ({
  getTenantActivation: vi.fn(),
}));

vi.mock("@/lib/ai/knowledgeStore", () => ({
  getAiUsageSummary: vi.fn(),
}));

vi.mock("@/lib/ai/modelAliases", () => ({
  getLatestPricingNoticeForTenant: vi.fn(),
}));

vi.mock("@/lib/ai/spendCap", () => ({
  checkTenantSpendCap: vi.fn().mockResolvedValue({
    allowed: true,
    exceeded: false,
    capIdr: 500000,
    spentIdr: 10000,
    remainingIdr: 490000,
    percentUsed: 2,
    month: "2026-12",
  }),
}));

const sampleSummary = {
  totalCalls: 5,
  totalPromptTokens: 1000,
  totalCandidatesTokens: 200,
  totalTokens: 1200,
  estimatedCostUsd: 0.012,
  estimatedCostIdr: 192,
  pricing: { source: "global", usdToIdrRate: 16000, markupPercent: 0 },
  byFeature: [
    {
      feature: "auto_reply",
      model: "Basic LLM",
      calls: 5,
      promptTokens: 1000,
      candidatesTokens: 200,
      totalTokens: 1200,
      estimatedCostUsd: 0.012,
      estimatedCostIdr: 192,
    },
  ],
  dailyBreakdown: [
    {
      date: "2026-12-18",
      calls: 5,
      promptTokens: 1000,
      candidatesTokens: 200,
      totalTokens: 1200,
      estimatedCostUsd: 0.012,
      estimatedCostIdr: 192,
    },
  ],
  recentLogs: [
    {
      id: "log-1",
      feature: "auto_reply",
      model: "Basic LLM",
      promptTokens: 200,
      candidatesTokens: 40,
      totalTokens: 240,
      latencyMs: 300,
      status: "success",
      errorMessage: null,
      inputPreview: "hi",
      outputPreview: "hello",
      conversationId: "c1",
      contactName: "Budi",
      userName: null,
      createdAt: "2026-12-18T05:00:00Z",
      estimatedCostUsd: 0.0024,
      estimatedCostIdr: 38,
      weight: 2,
      mediaCount: 1,
      mediaSurchargeIdr: 150,
      mediaCreditBonus: 1,
      mediaItems: [{ url: "https://pintasend.id/api/media/kb/t1/wedding.jpg", caption: "Wedding" }],
    },
  ],
  pagination: { page: 1, pageSize: 20, total: 5, totalPages: 1 },
};

describe("GET /api/bot/ai-usage role scoping", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAiUsageSummary).mockResolvedValue(sampleSummary as never);
    vi.mocked(getTenantActivation).mockResolvedValue({
      activatedAt: "2026-12-01T00:00:00Z",
      suspendedAt: null,
      planId: "plan-paid",
      trialEndsAt: null,
      trialExpired: false,
      pending: false,
    });
    vi.mocked(getLatestPricingNoticeForTenant).mockResolvedValue({
      changeId: "chg-1",
      scope: "global",
      summaryText: "Kurs berubah",
      createdAt: "2026-12-18T01:00:00Z",
    });
  });

  it("redacts cost, pricing, and pricingNotice for supervisor (non-billing role)", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: { id: "u1", tenantId: "t1", role: "supervisor" },
    } as never);

    const res = await GET(new Request("https://pintasend.test/api/bot/ai-usage?period=monthly"));
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean; data: Record<string, unknown> };

    expect(json.data.canViewCost).toBe(false);
    expect(json.data.estimatedCostUsd).toBeNull();
    expect(json.data.estimatedCostIdr).toBeNull();
    expect(json.data.pricingNotice).toBeNull();
    expect(getLatestPricingNoticeForTenant).not.toHaveBeenCalled();
    expect((json.data.byFeature as Array<Record<string, unknown>>)[0].estimatedCostIdr).toBeUndefined();
    expect((json.data.recentLogs as Array<Record<string, unknown>>)[0].estimatedCostIdr).toBeUndefined();
    expect((json.data.recentLogs as Array<Record<string, unknown>>)[0].mediaSurchargeIdr).toBeUndefined();
    expect((json.data.recentLogs as Array<Record<string, unknown>>)[0].mediaCount).toBe(1);
    expect((json.data.recentLogs as Array<Record<string, unknown>>)[0].weight).toBe(2);
    expect((json.data.recentLogs as Array<Record<string, unknown>>)[0].mediaItems).toEqual([
      { url: "https://pintasend.id/api/media/kb/t1/wedding.jpg", caption: "Wedding" },
    ]);
  });

  it("includes cost and pricingNotice for owner (billing role)", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: { id: "u1", tenantId: "t1", role: "owner" },
    } as never);

    const res = await GET(new Request("https://pintasend.test/api/bot/ai-usage?period=monthly"));
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean; data: Record<string, unknown> };

    expect(json.data.canViewCost).toBe(true);
    expect(json.data.accountContext).toEqual({
      isDemo: false,
      trialEndsAt: null,
      trialExpired: false,
    });
    expect(json.data.estimatedCostIdr).toBe(192);
    expect(json.data.pricingNotice).toMatchObject({ changeId: "chg-1" });
    expect((json.data.recentLogs as Array<Record<string, unknown>>)[0].estimatedCostIdr).toBe(38);
    expect((json.data.recentLogs as Array<Record<string, unknown>>)[0].mediaSurchargeIdr).toBe(150);
    expect((json.data.recentLogs as Array<Record<string, unknown>>)[0].mediaCount).toBe(1);
    expect((json.data.recentLogs as Array<Record<string, unknown>>)[0].weight).toBe(2);
    expect((json.data.recentLogs as Array<Record<string, unknown>>)[0].mediaItems).toEqual([
      { url: "https://pintasend.id/api/media/kb/t1/wedding.jpg", caption: "Wedding" },
    ]);
  });

  it("marks accountContext.isDemo and suppresses pricingNotice for Demo 14 Hari tenant", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: { id: "u1", tenantId: "t-demo", role: "owner" },
    } as never);
    vi.mocked(getTenantActivation).mockResolvedValueOnce({
      activatedAt: "2026-12-22T01:55:22.542Z",
      suspendedAt: null,
      planId: DEMO_PLAN_ID,
      trialEndsAt: "2027-01-05T01:55:22.268Z",
      trialExpired: false,
      pending: false,
    });

    const res = await GET(new Request("https://pintasend.test/api/bot/ai-usage?period=monthly"));
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean; data: Record<string, unknown> };

    expect(json.data.canViewCost).toBe(true);
    expect(json.data.accountContext).toEqual({
      isDemo: true,
      trialEndsAt: "2027-01-05T01:55:22.268Z",
      trialExpired: false,
    });
    expect(json.data.dailyAiQuota).toEqual({ used: 12, max: 50 });
    expect(json.data.pricingNotice).toBeNull();
    expect(getLatestPricingNoticeForTenant).not.toHaveBeenCalled();
  });
});
