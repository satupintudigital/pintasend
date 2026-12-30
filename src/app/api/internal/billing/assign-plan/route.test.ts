import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { computeTermPeriodEnd } from "@/lib/billingTerms";

const mocks = {
  query: vi.fn(),
  queryOne: vi.fn(),
  recordAudit: vi.fn(),
  syncTenantD1: vi.fn(),
  invalidateAiQuotaCache: vi.fn(),
  invalidateTenantConfig: vi.fn(),
};

vi.mock("@/lib/db", () => ({
  query: (...args: unknown[]) => mocks.query(...args),
  queryOne: (...args: unknown[]) => mocks.queryOne(...args),
}));
vi.mock("@/lib/audit", () => ({
  recordAudit: (...args: unknown[]) => mocks.recordAudit(...args),
}));
vi.mock("@/lib/tenantStore", () => ({
  syncTenantD1: (...args: unknown[]) => mocks.syncTenantD1(...args),
}));
vi.mock("@/lib/quota", () => ({
  invalidateAiQuotaCache: (...args: unknown[]) => mocks.invalidateAiQuotaCache(...args),
}));
vi.mock("@/lib/tenantConfig", () => ({
  invalidateTenantConfig: (...args: unknown[]) => mocks.invalidateTenantConfig(...args),
}));

import { POST } from "./route";

const SECRET = "test-portal-secret";
const TENANT_ID = "01a29b75-dc1c-78de-9af5-3a306f373ff0";
const PLAN_ID = "00000000-0000-7000-8000-000000000106";
const PERIOD_END = "2027-12-28T16:59:59.999Z";

const DEMO_TENANT = {
  id: TENANT_ID,
  name: "Institut Teknologi Sawit Indonesia",
  suspendedAt: null,
  planId: "00000000-0000-7000-8000-000000000104",
  planAssignedAt: "2026-12-22T01:55:22.542Z",
  planPeriodEnd: null,
  activatedAt: "2026-12-22T01:55:22.542Z",
  trialEndsAt: "2027-01-05T01:55:22.268Z",
};

