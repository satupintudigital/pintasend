-- Add Contact trust level (1..5, default 5) and 72-hour AI lock columns
ALTER TABLE "Contact"
  ADD COLUMN IF NOT EXISTS "trustLevel" INTEGER NOT NULL DEFAULT 5,
  ADD COLUMN IF NOT EXISTS "aiLockedUntil" TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "violationCount" INTEGER NOT NULL DEFAULT 0;
