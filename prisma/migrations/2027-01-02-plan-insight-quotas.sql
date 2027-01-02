-- Kuota gratis AI Insight bulanan (WIB) per paket
ALTER TABLE "Plan"
  ADD COLUMN IF NOT EXISTS "includedInsightsStandardPerMonth" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "includedInsightsDeepPerMonth" INTEGER NOT NULL DEFAULT 0;

-- Kampus Starter: 3x Standar, 0x Mendalam
UPDATE "Plan"
SET "includedInsightsStandardPerMonth" = 3,
    "includedInsightsDeepPerMonth" = 0
WHERE id = '00000000-0000-7000-8000-000000000105';

-- Kampus Pro (Mocha Plus): 3x Standar, 1x Mendalam
UPDATE "Plan"
SET "includedInsightsStandardPerMonth" = 3,
    "includedInsightsDeepPerMonth" = 1
WHERE id = '00000000-0000-7000-8000-000000000106';
