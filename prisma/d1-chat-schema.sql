-- Hot operational chat schema for Cloudflare D1 (pintasend-chat)
-- Mirrors hot tables from Neon PostgreSQL so incoming/outgoing chat & Inbox stay off Neon.

DROP TABLE IF EXISTS "Contact";
DROP TABLE IF EXISTS "ContactIdentity";
DROP TABLE IF EXISTS "Conversation";

CREATE TABLE IF NOT EXISTS "ChannelAccount" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "externalId" TEXT NOT NULL,
  "deviceId" TEXT,
  "credentialsEnc" TEXT,
  "configJson" TEXT NOT NULL DEFAULT '{}',
  "status" TEXT NOT NULL DEFAULT 'active',
  "createdAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "updatedAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE ("tenantId", "type", "externalId")
);
CREATE INDEX IF NOT EXISTS "idx_ca_tenant_status" ON "ChannelAccount" ("tenantId", "status");

CREATE TABLE IF NOT EXISTS "Contact" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "chatId" TEXT,
  "name" TEXT,
  "tags" TEXT NOT NULL DEFAULT '[]',
  "optedOut" INTEGER NOT NULL DEFAULT 0,
  "notes" TEXT,
  "trustLevel" INTEGER NOT NULL DEFAULT 5,
  "aiLockedUntil" TEXT,
  "violationCount" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "updatedAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE ("tenantId", "chatId")
);
CREATE INDEX IF NOT EXISTS "idx_contact_tenant_opted" ON "Contact" ("tenantId", "optedOut");
CREATE INDEX IF NOT EXISTS "idx_contact_tenant_updated" ON "Contact" ("tenantId", "updatedAt");

CREATE TABLE IF NOT EXISTS "ContactIdentity" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "contactId" TEXT NOT NULL,
  "channelType" TEXT NOT NULL,
  "externalUserId" TEXT NOT NULL,
  "displayName" TEXT,
  "avatarUrl" TEXT,
  "metadataJson" TEXT NOT NULL DEFAULT '{}',
  "createdAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "updatedAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE ("tenantId", "channelType", "externalUserId")
);
CREATE INDEX IF NOT EXISTS "idx_ci_contact" ON "ContactIdentity" ("contactId");

CREATE TABLE IF NOT EXISTS "Conversation" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "channelAccountId" TEXT NOT NULL,
  "contactId" TEXT NOT NULL,
  "externalThreadId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "priority" TEXT NOT NULL DEFAULT 'normal',
  "assignedAgentId" TEXT,
  "teamId" TEXT,
  "unreadCount" INTEGER NOT NULL DEFAULT 0,
  "botPaused" INTEGER NOT NULL DEFAULT 0,
  "lastMessageAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "lastMessagePreview" TEXT NOT NULL DEFAULT '',
  "lastDirection" TEXT NOT NULL DEFAULT 'incoming',
  "attributionJson" TEXT NOT NULL DEFAULT '{}',
  "aiPersonaId" TEXT,
  "firstResponseAt" TEXT,
  "operatorHandledAt" TEXT,
  "resolvedAt" TEXT,
  "snoozedUntil" TEXT,
  "createdAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "updatedAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS "idx_conv_inbox" ON "Conversation" ("tenantId", "status", "lastMessageAt");
CREATE INDEX IF NOT EXISTS "idx_conv_agent" ON "Conversation" ("tenantId", "assignedAgentId", "status");
CREATE INDEX IF NOT EXISTS "idx_conv_thread" ON "Conversation" ("tenantId", "channelAccountId", "externalThreadId");

CREATE TABLE IF NOT EXISTS "MessageLog" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "deviceId" TEXT,
  "deviceLabel" TEXT,
  "direction" TEXT NOT NULL,
  "chatId" TEXT NOT NULL,
  "body" TEXT NOT NULL DEFAULT '',
  "type" TEXT,
  "status" TEXT,
  "messageId" TEXT,
  "mediaUrl" TEXT,
  "mimetype" TEXT,
  "mediaKey" TEXT,
  "triggeredAt" TEXT,
  "sentAt" TEXT,
  "reaction" TEXT,
  "watermark" INTEGER NOT NULL DEFAULT 0,
  "conversationId" TEXT,
  "channelAccountId" TEXT,
  "senderType" TEXT,
  "senderUserId" TEXT,
  "isInternalNote" INTEGER NOT NULL DEFAULT 0,
  "externalMessageId" TEXT,
  "createdAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "updatedAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS "idx_ml_tenant_created" ON "MessageLog" ("tenantId", "createdAt");
