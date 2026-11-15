// ─── Counter kuota pesan bersama worker (JS murni, tanpa deps) ────────────
// Sibling dari src/lib/quotaCounter.ts. Kunci, definisi bulan (WIB), dan TTL
// HARUS sama persis dengan versi app — kalau berbeda, campaign dan API
// menghitung kuota tenant di counter yang berbeda.
//
// Aturan: kuota = pesan KELUAR non-gagal per bulan kalender WIB. Counter
// disimpan di KV PINTSEND_CACHE dengan TTL sampai awal bulan berikutnya
// (bukan cache 60 dtk). Worker memakai binding yang sama dengan app.

/** Bulan berjalan (YYYY-MM, zona WIB). */
export function monthKeyWib(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(now);
  const get = (t) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}`;
}

/** Detik sampai awal bulan berikutnya (WIB) — TTL counter. */
export function secondsUntilMonthEndWib(now = new Date()) {
  const [yearStr, monthStr] = monthKeyWib(now).split("-");
  const nextMonthStart = Date.UTC(Number(yearStr), Number(monthStr), 1) - 7 * 3600 * 1000;
  return Math.max(60, Math.ceil((nextMonthStart - now.getTime()) / 1000));
}

export function quotaKey(tenantId, now = new Date()) {
  return `quota:msgcount:${tenantId}:${monthKeyWib(now)}`;
}

/**
 * Baca counter dari KV. `null` = belum ada (pemanggil harus menghitung dari
 * Neon lalu memanggil seedQuota agar tick berikutnya tidak query lagi).
 */
export async function readQuotaUsed(kv, tenantId, now = new Date()) {
  if (!kv) return null;
  const raw = await kv.get(quotaKey(tenantId, now));
  if (raw === null || raw === undefined || raw === "") return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

/** Simpan nilai awal counter (hasil hitung Neon saat KV miss). */
export async function seedQuota(kv, tenantId, used, now = new Date()) {
  if (!kv) return;
  await kv.put(quotaKey(tenantId, now), String(Math.max(0, used)), {
    expirationTtl: secondsUntilMonthEndWib(now),
  });
}

/** Tambah pemakaian kuota; best-effort (kegagalan KV tidak menggagalkan kirim). */
export async function bumpQuota(kv, tenantId, count = 1, now = new Date()) {
  if (!kv || count <= 0) return;
  const base = (await readQuotaUsed(kv, tenantId, now)) ?? 0;
  await kv.put(quotaKey(tenantId, now), String(base + count), {
    expirationTtl: secondsUntilMonthEndWib(now),
  });
}
