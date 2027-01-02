-- Private internal Demo Unlimited plan for PintaSend Demo & approved showcase tenants
-- Idempotent migration (Neon PostgreSQL)

INSERT INTO "Plan" (
  id,
  name,
  tagline,
  "priceDisplay",
  "priceMonthly",
  kind,
  "isPublic",
  "sortOrder",
  "maxDevices",
  "maxUsers",
  "maxMessagesPerMonth",
  "maxStorageMb",
  "maxFaq",
  "maxMonthlyActiveUsers",
  "maxContacts",
  "maxAiRepliesPerMonth",
  "maxAiRepliesPerDay",
  "maxCampaignsPerMonth",
  "maxBroadcastRecipients",
  "includesDelay",
  "includesWatermarkRemoval",
  "includesCampaign",
  "includesAiAssistant",
  "waiveActivationFee",
  "catalogScope",
  "includedInsightsStandardPerMonth",
  "includedInsightsDeepPerMonth",
  "isActive"
) VALUES (
  '00000000-0000-7000-8000-000000000199',
  'Demo Unlimited',
  'Showcase Internal — Tanpa Batas',
  'Demo Internal (Unlimited)',
  0,
  'subscription',
  false,
  999,
  999999,
  999999,
  NULL,
  1048576,
  NULL,
  NULL,
  NULL,
  NULL,
  NULL,
  NULL,
  NULL,
  true,
  true,
  true,
  true,
  true,
  'umkm',
  999999,
  999999,
  true
)
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  tagline = EXCLUDED.tagline,
  "priceDisplay" = EXCLUDED."priceDisplay",
  "priceMonthly" = 0,
  "isPublic" = false,
  "sortOrder" = 999,
  "maxDevices" = 999999,
  "maxUsers" = 999999,
  "maxMessagesPerMonth" = NULL,
  "maxStorageMb" = 1048576,
  "maxFaq" = NULL,
  "maxMonthlyActiveUsers" = NULL,
  "maxContacts" = NULL,
  "maxAiRepliesPerMonth" = NULL,
  "maxAiRepliesPerDay" = NULL,
  "maxCampaignsPerMonth" = NULL,
  "maxBroadcastRecipients" = NULL,
  "includesDelay" = true,
  "includesWatermarkRemoval" = true,
  "includesCampaign" = true,
  "includesAiAssistant" = true,
  "waiveActivationFee" = true,
  "includedInsightsStandardPerMonth" = 999999,
  "includedInsightsDeepPerMonth" = 999999,
  "isActive" = true;

-- Assign PintaSend Demo tenant to Demo Unlimited with no spend cap & never expiring
UPDATE "Tenant"
SET "planId" = '00000000-0000-7000-8000-000000000199',
    "activatedAt" = COALESCE("activatedAt", NOW()),
    "planPeriodEnd" = '2126-12-31T00:00:00.000Z',
    "aiSpendCapIdr" = NULL,
    "suspendedAt" = NULL
WHERE id = '00000000-0000-7000-8000-000000000001';

-- Activate all showcase add-ons on PintaSend Demo (idempotent per tenantId + key)
INSERT INTO "TenantAddon" (id, "tenantId", key, active, "activeUntil", quantity, "createdAt", "updatedAt")
SELECT uuidv7(), '00000000-0000-7000-8000-000000000001', k, true, NULL, 1, NOW(), NOW()
FROM unnest(ARRAY['ai_chat_assistant', 'campaign', 'remove_watermark', 'random_delay', 'ocr_smart']) AS k
WHERE NOT EXISTS (
  SELECT 1 FROM "TenantAddon" ta
  WHERE ta."tenantId" = '00000000-0000-7000-8000-000000000001' AND ta.key = k
);

UPDATE "TenantAddon"
SET active = true, "activeUntil" = NULL, quantity = 1, "updatedAt" = NOW()
WHERE "tenantId" = '00000000-0000-7000-8000-000000000001'
  AND key IN ('ai_chat_assistant', 'campaign', 'remove_watermark', 'random_delay', 'ocr_smart');
