import { describe, it, expect } from "vitest";
import type { Role, Principal } from "./abac";
import {
  normalizeRole,
  canAccessTenant,
  canManageTenantMembers,
  isTenantOwnerOrAbove,
  isPlatformAdmin,
  roleAtLeast,
  parsePrincipal,
  unauthorized,
  forbidden,
  canViewConversation,
  canManageInboxSettings,
  hasPermission,
  canViewCannedResponse,
  canDeleteCannedResponse,
} from "./abac";

describe("normalizeRole", () => {
  it("mengembalikan role valid apa adanya", () => {
    expect(normalizeRole("owner")).toBe("owner");
    expect(normalizeRole("tenant_admin")).toBe("tenant_admin");
    expect(normalizeRole("member")).toBe("member");
    expect(normalizeRole("platform_admin")).toBe("platform_admin");
  });
  it("role tidak dikenal / kosong / null jatuh ke member", () => {
    expect(normalizeRole("superuser")).toBe("member");
    expect(normalizeRole("")).toBe("member");
    expect(normalizeRole(undefined)).toBe("member");
    expect(normalizeRole(null)).toBe("member");
  });
});

describe("roleAtLeast", () => {
  it("membandingkan hierarki role", () => {
    expect(roleAtLeast("owner", "owner")).toBe(true);
    expect(roleAtLeast("owner", "member")).toBe(true);
    expect(roleAtLeast("member", "owner")).toBe(false);
    expect(roleAtLeast("tenant_admin", "owner")).toBe(false);
    expect(roleAtLeast("tenant_admin", "tenant_admin")).toBe(true);
    expect(roleAtLeast("platform_admin", "owner")).toBe(true);
  });
});

describe("isPlatformAdmin / isTenantOwnerOrAbove", () => {
  const p = (role: Role) =>
    ({ id: "u1", email: "a@b.c", name: "A", role, tenantId: "t1" }) as const;
  it("isPlatformAdmin hanya true untuk platform_admin", () => {
    expect(isPlatformAdmin(p("platform_admin"))).toBe(true);
    expect(isPlatformAdmin(p("owner"))).toBe(false);
    expect(isPlatformAdmin(p("member"))).toBe(false);
  });
  it("isTenantOwnerOrAbove true untuk owner & platform_admin, false untuk member/tenant_admin", () => {
    expect(isTenantOwnerOrAbove(p("owner"))).toBe(true);
    expect(isTenantOwnerOrAbove(p("platform_admin"))).toBe(true);
    expect(isTenantOwnerOrAbove(p("tenant_admin"))).toBe(false);
    expect(isTenantOwnerOrAbove(p("member"))).toBe(false);
  });
});

describe("canAccessTenant", () => {
  const ownerA = { id: "u1", email: "o@a.id", name: "O", role: "owner", tenantId: "tA" } as const;
  const memberA = { id: "u2", email: "m@a.id", name: "M", role: "member", tenantId: "tA" } as const;
  const adminB = { id: "u3", email: "b@b.id", name: "B", role: "tenant_admin", tenantId: "tB" } as const;
  const platform = { id: "u9", email: "p@pintasend.test", name: "P", role: "platform_admin", tenantId: "tP" } as const;

  it("owner/member/tenant_admin hanya akses tenant sendiri", () => {
    expect(canAccessTenant(ownerA, "tA")).toBe(true);
    expect(canAccessTenant(memberA, "tA")).toBe(true);
    expect(canAccessTenant(adminB, "tB")).toBe(true);
    expect(canAccessTenant(ownerA, "tB")).toBe(false);
    expect(canAccessTenant(adminB, "tA")).toBe(false);
  });
  it("platform_admin akses tenant mana pun", () => {
    expect(canAccessTenant(platform, "tA")).toBe(true);
    expect(canAccessTenant(platform, "tZ")).toBe(true);
    expect(canAccessTenant(platform, null)).toBe(true);
  });
  it("tenantId kosong untuk non-platform → false", () => {
    expect(canAccessTenant(ownerA, null)).toBe(false);
    expect(canAccessTenant(ownerA, undefined)).toBe(false);
  });
});