CREATE INDEX IF NOT EXISTS "idx_ml_conv_created" ON "MessageLog" ("conversationId", "createdAt");
CREATE INDEX IF NOT EXISTS "idx_ml_ext_id" ON "MessageLog" ("tenantId", "direction", "externalMessageId");
CREATE INDEX IF NOT EXISTS "idx_ml_msg_id" ON "MessageLog" ("tenantId", "messageId");

CREATE TABLE IF NOT EXISTS "AgentWaitingQueue" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "conversationId" TEXT NOT NULL,
  "channelType" TEXT NOT NULL DEFAULT 'whatsapp_baileys',
  "reason" TEXT NOT NULL DEFAULT 'user_approved',
  "status" TEXT NOT NULL DEFAULT 'waiting',
  "requestedAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "claimedAt" TEXT,
  "claimedByUserId" TEXT,
  "resolvedAt" TEXT,
  "waitDurationSec" INTEGER,
  "handleDurationSec" INTEGER,
  "createdAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "updatedAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS "idx_awq_tenant_status" ON "AgentWaitingQueue" ("tenantId", "status", "requestedAt");
CREATE INDEX IF NOT EXISTS "idx_awq_conv_status" ON "AgentWaitingQueue" ("tenantId", "conversationId", "status");

CREATE TABLE IF NOT EXISTS "AiUsageLog" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "userId" TEXT,
  "conversationId" TEXT,
  "feature" TEXT NOT NULL,
  "model" TEXT NOT NULL,
  "promptTokens" INTEGER NOT NULL DEFAULT 0,
  "candidatesTokens" INTEGER NOT NULL DEFAULT 0,
  "totalTokens" INTEGER NOT NULL DEFAULT 0,
  "latencyMs" INTEGER NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'success',
  "errorMessage" TEXT,
  "inputPreview" TEXT,
  "outputPreview" TEXT,
  "costUsd" REAL,
  "costIdr" INTEGER,
  "weight" REAL NOT NULL DEFAULT 1,
  "walletChargedIdr" INTEGER NOT NULL DEFAULT 0,
  "pricingSnapshotJson" TEXT,
  "createdAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS "idx_ai_tenant_created" ON "AiUsageLog" ("tenantId", "createdAt");

CREATE TABLE IF NOT EXISTS "MediaAsset" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "storageId" TEXT,
  "r2Key" TEXT NOT NULL UNIQUE,
  "objectKey" TEXT,
  "legacyKey" TEXT,
  "sha256" TEXT,
  "sourceMessageId" TEXT,
  "filename" TEXT NOT NULL,
  "mimeType" TEXT NOT NULL,
  "sizeBytes" INTEGER NOT NULL,
  "conversationId" TEXT,
  "uploadedByUserId" TEXT,
  "source" TEXT NOT NULL DEFAULT 'inbox',
  "createdAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS "idx_media_asset_tenant_created" ON "MediaAsset" ("tenantId", "createdAt");
CREATE INDEX IF NOT EXISTS "idx_media_asset_tenant_size" ON "MediaAsset" ("tenantId", "sizeBytes");

CREATE TABLE IF NOT EXISTS "ChatSyncMeta" (
  "key" TEXT PRIMARY KEY,
  "value" TEXT NOT NULL,
  "updatedAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS "CsatResponse" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "conversationId" TEXT NOT NULL,
  "agentId" TEXT,
  "rating" INTEGER NOT NULL,
  "comment" TEXT,
  "createdAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE ("conversationId")
);
CREATE INDEX IF NOT EXISTS "idx_csat_tenant_created" ON "CsatResponse" ("tenantId", "createdAt" DESC);

