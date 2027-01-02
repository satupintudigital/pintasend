-- Audit log: simpan User-Agent mentah dari request (selain IP yang sudah ada)
-- agar detail audit menampilkan browser/OS/perangkat. Idempotent; nullable
-- supaya entri lama tetap valid (NULL).

ALTER TABLE "AuditLog"
  ADD COLUMN IF NOT EXISTS "userAgent" TEXT;