describe("canManageTenantMembers", () => {
  const ownerA = { id: "u1", email: "o@a.id", name: "O", role: "owner", tenantId: "tA" } as const;
  const tAdminA = { id: "u2", email: "ta@a.id", name: "TA", role: "tenant_admin", tenantId: "tA" } as const;
  const memberA = { id: "u3", email: "m@a.id", name: "M", role: "member", tenantId: "tA" } as const;
  const tAdminB = { id: "u4", email: "tb@b.id", name: "TB", role: "tenant_admin", tenantId: "tB" } as const;
  const platform = { id: "u9", email: "p@pintasend.test", name: "P", role: "platform_admin", tenantId: "tP" } as const;

  it("owner & tenant_admin tenant tsb boleh kelola member", () => {
    expect(canManageTenantMembers(ownerA, "tA")).toBe(true);
    expect(canManageTenantMembers(tAdminA, "tA")).toBe(true);
  });
  it("member tidak boleh; tenant_admin tenant lain tidak boleh", () => {
    expect(canManageTenantMembers(memberA, "tA")).toBe(false);
    expect(canManageTenantMembers(tAdminB, "tA")).toBe(false);
  });
  it("platform_admin boleh kelola member tenant mana pun", () => {
    expect(canManageTenantMembers(platform, "tA")).toBe(true);
    expect(canManageTenantMembers(platform, null)).toBe(true);
  });
});

describe("parsePrincipal", () => {
  it("session null / user null → null", () => {
    expect(parsePrincipal(null)).toBeNull();
    expect(parsePrincipal({ user: null })).toBeNull();
  });
  it("session user lengkap → principal", () => {
    const p = parsePrincipal({
      user: { id: "u1", email: "x@y.z", name: "X", role: "owner", tenantId: "t1" },
    });
    expect(p).toMatchObject({ id: "u1", email: "x@y.z", role: "owner", tenantId: "t1" });
  });
  it("role tidak dikenal dinormalisasi ke member", () => {
    const p = parsePrincipal({ user: { id: "u1", role: "hacker", tenantId: "t1" } });
    expect(p?.role).toBe("member");
  });
  it("originalAdminRole valid diteruskan, tidak dikenal dinormalisasi ke member, dan tidak ada → null", () => {
    const valid = parsePrincipal({
      user: { id: "u1", role: "owner", tenantId: "t1", originalAdminRole: "platform_admin" },
    });
    expect(valid?.originalAdminRole).toBe("platform_admin");

    const unknown = parsePrincipal({
      user: { id: "u1", role: "owner", tenantId: "t1", originalAdminRole: "bogus_role" },
    });
    expect(unknown?.originalAdminRole).toBe("member");

    const missing = parsePrincipal({
      user: { id: "u1", role: "owner", tenantId: "t1" },
    });
    expect(missing?.originalAdminRole).toBeNull();
  });
});

describe("helper response", () => {
  it("unauthorized → 401 dengan body error", async () => {
    const r = unauthorized();
    expect(r.status).toBe(401);
    expect(await r.json()).toEqual({ error: "Unauthorized" });
  });
  it("forbidden → 403", async () => {
    const r = forbidden();
    expect(r.status).toBe(403);
  });
});

