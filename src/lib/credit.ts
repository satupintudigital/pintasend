// ─── Saldo pesan prepaid (paket Espresso) ───────────────────────────────────
// TenantBalance = saldo saat ini; CreditLedger = jejak +/_ (topup / pemakaian)
// dengan refId unik agar potong/top-up idempoten (callback ganda aman).
//
// Jalur tulis panas (potong saldo tiap pesan keluar prepaid) memakai D1
// `pintasend-auth`: UPDATE atomik bersyarat saldo cukup, ledger ditandai
// neonSynced=0 lalu disalin ke Neon oleh cron maintenance (creditSync).
// Bila binding D1 tidak tersedia (dev lokal / test), semuanya jatuh ke Neon.

import { query, queryOne } from "@/lib/db";
import { queryD1, queryD1One } from "@/lib/d1";
import { kvDelete, readCached } from "./cache";
import { uuidv7 } from "@/lib/uuidv7";
import { markWorkSignal } from "@/lib/workSignal";

const balanceKey = (tenantId: string) => `balance:${tenantId}`;

/** Baca saldo pesan saat ini (0 bila belum pernah ada baris). */
export async function getBalance(tenantId: string): Promise<number> {
  const val = await readCached<number>({
    key: balanceKey(tenantId),
    ttlSeconds: 30,
    fromD1: async () => {
      try {
        const row = await queryD1One<{ balance: number }>(
          'SELECT balance FROM "TenantBalance" WHERE tenantId = ?',
          [tenantId],
        );
        if (row) return Number(row.balance) || 0;
        // Baris D1 belum ada → hydrate dari Neon (SSOT) sekali.
        const neon = await queryOne<{ balance: number }>(
          'SELECT balance FROM "TenantBalance" WHERE "tenantId" = $1',
          [tenantId],
        );
        const balance = Number(neon?.balance) || 0;
        await queryD1(
          'INSERT OR REPLACE INTO "TenantBalance" (tenantId, balance, updatedAt) VALUES (?, ?, ?)',
          [tenantId, balance, new Date().toISOString()],
        );
        return balance;
      } catch {
        return undefined; // D1 tidak tersedia → readCached jatuh ke Neon.
      }
    },
    fromNeon: async () => {
      const row = await queryOne<{ balance: number }>(
        'SELECT balance FROM "TenantBalance" WHERE "tenantId" = $1',
        [tenantId],
      ).catch(() => undefined);
      return row?.balance ?? 0;
    },
  });
  return Number(val) || 0;
}

/**
 * Tambah saldo (top-up). Upsert atomik TenantBalance + tulis CreditLedger.
 * refId ledger = orderId agar satu order hanya menulis satu baris
 * (dijaga UNIQUE partial index; finalisasi sekali via status guard di billing).
 * Top-up tetap cold path: Neon ditulis dulu (SSOT), lalu dicerminkan ke D1
 * dengan neonSynced=1 agar tidak disalin ulang oleh flush.
 */
export async function addCredit(input: {
  tenantId: string;
  messages: number;
  orderId?: string | null;
  reason?: string;
}): Promise<number> {
  const rows = await query<{ balance: number }>(
    'INSERT INTO "TenantBalance" ("tenantId", balance) VALUES ($1, $2) ' +
      'ON CONFLICT ("tenantId") DO UPDATE SET balance = "TenantBalance".balance + EXCLUDED.balance, "updatedAt" = now() ' +
      "RETURNING balance",
    [input.tenantId, input.messages],
  );
  const balance = rows[0]?.balance ?? input.messages;
  await query(
    'INSERT INTO "CreditLedger" (id, "tenantId", "orderId", delta, reason, "refId") VALUES ($1, $2, $3, $4, $5, $6) ' +
      "ON CONFLICT (\"refId\") WHERE \"refId\" IS NOT NULL DO NOTHING",
    [uuidv7(), input.tenantId, input.orderId ?? null, input.messages, input.reason ?? "topup", input.orderId ?? null],
  );
  const now = new Date().toISOString();
  try {
    await queryD1(
      'INSERT INTO "TenantBalance" (tenantId, balance, updatedAt) VALUES (?, ?, ?) ' +
        'ON CONFLICT(tenantId) DO UPDATE SET balance = "TenantBalance".balance + excluded.balance, updatedAt = excluded.updatedAt',
      [input.tenantId, input.messages, now],
    );
    await queryD1(
      'INSERT OR IGNORE INTO "CreditLedger" (id, tenantId, orderId, delta, reason, refId, createdAt, neonSynced) ' +
        "VALUES (?, ?, ?, ?, ?, ?, ?, 1)",
      [
        uuidv7(),
        input.tenantId,
        input.orderId ?? null,
        input.messages,
        input.reason ?? "topup",
        input.orderId ?? null,
        now,
      ],
    );
  } catch {
    /* D1 tidak tersedia — Neon sudah benar (SSOT). */
  }
  void kvDelete(balanceKey(input.tenantId)).catch(() => {});
  return balance;
}

