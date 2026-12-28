// ─── Tampilan add-on landing (tanpa harga, digeneralisasi) ───────────────────
// Add-on dengan beberapa SKU kuota tetap disimpan per key di DB untuk billing,
// tetapi di landing ditampilkan sebagai satu modul umum tanpa angka varian.

import type { PublicAddon } from "@/lib/catalog";

export interface LandingAddon {
  key: string;
  name: string;
  tagline: string;
}

const GENERALIZED_ADDONS: Record<string, { group: string; name: string; tagline: string }> = {
  extra_ai_500: {
    group: "extra_ai",
    name: "Extra AI",
    tagline: "Tambah kuota balasan AI otomatis per bulan.",
  },
  extra_faq_50: {
    group: "extra_faq",
    name: "Extra FAQ",
    tagline: "Tambah kuota entri FAQ / Knowledge Base.",
  },
  extra_storage_5gb: {
    group: "extra_storage",
    name: "Extra Storage",
    tagline: "Tambah kuota penyimpanan media.",
  },
  extra_storage_10gb: {
    group: "extra_storage",
    name: "Extra Storage",
    tagline: "Tambah kuota penyimpanan media.",
  },
  ocr_basic: {
    group: "ai_ocr",
    name: "AI OCR",
    tagline: "Analisa dan verifikasi gambar otomatis.",
  },
  ocr_standard: {
    group: "ai_ocr",
    name: "AI OCR",
    tagline: "Analisa dan verifikasi gambar otomatis.",
  },
  ocr_smart: {
    group: "ai_ocr",
    name: "AI OCR",
    tagline: "Analisa dan verifikasi gambar otomatis.",
  },
};

/** Generalisasi daftar add-on publik dan gabungkan varian SKU yang sama. */
export function generalizeLandingAddons(addons: PublicAddon[]): LandingAddon[] {
  const seen = new Set<string>();
  const result: LandingAddon[] = [];

  for (const addon of addons) {
    const override = GENERALIZED_ADDONS[addon.key];
    const key = override?.group ?? addon.key;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({
      key,
      name: override?.name ?? addon.name,
      tagline: override?.tagline ?? addon.tagline,
    });
  }

  return result;
}
