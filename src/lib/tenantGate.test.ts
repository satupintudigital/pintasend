import { describe, it, expect, vi, beforeEach, type Mock } from "vitest";
import { getTenantActivation, assertTenantCanOperate, isPendingTenantActivation } from "./tenantGate";
import { queryOne } from "@/lib/db";
import { queryD1One } from "@/lib/d1";

vi.mock("@/lib/db", () => ({
  query: vi.fn(async () => []),
  queryOne: vi.fn(async () => undefined),
}));

vi.mock("@/lib/d1", () => ({
  queryD1One: vi.fn(async () => undefined),
}));

const q1 = queryOne as unknown as Mock;
const d1 = queryD1One as unknown as Mock;

beforeEach(() => {
  vi.clearAllMocks();
  d1.mockResolvedValue(undefined);
});

describe("tenantGate", () => {
  it("pending = activatedAt null", () => {
    expect(isPendingTenantActivation({ activatedAt: null })).toBe(true);
    expect(isPendingTenantActivation({ activatedAt: "2026-01-01" })).toBe(false);
  });

  it("getTenantActivation: baris kosong → pending", async () => {
    q1.mockResolvedValueOnce(undefined);
    const a = await getTenantActivation("t1");
    expect(a.pending).toBe(true);
    expect(a.activatedAt).toBeNull();
  });

  it("D1 hit: tidak memanggil Neon queryOne", async () => {
    d1.mockResolvedValueOnce({ activatedAt: "2026-01-01T00:00:00.000Z", suspendedAt: null });
    const a = await getTenantActivation("t1");
    expect(a).toEqual({
      activatedAt: "2026-01-01T00:00:00.000Z",
      suspendedAt: null,
      planId: null,
      trialEndsAt: null,
      trialExpired: false,
      pending: false,
    });
    expect(q1).not.toHaveBeenCalled();
  });

  it("D1 hit: pending & suspended dari D1", async () => {
    d1.mockResolvedValueOnce({ activatedAt: null, suspendedAt: "2026-08-01T00:00:00.000Z" });
    const a = await getTenantActivation("t1");
    expect(a.pending).toBe(true);
    expect(a.suspendedAt).toBe("2026-08-01T00:00:00.000Z");
    expect(q1).not.toHaveBeenCalled();
  });

  it("D1 miss: fallback ke Neon queryOne", async () => {
    d1.mockResolvedValueOnce(undefined);
    q1.mockResolvedValueOnce({ activatedAt: "2026-01-01T00:00:00.000Z", suspendedAt: null, planId: "p1" });
    const a = await getTenantActivation("t1");
    expect(a.pending).toBe(false);
    expect(a.planId).toBe("p1");
    expect(q1).toHaveBeenCalledTimes(1);
  });

  it("D1 error: fallback ke Neon queryOne", async () => {
    d1.mockRejectedValueOnce(new Error("d1 down"));
    q1.mockResolvedValueOnce({ activatedAt: null, suspendedAt: null, planId: null });
    const a = await getTenantActivation("t1");
    expect(a.pending).toBe(true);
    expect(q1).toHaveBeenCalledTimes(1);
  });

  it("includePlanId: planId diambil dari Neon, status dari D1", async () => {
    d1.mockResolvedValueOnce({ activatedAt: "2026-01-01T00:00:00.000Z", suspendedAt: null });
    q1.mockResolvedValueOnce({ planId: "p1" });
    const a = await getTenantActivation("t1", { includePlanId: true });
    expect(a.planId).toBe("p1");
    expect(a.pending).toBe(false);
    expect(q1).toHaveBeenCalledTimes(1);
  });

  it("assertTenantCanOperate via D1: aktif → ok; pending → TENANT_PENDING; suspended → TENANT_SUSPENDED", async () => {
    d1.mockResolvedValueOnce({ activatedAt: "2026-01-01T00:00:00.000Z", suspendedAt: null });
    expect(await assertTenantCanOperate("t1")).toEqual({ ok: true });

    d1.mockResolvedValueOnce({ activatedAt: null, suspendedAt: null });
    const pending = await assertTenantCanOperate("t1");
    expect(pending.ok).toBe(false);
    if (!pending.ok) expect(pending.code).toBe("TENANT_PENDING");

    d1.mockResolvedValueOnce({ activatedAt: "2026-01-01T00:00:00.000Z", suspendedAt: "2026-08-01T00:00:00.000Z" });
    const suspended = await assertTenantCanOperate("t1");
    expect(suspended.ok).toBe(false);
    if (!suspended.ok) expect(suspended.code).toBe("TENANT_SUSPENDED");
    expect(q1).not.toHaveBeenCalled();
  });

  it("demo: trialEndsAt di masa depan → aktif; sudah lewat → TENANT_TRIAL_EXPIRED", async () => {
    const future = new Date(Date.now() + 86_400_000).toISOString();
    const past = new Date(Date.now() - 86_400_000).toISOString();
    d1.mockResolvedValueOnce({ activatedAt: "2026-01-01T00:00:00.000Z", suspendedAt: null, trialEndsAt: future });
    const active = await getTenantActivation("t1");
    expect(active.trialEndsAt).toBe(future);
    expect(active.trialExpired).toBe(false);
    d1.mockResolvedValueOnce({ activatedAt: "2026-01-01T00:00:00.000Z", suspendedAt: null, trialEndsAt: future });
    expect(await assertTenantCanOperate("t1")).toEqual({ ok: true });

    d1.mockResolvedValueOnce({ activatedAt: "2026-01-01T00:00:00.000Z", suspendedAt: null, trialEndsAt: past });
    const expired = await getTenantActivation("t1");
    expect(expired.trialExpired).toBe(true);
    d1.mockResolvedValueOnce({ activatedAt: "2026-01-01T00:00:00.000Z", suspendedAt: null, trialEndsAt: past });
    const gate = await assertTenantCanOperate("t1");
    expect(gate.ok).toBe(false);
    if (!gate.ok) expect(gate.code).toBe("TENANT_TRIAL_EXPIRED");
  });

  it("assertTenantCanOperate: aktif → ok; pending → TENANT_PENDING; suspended → TENANT_SUSPENDED", async () => {
    q1.mockResolvedValueOnce({ activatedAt: "2026-01-01T00:00:00.000Z", suspendedAt: null, planId: "p1" });
    expect(await assertTenantCanOperate("t1")).toEqual({ ok: true });

    q1.mockResolvedValueOnce({ activatedAt: null, suspendedAt: null, planId: null });
    const pending = await assertTenantCanOperate("t1");
    expect(pending.ok).toBe(false);
    if (!pending.ok) expect(pending.code).toBe("TENANT_PENDING");

    q1.mockResolvedValueOnce({ activatedAt: "2026-01-01T00:00:00.000Z", suspendedAt: "2026-08-01T00:00:00.000Z", planId: "p1" });
    const suspended = await assertTenantCanOperate("t1");
    expect(suspended.ok).toBe(false);
    if (!suspended.ok) expect(suspended.code).toBe("TENANT_SUSPENDED");
  });
});