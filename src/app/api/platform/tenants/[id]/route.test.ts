import { describe, it, expect, vi, beforeEach } from "vitest";
import { PATCH, DELETE } from "./route";
import { auth } from "@/lib/auth";
import {
  getTenantDetail,
  updateTenant,
  archiveTenant,
  DuplicateNalaniagaStoreIdError,
} from "@/lib/platform";
import { recordAuditFromSession } from "@/lib/audit";

vi.mock("@/lib/auth", () => ({
  auth: vi.fn(),
}));

vi.mock("@/lib/platform", () => {
  class DuplicateNalaniagaStoreIdError extends Error {
    constructor(message = "nalaniagaStoreId sudah digunakan tenant lain") {
      super(message);
      this.name = "DuplicateNalaniagaStoreIdError";
    }
  }
  return {
    getTenantDetail: vi.fn(),
    updateTenant: vi.fn(),
    archiveTenant: vi.fn(),
    DuplicateNalaniagaStoreIdError,
  };
});

vi.mock("@/lib/authStore", () => ({
  listUsersPaginated: vi.fn(),
}));

vi.mock("@/lib/audit", () => ({
  recordAuditFromSession: vi.fn().mockResolvedValue(undefined),
}));

const ADMIN_SESSION = {
  user: {
    id: "admin-1",
    email: "admin@pintasend.id",
    role: "platform_admin",
    tenantId: "platform-tenant-id",
  },
};

const TENANT_FIXTURE = {
  id: "tenant-1",
  name: "Toko Maju",
  nalaniagaStoreId: null,
  createdAt: "2026-10-01T00:00:00.000Z",
  suspendedAt: null,
  archivedAt: null,
  planId: "plan-1",
  planName: "Latte",
  delayEnabled: false,
  delayAddonActive: false,
  watermarkAddonActive: false,
  messageRetentionDays: 30,
  devices: 1,
  users: 2,
  messages: 10,
};

function jsonReq(method: string, body: unknown) {
  return new Request("http://localhost/api/platform/tenants/tenant-1", {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function ctx(id = "tenant-1") {
  return { params: Promise.resolve({ id }) };
}

describe("PATCH /api/platform/tenants/[id]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when unauthenticated", async () => {
    vi.mocked(auth).mockResolvedValueOnce(null as never);
    const res = await PATCH(jsonReq("PATCH", { name: "Baru" }), ctx());
    expect(res.status).toBe(401);
  });

  it("returns 403 when caller is not platform_admin", async () => {
    vi.mocked(auth).mockResolvedValueOnce({
      user: { id: "u-1", email: "u@test.id", role: "tenant_admin", tenantId: "tenant-1" },
    } as never);
    const res = await PATCH(jsonReq("PATCH", { name: "Baru" }), ctx());
    expect(res.status).toBe(403);
  });

  it("returns 400 on invalid body", async () => {
    vi.mocked(auth).mockResolvedValueOnce(ADMIN_SESSION as never);
    const res = await PATCH(jsonReq("PATCH", { name: "   " }), ctx());
    expect(res.status).toBe(400);
  });

  it("returns 404 when tenant is not found", async () => {
    vi.mocked(auth).mockResolvedValueOnce(ADMIN_SESSION as never);
    vi.mocked(updateTenant).mockResolvedValueOnce(null);
    const res = await PATCH(jsonReq("PATCH", { name: "Toko Baru" }), ctx());
    expect(res.status).toBe(404);
  });

  it("returns 409 when nalaniagaStoreId duplicates another tenant", async () => {
    vi.mocked(auth).mockResolvedValueOnce(ADMIN_SESSION as never);
    vi.mocked(updateTenant).mockRejectedValueOnce(new DuplicateNalaniagaStoreIdError());
    const res = await PATCH(
      jsonReq("PATCH", { nalaniagaStoreId: "store-dup" }),
      ctx(),
    );
    expect(res.status).toBe(409);
  });

  it("returns 200 and records audit on success", async () => {
    vi.mocked(auth).mockResolvedValueOnce(ADMIN_SESSION as never);
    const updated = { ...TENANT_FIXTURE, name: "Toko Baru" };
    vi.mocked(updateTenant).mockResolvedValueOnce(updated);

    const res = await PATCH(jsonReq("PATCH", { name: "  Toko Baru  " }), ctx());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ ok: true, tenant: updated });
    expect(updateTenant).toHaveBeenCalledWith("tenant-1", { name: "Toko Baru" });
    expect(recordAuditFromSession).toHaveBeenCalledWith(
      ADMIN_SESSION,
      expect.objectContaining({
        tenantId: "tenant-1",
        action: "tenant.update",
        targetType: "tenant",
        targetId: "tenant-1",
      }),
    );
  });

  it("allows updating catalogScope to campus", async () => {
    vi.mocked(auth).mockResolvedValueOnce(ADMIN_SESSION as never);
    const updated = { ...TENANT_FIXTURE, catalogScope: "campus" };
    vi.mocked(updateTenant).mockResolvedValueOnce(updated);

    const res = await PATCH(jsonReq("PATCH", { catalogScope: "campus" }), ctx());
    expect(res.status).toBe(200);
    expect(updateTenant).toHaveBeenCalledWith("tenant-1", { catalogScope: "campus" });
  });
});

