import { beforeEach, describe, expect, it, vi } from "vitest";
import { getAiUsageSummary, resolveAiUsageDateRange } from "./knowledgeStore";
import { getChatD1, queryChatD1, queryChatD1One } from "@/lib/d1Chat";
import { query, queryOne } from "@/lib/db";

vi.mock("@/lib/d1Chat", () => ({
  getChatD1: vi.fn(),
  queryChatD1: vi.fn().mockResolvedValue([]),
  queryChatD1One: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  query: vi.fn().mockResolvedValue([]),
  queryOne: vi.fn().mockResolvedValue(null),
}));

vi.mock("@/lib/d1", () => ({
  queryD1: vi.fn().mockResolvedValue([]),
}));

vi.mock("@/lib/cache/kv", () => ({
  kvDelete: vi.fn().mockResolvedValue(undefined),
  kvGetRaw: vi.fn().mockResolvedValue(null),
  kvPutRaw: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("./modelAliases", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./modelAliases")>();
  return {
    ...actual,
    listLlmModelMappings: vi.fn().mockResolvedValue([]),
    resolveEffectiveAiPricing: vi.fn().mockResolvedValue({
      source: "global",
      usdToIdrRate: 16000,
      markupPercent: 0,
      overrideInputPer1MUsd: null,
      overrideOutputPer1MUsd: null,
    }),
  };
});

describe("AI usage daily/monthly filters & pagination", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("resolves daily, monthly, and custom date ranges in WIB (UTC+7)", () => {
    const daily = resolveAiUsageDateRange({ period: "daily", date: "2026-12-18" });
    expect(daily).toEqual({
      startIso: "2026-12-17T17:00:00.000Z",
      endIso: "2026-12-18T17:00:00.000Z",
    });

    const monthly = resolveAiUsageDateRange({ period: "monthly", month: "2026-12" });
    expect(monthly).toEqual({
      startIso: "2026-11-30T17:00:00.000Z",
      endIso: "2026-12-31T17:00:00.000Z",
    });

    const custom = resolveAiUsageDateRange({
      period: "custom",
      startDate: "2026-12-01",
      endDate: "2026-12-05",
    });
    expect(custom).toEqual({
      startIso: "2026-11-30T17:00:00.000Z",
      endIso: "2026-12-05T17:00:00.000Z",
    });
  });

  it("applies period, feature, status, search filters and returns dailyBreakdown + pagination in D1", async () => {
    vi.mocked(getChatD1).mockResolvedValue({} as never);
    vi.mocked(queryChatD1One).mockResolvedValueOnce({
      totalCalls: 25,
      totalPromptTokens: 25000,
      totalCandidatesTokens: 5000,
      totalTokens: 30000,
    });

    vi.mocked(queryChatD1)
      .mockResolvedValueOnce([
        {
          feature: "auto_reply",
          model: "gemini-3.5-flash-lite",
          calls: 25,
          promptTokens: 25000,
          candidatesTokens: 5000,
          totalTokens: 30000,
          snapshottedCostUsd: 0.05,
          snapshottedCostIdr: 800,
          legacyPromptTokens: 0,
          legacyCandidatesTokens: 0,
        },
      ])
      .mockResolvedValueOnce([
        {
          date: "2026-12-18",
          model: "gemini-3.5-flash-lite",
          calls: 25,
          promptTokens: 25000,
          candidatesTokens: 5000,
          totalTokens: 30000,
          snapshottedCostUsd: 0.05,
          snapshottedCostIdr: 800,
          legacyPromptTokens: 0,
          legacyCandidatesTokens: 0,
        },
      ])
      .mockResolvedValueOnce([
        {
          id: "log-2",
          feature: "auto_reply",
          model: "gemini-3.5-flash-lite",
          promptTokens: 1000,
          candidatesTokens: 200,
          totalTokens: 1200,
          latencyMs: 250,
          status: "success",
          errorMessage: null,
          inputPreview: "harga paket",
          outputPreview: "Paket mulai 199rb",
          conversationId: "c1",
          contactName: "Budi",
          userId: null,
          costUsd: 0.002,
          costIdr: 32,
          createdAt: "2026-12-18T05:00:00Z",
        },
      ]);

    const res = await getAiUsageSummary("t1", {
      period: "monthly",
      month: "2026-12",
      feature: "auto_reply",
      status: "success",
      search: "harga",
      page: 2,
      pageSize: 10,
    });

    expect(res.pagination).toEqual({
      page: 2,
      pageSize: 10,
      total: 25,
      totalPages: 3,
    });
    expect(res.dailyBreakdown).toHaveLength(1);
    expect(res.dailyBreakdown[0]).toMatchObject({
      date: "2026-12-18",
      calls: 25,
      estimatedCostIdr: 800,
    });
    expect(queryChatD1).toHaveBeenCalledWith(
      expect.stringContaining('LIMIT ?'),
      expect.arrayContaining([10, 10]),
      expect.anything(),
    );
  });

  it("supports Neon PostgreSQL path with dailyBreakdown and pagination", async () => {
    vi.mocked(getChatD1).mockResolvedValue(null);
    vi.mocked(queryOne).mockResolvedValueOnce({
      totalCalls: "12",
      totalPromptTokens: "12000",
      totalCandidatesTokens: "2400",
      totalTokens: "14400",
    });

    vi.mocked(query)
      .mockResolvedValueOnce([]) // byFeature
      .mockResolvedValueOnce([]); // recentRows

    const res = await getAiUsageSummary("t1", {
      period: "daily",
      date: "2026-12-18",
      page: 1,
      pageSize: 20,
    });

    expect(res.pagination).toEqual({
      page: 1,
      pageSize: 20,
      total: 12,
      totalPages: 1,
    });
    expect(res.dailyBreakdown).toEqual([]);
  });
});
