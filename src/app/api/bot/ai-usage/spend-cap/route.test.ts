import { beforeEach, describe, expect, it, vi } from "vitest";
import { PUT } from "./route";
import { auth } from "@/lib/auth";
import { resolveEffectiveAiPricing } from "@/lib/ai/modelAliases";
import { checkTenantSpendCap } from "@/lib/ai/spendCap";
import { query } from "@/lib/db";

vi.mock("@/lib/auth", () => ({
  auth: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  query: vi.fn().mockResolvedValue([]),
}));

vi.mock("@/lib/ai/modelAliases", () => ({
  resolveEffectiveAiPricing: vi.fn(),
}));

vi.mock("@/lib/ai/spendCap", () => ({
  checkTenantSpendCap: vi.fn(),
}));

describe("PUT /api/bot/ai-usage/spend-cap", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(resolveEffectiveAiPricing).mockResolvedValue({
      source: "global",
      usdToIdrRate: 16000,
      markupPercent: 0,
      overrideInputPer1MUsd: null,
      overrideOutputPer1MUsd: null,
      monthlySpendCapIdr: 500_000,
    });
    vi.mocked(checkTenantSpendCap).mockResolvedValue({
      allowed: true,
      exceeded: false,
      capIdr: 250_000,
      platformCapIdr: 500_000,
      tenantCapIdr: 250_000,
      spentIdr: 10_000,
      remainingIdr: 240_000,
      percentUsed: 4,
      month: "2026-12",
      updatedAt: "2026-12-18T06:00:00.000Z",
    });
  });

  it("rejects non-billing roles with 403", async () => {
    vi.mocked(auth).mockResolvedValueOnce({
      user: { id: "u1", tenantId: "t1", role: "supervisor" },
    } as never);
    const res = await PUT(
      new Request("https://pintasend.test/api/bot/ai-usage/spend-cap", {
        method: "PUT",
        body: JSON.stringify({ monthlySpendCapIdr: 250000 }),
      }),
    );
    expect(res.status).toBe(403);
  });

  it("rejects cap above platform limit (Rp 500.000)", async () => {
    vi.mocked(auth).mockResolvedValueOnce({
      user: { id: "u1", tenantId: "t1", role: "owner" },
    } as never);
    const res = await PUT(
      new Request("https://pintasend.test/api/bot/ai-usage/spend-cap", {
        method: "PUT",
        body: JSON.stringify({ monthlySpendCapIdr: 750000 }),
      }),
    );
    expect(res.status).toBe(400);
    expect(query).not.toHaveBeenCalled();
  });

  it("saves valid tenant spend cap and returns updated status", async () => {
    vi.mocked(auth).mockResolvedValueOnce({
      user: { id: "u1", tenantId: "t1", role: "tenant_admin" },
    } as never);
    const res = await PUT(
      new Request("https://pintasend.test/api/bot/ai-usage/spend-cap", {
        method: "PUT",
        body: JSON.stringify({ monthlySpendCapIdr: 250000 }),
      }),
    );
    expect(res.status).toBe(200);
    expect(query).toHaveBeenCalledWith(
      'UPDATE "Tenant" SET "aiSpendCapIdr" = $1 WHERE id = $2',
      [250000, "t1"],
    );
  });
});
