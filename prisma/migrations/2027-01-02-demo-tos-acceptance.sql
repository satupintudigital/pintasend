-- Persetujuan Syarat & Ketentuan (TOS) saat registrasi / akun demo.
-- Idempotent migration for Neon PostgreSQL.
ALTER TABLE "Tenant"
  ADD COLUMN IF NOT EXISTS "termsAcceptedAt" TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "termsVersion" TEXT;
