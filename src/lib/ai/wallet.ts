// ─── AI Wallet (Rupiah) + Ledger Idempoten ──────────────────────────────────
// Semua saldo disimpan dalam Rupiah bulat (>= 0).
// Top-up 1:1, kecuali nominal yang punya bonus tetap (lihat AI_WALLET_TOPUP_BONUS_IDR).
// Diskon prepaid −35% diterapkan pada pemakaian AI di luar kuota paket:
//   chargedIdr = Math.max(1, Math.round(rawCostIdr * (1 - AI_WALLET_PREPAID_DISCOUNT)))
// Operasi debit memakai guard atomik `WHERE "balanceIdr" >= $2` (driver Neon
// HTTP stateless — tanpa BEGIN/COMMIT).

import { AI_WALLET_PREPAID_DISCOUNT, AI_WALLET_TOPUP_BONUS_IDR } from "@/lib/addonKeys";
import { query, queryOne } from "@/lib/db";
import { uuidv7 } from "@/lib/uuidv7";

export type AiWalletReason =
  | "topup"
  | "ai_reply"
  | "ocr_overage"
  | "refund"
  | "admin_adjust";

export interface AiWalletLedgerRow {
  id: string;
  tenantId: string;
  orderId: string | null;
  deltaIdr: number;
  rawCostIdr: number | null;
  discountPercent: number | null;
  realCostIdr: number | null;
  reason: AiWalletReason;
  feature: string | null;
  refId: string | null;
  createdAt: string;
}

/** Hitung saldo yang dikreditkan dari nominal top-up, termasuk bonus nominal tetap (pure). */
export function computeAiWalletTopupCreditIdr(amountIdr: number): number {
  const amount = Math.trunc(amountIdr);
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  return amount + (AI_WALLET_TOPUP_BONUS_IDR[amount] ?? 0);
}

/** Hitung tarif AI Wallet dengan diskon prepaid −35% (pure). */
export function computeDiscountedAiChargeIdr(
  rawCostIdr: number,
  discount = AI_WALLET_PREPAID_DISCOUNT,
): number {
  if (!Number.isFinite(rawCostIdr) || rawCostIdr <= 0) return 0;
  const factor = Math.max(0, Math.min(1, 1 - discount));
  return Math.max(1, Math.round(rawCostIdr * factor));
}

export async function getAiWalletBalance(tenantId: string): Promise<number> {
  const row = await queryOne<{ balanceIdr: number }>(
    'SELECT "balanceIdr" FROM "TenantAiWallet" WHERE "tenantId" = $1 LIMIT 1',
    [tenantId],
  ).catch(() => undefined);
  const val = Number(row?.balanceIdr ?? 0);
  return Number.isFinite(val) && val > 0 ? Math.trunc(val) : 0;
}

export async function listAiWalletLedger(
  tenantId: string,
  limit = 30,
): Promise<AiWalletLedgerRow[]> {
  const safeLimit = Math.max(1, Math.min(100, Math.trunc(limit)));
  return query<AiWalletLedgerRow>(
    'SELECT id, "tenantId", "orderId", "deltaIdr", "rawCostIdr", "discountPercent", "realCostIdr", ' +
      'reason, feature, "refId", "createdAt" ' +
      'FROM "AiWalletLedger" WHERE "tenantId" = $1 ORDER BY "createdAt" DESC LIMIT $2',
    [tenantId, safeLimit],
  ).catch(() => []);
}

/**
 * Tambah saldo AI Wallet 1:1 secara idempoten (top-up / admin adjust).
 * Bila `refId` sudah ada di `AiWalletLedger`, saldo tidak ditambah ulang.
 */
