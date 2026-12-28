-- Wave 4 Task 1: Add nullable archivedAt column and index on Tenant (idempotent)
ALTER TABLE "Tenant" ADD COLUMN IF NOT EXISTS "archivedAt" TIMESTAMP(3);
CREATE INDEX IF NOT EXISTS "Tenant_archivedAt_idx" ON "Tenant"("archivedAt");
