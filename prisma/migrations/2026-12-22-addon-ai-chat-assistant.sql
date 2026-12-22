-- Add-on AI Chat Assistant (katalog add-on; idempoten).
-- Harga tidak ditampilkan di landing; priceMonthly NULL = tidak dijual mandiri
-- (aktivasi lewat kontak / grant manual platform).

INSERT INTO "Addon" (id, key, name, tagline, "priceMonthly", "isActive")
VALUES (
  '10000000-0000-7000-8000-000000000008',
  'ai_chat_assistant',
  'AI Chat Assistant',
  'Asisten chat AI yang membalas pelanggan otomatis 24/7 berdasarkan Knowledge Base.',
  NULL,
  true
)
ON CONFLICT (key) DO UPDATE SET
  name = EXCLUDED.name,
  tagline = EXCLUDED.tagline,
  "isActive" = true,
  "updatedAt" = now();
