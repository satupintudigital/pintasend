// ─── Termin Langganan Multi-Bulan (1 / 3 / 6 / 12 bulan) ────────────────────
// Single source of truth untuk kalkulasi harga kontrak, bulan gratis,
// batas kanal Tripay (QRIS/E-Wallet/Retail <= Rp 10 juta), dan tanggal akhir
// periode berbasis Asia/Jakarta (WIB).

export const BILLING_TERM_MONTHS = [1, 3, 6, 12] as const;
export type BillingTermMonths = (typeof BILLING_TERM_MONTHS)[number];

export interface BillingTermDef {
  termMonths: BillingTermMonths;
  paidMonths: number;
  bonusMonths: number;
  label: string;
  badge: string | null;
}

export const BILLING_TERMS: Record<BillingTermMonths, BillingTermDef> = {
  1: {
    termMonths: 1,
    paidMonths: 1,
    bonusMonths: 0,
    label: "1 Bulan",
    badge: null,
  },
  3: {
    termMonths: 3,
    paidMonths: 3,
    bonusMonths: 0,
    label: "3 Bulan",
    badge: "Minimal Kampus",
  },
  6: {
    termMonths: 6,
    paidMonths: 5,
    bonusMonths: 1,
    label: "6 Bulan",
    badge: "Bayar 5, Gratis 1",
  },
  12: {
    termMonths: 12,
    paidMonths: 10,
    bonusMonths: 2,
    label: "12 Bulan",
    badge: "Bayar 10, Gratis 2 · Hemat 17%",
  },
};

/** Kanal Tripay yang tidak boleh dipakai untuk nominal > Rp 10.000.000. */
export const TRIPAY_SMALL_AMOUNT_LIMIT_IDR = 10_000_000;
export const TRIPAY_VA_CHANNELS = new Set<string>([
  "BRIVA",
  "BCAVA",
  "MANDIRIVA",
  "BNIVA",
  "PERMATAVA",
  "CIMBVA",
  "BSIVA",
  "MUAMALATVA",
  "SMSVA",
  "MYBVA",
  "BNCVA",
  "OCBCVA",
  "DANAMONVA",
]);

export function parseBillingTerm(raw: unknown, fallback: BillingTermMonths = 1): BillingTermMonths | null {
  if (raw === undefined || raw === null || raw === "") return fallback;
  const n = typeof raw === "number" ? raw : Number(raw);
  if (n === 1 || n === 3 || n === 6 || n === 12) return n;
  return null;
}

export function getBillingTerm(termMonths: BillingTermMonths): BillingTermDef {
  return BILLING_TERMS[termMonths];
}

export function computeTermAmount(unitPriceMonthly: number, termMonths: BillingTermMonths): number {
  const term = BILLING_TERMS[termMonths];
  return Math.max(0, Math.round(unitPriceMonthly)) * term.paidMonths;
}

export function isPaymentMethodAllowedForAmount(method: string, amountIdr: number): boolean {
  if (!Number.isFinite(amountIdr) || amountIdr <= TRIPAY_SMALL_AMOUNT_LIMIT_IDR) {
    return true;
  }
  return TRIPAY_VA_CHANNELS.has(method.trim().toUpperCase());
}

export function allowedTermMonthsForPlan(plan: { waiveActivationFee?: boolean | null }): BillingTermMonths[] {
  return plan.waiveActivationFee ? [3, 6, 12] : [1, 3, 6, 12];
}

export function formatTermSummary(termMonths: number, paidMonths: number, bonusMonths: number): string {
  if (termMonths <= 1) return "1 bulan";
  if (bonusMonths > 0) return `${termMonths} bulan (bayar ${paidMonths}, gratis ${bonusMonths})`;
  return `${termMonths} bulan`;
}

function wibParts(date: Date): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? "0");
  return { year: get("year"), month: get("month"), day: get("day") };
}

function daysInMonth(year: number, month1To12: number): number {
  return new Date(Date.UTC(year, month1To12, 0)).getUTCDate();
}

/**
 * Hitung akhir periode kontrak multi-bulan (berbasis Asia/Jakarta 23:59:59.999 WIB).
 * - termMonths = 1 → akhir bulan kalender WIB yang memuat start.
 * - termMonths = 3 | 6 | 12 → tanggal kalender +N bulan (clamp akhir bulan, mis. 31 Jan + 1 -> 28 Feb).
 */
export function computeTermPeriodEnd(start: Date | string, termMonths: BillingTermMonths): Date {
  const d = new Date(start);
  const { year, month, day } = wibParts(d);
  if (termMonths === 1) {
    const lastDay = daysInMonth(year, month);
    const mm = String(month).padStart(2, "0");
    const dd = String(lastDay).padStart(2, "0");
    return new Date(`${year}-${mm}-${dd}T23:59:59.999+07:00`);
  }
  const totalMonths = year * 12 + (month - 1) + termMonths;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = (totalMonths % 12) + 1;
  const targetDay = Math.min(day, daysInMonth(targetYear, targetMonth));
  const mm = String(targetMonth).padStart(2, "0");
  const dd = String(targetDay).padStart(2, "0");
  return new Date(`${targetYear}-${mm}-${dd}T23:59:59.999+07:00`);
}
