-- Snapshot biaya AI per-request di AiUsageLog + log perubahan harga & acknowledge per-tenant

ALTER TABLE "AiUsageLog"
  ADD COLUMN IF NOT EXISTS "costUsd" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "costIdr" INTEGER,
  ADD COLUMN IF NOT EXISTS "pricingSnapshotJson" TEXT;

CREATE TABLE IF NOT EXISTS "AiPricingChangeLog" (
  "id" TEXT PRIMARY KEY,
  "scope" TEXT NOT NULL,
  "tenantId" TEXT,
  "modelDisplay" TEXT,
  "summaryText" TEXT NOT NULL,
  "previousJson" TEXT,
  "nextJson" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS "idx_ai_pricing_change_tenant" ON "AiPricingChangeLog" ("tenantId", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "idx_ai_pricing_change_scope" ON "AiPricingChangeLog" ("scope", "createdAt" DESC);

CREATE TABLE IF NOT EXISTS "AiPricingNoticeAck" (
  "tenantId" TEXT PRIMARY KEY,
  "lastAckChangeId" TEXT NOT NULL,
  "ackByUserId" TEXT,
  "ackAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
