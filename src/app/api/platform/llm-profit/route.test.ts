import { beforeEach, describe, expect, it, vi } from "vitest";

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

import { auth } from "@/lib/auth";
import { getChatD1, queryChatD1 } from "@/lib/d1Chat";
import { query } from "@/lib/db";
import { GET } from "./route";

describe("GET /api/platform/llm-profit", () => {
  beforeEach(() => {
    vi.clearAllMocks();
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

  it("aggregates D1 rows without querying non-existent displayName column", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { role: "platform_admin" } } as never);
    vi.mocked(getChatD1).mockResolvedValue({} as never);
    vi.mocked(queryChatD1).mockResolvedValue([
      {
        tenantId: "t1",
        provider: "google",
        model: "gemini-2.5-flash",
        promptTokens: 1000,
        candidatesTokens: 500,
        totalTokens: 1500,
        costUsd: 0.01,
        costIdr: 170,
        realCostUsd: 0.005,
        realCostIdr: 80,
        profitIdr: 90,
        pricingSnapshotJson: JSON.stringify({
          modelDisplay: "Wavio Fast",
          modelMarginIdr: 40,
          markupMarginIdr: 30,
          fxBufferProfitIdr: 20,
        }),
      },
      {
        tenantId: "t1",
        provider: "google",
        model: "gemini-2.5-flash",
        promptTokens: 500,
        candidatesTokens: 200,
        totalTokens: 700,
        costUsd: 0.005,
        costIdr: 80,
        realCostUsd: null,
        realCostIdr: null,
        profitIdr: null,
        pricingSnapshotJson: JSON.stringify({ modelDisplay: "Wavio Fast" }),
      },
    ]);
    vi.mocked(query).mockResolvedValue([{ id: "t1", name: "Toko Satu" }]);

    const res = await GET(new Request("http://localhost/api/platform/llm-profit?period=all"));
    expect(res.status).toBe(200);
    const executedSql = vi.mocked(queryChatD1).mock.calls[0]?.[0] ?? "";
    expect(executedSql).not.toContain("displayName");
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.totals.calls).toBe(2);
    expect(json.totals.sellCostIdr).toBe(250);
    expect(json.totals.realCostIdr).toBe(80);
    expect(json.totals.profitIdr).toBe(90);
    expect(json.totals.modelMarginIdr).toBe(40);
    expect(json.totals.markupMarginIdr).toBe(30);
    expect(json.totals.fxBufferProfitIdr).toBe(20);
    expect(json.totals.legacyRowsWithoutRealCost).toBe(1);
    expect(json.byModel).toHaveLength(1);
    expect(json.byModel[0].displayName).toBe("Wavio Fast");
    expect(json.byTenant[0].tenantName).toBe("Toko Satu");
  });

  it("aggregates Neon rows without displayName and falls back to model name on invalid snapshot", async () => {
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
      .mockResolvedValueOnce([{ id: "t2", name: "Toko Dua" }]);

    const res = await GET(new Request("http://localhost/api/platform/llm-profit?period=all"));
    expect(res.status).toBe(200);
    const executedSql = vi.mocked(query).mock.calls[0]?.[0] ?? "";
    expect(executedSql).not.toContain("displayName");
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.totals.calls).toBe(1);
    expect(json.totals.profitIdr).toBe(180);
    expect(json.totals.modelMarginIdr).toBe(0);
    expect(json.byModel[0].provider).toBe("openai");
    expect(json.byModel[0].displayName).toBe("gpt-4o-mini");
    expect(json.byTenant[0].tenantName).toBe("Toko Dua");
  });
});
