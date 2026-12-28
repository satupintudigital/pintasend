-- Delayed OCR Auto-Retry Queue (5-minute cooldown for transient 408/429/500/502/503/504 errors)
CREATE TABLE IF NOT EXISTS "OcrRetryJob" (
  "id"               TEXT PRIMARY KEY,
  "tenantId"         TEXT NOT NULL,
  "conversationId"   TEXT NOT NULL,
  "channelType"      TEXT NOT NULL,
  "externalThreadId" TEXT NOT NULL,
  "deviceId"         TEXT,
  "messageId"        TEXT,
  "r2Key"            TEXT NOT NULL,
  "mimeType"         TEXT NOT NULL,
  "tier"             TEXT NOT NULL,
  "periodKey"        TEXT NOT NULL,
  "lastStatusCode"   INTEGER,
  "lastError"        TEXT,
  "status"           TEXT NOT NULL DEFAULT 'pending',
  "retryCount"       INTEGER NOT NULL DEFAULT 0,
  "scheduledAt"      TEXT NOT NULL,
  "createdAt"        TEXT NOT NULL,
  "updatedAt"        TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS "OcrRetryJob_status_scheduled_idx"
  ON "OcrRetryJob" ("status", "scheduledAt");
