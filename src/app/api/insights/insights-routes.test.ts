import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";
import { POST } from "./generate/route";
import { DELETE, GET as GET_BY_ID } from "./[id]/route";
import { auth } from "@/lib/auth";
import { checkAiReplyQuota } from "@/lib/quota";
import {
  deleteInsightSnapshot,
  generateTenantInsights,
  getInsightSnapshot,
  getTenantInsightBillingInfo,
  listInsightSnapshots,
  resolveAiInsightsCreditCost,
  type AiInsightSnapshotMeta,
  type AiInsightSnapshotRecord,
  type InsightBillingInfo,
} from "@/lib/ai/insightsEngine";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/quota", () => ({
  checkAiReplyQuota: vi.fn(),
}));
vi.mock("@/lib/ai/insightsEngine", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/ai/insightsEngine")>();
  return {
    ...actual,
    resolveAiInsightsCreditCost: vi.fn(),
    getTenantInsightBillingInfo: vi.fn(),
    listInsightSnapshots: vi.fn(),
    getInsightSnapshot: vi.fn(),
    deleteInsightSnapshot: vi.fn(),
    generateTenantInsights: vi.fn(),
  };
});

const OWNER = { user: { id: "u-owner", tenantId: "t1", role: "owner" } } as never;
const TENANT_ADMIN = { user: { id: "u-admin", tenantId: "t1", role: "tenant_admin" } } as never;
const SUPERVISOR = { user: { id: "u-sup", tenantId: "t1", role: "supervisor" } } as never;
const MEMBER = { user: { id: "u-mem", tenantId: "t1", role: "member" } } as never;
const PLATFORM_ADMIN = { user: { id: "u-pa", tenantId: "t1", role: "platform_admin" } } as never;
const IMPERSONATED_OWNER = {
  user: {
    id: "u-pa",
    tenantId: "t1",
    role: "owner",
    impersonatedTenantId: "t1",
  },
} as never;
const IMPERSONATED_SUPERADMIN = {
  user: {
    id: "u-pa",
    tenantId: "t1",
    role: "owner",
    impersonatedTenantId: "t1",
    originalAdminRole: "platform_admin",
  },
} as never;
const OTHER_IMPERSONATED_SUPERADMIN = {
  user: {
    id: "u-pa-2",
    tenantId: "t1",
    role: "owner",
    impersonatedTenantId: "t1",
    originalAdminRole: "platform_admin",
  },
} as never;

const SAMPLE_META: AiInsightSnapshotMeta = {
  id: "snap-1",
  tenantId: "t1",
  scope: "tenant",
  mode: "standard",
  billingSource: "plan_credit",
  walletChargedIdr: 0,
  monthKey: "2027-01",
  periodStart: "2026-12-02T17:00:00.000Z",
  periodEnd: "2027-01-01T16:59:59.999Z",
  rangeDays: 30,
  sampleCount: 40,
  totalConversations: 42,
  totalMessages: 210,
  creditCost: 5,
  model: "gemini-2.5-flash",
  createdByUserId: "u-owner",
  createdAt: "2027-01-01T08:00:00.000Z",
};

const SAMPLE_BILLING_INFO: InsightBillingInfo = {
  monthKey: "2027-01",
  aiWalletBalanceIdr: 50000,
  standard: {
    included: 4,
    usedFree: 1,
    remainingFree: 3,
    creditCost: 5,
    nextBillingSource: "included_free",
    estimatedWalletIdr: 1200,
    estimatedPpuIdr: 1500,
  },
  deep: {
    included: 1,
    usedFree: 0,
    remainingFree: 1,
    creditCost: null,
    nextBillingSource: "included_free",
    estimatedWalletIdr: 4500,
    estimatedPpuIdr: 5625,
  },
};

