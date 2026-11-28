-- Counter kuota pesan bulanan pindah dari KV (`quota:msgcount:<tenantId>:<YYYY-MM>`)
-- ke D1. Alasan: increment di KV adalah read-modify-write — dua request yang
-- balapan saling menimpa sehingga pemakaian tenant bisa kurang tercatat;
-- `used = used + ?` di D1 dikerjakan oleh database sehingga atomik.
--
-- Tidak ada backfill dari KV: baris yang belum ada di-seed dari Neon (COUNT
-- pesan keluar non-gagal bulan berjalan) oleh pemakai pertama
-- (`src/lib/quotaCounter.ts`, `workers/shared/quota.js`) dengan INSERT OR IGNORE.
--
-- Terapkan (D1 pintasend-auth):
--   npx wrangler d1 execute pintasend-auth --file prisma/d1-migrations/2026-11-28-message-quota.sql
CREATE TABLE IF NOT EXISTS MessageQuota (
  tenantId  TEXT NOT NULL,
  month     TEXT NOT NULL,           -- YYYY-MM (Asia/Jakarta)
  used      INTEGER NOT NULL DEFAULT 0,
  updatedAt TEXT NOT NULL,
  PRIMARY KEY (tenantId, month)
);
