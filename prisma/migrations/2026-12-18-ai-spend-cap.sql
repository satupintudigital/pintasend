-- Tambah batas spend cap bulanan (Rp) pada AiPricingRule (default global Rp 500.000)

ALTER TABLE "AiPricingRule"
  ADD COLUMN IF NOT EXISTS "monthlySpendCapIdr" INTEGER DEFAULT 500000;

UPDATE "AiPricingRule"
SET "monthlySpendCapIdr" = 500000
WHERE "tenantId" IS NULL AND "monthlySpendCapIdr" IS NULL;
