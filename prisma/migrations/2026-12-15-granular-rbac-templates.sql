-- Granular RBAC: tambah scope ('shared' | 'personal') pada CannedResponse
-- agar setiap user bisa punya template pribadi dengan shortcut yang sama
-- tanpa bentrok, dan hanya supervisor/admin/owner yang melihat semua template.

ALTER TABLE "CannedResponse"
  ADD COLUMN IF NOT EXISTS "scope" TEXT NOT NULL DEFAULT 'shared';

ALTER TABLE "CannedResponse"
  DROP CONSTRAINT IF EXISTS "CannedResponse_tenantId_shortcut_key";

CREATE UNIQUE INDEX IF NOT EXISTS "CannedResponse_shared_shortcut_uidx"
  ON "CannedResponse"("tenantId", "shortcut")
  WHERE "scope" = 'shared';

CREATE UNIQUE INDEX IF NOT EXISTS "CannedResponse_personal_shortcut_uidx"
  ON "CannedResponse"("tenantId", "createdBy", "shortcut")
  WHERE "scope" = 'personal';

CREATE INDEX IF NOT EXISTS "CannedResponse_tenant_scope_idx"
  ON "CannedResponse"("tenantId", "scope", "createdAt" DESC);
