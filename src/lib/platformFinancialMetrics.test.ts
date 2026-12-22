import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  getPlatformMetrics,
  parsePlatformMetricRange,
  PLATFORM_INTERNAL_TENANT_IDS,
} from "./platform";
import { query } from "@/lib/db";

vi.mock("@/lib/db", () => ({
  query: vi.fn(async () => []),
}));

const q = query as unknown as ReturnType<typeof vi.fn>;

interface Fixtures {
  daily?: unknown[];
  prev?: unknown[];
  delivery?: unknown[];
  topTenants?: unknown[];
  deviceStatus?: unknown[];
  deviceAttention?: unknown[];
  financial?: unknown[];
  tenants?: unknown[];
  conversations?: unknown[];
  ai?: unknown[];
}

function mockQueries(fixtures: Fixtures = {}) {
  q.mockImplementation(async (sql: string) => {
    if (sql.includes("FILTER (WHERE m.direction = 'incoming')")) return fixtures.daily ?? [];
    if (sql.includes("SELECT COUNT(*)::int AS count")) return fixtures.prev ?? [];
    if (sql.includes("COALESCE(NULLIF(m.status")) return fixtures.delivery ?? [];
    if (sql.includes('JOIN "Tenant" t') && sql.includes("ORDER BY messages DESC")) {
      return fixtures.topTenants ?? [];
    }
    if (sql.includes('FROM "Device" GROUP BY status')) return fixtures.deviceStatus ?? [];
    if (sql.includes('FROM "Device" d')) return fixtures.deviceAttention ?? [];
    if (sql.includes("AS mrr")) return fixtures.financial ?? [];
    if (sql.includes('TO_CHAR(((t."createdAt"')) return fixtures.tenants ?? [];
    if (sql.includes('FROM "Conversation" c')) return fixtures.conversations ?? [];
    if (sql.includes('FROM "AiUsageLog" a')) return fixtures.ai ?? [];
    throw new Error(`Query tak terduga: ${sql.slice(0, 90)}`);
  });
}

function sqlCall(match: string): { sql: string; params: unknown[] } {
  const found = q.mock.calls.find((call) => String(call[0]).includes(match));
  if (!found) throw new Error(`Query dengan pola "${match}" tidak dipanggil`);
  return { sql: String(found[0]), params: (found[1] ?? []) as unknown[] };
}

beforeEach(() => {
  q.mockReset();
});

describe("parsePlatformMetricRange", () => {
  it("hanya menerima 7, 30, 90 dan default 30", () => {
    expect(parsePlatformMetricRange(7)).toBe(7);
    expect(parsePlatformMetricRange("30")).toBe(30);
    expect(parsePlatformMetricRange("90")).toBe(90);
    expect(parsePlatformMetricRange("45")).toBe(30);
    expect(parsePlatformMetricRange(undefined)).toBe(30);
    expect(parsePlatformMetricRange("abc")).toBe(30);
  });
});

describe("getPlatformMetrics financial metrics", () => {
  it("mengembalikan objek financial dan mengecualikan tenant internal dari MRR", async () => {
    mockQueries({
      financial: [
        { mrr: 1498000, totalRevenueMtd: 4500000, totalOrdersPaid: 3, prepaidVolume: 5000 },
      ],
    });

    const metrics = await getPlatformMetrics({ now: new Date("2026-12-19T03:00:00Z") });

    expect(metrics.financial).toEqual({
      mrr: 1498000,
      totalRevenueMtd: 4500000,
      totalOrdersPaid: 3,
      prepaidVolume: 5000,
    });
    expect(q).toHaveBeenCalledTimes(10);

    const financialCall = sqlCall("AS mrr");
    expect(financialCall.sql).toContain('AS mrr');
    expect(financialCall.sql).toContain('AS "totalRevenueMtd"');
    expect(financialCall.sql).toContain('AS "totalOrdersPaid"');
    expect(financialCall.sql).toContain('AS "prepaidVolume"');
    expect(financialCall.sql).toContain('NOT IN ($2, $3)');
    expect(financialCall.sql).toContain('"planPeriodEnd" > now()');
    // Budget bulanan dihitung sejak awal bulan WIB.
    expect(financialCall.params[0]).toBe("2026-12-01T00:00:00+07:00");
    expect(financialCall.params[1]).toBe(PLATFORM_INTERNAL_TENANT_IDS[0]);
    expect(financialCall.params[2]).toBe(PLATFORM_INTERNAL_TENANT_IDS[1]);
  });

  it("menangani semua hasil query kosong dengan nilai nol dan deret hari lengkap", async () => {
    mockQueries();

    const metrics = await getPlatformMetrics({ now: new Date("2026-12-19T03:00:00Z") });

    expect(metrics.financial).toEqual({
      mrr: 0,
      totalRevenueMtd: 0,
      totalOrdersPaid: 0,
      prepaidVolume: 0,
    });
    expect(metrics.rangeDays).toBe(30);
    expect(metrics.dailyBreakdown).toHaveLength(30);
    expect(metrics.messagesPerDay).toHaveLength(30);
    expect(metrics.messagesPerDay.every((d) => d.count === 0)).toBe(true);
    expect(metrics.summary).toMatchObject({
      totalMessages: 0,
      incomingMessages: 0,
      outgoingMessages: 0,
      failedMessages: 0,
      deliverySuccessRate: null,
      previousTotalMessages: 0,
      messageDeltaPct: null,
      totalTenants: 0,
      activeTenants: 0,
      payingTenants: 0,
      totalDevices: 0,
      onlineDevices: 0,
      attentionDevices: 0,
    });
    expect(metrics.aiUsage.totalRequests).toBe(0);
    expect(metrics.conversations).toMatchObject({ total: 0, resolutionRate: null });
  });
});

