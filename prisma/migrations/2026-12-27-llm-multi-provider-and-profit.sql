-- Multi-provider LLM routing, real cost model, daily FX bank rate & profit snapshot

ALTER TABLE "LlmModelMapping"
  ADD COLUMN IF NOT EXISTS "realInputCostPer1MUsd" DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "realOutputCostPer1MUsd" DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "isDefault" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "baseUrl" TEXT,
  ADD COLUMN IF NOT EXISTS "apiKeyEnv" TEXT;

-- Ensure at most one default model at a time
CREATE UNIQUE INDEX IF NOT EXISTS "LlmModelMapping_single_default_idx"
  ON "LlmModelMapping" ("isDefault")
  WHERE "isDefault" = true;

-- Backfill oldest active model as default if none set yet
UPDATE "LlmModelMapping"
SET "isDefault" = true
WHERE id = (
  SELECT id FROM "LlmModelMapping"
  WHERE "isActive" = true
  ORDER BY "createdAt" ASC
  LIMIT 1
)
AND NOT EXISTS (SELECT 1 FROM "LlmModelMapping" WHERE "isDefault" = true);

ALTER TABLE "AiPricingRule"
  ADD COLUMN IF NOT EXISTS "defaultModelId" TEXT REFERENCES "LlmModelMapping"("id") ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS "fxRateMode" TEXT NOT NULL DEFAULT 'auto_bank',
  ADD COLUMN IF NOT EXISTS "fxBankCode" TEXT NOT NULL DEFAULT 'bca',
  ADD COLUMN IF NOT EXISTS "fxBufferPercent" DOUBLE PRECISION NOT NULL DEFAULT 5,
  ADD COLUMN IF NOT EXISTS "baseUsdToIdrRate" INTEGER NOT NULL DEFAULT 16000,
  ADD COLUMN IF NOT EXISTS "fxRateType" TEXT,
  ADD COLUMN IF NOT EXISTS "fxFetchedDate" TEXT,
  ADD COLUMN IF NOT EXISTS "fxFetchedAt" TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS "AiFeatureModelRoute" (
  "feature" TEXT NOT NULL PRIMARY KEY,
  "modelId" TEXT NOT NULL REFERENCES "LlmModelMapping"("id") ON DELETE CASCADE,
  "fallbackModelId" TEXT REFERENCES "LlmModelMapping"("id") ON DELETE SET NULL,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE "AiUsageLog"
  ADD COLUMN IF NOT EXISTS "provider" TEXT,
  ADD COLUMN IF NOT EXISTS "realCostUsd" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "realCostIdr" INTEGER,
  ADD COLUMN IF NOT EXISTS "profitIdr" INTEGER,
  ADD COLUMN IF NOT EXISTS "fxBaseRate" INTEGER,
  ADD COLUMN IF NOT EXISTS "fxSellRate" INTEGER;
