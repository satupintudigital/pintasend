-- Tabel chat untuk CSAT, leads marketing, dan vote poll (disinkronkan D1 -> Neon oleh workers/chat-sync).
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
