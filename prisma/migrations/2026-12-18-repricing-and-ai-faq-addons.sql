-- Repricing paket + add-on AI/FAQ (idempoten, additive/safe untuk produksi).
-- Espresso: Rp 600/pesan, 1 user/device, FAQ 5, MAU 100, kontak 200, AI 25, storage 500 MB.
-- Latte: Rp 599.000/bulan, 3 user, 1 device, 2.000 pesan/bulan, FAQ 10, MAU 1.000, kontak 500, AI 500, storage 1 GB.
-- Mocha: Rp 899.000/bulan, 5 user, 2 device, 25.000 pesan/bulan (fair use), FAQ 30, MAU 3.000, kontak 2.000, AI 2.000, storage 2 GB.
-- Add-on: Extra AI +500 (Rp 99.000), Extra FAQ +50 (Rp 49.000), harga add-on lain naik.

UPDATE "Plan" SET
  "priceDisplay" = 'Rp 600/pesan',
  "priceMonthly" = NULL,
  "maxDevices" = 1,
  "maxUsers" = 1,
  "maxMessagesPerMonth" = NULL,
  "maxStorageMb" = 500,
  "maxFaq" = 5,
  "maxMonthlyActiveUsers" = 100,
  "maxContacts" = 200,
  "maxAiRepliesPerMonth" = 25,
  "maxCampaignsPerMonth" = 1,
  "maxBroadcastRecipients" = 50,
  "includesDelay" = false
WHERE name = 'Espresso';

UPDATE "Plan" SET
  "priceDisplay" = 'Rp 599.000/bulan',
  "priceMonthly" = 599000,
  "maxDevices" = 1,
  "maxUsers" = 3,
  "maxMessagesPerMonth" = 2000,
  "maxStorageMb" = 1024,
  "maxFaq" = 10,
  "maxMonthlyActiveUsers" = 1000,
  "maxContacts" = 500,
  "maxAiRepliesPerMonth" = 500,
  "maxCampaignsPerMonth" = 20,
  "maxBroadcastRecipients" = 1000,
  "includesDelay" = false
WHERE name = 'Latte';

UPDATE "Plan" SET
  "priceDisplay" = 'Rp 899.000/bulan',
  "priceMonthly" = 899000,
  "maxDevices" = 2,
  "maxUsers" = 5,
  "maxMessagesPerMonth" = 25000,
  "maxStorageMb" = 2048,
  "maxFaq" = 30,
  "maxMonthlyActiveUsers" = 3000,
  "maxContacts" = 2000,
  "maxAiRepliesPerMonth" = 2000,
  "maxCampaignsPerMonth" = NULL,
  "maxBroadcastRecipients" = 10000,
  "includesDelay" = true
WHERE name = 'Mocha';

UPDATE "PlatformSetting"
SET value = '600', "updatedAt" = now()
WHERE key = 'credit_price_per_message';

UPDATE "Addon" SET "priceMonthly" = 49000, "updatedAt" = now() WHERE key = 'random_delay';
UPDATE "Addon" SET "priceMonthly" = 75000, "updatedAt" = now() WHERE key = 'extra_storage_5gb';
UPDATE "Addon" SET "priceMonthly" = 125000, "updatedAt" = now() WHERE key = 'extra_storage_10gb';

INSERT INTO "Addon" (id, key, name, tagline, "priceMonthly", "isActive")
VALUES (
  '10000000-0000-7000-8000-000000000006',
  'extra_ai_500',
  'Extra AI 500 balasan',
  'Tambah kuota 500 balasan AI otomatis per bulan.',
  99000,
  true
)
ON CONFLICT (key) DO UPDATE SET
  name = EXCLUDED.name,
  tagline = EXCLUDED.tagline,
  "priceMonthly" = EXCLUDED."priceMonthly",
  "isActive" = true,
  "updatedAt" = now();

INSERT INTO "Addon" (id, key, name, tagline, "priceMonthly", "isActive")
VALUES (
  '10000000-0000-7000-8000-000000000007',
  'extra_faq_50',
  'Extra FAQ 50 entri',
  'Tambah kuota 50 entri FAQ / Knowledge Base.',
  49000,
  true
)
ON CONFLICT (key) DO UPDATE SET
  name = EXCLUDED.name,
  tagline = EXCLUDED.tagline,
  "priceMonthly" = EXCLUDED."priceMonthly",
  "isActive" = true,
  "updatedAt" = now();