const SAMPLE_RECORD: AiInsightSnapshotRecord = {
  ...SAMPLE_META,
  metrics: {
    rangeDays: 30,
    periodStart: SAMPLE_META.periodStart,
    periodEnd: SAMPLE_META.periodEnd,
    totalConversations: 42,
    totalIncomingMessages: 120,
    totalOutgoingMessages: 90,
    uniqueContacts: 35,
    returningContacts: 7,
    handoffCount: 6,
    handoffRatePct: 14.3,
    avgFirstResponseSec: 42.5,
    csatAvg: 4.6,
    csatCount: 10,
    leadCount: 8,
    heatmap7x24: Array.from({ length: 7 }, () => Array<number>(24).fill(0)),
    handoffHeatmap7x24: Array.from({ length: 7 }, () => Array<number>(24).fill(0)),
    peakHours: [],
    handoffPeakSlots: [],
    dailyTrend: [],
    channelBreakdown: [{ channelType: "whatsapp", conversations: 42, sharePct: 100 }],
  },
  insights: {
    executiveSummary: "Ringkasan eksekutif percakapan.",
    topIntents: [],
    sentimentSummary: {
      positivePct: 60,
      neutralPct: 30,
      negativePct: 10,
      topComplaints: [],
    },
    knowledgeGaps: [],
    peakHourInsight: "Puncak pesan terjadi pukul 10:00 WIB.",
    actionRecommendations: [],
  },
};

function makeGetReq(query = "") {
  return new Request(`http://localhost/api/insights${query}`);
}

