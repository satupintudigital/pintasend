-- Migration: AI Media Reply add-on, tenant bot switches, and global/per-tenant media pricing
-- Date: 2027-01-02
-- Idempotent: safe to re-run

ALTER TABLE "AiBotConfig"
  ADD COLUMN IF NOT EXISTS "mediaReplyEnabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "maxMediaPerReply" INTEGER NOT NULL DEFAULT 2;

ALTER TABLE "AiPricingRule"
  ADD COLUMN IF NOT EXISTS "aiMediaSurchargeIdr" INTEGER,
  ADD COLUMN IF NOT EXISTS "aiMediaCreditCost" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "aiFaqMediaSurchargeIdr" INTEGER;

INSERT INTO "Addon" (id, key, name, tagline, "priceMonthly", "isActive", "createdAt", "updatedAt")
VALUES (
  '00000000-0000-7000-8000-000000000809',
  'ai_media_reply',
  'AI Media Reply',
  'Balasan AI otomatis dengan gambar banner/promo/katalog dari Knowledge Base.',
  149000,
  true,
  NOW(),
  NOW()
)
ON CONFLICT (key) DO UPDATE SET
  name = EXCLUDED.name,
  tagline = EXCLUDED.tagline,
  "priceMonthly" = EXCLUDED."priceMonthly",
  "isActive" = true,
  "updatedAt" = NOW();

UPDATE "AiPricingRule"
SET
  "aiMediaSurchargeIdr" = COALESCE("aiMediaSurchargeIdr", 150),
  "aiMediaCreditCost" = COALESCE("aiMediaCreditCost", 1),
  "aiFaqMediaSurchargeIdr" = COALESCE("aiFaqMediaSurchargeIdr", 50),
  "updatedAt" = NOW()
WHERE id = '00000000-0000-7000-8000-000000000950' AND "tenantId" IS NULL;

INSERT INTO "TenantAddon" (id, "tenantId", key, active, "activeUntil", quantity, "createdAt", "updatedAt")
SELECT
  '00000000-0000-7000-8000-000000000810',
  '00000000-0000-7000-8000-000000000001',
  'ai_media_reply',
  true,
  NULL,
  1,
  NOW(),
  NOW()
WHERE EXISTS (SELECT 1 FROM "Tenant" WHERE id = '00000000-0000-7000-8000-000000000001')
  AND NOT EXISTS (
    SELECT 1 FROM "TenantAddon"
    WHERE "tenantId" = '00000000-0000-7000-8000-000000000001'
      AND key = 'ai_media_reply'
  );

UPDATE "TenantAddon"
SET active = true, "activeUntil" = NULL, quantity = 1, "updatedAt" = NOW()
WHERE "tenantId" = '00000000-0000-7000-8000-000000000001'
  AND key = 'ai_media_reply';
