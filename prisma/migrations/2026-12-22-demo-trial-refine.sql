-- Refine paket Demo 14 Hari: 1 device, 1 user, 100 MAU, dan satu kuota
-- transaksi chat bulanan (500/bulan) yang mencakup balasan AI otomatis.
-- Batas harian AI dihapus agar tidak ada dua limit chat yang terpisah.

UPDATE "Plan"
SET "maxDevices" = 1,
    "maxUsers" = 1,
    "maxMonthlyActiveUsers" = 100,
    "maxMessagesPerMonth" = 500,
    "maxAiRepliesPerMonth" = 500,
    "maxAiRepliesPerDay" = NULL
WHERE id = '00000000-0000-7000-8000-000000000104';
