CREATE TABLE IF NOT EXISTS "AgentWaitingQueue" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "tenantId" TEXT NOT NULL REFERENCES "Tenant"("id") ON DELETE CASCADE,
  "conversationId" TEXT NOT NULL REFERENCES "Conversation"("id") ON DELETE CASCADE,
  "channelType" TEXT NOT NULL DEFAULT 'whatsapp_baileys',
  "reason" TEXT NOT NULL DEFAULT 'user_approved',
  "status" TEXT NOT NULL DEFAULT 'waiting',
  "requestedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "claimedAt" TIMESTAMPTZ,
  "claimedByUserId" TEXT,
  "resolvedAt" TIMESTAMPTZ,
  "waitDurationSec" INTEGER,
  "handleDurationSec" INTEGER,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS "AgentWaitingQueue_tenant_status_requested_idx"
  ON "AgentWaitingQueue"("tenantId", "status", "requestedAt");

CREATE INDEX IF NOT EXISTS "AgentWaitingQueue_tenant_conv_status_idx"
  ON "AgentWaitingQueue"("tenantId", "conversationId", "status");
