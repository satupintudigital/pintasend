-- Exclusive persona template approvals per tenant + Knowledge Base image attachments
-- Idempotent migration (Neon PostgreSQL)

ALTER TABLE "Tenant"
  ADD COLUMN IF NOT EXISTS "approvedPersonaTemplatesJson" TEXT NOT NULL DEFAULT '[]';

ALTER TABLE "KnowledgeEntry"
  ADD COLUMN IF NOT EXISTS "mediaUrlsJson" TEXT NOT NULL DEFAULT '[]';
