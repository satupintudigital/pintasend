import { describe, expect, it } from "vitest";
import {
  allowedTermMonthsForPlan,
  computeTermAmount,
  computeTermPeriodEnd,
  formatTermSummary,
  isPaymentMethodAllowedForAmount,
  parseBillingTerm,
} from "./billingTerms";

describe("billingTerms", () => {
  it("menghitung nominal termin Kampus Pro (Rp 1.499.000/bln)", () => {
    expect(computeTermAmount(1_499_000, 1)).toBe(1_499_000);
    expect(computeTermAmount(1_499_000, 3)).toBe(4_497_000);
    expect(computeTermAmount(1_499_000, 6)).toBe(7_495_000);
    expect(computeTermAmount(1_499_000, 12)).toBe(14_990_000);
  });

  it("menolak termin tidak valid dan memakai fallback saat kosong", () => {
    expect(parseBillingTerm(undefined)).toBe(1);
    expect(parseBillingTerm(12)).toBe(12);
    expect(parseBillingTerm("6")).toBe(6);
    expect(parseBillingTerm(2)).toBeNull();
    expect(parseBillingTerm(24)).toBeNull();
  });

  it("menghitung periodEnd WIB 1/3/6/12 bulan & clamp akhir bulan", () => {
    const start = "2026-12-29T09:00:00.000+07:00";
    expect(computeTermPeriodEnd(start, 1).toISOString()).toBe(
      new Date("2026-12-31T23:59:59.999+07:00").toISOString(),
    );
    expect(computeTermPeriodEnd(start, 3).toISOString()).toBe(
      new Date("2027-03-29T23:59:59.999+07:00").toISOString(),
    );
    expect(computeTermPeriodEnd(start, 6).toISOString()).toBe(
      new Date("2027-06-29T23:59:59.999+07:00").toISOString(),
    );
    expect(computeTermPeriodEnd(start, 12).toISOString()).toBe(
      new Date("2027-12-29T23:59:59.999+07:00").toISOString(),
    );
    // Clamp 31 Jan + 3 bulan -> 30 Apr
    expect(computeTermPeriodEnd("2027-01-31T10:00:00+07:00", 3).toISOString()).toBe(
      new Date("2027-04-30T23:59:59.999+07:00").toISOString(),
    );
  });

  it("membatasi kanal pembayaran non-VA untuk nominal > Rp 10 juta", () => {
    expect(isPaymentMethodAllowedForAmount("QRIS2", 4_497_000)).toBe(true);
    expect(isPaymentMethodAllowedForAmount("QRIS2", 14_990_000)).toBe(false);
    expect(isPaymentMethodAllowedForAmount("DANA", 14_990_000)).toBe(false);
    expect(isPaymentMethodAllowedForAmount("ALFAMART", 14_990_000)).toBe(false);
    expect(isPaymentMethodAllowedForAmount("BCAVA", 14_990_000)).toBe(true);
    expect(isPaymentMethodAllowedForAmount("BRIVA", 14_990_000)).toBe(true);
    expect(isPaymentMethodAllowedForAmount("MANDIRIVA", 14_990_000)).toBe(true);
  });

  it("mewajibkan minimal 3 bulan untuk paket kampus (waiveActivationFee)", () => {
    expect(allowedTermMonthsForPlan({ waiveActivationFee: true })).toEqual([3, 6, 12]);
    expect(allowedTermMonthsForPlan({ waiveActivationFee: false })).toEqual([1, 3, 6, 12]);
    expect(formatTermSummary(12, 10, 2)).toBe("12 bulan (bayar 10, gratis 2)");
  });
});
