-- Limitasi fitur komprehensif per paket: FAQ/Knowledge Base, Monthly Active
-- Users (MAU), kontak tersimpan, balasan AI/bulan, kampanye/bulan, dan
-- penerima per broadcast. Idempotent: aman dijalankan ulang.
-- NULL = tanpa batas (unlimited).

ALTER TABLE "Plan" ADD COLUMN IF NOT EXISTS "maxFaq" INTEGER;
ALTER TABLE "Plan" ADD COLUMN IF NOT EXISTS "maxMonthlyActiveUsers" INTEGER;
ALTER TABLE "Plan" ADD COLUMN IF NOT EXISTS "maxContacts" INTEGER;
ALTER TABLE "Plan" ADD COLUMN IF NOT EXISTS "maxAiRepliesPerMonth" INTEGER;
ALTER TABLE "Plan" ADD COLUMN IF NOT EXISTS "maxCampaignsPerMonth" INTEGER;
ALTER TABLE "Plan" ADD COLUMN IF NOT EXISTS "maxBroadcastRecipients" INTEGER;

-- Backfill hanya untuk baris yang belum pernah diisi (semua kolom baru NULL).
UPDATE "Plan"
SET "maxFaq" = 10,
    "maxMonthlyActiveUsers" = 100,
    "maxContacts" = 500,
    "maxAiRepliesPerMonth" = 100,
    "maxCampaignsPerMonth" = 2,
    "maxBroadcastRecipients" = 100
WHERE lower(name) = 'espresso'
  AND "maxFaq" IS NULL
  AND "maxMonthlyActiveUsers" IS NULL
  AND "maxContacts" IS NULL
  AND "maxAiRepliesPerMonth" IS NULL
  AND "maxCampaignsPerMonth" IS NULL
  AND "maxBroadcastRecipients" IS NULL;

UPDATE "Plan"
SET "maxFaq" = 50,
    "maxMonthlyActiveUsers" = 1000,
    "maxContacts" = 5000,
    "maxAiRepliesPerMonth" = 1000,
    "maxCampaignsPerMonth" = 20,
    "maxBroadcastRecipients" = 1000
WHERE lower(name) = 'latte'
  AND "maxFaq" IS NULL
  AND "maxMonthlyActiveUsers" IS NULL
  AND "maxContacts" IS NULL
  AND "maxAiRepliesPerMonth" IS NULL
  AND "maxCampaignsPerMonth" IS NULL
  AND "maxBroadcastRecipients" IS NULL;

-- Mocha: FAQ unlimited (NULL), MAU 10.000, kontak 25.000, AI 5.000/bulan,
-- kampanye unlimited (NULL), 10.000 penerima per broadcast.
UPDATE "Plan"
SET "maxMonthlyActiveUsers" = 10000,
    "maxContacts" = 25000,
    "maxAiRepliesPerMonth" = 5000,
    "maxBroadcastRecipients" = 10000
WHERE lower(name) = 'mocha'
  AND "maxMonthlyActiveUsers" IS NULL
  AND "maxContacts" IS NULL
  AND "maxAiRepliesPerMonth" IS NULL
  AND "maxCampaignsPerMonth" IS NULL
  AND "maxBroadcastRecipients" IS NULL;
