import { query } from "@/lib/db";
import { changesD1, queryD1One } from "@/lib/d1";
import { uuidv7 } from "@/lib/uuidv7";
import { kvGetRaw, kvPutRaw } from "./cache";
export interface SetTenantSuspendedResult {
  updated: boolean;
  d1Ok: boolean;
}

// Suspend/aktifkan tenant — write-through Neon (source of truth) → D1.
// D1 hanya menyimpan (id, name, suspendedAt) — cukup utk gate login & API key
// (ADR-9). Name diambil dari D1 agar INSERT OR REPLACE tidak menghapus nama.
export async function setTenantSuspended(
  tenantId: string,
  suspendedAt: string | null,
): Promise<SetTenantSuspendedResult> {
  const rows = await query<{ id: string }>(
    'UPDATE "Tenant" SET "suspendedAt" = $1 WHERE id = $2 RETURNING id',
    [suspendedAt, tenantId],
  );
  if (rows.length === 0) return { updated: false, d1Ok: false };

  // Ambil kolom D1 yang sudah ada — INSERT OR REPLACE tidak boleh menghapusnya.
  const d1Row = await queryD1One<{
    name: string;
    activatedAt: string | null;
    trialEndsAt?: string | null;
    planId?: string | null;
    aiSpendCapIdr?: number | null;
  }>("SELECT name, activatedAt, trialEndsAt, planId, aiSpendCapIdr FROM Tenant WHERE id = ?", [
    tenantId,
  ]);
  const name = d1Row?.name ?? "Tenant";
  const activatedAt = d1Row?.activatedAt ?? null;
  const trialEndsAt = d1Row?.trialEndsAt ?? null;
  const planId = d1Row?.planId ?? null;
  const aiSpendCapIdr = d1Row?.aiSpendCapIdr ?? null;
  try {
    const changes = await changesD1(
      "INSERT OR REPLACE INTO Tenant (id, name, suspendedAt, activatedAt, trialEndsAt, planId, aiSpendCapIdr) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [tenantId, name, suspendedAt, activatedAt, trialEndsAt, planId, aiSpendCapIdr],
    );
    return { updated: true, d1Ok: changes > 0 };
  } catch (e) {
    console.error("tenantStore: clone D1 gagal, D1 stale:", e);
    return { updated: true, d1Ok: false };
  }
}

// Sinkronkan baris tenant (id, name, suspendedAt, activatedAt, trialEndsAt,
// planId, aiSpendCapIdr) ke D1. INSERT OR REPLACE mempertahankan kolom opsional
// bila caller tidak menyertakannya.
export async function syncTenantD1(tenant: {
  id: string;
  name: string;
  suspendedAt: string | null;
  activatedAt: string | null;
  trialEndsAt?: string | null;
  planId?: string | null;
  aiSpendCapIdr?: number | null;
}): Promise<boolean> {
  try {
    let planId = tenant.planId;
    let aiSpendCapIdr = tenant.aiSpendCapIdr;
    if (planId === undefined || aiSpendCapIdr === undefined) {
      const existing = await queryD1One<{
        planId?: string | null;
        aiSpendCapIdr?: number | null;
      }>("SELECT planId, aiSpendCapIdr FROM Tenant WHERE id = ?", [tenant.id]).catch(
        () => undefined,
      );
      if (planId === undefined) planId = existing?.planId ?? null;
      if (aiSpendCapIdr === undefined) aiSpendCapIdr = existing?.aiSpendCapIdr ?? null;
    }
    const changes = await changesD1(
      "INSERT OR REPLACE INTO Tenant (id, name, suspendedAt, activatedAt, trialEndsAt, planId, aiSpendCapIdr) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [
        tenant.id,
        tenant.name,
        tenant.suspendedAt,
        tenant.activatedAt,
        tenant.trialEndsAt ?? null,
        planId ?? null,
        aiSpendCapIdr ?? null,
      ],
    );
    return changes > 0;
  } catch (e) {
    console.error("tenantStore: sync D1 gagal, D1 stale:", e);
    return false;
  }
}

// SSO wizard: temukan-atau-buat Tenant PintaSend dari storeId NalaNiaga.
// ON CONFLICT (nalaniagaStoreId) DO NOTHING + SELECT → idempotent & race-free.
// Dulu: INSERT … ON CONFLICT DO NOTHING setiap request (hit Neon). Sekarang:
// KV mapping (sticky 24h) mencegah upsert ulang; upsert Neon hanya pertama kali.
export async function findOrCreateTenantByNalaniaga(
  storeId: string,
  storeName: string,
): Promise<{ id: string }> {
  const cacheKey = `tenant:nalaniaga:${storeId}`;
  const cached = await kvGetRaw(cacheKey);
  if (cached) return { id: cached };
  try {
    const inserted = await query<{ id: string }>(
      'INSERT INTO "Tenant" (id, name, "nalaniagaStoreId") VALUES ($1, $2, $3) ' +
        'ON CONFLICT ("nalaniagaStoreId") DO NOTHING RETURNING id',
      [uuidv7(), storeName.slice(0, 100), storeId],
    );
    if (inserted[0]) {
      await kvPutRaw(cacheKey, inserted[0].id, 86400);
      return { id: inserted[0].id };
    }
  } catch (e) {
    console.error("findOrCreateTenantByNalaniaga: neon upsert gagal:", e);
  }
  const rows = await query<{ id: string }>(
    'SELECT id FROM "Tenant" WHERE "nalaniagaStoreId" = $1',
    [storeId],
  );
  if (rows[0]?.id) {
    await kvPutRaw(cacheKey, rows[0].id, 86400);
    return { id: rows[0].id };
  }
  throw new Error("Tenant NalaNiaga tidak ditemukan setelah insert conflict");
}
