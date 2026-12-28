-- Add-on AI OCR 3 tier (grant-only sementara; priceMonthly NULL sampai pipeline
-- Vision siap go-live) + tabel counter kuota atomik OcrQuotaCounter.
-- Idempoten: aman dijalankan ulang.

INSERT INTO "Addon" (id, key, name, tagline, "priceMonthly", "isActive")
VALUES
  (
    '10000000-0000-7000-8000-000000000009',
    'ocr_basic',
    'OCR Basic',
    'Analisa gambar otomatis (tier Basic, mis. bukti bayar).',
    NULL,
    true
  ),
  (
    '10000000-0000-7000-8000-000000000010',
    'ocr_standard',
    'OCR Standard',
    'Analisa gambar otomatis (tier Standard).',
    NULL,
    true
  ),
  (
    '10000000-0000-7000-8000-000000000011',
    'ocr_smart',
    'OCR Smart',
    'Analisa gambar otomatis 3-tahap (filter, deteksi duplikat, eskalasi).',
    NULL,
    true
  )
ON CONFLICT (key) DO UPDATE SET
  name = EXCLUDED.name,
  tagline = EXCLUDED.tagline,
  "isActive" = true,
  "updatedAt" = now();

CREATE TABLE IF NOT EXISTS "OcrQuotaCounter" (
  "tenantId"  TEXT NOT NULL REFERENCES "Tenant"(id) ON DELETE CASCADE,
  "periodKey" TEXT NOT NULL,
  "used"      INT  NOT NULL DEFAULT 0,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY ("tenantId", "periodKey")
);