describe("getPlatformMetrics agregasi pesan & zona waktu WIB", () => {
  it("mengisi hari tanpa pesan dengan nol dan menghitung rasio/derivasi", async () => {
    mockQueries({
      daily: [
        { day: "2026-12-18", incoming: 10, outgoing: 5, failed: 2 },
        { day: "2026-12-19", incoming: 1, outgoing: 0, failed: 0 },
      ],
      prev: [{ count: 20 }],
    });

    const metrics = await getPlatformMetrics({
      days: 7,
      now: new Date("2026-12-19T03:00:00Z"),
    });

    expect(metrics.rangeDays).toBe(7);
    expect(metrics.dailyBreakdown).toHaveLength(7);
    expect(metrics.dailyBreakdown[0]).toEqual({
      day: "2026-12-13",
      incoming: 0,
      outgoing: 0,
      failed: 0,
      total: 0,
    });
    expect(metrics.dailyBreakdown[6]).toEqual({
      day: "2026-12-19",
      incoming: 1,
      outgoing: 0,
      failed: 0,
      total: 1,
    });
    expect(metrics.summary.totalMessages).toBe(16);
    expect(metrics.summary.incomingMessages).toBe(11);
    expect(metrics.summary.outgoingMessages).toBe(5);
    expect(metrics.summary.failedMessages).toBe(2);
    expect(metrics.summary.deliverySuccessRate).toBe(60);
    expect(metrics.summary.previousTotalMessages).toBe(20);
    expect(metrics.summary.messageDeltaPct).toBe(-20);

    const daily = sqlCall("FILTER (WHERE m.direction = 'incoming')");
    expect(daily.sql).toContain("(m.\"createdAt\" AT TIME ZONE 'UTC')");
    expect(daily.sql).toContain("AT TIME ZONE 'Asia/Jakarta'");
    expect(daily.sql).toContain('COALESCE(m."isInternalNote", false) = false');
    expect(daily.params).toEqual(["2026-12-13T00:00:00+07:00", "2026-12-20T00:00:00+07:00"]);

    const prev = sqlCall("SELECT COUNT(*)::int AS count");
    expect(prev.params).toEqual(["2026-12-06T00:00:00+07:00", "2026-12-13T00:00:00+07:00"]);
  });

  it("mengelompokkan hari menurut WIB saat UTC masih tanggal sebelumnya", async () => {
    const metrics = await getPlatformMetrics({
      days: 30,
      now: new Date("2026-12-18T18:30:00Z"), // 2026-12-19 01:30 WIB
    });

    expect(metrics.dailyBreakdown[29].day).toBe("2026-12-19");
    expect(metrics.dailyBreakdown[0].day).toBe("2026-11-20");
    expect(sqlCall("FILTER (WHERE m.direction = 'incoming')").params).toEqual([
      "2026-11-20T00:00:00+07:00",
      "2026-12-20T00:00:00+07:00",
    ]);
    expect(sqlCall("AS mrr").params[0]).toBe("2026-12-01T00:00:00+07:00");
  });
});