function makePostReq(body?: unknown) {
  return new Request("http://localhost/api/insights/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function makeIdCtx(id: string) {
  return { params: Promise.resolve({ id }) };
}

describe("GET /api/insights", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(auth).mockResolvedValue(OWNER);
    vi.mocked(listInsightSnapshots).mockResolvedValue([SAMPLE_META]);
    vi.mocked(getInsightSnapshot).mockResolvedValue(SAMPLE_RECORD);
    vi.mocked(resolveAiInsightsCreditCost).mockResolvedValue(5);
    vi.mocked(getTenantInsightBillingInfo).mockResolvedValue(SAMPLE_BILLING_INFO);
    vi.mocked(checkAiReplyQuota).mockResolvedValue({ ok: true, used: 12.25, max: 100 });
  });

  it("returns 401 when unauthenticated", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    const res = await GET(makeGetReq());
    expect(res.status).toBe(401);
  });

  it("returns 403 for member", async () => {
    vi.mocked(auth).mockResolvedValue(MEMBER);
    const res = await GET(makeGetReq());
    expect(res.status).toBe(403);
    expect(listInsightSnapshots).not.toHaveBeenCalled();
  });

  it("returns 200 read-only with canGenerate=false, isImpersonating=true, quota=null for platform_admin", async () => {
    vi.mocked(auth).mockResolvedValue(PLATFORM_ADMIN);
    const res = await GET(makeGetReq());
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.scope).toBe("tenant");
    expect(json.data.canSwitchScope).toBe(false);
    expect(json.data.canGenerate).toBe(false);
    expect(json.data.canDelete).toBe(false);
    expect(json.data.isImpersonating).toBe(true);
    expect(json.data.quota).toBeNull();
    expect(json.data.insightBilling).toBeNull();
    expect(checkAiReplyQuota).not.toHaveBeenCalled();
    expect(getTenantInsightBillingInfo).not.toHaveBeenCalled();
  });

  it("returns 200 with quota, insightBilling and latest for owner", async () => {
    const res = await GET(makeGetReq());
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toEqual({
      ok: true,
      data: {
        scope: "tenant",
        canSwitchScope: false,
        snapshots: [SAMPLE_META],
        latest: SAMPLE_RECORD,
        creditCost: 5,
        canGenerate: true,
        canDelete: true,
        isImpersonating: false,
        quota: {
          used: 12.25,
          max: 100,
          remaining: 87.75,
        },
        insightBilling: SAMPLE_BILLING_INFO,
      },
    });
    expect(listInsightSnapshots).toHaveBeenCalledWith("t1", 20, {
      scope: "tenant",
      ownerUserId: null,
    });
    expect(getInsightSnapshot).toHaveBeenCalledWith("t1", "snap-1", {
      scope: "tenant",
      ownerUserId: null,
    });
    expect(checkAiReplyQuota).toHaveBeenCalledWith("t1");
    expect(getTenantInsightBillingInfo).toHaveBeenCalledWith("t1");
  });

  it("returns remaining=null when plan quota is unlimited", async () => {
    vi.mocked(checkAiReplyQuota).mockResolvedValue({ ok: true, used: 20, max: null });
    const res = await GET(makeGetReq());
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.quota).toEqual({ used: 20, max: null, remaining: null });
  });

  it("clamps remaining to 0 when used exceeds max", async () => {
    vi.mocked(checkAiReplyQuota).mockResolvedValue({ ok: false, used: 105, max: 100 });
    const res = await GET(makeGetReq());
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.quota).toEqual({ used: 105, max: 100, remaining: 0 });
  });

  it("returns 200 with canGenerate=true, quota and insightBilling for tenant_admin", async () => {
    vi.mocked(auth).mockResolvedValue(TENANT_ADMIN);
    const res = await GET(makeGetReq());
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.canGenerate).toBe(true);
    expect(json.data.canDelete).toBe(true);
    expect(json.data.isImpersonating).toBe(false);
    expect(json.data.quota).not.toBeNull();
    expect(json.data.insightBilling).toEqual(SAMPLE_BILLING_INFO);
    expect(getTenantInsightBillingInfo).toHaveBeenCalledWith("t1");
  });

  it("returns 200 with canGenerate=false, quota=null and insightBilling=null for supervisor", async () => {
    vi.mocked(auth).mockResolvedValue(SUPERVISOR);
    const res = await GET(makeGetReq());
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.canGenerate).toBe(false);
    expect(json.data.canDelete).toBe(false);
    expect(json.data.isImpersonating).toBe(false);
    expect(json.data.quota).toBeNull();
    expect(json.data.insightBilling).toBeNull();
    expect(checkAiReplyQuota).not.toHaveBeenCalled();
    expect(getTenantInsightBillingInfo).not.toHaveBeenCalled();
  });

  it("returns canGenerate=false, isImpersonating=true, quota=null, insightBilling=null when impersonating as owner without originalAdminRole", async () => {
    vi.mocked(auth).mockResolvedValue(IMPERSONATED_OWNER);
    const res = await GET(makeGetReq());
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.scope).toBe("tenant");
    expect(json.data.canSwitchScope).toBe(false);
    expect(json.data.canGenerate).toBe(false);
    expect(json.data.canDelete).toBe(false);
    expect(json.data.isImpersonating).toBe(true);
    expect(json.data.quota).toBeNull();
    expect(json.data.insightBilling).toBeNull();
    expect(checkAiReplyQuota).not.toHaveBeenCalled();
    expect(getTenantInsightBillingInfo).not.toHaveBeenCalled();
  });

  it("defaults impersonating superadmin to personal sandbox with creditCost=0, quota=null and insightBilling=null", async () => {
    vi.mocked(auth).mockResolvedValue(IMPERSONATED_SUPERADMIN);
    const res = await GET(makeGetReq());
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.scope).toBe("sandbox");
    expect(json.data.canSwitchScope).toBe(true);
    expect(json.data.canGenerate).toBe(true);
    expect(json.data.canDelete).toBe(true);
    expect(json.data.isImpersonating).toBe(true);
    expect(json.data.creditCost).toBe(0);
    expect(json.data.quota).toBeNull();
    expect(json.data.insightBilling).toBeNull();
    expect(listInsightSnapshots).toHaveBeenCalledWith("t1", 20, {
      scope: "sandbox",
      ownerUserId: "u-pa",
    });
    expect(getInsightSnapshot).toHaveBeenCalledWith("t1", "snap-1", {
      scope: "sandbox",
      ownerUserId: "u-pa",
    });
    expect(resolveAiInsightsCreditCost).not.toHaveBeenCalled();
    expect(checkAiReplyQuota).not.toHaveBeenCalled();
    expect(getTenantInsightBillingInfo).not.toHaveBeenCalled();
  });

  it("allows impersonating superadmin to view tenant scope read-only with insightBilling=null", async () => {
    vi.mocked(auth).mockResolvedValue(IMPERSONATED_SUPERADMIN);
    const res = await GET(makeGetReq("?scope=tenant"));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.scope).toBe("tenant");
    expect(json.data.canSwitchScope).toBe(true);
    expect(json.data.canGenerate).toBe(false);
    expect(json.data.canDelete).toBe(false);
    expect(json.data.creditCost).toBe(5);
    expect(json.data.quota).toBeNull();
    expect(json.data.insightBilling).toBeNull();
    expect(getTenantInsightBillingInfo).not.toHaveBeenCalled();
    expect(listInsightSnapshots).toHaveBeenCalledWith("t1", 20, {
      scope: "tenant",
      ownerUserId: null,
    });
  });

  it.each([
    ["owner", OWNER],
    ["tenant_admin", TENANT_ADMIN],
    ["supervisor", SUPERVISOR],
    ["platform_admin", PLATFORM_ADMIN],
  ])("forces %s requesting ?scope=sandbox back to tenant scope", async (_label, session) => {
    vi.mocked(auth).mockResolvedValue(session);
    const res = await GET(makeGetReq("?scope=sandbox"));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.scope).toBe("tenant");
    expect(json.data.canSwitchScope).toBe(false);
    expect(listInsightSnapshots).toHaveBeenCalledWith("t1", 20, {
      scope: "tenant",
      ownerUserId: null,
    });
  });

  it("returns latest=null when snapshot list is empty", async () => {
    vi.mocked(listInsightSnapshots).mockResolvedValue([]);
    const res = await GET(makeGetReq());
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.snapshots).toEqual([]);
    expect(json.data.latest).toBeNull();
    expect(getInsightSnapshot).not.toHaveBeenCalled();
  });
});

