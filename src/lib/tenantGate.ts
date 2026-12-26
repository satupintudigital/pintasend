// ─── Gate status tenant (operasi WhatsApp) ──────────────────────────────────
// Tenant "pending" = activatedAt NULL (baru daftar, belum bayar order pertama)
// → semua operasi operasional (kirim, device, API key) ditolak; owner tetap
// boleh login untuk menyelesaikan checkout. Tenant suspended tetap ditolak
// (aturan lama). Tenant demo yang trialEndsAt-nya sudah lewat juga ditolak
// dengan kode TENANT_TRIAL_EXPIRED. Kode error eksplisit agar route bisa balas
// pesan yang jelas.

import { queryD1One } from "@/lib/d1";
import { queryOne } from "@/lib/db";

export interface TenantActivation {
  activatedAt: string | null;
  suspendedAt: string | null;
  planId: string | null;
  trialEndsAt: string | null;
  trialExpired: boolean;
  pending: boolean;
}

export function isPendingTenantActivation(a: {
  activatedAt: string | null;
}): boolean {
  return a.activatedAt === null;
}

export function isTrialExpired(trialEndsAt: string | null | undefined, now = Date.now()): boolean {
  if (!trialEndsAt) return false;
  const end = new Date(trialEndsAt).getTime();
  return Number.isFinite(end) && end <= now;
}

export async function getTenantActivation(
  tenantId: string,
  opts?: { includePlanId?: boolean },
): Promise<TenantActivation> {
  let d1Row:
    | { suspendedAt: string | null; activatedAt: string | null; trialEndsAt?: string | null; planId?: string | null }
    | undefined;
  try {
    d1Row = await queryD1One<{
      suspendedAt: string | null;
      activatedAt: string | null;
      trialEndsAt?: string | null;
      planId?: string | null;
    }>(
      "SELECT suspendedAt, activatedAt, trialEndsAt, planId FROM Tenant WHERE id = ?",
      [tenantId],
    );
  } catch {
    d1Row = undefined;
  }
  if (d1Row) {
    let planId: string | null = d1Row.planId ?? null;
    // Only fall back to Neon if D1 row didn't return planId property at all
    // (older schema/mock). A synced `null` stays 0-Neon!
    if (opts?.includePlanId && d1Row.planId === undefined) {
      const p = await queryOne<{ planId: string | null }>(
        'SELECT "planId" FROM "Tenant" WHERE id = $1',
        [tenantId],
      );
      planId = p?.planId ?? null;
    }
    const trialEndsAt = d1Row.trialEndsAt ?? null;
    return {
      activatedAt: d1Row.activatedAt ?? null,
      suspendedAt: d1Row.suspendedAt ?? null,
      planId,
      trialEndsAt,
      trialExpired: isTrialExpired(trialEndsAt),
      pending: d1Row.activatedAt === null,
    };
  }
  const row = await queryOne<{
    activatedAt: string | null;
    suspendedAt: string | null;
    planId: string | null;
    trialEndsAt?: string | null;
  }>(
    'SELECT "activatedAt", "suspendedAt", "planId", "trialEndsAt" FROM "Tenant" WHERE id = $1',
    [tenantId],
  );
  const trialEndsAt = row?.trialEndsAt ?? null;
  return {
    activatedAt: row?.activatedAt ?? null,
    suspendedAt: row?.suspendedAt ?? null,
    planId: row?.planId ?? null,
    trialEndsAt,
    trialExpired: isTrialExpired(trialEndsAt),
    pending: row ? row.activatedAt === null : true,
  };
}

/** Guard operasional: tenant harus aktif, tidak suspended, dan trial belum habis. */
export async function assertTenantCanOperate(
  tenantId: string,
): Promise<{ ok: true } | { ok: false; error: string; code: string }> {
  const activation = await getTenantActivation(tenantId);
  if (activation.pending) {
    return {
      ok: false,
      error: "Tenant belum aktif — selesaikan pembayaran paket terlebih dahulu.",
      code: "TENANT_PENDING",
    };
  }
  if (activation.suspendedAt) {
    return {
      ok: false,
      error: "Tenant dinonaktifkan (suspended). Hubungi admin platform.",
      code: "TENANT_SUSPENDED",
    };
  }
  if (activation.trialExpired) {
    return {
      ok: false,
      error: "Masa demo 14 hari sudah berakhir. Pilih paket berbayar di menu Langganan untuk melanjutkan.",
      code: "TENANT_TRIAL_EXPIRED",
    };
  }
  return { ok: true };
}