describe("DELETE /api/platform/tenants/[id]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when unauthenticated", async () => {
    vi.mocked(auth).mockResolvedValueOnce(null as never);
    const res = await DELETE(jsonReq("DELETE", { confirmName: "Toko Maju" }), ctx());
    expect(res.status).toBe(401);
  });

  it("returns 403 when caller is not platform_admin", async () => {
    vi.mocked(auth).mockResolvedValueOnce({
      user: { id: "u-1", email: "u@test.id", role: "owner", tenantId: "tenant-2" },
    } as never);
    const res = await DELETE(jsonReq("DELETE", { confirmName: "Toko Maju" }), ctx());
    expect(res.status).toBe(403);
  });

  it("returns 403 when attempting to archive self tenant", async () => {
    vi.mocked(auth).mockResolvedValueOnce(ADMIN_SESSION as never);
    const res = await DELETE(
      jsonReq("DELETE", { confirmName: "Platform" }),
      ctx("platform-tenant-id"),
    );
    expect(res.status).toBe(403);
    expect(archiveTenant).not.toHaveBeenCalled();
  });

  it("returns 404 when tenant is not found", async () => {
    vi.mocked(auth).mockResolvedValueOnce(ADMIN_SESSION as never);
    vi.mocked(getTenantDetail).mockResolvedValueOnce(null);
    const res = await DELETE(jsonReq("DELETE", { confirmName: "Toko Maju" }), ctx());
    expect(res.status).toBe(404);
  });

  it("returns 400 when confirmName does not strictly match tenant.name", async () => {
    vi.mocked(auth).mockResolvedValueOnce(ADMIN_SESSION as never);
    vi.mocked(getTenantDetail).mockResolvedValueOnce(TENANT_FIXTURE);
    const res = await DELETE(jsonReq("DELETE", { confirmName: "toko maju" }), ctx());
    expect(res.status).toBe(400);
    expect(archiveTenant).not.toHaveBeenCalled();
  });

  it("returns 409 when tenant is already archived", async () => {
    vi.mocked(auth).mockResolvedValueOnce(ADMIN_SESSION as never);
    vi.mocked(getTenantDetail).mockResolvedValueOnce(TENANT_FIXTURE);
    vi.mocked(archiveTenant).mockResolvedValueOnce({ ok: false, reason: "already_archived" });
    const res = await DELETE(jsonReq("DELETE", { confirmName: "Toko Maju" }), ctx());
    expect(res.status).toBe(409);
  });

  it("returns 200 and records audit on soft-archive", async () => {
    vi.mocked(auth).mockResolvedValueOnce(ADMIN_SESSION as never);
    vi.mocked(getTenantDetail).mockResolvedValueOnce(TENANT_FIXTURE);
    vi.mocked(archiveTenant).mockResolvedValueOnce({
      ok: true,
      archivedAt: "2026-12-28T00:00:00.000Z",
    });

    const res = await DELETE(jsonReq("DELETE", { confirmName: "Toko Maju" }), ctx());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ ok: true, archivedAt: "2026-12-28T00:00:00.000Z" });
    expect(recordAuditFromSession).toHaveBeenCalledWith(
      ADMIN_SESSION,
      expect.objectContaining({
        tenantId: "tenant-1",
        action: "tenant.archive",
        targetType: "tenant",
        targetId: "tenant-1",
      }),
    );
  });

  it("returns 500 when archiveTenant throws", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(auth).mockResolvedValueOnce(ADMIN_SESSION as never);
    vi.mocked(getTenantDetail).mockResolvedValueOnce(TENANT_FIXTURE);
    vi.mocked(archiveTenant).mockRejectedValueOnce(new Error("DB error"));

    const res = await DELETE(jsonReq("DELETE", { confirmName: "Toko Maju" }), ctx());
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Gagal mengarsipkan tenant" });
    expect(errSpy).toHaveBeenCalledWith("platform/tenants/[id] DELETE:", expect.any(Error));
    errSpy.mockRestore();
  });
});
