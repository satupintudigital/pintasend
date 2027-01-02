import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  bumpMonthlyAiSpendCache,
  checkTenantSpendCap,
  getMonthlyAiSpendIdr,
  syncAllMonthlyAiSpendSnapshots,
} from "./spendCap";
import { kvGetRaw, kvPutRaw } from "@/lib/cache/kv";
import { getChatD1, queryChatD1 } from "@/lib/d1Chat";
import { queryOne } from "@/lib/db";
import { DEMO_UNLIMITED_PLAN_ID } from "@/lib/demoTrial";
import { DEFAULT_PLATFORM_DEMO_TENANT_ID } from "./demoPersonaAccess";
import { resolveEffectiveAiPricing } from "./modelAliases";

vi.mock("@/lib/cache/kv", () => ({
  kvGetRaw: vi.fn().mockResolvedValue(null),
  kvPutRaw: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/d1Chat", () => ({
  getChatD1: vi.fn().mockResolvedValue(null),
  queryChatD1: vi.fn().mockResolvedValue([]),
}));

vi.mock("@/lib/db", () => ({
  query: vi.fn().mockResolvedValue([]),
  queryOne: vi.fn().mockResolvedValue(null),
}));

vi.mock("./modelAliases", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./modelAliases")>();
  return {
    ...actual,
    listLlmModelMappings: vi.fn().mockResolvedValue([]),
    resolveEffectiveAiPricing: vi.fn(),
  };
});

describe("AI Spend Cap (KV snapshot + Cron sync)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("blocks when KV snapshot spend reaches global default cap of Rp 500.000 without querying DB logs", async () => {
    vi.mocked(resolveEffectiveAiPricing).mockResolvedValue({
      source: "global",
      usdToIdrRate: 16000,
      markupPercent: 0,
      overrideInputPer1MUsd: null,
      overrideOutputPer1MUsd: null,
      monthlySpendCapIdr: 500_000,
    });
    vi.mocked(kvGetRaw).mockResolvedValueOnce(
      JSON.stringify({ spentIdr: 500_000, updatedAt: "2026-12-18T06:00:00.000Z" }),
    );

    const status = await checkTenantSpendCap("t1");
    expect(status.allowed).toBe(false);
    expect(status.exceeded).toBe(true);
    expect(status.capIdr).toBe(500_000);
    expect(status.spentIdr).toBe(500_000);
    expect(status.remainingIdr).toBe(0);
    expect(status.percentUsed).toBe(100);
    expect(status.updatedAt).toBe("2026-12-18T06:00:00.000Z");
    expect(queryChatD1).not.toHaveBeenCalled();
  });

  it("returns 0 with null updatedAt when KV snapshot is absent (non-blocking)", async () => {
    vi.mocked(resolveEffectiveAiPricing).mockResolvedValue({
      source: "global",
      usdToIdrRate: 16000,
      markupPercent: 0,
      overrideInputPer1MUsd: null,
      overrideOutputPer1MUsd: null,
      monthlySpendCapIdr: 500_000,
    });

    const status = await checkTenantSpendCap("t1");
    expect(status.allowed).toBe(true);
    expect(status.spentIdr).toBe(0);
    expect(status.updatedAt).toBeNull();
  });

  it("bumps existing KV snapshot optimistically", async () => {
    vi.mocked(kvGetRaw).mockResolvedValueOnce(
      JSON.stringify({ spentIdr: 10_000, updatedAt: "2026-12-18T05:00:00.000Z" }),
    );
    await bumpMonthlyAiSpendCache("t1", 250);
    expect(kvPutRaw).toHaveBeenCalledWith(
      expect.stringContaining("ai:spend_snapshot:t1:"),
      expect.stringContaining('"spentIdr":10250'),
      expect.any(Number),
    );

    vi.mocked(kvGetRaw).mockResolvedValueOnce(
      JSON.stringify({ spentIdr: 10_250, updatedAt: "2026-12-18T05:01:00.000Z" }),
    );
    const spent = await getMonthlyAiSpendIdr("t1");
    expect(spent).toBe(10_250);
  });

  it("syncAllMonthlyAiSpendSnapshots computes snapshot + legacy fallback and writes KV", async () => {
    vi.mocked(resolveEffectiveAiPricing).mockResolvedValue({
      source: "global",
      usdToIdrRate: 16000,
      markupPercent: 0,
      overrideInputPer1MUsd: null,
      overrideOutputPer1MUsd: null,
      monthlySpendCapIdr: 500_000,
    });
    vi.mocked(getChatD1).mockResolvedValue({} as never);
    vi.mocked(queryChatD1).mockResolvedValueOnce([
      {
        tenantId: "t1",
        model: "gemini-3.5-flash-lite",
        snapshottedCostIdr: 1000,
        legacyPromptTokens: 1_000_000,
        legacyCandidatesTokens: 1_000_000,
      },
    ]);

    const res = await syncAllMonthlyAiSpendSnapshots();
    expect(res.syncedTenants).toBe(1);
    expect(kvPutRaw).toHaveBeenCalledWith(
      expect.stringContaining("ai:spend_snapshot:t1:"),
      expect.stringContaining('"spentIdr":7000'),
      expect.any(Number),
    );
  });

  it("bypasses spend cap for platform demo tenant and Demo Unlimited plan", async () => {
    vi.mocked(resolveEffectiveAiPricing).mockResolvedValue({
      source: "global",
      usdToIdrRate: 16000,
      markupPercent: 0,
      overrideInputPer1MUsd: null,
      overrideOutputPer1MUsd: null,
      monthlySpendCapIdr: 500_000,
    });
    vi.mocked(kvGetRaw).mockResolvedValue(
      JSON.stringify({ spentIdr: 999_999, updatedAt: "2027-01-02T07:00:00.000Z" }),
    );

    const demoStatus = await checkTenantSpendCap(DEFAULT_PLATFORM_DEMO_TENANT_ID);
    expect(demoStatus.allowed).toBe(true);
    expect(demoStatus.exceeded).toBe(false);
    expect(demoStatus.capIdr).toBeNull();

    vi.mocked(queryOne).mockImplementation(async (sql: string) => {
      if (sql.includes('"planId"')) return { planId: DEMO_UNLIMITED_PLAN_ID };
      return undefined;
    });
    const unlimitedStatus = await checkTenantSpendCap("tenant-custom-demo");
    expect(unlimitedStatus.allowed).toBe(true);
    expect(unlimitedStatus.exceeded).toBe(false);
    expect(unlimitedStatus.capIdr).toBeNull();
  });
});
