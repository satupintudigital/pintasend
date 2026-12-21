-- Kolom masa berlaku demo di replika Tenant D1 (pintasend-auth).
-- Terapkan: npx wrangler d1 execute pintasend-auth --file prisma/d1-migrations/2026-12-21-tenant-trial-ends-at.sql --remote
ALTER TABLE Tenant ADD COLUMN trialEndsAt TEXT;