describe("POST /api/insights/generate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(auth).mockResolvedValue(OWNER);
    vi.mocked(generateTenantInsights).mockResolvedValue({
      ok: true,
      snapshot: SAMPLE_RECORD,
      creditCost: 5,
      mode: "standard",
      billingSource: "plan_credit",
      walletChargedIdr: 0,
    });
  });

  it("returns 401 when unauthenticated", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    const res = await POST(makePostReq({ rangeDays: 30 }));
    expect(res.status).toBe(401);
  });

  it("returns 403 for member with role message", async () => {
    vi.mocked(auth).mockResolvedValue(MEMBER);
    const res = await POST(makePostReq({ rangeDays: 30 }));
    expect(res.status).toBe(403);
    const json = await res.json();
    expect(json.error).toMatch(/owner|admin/i);
    expect(json.error).not.toMatch(/impersonasi/i);
    expect(generateTenantInsights).not.toHaveBeenCalled();
  });

  it("returns 403 for supervisor with role message", async () => {
    vi.mocked(auth).mockResolvedValue(SUPERVISOR);
    const res = await POST(makePostReq({ rangeDays: 30 }));
    expect(res.status).toBe(403);
    const json = await res.json();
    expect(json.error).toMatch(/owner|admin/i);
    expect(generateTenantInsights).not.toHaveBeenCalled();
  });

  it("returns 403 with impersonate message when impersonating as owner", async () => {
    vi.mocked(auth).mockResolvedValue(IMPERSONATED_OWNER);
    const res = await POST(makePostReq({ rangeDays: 30 }));
    expect(res.status).toBe(403);
    const json = await res.json();
    expect(json.error).toMatch(/impersonasi/i);
    expect(generateTenantInsights).not.toHaveBeenCalled();
  });

  it("returns 403 with impersonate message for platform_admin", async () => {
    vi.mocked(auth).mockResolvedValue(PLATFORM_ADMIN);
    const res = await POST(makePostReq({ rangeDays: 30 }));
    expect(res.status).toBe(403);
    const json = await res.json();
    expect(json.error).toMatch(/impersonasi/i);
    expect(generateTenantInsights).not.toHaveBeenCalled();
  });

  it("returns 201 on success for owner and passes body range", async () => {
    const res = await POST(makePostReq({ rangeDays: 14 }));
    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json).toEqual({
      ok: true,
      data: SAMPLE_RECORD,
      creditCost: 5,
      mode: "standard",
      billingSource: "plan_credit",
      walletChargedIdr: 0,
      scope: "tenant",
    });
    expect(generateTenantInsights).toHaveBeenCalledWith(
      "t1",
      "u-owner",
      {
        rangeDays: 14,
        startDate: undefined,
        endDate: undefined,
        mode: undefined,
      },
      { scope: "tenant" },
    );
  });

  it("returns 422 invalid_mode for invalid mode", async () => {
    const res = await POST(makePostReq({ rangeDays: 30, mode: "ultra" }));
    expect(res.status).toBe(422);
    const json = await res.json();
    expect(json).toEqual({
      ok: false,
      code: "invalid_mode",
      error: "Mode analisis harus 'standard' atau 'deep'.",
    });
    expect(generateTenantInsights).not.toHaveBeenCalled();
  });

  it("forwards mode='deep' and returns mode, billingSource, walletChargedIdr", async () => {
    const deepSnapshot: AiInsightSnapshotRecord = {
      ...SAMPLE_RECORD,
      mode: "deep",
      billingSource: "ai_wallet",
      walletChargedIdr: 4500,
      creditCost: 0,
    };
    vi.mocked(generateTenantInsights).mockResolvedValue({
      ok: true,
      snapshot: deepSnapshot,
      creditCost: 0,
      mode: "deep",
      billingSource: "ai_wallet",
      walletChargedIdr: 4500,
    });

    const res = await POST(makePostReq({ rangeDays: 30, mode: "deep" }));
    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json).toEqual({
      ok: true,
      data: deepSnapshot,
      creditCost: 0,
      mode: "deep",
      billingSource: "ai_wallet",
      walletChargedIdr: 4500,
      scope: "tenant",
    });
    expect(generateTenantInsights).toHaveBeenCalledWith(
      "t1",
      "u-owner",
      {
        rangeDays: 30,
        startDate: undefined,
        endDate: undefined,
        mode: "deep",
      },
      { scope: "tenant" },
    );
  });

  it("returns 201 for tenant_admin with empty body defaulting to {}", async () => {
    vi.mocked(auth).mockResolvedValue(TENANT_ADMIN);
    const res = await POST(makePostReq());
    expect(res.status).toBe(201);
    expect(generateTenantInsights).toHaveBeenCalledWith(
      "t1",
      "u-admin",
      {
        rangeDays: undefined,
        startDate: undefined,
        endDate: undefined,
        mode: undefined,
      },
      { scope: "tenant" },
    );
  });

  it("passes startDate and endDate when provided", async () => {
    const res = await POST(makePostReq({ startDate: "2026-12-01", endDate: "2026-12-31" }));
    expect(res.status).toBe(201);
    expect(generateTenantInsights).toHaveBeenCalledWith(
      "t1",
      "u-owner",
      {
        rangeDays: undefined,
        startDate: "2026-12-01",
        endDate: "2026-12-31",
        mode: undefined,
      },
      { scope: "tenant" },
    );
  });

  it("allows impersonating superadmin to generate in sandbox scope", async () => {
    vi.mocked(auth).mockResolvedValue(IMPERSONATED_SUPERADMIN);
    vi.mocked(generateTenantInsights).mockResolvedValue({
      ok: true,
      snapshot: {
        ...SAMPLE_RECORD,
        scope: "sandbox",
        creditCost: 0,
        billingSource: "sandbox",
        walletChargedIdr: 0,
        monthKey: null,
      },
      creditCost: 0,
      mode: "standard",
      billingSource: "sandbox",
      walletChargedIdr: 0,
    });
    const res = await POST(makePostReq({ rangeDays: 7 }));
    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json.scope).toBe("sandbox");
    expect(json.creditCost).toBe(0);
    expect(json.billingSource).toBe("sandbox");
    expect(json.walletChargedIdr).toBe(0);
    expect(generateTenantInsights).toHaveBeenCalledWith(
      "t1",
      "u-pa",
      { rangeDays: 7, startDate: undefined, endDate: undefined, mode: undefined },
      { scope: "sandbox" },
    );
  });

  it("rejects impersonating superadmin generating tenant scope with 403", async () => {
    vi.mocked(auth).mockResolvedValue(IMPERSONATED_SUPERADMIN);
    const res = await POST(makePostReq({ scope: "tenant", rangeDays: 7 }));
    expect(res.status).toBe(403);
    expect(generateTenantInsights).not.toHaveBeenCalled();
  });

  it("returns 422 for invalid scope value", async () => {
    vi.mocked(auth).mockResolvedValue(IMPERSONATED_SUPERADMIN);
    const res = await POST(makePostReq({ scope: "invalid", rangeDays: 7 }));
    expect(res.status).toBe(422);
    expect(generateTenantInsights).not.toHaveBeenCalled();
  });

  it.each([
    ["owner", OWNER],
    ["tenant_admin", TENANT_ADMIN],
    ["supervisor", SUPERVISOR],
    ["platform_admin", PLATFORM_ADMIN],
  ])("rejects %s requesting sandbox generation with 403", async (_label, session) => {
    vi.mocked(auth).mockResolvedValue(session);
    const res = await POST(makePostReq({ scope: "sandbox", rangeDays: 7 }));
    expect(res.status).toBe(403);
    expect(generateTenantInsights).not.toHaveBeenCalled();
  });

  it("returns 422 on invalid_range", async () => {
    vi.mocked(generateTenantInsights).mockResolvedValue({
      ok: false,
      code: "invalid_range",
      error: "Rentang tanggal maksimal 90 hari.",
    });
    const res = await POST(makePostReq({ rangeDays: 120 }));
    expect(res.status).toBe(422);
    const json = await res.json();
    expect(json.ok).toBe(false);
    expect(json.code).toBe("invalid_range");
    expect(json.error).toBe("Rentang tanggal maksimal 90 hari.");
  });

  it("returns 409 on already_running", async () => {
    vi.mocked(generateTenantInsights).mockResolvedValue({
      ok: false,
      code: "already_running",
    });
    const res = await POST(makePostReq({ rangeDays: 30 }));
    expect(res.status).toBe(409);
    const json = await res.json();
    expect(json.ok).toBe(false);
    expect(json.code).toBe("already_running");
  });

  it("returns 422 on insufficient_data", async () => {
    vi.mocked(generateTenantInsights).mockResolvedValue({
      ok: false,
      code: "insufficient_data",
      totalConversations: 1,
      totalIncomingMessages: 2,
    });
    const res = await POST(makePostReq({ rangeDays: 7 }));
    expect(res.status).toBe(422);
    const json = await res.json();
    expect(json.ok).toBe(false);
    expect(json.code).toBe("insufficient_data");
    expect(json.totalConversations).toBe(1);
    expect(json.totalIncomingMessages).toBe(2);
  });

  it("returns 402 on quota_exceeded", async () => {
    vi.mocked(generateTenantInsights).mockResolvedValue({
      ok: false,
      code: "quota_exceeded",
      creditCost: 5,
      used: 98,
      max: 100,
    });
    const res = await POST(makePostReq({ rangeDays: 30 }));
    expect(res.status).toBe(402);
    const json = await res.json();
    expect(json.ok).toBe(false);
    expect(json.code).toBe("quota_exceeded");
    expect(json.creditCost).toBe(5);
    expect(json.used).toBe(98);
    expect(json.max).toBe(100);
  });

  it("returns 402 on spend_cap_exceeded", async () => {
    vi.mocked(generateTenantInsights).mockResolvedValue({
      ok: false,
      code: "spend_cap_exceeded",
      creditCost: 5,
    });
    const res = await POST(makePostReq({ rangeDays: 30 }));
    expect(res.status).toBe(402);
    const json = await res.json();
    expect(json.ok).toBe(false);
    expect(json.code).toBe("spend_cap_exceeded");
    expect(json.creditCost).toBe(5);
  });

  it("returns 502 on llm_failed", async () => {
    vi.mocked(generateTenantInsights).mockResolvedValue({
      ok: false,
      code: "llm_failed",
      creditCost: 5,
    });
    const res = await POST(makePostReq({ rangeDays: 30 }));
    expect(res.status).toBe(502);
    const json = await res.json();
    expect(json.ok).toBe(false);
    expect(json.code).toBe("llm_failed");
    expect(json.creditCost).toBe(5);
  });
});

