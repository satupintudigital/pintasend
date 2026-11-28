import { describe, expect, it } from "vitest";
import { STATUS_FILTER_OPTIONS } from "./MessageHistoryPanel";

// Webhook mencatat pesan masuk sebagai `received`, jadi status itu harus bisa
// difilter dari panel — bukan hanya tampil sebagai badge.
describe("MessageHistoryPanel — opsi filter status", () => {
  it("menyertakan status received dengan label Diterima", () => {
    expect(STATUS_FILTER_OPTIONS).toContainEqual({ value: "received", label: "Diterima" });
  });

  it("menjangkau semua status yang dipakai badge riwayat", () => {
    expect(STATUS_FILTER_OPTIONS.map((o) => o.value).sort()).toEqual([
      "delivered",
      "failed",
      "read",
      "received",
      "sent",
    ]);
  });

  it("tidak punya nilai ganda dan setiap opsi punya label sendiri", () => {
    const values = STATUS_FILTER_OPTIONS.map((o) => o.value);
    expect(new Set(values).size).toBe(values.length);
    // Label yang kosong atau sama dengan nilai query akan tampil sebagai
    // "received" mentah di dropdown.
    for (const opt of STATUS_FILTER_OPTIONS) {
      expect(opt.label.trim().length).toBeGreaterThan(0);
      expect(opt.label).not.toBe(opt.value);
    }
  });
});
