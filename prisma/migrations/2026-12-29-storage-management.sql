-- Multi-Provider Storage Management (Neon PostgreSQL)
-- Idempotent migration: aman dijalankan ulang.

CREATE TABLE IF NOT EXISTS "StorageProvider" (
  id                   TEXT PRIMARY KEY,
  slug                 TEXT NOT NULL UNIQUE,
  name                 TEXT NOT NULL,
  kind                 TEXT NOT NULL CHECK (kind IN ('r2_binding', 's3_compatible')),
  "isSystem"           BOOLEAN NOT NULL DEFAULT false,
  "isDefault"          BOOLEAN NOT NULL DEFAULT false,
  "isActive"           BOOLEAN NOT NULL DEFAULT true,
  endpoint             TEXT,
  region               TEXT NOT NULL DEFAULT 'auto',
  bucket               TEXT,
  "keyPrefix"          TEXT,
  "forcePathStyle"     BOOLEAN NOT NULL DEFAULT true,
  "accessKeyId"        TEXT,
  "secretAccessKeyEnc" TEXT,
  "lastTestStatus"     TEXT CHECK ("lastTestStatus" IN ('ok', 'error') OR "lastTestStatus" IS NULL),
  "lastTestAt"         TIMESTAMPTZ,
  "lastTestError"      TEXT,
  "createdAt"          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt"          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS "StorageProvider_single_default_idx"
  ON "StorageProvider"("isDefault") WHERE "isDefault" = true;

INSERT INTO "StorageProvider" (id, slug, name, kind, "isSystem", "isDefault", "isActive")
VALUES (
  '01900000-0000-7000-8000-000000000001',
  'cloudflare-r2-default',
  'Cloudflare R2 (PINTSEND_MEDIA)',
  'r2_binding',
  true,
  true,
  true
)
ON CONFLICT (slug) DO NOTHING;

ALTER TABLE "MediaAsset" ADD COLUMN IF NOT EXISTS "storageId" TEXT;
ALTER TABLE "MediaAsset" ADD COLUMN IF NOT EXISTS "objectKey" TEXT;
ALTER TABLE "MediaAsset" ADD COLUMN IF NOT EXISTS "legacyKey" TEXT;
ALTER TABLE "MediaAsset" ADD COLUMN IF NOT EXISTS "sha256" TEXT;
ALTER TABLE "MediaAsset" ADD COLUMN IF NOT EXISTS "sourceMessageId" TEXT;

UPDATE "MediaAsset"
SET "storageId" = '01900000-0000-7000-8000-000000000001'
WHERE "storageId" IS NULL;

UPDATE "MediaAsset"
SET "objectKey" = "r2Key"
WHERE "objectKey" IS NULL;

ALTER TABLE "MediaAsset" ALTER COLUMN "storageId" SET NOT NULL;
ALTER TABLE "MediaAsset" ALTER COLUMN "objectKey" SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'MediaAsset_storageId_fkey'
  ) THEN
    ALTER TABLE "MediaAsset"
      ADD CONSTRAINT "MediaAsset_storageId_fkey"
      FOREIGN KEY ("storageId") REFERENCES "StorageProvider"(id) ON DELETE RESTRICT;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "MediaAsset_storage_object_uidx"
  ON "MediaAsset"("storageId", "objectKey");
CREATE INDEX IF NOT EXISTS "MediaAsset_storage_created_idx"
  ON "MediaAsset"("storageId", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "MediaAsset_legacy_key_idx"
  ON "MediaAsset"("legacyKey") WHERE "legacyKey" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "MediaAsset_tenant_source_msg_idx"
  ON "MediaAsset"("tenantId", "sourceMessageId") WHERE "sourceMessageId" IS NOT NULL;

CREATE TABLE IF NOT EXISTS "StorageMigrationJob" (
  id                TEXT PRIMARY KEY,
  "sourceStorageId" TEXT NOT NULL REFERENCES "StorageProvider"(id) ON DELETE RESTRICT,
  "targetStorageId" TEXT NOT NULL REFERENCES "StorageProvider"(id) ON DELETE RESTRICT,
  "filterTenantId"  TEXT REFERENCES "Tenant"(id) ON DELETE SET NULL,
  "normalizeKeys"   BOOLEAN NOT NULL DEFAULT true,
  status            TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'running', 'paused', 'completed', 'completed_with_errors', 'cancelled')),
  "totalCount"      INTEGER NOT NULL DEFAULT 0,
  "copiedCount"     INTEGER NOT NULL DEFAULT 0,
  "skippedCount"    INTEGER NOT NULL DEFAULT 0,
  "failedCount"     INTEGER NOT NULL DEFAULT 0,
  "copiedBytes"     BIGINT NOT NULL DEFAULT 0,
  "sourceCleanedAt" TIMESTAMPTZ,
  "lockedUntil"     TIMESTAMPTZ,
  "lastError"       TEXT,
  "createdByUserId" TEXT,
  "createdAt"       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt"       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "finishedAt"      TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS "StorageMigrationItem" (
  id                TEXT PRIMARY KEY,
  "jobId"           TEXT NOT NULL REFERENCES "StorageMigrationJob"(id) ON DELETE CASCADE,
  "mediaAssetId"    TEXT NOT NULL,
  "sourceStorageId" TEXT NOT NULL,
  "sourceKey"       TEXT NOT NULL,
  "targetStorageId" TEXT NOT NULL,
  "targetKey"       TEXT NOT NULL,
  "sizeBytes"       INTEGER NOT NULL DEFAULT 0,
  status            TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'copied', 'skipped', 'failed', 'source_deleted')),
  error             TEXT,
  "updatedAt"       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS "StorageMigrationItem_job_asset_uidx"
  ON "StorageMigrationItem"("jobId", "mediaAssetId");
CREATE INDEX IF NOT EXISTS "StorageMigrationItem_job_status_idx"
  ON "StorageMigrationItem"("jobId", status, id);

ALTER TABLE "OcrFingerprint" ADD COLUMN IF NOT EXISTS "mediaAssetId" TEXT;
ALTER TABLE "OcrFingerprint" ADD COLUMN IF NOT EXISTS "storageId" TEXT;
