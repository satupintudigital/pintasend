-- Saldo prepaid (TenantBalance + CreditLedger) pindah jalur tulis panas ke D1
-- `pintasend-auth`. D1 = sumber kebenaran untuk saldo & potongan keluar;
-- Neon = arsip/sinkronisasi (topup tetap ditulis langsung ke Neon sebagai SSOT
-- dan dicerminkan ke D1 dengan neonSynced = 1).
--
-- CreditLedger.neonSynced = 0 menandai baris yang belum disalin ke Neon;
-- maintenance cron memanggil /api/internal/credit/flush untuk menyalin batch
-- dan meng-upsert TenantBalance Neon ke saldo absolut D1.
--
-- Terapkan (D1 pintasend-auth):
--   npx wrangler d1 execute pintasend-auth --file prisma/d1-migrations/2026-12-18-credit-d1.sql
CREATE TABLE IF NOT EXISTS "TenantBalance" (
  tenantId  TEXT PRIMARY KEY,
  balance   INTEGER NOT NULL DEFAULT 0,
  updatedAt TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS "CreditLedger" (
  id          TEXT PRIMARY KEY,
  tenantId    TEXT NOT NULL,
  orderId     TEXT,
  delta       INTEGER NOT NULL,
  reason      TEXT NOT NULL,
  refId       TEXT UNIQUE,
  createdAt   TEXT NOT NULL,
  neonSynced  INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS "CreditLedger_tenantId_createdAt_idx"
  ON "CreditLedger" (tenantId, createdAt);

CREATE INDEX IF NOT EXISTS "CreditLedger_neonSynced_pending_idx"
  ON "CreditLedger" (neonSynced)
  WHERE neonSynced = 0;
