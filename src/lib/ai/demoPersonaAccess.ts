import { isPlatformAdmin, type Principal } from "@/lib/abac";
import { kvDelete, kvGetRaw, kvPutRaw } from "@/lib/cache/kv";
import { query, queryOne } from "@/lib/db";
import { listPersonaTemplates, type PersonaTemplateRecord } from "./personaTemplates";

export const DEFAULT_PLATFORM_DEMO_TENANT_ID = "00000000-0000-7000-8000-000000000001";
const APPROVED_TEMPLATES_CACHE_TTL_S = 3600;

export function approvedTemplatesCacheKey(tenantId: string): string {
  return `tenant:cfg:${tenantId}:approved_templates`;
}

function normalizeTemplateKeys(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const normalized = item.trim().toLowerCase();
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    out.push(normalized);
  }
  return out;
}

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

export async function getApprovedPersonaTemplates(tenantId: string): Promise<string[]> {
  if (!tenantId) return [];
  const cacheKey = approvedTemplatesCacheKey(tenantId);
  const cached = await kvGetRaw(cacheKey);
  if (cached !== null) {
    try {
      const parsed: unknown = JSON.parse(cached);
      if (Array.isArray(parsed)) {
        return normalizeTemplateKeys(parsed);
      }
    } catch {
      // Fall through to database if cached JSON is corrupted.
    }
  }

  const row = await queryOne<{ approvedPersonaTemplatesJson: string | null }>(
    'SELECT "approvedPersonaTemplatesJson" FROM "Tenant" WHERE id = $1 LIMIT 1',
    [tenantId],
  );
  if (!row || typeof row.approvedPersonaTemplatesJson !== "string") {
    return [];
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(row.approvedPersonaTemplatesJson);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) {
    return [];
  }

  const normalized = normalizeTemplateKeys(parsed);
  await kvPutRaw(cacheKey, JSON.stringify(normalized), APPROVED_TEMPLATES_CACHE_TTL_S);
  return normalized;
}

export async function setApprovedPersonaTemplates(
  tenantId: string,
  templateKeys: string[],
): Promise<string[]> {
  const normalized = normalizeTemplateKeys(templateKeys);
  const validKeys = new Set(listPersonaTemplates().map((t) => t.key.toLowerCase()));
  for (const key of normalized) {
    if (!validKeys.has(key)) {
      throw new Error("TEMPLATE_NOT_FOUND");
    }
  }

  const updated = await query<{ id: string }>(
    'UPDATE "Tenant" SET "approvedPersonaTemplatesJson" = $2 WHERE id = $1 RETURNING id',
    [tenantId, JSON.stringify(normalized)],
  );
  if (updated.length === 0) {
    throw new Error("TENANT_NOT_FOUND");
  }

  await Promise.all([
    kvDelete(approvedTemplatesCacheKey(tenantId)),
    kvDelete(`tenant:cfg:${tenantId}:ai_bot`),
  ]);

  return normalized;
}

export function canTenantUsePersonaTemplate(
  template: Pick<PersonaTemplateRecord, "key" | "exclusive">,
  tenantId: string | null | undefined,
  approvedKeys: readonly string[],
): boolean {
  if (!template.exclusive) return true;
  if (!tenantId) return false;
  if (isPlatformDemoTenant(tenantId)) return true;
  const targetKey = template.key.toLowerCase();
  return approvedKeys.some((k) => k.trim().toLowerCase() === targetKey);
}

export function listPersonaTemplatesForTenant(
  tenantId: string | null | undefined,
  approvedKeys: readonly string[],
): PersonaTemplateRecord[] {
  return listPersonaTemplates().filter((t) =>
    canTenantUsePersonaTemplate(t, tenantId, approvedKeys),
  );
}
