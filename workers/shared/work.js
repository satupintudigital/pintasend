// ─── Guard sinyal pekerjaan (KV) untuk worker ber-Neon ─────────────────────
// Masalah: worker retry (webhook, campaign) harus dijalankan berkala, tetapi
// cron yang selalu query Neon membuat Neon tidak pernah scale-to-zero.
//
// Solusi: cron hanya MEMBACA KV. Nilai `work:<nama>` = { at: epoch-ms } yang
// berarti "ada pekerjaan paling cepat pada waktu ini".
//   - kunci tidak ada  → tidak ada pekerjaan → worker keluar tanpa connect Neon
//   - at di masa depan → belum waktunya → perpanjang TTL, keluar tanpa Neon
//   - at <= sekarang   → jalankan, lalu worker menulis jadwal berikutnya atau
//                        menghapus kunci bila antrean kosong
//
// Sinyal ditulis oleh app (src/lib/workSignal.ts — kunci HARUS sama) saat
// campaign dimulai/dijadwalkan dan saat retry webhook dijadwalkan.
// TTL sengaja = waktu bangun + 1 jam (bukan abadi) agar sinyal basi tidak
// membangunkan Neon selamanya bila worker gagal membersihkannya.

export const WORK_KEYS = {
  campaignDispatch: "work:campaign-dispatch",
  webhookDelivery: "work:webhook-delivery",
};

/** Batas minimum expirationTtl KV Cloudflare. */
const MIN_TTL_SECONDS = 60;
/** Batas aman (KV maksimum 1 tahun) — jadwal campaign tidak pernah sejauh ini. */
const MAX_TTL_SECONDS = 365 * 24 * 3600;
/** Kelonggaran setelah waktu bangun agar sinyal tidak kedaluwarsa sebelum tick. */
const GRACE_SECONDS = 3600;

/** Detik TTL untuk sinyal yang harus bangun pada `at`. */
export function workSignalTtlSeconds(at, now = Date.now()) {
  const delta = Math.ceil((at - now) / 1000) + GRACE_SECONDS;
  return Math.min(MAX_TTL_SECONDS, Math.max(MIN_TTL_SECONDS, delta));
}

/** Baca waktu bangun; `null` = tidak ada pekerjaan / sinyal tidak valid. */
export async function readWorkSignal(kv, key) {
  if (!kv) return null;
  try {
    const raw = await kv.get(key);
    if (raw === null || raw === undefined || raw === "") return null;
    const parsed = JSON.parse(raw);
    const at = Number(parsed?.at);
    return Number.isFinite(at) ? at : null;
  } catch {
    return null;
  }
}

/** Tulis/perbarui sinyal (best-effort — kegagalan KV tidak boleh menggagalkan kirim). */
export async function markWorkSignal(kv, key, at = Date.now()) {
  if (!kv) return;
  try {
    await kv.put(key, JSON.stringify({ at: Math.round(at) }), {
      expirationTtl: workSignalTtlSeconds(at),
    });
  } catch {
    /* ignore — cron berikutnya membaca sinyal lama */
  }
}

/** Hapus sinyal agar cron berikutnya tidak membangunkan Neon. */
export async function clearWorkSignal(kv, key) {
  if (!kv) return;
  try {
    await kv.delete(key);
  } catch {
    /* ignore */
  }
}

export function isWorkSignalDue(at, now = Date.now()) {
  return typeof at === "number" && Number.isFinite(at) && at <= now;
}
