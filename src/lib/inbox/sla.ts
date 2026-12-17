// SLA policy tenant — baca lewat KV cache, tulis dengan invalidasi.

import { query, queryOne } from "@/lib/db";
import { kvDelete, kvGetRaw, kvPutRaw } from "@/lib/cache/kv";
import { uuidv7 } from "@/lib/uuidv7";
import { defaultSlaPolicy, type SlaPolicyLike } from "./slaMath";

export interface SlaPolicy extends SlaPolicyLike {
  id: string;
  tenantId: string;
  name: string;
  isActive: boolean;
}

const CACHE_TTL_S = 300;

export function cacheKeySlaPolicy(tenantId: string): string {
  return `tenant:cfg:${tenantId}:sla_policy`;
}

export async function getSlaPolicyRaw(tenantId: string): Promise<SlaPolicy | null> {
  const row = await queryOne<{
    id: string;
    tenantId: string;
    name: string;
    firstResponseTargetMin: number;
    resolutionTargetMin: number;
    isActive: boolean;
  }>(
    'SELECT id, "tenantId", name, "firstResponseTargetMin", "resolutionTargetMin", "isActive" FROM "SlaPolicy" WHERE "tenantId" = $1 LIMIT 1',
    [tenantId],
  ).catch(() => undefined);
  if (!row) return null;
  return {
    ...row,
    firstResponseTargetMin: Number(row.firstResponseTargetMin) || 5,
    resolutionTargetMin: Number(row.resolutionTargetMin) || 60,
    isActive: Boolean(row.isActive),
  };
}

/** Policy aktif untuk perhitungan SLA; fallback default 5/60 menit. */
export async function getSlaPolicyCached(tenantId: string): Promise<SlaPolicyLike & { id?: string; name?: string; tenantId?: string }> {
  const key = cacheKeySlaPolicy(tenantId);
  const raw = await kvGetRaw(key);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as { v?: SlaPolicy | null; ts?: number };
      if (parsed && typeof parsed.ts === "number" && Date.now() - parsed.ts <= CACHE_TTL_S * 1000) {
        const v = parsed.v;
        if (v && v.isActive) return v;
        return defaultSlaPolicy();
      }
    } catch {
      /* miss */
    }
  }
  const policy = await getSlaPolicyRaw(tenantId);
  await kvPutRaw(key, JSON.stringify({ v: policy, ts: Date.now() }), CACHE_TTL_S);
  if (policy && policy.isActive) return policy;
  return defaultSlaPolicy();
}

export async function invalidateSlaPolicyCache(tenantId: string): Promise<void> {
  await kvDelete(cacheKeySlaPolicy(tenantId));
}

export async function saveSlaPolicy(
  tenantId: string,
  input: {
    name?: string;
    firstResponseTargetMin?: number;
    resolutionTargetMin?: number;
    isActive?: boolean;
  },
): Promise<SlaPolicy> {
  const current = await getSlaPolicyRaw(tenantId);
  const first = Math.min(1440, Math.max(1, Math.trunc(Number(input.firstResponseTargetMin ?? current?.firstResponseTargetMin ?? 5)) || 5));
  const resolution = Math.min(10080, Math.max(1, Math.trunc(Number(input.resolutionTargetMin ?? current?.resolutionTargetMin ?? 60)) || 60));
  const name = (typeof input.name === "string" ? input.name.trim() : current?.name) || "Default SLA";
  const isActive = typeof input.isActive === "boolean" ? input.isActive : current?.isActive ?? true;
  const id = current?.id ?? uuidv7();
  await query(
    'INSERT INTO "SlaPolicy" (id, "tenantId", name, "firstResponseTargetMin", "resolutionTargetMin", "isActive", "createdAt", "updatedAt") ' +
      "VALUES ($1, $2, $3, $4, $5, $6, NOW(), NOW()) " +
      'ON CONFLICT ("tenantId") DO UPDATE SET name = EXCLUDED.name, "firstResponseTargetMin" = EXCLUDED."firstResponseTargetMin", ' +
      '"resolutionTargetMin" = EXCLUDED."resolutionTargetMin", "isActive" = EXCLUDED."isActive", "updatedAt" = NOW()',
    [id, tenantId, name, first, resolution, isActive],
  );
  await invalidateSlaPolicyCache(tenantId);
  const saved = await getSlaPolicyRaw(tenantId);
  if (!saved) throw new Error("Gagal menyimpan SLA policy");
  return saved;
}
