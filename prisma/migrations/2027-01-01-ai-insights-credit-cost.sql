ALTER TABLE "AiPricingRule"
  ADD COLUMN IF NOT EXISTS "aiInsightsCreditCost" DOUBLE PRECISION;

UPDATE "AiPricingRule"
SET "aiInsightsCreditCost" = 5
WHERE "tenantId" IS NULL AND "aiInsightsCreditCost" IS NULL;
