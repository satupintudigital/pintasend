-- Demo gratis 14 hari: paket Demo + masa berlaku trial per tenant + kuota
-- balasan AI harian per paket. Idempoten: aman dijalankan ulang.

ALTER TABLE "Tenant" ADD COLUMN IF NOT EXISTS "trialEndsAt" TIMESTAMPTZ;
ALTER TABLE "Plan" ADD COLUMN IF NOT EXISTS "maxAiRepliesPerDay" INTEGER;

-- Paket Demo (tersembunyi dari katalog publik). Limit:
-- 2 device WhatsApp, 3 user, 500 pesan/bulan, 10 Knowledge Base,
-- 50 balasan AI/hari, 100 MAU, 200 kontak, 1 campaign/bulan maks 50 penerima.
INSERT INTO "Plan" (
  id, name, tagline, "priceDisplay", "priceMonthly", kind, "isPublic", "sortOrder",
  "maxDevices", "maxUsers", "maxMessagesPerMonth", "maxStorageMb", "maxFaq",
  "maxMonthlyActiveUsers", "maxContacts", "maxAiRepliesPerMonth", "maxAiRepliesPerDay",
  "maxCampaignsPerMonth", "maxBroadcastRecipients", "includesDelay", "isActive"
) VALUES (
  '00000000-0000-7000-8000-000000000104', 'Demo 14 Hari', 'Coba semua fitur gratis 14 hari',
  'Gratis 14 hari', 0, 'subscription', false, 99,
  2, 3, 500, 100, 10,
  100, 200, NULL, 50,
  1, 50, false, true
)
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  tagline = EXCLUDED.tagline,
  "priceDisplay" = EXCLUDED."priceDisplay",
  "priceMonthly" = 0,
  kind = 'subscription',
  "isPublic" = false,
  "sortOrder" = 99,
  "maxDevices" = 2,
  "maxUsers" = 3,
  "maxMessagesPerMonth" = 500,
  "maxStorageMb" = 100,
  "maxFaq" = 10,
  "maxMonthlyActiveUsers" = 100,
  "maxContacts" = 200,
  "maxAiRepliesPerMonth" = NULL,
  "maxAiRepliesPerDay" = 50,
  "maxCampaignsPerMonth" = 1,
  "maxBroadcastRecipients" = 50,
  "includesDelay" = false,
  "isActive" = true;
