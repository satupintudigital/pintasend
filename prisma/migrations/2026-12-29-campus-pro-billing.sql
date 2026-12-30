-- Campus Pro Readiness, 3/6/12-Month Billing, Add-on Stacking, aiWeight, AI Wallet 1:1 & BYOK
-- Idempotent migration for Neon PostgreSQL.

-- 1. Flag fitur bawaan di Plan (tanpa perlu grant add-on manual)
ALTER TABLE "Plan"
  ADD COLUMN IF NOT EXISTS "includesWatermarkRemoval" BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS "includesCampaign" BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS "includesAiAssistant" BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS "waiveActivationFee" BOOLEAN NOT NULL DEFAULT FALSE;

-- 2. Stacking add-on kuota (extra_ai_500, extra_faq_50, extra_storage_5gb/10gb)
ALTER TABLE "TenantAddon"
  ADD COLUMN IF NOT EXISTS "quantity" INTEGER NOT NULL DEFAULT 1;

-- 3. Multi-month billing fields pada Order & Invoice
ALTER TABLE "Order"
  ADD COLUMN IF NOT EXISTS "termMonths" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "paidMonths" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "bonusMonths" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "walletAmountIdr" INTEGER;

ALTER TABLE "Invoice"
  ADD COLUMN IF NOT EXISTS "termMonths" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "paidMonths" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "bonusMonths" INTEGER NOT NULL DEFAULT 0;

-- 4. Bobot model AI untuk proteksi kuota paket
ALTER TABLE "LlmModelMapping"
  ADD COLUMN IF NOT EXISTS "aiWeight" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "AiUsageLog"
  ADD COLUMN IF NOT EXISTS "weight" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "walletChargedIdr" INTEGER NOT NULL DEFAULT 0;

-- 5. AI Wallet 1:1 (Rupiah) + Ledger idempoten
CREATE TABLE IF NOT EXISTS "TenantAiWallet" (
  "tenantId" TEXT PRIMARY KEY REFERENCES "Tenant"("id") ON DELETE CASCADE,
  "balanceIdr" INTEGER NOT NULL DEFAULT 0 CHECK ("balanceIdr" >= 0),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "AiWalletLedger" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL REFERENCES "Tenant"("id") ON DELETE CASCADE,
  "orderId" TEXT,
  "deltaIdr" INTEGER NOT NULL,
  "rawCostIdr" INTEGER,
  "discountPercent" DOUBLE PRECISION,
  "realCostIdr" INTEGER,
  "reason" TEXT NOT NULL,
  "feature" TEXT,
  "refId" TEXT UNIQUE,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS "AiWalletLedger_tenant_created_idx"
  ON "AiWalletLedger" ("tenantId", "createdAt" DESC);

-- 6. BYOK terenkripsi per tenant
CREATE TABLE IF NOT EXISTS "TenantByokConfig" (
  "tenantId" TEXT PRIMARY KEY REFERENCES "Tenant"("id") ON DELETE CASCADE,
  "provider" TEXT NOT NULL,
  "model" TEXT NOT NULL,
  "baseUrl" TEXT,
  "apiKeyEnc" TEXT NOT NULL,
  "apiKeyMasked" TEXT NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT TRUE,
  "lastTestStatus" TEXT,
  "lastTestAt" TIMESTAMPTZ,
  "lastTestError" TEXT,
  "updatedByUserId" TEXT,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. Katalog Plan Kampus (isPublic=false agar tidak menggeser price anchor UMKM)
INSERT INTO "Plan" (
  id, name, tagline, "priceDisplay", "priceMonthly", kind, "isPublic", "sortOrder",
  "maxDevices", "maxUsers", "maxMessagesPerMonth", "maxStorageMb", "maxFaq",
  "maxMonthlyActiveUsers", "maxContacts", "maxAiRepliesPerMonth", "maxAiRepliesPerDay",
  "maxCampaignsPerMonth", "maxBroadcastRecipients",
  "includesDelay", "includesWatermarkRemoval", "includesCampaign", "includesAiAssistant",
  "waiveActivationFee", "isActive"
) VALUES
  (
    '00000000-0000-7000-8000-000000000105',
    'Kampus Starter',
    '1 unit / prodi / fakultas kecil',
    'Rp 999.000/bulan',
    999000,
    'subscription',
    false,
    10,
    2, 5, 25000, 2048, 30,
    3000, 2000, 2000, NULL,
    NULL, 10000,
    true, false, true, true,
    true, true
  ),
  (
    '00000000-0000-7000-8000-000000000106',
    'Kampus Pro (Mocha Plus)',
    'Tim PMB atau 2–3 unit utama',
    'Rp 1.499.000/bulan',
    1499000,
    'subscription',
    false,
    11,
    2, 5, 25000, 7168, 80,
    3000, 2000, 2500, NULL,
    NULL, 10000,
    true, true, true, true,
    true, true
  )
ON CONFLICT (id) DO NOTHING;

-- 8. Sinkronisasi harga katalog Add-on resmi (hanya isi jika belum diset / NULL, + insert byok)
INSERT INTO "Addon" (id, key, name, tagline, "priceMonthly", "isActive") VALUES
  ('10000000-0000-7000-8000-000000000002', 'remove_watermark', 'Remove watermark', 'Hapus footnote iklan dari pesan keluar tenant.', 149000, true),
  ('10000000-0000-7000-8000-000000000009', 'ocr_basic', 'OCR Basic', 'Analisa gambar otomatis (1.000 gambar/bln, lebih Rp 250/gbr).', 149000, true),
  ('10000000-0000-7000-8000-000000000010', 'ocr_standard', 'OCR Standard', 'Analisa gambar otomatis (500 gambar/bln, lebih Rp 1.000/gbr).', 299000, true),
  ('10000000-0000-7000-8000-000000000011', 'ocr_smart', 'OCR Smart', 'Analisa gambar otomatis 3-tahap (1.000 gambar/bln, lebih Rp 1.500/gbr).', 399000, true),
  ('10000000-0000-7000-8000-000000000012', 'byok', 'BYOK (Bring Your Own Key)', 'Gunakan API key LLM milik sendiri untuk model AI lanjutan.', 249000, true)
ON CONFLICT (key) DO UPDATE SET
  "priceMonthly" = COALESCE("Addon"."priceMonthly", EXCLUDED."priceMonthly"),
  "isActive" = true,
  "updatedAt" = NOW();
