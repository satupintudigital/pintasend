-- P0.1 Storage Management & Media Quota (R2 PINTSEND_MEDIA).
-- Idempotent: aman dijalankan ulang.

ALTER TABLE "Plan" ADD COLUMN IF NOT EXISTS "maxStorageMb" INTEGER NOT NULL DEFAULT 1024;

UPDATE "Plan" SET "maxStorageMb" = 100 WHERE lower(name) = 'espresso';
UPDATE "Plan" SET "maxStorageMb" = 1024 WHERE lower(name) = 'latte';
UPDATE "Plan" SET "maxStorageMb" = 5120 WHERE lower(name) = 'mocha';

CREATE TABLE IF NOT EXISTS "MediaAsset" (
  id TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL REFERENCES "Tenant"("id") ON DELETE CASCADE,
  "r2Key" TEXT NOT NULL UNIQUE,
  filename TEXT NOT NULL,
  "mimeType" TEXT NOT NULL,
  "sizeBytes" INTEGER NOT NULL,
  "conversationId" TEXT,
  "uploadedByUserId" TEXT,
  source TEXT NOT NULL DEFAULT 'inbox',
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS "MediaAsset_tenant_created_idx"
  ON "MediaAsset"("tenantId", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "MediaAsset_tenant_size_idx"
  ON "MediaAsset"("tenantId", "sizeBytes" DESC);

INSERT INTO "Addon" (id, key, name, tagline, "priceMonthly", "isActive")
SELECT '10000000-0000-7000-8000-000000000004', 'extra_storage_5gb', 'Extra Storage 5 GB', 'Tambah kuota penyimpanan media 5 GB.', 50000, true
WHERE NOT EXISTS (SELECT 1 FROM "Addon" WHERE key = 'extra_storage_5gb');

INSERT INTO "Addon" (id, key, name, tagline, "priceMonthly", "isActive")
SELECT '10000000-0000-7000-8000-000000000005', 'extra_storage_10gb', 'Extra Storage 10 GB', 'Tambah kuota penyimpanan media 10 GB.', 90000, true
WHERE NOT EXISTS (SELECT 1 FROM "Addon" WHERE key = 'extra_storage_10gb');
