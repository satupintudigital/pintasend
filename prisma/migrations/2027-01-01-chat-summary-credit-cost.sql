-- Configurable AI credit cost for chat summary (global default = 2; NULL on tenant row inherits global)
ALTER TABLE "AiPricingRule"
  ADD COLUMN IF NOT EXISTS "chatSummaryCreditCost" double precision;

UPDATE "AiPricingRule"
  SET "chatSummaryCreditCost" = 2
  WHERE "tenantId" IS NULL AND "chatSummaryCreditCost" IS NULL;
