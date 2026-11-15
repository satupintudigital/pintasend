// Counter kuota pesan bulanan — SATU sumber kebenaran untuk semua jalur kirim
// (v1 single, send-bulk, campaign worker memakai kunci yang sama).
//
// Aturan akuntansi (spec §5): kuota = jumlah pesan KELUAR yang tidak gagal,
// per bulan kalender WIB. Pesan masuk dan pesan gagal tidak memakan kuota.
//
// Kunci KV `quota:msgcount:{tenantId}:{YYYY-MM}` sengaja ber-TTL sampai awal
// bulan berikutnya — bukan 60 detik seperti cache biasa — karena ini counter
// akuntansi, bukan cache. Bila kunci hilang (KV eviction, tenant baru), nilai
// dihitung ulang dari Neon (COUNT pesan keluar non-gagal) lalu di-seed kembali,
// sehingga drift bersifat self-healing.

import { query } from "@/lib/db";
import { kvGetRaw, kvPutRaw } from "@/lib/cache";

/** TTL minimum KV (batas Cloudflare) — counter boleh lebih lama, tidak kurang. */
const MIN_TTL_SECONDS = 60;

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

/**
 * Detik sampai awal bulan berikutnya (WIB) — TTL counter kuota.
 * WIB tidak memakai DST, jadi offset +07:00 tetap sepanjang tahun.
 */
export function secondsUntilMonthEndWib(now = new Date()): number {
  const [yearStr, monthStr] = currentMonthKey(now).split("-");
  const year = Number(yearStr);
  const month = Number(monthStr); // 1-based → Date.UTC bulan berikutnya.
  const nextMonthStart = Date.UTC(year, month, 1) - 7 * 3600 * 1000;
  const diff = Math.ceil((nextMonthStart - now.getTime()) / 1000);
  return Math.max(MIN_TTL_SECONDS, diff);
}

function quotaKey(tenantId: string, now = new Date()): string {
  return `quota:msgcount:${tenantId}:${currentMonthKey(now)}`;
}

/**
 * Baca pemakaian kuota bulan berjalan. KV dulu (0 query Neon pada kasus normal);
 * bila KV kosong, hitung ulang dari Neon dan seed kembali.
 */
export async function readMessageCount(tenantId: string, now = new Date()): Promise<number> {
  const key = quotaKey(tenantId, now);
  const raw = await kvGetRaw(key);
  if (raw !== null && raw !== undefined && raw !== "") {
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) return parsed;
  }

  const rows = await query<{ count: number }>(
    'SELECT COUNT(*)::int AS count FROM "MessageLog" ' +
      'WHERE "tenantId" = $1 AND direction = \'outgoing\' ' +
      "AND COALESCE(status, '') <> 'failed' AND \"createdAt\" >= $2",
    [tenantId, monthStartWib(now)],
  );
  const used = rows[0]?.count ?? 0;
  await kvPutRaw(key, String(used), secondsUntilMonthEndWib(now)).catch(() => {});
  return used;
}

/**
 * Tambah pemakaian kuota. `count` = jumlah pesan dalam operasi ini (batch bulk
 * mengirim N pesan → count = N). Best-effort: kegagalan KV tidak boleh
 * menggagalkan pengiriman, tapi dicatat pemanggil.
 */
export async function incrementMessageCount(
  tenantId: string,
  count = 1,
  now = new Date(),
): Promise<void> {
  if (count <= 0) return;
  const key = quotaKey(tenantId, now);
  const base = await readMessageCount(tenantId, now);
  await kvPutRaw(key, String(base + count), secondsUntilMonthEndWib(now));
}
