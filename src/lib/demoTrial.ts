// Konstanta paket demo gratis 14 hari — dipakai bersama oleh registrasi,
// billing, dan gate tenant.
export const DEMO_PLAN_ID = "00000000-0000-7000-8000-000000000104";
/** Paket internal non-publik untuk tenant showcase/demo produk (tanpa limitasi). */
export const DEMO_UNLIMITED_PLAN_ID = "00000000-0000-7000-8000-000000000199";
export const DEMO_TRIAL_DAYS = 14;
export const DEMO_TRIAL_DAY_MS = 24 * 60 * 60 * 1000;

/** Tanggal akhir trial demo (ISO) — sekarang + 14 hari. */
export function demoEndsAt(now = new Date()): string {
  return new Date(now.getTime() + DEMO_TRIAL_DAYS * DEMO_TRIAL_DAY_MS).toISOString();
}