export async function creditAiWallet(input: {
  tenantId: string;
  amountIdr: number;
  reason?: AiWalletReason;
  orderId?: string | null;
  feature?: string | null;
  refId?: string | null;
}): Promise<{ ok: boolean; duplicate: boolean; balanceIdr: number }> {
  const amount = Math.trunc(input.amountIdr);
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, duplicate: false, balanceIdr: await getAiWalletBalance(input.tenantId) };
  }

  const refId = input.refId ?? null;
  const ledgerRows = await query<{ id: string }>(
    'INSERT INTO "AiWalletLedger" (id, "tenantId", "orderId", "deltaIdr", reason, feature, "refId") ' +
      'VALUES ($1, $2, $3, $4, $5, $6, $7) ' +
      'ON CONFLICT ("refId") DO NOTHING RETURNING id',
    [
      uuidv7(),
      input.tenantId,
      input.orderId ?? null,
      amount,
      input.reason ?? "topup",
      input.feature ?? null,
      refId,
    ],
  );
  if (ledgerRows.length === 0) {
    return { ok: true, duplicate: true, balanceIdr: await getAiWalletBalance(input.tenantId) };
  }

  const row = await queryOne<{ balanceIdr: number }>(
    'INSERT INTO "TenantAiWallet" ("tenantId", "balanceIdr", "updatedAt") ' +
      'VALUES ($1, $2, NOW()) ' +
      'ON CONFLICT ("tenantId") DO UPDATE SET ' +
      '"balanceIdr" = "TenantAiWallet"."balanceIdr" + EXCLUDED."balanceIdr", "updatedAt" = NOW() ' +
      'RETURNING "balanceIdr"',
    [input.tenantId, amount],
  );
  return {
    ok: true,
    duplicate: false,
    balanceIdr: Math.max(0, Math.trunc(Number(row?.balanceIdr ?? amount))),
  };
}

/**
 * Debit atomik saldo AI Wallet (mencegah saldo negatif / double-spend).
 * Untuk AI reply, `amountIdr` sudah merupakan nilai setelah diskon −35%.
 */
export async function debitAiWallet(input: {
  tenantId: string;
  amountIdr: number;
  reason: "ai_reply" | "ocr_overage";
  feature?: string | null;
  rawCostIdr?: number | null;
  discountPercent?: number | null;
  realCostIdr?: number | null;
  refId?: string | null;
}): Promise<{ ok: boolean; balanceIdr: number; insufficient: boolean }> {
  const amount = Math.trunc(input.amountIdr);
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: true, balanceIdr: await getAiWalletBalance(input.tenantId), insufficient: false };
  }

  const updated = await queryOne<{ balanceIdr: number }>(
    'UPDATE "TenantAiWallet" ' +
      'SET "balanceIdr" = "balanceIdr" - $2, "updatedAt" = NOW() ' +
      'WHERE "tenantId" = $1 AND "balanceIdr" >= $2 ' +
      'RETURNING "balanceIdr"',
    [input.tenantId, amount],
  );
  if (!updated) {
    return { ok: false, balanceIdr: await getAiWalletBalance(input.tenantId), insufficient: true };
  }

  await query(
    'INSERT INTO "AiWalletLedger" ' +
      '(id, "tenantId", "deltaIdr", "rawCostIdr", "discountPercent", "realCostIdr", reason, feature, "refId") ' +
      'VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ' +
      'ON CONFLICT ("refId") DO NOTHING',
    [
      uuidv7(),
      input.tenantId,
      -amount,
      input.rawCostIdr ?? null,
      input.discountPercent ?? null,
      input.realCostIdr ?? null,
      input.reason,
      input.feature ?? null,
      input.refId ?? null,
    ],
  ).catch((err) => {
    console.error("aiWallet ledger insert failed:", err);
  });

  return {
    ok: true,
    balanceIdr: Math.max(0, Math.trunc(Number(updated.balanceIdr ?? 0))),
    insufficient: false,
  };
}

/** Refund idempoten saldo AI Wallet (mis. OCR overage gagal non-retryable). */
export async function refundAiWallet(input: {
  tenantId: string;
  amountIdr: number;
  feature?: string | null;
  refId: string;
}): Promise<{ ok: boolean; duplicate: boolean; balanceIdr: number }> {
  return creditAiWallet({
    tenantId: input.tenantId,
    amountIdr: input.amountIdr,
    reason: "refund",
    feature: input.feature ?? null,
    refId: `refund:${input.refId}`,
  });
}
