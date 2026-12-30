-- Demo 14 Hari — limit final (2026-12-23):
-- 1 user, 250 pesan/bulan, 50 kontak, 100 MAU, 100 MB storage, 10 FAQ,
-- 50 balasan AI/hari, 2 device WhatsApp, 1 campaign/bulan (maks 50 penerima),
-- 1 livechat widget. Idempoten: aman dijalankan ulang.

UPDATE "Plan"
SET "maxDevices" = 2,
    "maxUsers" = 1,
    "maxMessagesPerMonth" = 250,
    "maxStorageMb" = 100,
    "maxFaq" = 10,
    "maxMonthlyActiveUsers" = 100,
    "maxContacts" = 50,
    "maxAiRepliesPerMonth" = NULL,
    "maxAiRepliesPerDay" = 50,
    "maxCampaignsPerMonth" = 1,
    "maxBroadcastRecipients" = 50,
    "includesDelay" = false,
    "isPublic" = false
WHERE id = '00000000-0000-7000-8000-000000000104';
