-- Web Push subscriptions for operator notifications & AI chat summaries (D1 pintasend-chat)
CREATE TABLE IF NOT EXISTS "PushSubscription" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "endpoint" TEXT NOT NULL UNIQUE,
  "p256dh" TEXT NOT NULL,
  "auth" TEXT NOT NULL,
  "userAgent" TEXT,
  "createdAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "updatedAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS "idx_push_tenant_user"
  ON "PushSubscription" ("tenantId", "userId");

CREATE TABLE IF NOT EXISTS "ConversationSummary" (
  "conversationId" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "summaryText" TEXT NOT NULL,
  "intent" TEXT NOT NULL DEFAULT '',
  "keyPointsJson" TEXT NOT NULL DEFAULT '[]',
  "nextAction" TEXT NOT NULL DEFAULT '',
  "messageCount" INTEGER NOT NULL DEFAULT 0,
  "lastMessageId" TEXT,
  "generatedBy" TEXT NOT NULL DEFAULT 'handoff',
  "creditCost" REAL NOT NULL DEFAULT 2,
  "model" TEXT,
  "createdAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "updatedAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS "idx_conv_summary_tenant"
  ON "ConversationSummary" ("tenantId", "updatedAt");
