// Counter kuota pesan bulanan — SATU sumber kebenaran untuk semua jalur kirim
// (v1 single, send-bulk, template, dan campaign worker memakai tabel yang sama).
//
// Aturan akuntansi (spec §5): kuota = jumlah pesan KELUAR yang tidak gagal,
// per bulan kalender WIB. Pesan masuk dan pesan gagal tidak memakan kuota.
//
// Counter kini tinggal di D1 `pintasend-auth` (tabel `MessageQuota`, kunci
// tenantId + month), bukan KV:
//   · increment ATOMIK — `used = used + ?` dieksekusi D1, sehingga dua request
//     yang balapan tidak saling menimpa (KV read-modify-write kehilangan hitungan);
//   · tanpa TTL dan tanpa delete — satu baris per tenant per bulan, bukan kunci
//     KV yang harus dihapus/di-expire (delete KV ditagih walau kunci tak ada).
//
// Baris yang hilang (tenant baru / bulan baru) di-seed dari Neon (COUNT pesan
// keluar non-gagal bulan berjalan) dengan `INSERT OR IGNORE`: seed idempoten,
// jadi drift self-healing tanpa menimpa counter yang sudah berjalan.

import { query } from "@/lib/db";
import { queryD1, queryD1One } from "@/lib/d1";

/** Bulan berjalan (YYYY-MM, zona WIB) — dipakai sebagai kunci kuota. */
export function currentMonthKey(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}`;
}

/** Awal bulan berjalan di Asia/Jakarta → ISO offset WIB. */
export function monthStartWib(now = new Date()): string {
  return `${currentMonthKey(now)}-01T00:00:00+07:00`;
}

/** Tanggal berjalan (YYYY-MM-DD, zona WIB). */
export function currentDateKeyWib(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/** Awal hari berjalan di Asia/Jakarta → ISO offset WIB (00:00:00+07:00). */
export function dayStartWib(now = new Date()): string {
  return `${currentDateKeyWib(now)}T00:00:00+07:00`;
}

interface QuotaState {
  /** Pemakaian kuota bulan berjalan. */
  used: number;
  /** false = D1 tidak tersedia (dev lokal) → jangan mencoba increment. */
  stored: boolean;
}

/** Baca counter dari D1; `null` = baris bulan ini belum ada / D1 tak tersedia. */
async function readStoredCount(tenantId: string, month: string): Promise<number | null> {
  try {
    const row = await queryD1One<{ used: number }>(
      "SELECT used FROM MessageQuota WHERE tenantId = ? AND month = ?",
      [tenantId, month],
    );
    if (!row) return null;
    const value = Number(row.used);
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

/** Hitung ulang dari Neon — pesan keluar non-gagal bulan berjalan (WIB). */
async function countFromNeon(tenantId: string, now: Date): Promise<number> {
  const rows = await query<{ count: number }>(
    'SELECT COUNT(*)::int AS count FROM "MessageLog" ' +
      'WHERE "tenantId" = $1 AND direction = \'outgoing\' ' +
      "AND COALESCE(status, '') <> 'failed' AND \"createdAt\" >= $2",
    [tenantId, monthStartWib(now)],
  );
  return rows[0]?.count ?? 0;
}

/**
 * Pastikan baris counter bulan ini ada, lalu kembalikan nilainya.
 * `INSERT OR IGNORE` membuat seed idempoten: bila dua request balapan, yang
 * kalah tidak menimpa nilai pemenang (tidak ada read-modify-write).
 */
async function ensureMessageCountRow(tenantId: string, now: Date): Promise<QuotaState> {
  const month = currentMonthKey(now);
  const stored = await readStoredCount(tenantId, month);
  if (stored !== null) return { used: stored, stored: true };

  const used = await countFromNeon(tenantId, now);
  try {
    await queryD1(
      "INSERT OR IGNORE INTO MessageQuota (tenantId, month, used, updatedAt) VALUES (?, ?, ?, ?)",
      [tenantId, month, used, now.toISOString()],
    );
  } catch {
    // D1 tidak tersedia (dev lokal) — tetap jawab dari hitungan Neon.
    return { used, stored: false };
  }
  return { used: (await readStoredCount(tenantId, month)) ?? used, stored: true };
}

/**
 * Baca pemakaian kuota bulan berjalan. D1 dulu; bila barisnya belum ada,
 * hitung dari Neon dan seed satu kali.
 */
export async function readMessageCount(tenantId: string, now = new Date()): Promise<number> {
  return (await ensureMessageCountRow(tenantId, now)).used;
}

/**
 * Tambah pemakaian kuota. `count` = jumlah pesan dalam operasi ini (batch bulk
 * mengirim N pesan → count = N). Best-effort: kegagalan D1 tidak boleh
 * menggagalkan pengiriman, tapi dicatat pemanggil.
 */
export async function incrementMessageCount(
  tenantId: string,
  count = 1,
  now = new Date(),
): Promise<void> {
  if (count <= 0) return;
  const state = await ensureMessageCountRow(tenantId, now);
  if (!state.stored) return; // tanpa D1 tidak ada counter yang bisa ditambah
  await queryD1(
    "UPDATE MessageQuota SET used = used + ?, updatedAt = ? WHERE tenantId = ? AND month = ?",
    [Math.trunc(count), now.toISOString(), tenantId, currentMonthKey(now)],
  );
}