describe("GET /api/insights/[id]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(auth).mockResolvedValue(SUPERVISOR);
    vi.mocked(getInsightSnapshot).mockResolvedValue(SAMPLE_RECORD);
  });

  it("returns 401 when unauthenticated", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    const res = await GET_BY_ID(new Request("http://localhost/api/insights/snap-1"), makeIdCtx("snap-1"));
    expect(res.status).toBe(401);
  });

  it("returns 403 for member", async () => {
    vi.mocked(auth).mockResolvedValue(MEMBER);
    const res = await GET_BY_ID(new Request("http://localhost/api/insights/snap-1"), makeIdCtx("snap-1"));
    expect(res.status).toBe(403);
    expect(getInsightSnapshot).not.toHaveBeenCalled();
  });

  it("returns 404 when snapshot not found or tenant mismatch", async () => {
    vi.mocked(getInsightSnapshot).mockResolvedValue(null);
    const res = await GET_BY_ID(
      new Request("http://localhost/api/insights/other-tenant-snap"),
      makeIdCtx("other-tenant-snap"),
    );
    expect(res.status).toBe(404);
    expect(getInsightSnapshot).toHaveBeenCalledWith("t1", "other-tenant-snap", {
      scope: "tenant",
      ownerUserId: null,
    });
  });

  it("returns 200 for supervisor with matching tenant snapshot", async () => {
    const res = await GET_BY_ID(new Request("http://localhost/api/insights/snap-1"), makeIdCtx("snap-1"));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toEqual({ ok: true, data: SAMPLE_RECORD });
    expect(getInsightSnapshot).toHaveBeenCalledWith("t1", "snap-1", {
      scope: "tenant",
      ownerUserId: null,
    });
  });

  it("scopes GET_BY_ID sandbox lookup to the requesting superadmin id and returns 404 on mismatch", async () => {
    vi.mocked(auth).mockResolvedValue(OTHER_IMPERSONATED_SUPERADMIN);
    vi.mocked(getInsightSnapshot).mockResolvedValue(null);
    const res = await GET_BY_ID(
      new Request("http://localhost/api/insights/snap-1?scope=sandbox"),
      makeIdCtx("snap-1"),
    );
    expect(res.status).toBe(404);
    expect(getInsightSnapshot).toHaveBeenCalledWith("t1", "snap-1", {
      scope: "sandbox",
      ownerUserId: "u-pa-2",
    });
  });
});