describe("getPlatformMetrics tenant, langganan, perangkat, AI, dan percakapan", () => {
  it("menandai tenant internal dan menghitung tenant berbayar/plan distribution", async () => {
    mockQueries({
      tenants: [
        {
          id: PLATFORM_INTERNAL_TENANT_IDS[0],
          name: "PintaSend Demo",
          planName: "Mocha",
          planKind: "subscription",
          priceMonthly: 899000,
          suspended: 0,
          createdDate: "2026-08-17",
          planPeriodEndLabel: "2126-12-31",
        },
        {
          id: "branded",
          name: "Branded Kids Style",
          planName: "Latte",
          planKind: "subscription",
          priceMonthly: 599000,
          suspended: 0,
          createdDate: "2026-12-10",
          planPeriodEndLabel: null,
        },
        {
          id: "imagestro",
          name: "Imagestro",
          planName: "Mocha",
          planKind: "subscription",
          priceMonthly: 899000,
          suspended: 0,
          createdDate: "2026-10-09",
          planPeriodEndLabel: "2026-12-01",
        },
        {
          id: "suspended",
          name: "Suspended Store",
          planName: "Latte",
          planKind: "subscription",
          priceMonthly: 599000,
          suspended: 1,
          createdDate: "2026-09-01",
          planPeriodEndLabel: null,
        },
        {
          id: "noplan",
          name: "Toko Budi",
          planName: null,
          planKind: null,
          priceMonthly: null,
          suspended: 0,
          createdDate: "2026-08-17",
          planPeriodEndLabel: null,
        },
      ],
      topTenants: [
        {
          id: PLATFORM_INTERNAL_TENANT_IDS[0],
          name: "PintaSend Demo",
          planName: "Mocha",
          messages: 120,
        },
        {
          id: "branded",
          name: "Branded Kids Style",
          planName: "Latte",
          messages: 80,
        },
      ],
      financial: [{ mrr: 599000, totalRevenueMtd: 0, totalOrdersPaid: 0, prepaidVolume: 0 }],
    });

    const metrics = await getPlatformMetrics({ now: new Date("2026-12-19T03:00:00Z") });

    expect(metrics.summary.totalTenants).toBe(5);
    expect(metrics.summary.suspendedTenants).toBe(1);
    expect(metrics.summary.activeTenants).toBe(4);
    // Hanya Branded: non-internal, aktif, plan subscription, belum lewat periode.
    expect(metrics.summary.payingTenants).toBe(1);
    expect(metrics.summary.newTenants).toBe(1);

    expect(metrics.planDistribution).toEqual([
      { planName: "Mocha", kind: "subscription", priceMonthly: 899000, tenants: 2 },
      { planName: "Latte", kind: "subscription", priceMonthly: 599000, tenants: 2 },
      { planName: "Tanpa plan", kind: "none", priceMonthly: null, tenants: 1 },
    ]);

    expect(metrics.subscriptions.map((s) => s.tenantName)).toEqual([
      "Imagestro",
      "Branded Kids Style",
      "Suspended Store",
      "PintaSend Demo",
    ]);
    expect(metrics.subscriptions.find((s) => s.tenantName === "PintaSend Demo")?.isInternal).toBe(
      true,
    );
    expect(
      metrics.subscriptions.find((s) => s.tenantName === "Branded Kids Style")?.isInternal,
    ).toBe(false);
    expect(metrics.subscriptions.find((s) => s.tenantName === "Suspended Store")?.suspended).toBe(
      true,
    );

    expect(metrics.topTenants[0]).toMatchObject({
      id: PLATFORM_INTERNAL_TENANT_IDS[0],
      isInternal: true,
      planName: "Mocha",
      messages: 120,
    });
    expect(metrics.topTenants[1]).toMatchObject({
      id: "branded",
      isInternal: false,
      planName: "Latte",
      messages: 80,
    });
  });

  it("mengagregasi status pengiriman, device, percakapan, dan AI", async () => {
    mockQueries({
      delivery: [
        { status: "sent", count: 4 },
        { status: "failed", count: 1 },
      ],
      deviceStatus: [
        { status: "ready", count: 2 },
        { status: "disconnected", count: 1 },
      ],
      deviceAttention: [
        {
          id: "d3",
          label: "test",
          status: "disconnected",
          restriction: "rate_limited",
          tenantName: "Imagestro",
          updatedAt: "2026-11-29T00:26:12.730Z",
        },
      ],
      conversations: [
        { status: "open", count: 2 },
        { status: "pending", count: 1 },
        { status: "resolved", count: 1 },
      ],
      ai: [
        {
          feature: "auto_reply",
          requests: 4,
          success: 3,
          errors: 1,
          tokens: 1000,
          latencyMs: 4000,
        },
      ],
    });

    const metrics = await getPlatformMetrics({ now: new Date("2026-12-19T03:00:00Z") });

    expect(metrics.deliveryBreakdown).toEqual([
      { status: "sent", count: 4 },
      { status: "failed", count: 1 },
    ]);
    expect(metrics.summary.totalDevices).toBe(3);
    expect(metrics.summary.onlineDevices).toBe(2);
    expect(metrics.summary.attentionDevices).toBe(1);
    expect(metrics.deviceAttention).toEqual([
      {
        id: "d3",
        label: "test",
        status: "disconnected",
        tenantName: "Imagestro",
        hasRestriction: true,
        updatedAt: "2026-11-29T00:26:12.730Z",
      },
    ]);
    expect(metrics.conversations).toEqual({
      total: 4,
      open: 2,
      pending: 1,
      resolved: 1,
      other: 0,
      resolutionRate: 25,
    });
    expect(metrics.aiUsage).toEqual({
      totalRequests: 4,
      successRequests: 3,
      errorRequests: 1,
      successRate: 75,
      totalTokens: 1000,
      avgLatencyMs: 1000,
      byFeature: [{ feature: "auto_reply", requests: 4, tokens: 1000 }],
    });
  });
});