describe("ABAC inbox helpers", () => {
  const member: Principal = { id: "u1", email: "a@t.com", name: "A", role: "member", tenantId: "t1" };
  const tenantAdmin: Principal = { id: "u3", email: "ta@t.com", name: "TA", role: "tenant_admin", tenantId: "t1" };
  const owner: Principal = { id: "u2", email: "o@t.com", name: "O", role: "owner", tenantId: "t1" };
  const platformAdmin: Principal = { id: "u9", email: "p@p.com", name: "P", role: "platform_admin", tenantId: "t0" };

  it("member with assigned_only can see unassigned or own conversations, not others", () => {
    expect(canViewConversation(member, "assigned_only", { tenantId: "t1", assignedAgentId: null, teamId: null }, [])).toBe(true);
    expect(canViewConversation(member, "assigned_only", { tenantId: "t1", assignedAgentId: "u1", teamId: null }, [])).toBe(true);
    expect(canViewConversation(member, "assigned_only", { tenantId: "t1", assignedAgentId: "u9", teamId: null }, [])).toBe(false);
  });

  it("member with mine_only scope only sees conversations assigned to them", () => {
    expect(canViewConversation(member, "mine_only", { tenantId: "t1", assignedAgentId: "u1", teamId: null }, [])).toBe(true);
    expect(canViewConversation(member, "mine_only", { tenantId: "t1", assignedAgentId: null, teamId: null }, [])).toBe(false);
    expect(canViewConversation(member, "mine_only", { tenantId: "t1", assignedAgentId: "u9", teamId: "team-1" }, ["team-1"])).toBe(false);
  });

  it("member with team scope can see team conversations", () => {
    expect(canViewConversation(member, "team", { tenantId: "t1", assignedAgentId: "u9", teamId: "team-1" }, ["team-1"])).toBe(true);
    expect(canViewConversation(member, "team", { tenantId: "t1", assignedAgentId: "u9", teamId: "team-2" }, ["team-1"])).toBe(false);
  });

  it("member with all scope can see any tenant conversation, but never cross-tenant", () => {
    expect(canViewConversation(member, "all", { tenantId: "t1", assignedAgentId: "u9", teamId: null }, [])).toBe(true);
    expect(canViewConversation(member, "all", { tenantId: "t2", assignedAgentId: "u1", teamId: null }, [])).toBe(false);
  });

  it("owner and tenant_admin can always view tenant conversations and manage inbox settings", () => {
    expect(canViewConversation(owner, "assigned_only", { tenantId: "t1", assignedAgentId: "u9", teamId: null }, [])).toBe(true);
    expect(canViewConversation(tenantAdmin, "assigned_only", { tenantId: "t1", assignedAgentId: "u9", teamId: null }, [])).toBe(true);
    expect(canViewConversation(owner, "all", { tenantId: "t2", assignedAgentId: null, teamId: null }, [])).toBe(false);
    expect(canManageInboxSettings(owner, "t1")).toBe(true);
    expect(canManageInboxSettings(tenantAdmin, "t1")).toBe(true);
    expect(canManageInboxSettings(owner, "t2")).toBe(false);
    expect(canManageInboxSettings(member, "t1")).toBe(false);
  });

  it("platform_admin can view and manage across tenants", () => {
    expect(canViewConversation(platformAdmin, "assigned_only", { tenantId: "t1", assignedAgentId: "u9", teamId: null }, [])).toBe(true);
    expect(canManageInboxSettings(platformAdmin, "t1")).toBe(true);
  });

  it("least privilege: member hanya punya izin inbox harian", () => {
    const supervisor: Principal = { id: "sup1", email: "s@t.com", name: "Sup", role: "supervisor", tenantId: "t1" };
    expect(hasPermission(member, "inbox:read")).toBe(true);
    expect(hasPermission(member, "inbox:reply")).toBe(true);
    expect(hasPermission(member, "inbox:assign")).toBe(true);
    for (const perm of [
      "inbox:manage",
      "bot:manage",
      "labels:manage",
      "messages:manage",
      "leads:manage",
      "devices:manage",
      "campaigns:manage",
      "email:send",
      "members:manage",
      "livechat:manage",
    ] as const) {
      expect(hasPermission(member, perm)).toBe(false);
    }
    expect(hasPermission(supervisor, "inbox:manage")).toBe(true);
    expect(hasPermission(supervisor, "bot:manage")).toBe(true);
    expect(hasPermission(supervisor, "labels:manage")).toBe(true);
    expect(hasPermission(supervisor, "messages:manage")).toBe(true);
    expect(hasPermission(supervisor, "devices:manage")).toBe(false);
    expect(hasPermission(supervisor, "campaigns:manage")).toBe(false);
    expect(hasPermission(tenantAdmin, "devices:manage")).toBe(true);
    expect(hasPermission(tenantAdmin, "campaigns:manage")).toBe(true);
    expect(hasPermission(owner, "email:send")).toBe(true);
  });

  it("granular template permissions enforce personal vs shared isolation", () => {
    const supervisor: Principal = { id: "sup1", email: "s@t.com", name: "Sup", role: "supervisor", tenantId: "t1" };
    const member2: Principal = { id: "u2", email: "b@t.com", name: "B", role: "member", tenantId: "t1" };

    expect(hasPermission(member, "template:create_personal")).toBe(true);
    expect(hasPermission(member, "template:publish_shared")).toBe(false);
    expect(hasPermission(member, "template:view_all")).toBe(false);
    expect(hasPermission(supervisor, "template:publish_shared")).toBe(true);
    expect(hasPermission(supervisor, "template:view_all")).toBe(true);

    const ownPersonal = { tenantId: "t1", scope: "personal", createdBy: "u1" };
    const otherPersonal = { tenantId: "t1", scope: "personal", createdBy: "u2" };
    const sharedTpl = { tenantId: "t1", scope: "shared", createdBy: "sup1" };

    expect(canViewCannedResponse(member, ownPersonal)).toBe(true);
    expect(canViewCannedResponse(member, sharedTpl)).toBe(true);
    expect(canViewCannedResponse(member, otherPersonal)).toBe(false);
    expect(canViewCannedResponse(supervisor, otherPersonal)).toBe(true);

    expect(canDeleteCannedResponse(member, ownPersonal)).toBe(true);
    expect(canDeleteCannedResponse(member, otherPersonal)).toBe(false);
    expect(canDeleteCannedResponse(member, sharedTpl)).toBe(false);
    expect(canDeleteCannedResponse(member2, ownPersonal)).toBe(false);
    expect(canDeleteCannedResponse(supervisor, otherPersonal)).toBe(true);
    expect(canDeleteCannedResponse(supervisor, sharedTpl)).toBe(true);
  });
});