describe("DELETE /api/insights/[id]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(auth).mockResolvedValue(OWNER);
    vi.mocked(deleteInsightSnapshot).mockResolvedValue(true);
  });

  it("returns 401 when unauthenticated", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    const res = await DELETE(
      new Request("http://localhost/api/insights/snap-1", { method: "DELETE" }),
      makeIdCtx("snap-1"),
    );
    expect(res.status).toBe(401);
  });

  it("returns 403 for member", async () => {
    vi.mocked(auth).mockResolvedValue(MEMBER);
    const res = await DELETE(
      new Request("http://localhost/api/insights/snap-1", { method: "DELETE" }),
      makeIdCtx("snap-1"),
    );
    expect(res.status).toBe(403);
    expect(deleteInsightSnapshot).not.toHaveBeenCalled();
  });

  it("returns 403 for supervisor", async () => {
    vi.mocked(auth).mockResolvedValue(SUPERVISOR);
    const res = await DELETE(
      new Request("http://localhost/api/insights/snap-1", { method: "DELETE" }),
      makeIdCtx("snap-1"),
    );
    expect(res.status).toBe(403);
    expect(deleteInsightSnapshot).not.toHaveBeenCalled();
  });

  it("returns 403 with impersonate message when impersonating as owner", async () => {
    vi.mocked(auth).mockResolvedValue(IMPERSONATED_OWNER);
    const res = await DELETE(
      new Request("http://localhost/api/insights/snap-1", { method: "DELETE" }),
      makeIdCtx("snap-1"),
    );
    expect(res.status).toBe(403);
    const json = await res.json();
    expect(json.error).toMatch(/impersonasi/i);
    expect(deleteInsightSnapshot).not.toHaveBeenCalled();
  });

  it("returns 403 with impersonate message for platform_admin", async () => {
    vi.mocked(auth).mockResolvedValue(PLATFORM_ADMIN);
    const res = await DELETE(
      new Request("http://localhost/api/insights/snap-1", { method: "DELETE" }),
      makeIdCtx("snap-1"),
    );
    expect(res.status).toBe(403);
    const json = await res.json();
    expect(json.error).toMatch(/impersonasi/i);
    expect(deleteInsightSnapshot).not.toHaveBeenCalled();
  });

  it("returns 404 when snapshot not found or belongs to another tenant", async () => {
    vi.mocked(deleteInsightSnapshot).mockResolvedValue(false);
    const res = await DELETE(
      new Request("http://localhost/api/insights/other-snap", { method: "DELETE" }),
      makeIdCtx("other-snap"),
    );
    expect(res.status).toBe(404);
    expect(deleteInsightSnapshot).toHaveBeenCalledWith("t1", "other-snap", {
      scope: "tenant",
      ownerUserId: null,
    });
  });

  it("returns 200 for tenant_admin on successful delete", async () => {
    vi.mocked(auth).mockResolvedValue(TENANT_ADMIN);
    const res = await DELETE(
      new Request("http://localhost/api/insights/snap-1", { method: "DELETE" }),
      makeIdCtx("snap-1"),
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toEqual({ ok: true });
    expect(deleteInsightSnapshot).toHaveBeenCalledWith("t1", "snap-1", {
      scope: "tenant",
      ownerUserId: null,
    });
  });

  it("returns 200 for owner on successful delete", async () => {
    const res = await DELETE(
      new Request("http://localhost/api/insights/snap-1", { method: "DELETE" }),
      makeIdCtx("snap-1"),
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toEqual({ ok: true });
    expect(deleteInsightSnapshot).toHaveBeenCalledWith("t1", "snap-1", {
      scope: "tenant",
      ownerUserId: null,
    });
  });

  it("allows impersonating superadmin to delete own sandbox snapshot and blocks tenant scope", async () => {
    vi.mocked(auth).mockResolvedValue(IMPERSONATED_SUPERADMIN);
    const okRes = await DELETE(
      new Request("http://localhost/api/insights/snap-1?scope=sandbox", { method: "DELETE" }),
      makeIdCtx("snap-1"),
    );
    expect(okRes.status).toBe(200);
    expect(deleteInsightSnapshot).toHaveBeenCalledWith("t1", "snap-1", {
      scope: "sandbox",
      ownerUserId: "u-pa",
    });

    vi.mocked(deleteInsightSnapshot).mockClear();
    const tenantRes = await DELETE(
      new Request("http://localhost/api/insights/snap-1?scope=tenant", { method: "DELETE" }),
      makeIdCtx("snap-1"),
    );
    expect(tenantRes.status).toBe(403);
    expect(deleteInsightSnapshot).not.toHaveBeenCalled();
  });

  it.each([
    ["owner", OWNER],
    ["impersonated_owner_without_original_role", IMPERSONATED_OWNER],
  ])("rejects %s deleting sandbox scope with 403", async (_label, session) => {
    vi.mocked(auth).mockResolvedValue(session);
    const res = await DELETE(
      new Request("http://localhost/api/insights/snap-1?scope=sandbox", { method: "DELETE" }),
      makeIdCtx("snap-1"),
    );
    expect(res.status).toBe(403);
    expect(deleteInsightSnapshot).not.toHaveBeenCalled();
  });
});
