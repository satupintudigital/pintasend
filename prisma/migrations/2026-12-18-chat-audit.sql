-- AI Chat Quality & Lead Neglect Audit (Admin-Only)
CREATE TABLE IF NOT EXISTS "ChatAuditResult" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "tenantId" TEXT NOT NULL REFERENCES "Tenant"("id") ON DELETE CASCADE,
  "conversationId" TEXT NOT NULL UNIQUE,
  "agentUserId" TEXT,
  "agentName" TEXT,
  "contactName" TEXT,
  "channelType" TEXT NOT NULL DEFAULT 'whatsapp_baileys',
  "score" INTEGER NOT NULL DEFAULT 0,
  "grade" TEXT NOT NULL DEFAULT 'good',
  "isLeadProspect" BOOLEAN NOT NULL DEFAULT false,
  "neglectedReason" TEXT,
  "recommendation" TEXT,
  "lastAuditedMessageId" TEXT,
  "auditedMessageCount" INTEGER NOT NULL DEFAULT 0,
  "auditedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS "ChatAuditResult_tenantId_grade_auditedAt_idx"
  ON "ChatAuditResult" ("tenantId", "grade", "auditedAt" DESC);
CREATE INDEX IF NOT EXISTS "ChatAuditResult_tenantId_agentUserId_idx"
  ON "ChatAuditResult" ("tenantId", "agentUserId");
