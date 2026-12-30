import { describe, expect, it } from "vitest";
import type { Principal } from "@/lib/abac";
import { canSwitchDemoPersona, getPlatformDemoTenantId, isPlatformDemoTenant } from "./demoPersonaAccess";

const makePrincipal = (role: Principal["role"], tenantId: string | null): Principal => ({
  id: "u1",
  email: "u1@example.com",
  name: "User 1",
  role,
  tenantId: tenantId ?? "",
});

describe("demoPersonaAccess", () => {
  const demoId = getPlatformDemoTenantId();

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
});
