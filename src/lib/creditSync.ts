// Salin CreditLedger D1 (neonSynced=0) ke Neon lalu sinkronkan TenantBalance
// Neon ke saldo absolut D1. Dipanggil cron maintenance lewat
// /api/internal/credit/flush (sinyal `work:credit-sync`).
//
// Idempoten: insert ledger memakai ON CONFLICT DO NOTHING (refId unik) dan
// baris D1 baru ditandai neonSynced=1 setelah ledger + saldo tenant berhasil
// ditulis ke Neon. Kegagalan satu tenant tidak menggagalkan tenant lain.

import { query } from "@/lib/db";
import { queryD1, queryD1One } from "@/lib/d1";

interface PendingLedgerRow {
  id: string;
  tenantId: string;
  orderId: string | null;
  delta: number;
  reason: string;
  refId: string | null;
  createdAt: string;
}

export async function flushCreditSyncToNeon(
  limit = 200,
): Promise<{ ok: boolean; flushed: number; hasMore: boolean }> {
  let rows: PendingLedgerRow[];
  try {
    rows = await queryD1<PendingLedgerRow>(
      'SELECT id, tenantId, orderId, delta, reason, refId, createdAt FROM "CreditLedger" ' +
        "WHERE neonSynced = 0 ORDER BY createdAt ASC LIMIT ?",
      [limit],
    );
  } catch {
    return { ok: true, flushed: 0, hasMore: false }; // D1 tidak tersedia
  }

  const byTenant = new Map<string, PendingLedgerRow[]>();
  for (const row of rows) {
    const list = byTenant.get(row.tenantId);
    if (list) list.push(row);
    else byTenant.set(row.tenantId, [row]);
  }

  let flushed = 0;
  for (const [tenantId, tenantRows] of byTenant) {
    const appliedIds: string[] = [];
    for (const row of tenantRows) {
      try {
        if (row.refId != null) {
          await query(
            'INSERT INTO "CreditLedger" (id, "tenantId", "orderId", delta, reason, "refId", "createdAt") ' +
              "VALUES ($1, $2, $3, $4, $5, $6, $7) " +
              'ON CONFLICT ("refId") WHERE "refId" IS NOT NULL DO NOTHING',
            [row.id, tenantId, row.orderId ?? null, row.delta, row.reason, row.refId, row.createdAt],
          );
        } else {
          await query(
            'INSERT INTO "CreditLedger" (id, "tenantId", "orderId", delta, reason, "refId", "createdAt") ' +
              'VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT ("id") DO NOTHING',
            [row.id, tenantId, row.orderId ?? null, row.delta, row.reason, row.refId, row.createdAt],
          );
        }
        appliedIds.push(row.id);
      } catch (err) {
        console.error("creditSync: gagal menulis CreditLedger ke Neon:", { tenantId, id: row.id, err });
      }
    }
    if (appliedIds.length === 0) continue;

    try {
      const balanceRow = await queryD1One<{ balance: number }>(
        'SELECT balance FROM "TenantBalance" WHERE tenantId = ?',
        [tenantId],
      );
      if (!balanceRow) throw new Error(`TenantBalance D1 hilang untuk tenant ${tenantId}`);
      await query(
        'INSERT INTO "TenantBalance" ("tenantId", balance, "updatedAt") VALUES ($1, $2, NOW()) ' +
          'ON CONFLICT ("tenantId") DO UPDATE SET balance = EXCLUDED.balance, "updatedAt" = NOW()',
        [tenantId, balanceRow.balance],
      );
      const placeholders = appliedIds.map(() => "?").join(",");
      await queryD1(`UPDATE "CreditLedger" SET neonSynced = 1 WHERE id IN (${placeholders})`, appliedIds);
      flushed += appliedIds.length;
    } catch (err) {
      console.error("creditSync: gagal sinkron saldo tenant ke Neon:", { tenantId, err });
    }
  }

  return { ok: true, flushed, hasMore: rows.length === limit };
}
