ALTER TABLE "AiInsightSnapshot" ADD COLUMN "mode" TEXT NOT NULL DEFAULT 'standard';
ALTER TABLE "AiInsightSnapshot" ADD COLUMN "billingSource" TEXT NOT NULL DEFAULT 'plan_credit';
ALTER TABLE "AiInsightSnapshot" ADD COLUMN "walletChargedIdr" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "AiInsightSnapshot" ADD COLUMN "monthKey" TEXT;
CREATE INDEX IF NOT EXISTS "idx_ai_insight_quota_month"
  ON "AiInsightSnapshot" ("tenantId", "scope", "mode", "billingSource", "monthKey");
