import { describe, expect, it } from "vitest";
import type { PublicAddon } from "@/lib/catalog";
import { generalizeLandingAddons } from "@/lib/landingAddons";

const addon = (key: string, name: string, tagline: string): PublicAddon => ({
  key,
  name,
  tagline,
  priceMonthly: null,
});

describe("generalizeLandingAddons", () => {
  it("menggabungkan varian storage menjadi satu add-on umum", () => {
    const result = generalizeLandingAddons([
      addon("extra_storage_10gb", "Extra Storage 10 GB", "Tambah kuota penyimpanan media 10 GB."),
      addon("extra_storage_5gb", "Extra Storage 5 GB", "Tambah kuota penyimpanan media 5 GB."),
    ]);

    expect(result).toEqual([
      {
        key: "extra_storage",
        name: "Extra Storage",
        tagline: "Tambah kuota penyimpanan media.",
      },
    ]);
  });

  it("menghilangkan angka varian pada Extra AI dan Extra FAQ", () => {
    const result = generalizeLandingAddons([
      addon("extra_ai_500", "Extra AI 500 balasan", "Tambah kuota 500 balasan AI otomatis per bulan."),
      addon("extra_faq_50", "Extra FAQ 50 entri", "Tambah kuota 50 entri FAQ / Knowledge Base."),
    ]);

    expect(result).toEqual([
      {
        key: "extra_ai",
        name: "Extra AI",
        tagline: "Tambah kuota balasan AI otomatis per bulan.",
      },
      {
        key: "extra_faq",
        name: "Extra FAQ",
        tagline: "Tambah kuota entri FAQ / Knowledge Base.",
      },
    ]);
  });

  it("mempertahankan add-on lain apa adanya dan urutannya", () => {
    const result = generalizeLandingAddons([
      addon("ai_chat_assistant", "AI Chat Assistant", "Asisten chat AI."),
      addon("random_delay", "Random delay", "Jeda acak."),
    ]);

    expect(result).toEqual([
      { key: "ai_chat_assistant", name: "AI Chat Assistant", tagline: "Asisten chat AI." },
      { key: "random_delay", name: "Random delay", tagline: "Jeda acak." },
    ]);
  });

  it("menggabungkan varian OCR menjadi satu add-on umum ai_ocr", () => {
    const result = generalizeLandingAddons([
      addon("ocr_basic", "OCR Basic", "Analisa gambar otomatis (tier Basic)."),
      addon("ocr_standard", "OCR Standard", "Analisa gambar otomatis (tier Standard)."),
      addon("ocr_smart", "OCR Smart", "Analisa gambar otomatis 3-tahap."),
    ]);

    expect(result).toEqual([
      {
        key: "ai_ocr",
        name: "AI OCR",
        tagline: "Analisa dan verifikasi gambar otomatis.",
      },
    ]);
  });
});
