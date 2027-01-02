import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/tenantGate", () => ({ getTenantActivation: vi.fn() }));
vi.mock("@/lib/billingRenewal", () => ({ ensureCurrentPeriod: vi.fn() }));
vi.mock("@/lib/credit", () => ({ getBalance: vi.fn() }));
vi.mock("@/lib/billing", () => ({ listOrders: vi.fn() }));
vi.mock("@/lib/devices", () => ({ listDevicesForTenant: vi.fn() }));
vi.mock("@/lib/catalog", () => ({
  getCatalogForScope: vi.fn(),
  normalizeCatalogScope: (raw: unknown) => (raw === "campus" ? "campus" : "umkm"),
}));
vi.mock("@/lib/ocr/gate", () => ({ checkOcrAccess: vi.fn() }));
vi.mock("@/lib/db", () => ({ queryOne: vi.fn() }));

import { auth } from "@/lib/auth";
import { getTenantActivation } from "@/lib/tenantGate";
import { ensureCurrentPeriod } from "@/lib/billingRenewal";
import { getBalance } from "@/lib/credit";
import { listOrders } from "@/lib/billing";
import { listDevicesForTenant } from "@/lib/devices";
import { getCatalogForScope } from "@/lib/catalog";
import { checkOcrAccess } from "@/lib/ocr/gate";
import { queryOne } from "@/lib/db";
import { GET } from "./route";

const mockedAuth = vi.mocked(auth);
const mockedActivation = vi.mocked(getTenantActivation);
const mockedEnsure = vi.mocked(ensureCurrentPeriod);
const mockedBalance = vi.mocked(getBalance);
const mockedOrders = vi.mocked(listOrders);
const mockedDevices = vi.mocked(listDevicesForTenant);
const mockedCatalog = vi.mocked(getCatalogForScope);
const mockedOcr = vi.mocked(checkOcrAccess);
const mockedQueryOne = vi.mocked(queryOne);

const ownerSession = {
  user: { id: "u1", email: "owner@x.id", role: "owner", tenantId: "t1" },
};
const memberSession = {
  user: { id: "u3", email: "member@x.id", role: "member", tenantId: "t1" },
};
const platformAdminSession = {
  user: { id: "u-pa", email: "admin@x.id", role: "platform_admin", tenantId: "t1" },
};

const catalog = { plans: [], addons: [], settings: {} };

const planRow = {
  planId: "plan-latte",
  planName: "Latte",
  planKind: "subscription",
  priceMonthly: 150000,
  priceDisplay: "Rp 150.000/bulan",
  maxMessagesPerMonth: 500,
  maxDevices: 3,
  maxUsers: 5,
  activatedAt: "2026-08-01T00:00:00Z",
  suspendedAt: null,
  planAssignedAt: "2026-08-01T00:00:00Z",
  planPeriodEnd: "2026-09-30T17:00:00Z",
};

beforeEach(() => {
  vi.clearAllMocks();
  mockedEnsure.mockResolvedValue({ invoiceCreated: false, orderCreated: false });
  mockedBalance.mockResolvedValue(0);
  mockedOrders.mockResolvedValue([]);
  mockedDevices.mockResolvedValue([]);
  mockedCatalog.mockResolvedValue(catalog as never);
  mockedOcr.mockResolvedValue({
    allowed: false,
    tier: null,
    source: null,
    used: 0,
    max: 0,
    baseQuota: 0,
    overflowUsed: 0,
    overflowAiUnits: 0,
    periodKey: null,
    reason: "addon_required",
  });
  mockedQueryOne.mockResolvedValue(planRow as never);
  mockedActivation.mockResolvedValue({
    activatedAt: "2026-08-01T00:00:00Z",
    suspendedAt: null,
    planId: "plan-latte",
    pending: false,
  } as never);
});

