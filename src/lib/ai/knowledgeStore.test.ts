import { beforeEach, describe, expect, it, vi } from "vitest";

const getChatD1Mock = vi.fn();
const queryChatD1Mock = vi.fn();
const queryChatD1OneMock = vi.fn();
const queryD1Mock = vi.fn();
const queryMock = vi.fn();
const queryOneMock = vi.fn();

vi.mock("@/lib/d1Chat", () => ({
  getChatD1: (...args: unknown[]) => getChatD1Mock(...args),
  queryChatD1: (...args: unknown[]) => queryChatD1Mock(...args),
  queryChatD1One: (...args: unknown[]) => queryChatD1OneMock(...args),
}));

vi.mock("@/lib/d1", () => ({
  queryD1: (...args: unknown[]) => queryD1Mock(...args),
}));

vi.mock("@/lib/db", () => ({
  query: (...args: unknown[]) => queryMock(...args),
  queryOne: (...args: unknown[]) => queryOneMock(...args),
}));

vi.mock("./modelAliases", () => ({
  listLlmModelMappings: vi.fn().mockResolvedValue([]),
  resolveEffectiveAiPricing: vi.fn().mockResolvedValue({
    usdToIdrRate: 16000,
    markupPercent: 0,
  }),
  resolveMaskedModel: vi.fn((model: string) => ({ displayName: model })),
  sanitizeAiErrorForTenant: vi.fn((msg: string | null) => msg),
}));

import { estimateAiTokenCost, getAiUsageSummary } from "./knowledgeStore";

describe("estimateAiTokenCost", () => {
  it("calculates USD and IDR billing estimates for flash-lite model", () => {
    // 1M input ($0.075) + 1M output ($0.30) = $0.375 -> Rp 6000
    const res = estimateAiTokenCost("gemini-3.5-flash-lite", 1_000_000, 1_000_000);
    expect(res.estimatedCostUsd).toBe(0.375);
    expect(res.estimatedCostIdr).toBe(6000);
  });

  it("handles zero or negative token counts safely", () => {
    const res = estimateAiTokenCost("gemini-3.5-flash-lite", -10, 0);
    expect(res.estimatedCostUsd).toBe(0);
    expect(res.estimatedCostIdr).toBe(0);
  });

  it("applies custom markupPercent, usdToIdrRate, and rate overrides", () => {
    // 1M input ($0.10) + 1M output ($0.40) = $0.50 * 1.20 (20% markup) = $0.60 * 17000 = Rp 10200
    const res = estimateAiTokenCost("gemini-3.5-flash-lite", 1_000_000, 1_000_000, {
      overrideInputPer1MUsd: 0.1,
      overrideOutputPer1MUsd: 0.4,
      markupPercent: 20,
      usdToIdrRate: 17000,
    });
    expect(res.estimatedCostUsd).toBe(0.6);
    expect(res.estimatedCostIdr).toBe(10200);
  });
});

describe("getAiUsageSummary", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    queryChatD1Mock.mockResolvedValue([]);
    queryChatD1OneMock.mockResolvedValue({
      totalCalls: 0,
      totalPromptTokens: 0,
      totalCandidatesTokens: 0,
      totalTokens: 0,
    });
    queryD1Mock.mockResolvedValue([]);
    queryMock.mockResolvedValue([]);
    queryOneMock.mockResolvedValue({
      totalCalls: "0",
      totalPromptTokens: "0",
      totalCandidatesTokens: "0",
      totalTokens: "0",
    });
  });

  it("filters out ai_insights_sandbox on D1 branch", async () => {
    getChatD1Mock.mockResolvedValue({});

    await getAiUsageSummary("t1", { page: 1, pageSize: 10 });

    expect(queryChatD1OneMock).toHaveBeenCalledTimes(1);
    const sql = queryChatD1OneMock.mock.calls[0]?.[0] as string;
    expect(sql).toContain("l.feature != 'ai_insights_sandbox'");
  });

  it("filters out ai_insights_sandbox on PG branch", async () => {
    getChatD1Mock.mockResolvedValue(null);

    await getAiUsageSummary("t1", { page: 1, pageSize: 10 });

    expect(queryOneMock).toHaveBeenCalledTimes(1);
    const sql = queryOneMock.mock.calls[0]?.[0] as string;
    expect(sql).toContain("l.feature != 'ai_insights_sandbox'");
  });
});
