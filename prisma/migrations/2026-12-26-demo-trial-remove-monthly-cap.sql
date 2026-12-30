-- Demo 14 Hari — hapus limit bulanan pesan, pertahankan batas 50 balasan AI/hari (2026-12-26):
-- Durasi 14 hari; saat 50 balasan AI/hari tercapai, auto-reply beralih ke bot
-- biasa (keyword BotRule / menu fallback non-LLM). Idempoten: aman dijalankan ulang.

UPDATE "Plan"
SET "maxMessagesPerMonth" = NULL,
    "maxAiRepliesPerMonth" = NULL,
    "maxAiRepliesPerDay" = 50
WHERE id = '00000000-0000-7000-8000-000000000104';
