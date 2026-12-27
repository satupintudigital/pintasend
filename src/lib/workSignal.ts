// Sinyal pekerjaan untuk cron worker — pasangan TypeScript dari
// `workers/shared/work.js`. Kunci, bentuk payload ({ at, exp }), dan TTL HARUS
// sama; kalau berbeda, worker tidak akan pernah bangun saat ada pekerjaan.
//
// Dipakai untuk menjadwalkan worker TANPA membangunkan Neon saat idle:
// cron hanya membaca KV, dan app menulis sinyal hanya ketika benar-benar ada
// pekerjaan (campaign dimulai/dijadwalkan, retry webhook dijadwalkan).
//
// Kebijakan kuota KV (sama dengan sisi worker): tidak ada operasi delete.
// Status "tidak ada pekerjaan" ditulis sebagai sinyal idle (`at` jauh di depan)
// karena `delete()` atas kunci yang tidak ada tetap ditagih KV.

import { kvGetRaw, kvPutRaw } from "@/lib/cache";

export const WORK_KEYS = {
  campaignDispatch: "work:campaign-dispatch",
  webhookDelivery: "work:webhook-delivery",
  pollDispatch: "work:poll-dispatch",
  creditSync: "work:credit-sync",
  deviceSync: "work:device-sync",
  aiSpendSync: "work:ai-spend-sync",
  aiRetry: "work:ai-retry",
} as const;

export type WorkSignalName =
  | "campaign-dispatch"
  | "webhook-delivery"
  | "poll-dispatch"
  | "credit-sync"
  | "device-sync"
  | "ai-spend-sync"
  | "ai-retry";

const MIN_TTL_SECONDS = 60;
const MAX_TTL_SECONDS = 365 * 24 * 3600;
/** Kelonggaran setelah waktu bangun (sama dengan worker). */
const GRACE_SECONDS = 3600;
/** Umur minimum sinyal "sedang ada pekerjaan" (at <= sekarang). */
const BUSY_TTL_SECONDS = 6 * 3600;

export function workSignalKey(name: WorkSignalName): string {
  return `work:${name}`;
}

/** Detik TTL untuk sinyal yang harus bangun pada `at`. */
export function workSignalTtlSeconds(at: number, now = Date.now()): number {
  const delta = Math.ceil((at - now) / 1000) + GRACE_SECONDS;
  return Math.min(MAX_TTL_SECONDS, Math.max(MIN_TTL_SECONDS, delta));
}

/** TTL efektif — sinyal yang jatuh tempo sekarang diberi umur panjang. */
export function workSignalExpirySeconds(at: number, now = Date.now()): number {
  const ttl = workSignalTtlSeconds(at, now);
  return at <= now ? Math.max(ttl, BUSY_TTL_SECONDS) : ttl;
}

/** Waktu bangun yang tersimpan; `null` = tidak ada pekerjaan terjadwal. */
export async function readWorkSignal(name: WorkSignalName): Promise<number | null> {
  const raw = await kvGetRaw(workSignalKey(name));
  if (!raw) return null;
  try {
    const at = Number((JSON.parse(raw) as { at?: unknown })?.at);
    return Number.isFinite(at) ? at : null;
  } catch {
    return null;
  }
}

/** Jadwalkan worker bangun pada `at` (epoch ms). */
export async function markWorkSignal(name: WorkSignalName, at = Date.now()): Promise<void> {
  const now = Date.now();
  const ttl = workSignalExpirySeconds(at, now);
  await kvPutRaw(
    workSignalKey(name),
    JSON.stringify({ at: Math.round(at), exp: Math.round(now + ttl * 1000) }),
    ttl,
  );
}
