import { beforeEach, describe, expect, it, vi } from "vitest";
import { PUT } from "./route";
import { auth } from "@/lib/auth";
import { listAiPricingRules, listLlmModelMappings, upsertAiPricingRule } from "@/lib/ai/modelAliases";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/ai/modelAliases", () => ({
  deleteTenantAiPricingRule: vi.fn(),
  listAiPricingRules: vi.fn(),
  listLlmModelMappings: vi.fn(),
  upsertAiPricingRule: vi.fn(),
}));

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
