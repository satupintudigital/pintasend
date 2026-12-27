-- Delayed AI Auto-Retry Queue (5-minute cooldown for transient 429/503/504 errors)
CREATE TABLE IF NOT EXISTS "AiRetryJob" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "conversationId" TEXT NOT NULL,
  "channelType" TEXT NOT NULL,
  "externalThreadId" TEXT NOT NULL,
  "deviceId" TEXT,
  "contactName" TEXT,
  "incomingText" TEXT NOT NULL,
  "triggerMessageCreatedAt" TEXT,
  "lastStatusCode" INTEGER,
  "lastError" TEXT,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "retryCount" INTEGER NOT NULL DEFAULT 0,
  "scheduledAt" TEXT NOT NULL,
  "createdAt" TEXT NOT NULL,
  "updatedAt" TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS "idx_ai_retry_job_due"
  ON "AiRetryJob" ("status", "scheduledAt");

CREATE INDEX IF NOT EXISTS "idx_ai_retry_job_conv"
  ON "AiRetryJob" ("conversationId", "status");
