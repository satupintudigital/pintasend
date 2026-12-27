-- Tenant & Superadmin LLM primary/fallback model configuration

ALTER TABLE "AiBotConfig"
  ADD COLUMN IF NOT EXISTS "primaryModelId" TEXT,
  ADD COLUMN IF NOT EXISTS "fallbackModelId" TEXT;

ALTER TABLE "AiPricingRule"
  ADD COLUMN IF NOT EXISTS "fallbackModelId" TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'AiBotConfig_primaryModelId_fkey'
  ) THEN
    ALTER TABLE "AiBotConfig"
      ADD CONSTRAINT "AiBotConfig_primaryModelId_fkey"
      FOREIGN KEY ("primaryModelId") REFERENCES "LlmModelMapping"("id") ON DELETE SET NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'AiBotConfig_fallbackModelId_fkey'
  ) THEN
    ALTER TABLE "AiBotConfig"
      ADD CONSTRAINT "AiBotConfig_fallbackModelId_fkey"
      FOREIGN KEY ("fallbackModelId") REFERENCES "LlmModelMapping"("id") ON DELETE SET NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'AiPricingRule_fallbackModelId_fkey'
  ) THEN
    ALTER TABLE "AiPricingRule"
      ADD CONSTRAINT "AiPricingRule_fallbackModelId_fkey"
      FOREIGN KEY ("fallbackModelId") REFERENCES "LlmModelMapping"("id") ON DELETE SET NULL;
  END IF;
END $$;
