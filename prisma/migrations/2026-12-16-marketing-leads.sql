-- Tabel MarketingLead untuk menyimpan data calon pelanggan dari percakapan AI.

CREATE TABLE IF NOT EXISTS "MarketingLead" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL REFERENCES "Tenant"("id") ON DELETE CASCADE,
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
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS "MarketingLead_tenant_created_idx"
  ON "MarketingLead"("tenantId", "createdAt" DESC);

CREATE UNIQUE INDEX IF NOT EXISTS "MarketingLead_tenant_conv_uidx"
  ON "MarketingLead"("tenantId", "conversationId")
  WHERE "conversationId" IS NOT NULL;
