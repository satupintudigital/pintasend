import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db", () => ({ query: vi.fn() }));
vi.mock("@/lib/d1", () => ({ queryD1: vi.fn() }));
vi.mock("@/lib/gateway", () => ({
  describeSessionFailure: vi.fn(),
  gateway: { getSession: vi.fn(), deleteWebhook: vi.fn(), deleteSession: vi.fn() },
  GatewayError: class GatewayError extends Error {
    status = 500;
  },
  publicGatewayError: vi.fn(() => "Gateway error"),
}));
vi.mock("@/lib/devices", () => ({
  cloneDeviceToD1: vi.fn(async () => undefined),
  deleteDeviceFromD1: vi.fn(async () => undefined),
  ensureDeviceWebhookEvents: vi.fn(async () => ({ changed: false })),
  getDeviceForTenant: vi.fn(),
  gatewayRestrictionToJson: vi.fn(() => null),
}));
vi.mock("@/lib/rate-limit", () => ({
  checkRateLimit: vi.fn(async () => ({ allowed: true, retryAfterSec: 0 })),
  clientIp: () => "127.0.0.1",
  rateLimitResponse: () => Response.json({ error: "rate limited" }, { status: 429 }),
}));
vi.mock("@/lib/deviceCache", () => ({
  getCachedDevice: vi.fn(),
  setCachedDevice: vi.fn(),
  deleteCachedDevice: vi.fn(async () => undefined),
  deleteCachedDeviceList: vi.fn(async () => undefined),
  shouldReconcileWebhook: vi.fn(async () => false),
}));
vi.mock("@/lib/audit", () => ({
  recordAuditFromSession: vi.fn(async () => undefined),
}));
vi.mock("@/lib/tenantGate", () => ({
  assertTenantCanOperate: vi.fn(async () => ({ ok: true })),
}));

import { auth } from "@/lib/auth";
import { query } from "@/lib/db";
import { cloneDeviceToD1, getDeviceForTenant } from "@/lib/devices";
import { deleteCachedDevice, deleteCachedDeviceList } from "@/lib/deviceCache";
import { recordAuditFromSession } from "@/lib/audit";
import { assertTenantCanOperate } from "@/lib/tenantGate";
import { PATCH } from "./route";

const mockedAuth = vi.mocked(auth);
const mockedQuery = vi.mocked(query);
const mockedGetDevice = vi.mocked(getDeviceForTenant);
const mockedCloneD1 = vi.mocked(cloneDeviceToD1);
const mockedDelCache = vi.mocked(deleteCachedDevice);
const mockedDelListCache = vi.mocked(deleteCachedDeviceList);
const mockedAudit = vi.mocked(recordAuditFromSession);
const mockedGate = vi.mocked(assertTenantCanOperate);

const session = (role: string, tenantId = "t1") =>
  ({ user: { id: "u1", email: "owner@t1.id", name: "Owner", role, tenantId } }) as never;

const params = (id = "dev1") => ({ params: Promise.resolve({ id }) });

const sampleDevice = {
  id: "dev1",
  tenantId: "t1",
  label: "CS Lama",
  sessionId: "sess-1",
  webhookId: "wh-1",
  phone: "628123456789",
  restriction: null,
  status: "ready",
  backend: "openwa",
  createdAt: "2026-12-20T00:00:00.000Z",
  updatedAt: "2026-12-20T00:00:00.000Z",
};

function patchReq(body: unknown) {
  return new Request("http://localhost/api/devices/dev1", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("PATCH /api/devices/[id]", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 without session and 403 for member/supervisor or suspended tenant", async () => {
    mockedAuth.mockResolvedValueOnce(null as never);
    expect((await PATCH(patchReq({ label: "CS Baru" }), params())).status).toBe(401);

    mockedAuth.mockResolvedValueOnce(session("supervisor"));
    expect((await PATCH(patchReq({ label: "CS Baru" }), params())).status).toBe(403);

    mockedAuth.mockResolvedValueOnce(session("owner"));
    mockedGate.mockResolvedValueOnce({ ok: false, error: "Tenant suspended" } as never);
    expect((await PATCH(patchReq({ label: "CS Baru" }), params())).status).toBe(403);
  });

  it("returns 400 when label is empty or exceeds 80 chars", async () => {
    mockedAuth.mockResolvedValue(session("tenant_admin"));
    expect((await PATCH(patchReq({ label: "   " }), params())).status).toBe(400);
    expect((await PATCH(patchReq({ label: "a".repeat(81) }), params())).status).toBe(400);
  });

  it("returns 404 when device is not found for tenant", async () => {
    mockedAuth.mockResolvedValueOnce(session("owner"));
    mockedGetDevice.mockResolvedValueOnce(undefined);

    const res = await PATCH(patchReq({ label: "CS Utama" }), params("dev-x"));
    expect(res.status).toBe(404);
  });

  it("updates Neon, clones D1, invalidates caches, audits, and returns 200", async () => {
    const updatedDevice = { ...sampleDevice, label: "CS Utama", updatedAt: "2026-12-27T12:00:00.000Z" };
    const sess = session("owner");
    mockedAuth.mockResolvedValueOnce(sess);
    mockedGetDevice.mockResolvedValueOnce(sampleDevice);
    mockedQuery.mockResolvedValueOnce([updatedDevice]);

    const res = await PATCH(patchReq({ label: "  CS Utama  " }), params("dev1"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, device: updatedDevice });
    expect(mockedQuery).toHaveBeenCalledTimes(1);
    expect(mockedCloneD1).toHaveBeenCalledWith(updatedDevice);
    expect(mockedDelCache).toHaveBeenCalledWith("t1", "dev1");
    expect(mockedDelListCache).toHaveBeenCalledWith("t1");
    expect(mockedAudit).toHaveBeenCalledWith(
      sess,
      expect.objectContaining({
        tenantId: "t1",
        action: "device.update",
        targetType: "device",
        targetId: "dev1",
      }),
    );
  });
});
