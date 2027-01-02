ALTER TABLE "AiInsightSnapshot"
  ADD COLUMN "scope" TEXT NOT NULL DEFAULT 'tenant';

CREATE INDEX IF NOT EXISTS "idx_ai_insight_scope"
  ON "AiInsightSnapshot" ("tenantId", "scope", "createdByUserId", "createdAt" DESC);
