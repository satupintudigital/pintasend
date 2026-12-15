CREATE TABLE IF NOT EXISTS "AiPricingRule" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "tenantId" TEXT UNIQUE REFERENCES "Tenant"("id") ON DELETE CASCADE,
  "usdToIdrRate" INTEGER NOT NULL DEFAULT 16000,
  "markupPercent" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "overrideInputPer1MUsd" DOUBLE PRECISION,
  "overrideOutputPer1MUsd" DOUBLE PRECISION,
  "notes" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO "AiPricingRule"
  ("id", "tenantId", "usdToIdrRate", "markupPercent", "overrideInputPer1MUsd", "overrideOutputPer1MUsd", "notes", "createdAt", "updatedAt")
VALUES
  ('00000000-0000-7000-8000-000000000950', NULL, 16000, 0, NULL, NULL, 'Global default LLM pricing', NOW(), NOW())
ON CONFLICT ("id") DO NOTHING;
