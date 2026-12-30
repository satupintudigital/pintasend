import { isPlatformAdmin, type Principal } from "@/lib/abac";

export const DEFAULT_PLATFORM_DEMO_TENANT_ID = "00000000-0000-7000-8000-000000000001";

export function getPlatformDemoTenantId(): string {
  return process.env.PLATFORM_DEMO_TENANT_ID?.trim() || DEFAULT_PLATFORM_DEMO_TENANT_ID;
}

export function isPlatformDemoTenant(tenantId: string | null | undefined): boolean {
  return Boolean(tenantId && tenantId === getPlatformDemoTenantId());
}

export function canSwitchDemoPersona(
  principal: Principal,
  targetTenantId: string | null | undefined,
): boolean {
  if (!targetTenantId) return false;
  if (isPlatformAdmin(principal)) return true;
  return isPlatformDemoTenant(targetTenantId) && principal.tenantId === targetTenantId && principal.role === "owner";
}
