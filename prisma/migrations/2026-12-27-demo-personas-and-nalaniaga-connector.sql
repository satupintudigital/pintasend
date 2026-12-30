-- Template persona demo + konfigurasi konektor integrasi per-tenant (mis. NalaNiaga).
CREATE TABLE IF NOT EXISTS "TenantIntegrationConnector" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "isEnabled" BOOLEAN NOT NULL DEFAULT false,
  "configJson" TEXT NOT NULL DEFAULT '{}',
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT "TenantIntegrationConnector_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TenantIntegrationConnector_tenantId_fkey"
    FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "TenantIntegrationConnector_tenantId_provider_key"
  ON "TenantIntegrationConnector"("tenantId", "provider");
CREATE INDEX IF NOT EXISTS "TenantIntegrationConnector_tenantId_isEnabled_idx"
  ON "TenantIntegrationConnector"("tenantId", "isEnabled");

ALTER TABLE "AiBotConfig" ADD COLUMN IF NOT EXISTS "templateKey" TEXT;
ALTER TABLE "AiBotConfig" ADD COLUMN IF NOT EXISTS "enabledIntegrationsJson" TEXT NOT NULL DEFAULT '[]';

ALTER TABLE "AiPersona" ADD COLUMN IF NOT EXISTS "templateKey" TEXT;
ALTER TABLE "AiPersona" ADD COLUMN IF NOT EXISTS "enabledIntegrationsJson" TEXT NOT NULL DEFAULT '[]';
CREATE INDEX IF NOT EXISTS "AiPersona_tenantId_templateKey_idx"
  ON "AiPersona"("tenantId", "templateKey");