function makeRequest(body: unknown, headers: Record<string, string> = { "X-Portal-Service-Secret": SECRET }) {
  return new Request("http://localhost/api/internal/billing/assign-plan", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

describe("POST /api/internal/billing/assign-plan", () => {
  const originalInternal = process.env.PINTASEND_INTERNAL_SECRET;
  const originalPortal = process.env.PORTAL_SERVICE_SECRET;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.PINTASEND_INTERNAL_SECRET = SECRET;
    delete process.env.PORTAL_SERVICE_SECRET;
    mocks.syncTenantD1.mockResolvedValue(true);
    mocks.invalidateAiQuotaCache.mockResolvedValue(undefined);
    mocks.invalidateTenantConfig.mockResolvedValue(undefined);
    mocks.recordAudit.mockResolvedValue(undefined);
  });

  afterEach(() => {
    if (originalInternal === undefined) delete process.env.PINTASEND_INTERNAL_SECRET;
    else process.env.PINTASEND_INTERNAL_SECRET = originalInternal;
    if (originalPortal === undefined) delete process.env.PORTAL_SERVICE_SECRET;
    else process.env.PORTAL_SERVICE_SECRET = originalPortal;
  });

  it("404 bila secret belum dikonfigurasi", async () => {
    delete process.env.PINTASEND_INTERNAL_SECRET;
    const res = await POST(makeRequest({ tenant_id: TENANT_ID, plan_id: PLAN_ID, period_end: PERIOD_END }));
    expect(res.status).toBe(404);
    expect(mocks.queryOne).not.toHaveBeenCalled();
  });

  it("401 bila secret salah", async () => {
    const res = await POST(
      makeRequest({ tenant_id: TENANT_ID, plan_id: PLAN_ID, period_end: PERIOD_END }, {
        "X-Portal-Service-Secret": "wrong",
      }),
    );
    expect(res.status).toBe(401);
  });

  it("400 bila tenant_id / plan_id kosong", async () => {
    const res = await POST(makeRequest({ tenant_id: "", plan_id: PLAN_ID, period_end: PERIOD_END }));
    expect(res.status).toBe(400);
  });

  it("400 bila period_end tidak valid dan term_months tidak diberikan", async () => {
    const res = await POST(makeRequest({ tenant_id: TENANT_ID, plan_id: PLAN_ID, period_end: "bukan-tanggal" }));
    expect(res.status).toBe(400);
  });

  it("400 bila plan tidak ditemukan / tidak aktif", async () => {
    mocks.queryOne.mockResolvedValueOnce(undefined);
    const res = await POST(makeRequest({ tenant_id: TENANT_ID, plan_id: PLAN_ID, period_end: PERIOD_END }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Plan tidak ditemukan atau tidak aktif" });
  });

  it("404 bila tenant tidak ditemukan", async () => {
    mocks.queryOne
      .mockResolvedValueOnce({ id: PLAN_ID, name: "Kampus Pro (Mocha Plus)" })
      .mockResolvedValueOnce(undefined);
    const res = await POST(makeRequest({ tenant_id: TENANT_ID, plan_id: PLAN_ID, period_end: PERIOD_END }));
    expect(res.status).toBe(404);
  });

  it("assign plan: update Tenant + D1 + invalidasi cache + audit", async () => {
    mocks.queryOne
      .mockResolvedValueOnce({ id: PLAN_ID, name: "Kampus Pro (Mocha Plus)" })
      .mockResolvedValueOnce(DEMO_TENANT);
    mocks.query.mockResolvedValueOnce([{ id: TENANT_ID }]);

    const res = await POST(
      makeRequest({
        tenant_id: TENANT_ID,
        plan_id: PLAN_ID,
        period_end: PERIOD_END,
        source: "client_portal_invoice",
        reference: {
          invoice_id: "dc1cc97f-5447-4ed6-a0d1-6e5f0e0a11c0",
          invoice_number: "PTSD-INV-20261229-0001",
          subscription_id: "3e42b22e-d492-4a5f-b64c-1d5fd3bf57a3",
          client_id: "f2803c59-c031-41e3-9954-e8dfa08116fc",
        },
      }),
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toMatchObject({
      ok: true,
      action: "assign_plan",
      tenant_id: TENANT_ID,
      plan_id: PLAN_ID,
      plan_name: "Kampus Pro (Mocha Plus)",
      period_end: PERIOD_END,
      changed: true,
      idempotent: false,
      previous_plan_id: DEMO_TENANT.planId,
    });

    const [updateSql, updateParams] = mocks.query.mock.calls[0] as [string, unknown[]];
    expect(updateSql).toContain('UPDATE "Tenant"');
    expect(updateSql).toContain('"planPeriodEnd"');
    expect(updateSql).toContain('"trialEndsAt" = NULL');
    expect(updateSql).toContain('"activatedAt" = COALESCE("activatedAt", now())');
    expect(updateParams).toEqual([TENANT_ID, PLAN_ID, PERIOD_END]);

    expect(mocks.syncTenantD1).toHaveBeenCalledWith(
      expect.objectContaining({
        id: TENANT_ID,
        name: DEMO_TENANT.name,
        planId: PLAN_ID,
        trialEndsAt: null,
        activatedAt: DEMO_TENANT.activatedAt,
      }),
    );
    expect(mocks.invalidateAiQuotaCache).toHaveBeenCalledWith(TENANT_ID);
    expect(mocks.invalidateTenantConfig).toHaveBeenCalledWith(TENANT_ID);
    expect(mocks.recordAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: TENANT_ID,
        action: "billing.plan.assigned_by_portal",
        targetType: "Tenant",
        targetId: TENANT_ID,
        meta: expect.objectContaining({
          plan_id: PLAN_ID,
          period_end: PERIOD_END,
          source: "client_portal_invoice",
          reference: expect.objectContaining({
            invoice_number: "PTSD-INV-20261229-0001",
          }),
        }),
      }),
    );
  });

  it("idempoten: plan sama & periode sudah tercakup → tidak update, tidak audit", async () => {
    const activeTenant = {
      ...DEMO_TENANT,
      planId: PLAN_ID,
      planPeriodEnd: "2028-01-31T16:59:59.999Z",
      trialEndsAt: null,
    };
    mocks.queryOne
      .mockResolvedValueOnce({ id: PLAN_ID, name: "Kampus Pro (Mocha Plus)" })
      .mockResolvedValueOnce(activeTenant);

    const res = await POST(makeRequest({ tenant_id: TENANT_ID, plan_id: PLAN_ID, period_end: PERIOD_END }));
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toMatchObject({
      ok: true,
      changed: false,
      idempotent: true,
      plan_id: PLAN_ID,
      period_end: activeTenant.planPeriodEnd,
    });
    expect(mocks.query).not.toHaveBeenCalled();
    expect(mocks.syncTenantD1).not.toHaveBeenCalled();
    expect(mocks.recordAudit).not.toHaveBeenCalled();
  });

  it("kalah balapan: UPDATE 0 baris → jawab idempoten dengan state terbaru", async () => {
    mocks.queryOne
      .mockResolvedValueOnce({ id: PLAN_ID, name: "Kampus Pro (Mocha Plus)" })
      .mockResolvedValueOnce(DEMO_TENANT)
      .mockResolvedValueOnce({
        ...DEMO_TENANT,
        planId: PLAN_ID,
        planPeriodEnd: PERIOD_END,
        trialEndsAt: null,
      });
    mocks.query.mockResolvedValueOnce([]);

    const res = await POST(makeRequest({ tenant_id: TENANT_ID, plan_id: PLAN_ID, period_end: PERIOD_END }));
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toMatchObject({ ok: true, changed: false, idempotent: true, plan_id: PLAN_ID });
    expect(mocks.syncTenantD1).not.toHaveBeenCalled();
    expect(mocks.recordAudit).not.toHaveBeenCalled();
  });

  it("fallback term_months: hitung period_end 12 bulan WIB", async () => {
    mocks.queryOne
      .mockResolvedValueOnce({ id: PLAN_ID, name: "Kampus Pro (Mocha Plus)" })
      .mockResolvedValueOnce(DEMO_TENANT);
    mocks.query.mockResolvedValueOnce([{ id: TENANT_ID }]);

    const before = Date.now();
    const res = await POST(makeRequest({ tenant_id: TENANT_ID, plan_id: PLAN_ID, term_months: 12 }));
    const after = Date.now();
    expect(res.status).toBe(200);
    const body = (await res.json()) as { period_end: string };
    const expectedStart = computeTermPeriodEnd(new Date(before), 12).getTime();
    const expectedEnd = computeTermPeriodEnd(new Date(after), 12).getTime();
    const actual = new Date(body.period_end).getTime();
    expect(actual).toBeGreaterThanOrEqual(expectedStart);
    expect(actual).toBeLessThanOrEqual(expectedEnd);
  });

  it("menerima PORTAL_SERVICE_SECRET sebagai fallback secret", async () => {
    delete process.env.PINTASEND_INTERNAL_SECRET;
    process.env.PORTAL_SERVICE_SECRET = "portal-fallback-secret";
    mocks.queryOne
      .mockResolvedValueOnce({ id: PLAN_ID, name: "Kampus Pro (Mocha Plus)" })
      .mockResolvedValueOnce(DEMO_TENANT);
    mocks.query.mockResolvedValueOnce([{ id: TENANT_ID }]);

    const res = await POST(
      makeRequest(
        { tenant_id: TENANT_ID, plan_id: PLAN_ID, period_end: PERIOD_END },
        { "X-Portal-Service-Secret": "portal-fallback-secret" },
      ),
    );
    expect(res.status).toBe(200);
  });
});
