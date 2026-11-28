// ─── Counter kuota pesan bersama worker (JS murni, tanpa deps) ────────────
// Sibling dari src/lib/quotaCounter.ts. Nama tabel, kolom, dan definisi bulan
// (WIB) HARUS sama persis dengan versi app — kalau berbeda, campaign dan API
// menghitung kuota tenant di counter yang berbeda.
//
// Counter tinggal di D1 `pintasend-auth` (tabel MessageQuota, kunci
// tenantId+month) dan ditambah secara ATOMIK (`used = used + ?`), bukan
// read-modify-write seperti KV sebelumnya, sehingga tick yang tumpang-tindih
// tidak kehilangan hitungan. Tidak ada TTL/delete: satu baris per tenant/bulan.
//
// Parameter `db` = binding D1 (env.PINTSEND_AUTH_DB). null = no-op, supaya
// helper aman di lingkungan tanpa D1 (unit test / dev).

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

/**
 * Baca counter dari D1. `null` = baris bulan ini belum ada (pemanggil harus
 * menghitung dari Neon lalu memanggil seedQuota) atau D1 tak tersedia.
 */
export async function readQuotaUsed(db, tenantId, now = new Date()) {
  if (!db) return null;
  const { results } = await db
    .prepare(`SELECT used FROM MessageQuota WHERE tenantId = ? AND month = ?`)
    .bind(tenantId, monthKeyWib(now))
    .all();
  const raw = results?.[0]?.used;
  if (raw === null || raw === undefined) return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

/**
 * Seed nilai awal counter (hasil COUNT Neon). `INSERT OR IGNORE` idempoten:
 * bila baris sudah ada (request lain seed lebih dulu), nilainya tidak ditimpa.
 * Mengembalikan nilai yang benar-benar tersimpan (null bila D1 tak tersedia).
 */
export async function seedQuota(db, tenantId, used, now = new Date()) {
  if (!db) return null;
  await db
    .prepare(`INSERT OR IGNORE INTO MessageQuota (tenantId, month, used, updatedAt) VALUES (?, ?, ?, ?)`)
    .bind(
      tenantId,
      monthKeyWib(now),
      Math.max(0, Math.trunc(Number(used) || 0)),
      now.toISOString(),
    )
    .run();
  return readQuotaUsed(db, tenantId, now);
}

/**
 * Tambah pemakaian kuota secara atomik — satu statement UPDATE, tanpa baca
 * lalu tulis. `false` = baris bulan ini belum ada (seed dulu) atau D1 tak
 * tersedia; best-effort, kegagalan D1 tidak boleh menggagalkan pengiriman.
 */
export async function bumpQuota(db, tenantId, count = 1, now = new Date()) {
  if (!db || count <= 0) return false;
  const { meta } = await db
    .prepare(`UPDATE MessageQuota SET used = used + ?, updatedAt = ? WHERE tenantId = ? AND month = ?`)
    .bind(Math.trunc(count), now.toISOString(), tenantId, monthKeyWib(now))
    .run();
  return (meta?.changes ?? 0) > 0;
}