describe("GET /api/billing/my", () => {
  it("tanpa session → 401; member → 403", async () => {
    mockedAuth.mockResolvedValue(null as never);
    expect((await GET()).status).toBe(401);
    mockedAuth.mockResolvedValue(memberSession as never);
    expect((await GET()).status).toBe(403);
  });

  it("owner → renewal lazy dipicu & ringkasan lengkap dikembalikan", async () => {
    mockedAuth.mockResolvedValue(ownerSession as never);
    mockedEnsure.mockResolvedValueOnce({ invoiceCreated: true, orderCreated: true });
    mockedBalance.mockResolvedValueOnce(120);
    mockedOrders.mockResolvedValueOnce([{ id: "o1", status: "pending" }] as never);
    mockedDevices.mockResolvedValueOnce([{ id: "d1" }, { id: "d2" }] as never);

    const res = await GET();
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      plan: { planName: string };
      balance: number;
      orders: unknown[];
      pending: boolean;
      deviceCount: number;
      renewalTriggered: boolean;
    };
    expect(mockedEnsure).toHaveBeenCalledWith("t1");
    expect(data.plan.planName).toBe("Latte");
    expect(data.balance).toBe(120);
    expect(data.orders).toHaveLength(1);
    expect(data.pending).toBe(false);
    expect(data.deviceCount).toBe(2);
    expect(data.renewalTriggered).toBe(true);
    expect(mockedOcr).toHaveBeenCalledWith("t1");
  });

  it("mengembalikan ringkasan kuota OCR (demo overflow & addon aktif)", async () => {
    mockedAuth.mockResolvedValue(ownerSession as never);
    mockedOcr.mockResolvedValueOnce({
      allowed: true,
      tier: "basic",
      source: "demo_trial",
      used: 12,
      max: 35,
      baseQuota: 10,
      overflowUsed: 2,
      overflowAiUnits: 4,
      periodKey: "trial:2026-12-29",
      reason: "ok",
    });

    const res = await GET();
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      ocr: {
        allowed: boolean;
        tier: string;
        source: string;
        used: number;
        max: number;
        baseQuota: number;
        overflowUsed: number;
        overflowAiUnits: number;
      };
    };
    expect(data.ocr).toMatchObject({
      allowed: true,
      tier: "basic",
      source: "demo_trial",
      used: 12,
      max: 35,
      baseQuota: 10,
      overflowUsed: 2,
      overflowAiUnits: 4,
    });
  });

  it("platform_admin di User Dashboard → tetap 200 untuk tenant aktifnya", async () => {
    mockedAuth.mockResolvedValue(platformAdminSession as never);
    const res = await GET();
    expect(res.status).toBe(200);
    const data = (await res.json()) as { plan: { planName: string } };
    expect(data.plan.planName).toBe("Latte");
  });

  it("akun demo (trialEndsAt atau DEMO_PLAN_ID) → isDemo true", async () => {
    mockedAuth.mockResolvedValue(ownerSession as never);
    mockedActivation.mockResolvedValueOnce({
      activatedAt: "2026-12-22T00:00:00Z",
      suspendedAt: null,
      planId: "00000000-0000-7000-8000-000000000104",
      trialEndsAt: "2027-01-05T00:00:00Z",
      trialExpired: false,
      pending: false,
    } as never);
    mockedQueryOne.mockResolvedValueOnce({
      ...planRow,
      planId: "00000000-0000-7000-8000-000000000104",
      planName: "Demo 14 Hari",
      maxAiRepliesPerDay: 50,
    } as never);
    const res = await GET();
    expect(res.status).toBe(200);
    const data = (await res.json()) as { isDemo: boolean; plan: { maxAiRepliesPerDay: number } };
    expect(data.isDemo).toBe(true);
    expect(data.plan.maxAiRepliesPerDay).toBe(50);
  });

  it("tenant pending (belum aktivasi) → pending true, plan tetap dari join", async () => {
    mockedAuth.mockResolvedValue(ownerSession as never);
    mockedActivation.mockResolvedValueOnce({
      activatedAt: null,
      suspendedAt: null,
      planId: null,
      pending: true,
    } as never);
    mockedQueryOne.mockResolvedValueOnce(null as never); // tanpa plan
    const res = await GET();
    const data = (await res.json()) as { plan: unknown; pending: boolean };
    expect(data.pending).toBe(true);
    expect(data.plan).toBeNull();
  });

  it("tenant catalogScope campus → memuat katalog campus", async () => {
    mockedAuth.mockResolvedValue(ownerSession as never);
    mockedQueryOne.mockResolvedValueOnce({
      ...planRow,
      planId: "00000000-0000-7000-8000-000000000104",
      planName: "Demo 14 Hari",
      catalogScope: "campus",
      waiveActivationFee: false,
    } as never);
    mockedCatalog.mockResolvedValueOnce({
      scope: "campus",
      plans: [{ id: "00000000-0000-7000-8000-000000000105", name: "Kampus Starter" }],
      addons: [],
      settings: {},
    } as never);

    const res = await GET();
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      catalogScope: string;
      catalog: { scope: string; plans: { name: string }[] };
    };
    expect(mockedCatalog).toHaveBeenCalledWith("campus");
    expect(data.catalogScope).toBe("campus");
    expect(data.catalog.plans[0].name).toBe("Kampus Starter");
  });
});
