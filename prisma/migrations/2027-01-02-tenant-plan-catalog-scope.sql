-- Segmentasi katalog paket per tipe instansi (umkm | campus)
-- Idempotent migration for Neon PostgreSQL.

ALTER TABLE "Plan"
  ADD COLUMN IF NOT EXISTS "catalogScope" TEXT NOT NULL DEFAULT 'umkm';

ALTER TABLE "Tenant"
  ADD COLUMN IF NOT EXISTS "catalogScope" TEXT NOT NULL DEFAULT 'umkm';

-- Tandai paket kampus resmi sebagai scope 'campus'
UPDATE "Plan"
SET "catalogScope" = 'campus'
WHERE id IN (
  '00000000-0000-7000-8000-000000000105',
  '00000000-0000-7000-8000-000000000106'
) OR "waiveActivationFee" = true;

-- Backfill tenant universitas yang sudah terdaftar:
-- 1) Institut Teknologi Sawit Indonesia (trial demo aktif)
-- 2) Tenant mana pun yang sudah berada di paket kampus
UPDATE "Tenant"
SET "catalogScope" = 'campus'
WHERE id = '01a29b75-dc1c-78de-9af5-3a306f373ff0'
   OR "planId" IN (SELECT id FROM "Plan" WHERE "catalogScope" = 'campus');

CREATE INDEX IF NOT EXISTS "Plan_catalogScope_idx" ON "Plan" ("catalogScope", "isActive", "sortOrder");
CREATE INDEX IF NOT EXISTS "Tenant_catalogScope_idx" ON "Tenant" ("catalogScope");