/**
 * Gate kirim utk tenant prepaid (Plan.kind='prepaid', hanya Espresso): saldo
 * harus ≥ needed SEBELUM memanggil Gateway (saldo 0 → tolak INSUFFICIENT_CREDIT).
 * Plan subscription / tanpa plan selalu lolos tanpa menyentuh DB.
 */
export async function prepaidSendGate(
  planKind: string | null | undefined,
  tenantId: string,
  needed = 1,
): Promise<{ ok: true } | { ok: false; code: "INSUFFICIENT_CREDIT"; balance: number }> {
  if (planKind !== "prepaid") return { ok: true };
  const balance = await getBalance(tenantId);
  if (balance < needed) return { ok: false, code: "INSUFFICIENT_CREDIT", balance };
  return { ok: true };
}

/**
 * Potong saldo (kirim 1 pesan prepaid).
 * D1: UPDATE atomik bersyarat saldo cukup; 0 baris → cek baris ada/tidak
 * (hilang → hydrate dari Neon lalu coba sekali lagi). Sukses → ledger D1
 * neonSynced=0 + bangunkan cron creditSync. Bila D1 tidak tersedia → Neon.
 */
export async function spendCredit(input: {
  tenantId: string;
  messages: number;
  refId: string;
  reason?: string;
}): Promise<{ ok: boolean; balance: number }> {
  const d1 = await spendCreditD1(input);
  if (d1) {
    if (!d1.ok) return d1;
    await queryD1(
      'INSERT OR IGNORE INTO "CreditLedger" (id, tenantId, orderId, delta, reason, refId, createdAt, neonSynced) ' +
        "VALUES (?, ?, NULL, ?, ?, ?, ?, 0)",
      [uuidv7(), input.tenantId, -input.messages, input.reason ?? "send", input.refId, new Date().toISOString()],
    );
    void kvDelete(balanceKey(input.tenantId)).catch(() => {});
    void markWorkSignal("credit-sync").catch(() => {});
    return d1;
  }
  return spendCreditNeon(input);
}

/** Jalur D1; `undefined` = D1 tidak tersedia → pemanggil jatuh ke Neon. */
async function spendCreditD1(input: {
  tenantId: string;
  messages: number;
  refId: string;
}): Promise<{ ok: boolean; balance: number } | undefined> {
  const update = () =>
    queryD1One<{ balance: number }>(
      'UPDATE "TenantBalance" SET balance = balance - ?, updatedAt = ? ' +
        'WHERE tenantId = ? AND balance >= ? RETURNING balance',
      [input.messages, new Date().toISOString(), input.tenantId, input.messages],
    );
  let hydrated = false;
  try {
    const updated = await update();
    if (updated) return { ok: true, balance: updated.balance };
    const existing = await queryD1One<{ balance: number }>(
      'SELECT balance FROM "TenantBalance" WHERE tenantId = ?',
      [input.tenantId],
    );
    if (existing) return { ok: false, balance: Number(existing.balance) || 0 };
    // Baris D1 belum ada → hydrate saldo Neon lalu coba potong sekali lagi.
    const neon = await queryOne<{ balance: number }>(
      'SELECT balance FROM "TenantBalance" WHERE "tenantId" = $1',
      [input.tenantId],
    );
    await queryD1(
      'INSERT OR REPLACE INTO "TenantBalance" (tenantId, balance, updatedAt) VALUES (?, ?, ?)',
      [input.tenantId, Number(neon?.balance) || 0, new Date().toISOString()],
    );
    hydrated = true;
    const retried = await update();
    if (retried) return { ok: true, balance: retried.balance };
    const current = await queryD1One<{ balance: number }>(
      'SELECT balance FROM "TenantBalance" WHERE tenantId = ?',
      [input.tenantId],
    );
    return { ok: false, balance: Number(current?.balance) || 0 };
  } catch (err) {
    // Setelah D1 terhidrasi, jangan jatuh ke Neon (akan memotong ganda).
    if (hydrated) throw err;
    return undefined;
  }
}

/** Fallback Neon (D1 tidak tersedia) — perilaku lama, tidak berubah. */
async function spendCreditNeon(input: {
  tenantId: string;
  messages: number;
  refId: string;
  reason?: string;
}): Promise<{ ok: boolean; balance: number }> {
  const rows = await query<{ balance: number }>(
    'UPDATE "TenantBalance" SET balance = balance - $2, "updatedAt" = now() ' +
      'WHERE "tenantId" = $1 AND balance >= $2 RETURNING balance',
    [input.tenantId, input.messages],
  );
  const row = rows[0];
  if (!row) {
    void kvDelete(balanceKey(input.tenantId)).catch(() => {});
    return { ok: false, balance: await getBalance(input.tenantId) };
  }
  await query(
    'INSERT INTO "CreditLedger" (id, "tenantId", delta, reason, "refId") VALUES ($1, $2, $3, $4, $5) ' +
      'ON CONFLICT ("refId") WHERE "refId" IS NOT NULL DO NOTHING',
    [uuidv7(), input.tenantId, -input.messages, input.reason ?? "send", input.refId],
  );
  void kvDelete(balanceKey(input.tenantId)).catch(() => {});
  return { ok: true, balance: row.balance };
}
