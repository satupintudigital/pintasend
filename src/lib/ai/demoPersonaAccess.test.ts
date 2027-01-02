import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Principal } from "@/lib/abac";
import { kvDelete, kvGetRaw, kvPutRaw } from "@/lib/cache/kv";
import { query, queryOne } from "@/lib/db";
import {
  approvedTemplatesCacheKey,
  canSwitchDemoPersona,
  canTenantUsePersonaTemplate,
  getApprovedPersonaTemplates,
  getPlatformDemoTenantId,
  isPlatformDemoTenant,
  listPersonaTemplatesForTenant,
  setApprovedPersonaTemplates,
} from "./demoPersonaAccess";

vi.mock("@/lib/cache/kv", () => ({
  kvGetRaw: vi.fn().mockResolvedValue(null),
  kvPutRaw: vi.fn().mockResolvedValue(undefined),
  kvDelete: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/db", () => ({
  query: vi.fn().mockResolvedValue([]),
  queryOne: vi.fn().mockResolvedValue(undefined),
}));

const makePrincipal = (role: Principal["role"], tenantId: string | null): Principal => ({
  id: "u1",
  email: "u1@example.com",
  name: "User 1",
  role,
  tenantId: tenantId ?? "",
});

describe("demoPersonaAccess", () => {
  const demoId = getPlatformDemoTenantId();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("identifies platform demo tenant id", () => {
    expect(isPlatformDemoTenant(demoId)).toBe(true);
    expect(isPlatformDemoTenant("other-tenant")).toBe(false);
    expect(isPlatformDemoTenant(null)).toBe(false);
  });

  it("allows platform_admin for any tenant", () => {
    expect(canSwitchDemoPersona(makePrincipal("platform_admin", null), demoId)).toBe(true);
    expect(canSwitchDemoPersona(makePrincipal("platform_admin", null), "other-tenant")).toBe(true);
  });

  it("allows owner ONLY on the platform demo tenant", () => {
    expect(canSwitchDemoPersona(makePrincipal("owner", demoId), demoId)).toBe(true);
    expect(canSwitchDemoPersona(makePrincipal("owner", "other-tenant"), "other-tenant")).toBe(false);
    expect(canSwitchDemoPersona(makePrincipal("owner", demoId), "other-tenant")).toBe(false);
  });

  it("rejects non-owner roles even on demo tenant", () => {
    expect(canSwitchDemoPersona(makePrincipal("member", demoId), demoId)).toBe(false);
    expect(canSwitchDemoPersona(makePrincipal("supervisor", demoId), demoId)).toBe(false);
  });

  describe("canTenantUsePersonaTemplate", () => {
    const exclusiveTemplate = { key: "hotel_ayani" as const, exclusive: true };
    const publicTemplate = { key: "toko_online" as const, exclusive: false };

    it("always allows non-exclusive templates", () => {
      expect(canTenantUsePersonaTemplate(publicTemplate, null, [])).toBe(true);
      expect(canTenantUsePersonaTemplate(publicTemplate, "tenant-a", [])).toBe(true);
    });

    it("rejects exclusive templates when tenantId is missing", () => {
      expect(canTenantUsePersonaTemplate(exclusiveTemplate, null, ["hotel_ayani"])).toBe(false);
      expect(canTenantUsePersonaTemplate(exclusiveTemplate, undefined, ["hotel_ayani"])).toBe(false);
    });

    it("allows exclusive templates on platform demo tenant without approval list", () => {
      expect(canTenantUsePersonaTemplate(exclusiveTemplate, demoId, [])).toBe(true);
    });

    it("allows exclusive templates only when approved for regular tenant", () => {
      expect(canTenantUsePersonaTemplate(exclusiveTemplate, "tenant-a", [])).toBe(false);
      expect(canTenantUsePersonaTemplate(exclusiveTemplate, "tenant-a", ["hotel_ayani"])).toBe(true);
    });
  });

  describe("listPersonaTemplatesForTenant", () => {
    it("hides exclusive templates from unapproved regular tenants", () => {
      const list = listPersonaTemplatesForTenant("tenant-a", []);
      expect(list.some((t) => t.key === "hotel_ayani")).toBe(false);
      expect(list).toHaveLength(8);
    });

    it("includes exclusive templates for demo tenant and approved tenants", () => {
      expect(listPersonaTemplatesForTenant(demoId, [])).toHaveLength(9);
      expect(listPersonaTemplatesForTenant("tenant-a", ["hotel_ayani"])).toHaveLength(9);
    });
  });

  describe("approved templates persistence and cache", () => {
    it("builds the expected KV cache key", () => {
      expect(approvedTemplatesCacheKey("t1")).toBe("tenant:cfg:t1:approved_templates");
    });

    it("returns normalized keys from KV hit without querying DB", async () => {
      vi.mocked(kvGetRaw).mockResolvedValueOnce('[" Hotel_Ayani ", "hotel_ayani", "TOKO_ONLINE"]');
      const keys = await getApprovedPersonaTemplates("t1");
      expect(keys).toEqual(["hotel_ayani", "toko_online"]);
      expect(queryOne).not.toHaveBeenCalled();
    });

    it("queries DB on KV miss and caches normalized array with 3600s TTL", async () => {
      vi.mocked(kvGetRaw).mockResolvedValueOnce(null);
      vi.mocked(queryOne).mockResolvedValueOnce({
        approvedPersonaTemplatesJson: '[" HOTEL_AYANI ", "hotel_ayani"]',
      });
      const keys = await getApprovedPersonaTemplates("t1");
      expect(keys).toEqual(["hotel_ayani"]);
      expect(queryOne).toHaveBeenCalledWith(
        'SELECT "approvedPersonaTemplatesJson" FROM "Tenant" WHERE id = $1 LIMIT 1',
        ["t1"],
      );
      expect(kvPutRaw).toHaveBeenCalledWith(
        "tenant:cfg:t1:approved_templates",
        '["hotel_ayani"]',
        3600,
      );
    });

    it("returns empty array on missing row or invalid DB JSON", async () => {
      vi.mocked(kvGetRaw).mockResolvedValueOnce(null);
      vi.mocked(queryOne).mockResolvedValueOnce(undefined);
      expect(await getApprovedPersonaTemplates("missing")).toEqual([]);

      vi.mocked(kvGetRaw).mockResolvedValueOnce(null);
      vi.mocked(queryOne).mockResolvedValueOnce({ approvedPersonaTemplatesJson: "{bad json" });
      expect(await getApprovedPersonaTemplates("bad")).toEqual([]);
      expect(kvPutRaw).not.toHaveBeenCalled();
    });

    it("normalizes, validates, updates DB, and invalidates KV caches in setApprovedPersonaTemplates", async () => {
      vi.mocked(query).mockResolvedValueOnce([{ id: "t1" }]);
      const saved = await setApprovedPersonaTemplates("t1", [" Hotel_Ayani ", "hotel_ayani"]);
      expect(saved).toEqual(["hotel_ayani"]);
      expect(query).toHaveBeenCalledWith(
        'UPDATE "Tenant" SET "approvedPersonaTemplatesJson" = $2 WHERE id = $1 RETURNING id',
        ["t1", '["hotel_ayani"]'],
      );
      expect(kvDelete).toHaveBeenCalledWith("tenant:cfg:t1:approved_templates");
      expect(kvDelete).toHaveBeenCalledWith("tenant:cfg:t1:ai_bot");
    });

    it("throws TEMPLATE_NOT_FOUND for unknown key without updating DB", async () => {
      await expect(setApprovedPersonaTemplates("t1", ["tidak_ada"])).rejects.toThrow(
        "TEMPLATE_NOT_FOUND",
      );
      expect(query).not.toHaveBeenCalled();
    });

    it("throws TENANT_NOT_FOUND when UPDATE returns zero rows", async () => {
      vi.mocked(query).mockResolvedValueOnce([]);
      await expect(setApprovedPersonaTemplates("missing", ["hotel_ayani"])).rejects.toThrow(
        "TENANT_NOT_FOUND",
      );
      expect(kvDelete).not.toHaveBeenCalled();
    });
  });
});
