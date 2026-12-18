import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  acknowledgePricingNotice,
  getLatestPricingNoticeForTenant,
  upsertAiPricingRule,
  updateLlmModelMapping,
} from "./modelAliases";
import { query, queryOne } from "@/lib/db";

vi.mock("@/lib/db", () => ({
  query: vi.fn().mockResolvedValue([]),
  queryOne: vi.fn().mockResolvedValue(null),
}));

vi.mock("@/lib/cache/kv", () => ({
  kvDelete: vi.fn().mockResolvedValue(undefined),
  kvGetRaw: vi.fn().mockResolvedValue(null),
  kvPutRaw: vi.fn().mockResolvedValue(undefined),
}));

describe("AI pricing change log & tenant notice", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("logs a global pricing change when upsertAiPricingRule updates global rule", async () => {
    vi.mocked(queryOne)
      .mockResolvedValueOnce({
        id: "00000000-0000-7000-8000-000000000950",
        tenantId: null,
        usdToIdrRate: 16000,
        markupPercent: 0,
        overrideInputPer1MUsd: null,
        overrideOutputPer1MUsd: null,
        notes: null,
        createdAt: "2026-12-18T00:00:00Z",
        updatedAt: "2026-12-18T00:00:00Z",
      })
      .mockResolvedValueOnce({
        id: "00000000-0000-7000-8000-000000000950",
        tenantId: null,
        usdToIdrRate: 16500,
        markupPercent: 25,
        overrideInputPer1MUsd: null,
        overrideOutputPer1MUsd: null,
        notes: "Kenaikan kurs",
        createdAt: "2026-12-18T00:00:00Z",
        updatedAt: "2026-12-18T01:00:00Z",
      });

    await upsertAiPricingRule({
      tenantId: null,
      usdToIdrRate: 16500,
      markupPercent: 25,
      notes: "Kenaikan kurs",
    });

    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO "AiPricingChangeLog"'),
      expect.arrayContaining(["global", null, null, expect.stringContaining("Kurs USD/IDR")]),
    );
  });

  it("logs sanitized modelDisplay (never realModel) when updateLlmModelMapping updates price", async () => {
    vi.mocked(queryOne)
      .mockResolvedValueOnce({
        id: "m1",
        provider: "google",
        realModel: "gemini-3.5-flash-lite",
        displayName: "Basic LLM",
        inputCostPer1MUsd: 0.075,
        outputCostPer1MUsd: 0.3,
        isActive: true,
        createdAt: "2026-12-18T00:00:00Z",
        updatedAt: "2026-12-18T00:00:00Z",
      })
      .mockResolvedValueOnce({
        id: "m1",
        provider: "google",
        realModel: "gemini-3.5-flash-lite",
        displayName: "Basic LLM",
        inputCostPer1MUsd: 0.1,
        outputCostPer1MUsd: 0.4,
        isActive: true,
        createdAt: "2026-12-18T00:00:00Z",
        updatedAt: "2026-12-18T01:00:00Z",
      });

    await updateLlmModelMapping("m1", { inputCostPer1MUsd: 0.1, outputCostPer1MUsd: 0.4 });

    const insertCall = vi.mocked(query).mock.calls.find((c) =>
      String(c[0]).includes('INSERT INTO "AiPricingChangeLog"'),
    );
    expect(insertCall).toBeDefined();
    const params = insertCall?.[1] as unknown[];
    expect(params).toContain("model");
    expect(params).toContain("Basic LLM");
    expect(JSON.stringify(params)).not.toContain("gemini-3.5-flash-lite");
  });

  it("returns latest relevant notice for tenant and hides it after acknowledgePricingNotice", async () => {
    // 1) Tenant without custom rule sees latest global change
    vi.mocked(queryOne)
      .mockResolvedValueOnce(null as never) // tenant AiPricingRule check
      .mockResolvedValueOnce(null as never) // global AiPricingRule check
      .mockResolvedValueOnce({
        id: "chg-1",
        scope: "global",
        summaryText: "Kurs USD/IDR: Rp 16.000 -> Rp 16.500",
        createdAt: "2026-12-18T02:00:00Z",
      })
      .mockResolvedValueOnce(null as never); // AiPricingNoticeAck

    const notice = await getLatestPricingNoticeForTenant("t1");
    expect(notice).toEqual({
      changeId: "chg-1",
      scope: "global",
      summaryText: "Kurs USD/IDR: Rp 16.000 -> Rp 16.500",
      createdAt: "2026-12-18T02:00:00Z",
    });

    // 2) Already acknowledged -> returns null
    vi.mocked(queryOne)
      .mockResolvedValueOnce(null as never)
      .mockResolvedValueOnce(null as never)
      .mockResolvedValueOnce({
        id: "chg-1",
        scope: "global",
        summaryText: "Kurs USD/IDR: Rp 16.000 -> Rp 16.500",
        createdAt: "2026-12-18T02:00:00Z",
      })
      .mockResolvedValueOnce({ lastAckChangeId: "chg-1" });

    const acked = await getLatestPricingNoticeForTenant("t1");
    expect(acked).toBeNull();

    // 3) acknowledgePricingNotice upserts AiPricingNoticeAck
    await acknowledgePricingNotice("t1", "chg-1", "u1");
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO "AiPricingNoticeAck"'),
      ["t1", "chg-1", "u1"],
    );
  });
});
