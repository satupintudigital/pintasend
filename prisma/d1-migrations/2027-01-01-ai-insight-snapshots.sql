CREATE TABLE IF NOT EXISTS "AiInsightSnapshot" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "periodStart" TEXT NOT NULL,
  "periodEnd" TEXT NOT NULL,
  "rangeDays" INTEGER NOT NULL,
  "metricsJson" TEXT NOT NULL,
  "aiInsightsJson" TEXT NOT NULL,
  "sampleCount" INTEGER NOT NULL DEFAULT 0,
  "totalConversations" INTEGER NOT NULL DEFAULT 0,
  "totalMessages" INTEGER NOT NULL DEFAULT 0,
  "creditCost" REAL NOT NULL DEFAULT 5,
  "model" TEXT,
  "createdByUserId" TEXT,
  "createdAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS "idx_ai_insight_tenant_created"
  ON "AiInsightSnapshot" ("tenantId", "createdAt" DESC);

CREATE TABLE IF NOT EXISTS "AiInsightLock" (
  "tenantId" TEXT PRIMARY KEY,
  "holderId" TEXT NOT NULL,
  "expiresAt" TEXT NOT NULL,
  "createdAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
