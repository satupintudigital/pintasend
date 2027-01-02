import { beforeEach, describe, expect, it, vi } from "vitest";
import { PUT } from "./route";
import { auth } from "@/lib/auth";
import { listAiPricingRules, listLlmModelMappings, upsertAiPricingRule } from "@/lib/ai/modelAliases";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/ai/modelAliases", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/ai/modelAliases")>();
  return {
    ...actual,
    deleteTenantAiPricingRule: vi.fn(),
    listAiPricingRules: vi.fn(),
    listLlmModelMappings: vi.fn(),
    upsertAiPricingRule: vi.fn(),
  };
});

const req = (body: unknown) =>
  new Request("http://localhost/api/platform/llm-pricing", {
    method: "PUT",
    body: JSON.stringify(body),
  });

describe("PUT /api/platform/llm-pricing fallbackModelId", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(auth).mockResolvedValue({
      user: { id: "pa1", role: "platform_admin" },
    } as never);
    vi.mocked(listLlmModelMappings).mockResolvedValue([
      { id: "m1", isActive: true },
      { id: "m2", isActive: true },
      { id: "mOff", isActive: false },
    ] as never);
    vi.mocked(upsertAiPricingRule).mockResolvedValue({ id: "r1" } as never);
    vi.mocked(listAiPricingRules).mockResolvedValue({
      globalRule: { usdToIdrRate: 16000, fxRateMode: "manual", fxBufferPercent: 5 },
      tenantRules: [],
    } as never);
  });

  it("rejects inactive fallbackModelId and equal default/fallback with 400", async () => {
    const rInactive = await PUT(req({ tenantId: "t1", fallbackModelId: "mOff" }));
    expect(rInactive.status).toBe(400);

    const rEqual = await PUT(req({ tenantId: "t1", defaultModelId: "m1", fallbackModelId: "m1" }));
    expect(rEqual.status).toBe(400);
    expect(upsertAiPricingRule).not.toHaveBeenCalled();
  });

  it("passes fallbackModelId to upsertAiPricingRule for tenant and nulls it for global", async () => {
    const rTenant = await PUT(
      req({ tenantId: "t1", defaultModelId: "m2", fallbackModelId: "m1", usdToIdrRate: 16000, markupPercent: 10 }),
    );
    expect(rTenant.status).toBe(200);
    expect(upsertAiPricingRule).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: "t1", defaultModelId: "m2", fallbackModelId: "m1" }),
    );

    const rGlobal = await PUT(
      req({ tenantId: null, defaultModelId: "m2", fallbackModelId: "m1", usdToIdrRate: 16000, markupPercent: 10 }),
    );
    expect(rGlobal.status).toBe(200);
    expect(upsertAiPricingRule).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: null, fallbackModelId: null }),
    );
  });
});

describe("PUT /api/platform/llm-pricing chatSummaryCreditCost", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(auth).mockResolvedValue({
      user: { id: "pa1", role: "platform_admin" },
    } as never);
    vi.mocked(listLlmModelMappings).mockResolvedValue([] as never);
    vi.mocked(upsertAiPricingRule).mockResolvedValue({ id: "r1" } as never);
    vi.mocked(listAiPricingRules).mockResolvedValue({
      globalRule: { usdToIdrRate: 16000, fxRateMode: "manual", fxBufferPercent: 5 },
      tenantRules: [],
    } as never);
  });

  it("passes chatSummaryCreditCost: 2.5 for global update", async () => {
    const res = await PUT(
      req({ tenantId: null, usdToIdrRate: 16000, markupPercent: 10, chatSummaryCreditCost: 2.5 }),
    );
    expect(res.status).toBe(200);
    expect(upsertAiPricingRule).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: null, chatSummaryCreditCost: 2.5 }),
    );
  });

  it("passes chatSummaryCreditCost: null for tenant override when empty string or null", async () => {
    const rEmpty = await PUT(
      req({ tenantId: "t1", usdToIdrRate: 16000, markupPercent: 10, chatSummaryCreditCost: "" }),
    );
    expect(rEmpty.status).toBe(200);
    expect(upsertAiPricingRule).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: "t1", chatSummaryCreditCost: null }),
    );

    const rNull = await PUT(
      req({ tenantId: "t1", usdToIdrRate: 16000, markupPercent: 10, chatSummaryCreditCost: null }),
    );
    expect(rNull.status).toBe(200);
    expect(upsertAiPricingRule).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: "t1", chatSummaryCreditCost: null }),
    );
  });

  it("passes chatSummaryCreditCost: 0 when tenant override is 0 (free)", async () => {
    const res = await PUT(
      req({ tenantId: "t1", usdToIdrRate: 16000, markupPercent: 10, chatSummaryCreditCost: 0 }),
    );
    expect(res.status).toBe(200);
    expect(upsertAiPricingRule).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: "t1", chatSummaryCreditCost: 0 }),
    );
  });

  it("passes chatSummaryCreditCost: 3 when tenant override is 3", async () => {
    const res = await PUT(
      req({ tenantId: "t1", usdToIdrRate: 16000, markupPercent: 10, chatSummaryCreditCost: 3 }),
    );
    expect(res.status).toBe(200);
    expect(upsertAiPricingRule).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: "t1", chatSummaryCreditCost: 3 }),
    );
  });
});

