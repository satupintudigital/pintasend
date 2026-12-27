import { describe, expect, it } from "vitest";
import {
  formatBytes,
  formatDate,
  formatDateTime,
  formatNumber,
  formatPhoneId,
  formatRupiah,
  formatTimeWib,
  formatUsd,
} from "./format";

describe("format helpers", () => {
  it("formats rupiah and usd cleanly", () => {
    expect(formatRupiah(72334)).toBe("Rp 72.334");
    expect(formatRupiah(null)).toBe("-");
    expect(formatRupiah(undefined, "Gratis")).toBe("Gratis");
    expect(formatUsd(3.6166)).toBe("$3.6166");
  });

  it("formats numbers and bytes", () => {
    expect(formatNumber(485656)).toBe("485.656");
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(1536)).toBe("1,5 KB");
    expect(formatBytes(2 * 1024 * 1024)).toBe("2,0 MB");
  });

  it("formats dates in Asia/Jakarta WIB", () => {
    const iso = "2026-12-26T04:30:59Z";
    expect(formatDate(iso)).toContain("2026");
    expect(formatDateTime(iso)).toContain("2026");
    expect(formatTimeWib(iso)).toMatch(/11[:.]30/);
    expect(formatDate(null)).toBe("-");
  });

  it("formats Indonesian phone JIDs and hides raw @lid", () => {
    expect(formatPhoneId("6281234567890@c.us")).toBe("+62 812-3456-7890");
    expect(formatPhoneId("081234567890")).toBe("+62 812-3456-7890");
    expect(formatPhoneId("157514385604839@lid")).toBe("Nomor privat");
    expect(formatPhoneId(null)).toBe("-");
  });
});
