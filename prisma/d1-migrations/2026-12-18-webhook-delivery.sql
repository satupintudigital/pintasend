-- Outbox delivery webhook pindah dari Neon ke D1 (`pintasend-auth`).
-- App menulis baris pending ke D1 (fallback Neon bila binding D1 tidak ada /
-- error); worker webhook-delivery membaca & meng-update outbox di D1 lebih
-- dulu sebelum jatuh ke jalur Neon.
-- Timestamp disimpan sebagai ISO-8601 TEXT (ordinal & sortable secara leksikal).
--
-- Terapkan (D1 pintasend-auth):
--   npx wrangler d1 execute pintasend-auth --file prisma/d1-migrations/2026-12-18-webhook-delivery.sql
CREATE TABLE IF NOT EXISTS "WebhookDelivery" (
  id              TEXT PRIMARY KEY,
  "tenantId"      TEXT NOT NULL,
  "webhookId"     TEXT NOT NULL,
  event           TEXT NOT NULL,
  url             TEXT NOT NULL,
  payload         TEXT NOT NULL,
  signature       TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'pending',
  attempts        INTEGER NOT NULL DEFAULT 0,
  "nextAttemptAt" TEXT,
  "lastError"     TEXT,
  "lastAttemptAt" TEXT,
  "createdAt"     TEXT NOT NULL,
  "updatedAt"     TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_webhook_delivery_tenant
  ON "WebhookDelivery" ("tenantId");

CREATE INDEX IF NOT EXISTS idx_webhook_delivery_due
  ON "WebhookDelivery" (status, "nextAttemptAt");