describe("PUT /api/platform/llm-pricing aiInsightsCreditCost", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(auth).mockResolvedValue({
      user: { id: "pa1", role: "platform_admin" },
    } as never);
    vi.mocked(listLlmModelMappings).mockResolvedValue([] as never);
    vi.mocked(upsertAiPricingRule).mockResolvedValue({ id: "r1" } as never);
    vi.mocked(listAiPricingRules).mockResolvedValue({
      globalRule: { usdToIdrRate: 16000, fxRateMode: "manual", fxBufferPercent: 5 },
      tenantRules: [],
    } as never);
  });

  it("normalizes and forwards aiInsightsCreditCost values (5, 0, 3.25, null)", async () => {
    const rGlobal = await PUT(
      req({ tenantId: null, usdToIdrRate: 16000, markupPercent: 10, aiInsightsCreditCost: 5 }),
    );
    expect(rGlobal.status).toBe(200);
    expect(upsertAiPricingRule).toHaveBeenLastCalledWith(
      expect.objectContaining({ tenantId: null, aiInsightsCreditCost: 5 }),
    );

    const rZero = await PUT(
      req({ tenantId: "t1", usdToIdrRate: 16000, markupPercent: 10, aiInsightsCreditCost: 0 }),
    );
    expect(rZero.status).toBe(200);
    expect(upsertAiPricingRule).toHaveBeenLastCalledWith(
      expect.objectContaining({ tenantId: "t1", aiInsightsCreditCost: 0 }),
    );

    const rDecimal = await PUT(
      req({ tenantId: "t1", usdToIdrRate: 16000, markupPercent: 10, aiInsightsCreditCost: 3.25 }),
    );
    expect(rDecimal.status).toBe(200);
    expect(upsertAiPricingRule).toHaveBeenLastCalledWith(
      expect.objectContaining({ tenantId: "t1", aiInsightsCreditCost: 3.25 }),
    );

    const rNull = await PUT(
      req({ tenantId: "t1", usdToIdrRate: 16000, markupPercent: 10, aiInsightsCreditCost: null }),
    );
    expect(rNull.status).toBe(200);
    expect(upsertAiPricingRule).toHaveBeenLastCalledWith(
      expect.objectContaining({ tenantId: "t1", aiInsightsCreditCost: null }),
    );
  });

  it("passes aiInsightsCreditCost: undefined when omitted from request body", async () => {
    const res = await PUT(
      req({ tenantId: "t1", usdToIdrRate: 16000, markupPercent: 10 }),
    );
    expect(res.status).toBe(200);
    const callArg = vi.mocked(upsertAiPricingRule).mock.calls[0]?.[0];
    expect(callArg).toHaveProperty("aiInsightsCreditCost", undefined);
  });

  it("passes media pricing overrides for global and tenant rules and preserves undefined when omitted", async () => {
    const rGlobal = await PUT(
      req({
        tenantId: null,
        usdToIdrRate: 16000,
        markupPercent: 10,
        aiMediaSurchargeIdr: 200,
        aiMediaCreditCost: 1.5,
        aiFaqMediaSurchargeIdr: 75,
      }),
    );
    expect(rGlobal.status).toBe(200);
    expect(upsertAiPricingRule).toHaveBeenLastCalledWith(
      expect.objectContaining({
        tenantId: null,
        aiMediaSurchargeIdr: 200,
        aiMediaCreditCost: 1.5,
        aiFaqMediaSurchargeIdr: 75,
      }),
    );

    const rTenantNull = await PUT(
      req({
        tenantId: "t1",
        usdToIdrRate: 16000,
        markupPercent: 10,
        aiMediaSurchargeIdr: "",
        aiMediaCreditCost: null,
        aiFaqMediaSurchargeIdr: 0,
      }),
    );
    expect(rTenantNull.status).toBe(200);
    expect(upsertAiPricingRule).toHaveBeenLastCalledWith(
      expect.objectContaining({
        tenantId: "t1",
        aiMediaSurchargeIdr: null,
        aiMediaCreditCost: null,
        aiFaqMediaSurchargeIdr: 0,
      }),
    );

    const rOmitted = await PUT(
      req({ tenantId: "t1", usdToIdrRate: 16000, markupPercent: 10 }),
    );
    expect(rOmitted.status).toBe(200);
    const arg = vi.mocked(upsertAiPricingRule).mock.calls[2]?.[0];
    expect(arg).toHaveProperty("aiMediaSurchargeIdr", undefined);
    expect(arg).toHaveProperty("aiMediaCreditCost", undefined);
    expect(arg).toHaveProperty("aiFaqMediaSurchargeIdr", undefined);
  });
});
