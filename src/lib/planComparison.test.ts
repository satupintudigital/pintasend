import { describe, expect, it } from "vitest";
import { buildPlanComparison } from "./planComparison";

describe("buildPlanComparison", () => {
  it("menampilkan status fitur bawaan kampus (AI, watermark, biaya aktivasi, termin)", () => {
    const cmp = buildPlanComparison([
      {
        id: "starter",
        name: "Kampus Starter",
        kind: "subscription",
        maxAiRepliesPerMonth: 2000,
        includedInsightsStandardPerMonth: 3,
        includedInsightsDeepPerMonth: 0,
        includesDelay: true,
        includesWatermarkRemoval: false,
        includesAiAssistant: true,
        waiveActivationFee: true,
      },
      {
        id: "pro",
        name: "Kampus Pro (Mocha Plus)",
        kind: "subscription",
        maxAiRepliesPerMonth: 2500,
        includedInsightsStandardPerMonth: 3,
        includedInsightsDeepPerMonth: 1,
        includesDelay: true,
        includesWatermarkRemoval: true,
        includesAiAssistant: true,
        waiveActivationFee: true,
      },
    ]);

    const allRows = cmp.sections.flatMap((s) => s.rows);
    expect(allRows.find((r) => r.label === "Hapus watermark")?.values).toEqual([
      "Add-on",
      "Termasuk",
    ]);
    expect(allRows.find((r) => r.label === "AI Chat Assistant")?.values).toEqual([
      "Termasuk",
      "Termasuk",
    ]);
    expect(allRows.find((r) => r.label === "Balasan AI otomatis / bulan")?.values).toEqual([
      "2.000 (termasuk)",
      "2.500 (termasuk)",
    ]);
    expect(allRows.find((r) => r.label === "Biaya aktivasi")?.values).toEqual([
      "Gratis",
      "Gratis",
    ]);
    expect(allRows.find((r) => r.label === "Termin berlangganan")?.values).toEqual([
      "3 / 6 / 12 bulan",
      "3 / 6 / 12 bulan",
    ]);
    expect(allRows.find((r) => r.label === "AI Insight gratis / bulan")?.values).toEqual([
      "3× Standar",
      "3× Standar + 1× Mendalam",
    ]);
  });

  it("tetap menampilkan Add-on dan tanpa baris termin kampus untuk katalog UMKM", () => {
    const cmp = buildPlanComparison([
      {
        id: "latte",
        name: "Latte",
        kind: "subscription",
        maxAiRepliesPerMonth: 500,
        includesDelay: false,
      },
    ]);
    const allRows = cmp.sections.flatMap((s) => s.rows);
    expect(allRows.find((r) => r.label === "Hapus watermark")?.values).toEqual(["Add-on"]);
    expect(allRows.find((r) => r.label === "AI Chat Assistant")?.values).toEqual(["Add-on"]);
    expect(allRows.find((r) => r.label === "Biaya aktivasi")).toBeUndefined();
    expect(allRows.find((r) => r.label === "AI Insight gratis / bulan")).toBeUndefined();
  });

  it("menampilkan '—' untuk paket tanpa kuota insight ketika paket lain punya kuota", () => {
    const cmp = buildPlanComparison([
      {
        id: "deep-only",
        name: "Deep Only",
        kind: "subscription",
        includedInsightsStandardPerMonth: 0,
        includedInsightsDeepPerMonth: 1,
      },
      {
        id: "none",
        name: "No Insight",
        kind: "subscription",
        includedInsightsStandardPerMonth: 0,
        includedInsightsDeepPerMonth: 0,
      },
    ]);
    const allRows = cmp.sections.flatMap((s) => s.rows);
    expect(allRows.find((r) => r.label === "AI Insight gratis / bulan")?.values).toEqual([
      "1× Mendalam",
      "—",
    ]);
  });
});
