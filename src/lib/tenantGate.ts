// ─── Gate status tenant (operasi WhatsApp) ──────────────────────────────────
// Tenant "pending" = activatedAt NULL (baru daftar, belum bayar order pertama)
// → semua operasi operasional (kirim, device, API key) ditolak; owner tetap
// boleh login untuk menyelesaikan checkout. Tenant suspended tetap ditolak
// (aturan lama). Kode error eksplisit agar route bisa balas pesan yang jelas.

import { queryD1One } from "@/lib/d1";
import { queryOne } from "@/lib/db";

export interface TenantActivation {
  activatedAt: string | null;
  suspendedAt: string | null;
  planId: string | null;
  pending: boolean;
}

export function isPendingTenantActivation(a: {
  activatedAt: string | null;
}): boolean {
  return a.activatedAt === null;
}

export async function getTenantActivation(
  tenantId: string,
  opts?: { includePlanId?: boolean },
): Promise<TenantActivation> {
  let d1Row: { suspendedAt: string | null; activatedAt: string | null } | undefined;
  try {
    d1Row = await queryD1One<{ suspendedAt: string | null; activatedAt: string | null }>(
      "SELECT suspendedAt, activatedAt FROM Tenant WHERE id = ?",
      [tenantId],
    );
  } catch {
    d1Row = undefined;
  }
  if (d1Row) {
    let planId: string | null = null;
    if (opts?.includePlanId) {
      const p = await queryOne<{ planId: string | null }>(
        'SELECT "planId" FROM "Tenant" WHERE id = $1',
        [tenantId],
      );
      planId = p?.planId ?? null;
    }
    return {
      activatedAt: d1Row.activatedAt ?? null,
      suspendedAt: d1Row.suspendedAt ?? null,
      planId,
      pending: d1Row.activatedAt === null,
    };
  }
  const row = await queryOne<{ activatedAt: string | null; suspendedAt: string | null; planId: string | null }>(
    'SELECT "activatedAt", "suspendedAt", "planId" FROM "Tenant" WHERE id = $1',
    [tenantId],
  );
  return {
    activatedAt: row?.activatedAt ?? null,
    suspendedAt: row?.suspendedAt ?? null,
    planId: row?.planId ?? null,
    pending: row ? row.activatedAt === null : true,
  };
}

/** Guard operasional: tenant harus aktif & tidak suspended. */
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
  return { ok: true };
}