import { describe, it, expect, vi, beforeEach } from "vitest";
import { PATCH, DELETE } from "./route";
import { auth } from "@/lib/auth";
import {
  countTenantAdmins,
  deleteUser,
  getUserInTenant,
  updateUserProfile,
} from "@/lib/authStore";
import { recordAuditFromSession } from "@/lib/audit";

vi.mock("@/lib/auth", () => ({
  auth: vi.fn(),
}));

vi.mock("@/lib/authStore", () => ({
  getUserInTenant: vi.fn(),
  countTenantAdmins: vi.fn(),
  updateUserProfile: vi.fn(),
  deleteUser: vi.fn(),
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

const MEMBER_USER = {
  id: "user-1",
  tenantId: "tenant-1",
  email: "budi@tokomaju.id",
  name: "Budi",
  role: "member",
  createdAt: "2026-10-01T00:00:00.000Z",
};

const OWNER_USER = {
  id: "user-owner",
  tenantId: "tenant-1",
  email: "owner@tokomaju.id",
  name: "Owner",
  role: "owner",
  createdAt: "2026-10-01T00:00:00.000Z",
};

const TENANT_ADMIN_USER = {
  id: "user-ta",
  tenantId: "tenant-1",
  email: "ta@tokomaju.id",
  name: "Tenant Admin",
  role: "tenant_admin",
  createdAt: "2026-10-01T00:00:00.000Z",
};

function jsonReq(method: string, body?: unknown) {
  return new Request("http://localhost/api/platform/tenants/tenant-1/users/user-1", {
    method,
    headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

function ctx(id = "tenant-1", userId = "user-1") {
  return { params: Promise.resolve({ id, userId }) };
}

describe("PATCH /api/platform/tenants/[id]/users/[userId]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when unauthenticated", async () => {
    vi.mocked(auth).mockResolvedValueOnce(null as never);
    const res = await PATCH(jsonReq("PATCH", { name: "Budi Baru" }), ctx());
    expect(res.status).toBe(401);
  });

  it("returns 403 when caller is not platform_admin", async () => {
    vi.mocked(auth).mockResolvedValueOnce({
      user: { id: "u-9", email: "u@test.id", role: "tenant_admin", tenantId: "tenant-1" },
    } as never);
    const res = await PATCH(jsonReq("PATCH", { name: "Budi Baru" }), ctx());
    expect(res.status).toBe(403);
  });

  it("returns 400 on empty patch body", async () => {
    vi.mocked(auth).mockResolvedValueOnce(ADMIN_SESSION as never);
    const res = await PATCH(jsonReq("PATCH", {}), ctx());
    expect(res.status).toBe(400);
  });

  it("returns 400 on invalid name or role", async () => {
    vi.mocked(auth).mockResolvedValueOnce(ADMIN_SESSION as never);
    const res1 = await PATCH(jsonReq("PATCH", { name: "   " }), ctx());
    expect(res1.status).toBe(400);

    vi.mocked(auth).mockResolvedValueOnce(ADMIN_SESSION as never);
    const res2 = await PATCH(jsonReq("PATCH", { role: "platform_admin" }), ctx());
    expect(res2.status).toBe(400);
  });

  it("returns 404 when user is not found or belongs to another tenant", async () => {
    vi.mocked(auth).mockResolvedValueOnce(ADMIN_SESSION as never);
    vi.mocked(getUserInTenant).mockResolvedValueOnce(undefined);
    const res = await PATCH(jsonReq("PATCH", { name: "Baru" }), ctx("tenant-other", "user-1"));
    expect(res.status).toBe(404);
    expect(getUserInTenant).toHaveBeenCalledWith("user-1", "tenant-other");
    expect(updateUserProfile).not.toHaveBeenCalled();
  });

  it("returns 409 when demoting the last admin/owner to member", async () => {
    vi.mocked(auth).mockResolvedValueOnce(ADMIN_SESSION as never);
    vi.mocked(getUserInTenant).mockResolvedValueOnce(OWNER_USER);
    vi.mocked(countTenantAdmins).mockResolvedValueOnce(1);

    const res = await PATCH(jsonReq("PATCH", { role: "member" }), ctx("tenant-1", "user-owner"));
    expect(res.status).toBe(409);
    expect(updateUserProfile).not.toHaveBeenCalled();
  });

  it("returns 200 when demoting an admin if another admin exists", async () => {
    vi.mocked(auth).mockResolvedValueOnce(ADMIN_SESSION as never);
    vi.mocked(getUserInTenant).mockResolvedValueOnce(TENANT_ADMIN_USER);
    vi.mocked(countTenantAdmins).mockResolvedValueOnce(2);
    const updated = { ...TENANT_ADMIN_USER, role: "member" };
    vi.mocked(updateUserProfile).mockResolvedValueOnce({
      updated: true,
      d1Ok: true,
      user: updated,
    });

    const res = await PATCH(jsonReq("PATCH", { role: "member" }), ctx("tenant-1", "user-ta"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ ok: true, user: updated, d1Ok: true });
    expect(updateUserProfile).toHaveBeenCalledWith("user-ta", "tenant-1", { role: "member" });
    expect(recordAuditFromSession).toHaveBeenCalledWith(
      ADMIN_SESSION,
      expect.objectContaining({
        tenantId: "tenant-1",
        action: "user.update",
        targetType: "user",
        targetId: "user-ta",
      }),
    );
  });

  it("returns 200 and records audit on valid profile update", async () => {
    vi.mocked(auth).mockResolvedValueOnce(ADMIN_SESSION as never);
    vi.mocked(getUserInTenant).mockResolvedValueOnce(MEMBER_USER);
    const updated = { ...MEMBER_USER, name: "Budi Santoso", role: "tenant_admin" };
    vi.mocked(updateUserProfile).mockResolvedValueOnce({
      updated: true,
      d1Ok: true,
      user: updated,
    });

    const res = await PATCH(
      jsonReq("PATCH", { name: "  Budi Santoso  ", role: "tenant_admin" }),
      ctx(),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ ok: true, user: updated, d1Ok: true });
    expect(updateUserProfile).toHaveBeenCalledWith("user-1", "tenant-1", {
      name: "Budi Santoso",
      role: "tenant_admin",
    });
    expect(recordAuditFromSession).toHaveBeenCalledWith(
      ADMIN_SESSION,
      expect.objectContaining({
        tenantId: "tenant-1",
        action: "user.update",
        targetType: "user",
        targetId: "user-1",
      }),
    );
  });

  it("returns 500 when store throws", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(auth).mockResolvedValueOnce(ADMIN_SESSION as never);
    vi.mocked(getUserInTenant).mockRejectedValueOnce(new Error("DB error"));

    const res = await PATCH(jsonReq("PATCH", { name: "Baru" }), ctx());
    expect(res.status).toBe(500);
    expect(errSpy).toHaveBeenCalled();
    errSpy.mockRestore();
  });
});

describe("DELETE /api/platform/tenants/[id]/users/[userId]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when unauthenticated", async () => {
    vi.mocked(auth).mockResolvedValueOnce(null as never);
    const res = await DELETE(jsonReq("DELETE"), ctx());
    expect(res.status).toBe(401);
  });

  it("returns 403 when caller is not platform_admin", async () => {
    vi.mocked(auth).mockResolvedValueOnce({
      user: { id: "u-9", email: "u@test.id", role: "owner", tenantId: "tenant-1" },
    } as never);
    const res = await DELETE(jsonReq("DELETE"), ctx());
    expect(res.status).toBe(403);
  });

  it("returns 400 when attempting self-delete", async () => {
    vi.mocked(auth).mockResolvedValueOnce(ADMIN_SESSION as never);
    const res = await DELETE(jsonReq("DELETE"), ctx("tenant-1", "admin-1"));
    expect(res.status).toBe(400);
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it("returns 404 when user is not found or belongs to another tenant", async () => {
    vi.mocked(auth).mockResolvedValueOnce(ADMIN_SESSION as never);
    vi.mocked(getUserInTenant).mockResolvedValueOnce(undefined);
    const res = await DELETE(jsonReq("DELETE"), ctx("tenant-other", "user-1"));
    expect(res.status).toBe(404);
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it("returns 409 when deleting the last admin/owner in tenant", async () => {
    vi.mocked(auth).mockResolvedValueOnce(ADMIN_SESSION as never);
    vi.mocked(getUserInTenant).mockResolvedValueOnce(TENANT_ADMIN_USER);
    vi.mocked(countTenantAdmins).mockResolvedValueOnce(1);

    const res = await DELETE(jsonReq("DELETE"), ctx("tenant-1", "user-ta"));
    expect(res.status).toBe(409);
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it("returns 200 and records audit on valid delete", async () => {
    vi.mocked(auth).mockResolvedValueOnce(ADMIN_SESSION as never);
    vi.mocked(getUserInTenant).mockResolvedValueOnce(MEMBER_USER);
    vi.mocked(deleteUser).mockResolvedValueOnce({ deleted: true, d1Ok: true });

    const res = await DELETE(jsonReq("DELETE"), ctx());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ ok: true, d1Ok: true });
    expect(deleteUser).toHaveBeenCalledWith("user-1", "tenant-1");
    expect(recordAuditFromSession).toHaveBeenCalledWith(
      ADMIN_SESSION,
      expect.objectContaining({
        tenantId: "tenant-1",
        action: "user.delete",
        targetType: "user",
        targetId: "user-1",
      }),
    );
  });

  it("returns 500 when deleteUser throws", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(auth).mockResolvedValueOnce(ADMIN_SESSION as never);
    vi.mocked(getUserInTenant).mockResolvedValueOnce(MEMBER_USER);
    vi.mocked(deleteUser).mockRejectedValueOnce(new Error("DB error"));

    const res = await DELETE(jsonReq("DELETE"), ctx());
    expect(res.status).toBe(500);
    expect(errSpy).toHaveBeenCalled();
    errSpy.mockRestore();
  });
});
