// ─── Guard sinyal pekerjaan (KV) untuk worker ber-Neon ─────────────────────
// Masalah: worker retry (webhook, campaign) harus dijalankan berkala, tetapi
// cron yang selalu query Neon membuat Neon tidak pernah scale-to-zero.
//
// Solusi: cron hanya MEMBACA KV. Nilai `work:<nama>` = { at: epoch-ms } yang
// berarti "ada pekerjaan paling cepat pada waktu ini". Bentuk lengkap yang
// ditulis helper ini: { at, exp } — `exp` = perkiraan kapan entri KV ini
// kedaluwarsa, dipakai agar tick berikutnya tahu kapan TTL perlu diperpanjang
// tanpa menulis ulang tiap menit.
//   - kunci tidak ada  → tidak ada pekerjaan → worker keluar tanpa connect Neon
//   - at di masa depan → belum waktunya → keluar tanpa Neon (TANPA menulis)
//   - at <= sekarang   → jalankan, lalu worker menulis jadwal berikutnya
//
// KEBIJAKAN KUOTA KV (jangan diubah tanpa alasan kuat):
//   - JANGAN delete. Kuota delete Cloudflare terpisah dari write (1.000/hari),
//     dan `delete()` atas kunci yang TIDAK ADA tetap ditagih. Sebelumnya kunci
//     dihapus setiap antrean kosong → ribuan delete/hari untuk kunci yang
//     mayoritas sudah tidak ada.
//     Gantinya: tulis "sinyal idle" dengan `at` jauh di depan (markWorkIdle).
//     Status idle tetap mencegah cron membangunkan Neon, tanpa operasi delete.
//   - JANGAN menulis ulang sinyal yang belum jatuh tempo: TTL yang ditulis saat
//     mark sudah menutupi `at` + kelonggaran, jadi tick "not-due" cukup baca.
//   - Sinyal yang sudah "due" (sedang ada pekerjaan) diberi umur panjang dan
//     hanya diperpanjang bila sisa umurnya < REFRESH_MARGIN_SECONDS, sehingga
//     campaign yang berjalan tidak menulis 1 kunci/menit.
//
// Sinyal ditulis oleh app (src/lib/workSignal.ts — kunci, bentuk payload, dan
// TTL HARUS sama) saat campaign dimulai/dijadwalkan dan saat retry webhook
// dijadwalkan, serta saat antrean sinkronisasi Device/credit punya pekerjaan.

export const WORK_KEYS = {
  campaignDispatch: "work:campaign-dispatch",
  webhookDelivery: "work:webhook-delivery",
  pollDispatch: "work:poll-dispatch",
  creditSync: "work:credit-sync",
  deviceSync: "work:device-sync",
  aiSpendSync: "work:ai-spend-sync",
  aiRetry: "work:ai-retry",
};

/** Batas minimum expirationTtl KV Cloudflare. */
const MIN_TTL_SECONDS = 60;
/** Batas aman (KV maksimum 1 tahun) — jadwal campaign tidak pernah sejauh ini. */
const MAX_TTL_SECONDS = 365 * 24 * 3600;
/** Kelonggaran setelah waktu bangun agar sinyal tidak kedaluwarsa sebelum tick. */
const GRACE_SECONDS = 3600;
/** Umur minimum sinyal "sedang ada pekerjaan" (at <= sekarang). */
const BUSY_TTL_SECONDS = 6 * 3600;
/** Perpanjang TTL sinyal hanya bila sisa umurnya di bawah ini. */
const REFRESH_MARGIN_SECONDS = 1800;
/** Cakrawala sinyal idle: bangun "jauh di depan" alih-alih menghapus kunci. */
const IDLE_HORIZON_MS = 30 * 24 * 3600 * 1000;

/** Detik TTL untuk sinyal yang harus bangun pada `at`. */
export function workSignalTtlSeconds(at, now = Date.now()) {
  const delta = Math.ceil((at - now) / 1000) + GRACE_SECONDS;
  return Math.min(MAX_TTL_SECONDS, Math.max(MIN_TTL_SECONDS, delta));
}

/**
 * TTL efektif: sinyal yang jatuh tempo SEKARANG diberi umur panjang agar tick
 * beruntun tidak menulis kunci yang sama tiap menit.
 */
export function workSignalExpirySeconds(at, now = Date.now()) {
  const ttl = workSignalTtlSeconds(at, now);
  return at <= now ? Math.max(ttl, BUSY_TTL_SECONDS) : ttl;
}

/** Waktu bangun untuk sinyal idle (jauh di depan, bukan delete). */
export function idleWorkSignalAt(now = Date.now()) {
  return now + IDLE_HORIZON_MS;
}

/**
 * Baca sinyal lengkap: `{ at, exp }`. `exp` = null bila penulisnya tidak
 * menyertakan (versi app lama) — pemanggil harus menganggapnya "tidak tahu".
 * `null` = tidak ada pekerjaan / sinyal tidak valid.
 */
export async function readWorkSignalState(kv, key) {
  if (!kv) return null;
  try {
    const raw = await kv.get(key);
    if (raw === null || raw === undefined || raw === "") return null;
    const parsed = JSON.parse(raw);
    const at = Number(parsed?.at);
    if (!Number.isFinite(at)) return null;
    const exp = Number(parsed?.exp);
    return { at, exp: Number.isFinite(exp) ? exp : null };
  } catch {
    return null;
  }
}

/** Baca waktu bangun; `null` = tidak ada pekerjaan / sinyal tidak valid. */
export async function readWorkSignal(kv, key) {
  const state = await readWorkSignalState(kv, key);
  return state ? state.at : null;
}

/** Tulis/perbarui sinyal (best-effort — kegagalan KV tidak boleh menggagalkan kirim). */
export async function markWorkSignal(kv, key, at = Date.now(), now = Date.now()) {
  if (!kv) return;
  try {
    const ttl = workSignalExpirySeconds(at, now);
    await kv.put(key, JSON.stringify({ at: Math.round(at), exp: Math.round(now + ttl * 1000) }), {
      expirationTtl: ttl,
    });
  } catch {
    /* ignore — cron berikutnya membaca sinyal lama */
  }
}

/**
 * Tandai "tidak ada pekerjaan" TANPA delete: kunci ditulis dengan waktu bangun
 * jauh di depan dan TTL yang menutupinya. Cron berikutnya membaca `at` itu,
 * tahu belum waktunya, dan tidak pernah menyentuh Neon.
 */
export async function markWorkIdle(kv, key, now = Date.now()) {
  await markWorkSignal(kv, key, idleWorkSignalAt(now), now);
}

/**
 * Terapkan hasil tick ke sinyal cron.
 * `seen` = state hasil readWorkSignalState sebelum tick (null bila tidak dibaca,
 * mis. dari handler fetch) — dipakai untuk melewati penulisan yang tidak perlu.
 */
export async function applyWorkSignal(kv, key, nextAt, seen = null, now = Date.now()) {
  if (!kv) return;
  if (nextAt === null || nextAt === undefined) {
    await markWorkIdle(kv, key, now);
    return;
  }
  // Sudah due, masih due, dan TTL masih segar → cron berikutnya tetap akan
  // menjalankan pekerjaan tanpa perlu penulisan apa pun.
  if (
    seen &&
    seen.at <= now &&
    nextAt <= now &&
    seen.exp !== null &&
    seen.exp - now > REFRESH_MARGIN_SECONDS * 1000
  ) {
    return;
  }
  await markWorkSignal(kv, key, nextAt, now);
}

export function isWorkSignalDue(at, now = Date.now()) {
  return typeof at === "number" && Number.isFinite(at) && at <= now;
}
