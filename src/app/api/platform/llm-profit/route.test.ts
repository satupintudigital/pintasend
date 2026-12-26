import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEMO_PLAN_ID } from "@/lib/demoTrial";
import { PLATFORM_INTERNAL_TENANT_IDS } from "@/lib/platform";

vi.mock("@/lib/auth", () => ({
  auth: vi.fn(),
}));
vi.mock("@/lib/d1Chat", () => ({
  getChatD1: vi.fn(),
  queryChatD1: vi.fn(),
}));
vi.mock("@/lib/db", () => ({
  query: vi.fn(),
}));
vi.mock("@/lib/ai/modelAliases", () => ({
  listLlmModelMappings: vi.fn(),
  listAiPricingRules: vi.fn(),
}));

import { auth } from "@/lib/auth";
import { listAiPricingRules, listLlmModelMappings } from "@/lib/ai/modelAliases";
import { getChatD1, queryChatD1 } from "@/lib/d1Chat";
import { query } from "@/lib/db";
import { GET } from "./route";

const INTERNAL_ID = PLATFORM_INTERNAL_TENANT_IDS[0];

describe("GET /api/platform/llm-profit", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(listLlmModelMappings).mockResolvedValue([
      {
        id: "m1",
        provider: "google",
        realModel: "gemini-3.5-flash-lite",
        displayName: "Medium LLM",
        inputCostPer1MUsd: 7.5,
        outputCostPer1MUsd: 15,
        realInputCostPer1MUsd: 0.3,
        realOutputCostPer1MUsd: 2.5,
        isDefault: false,
        baseUrl: null,
        apiKeyEnv: null,
        isActive: true,
        createdAt: "",
        updatedAt: "",
      },
    ]);
    vi.mocked(listAiPricingRules).mockResolvedValue({
      globalRule: {
        id: "g1",
        tenantId: null,
        usdToIdrRate: 20000,
        baseUsdToIdrRate: 18480,
        fxRateMode: "auto_bank",
        fxBankCode: "bca",
        fxBufferPercent: 5,
        fxRateType: "e-rate",
        fxFetchedDate: "2026-12-27",
        fxFetchedAt: null,
        markupPercent: 45,
        overrideInputPer1MUsd: null,
        overrideOutputPer1MUsd: null,
        monthlySpendCapIdr: 500000,
        defaultModelId: null,
        notes: null,
        createdAt: "",
        updatedAt: "",
      },
      tenantRules: [],
    });
  });

  it("returns 401 when unauthenticated", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    const res = await GET(new Request("http://localhost/api/platform/llm-profit"));
    expect(res.status).toBe(401);
  });

  it("returns 403 when user is not platform_admin", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { role: "owner" } } as never);
    const res = await GET(new Request("http://localhost/api/platform/llm-profit"));
    expect(res.status).toBe(403);
  });

  it("separates paid, lead (demo/trial), and internal tenants and estimates legacy modal cost", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { role: "platform_admin" } } as never);
    vi.mocked(getChatD1).mockResolvedValue({} as never);
    vi.mocked(queryChatD1).mockResolvedValue([
      // Paid tenant with real cost recorded
      {
        tenantId: "t-paid",
        provider: "google",
        model: "gemini-3.5-flash-lite",
        promptTokens: 1000,
        candidatesTokens: 500,
        totalTokens: 1500,
        costUsd: 0.01,
        costIdr: 200,
        realCostUsd: 0.005,
        realCostIdr: 80,
        profitIdr: 120,
        pricingSnapshotJson: JSON.stringify({
          modelDisplay: "Medium LLM",
          modelMarginIdr: 60,
          markupMarginIdr: 40,
          fxBufferProfitIdr: 20,
        }),
      },
      // Paid legacy row (realCostUsd null) -> estimate using Medium LLM (0.3/2.5) * ceil(18480*1.05=19404)
      // (100000*0.3 + 20000*2.5)/1e6 = 0.08 USD -> round(0.08 * 19404) = 1552 IDR
      {
        tenantId: "t-paid",
        provider: null,
        model: "gemini-3.5-flash-lite",
        promptTokens: 100000,
        candidatesTokens: 20000,
        totalTokens: 120000,
        costUsd: 0.1,
        costIdr: 3000,
        realCostUsd: null,
        realCostIdr: null,
        profitIdr: null,
        pricingSnapshotJson: JSON.stringify({ modelDisplay: "Medium LLM" }),
      },
      // Demo 14 Hari lead tenant (legacy row)
      // (100000*0.3 + 0)/1e6 = 0.03 USD -> round(0.03 * 19404) = 582 IDR
      {
        tenantId: "t-lead",
        provider: null,
        model: "gemini-3.5-flash-lite",
        promptTokens: 100000,
        candidatesTokens: 0,
        totalTokens: 100000,
        costUsd: 0.05,
        costIdr: 1500,
        realCostUsd: null,
        realCostIdr: null,
        profitIdr: null,
        pricingSnapshotJson: JSON.stringify({ modelDisplay: "Basic LLM" }),
      },
      // Internal seed tenant (legacy row, unmapped model -> estimate 0)
      {
        tenantId: INTERNAL_ID,
        provider: "google",
        model: "unknown-old-model",
        promptTokens: 1000,
        candidatesTokens: 500,
        totalTokens: 1500,
        costUsd: 0.01,
        costIdr: 500,
        realCostUsd: null,
        realCostIdr: null,
        profitIdr: null,
        pricingSnapshotJson: null,
      },
    ]);
    vi.mocked(query).mockResolvedValue([
      { id: "t-paid", name: "Toko Berbayar", planId: "plan-latte", trialEndsAt: null },
      { id: "t-lead", name: "ITSI Demo", planId: DEMO_PLAN_ID, trialEndsAt: "2027-01-05T00:00:00Z" },
      { id: INTERNAL_ID, name: "PintaSend Demo", planId: "plan-mocha", trialEndsAt: null },
    ]);

    const res = await GET(new Request("http://localhost/api/platform/llm-profit?period=all"));
    expect(res.status).toBe(200);
    const executedSql = vi.mocked(queryChatD1).mock.calls[0]?.[0] ?? "";
    expect(executedSql).not.toContain("displayName");

    const json = await res.json();
    expect(json.ok).toBe(true);
    // Paid-only revenue & profit
    expect(json.totals.calls).toBe(2);
    expect(json.totals.sellCostIdr).toBe(3200);
    expect(json.totals.realCostIdr).toBe(80 + 1552);
    expect(json.totals.profitIdr).toBe(120 + (3000 - 1552));
    expect(json.totals.modelMarginIdr).toBe(60);
    expect(json.totals.markupMarginIdr).toBe(40);
    expect(json.totals.fxBufferProfitIdr).toBe(20);
    expect(json.totals.legacyRowsWithoutRealCost).toBe(3);
    expect(json.totals.estimatedLegacyCount).toBe(2);

    // Non-revenue buckets
    expect(json.costLeads.calls).toBe(1);
    expect(json.costLeads.realCostIdr).toBe(582);
    expect(json.costLeads.estimatedCostIdr).toBe(582);
    expect(json.costLeads.simulatedBillIdr).toBe(1500);

    expect(json.costInternal.calls).toBe(1);
    expect(json.costInternal.realCostIdr).toBe(0);
    expect(json.costInternal.simulatedBillIdr).toBe(500);

    expect(json.estimatedBaseFxRate).toBe(19404);

    // byTenant marks billingClass and keeps sellCostIdr/profitIdr = 0 for non-paid
    const leadRow = json.byTenant.find((t: { tenantId: string }) => t.tenantId === "t-lead");
    expect(leadRow.billingClass).toBe("lead");
    expect(leadRow.sellCostIdr).toBe(0);
    expect(leadRow.profitIdr).toBe(0);
    expect(leadRow.simulatedBillIdr).toBe(1500);
    expect(leadRow.realCostIdr).toBe(582);

    const internalRow = json.byTenant.find((t: { tenantId: string }) => t.tenantId === INTERNAL_ID);
    expect(internalRow.billingClass).toBe("internal");
    expect(internalRow.sellCostIdr).toBe(0);
    expect(internalRow.profitIdr).toBe(0);
    expect(internalRow.simulatedBillIdr).toBe(500);

    const paidRow = json.byTenant.find((t: { tenantId: string }) => t.tenantId === "t-paid");
    expect(paidRow.billingClass).toBe("paid");
    expect(paidRow.sellCostIdr).toBe(3200);
  });

  it("aggregates Neon rows without displayName and treats trialEndsAt tenant as lead", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { role: "platform_admin" } } as never);
    vi.mocked(getChatD1).mockResolvedValue(null);
    vi.mocked(query)
      .mockResolvedValueOnce([
        {
          tenantId: "t2",
          provider: "openai",
          model: "gpt-4o-mini",
          promptTokens: 2000,
          candidatesTokens: 1000,
          totalTokens: 3000,
          costUsd: 0.02,
          costIdr: 340,
          realCostUsd: 0.01,
          realCostIdr: 160,
          profitIdr: 180,
          pricingSnapshotJson: "{invalid-json",
        },
      ])
      .mockResolvedValueOnce([
        { id: "t2", name: "Trial Tenant", planId: "plan-other", trialEndsAt: "2027-01-10T00:00:00Z" },
      ]);

    const res = await GET(new Request("http://localhost/api/platform/llm-profit?period=all"));
    expect(res.status).toBe(200);
    const executedSql = vi.mocked(query).mock.calls[0]?.[0] ?? "";
    expect(executedSql).not.toContain("displayName");
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.totals.calls).toBe(0);
    expect(json.totals.profitIdr).toBe(0);
    expect(json.costLeads.calls).toBe(1);
    expect(json.costLeads.realCostIdr).toBe(160);
    expect(json.costLeads.simulatedBillIdr).toBe(340);
    expect(json.byModel[0].provider).toBe("openai");
    expect(json.byModel[0].displayName).toBe("gpt-4o-mini");
    expect(json.byTenant[0].tenantName).toBe("Trial Tenant");
    expect(json.byTenant[0].billingClass).toBe("lead");
  });
});
