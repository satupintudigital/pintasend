// ─── Addon keys — SINGLE SOURCE OF TRUTH ────────────────────────────────────
// Semua modul (route, tenantConfig, watermark, delay, campaigns, watermarkAddon)
// wajib impor key dari sini; dilarang literal string "random_delay" /
// "remove_watermark" / "campaign" tercecer di query.

/** Whitelist addon yang bisa di-grant/cabut platform admin (route addons). */
export const ADDON_KEYS = [
  "random_delay",
  "remove_watermark",
  "campaign",
  "extra_storage_5gb",
  "extra_storage_10gb",
  "extra_ai_500",
  "extra_faq_50",
  "ai_chat_assistant",
  "ai_media_reply",
  "ocr_basic",
  "ocr_standard",
  "ocr_smart",
  "byok",
] as const;
export type AddonKey = (typeof ADDON_KEYS)[number];

/** Key addon yang dikenal sistem. */
export const KNOWN_ADDON_KEYS = [
  "random_delay",
  "remove_watermark",
  "campaign",
  "extra_storage_5gb",
  "extra_storage_10gb",
  "extra_ai_500",
  "extra_faq_50",
  "ai_chat_assistant",
  "ai_media_reply",
  "ocr_basic",
  "ocr_standard",
  "ocr_smart",
  "byok",
] as const;

export const RANDOM_DELAY_ADDON_KEY = "random_delay" as const;
export const REMOVE_WATERMARK_ADDON_KEY = "remove_watermark" as const;
export const CAMPAIGN_ADDON_KEY = "campaign" as const;
export const EXTRA_STORAGE_5GB_ADDON_KEY = "extra_storage_5gb" as const;
export const EXTRA_STORAGE_10GB_ADDON_KEY = "extra_storage_10gb" as const;
export const EXTRA_AI_500_ADDON_KEY = "extra_ai_500" as const;
export const EXTRA_FAQ_50_ADDON_KEY = "extra_faq_50" as const;
export const AI_CHAT_ASSISTANT_ADDON_KEY = "ai_chat_assistant" as const;
export const AI_MEDIA_REPLY_ADDON_KEY = "ai_media_reply" as const;
export const OCR_BASIC_ADDON_KEY = "ocr_basic" as const;
export const OCR_STANDARD_ADDON_KEY = "ocr_standard" as const;
export const OCR_SMART_ADDON_KEY = "ocr_smart" as const;
export const BYOK_ADDON_KEY = "byok" as const;

/** Prioritas tier OCR bila tenant memiliki lebih dari satu (tidak digabung). */
export const OCR_TIER_PRIORITY = ["smart", "standard", "basic"] as const;
export type OcrTier = (typeof OCR_TIER_PRIORITY)[number];

/** Kuota bulanan WIB per tier add-on OCR. */
export const OCR_TIER_QUOTAS: Record<OcrTier, number> = {
  basic: 1000,
  standard: 500,
  smart: 1000,
};

/** Tarif overage OCR per gambar (dipotong dari AI Wallet bila kuota paket habis). */
export const OCR_OVERAGE_PRICE_IDR: Record<OcrTier, number> = {
  basic: 250,
  standard: 1000,
  smart: 1500,
};

/** Diskon tarif otomatis saat saldo AI Wallet dipakai di luar kuota paket (−35%). */
export const AI_WALLET_PREPAID_DISCOUNT = 0.35;
/** Minimal top-up saldo AI Wallet (Rupiah). */
export const AI_WALLET_MIN_TOPUP_IDR = 50_000;
/** Bonus saldo tetap per nominal top-up (nominal lain 1:1). */
export const AI_WALLET_TOPUP_BONUS_IDR: Record<number, number> = {
  99_000: 1_000, // → saldo Rp 100.000
  250_000: 10_000, // → saldo Rp 260.000
  500_000: 40_000, // → saldo Rp 540.000
  1_000_000: 100_000, // → saldo Rp 1.100.000
};

