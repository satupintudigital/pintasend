-- Centralized Polling, Scheduled Dispatch & Poll Analytics
CREATE TABLE IF NOT EXISTS "PollTemplate" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "tenantId" TEXT NOT NULL REFERENCES "Tenant"("id") ON DELETE CASCADE,
  "title" TEXT NOT NULL,
  "question" TEXT NOT NULL,
  "optionsJson" TEXT NOT NULL,
  "allowMultipleAnswers" BOOLEAN NOT NULL DEFAULT false,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "autoSendOnResolve" BOOLEAN NOT NULL DEFAULT false,
  "autoSendDelayMin" INTEGER NOT NULL DEFAULT 0,
  "scheduledAt" TIMESTAMPTZ,
  "scheduleTargetGroupId" TEXT,
  "scheduleDeviceId" TEXT,
  "scheduleStatus" TEXT NOT NULL DEFAULT 'idle',
  "createdByUserId" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS "PollTemplate_tenantId_isActive_updatedAt_idx"
  ON "PollTemplate" ("tenantId", "isActive", "updatedAt" DESC);
CREATE INDEX IF NOT EXISTS "PollTemplate_scheduleStatus_scheduledAt_idx"
  ON "PollTemplate" ("scheduleStatus", "scheduledAt");

CREATE TABLE IF NOT EXISTS "PollDispatch" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "tenantId" TEXT NOT NULL REFERENCES "Tenant"("id") ON DELETE CASCADE,
  "pollTemplateId" TEXT NOT NULL REFERENCES "PollTemplate"("id") ON DELETE CASCADE,
  "deviceId" TEXT,
  "conversationId" TEXT,
  "chatId" TEXT NOT NULL,
  "pollMessageId" TEXT,
  "sentByUserId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "scheduledFor" TIMESTAMPTZ,
  "sentAt" TIMESTAMPTZ,
  "errorMessage" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS "PollDispatch_tenantId_pollTemplateId_idx"
  ON "PollDispatch" ("tenantId", "pollTemplateId");
CREATE INDEX IF NOT EXISTS "PollDispatch_pollMessageId_idx"
  ON "PollDispatch" ("pollMessageId");
CREATE INDEX IF NOT EXISTS "PollDispatch_status_scheduledFor_idx"
  ON "PollDispatch" ("status", "scheduledFor");

CREATE TABLE IF NOT EXISTS "PollVote" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "tenantId" TEXT NOT NULL REFERENCES "Tenant"("id") ON DELETE CASCADE,
  "pollTemplateId" TEXT NOT NULL REFERENCES "PollTemplate"("id") ON DELETE CASCADE,
  "dispatchId" TEXT REFERENCES "PollDispatch"("id") ON DELETE SET NULL,
  "pollMessageId" TEXT NOT NULL,
  "voterId" TEXT NOT NULL,
  "chatId" TEXT NOT NULL,
  "selectedOptionsJson" TEXT NOT NULL,
  "votedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS "PollVote_pollTemplateId_voterId_key"
  ON "PollVote" ("pollTemplateId", "voterId");
CREATE INDEX IF NOT EXISTS "PollVote_tenantId_pollTemplateId_idx"
  ON "PollVote" ("tenantId", "pollTemplateId");
CREATE INDEX IF NOT EXISTS "PollVote_pollMessageId_idx"
  ON "PollVote" ("pollMessageId");