CREATE TABLE IF NOT EXISTS "MarketingLead" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "conversationId" TEXT,
  "contactId" TEXT,
  "channelType" TEXT NOT NULL DEFAULT 'whatsapp_baileys',
  "externalThreadId" TEXT NOT NULL DEFAULT '',
  "name" TEXT,
  "phone" TEXT,
  "email" TEXT,
  "company" TEXT,
  "need" TEXT,
  "rawReply" TEXT NOT NULL DEFAULT '',
  "status" TEXT NOT NULL DEFAULT 'new',
  "createdAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "updatedAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS "uq_marketing_lead_tenant_conv" ON "MarketingLead" ("tenantId", "conversationId") WHERE "conversationId" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "idx_marketing_lead_tenant_created" ON "MarketingLead" ("tenantId", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "idx_marketing_lead_tenant_updated" ON "MarketingLead" ("tenantId", "updatedAt" DESC);

CREATE TABLE IF NOT EXISTS "PollVote" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "pollTemplateId" TEXT NOT NULL,
  "dispatchId" TEXT,
  "pollMessageId" TEXT NOT NULL,
  "voterId" TEXT NOT NULL,
  "chatId" TEXT NOT NULL,
  "selectedOptionsJson" TEXT NOT NULL,
  "votedAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "updatedAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE ("pollTemplateId", "voterId")
);
CREATE INDEX IF NOT EXISTS "idx_poll_vote_tenant_template" ON "PollVote" ("tenantId", "pollTemplateId");
CREATE INDEX IF NOT EXISTS "idx_poll_vote_poll_message" ON "PollVote" ("pollMessageId");

CREATE TABLE IF NOT EXISTS "OcrRetryJob" (
  "id"               TEXT PRIMARY KEY,
  "tenantId"         TEXT NOT NULL,
  "conversationId"   TEXT NOT NULL,
  "channelType"      TEXT NOT NULL,
  "externalThreadId" TEXT NOT NULL,
  "deviceId"         TEXT,
  "messageId"        TEXT,
  "mediaAssetId"     TEXT,
  "storageId"        TEXT,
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

CREATE TABLE IF NOT EXISTS "AiTurnLock" (
  "conversationId" TEXT PRIMARY KEY,
  "lockedUntil" TEXT NOT NULL,
  "lastProcessedMessageId" TEXT,
  "updatedAt" TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS "KnowledgeVector" (
  "entryId"            TEXT PRIMARY KEY,
  "tenantId"           TEXT NOT NULL,
  "title"              TEXT NOT NULL,
  "category"           TEXT NOT NULL DEFAULT 'Umum',
  "content"            TEXT NOT NULL,
  "keywords"           TEXT NOT NULL DEFAULT '',
  "sampleQuestions"    TEXT NOT NULL DEFAULT '',
  "directReplyEnabled" INTEGER NOT NULL DEFAULT 0,
  "isActive"           INTEGER NOT NULL DEFAULT 1,
  "embeddingModel"     TEXT NOT NULL,
  "dims"               INTEGER NOT NULL DEFAULT 768,
  "embeddingI8"        BLOB NOT NULL,
  "scaleF32"           REAL NOT NULL,
  "contentHash"        TEXT NOT NULL,
  "updatedAt"          TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS "idx_kbvec_tenant_active"
  ON "KnowledgeVector" ("tenantId", "isActive");

CREATE TABLE IF NOT EXISTS "RagIndexJob" (
  "id"          TEXT PRIMARY KEY,
  "tenantId"    TEXT NOT NULL,
  "sourceType"  TEXT NOT NULL,
  "sourceId"    TEXT NOT NULL,
  "status"      TEXT NOT NULL DEFAULT 'pending',
  "attempts"    INTEGER NOT NULL DEFAULT 0,
  "maxAttempts" INTEGER NOT NULL DEFAULT 5,
  "nextRunAt"   TEXT NOT NULL,
  "lastError"   TEXT,
  "createdAt"   TEXT NOT NULL,
  "updatedAt"   TEXT NOT NULL,
  UNIQUE("tenantId", "sourceType", "sourceId")
);

CREATE INDEX IF NOT EXISTS "idx_ragjob_due"
  ON "RagIndexJob" ("status", "nextRunAt");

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
  "scope" TEXT NOT NULL DEFAULT 'tenant',
  "mode" TEXT NOT NULL DEFAULT 'standard',
  "billingSource" TEXT NOT NULL DEFAULT 'plan_credit',
  "walletChargedIdr" INTEGER NOT NULL DEFAULT 0,
  "monthKey" TEXT,
  "createdAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS "idx_ai_insight_tenant_created"
  ON "AiInsightSnapshot" ("tenantId", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "idx_ai_insight_scope"
  ON "AiInsightSnapshot" ("tenantId", "scope", "createdByUserId", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "idx_ai_insight_quota_month"
  ON "AiInsightSnapshot" ("tenantId", "scope", "mode", "billingSource", "monthKey");

CREATE TABLE IF NOT EXISTS "AiInsightLock" (
  "tenantId" TEXT PRIMARY KEY,
  "holderId" TEXT NOT NULL,
  "expiresAt" TEXT NOT NULL,
  "createdAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