/** Key add-on kuota yang mendukung stacking (TenantAddon.quantity > 1). */
export const STACKABLE_ADDON_KEYS = new Set<string>([
  EXTRA_STORAGE_5GB_ADDON_KEY,
  EXTRA_STORAGE_10GB_ADDON_KEY,
  EXTRA_AI_500_ADDON_KEY,
  EXTRA_FAQ_50_ADDON_KEY,
]);

export function isStackableAddonKey(key: string): boolean {
  return STACKABLE_ADDON_KEYS.has(key);
}

/** Konstanta kuota & overflow OCR khusus masa Demo 14 Hari. */
export const DEMO_OCR_TIER: OcrTier = "basic";
export const DEMO_OCR_DAILY_QUOTA = 10;
export const DEMO_OCR_OVERFLOW_AI_WEIGHT = 2;
export const DEMO_OCR_PERIOD_PREFIX = "trial:" as const;

/** Bangun periodKey harian untuk pencatatan kuota OCR Demo 14 Hari. */
export function demoOcrPeriodKey(dateKey: string): string {
  return `${DEMO_OCR_PERIOD_PREFIX}${dateKey}`;
}

/** Tambahan kuota dari add-on AI & FAQ. */
export const ADDON_AI_REPLIES = 500;
export const ADDON_FAQ_ENTRIES = 50;

/** Tambahan kuota storage (MB) per addon Extra Storage. */
export const ADDON_STORAGE_MB: Record<string, number> = {
  [EXTRA_STORAGE_5GB_ADDON_KEY]: 5 * 1024,
  [EXTRA_STORAGE_10GB_ADDON_KEY]: 10 * 1024,
};

export const ADDON_KEY_LABELS: Record<string, { label: string; desc: string }> = {
  random_delay: {
    label: "Random delay",
    desc: "Jeda acak 3–10 dtk antar kirim (anti-spam).",
  },
  remove_watermark: {
    label: "Remove watermark",
    desc: "Hapus footnote iklan dari pesan keluar tenant.",
  },
  campaign: {
    label: "Campaign",
    desc: "Modul blast massal WA Campaign.",
  },
  extra_storage_5gb: {
    label: "Extra Storage 5 GB",
    desc: "Tambah kuota penyimpanan media 5 GB.",
  },
  extra_storage_10gb: {
    label: "Extra Storage 10 GB",
    desc: "Tambah kuota penyimpanan media 10 GB.",
  },
  extra_ai_500: {
    label: "Extra AI 500 balasan",
    desc: "Tambah kuota 500 balasan AI otomatis per bulan.",
  },
  extra_faq_50: {
    label: "Extra FAQ 50 entri",
    desc: "Tambah kuota 50 entri FAQ / Knowledge Base.",
  },
  ai_chat_assistant: {
    label: "AI Chat Assistant",
    desc: "Asisten chat AI yang membalas pelanggan otomatis 24/7 berdasarkan Knowledge Base.",
  },
  ai_media_reply: {
    label: "AI Media Reply",
    desc: "Balasan AI otomatis dengan gambar banner/promo/katalog dari Knowledge Base.",
  },
  ocr_basic: {
    label: "OCR Basic",
    desc: "Analisa gambar otomatis (tier Basic, mis. bukti bayar).",
  },
  ocr_standard: {
    label: "OCR Standard",
    desc: "Analisa gambar otomatis (tier Standard).",
  },
  ocr_smart: {
    label: "OCR Smart",
    desc: "Analisa gambar otomatis 3-tahap (filter, deteksi duplikat, eskalasi).",
  },
  byok: {
    label: "BYOK (Bring Your Own Key)",
    desc: "Gunakan API key LLM milik sendiri untuk model AI lanjutan (tagihan token langsung ke penyedia).",
  },
};

/** Apakah string adalah addon yang bisa di-grant route platform. */
export function isGrantableAddonKey(key: string): key is AddonKey {
  return (ADDON_KEYS as readonly string[]).includes(key);
}
