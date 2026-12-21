-- Progres Setup Wizard AI Bot per tenant
CREATE TABLE IF NOT EXISTS "TenantAiSetup" (
  "tenantId" TEXT PRIMARY KEY REFERENCES "Tenant"("id") ON DELETE CASCADE,
  "currentStep" INTEGER NOT NULL DEFAULT 1,
  "completedAt" TIMESTAMPTZ,
  "dismissedAt" TIMESTAMPTZ,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
